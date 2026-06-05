interface StatusMessageProps {
  type: "info" | "success" | "error";
  onDismiss?: () => void;
  children: React.ReactNode;
}

export function StatusMessage({ type, onDismiss, children }: StatusMessageProps) {
  return (
    <div className={`status status-${type}`}>
      <span>{children}</span>
      {onDismiss && (
        <button className="status-dismiss" type="button" aria-label="Dismiss notification" onClick={onDismiss}>
          ×
        </button>
      )}
    </div>
  );
}
