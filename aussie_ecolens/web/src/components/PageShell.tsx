interface PageShellProps {
  userLabel: string;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function PageShell({ userLabel, onSignOut, children }: PageShellProps) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">FIT5225 Assignment 2</p>
          <h1>Aussie EcoLens</h1>
        </div>
        <div className="topbar-actions">
          <span>{userLabel}</span>
          <button className="secondary-button" type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
