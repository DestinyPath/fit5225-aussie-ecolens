import { useEffect, useMemo, useState } from "react";
import { useAuth } from "react-oidc-context";
import { buildCognitoLogoutUrl } from "./auth/cognitoLogout";
import { env, getMissingConfigKeys } from "./config/env";
import { PageShell } from "./components/PageShell";
import { StatusMessage } from "./components/StatusMessage";
import { DashboardPage } from "./pages/DashboardPage";

function readOAuthRedirectError() {
  const params = new URLSearchParams(window.location.search);
  return params.get("error_description") ?? params.get("error");
}

export function App() {
  const auth = useAuth();
  const missingConfig = getMissingConfigKeys();
  const [redirectError, setRedirectError] = useState<string | null>(() => readOAuthRedirectError());

  useEffect(() => {
    const message = readOAuthRedirectError();
    if (message) {
      setRedirectError(message);
    }
    if (auth.isAuthenticated && /[?&]code=/.test(window.location.search)) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [auth.isAuthenticated, auth.error]);

  const signInError = useMemo(() => {
    if (auth.error?.message) {
      return auth.error.message;
    }
    return redirectError;
  }, [auth.error, redirectError]);

  async function handleSignOut() {
    const logoutUri =
      typeof window !== "undefined" ? window.location.origin : env.cognitoLogoutUri;
    try {
      await auth.removeUser();
    } catch {
      // Clear local session even if storage cleanup fails.
    }
    window.location.assign(buildCognitoLogoutUrl(logoutUri));
  }

  if (auth.isLoading) {
    return (
      <div className="centered-page">
        <div className="login-card">
          <p className="eyebrow">Aussie EcoLens</p>
          <h1>Preparing your workspace</h1>
          <p>Securing the wildlife observation dashboard.</p>
        </div>
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <div className="centered-page">
        <section className="login-card">
          <div className="brand-mark">AE</div>
          <p className="eyebrow">Aussie EcoLens</p>
          <h1>AI-powered wildlife observation, built for field teams.</h1>
          <p>Upload media, discover species, curate records, and monitor wildlife activity from a secure dashboard.</p>

          {signInError && <StatusMessage type="error">{signInError}</StatusMessage>}
          {missingConfig.length > 0 && (
            <StatusMessage type="error">Sign-in is not configured yet.</StatusMessage>
          )}
          <p className="muted">
            Cognito client: <code>{env.cognitoClientId || "not set"}</code>
          </p>

          <button type="button" onClick={() => void auth.signinRedirect()} disabled={missingConfig.length > 0}>
            Sign in with Cognito
          </button>
          <div className="login-highlights">
            <span>Protected access</span>
            <span>Image & video search</span>
            <span>Species alerts</span>
          </div>
        </section>
      </div>
    );
  }

  const userLabel =
    (typeof auth.user?.profile.email === "string" && auth.user.profile.email) ||
    (typeof auth.user?.profile["cognito:username"] === "string" && auth.user.profile["cognito:username"]) ||
    "Signed in";

  return (
    <PageShell userLabel={userLabel} onSignOut={() => void handleSignOut()}>
      {missingConfig.length > 0 && (
        <StatusMessage type="error">Some platform settings are missing.</StatusMessage>
      )}
      <DashboardPage accessToken={auth.user?.access_token ?? ""} />
    </PageShell>
  );
}
