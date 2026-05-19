import { env } from "../config/env";

/**
 * Derive Cognito Hosted UI domain from the IdP issuer URL.
 * Pool id ap-southeast-2_b2sdoex0b → ap-southeast-2b2sdoex0b.auth.ap-southeast-2.amazoncognito.com
 */
export function cognitoHostedUiDomain(): string {
  if (env.cognitoHostedUiDomain) {
    return env.cognitoHostedUiDomain.replace(/\/$/, "");
  }

  const issuer = env.cognitoAuthority.replace(/\/$/, "");
  const poolId = issuer.split("/").pop() ?? "";
  const region = poolId.includes("_") ? poolId.split("_")[0] : "ap-southeast-2";
  const prefix = poolId.replace(/_/g, "");
  return `https://${prefix}.auth.${region}.amazoncognito.com`;
}

export function buildCognitoLogoutUrl(logoutUri?: string): string {
  const redirectUri = encodeURIComponent(logoutUri ?? window.location.origin);
  const clientId = encodeURIComponent(env.cognitoClientId);
  return `${cognitoHostedUiDomain()}/logout?client_id=${clientId}&logout_uri=${redirectUri}`;
}
