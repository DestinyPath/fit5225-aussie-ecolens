export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? "",
  cognitoRegion: import.meta.env.VITE_COGNITO_REGION ?? "",
  cognitoAuthority: import.meta.env.VITE_COGNITO_AUTHORITY ?? "",
  cognitoClientId: import.meta.env.VITE_COGNITO_CLIENT_ID ?? "",
  cognitoHostedUiDomain: import.meta.env.VITE_COGNITO_HOSTED_UI_DOMAIN ?? "",
  cognitoRedirectUri: import.meta.env.VITE_COGNITO_REDIRECT_URI ?? window.location.origin,
  cognitoLogoutUri: import.meta.env.VITE_COGNITO_LOGOUT_URI ?? window.location.origin
};

/** e.g. https://cognito-idp.ap-southeast-2.amazonaws.com/poolId → ap-southeast-2 */
export function getCognitoRegion() {
  if (env.cognitoRegion) {
    return env.cognitoRegion;
  }
  const match = env.cognitoAuthority.match(/cognito-idp\.([^.]+)\.amazonaws\.com/);
  return match?.[1] ?? "ap-southeast-2";
}

export function getMissingConfigKeys() {
  return Object.entries({
    VITE_API_BASE_URL: env.apiBaseUrl,
    VITE_COGNITO_AUTHORITY: env.cognitoAuthority,
    VITE_COGNITO_CLIENT_ID: env.cognitoClientId
  })
    .filter(([, value]) => !value)
    .map(([key]) => key);
}
