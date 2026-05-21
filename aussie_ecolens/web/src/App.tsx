import { useState } from "react";
import { useAppAuth } from "./auth/AuthContext";
import { PageShell } from "./components/PageShell";
import type { SettingsAction } from "./components/UserSettingsMenu";
import { StatusMessage } from "./components/StatusMessage";
import { getMissingConfigKeys } from "./config/env";
import { AuthPage } from "./pages/AuthPage";
import { ChangePasswordPage } from "./pages/ChangePasswordPage";
import { ConfirmPage } from "./pages/ConfirmPage";
import { EditProfilePage } from "./pages/EditProfilePage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { DashboardPage } from "./pages/DashboardPage";

type AuthView = "login" | "confirm" | "forgot_password";
type AccountView = "dashboard" | "profile" | "password";

export function App() {
  const { isAuthenticated, accessToken, displayName, setDisplayName, signOut } = useAppAuth();
  const missingConfig = getMissingConfigKeys();
  const [authView, setAuthView] = useState<AuthView>("login");
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState("");
  const [accountView, setAccountView] = useState<AccountView>("dashboard");

  if (!isAuthenticated) {
    if (authView === "forgot_password") {
      return (
        <ForgotPasswordPage
          initialEmail={pendingConfirmEmail}
          onBack={() => setAuthView("login")}
          onResetComplete={() => setAuthView("login")}
        />
      );
    }

    if (authView === "confirm") {
      return (
        <ConfirmPage
          initialEmail={pendingConfirmEmail}
          onBack={() => setAuthView("login")}
          onConfirmed={() => {
            setAuthView("login");
            setPendingConfirmEmail("");
          }}
        />
      );
    }

    return (
      <AuthPage
        initialEmail={pendingConfirmEmail}
        onNeedConfirm={(email) => {
          setPendingConfirmEmail(email);
          setAuthView("confirm");
        }}
        onForgotPassword={(email) => {
          setPendingConfirmEmail(email);
          setAuthView("forgot_password");
        }}
      />
    );
  }

  function handleSettingsAction(action: SettingsAction) {
    if (action === "signout") {
      signOut();
      setAccountView("dashboard");
      return;
    }
    if (action === "profile") {
      setAccountView("profile");
      return;
    }
    setAccountView("password");
  }

  let mainContent = <DashboardPage accessToken={accessToken} />;
  if (accountView === "profile") {
    mainContent = (
      <EditProfilePage
        accessToken={accessToken}
        onBack={() => setAccountView("dashboard")}
        onProfileUpdated={setDisplayName}
      />
    );
  } else if (accountView === "password") {
    mainContent = (
      <ChangePasswordPage accessToken={accessToken} onBack={() => setAccountView("dashboard")} />
    );
  }

  return (
    <PageShell displayName={displayName} onSettingsAction={handleSettingsAction}>
      {missingConfig.length > 0 && (
        <StatusMessage type="error">Some platform settings are missing.</StatusMessage>
      )}
      {mainContent}
    </PageShell>
  );
}
