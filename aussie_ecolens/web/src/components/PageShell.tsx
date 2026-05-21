import { UserSettingsMenu, type SettingsAction } from "./UserSettingsMenu";

interface PageShellProps {
  displayName: string;
  onSettingsAction: (action: SettingsAction) => void;
  children: React.ReactNode;
}

export function PageShell({ displayName, onSettingsAction, children }: PageShellProps) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Aussie EcoLens</h1>
        </div>
        <UserSettingsMenu displayName={displayName} onAction={onSettingsAction} />
      </header>
      <main>{children}</main>
    </div>
  );
}
