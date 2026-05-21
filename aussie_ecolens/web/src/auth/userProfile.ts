import { AUTH_STORAGE_KEYS } from "./cognitoAuth";

export const PROFILE_STORAGE_KEYS = {
  displayName: "userDisplayName",
  givenName: "userGivenName",
  familyName: "userFamilyName"
} as const;

export interface UserProfile {
  email: string;
  givenName: string;
  familyName: string;
  displayName: string;
}

function decodeJwtPayload(idToken: string): Record<string, unknown> | null {
  try {
    const segment = idToken.split(".")[1];
    if (!segment) {
      return null;
    }
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(normalized);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function buildDisplayName(givenName: string, familyName: string, email: string) {
  const full = `${givenName} ${familyName}`.trim();
  if (full) {
    return full;
  }
  const local = email.split("@")[0]?.trim();
  return local || "User";
}

export function persistUserProfile(profile: Omit<UserProfile, "displayName"> & { displayName?: string }) {
  const displayName = profile.displayName ?? buildDisplayName(profile.givenName, profile.familyName, profile.email);
  sessionStorage.setItem(PROFILE_STORAGE_KEYS.displayName, displayName);
  sessionStorage.setItem(PROFILE_STORAGE_KEYS.givenName, profile.givenName);
  sessionStorage.setItem(PROFILE_STORAGE_KEYS.familyName, profile.familyName);
  return displayName;
}

export function syncProfileFromIdToken(idToken: string, fallbackEmail: string) {
  const claims = decodeJwtPayload(idToken);
  const email =
    (typeof claims?.email === "string" && claims.email) ||
    fallbackEmail;
  const givenName = (typeof claims?.given_name === "string" && claims.given_name) || "";
  const familyName = (typeof claims?.family_name === "string" && claims.family_name) || "";
  return persistUserProfile({ email, givenName, familyName });
}

export function getStoredUserProfile(): UserProfile {
  const email = sessionStorage.getItem(AUTH_STORAGE_KEYS.userEmail) ?? "";
  const givenName = sessionStorage.getItem(PROFILE_STORAGE_KEYS.givenName) ?? "";
  const familyName = sessionStorage.getItem(PROFILE_STORAGE_KEYS.familyName) ?? "";
  const storedDisplay = sessionStorage.getItem(PROFILE_STORAGE_KEYS.displayName) ?? "";
  const displayName = storedDisplay || buildDisplayName(givenName, familyName, email);
  return { email, givenName, familyName, displayName };
}

export function clearStoredUserProfile() {
  sessionStorage.removeItem(PROFILE_STORAGE_KEYS.displayName);
  sessionStorage.removeItem(PROFILE_STORAGE_KEYS.givenName);
  sessionStorage.removeItem(PROFILE_STORAGE_KEYS.familyName);
}
