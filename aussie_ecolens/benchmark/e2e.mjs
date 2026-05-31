#!/usr/bin/env node
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const DEFAULT_BASE_URL = "https://d2oxs37g6f6g0h.cloudfront.net/";
const DEFAULT_TIMEOUT_MS = 180_000;
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".webm", ".avi", ".mkv", ".m4v"]);
const FALLBACK_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6h9a8AAAAASUVORK5CYII=";

const benchmarkRoot = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const result = {};
  const takeValue = (value, nextIndex, args) => {
    if (value !== undefined) {
      return { value, nextIndex };
    }
    if (nextIndex >= args.length) {
      throw new Error(`Missing value for ${args[nextIndex - 1]}`);
    }
    return { value: args[nextIndex], nextIndex: nextIndex + 1 };
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("-")) {
      result.files ??= [];
      result.files.push(arg);
      continue;
    }

    const [flag, inlineValue] = arg.split("=", 2);
    switch (flag) {
      case "--env-file": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.envFile = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--base-url": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.baseUrl = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--email": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.email = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--password": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.password = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--new-password": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.newPassword = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--files": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.files = splitList(out.value);
        index = out.nextIndex - 1;
        break;
      }
      case "--output": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.output = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--browser-path": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.browserPath = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--timeout-ms": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.timeoutMs = Number(out.value);
        index = out.nextIndex - 1;
        break;
      }
      case "--viewport": {
        const out = takeValue(inlineValue, index + 1, argv);
        const [width, height] = out.value.split("x").map((value) => Number(value));
        result.viewport = { width, height };
        index = out.nextIndex - 1;
        break;
      }
      case "--headed":
        result.headed = true;
        break;
      case "--repeat-first":
        result.repeatFirst = true;
        break;
      case "--mode": {
        const out = takeValue(inlineValue, index + 1, argv);
        result.mode = out.value;
        index = out.nextIndex - 1;
        break;
      }
      case "--help":
        result.help = true;
        break;
      default:
        throw new Error(`Unknown flag: ${flag}`);
    }
  }

  return result;
}

function splitList(value) {
  return value
    .split(/[,\n;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseDotEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    value = value.replace(/\\n/g, "\n");
    result[key] = value;
  }
  return result;
}

async function readDotEnvFile(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf8");
    return parseDotEnv(content);
  } catch {
    return {};
  }
}

function toBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  return /^(1|true|yes|on)$/i.test(String(value));
}

function humanBytes(bytes) {
  if (!Number.isFinite(bytes)) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function ms(value) {
  return `${Math.round(value)} ms`;
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

function discoverBrowserPath(explicitPath) {
  if (explicitPath && existsSync(explicitPath)) {
    return explicitPath;
  }

  const candidates = [
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROMIUM_PATH,
    process.env.MSEDGE_PATH,
    path.join(process.env.PROGRAMFILES ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    path.join(process.env.PROGRAMFILES ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env["PROGRAMFILES(X86)"] ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.LOCALAPPDATA ?? "", "Microsoft", "Edge", "Application", "msedge.exe")
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }

  for (const binary of ["chrome", "msedge"]) {
    const result = spawnSync("where", [binary], { encoding: "utf8" });
    if (result.status === 0) {
      const first = result.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean);
      if (first) {
        return first;
      }
    }
  }

  return "";
}

async function gatherFiles(rawFiles) {
  const expanded = [];
  const inputs = rawFiles.length > 0 ? rawFiles : [];

  for (const item of inputs) {
    const absolute = resolveRelativePath(item, benchmarkRoot);
    if (!(await pathExists(absolute))) {
      continue;
    }

    const stats = await fs.stat(absolute);
    if (stats.isDirectory()) {
      expanded.push(...(await walkMediaFiles(absolute)));
    } else if (stats.isFile()) {
      if (isBenchmarkMediaFile(absolute)) {
        expanded.push(absolute);
      }
    }
  }

  if (expanded.length > 0) {
    return expanded;
  }

  const fallbackPath = path.join(os.tmpdir(), `aussie-ecolens-benchmark-${Date.now()}.png`);
  await fs.writeFile(fallbackPath, Buffer.from(FALLBACK_PNG_BASE64, "base64"));
  return [fallbackPath];
}

async function walkMediaFiles(rootDir) {
  const found = [];
  const queue = [rootDir];

  while (queue.length > 0) {
    const current = queue.pop();
    if (!current) {
      continue;
    }
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const next = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(next);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      if (isBenchmarkMediaFile(next)) {
        found.push(next);
      }
    }
  }

  return found.sort((left, right) => left.localeCompare(right));
}

function isBenchmarkMediaFile(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  if (normalized.includes("/__MACOSX/") || normalized.includes("/._")) {
    return false;
  }
  const ext = path.extname(filePath).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext);
}

