import { useState, type FormEvent } from "react";
import { StatusMessage } from "../components/StatusMessage";
import { useAppAuth } from "../auth/AuthContext";
import { formatCognitoError, signUp } from "../auth/cognitoAuth";
import { getMissingConfigKeys } from "../config/env";

interface AuthPageProps {
  initialEmail?: string;
  onNeedConfirm: (email: string) => void;
  onForgotPassword: (email: string) => void;
}

export function AuthPage({ initialEmail = "", onNeedConfirm, onForgotPassword }: AuthPageProps) {
  const { signIn, completeNewPassword } = useAppAuth();
  const missingConfig = getMissingConfigKeys();
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState(initialEmail);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordChallenge, setPasswordChallenge] = useState<{
    session: string;
    username: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (missingConfig.length > 0) {
      setError("Sign-in is not configured yet. Check your environment variables.");
      return;
    }

    if (passwordChallenge) {
      if (newPassword !== confirmNewPassword) {
        setError("New passwords do not match.");
        return;
      }
      setBusy(true);
      try {
        await completeNewPassword(passwordChallenge.username, passwordChallenge.session, newPassword);
        setPasswordChallenge(null);
      } catch (err) {
        setError(formatCognitoError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (isSignUp && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (isSignUp) {
        await signUp(email.trim(), password, firstName.trim(), lastName.trim());
        onNeedConfirm(email.trim());
      } else {
        const outcome = await signIn(email.trim(), password);
        if (outcome.status === "new_password_required") {
          setPasswordChallenge({
            session: outcome.session,
            username: outcome.username
          });
          setError(null);
        }
      }
    } catch (err) {
      setError(formatCognitoError(err));
    } finally {
      setBusy(false);
    }
  }

  const showNewPasswordForm = Boolean(passwordChallenge);

  return (
    <div className="centered-page">
      <section className="login-card">
        <div className="brand-mark">AE</div>
        <p className="eyebrow">Aussie EcoLens</p>
        <h1>
          {showNewPasswordForm
            ? "Set your new password"
            : isSignUp
              ? "Create your field account"
              : "Sign in to your workspace"}
        </h1>
        <p>
          {showNewPasswordForm
            ? "Cognito requires a new password before you can access the dashboard. Choose a permanent password to continue."
            : isSignUp
              ? "Register with your email, first name, last name, and password. Cognito will email you to verify your address."
              : "Sign in with your email and password. Use your temporary password if this is your first login after registration."}
        </p>

        {error && <StatusMessage type="error">{error}</StatusMessage>}
        {missingConfig.length > 0 && (
          <StatusMessage type="error">Sign-in is not configured yet.</StatusMessage>
        )}

        <form className="auth-form-stack" onSubmit={(event) => void handleSubmit(event)}>
          {!showNewPasswordForm && (
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </label>
          )}

          {isSignUp && !showNewPasswordForm && (
            <>
              <label>
                First name
                <input
                  type="text"
                  value={firstName}
                  onChange={(event) => setFirstName(event.target.value)}
                  placeholder="First name"
                  autoComplete="given-name"
                  required
                />
              </label>
              <label>
                Last name
                <input
                  type="text"
                  value={lastName}
                  onChange={(event) => setLastName(event.target.value)}
                  placeholder="Last name"
                  autoComplete="family-name"
                  required
                />
              </label>
            </>
          )}

          {!showNewPasswordForm ? (
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Password"
                autoComplete={isSignUp ? "new-password" : "current-password"}
                required
              />
            </label>
          ) : (
            <>
              <label>
                New password
                <input
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="New password"
                  autoComplete="new-password"
                  required
                />
              </label>
              <label>
                Confirm new password
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(event) => setConfirmNewPassword(event.target.value)}
                  placeholder="Confirm new password"
                  autoComplete="new-password"
                  required
                />
              </label>
            </>
          )}

          {isSignUp && !showNewPasswordForm && (
            <label>
              Confirm password
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Confirm password"
                autoComplete="new-password"
                required
              />
            </label>
          )}

          <button type="submit" disabled={busy || missingConfig.length > 0}>
            {busy
              ? "Please wait…"
              : showNewPasswordForm
                ? "Save new password"
                : isSignUp
                  ? "Create account"
                  : "Sign in"}
          </button>
        </form>

        {!showNewPasswordForm && (
          <>
            <button
              type="button"
              className="text-link-button"
              onClick={() => {
                setIsSignUp((value) => !value);
                setError(null);
              }}
            >
              {isSignUp ? "Already have an account? Sign in" : "Need an account? Create one"}
            </button>
            {!isSignUp && (
              <button
                type="button"
                className="text-link-button"
                onClick={() => onForgotPassword(email.trim())}
              >
                Forgot your password?
              </button>
            )}
          </>
        )}

        <div className="login-highlights">
          <span>Protected access</span>
          <span>Image & video search</span>
          <span>Species alerts</span>
        </div>
      </section>
    </div>
  );
}
