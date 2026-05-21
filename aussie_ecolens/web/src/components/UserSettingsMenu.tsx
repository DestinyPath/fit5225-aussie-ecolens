import { useEffect, useId, useRef, useState } from "react";

export type SettingsAction = "profile" | "password" | "signout";

interface UserSettingsMenuProps {
  displayName: string;
  onAction: (action: SettingsAction) => void;
}

export function UserSettingsMenu({ displayName, onAction }: UserSettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  function choose(action: SettingsAction) {
    setOpen(false);
    onAction(action);
  }

  return (
    <div className="user-settings" ref={rootRef}>
      <span className="user-settings-name">{displayName}</span>
      <button
        type="button"
        className="settings-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="settings-trigger-icon" aria-hidden="true">
          ⚙
        </span>
        Settings
      </button>

      {open && (
        <div id={menuId} className="settings-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => choose("profile")}>
            Edit profile
          </button>
          <button type="button" role="menuitem" onClick={() => choose("password")}>
            Change password
          </button>
          <button type="button" role="menuitem" className="settings-menu-danger" onClick={() => choose("signout")}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