async function waitForDashboard(page, timeoutMs) {
  const uploadButton = page.getByRole("button", { name: "Start upload" });
  await uploadButton.waitFor({ state: "visible", timeout: timeoutMs });
}

async function signInIfNeeded(page, config) {
  const loginEmail = page.locator('input[type="email"]').first();
  const loginButton = page.getByRole("button", { name: "Sign in" });
  const dashboardButton = page.getByRole("button", { name: "Start upload" });
  const newPasswordButton = page.getByRole("button", { name: "Save new password" });

  const alreadySignedIn = await dashboardButton
    .isVisible({ timeout: 3_000 })
    .catch(() => false);
  if (alreadySignedIn) {
    return { loginMs: 0, reusedSession: true };
  }

  await loginEmail.waitFor({ state: "visible", timeout: config.timeoutMs });
  const loginStart = Date.now();
  await loginEmail.fill(config.email);
  await page.locator('input[type="password"]').first().fill(config.password);
  await loginButton.click();

  const dashboardVisible = await dashboardButton
    .waitFor({ state: "visible", timeout: 30_000 })
    .then(() => true)
    .catch(() => false);

  if (!dashboardVisible) {
    const challengeVisible = await newPasswordButton
      .isVisible({ timeout: 2_000 })
      .catch(() => false);
    if (challengeVisible) {
      if (!config.newPassword) {
        throw new Error(
          "Cognito requested a new password. Set BENCH_NEW_PASSWORD or --new-password to continue."
        );
      }
      const newPasswordFields = page.locator('input[type="password"]');
      await newPasswordFields.nth(0).fill(config.newPassword);
      await newPasswordFields.nth(1).fill(config.newPassword);
      await newPasswordButton.click();
      await waitForDashboard(page, 30_000);
    } else {
      throw new Error("Login did not reach the dashboard. Check the email/password and account state.");
    }
  }

  return { loginMs: Date.now() - loginStart, reusedSession: false };
}

