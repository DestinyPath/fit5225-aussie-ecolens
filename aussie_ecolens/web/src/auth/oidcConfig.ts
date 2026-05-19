import type { AuthProviderProps } from "react-oidc-context";
import { env } from "../config/env";

// Use the live site origin so CloudFront URL changes do not require a rebuild.
const appOrigin =
  typeof window !== "undefined" && window.location.origin
    ? window.location.origin
    : env.cognitoRedirectUri;

export const cognitoAuthConfig: AuthProviderProps = {
  authority: env.cognitoAuthority,
  client_id: env.cognitoClientId,
  redirect_uri: appOrigin,
  post_logout_redirect_uri: appOrigin,
  response_type: "code",
  // Must match Cognito app client → Login pages → OpenID Connect scopes exactly.
  scope: "openid email profile"
};
