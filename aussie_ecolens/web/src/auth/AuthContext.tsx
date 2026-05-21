import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import {
  AUTH_STORAGE_KEYS,
  clearAuthSession,
  completeNewPasswordChallenge,
  fetchUserProfile,
  getStoredAccessToken,
  signIn as cognitoSignIn,
  type SignInOutcome
} from "./cognitoAuth";
import { getStoredUserProfile } from "./userProfile";

interface AuthContextValue {
  accessToken: string;
  userEmail: string;
  displayName: string;
  isAuthenticated: boolean;
  signIn: (email: string, password: string) => Promise<SignInOutcome>;
  completeNewPassword: (username: string, session: string, newPassword: string) => Promise<void>;
  setDisplayName: (name: string) => void;
  refreshProfile: () => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [accessToken, setAccessToken] = useState(() => getStoredAccessToken());
  const [userEmail, setUserEmail] = useState(
    () => sessionStorage.getItem(AUTH_STORAGE_KEYS.userEmail) ?? ""
  );
  const [displayName, setDisplayNameState] = useState(
    () => getStoredUserProfile().displayName
  );

  const refreshSession = useCallback(() => {
    setAccessToken(getStoredAccessToken());
    setUserEmail(sessionStorage.getItem(AUTH_STORAGE_KEYS.userEmail) ?? "");
    setDisplayNameState(getStoredUserProfile().displayName);
  }, []);

  const refreshProfile = useCallback(async () => {
    const token = getStoredAccessToken();
    if (!token) {
      return;
    }
    const profile = await fetchUserProfile(token);
    setDisplayNameState(profile.displayName);
    setUserEmail(profile.email);
  }, []);

  useEffect(() => {
    if (!accessToken) {
      return;
    }
    void refreshProfile().catch(() => {
      // Keep cached display name if Cognito profile fetch fails.
    });
  }, [accessToken, refreshProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const outcome = await cognitoSignIn(email, password);
    if (outcome.status === "authenticated") {
      refreshSession();
    }
    return outcome;
  }, [refreshSession]);

  const completeNewPassword = useCallback(
    async (username: string, session: string, newPassword: string) => {
      await completeNewPasswordChallenge(username, session, newPassword);
      refreshSession();
    },
    [refreshSession]
  );

  const setDisplayName = useCallback((name: string) => {
    setDisplayNameState(name);
  }, []);

  const signOut = useCallback(() => {
    clearAuthSession();
    setAccessToken("");
    setUserEmail("");
    setDisplayNameState("");
  }, []);

  const value = useMemo(
    () => ({
      accessToken,
      userEmail,
      displayName,
      isAuthenticated: Boolean(accessToken),
      signIn,
      completeNewPassword,
      setDisplayName,
      refreshProfile,
      signOut
    }),
    [
      accessToken,
      userEmail,
      displayName,
      signIn,
      completeNewPassword,
      setDisplayName,
      refreshProfile,
      signOut
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAppAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAppAuth must be used within AuthProvider");
  }
  return context;
}