async function uploadOne(page, filePath, timeoutMs, mode) {
  const uploadInput = page.locator('input[type="file"]').first();
  const uploadButton = page.getByRole("button", { name: "Start upload" });
  const beforeResults = await page.locator(".results-grid .result-card").count().catch(() => 0);
  const beforeProcessing = await page.locator(".results-grid .processing-placeholder").count().catch(() => 0);
  const stat = await fs.stat(filePath);

  await uploadInput.setInputFiles(filePath);
  const start = Date.now();
  const responsePromise = page.waitForResponse(
    (response) => response.url().includes("/uploads") && response.request().method() === "POST",
    { timeout: timeoutMs }
  );
  await uploadButton.click();
  const uploadResponse = await responsePromise;
  await uploadResponse.finished().catch(() => undefined);
  const responseText = await uploadResponse.text().catch(() => "");
  const responseItems = safeParseJsonArray(responseText);
  const responseTimeMs = Date.now() - start;

  let settledMs = null;
  if (mode === "settle") {
    await waitForProcessingClear(page, timeoutMs);
    settledMs = Date.now() - start;
  }
  const afterResults = await page.locator(".results-grid .result-card").count().catch(() => 0);
  const afterProcessing = await page.locator(".results-grid .processing-placeholder").count().catch(() => 0);
  const statusText = await readStatusText(page);
  const responseItem = responseItems[0] ?? null;
  const tags = responseItem && typeof responseItem.tags === "object" && responseItem.tags ? responseItem.tags : {};
  const predictedTags = Object.entries(tags)
    .filter(([, count]) => typeof count === "number" && Number.isFinite(count))
    .sort((left, right) => {
      const countDiff = right[1] - left[1];
      if (countDiff !== 0) {
        return countDiff;
      }
      return left[0].localeCompare(right[0]);
    });
  const truthSpecies = inferTruthSpecies(filePath);
  const predictedTopTag = predictedTags[0]?.[0] ?? "";
  const predictedTopCount = predictedTags[0]?.[1] ?? 0;
  const truthInPredictedTags = Boolean(truthSpecies && Object.hasOwn(tags, truthSpecies));
  const top1Correct = Boolean(truthSpecies && predictedTopTag && predictedTopTag === truthSpecies);
  const exactTagMatch = Boolean(
    truthSpecies &&
      Object.keys(tags).length === 1 &&
      Object.hasOwn(tags, truthSpecies) &&
      predictedTopCount > 0
  );
  const accuracyEvaluable = Boolean(responseItem && responseItem.status === "ready" && truthSpecies);
  const recognitionFailureReasons = [];
  if (accuracyEvaluable) {
    if (!truthInPredictedTags) {
      recognitionFailureReasons.push("truth_species_missing");
    }
    if (!top1Correct) {
      recognitionFailureReasons.push("top1_mismatch");
    }
    if (!exactTagMatch) {
      recognitionFailureReasons.push("extra_or_missing_tags");
    }
  }
  const recognitionFailure = recognitionFailureReasons.length > 0;

  return {
    file: path.relative(benchmarkRoot, filePath),
    fileName: path.basename(filePath),
    fileSizeBytes: stat.size,
    fileSizeHuman: humanBytes(stat.size),
    beforeResults,
    afterResults,
    beforeProcessing,
    afterProcessing,
    uploadResponseStatus: uploadResponse.status(),
    uploadResponseMs: responseTimeMs,
    uploadSettledMs: settledMs,
    mode,
    accuracyEvaluable,
    truthSpecies,
    predictedTopTag,
    predictedTagCount: Object.keys(tags).length,
    truthInPredictedTags,
    top1Correct,
    exactTagMatch,
    recognitionFailure,
    recognitionFailureReason: recognitionFailure ? recognitionFailureReasons.join("|") : "",
    statusText,
    responsePreview: responseText.slice(0, 500)
  };
}

async function waitForProcessingClear(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const processing = await page.locator(".results-grid .processing-placeholder").count().catch(() => 0);
    if (processing === 0) {
      return;
    }
    await page.waitForTimeout(1_000);
  }
  throw new Error("Upload did not finish processing before the timeout elapsed.");
}

async function readStatusText(page) {
  const status = page.locator(".status").last();
  const visible = await status.isVisible({ timeout: 1_000 }).catch(() => false);
  if (!visible) {
    return "";
  }
  return (await status.textContent().catch(() => ""))?.trim() ?? "";
}

