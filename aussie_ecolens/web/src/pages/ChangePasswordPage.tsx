import { useState, type FormEvent } from "react";
import { StatusMessage } from "../components/StatusMessage";
import { changePassword, formatCognitoError } from "../auth/cognitoAuth";

interface ChangePasswordPageProps {
  accessToken: string;
  onBack: () => void;
}

export function ChangePasswordPage({ accessToken, onBack }: ChangePasswordPageProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setBusy(true);
    try {
      await changePassword(accessToken, currentPassword, newPassword);
      setSuccess("Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setTimeout(() => onBack(), 1200);
    } catch (err) {
      setError(formatCognitoError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard">
      <section className="tool-panel">
        <p className="eyebrow">Account</p>
        <h2>Change password</h2>
        <p className="muted">
          Update your password while signed in. You will need your current password.
        </p>

        {error && <StatusMessage type="error">{error}</StatusMessage>}
        {success && <StatusMessage type="success">{success}</StatusMessage>}

        <form className="auth-form-stack auth-form-stack--light" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            Current password
            <input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            New password
            <input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </label>
          <div className="form-actions-row">
            <button type="submit" disabled={busy}>
              {busy ? "Updating…" : "Update password"}
            </button>
            <button type="button" className="secondary-button" onClick={onBack} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
