// AlertAckDialog.tsx
// The popup shown when a client with an alert is chosen or their booking is opened (DEC-070).
// It must be acknowledged: no Escape, no click-outside. Staff-only (the alert text never
// reaches a public page). Focus goes to the button so Enter acknowledges.

import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import type { ClientAlert } from "../../types";

interface Props {
  clientName: string;
  alerts: ClientAlert[];
  onAcknowledge: () => void;
}

const AlertAckDialog = ({ clientName, alerts, onAcknowledge }: Props) => {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    button.current?.focus();
    return () => opener?.focus?.();
  }, []);
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1300,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="alert-ack-title"
        aria-describedby="alert-ack-body"
        data-testid="alert-dialog"
        style={{
          background: "var(--surface)",
          color: "var(--ink)",
          border: "3px solid var(--ink)",
          borderRadius: 10,
          padding: "1.4rem",
          width: "min(520px, 100%)",
          maxHeight: "85vh",
          overflowY: "auto",
        }}
      >
        <h2 id="alert-ack-title" style={{ margin: "0 0 0.75rem", fontSize: "var(--text-lg)", display: "flex", gap: 8, alignItems: "center" }}>
          <AlertTriangle size={22} aria-hidden="true" />
          Alert: {clientName || "this client"}
        </h2>
        <div id="alert-ack-body" style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          {alerts.map((a) => (
            <p key={a.noteId} data-testid="alert-text" style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "var(--text-base)" }}>
              {a.text}
            </p>
          ))}
        </div>
        <button
          ref={button}
          type="button"
          data-testid="alert-acknowledge"
          onClick={onAcknowledge}
          style={{
            marginTop: "1.1rem",
            width: "100%",
            padding: "0.8rem",
            background: "var(--ink)",
            color: "var(--surface)",
            border: "none",
            borderRadius: 6,
            fontSize: "var(--text-base)",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          I have read this
        </button>
      </div>
    </div>
  );
};

export default AlertAckDialog;
