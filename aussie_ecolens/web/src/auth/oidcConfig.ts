import type { AuthProviderProps } from "react-oidc-context";
import { env } from "../config/env";

export const cognitoAuthConfig: AuthProviderProps = {
  authority: env.cognitoAuthority,
  client_id: env.cognitoClientId,
  redirect_uri: env.cognitoRedirectUri,
  post_logout_redirect_uri: env.cognitoLogoutUri,
  response_type: "code",
  scope: "phone openid email"
};
