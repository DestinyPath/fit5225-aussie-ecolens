import { useState, type FormEvent } from "react";
import { StatusMessage } from "../components/StatusMessage";
import {
  confirmPasswordReset,
  formatCognitoError,
  requestPasswordReset
} from "../auth/cognitoAuth";
import { getMissingConfigKeys } from "../config/env";

interface ForgotPasswordPageProps {
  initialEmail?: string;
  onBack: () => void;
  onResetComplete: () => void;
}

export function ForgotPasswordPage({
  initialEmail = "",
  onBack,
  onResetComplete
}: ForgotPasswordPageProps) {
  const missingConfig = getMissingConfigKeys();
  const [step, setStep] = useState<"request" | "reset">("request");
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleRequestCode(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (missingConfig.length > 0) {
      setError("Sign-in is not configured yet.");
      return;
    }

    setBusy(true);
    try {
      await requestPasswordReset(email.trim());
      setSuccess("A reset code was sent to your email. The email may be in your spam or junk folder.");
      setStep("reset");
    } catch (err) {
      setError(formatCognitoError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      await confirmPasswordReset(email.trim(), code.trim(), newPassword);
      setSuccess("Password updated. You can sign in with your new password.");
      setTimeout(() => onResetComplete(), 1200);
    } catch (err) {
      setError(formatCognitoError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="centered-page">
      <section className="login-card">
        <div className="brand-mark">AE</div>
        <p className="eyebrow">Aussie EcoLens</p>
        <h1>{step === "request" ? "Forgot your password?" : "Set a new password"}</h1>
        <p>
          {step === "request"
            ? "Enter your account email and we will send a verification code to reset your password."
            : "Enter the code from your email and choose a new password."}
        </p>

        {error && <StatusMessage type="error">{error}</StatusMessage>}
        {success && <StatusMessage type="success">{success}</StatusMessage>}

        {step === "request" ? (
          <form className="auth-form-stack" onSubmit={(event) => void handleRequestCode(event)}>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </label>
            <button type="submit" disabled={busy || missingConfig.length > 0}>
              {busy ? "Sending…" : "Send reset code"}
            </button>
          </form>
        ) : (
          <form className="auth-form-stack" onSubmit={(event) => void handleResetPassword(event)}>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              Verification code
              <input
                type="text"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Code from email"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <label>
              Confirm new password
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <button type="submit" disabled={busy || missingConfig.length > 0}>
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}

        <button type="button" className="text-link-button" onClick={onBack}>
          Back to sign in
        </button>
      </section>
    </div>
  );
}
