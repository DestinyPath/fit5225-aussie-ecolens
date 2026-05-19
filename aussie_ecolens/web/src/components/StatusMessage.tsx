interface StatusMessageProps {
  type: "info" | "success" | "error";
  children: React.ReactNode;
}

export function StatusMessage({ type, children }: StatusMessageProps) {
  return <div className={`status status-${type}`}>{children}</div>;
}
