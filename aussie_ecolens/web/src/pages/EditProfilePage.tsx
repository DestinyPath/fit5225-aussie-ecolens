import { useEffect, useState, type FormEvent } from "react";
import { StatusMessage } from "../components/StatusMessage";
import { fetchUserProfile, formatCognitoError, updateUserProfile } from "../auth/cognitoAuth";

interface EditProfilePageProps {
  accessToken: string;
  onBack: () => void;
  onProfileUpdated: (displayName: string) => void;
}

export function EditProfilePage({ accessToken, onBack, onProfileUpdated }: EditProfilePageProps) {
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const profile = await fetchUserProfile(accessToken);
        if (!cancelled) {
          setEmail(profile.email);
          setFirstName(profile.givenName);
          setLastName(profile.familyName);
        }
      } catch (err) {
        if (!cancelled) {
          setError(formatCognitoError(err));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setBusy(true);

    try {
      const displayName = await updateUserProfile(accessToken, firstName.trim(), lastName.trim());
      onProfileUpdated(displayName);
      setSuccess("Profile updated.");
      setTimeout(() => onBack(), 1000);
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
        <h2>Edit profile</h2>
        <p className="muted">Update your name shown in the header. Email is managed by Cognito and cannot be changed here.</p>

        {error && <StatusMessage type="error">{error}</StatusMessage>}
        {success && <StatusMessage type="success">{success}</StatusMessage>}

        {loading ? (
          <p className="muted">Loading profile…</p>
        ) : (
          <form className="auth-form-stack auth-form-stack--light" onSubmit={(event) => void handleSubmit(event)}>
            <label>
              Email
              <input type="email" value={email} readOnly disabled />
            </label>
            <label>
              First name
              <input
                type="text"
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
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
                autoComplete="family-name"
                required
              />
            </label>
            <div className="form-actions-row">
              <button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save changes"}
              </button>
              <button type="button" className="secondary-button" onClick={onBack} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
