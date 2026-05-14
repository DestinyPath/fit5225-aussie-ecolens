import { useAuth } from "react-oidc-context";
import { getMissingConfigKeys } from "./config/env";
import { PageShell } from "./components/PageShell";
import { StatusMessage } from "./components/StatusMessage";
import { DashboardPage } from "./pages/DashboardPage";

export function App() {
  const auth = useAuth();
  const missingConfig = getMissingConfigKeys();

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

          {auth.error && <StatusMessage type="error">{auth.error.message}</StatusMessage>}
          {missingConfig.length > 0 && (
            <StatusMessage type="error">Sign-in is not configured yet.</StatusMessage>
          )}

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
    <PageShell userLabel={userLabel} onSignOut={() => void auth.signoutRedirect()}>
      {missingConfig.length > 0 && (
        <StatusMessage type="error">Some platform settings are missing.</StatusMessage>
      )}
      <DashboardPage accessToken={auth.user?.access_token ?? ""} />
    </PageShell>
  );
}
