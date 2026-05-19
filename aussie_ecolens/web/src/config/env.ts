export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? "",
  cognitoAuthority: import.meta.env.VITE_COGNITO_AUTHORITY ?? "",
  cognitoClientId: import.meta.env.VITE_COGNITO_CLIENT_ID ?? "",
  cognitoHostedUiDomain: import.meta.env.VITE_COGNITO_HOSTED_UI_DOMAIN ?? "",
  cognitoRedirectUri: import.meta.env.VITE_COGNITO_REDIRECT_URI ?? window.location.origin,
  cognitoLogoutUri: import.meta.env.VITE_COGNITO_LOGOUT_URI ?? window.location.origin
};

export function getMissingConfigKeys() {
  return Object.entries({
    VITE_API_BASE_URL: env.apiBaseUrl,
    VITE_COGNITO_AUTHORITY: env.cognitoAuthority,
    VITE_COGNITO_CLIENT_ID: env.cognitoClientId
  })
    .filter(([, value]) => !value)
    .map(([key]) => key);
}
