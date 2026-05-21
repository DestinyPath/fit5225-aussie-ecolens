import { useState, type FormEvent } from "react";
import { StatusMessage } from "../components/StatusMessage";
import { confirmSignUp, formatCognitoError } from "../auth/cognitoAuth";
import { getMissingConfigKeys } from "../config/env";

interface ConfirmPageProps {
  initialEmail: string;
  onBack: () => void;
  onConfirmed: () => void;
}

export function ConfirmPage({ initialEmail, onBack, onConfirmed }: ConfirmPageProps) {
  const missingConfig = getMissingConfigKeys();
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (missingConfig.length > 0) {
      setError("Sign-in is not configured yet.");
      return;
    }

    setBusy(true);
    try {
      await confirmSignUp(email.trim(), code.trim());
      setSuccess("Account confirmed. You can sign in now.");
      setTimeout(() => onConfirmed(), 1200);
    } catch (err) {
      setError(formatCognitoError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="centered-page">
      <section className="login-card">
        <div className="brand-mark">AE</div>
        <p className="eyebrow">Aussie EcoLens</p>
        <h1>Verify your email</h1>
        <p>
          Cognito sent a verification code to your email. Enter it below, then sign in with your
          password. The email may be in your spam or junk folder.
        </p>

        {error && <StatusMessage type="error">{error}</StatusMessage>}
        {success && <StatusMessage type="success">{success}</StatusMessage>}

        <form className="auth-form-stack" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
            />
          </label>
          <label>
            Verification code
            <input
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
            />
          </label>
          <button type="submit" disabled={busy || missingConfig.length > 0}>
            {busy ? "Confirming…" : "Confirm account"}
          </button>
        </form>

        <button type="button" className="text-link-button" onClick={onBack}>
          Back to sign in
        </button>
      </section>
    </div>
  );
}
