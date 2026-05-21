import {
  ChangePasswordCommand,
  CognitoIdentityProviderClient,
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  ForgotPasswordCommand,
  GetUserCommand,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
  SignUpCommand,
  UpdateUserAttributesCommand
} from "@aws-sdk/client-cognito-identity-provider";
import { env, getCognitoRegion } from "../config/env";
import {
  buildDisplayName,
  clearStoredUserProfile,
  persistUserProfile,
  syncProfileFromIdToken,
  type UserProfile
} from "./userProfile";

const cognitoClient = new CognitoIdentityProviderClient({
  region: getCognitoRegion()
});

export const AUTH_STORAGE_KEYS = {
  accessToken: "accessToken",
  idToken: "idToken",
  refreshToken: "refreshToken",
  userEmail: "userEmail"
} as const;

export type SignInOutcome =
  | { status: "authenticated" }
  | { status: "new_password_required"; session: string; username: string };

export function getStoredAccessToken() {
  return sessionStorage.getItem(AUTH_STORAGE_KEYS.accessToken) ?? "";
}

export function clearAuthSession() {
  sessionStorage.removeItem(AUTH_STORAGE_KEYS.accessToken);
  sessionStorage.removeItem(AUTH_STORAGE_KEYS.idToken);
  sessionStorage.removeItem(AUTH_STORAGE_KEYS.refreshToken);
  sessionStorage.removeItem(AUTH_STORAGE_KEYS.userEmail);
  clearStoredUserProfile();
}

function persistAuthResult(
  tokens: { AccessToken?: string; IdToken?: string; RefreshToken?: string },
  email: string
) {
  if (tokens.AccessToken) {
    sessionStorage.setItem(AUTH_STORAGE_KEYS.accessToken, tokens.AccessToken);
  }
  if (tokens.IdToken) {
    sessionStorage.setItem(AUTH_STORAGE_KEYS.idToken, tokens.IdToken);
  }
  if (tokens.RefreshToken) {
    sessionStorage.setItem(AUTH_STORAGE_KEYS.refreshToken, tokens.RefreshToken);
  }
  sessionStorage.setItem(AUTH_STORAGE_KEYS.userEmail, email);
  if (tokens.IdToken) {
    syncProfileFromIdToken(tokens.IdToken, email);
  }
}

function mapAttributes(attributes: { Name?: string; Value?: string }[] | undefined) {
  const map = new Map<string, string>();
  for (const attribute of attributes ?? []) {
    if (attribute.Name && attribute.Value !== undefined) {
      map.set(attribute.Name, attribute.Value);
    }
  }
  return map;
}

export async function fetchUserProfile(accessToken: string): Promise<UserProfile> {
  const command = new GetUserCommand({ AccessToken: accessToken });
  const response = await cognitoClient.send(command);
  const attrs = mapAttributes(response.UserAttributes);
  const email = attrs.get("email") ?? sessionStorage.getItem(AUTH_STORAGE_KEYS.userEmail) ?? "";
  const givenName = attrs.get("given_name") ?? "";
  const familyName = attrs.get("family_name") ?? "";
  const displayName = persistUserProfile({ email, givenName, familyName });
  return { email, givenName, familyName, displayName };
}

export async function updateUserProfile(
  accessToken: string,
  firstName: string,
  lastName: string
) {
  const command = new UpdateUserAttributesCommand({
    AccessToken: accessToken,
    UserAttributes: [
      { Name: "given_name", Value: firstName },
      { Name: "family_name", Value: lastName },
      { Name: "name", Value: `${firstName} ${lastName}`.trim() }
    ]
  });

  await cognitoClient.send(command);
  const email = sessionStorage.getItem(AUTH_STORAGE_KEYS.userEmail) ?? "";
  return persistUserProfile({
    email,
    givenName: firstName,
    familyName: lastName,
    displayName: buildDisplayName(firstName, lastName, email)
  });
}

export function formatCognitoError(error: unknown) {
  if (error instanceof Error) {
    const name = error.name ? `${error.name}: ` : "";
    return `${name}${error.message}`;
  }
  return "Something went wrong. Please try again.";
}

export async function signIn(email: string, password: string): Promise<SignInOutcome> {
  const command = new InitiateAuthCommand({
    AuthFlow: "USER_PASSWORD_AUTH",
    ClientId: env.cognitoClientId,
    AuthParameters: {
      USERNAME: email,
      PASSWORD: password
    }
  });

  const response = await cognitoClient.send(command);

  if (response.AuthenticationResult?.AccessToken) {
    persistAuthResult(response.AuthenticationResult, email);
    return { status: "authenticated" };
  }

  if (response.ChallengeName === "NEW_PASSWORD_REQUIRED" && response.Session) {
    return {
      status: "new_password_required",
      session: response.Session,
      username: email
    };
  }

  throw new Error("Sign in did not return tokens or a supported challenge.");
}

export async function completeNewPasswordChallenge(
  username: string,
  session: string,
  newPassword: string
) {
  const command = new RespondToAuthChallengeCommand({
    ClientId: env.cognitoClientId,
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: session,
    ChallengeResponses: {
      USERNAME: username,
      NEW_PASSWORD: newPassword
    }
  });

  const response = await cognitoClient.send(command);
  if (!response.AuthenticationResult?.AccessToken) {
    throw new Error("Password was not updated. Please try again.");
  }

  persistAuthResult(response.AuthenticationResult, username);
}

export async function signUp(
  email: string,
  password: string,
  firstName: string,
  lastName: string
) {
  const command = new SignUpCommand({
    ClientId: env.cognitoClientId,
    Username: email,
    Password: password,
    UserAttributes: [
      { Name: "email", Value: email },
      { Name: "given_name", Value: firstName },
      { Name: "family_name", Value: lastName },
      { Name: "name", Value: `${firstName} ${lastName}`.trim() }
    ]
  });

  return cognitoClient.send(command);
}

export async function confirmSignUp(email: string, code: string) {
  const command = new ConfirmSignUpCommand({
    ClientId: env.cognitoClientId,
    Username: email,
    ConfirmationCode: code
  });

  await cognitoClient.send(command);
}

export async function requestPasswordReset(email: string) {
  const command = new ForgotPasswordCommand({
    ClientId: env.cognitoClientId,
    Username: email
  });

  await cognitoClient.send(command);
}

export async function confirmPasswordReset(email: string, code: string, newPassword: string) {
  const command = new ConfirmForgotPasswordCommand({
    ClientId: env.cognitoClientId,
    Username: email,
    ConfirmationCode: code,
    Password: newPassword
  });

  await cognitoClient.send(command);
}

export async function changePassword(
  accessToken: string,
  currentPassword: string,
  newPassword: string
) {
  const command = new ChangePasswordCommand({
    AccessToken: accessToken,
    PreviousPassword: currentPassword,
    ProposedPassword: newPassword
  });

  await cognitoClient.send(command);
}