async function ensureUploadTab(page) {
  const uploadButton = page.getByRole("button", { name: "Upload" });
  const startUpload = page.getByRole("button", { name: "Start upload" });
  const ready = await startUpload.isVisible({ timeout: 1_000 }).catch(() => false);
  if (ready) {
    return;
  }
  await uploadButton.click();
  await startUpload.waitFor({ state: "visible", timeout: 10_000 });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`
Usage:
  npm run benchmark:e2e -- --email you@example.com --password secret --files "C:/img1.jpg,C:/img2.jpg"

Options:
  --env-file PATH       Optional dotenv file to load benchmark settings from
  --base-url URL        Website URL to open (defaults to the deployed CloudFront URL)
  --email EMAIL         Cognito email
  --password PASSWORD   Cognito password
  --new-password VALUE  New password if Cognito requests a password reset challenge
  --files LIST         Comma, semicolon, or newline separated file paths
  --output PATH        Output JSON file path
  --browser-path PATH   Explicit Chrome/Edge executable path
  --timeout-ms N       Per-step timeout in milliseconds (default: ${DEFAULT_TIMEOUT_MS})
  --viewport WIDTHxHEIGHT
  --headed             Run with a visible browser
  --repeat-first       Upload the first file twice to observe dedup behavior
  --mode MODE          first-response (default) or settle
`);
    return;
  }

  const explicitEnvFile = args.envFile ?? process.env.BENCH_ENV_FILE;
  const envFiles = [
    explicitEnvFile,
    path.join(benchmarkRoot, ".env.benchmark"),
    path.join(benchmarkRoot, ".env.local"),
  ].filter(Boolean);

  const envFromFiles = {};
  for (const filePath of envFiles) {
    if (await pathExists(filePath)) {
      Object.assign(envFromFiles, await readDotEnvFile(filePath));
    }
  }

  const config = {
    baseUrl:
      args.baseUrl ??
      process.env.BENCH_BASE_URL ??
      process.env.VITE_APP_BASE_URL ??
      envFromFiles.BENCH_BASE_URL ??
      envFromFiles.VITE_APP_BASE_URL ??
      DEFAULT_BASE_URL,
    email: args.email ?? process.env.BENCH_EMAIL ?? envFromFiles.BENCH_EMAIL ?? "",
    password: args.password ?? process.env.BENCH_PASSWORD ?? envFromFiles.BENCH_PASSWORD ?? "",
    newPassword:
      args.newPassword ?? process.env.BENCH_NEW_PASSWORD ?? envFromFiles.BENCH_NEW_PASSWORD ?? "",
    files: args.files ?? splitList(process.env.BENCH_UPLOAD_FILES ?? envFromFiles.BENCH_UPLOAD_FILES ?? ""),
    output:
      args.output ??
      process.env.BENCH_OUTPUT ??
      envFromFiles.BENCH_OUTPUT ??
      path.join("results", `e2e-${new Date().toISOString().replace(/[:.]/g, "-")}.json`),
    browserPath: args.browserPath ?? process.env.BENCH_BROWSER_PATH ?? envFromFiles.BENCH_BROWSER_PATH ?? "",
    timeoutMs: Number(args.timeoutMs ?? process.env.BENCH_TIMEOUT_MS ?? envFromFiles.BENCH_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS),
    headed: toBoolean(args.headed ?? process.env.BENCH_HEADED ?? envFromFiles.BENCH_HEADED, false),
    repeatFirst: toBoolean(args.repeatFirst ?? process.env.BENCH_REPEAT_FIRST ?? envFromFiles.BENCH_REPEAT_FIRST, false),
    mode: normalizeMode(
      args.mode ?? process.env.BENCH_MODE ?? envFromFiles.BENCH_MODE ?? "first-response"
    ),
    viewport: args.viewport ?? { width: 1440, height: 1200 }
  };

  if (!config.email || !config.password) {
    throw new Error(
      "Missing BENCH_EMAIL / BENCH_PASSWORD. Put them in the env file or pass --email and --password."
    );
  }

  const files = await gatherFiles(config.files);
  const browserPath = discoverBrowserPath(config.browserPath);
  if (!browserPath) {
    throw new Error(
      "Could not find a Chrome or Edge executable. Set BENCH_BROWSER_PATH to the browser you want to use."
    );
  }

  const outputPath = resolveRelativePath(config.output, benchmarkRoot);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const browser = await chromium.launch({
    headless: !config.headed,
    executablePath: browserPath
  });

  const context = await browser.newContext({
    viewport: config.viewport,
    ignoreHTTPSErrors: true
  });
  const page = await context.newPage();

  const run = {
    startedAt: new Date().toISOString(),
    baseUrl: config.baseUrl,
    browser: path.basename(browserPath),
    headless: !config.headed,
    mode: config.mode,
    timeoutMs: config.timeoutMs,
    viewport: config.viewport,
    files: [],
    login: null,
    uploads: [],
    recognitionFailures: [],
    summary: {}
  };

  try {
    const navigationStart = Date.now();
    await page.goto(config.baseUrl, { waitUntil: "domcontentloaded", timeout: config.timeoutMs });
    const initialLoadMs = Date.now() - navigationStart;

    const login = await signInIfNeeded(page, config);
    run.login = {
      ...login,
      navigationMs: initialLoadMs
    };

    await ensureUploadTab(page);
    run.files = await Promise.all(
      files.map(async (file) => {
        const stat = await fs.stat(file);
        return {
          path: path.relative(benchmarkRoot, file),
          name: path.basename(file),
          bytes: stat.size,
          bytesHuman: humanBytes(stat.size)
        };
      })
    );

    for (const file of files) {
      const uploadResult = await uploadOne(page, file, config.timeoutMs, config.mode);
      run.uploads.push(uploadResult);
    }

    if (config.repeatFirst && files.length > 0) {
      const duplicateResult = await uploadOne(page, files[0], config.timeoutMs, config.mode);
      run.uploads.push({
        ...duplicateResult,
        duplicateOf: path.relative(benchmarkRoot, files[0])
      });
    }

    run.recognitionFailures = run.uploads
      .filter((entry) => entry.recognitionFailure)
      .map((entry) => ({
        file: entry.file,
        fileName: entry.fileName,
        fileSizeHuman: entry.fileSizeHuman,
        truthSpecies: entry.truthSpecies,
        predictedTopTag: entry.predictedTopTag,
        predictedTagCount: entry.predictedTagCount,
        truthInPredictedTags: entry.truthInPredictedTags,
        top1Correct: entry.top1Correct,
        exactTagMatch: entry.exactTagMatch,
        recognitionFailureReason: entry.recognitionFailureReason,
        statusText: entry.statusText,
        responsePreview: entry.responsePreview
      }));

    run.summary = buildSummary(run);
  } finally {
    run.finishedAt = new Date().toISOString();
    await browser.close().catch(() => undefined);
    await fs.writeFile(outputPath, JSON.stringify(run, null, 2), "utf8");
  }

  console.log("Benchmark complete.");
  console.log(`Output: ${config.output}`);
  console.log(`Base URL: ${config.baseUrl}`);
  console.log(`Browser: ${browserPath}`);
  console.log(`Mode: ${config.mode}`);
  console.log("");
  console.table(run.summary);
}

function buildSummary(run) {
  const uploadResponseMs = run.uploads.map((entry) => entry.uploadResponseMs);
  const uploadSettledMs = run.uploads.map((entry) => entry.uploadSettledMs).filter(isFiniteNumber);
  const responseStatuses = run.uploads.map((entry) => entry.uploadResponseStatus);

  const dedupCandidates = run.uploads.filter((entry) => entry.duplicateOf);
  const dedupElapsedMs = dedupCandidates.map((entry) => entry.uploadSettledMs);
  const accuracySource = run.uploads.filter((entry) => entry.accuracyEvaluable);
  const recognitionFailures = accuracySource.filter((entry) => entry.recognitionFailure);

  return {
    files: run.uploads.length,
    uploadResponseAvgMs: average(uploadResponseMs),
    uploadResponseP95Ms: percentile(uploadResponseMs, 0.95),
    uploadSettledAvgMs: average(uploadSettledMs),
    uploadSettledP95Ms: percentile(uploadSettledMs, 0.95),
    successRate: ratio(responseStatuses.filter((code) => code >= 200 && code < 300).length, responseStatuses.length),
    dedupRuns: dedupCandidates.length,
    dedupAvgMs: average(dedupElapsedMs),
    accuracySamples: accuracySource.length,
    top1Accuracy: ratio(accuracySource.filter((entry) => entry.top1Correct).length, accuracySource.length),
    speciesHitRate: ratio(accuracySource.filter((entry) => entry.truthInPredictedTags).length, accuracySource.length),
    exactTagMatchRate: ratio(accuracySource.filter((entry) => entry.exactTagMatch).length, accuracySource.length),
    recognitionFailureCount: recognitionFailures.length,
    recognitionFailureRate: ratio(recognitionFailures.length, accuracySource.length)
  };
}

function average(values) {
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentile(values, pct) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * pct) - 1));
  return sorted[index];
}

function ratio(numerator, denominator) {
  if (denominator === 0) {
    return 0;
  }
  return numerator / denominator;
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  if (mode === "settle" || mode === "settled" || mode === "complete" || mode === "completion") {
    return "settle";
  }
  return "first-response";
}

function safeParseJsonArray(value) {
  if (!value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function inferTruthSpecies(filePath) {
  const name = path.basename(filePath, path.extname(filePath));
  return name.replace(/_\d+$/u, "");
}

function resolveRelativePath(inputPath, baseDir) {
  if (!inputPath) {
    return inputPath;
  }
  if (path.isAbsolute(inputPath)) {
    return inputPath;
  }
  return path.resolve(baseDir, inputPath);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
