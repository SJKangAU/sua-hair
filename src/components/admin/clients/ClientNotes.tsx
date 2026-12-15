// ClientNotes.tsx
// A client's notes: pinned first, then newest, each with who wrote it and when (DEC-084).
// Anyone who may open the client can add one; its author edits or deletes their own and the
// owner moderates any (the rules enforce the same). A note can be marked as an Alert: it then
// shows as a badge wherever the client appears and in a popup staff must acknowledge.
// Notes copied from an appointment show the visit's date and service and are edited on the
// booking, not here (they can still be pinned, marked as an alert, or - by the owner - removed).

import { useState } from "react";
import { AlertTriangle, CalendarDays, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { db } from "../../../lib/firebase";
import {
  MAX_NOTE_LENGTH,
  NOTES_HINT,
  addNote,
  deleteNote,
  editNoteText,
  setNoteAlert,
  setNotePinned,
  type Actor,
} from "../../../lib/clientActions";
import { businessDateOf } from "../../../lib/businessTime";
import { fmtDate } from "../../../lib/clientFormat";
import type { ClientNote } from "../../../types";

interface Props {
  clientId: string;
  notes: ClientNote[];
  actor: Actor;
  isOwner: boolean;
  onError: (message: string) => void;
}

const iconButton: React.CSSProperties = {
  background: "transparent",
  border: "none",
  cursor: "pointer",
  color: "var(--ink-muted)",
  padding: "4px",
  display: "inline-flex",
};

const textareaStyle: React.CSSProperties = {
  minHeight: "70px",
  padding: "0.6rem",
  border: "1px solid var(--border-strong)",
  borderRadius: "8px",
  fontFamily: "var(--font-body)",
  fontSize: "var(--text-sm)",
  background: "var(--surface)",
  color: "var(--ink)",
  resize: "vertical",
};

const ClientNotes = ({ clientId, notes, actor, isOwner, onError }: Props) => {
  const [text, setText] = useState("");
  const [alert, setAlert] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const fail = (fallback: string) => (err: unknown) =>
    onError(err instanceof Error && err.message.length < 80 ? err.message : fallback);

  const add = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    // Cleared at once, not after the server answers: the note appears in the list as soon
    // as it is written locally, and anything typed meanwhile must not be wiped
    const draft = text;
    const draftAlert = alert;
    setText("");
    setAlert(false);
    try {
      await addNote(db, clientId, draft, actor, draftAlert);
    } catch (err) {
      setText((current) => current || draft); // put it back, unless they have started another
      setAlert((current) => current || draftAlert);
      fail("Couldn't save the note. Please try again.")(err);
    }
    setSaving(false);
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await editNoteText(db, clientId, editing.id, editing.text);
      setEditing(null);
    } catch (err) {
      fail("Couldn't save the change.")(err);
    }
  };

  return (
    <section id="client-notes" aria-labelledby="client-notes-heading" data-testid="client-notes">
      <h3 id="client-notes-heading" style={{ fontSize: "1rem", fontWeight: 600, margin: "0 0 0.6rem" }}>
        Notes
      </h3>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "0.9rem" }}>
        <label htmlFor="client-note-text" className="sr-only">
          Add a note
        </label>
        <textarea
          id="client-note-text"
          data-testid="note-input"
          value={text}
          maxLength={MAX_NOTE_LENGTH}
          placeholder="Add a note (allergies, preferences, anything staff should know)"
          onChange={(e) => setText(e.target.value)}
          style={textareaStyle}
        />
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "var(--text-sm)" }}>
          <input
            type="checkbox"
            data-testid="note-alert-toggle"
            checked={alert}
            onChange={(e) => setAlert(e.target.checked)}
          />
          <span>
            <strong>Alert</strong> - show a warning whenever this client is booked or opened
          </span>
        </label>
        <p data-testid="notes-hint" style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
          {NOTES_HINT}
        </p>
        <button
          type="button"
          data-testid="note-add"
          onClick={() => void add()}
          disabled={!text.trim() || saving}
          style={{
            alignSelf: "flex-start",
            padding: "0.5rem 1.2rem",
            background: !text.trim() || saving ? "var(--border-strong)" : "var(--accent)",
            color: !text.trim() || saving ? "var(--grey-muted)" : "var(--surface)",
            border: "none",
            borderRadius: 6,
            cursor: !text.trim() || saving ? "not-allowed" : "pointer",
            fontWeight: 500,
          }}
        >
          {saving ? "Saving..." : "Add note"}
        </button>
      </div>

      {notes.length === 0 ? (
        <p style={{ margin: 0, color: "var(--ink-muted)", fontSize: "var(--text-sm)" }}>No notes yet.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {notes.map((n) => {
            const mine = n.authorUid === actor.uid;
            const canTouch = isOwner || mine;
            const fromBooking = !!n.bookingId;
            const isEditing = editing?.id === n.id;
            return (
              <li
                key={n.id}
                data-testid="note"
                data-pinned={n.pinned ? "true" : "false"}
                data-alert={n.alert ? "true" : "false"}
                data-from-booking={fromBooking ? "true" : "false"}
                style={{
                  border: `${n.alert ? 2 : 1}px solid ${n.alert || n.pinned ? "var(--ink)" : "var(--border)"}`,
                  borderRadius: 8,
                  padding: "0.7rem 0.85rem",
                  background: n.pinned ? "var(--surface-raised)" : "var(--surface)",
                }}
              >
                {(n.alert || fromBooking) && (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: "0.35rem", fontSize: "var(--text-xs)", fontWeight: 600 }}>
                    {n.alert && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <AlertTriangle size={13} aria-hidden="true" /> ALERT
                      </span>
                    )}
                    {fromBooking && (
                      <span data-testid="note-booking-link" style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--ink-soft)", fontWeight: 500 }}>
                        <CalendarDays size={13} aria-hidden="true" />
                        Appointment {n.bookingDate ? fmtDate(n.bookingDate) : ""}
                        {n.serviceName ? ` · ${n.serviceName}` : ""}
                      </span>
                    )}
                  </div>
                )}
                {isEditing ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                    <textarea
                      aria-label="Edit note"
                      data-testid="note-edit-input"
                      value={editing.text}
                      maxLength={MAX_NOTE_LENGTH}
                      onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                      style={textareaStyle}
                    />
                    <span style={{ display: "flex", gap: 8 }}>
                      <button type="button" data-testid="note-edit-save" onClick={() => void saveEdit()} style={{ ...iconButton, color: "var(--ink)", fontWeight: 600 }}>
                        Save
                      </button>
                      <button type="button" onClick={() => setEditing(null)} style={iconButton}>
                        Cancel
                      </button>
                    </span>
                  </div>
                ) : (
                  <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: "var(--text-sm)" }}>{n.text}</p>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.4rem" }}>
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
                    {n.pinned ? "Pinned · " : ""}
                    {n.authorName} · {fmtDate(businessDateOf(Date.parse(n.createdAt)))}
                    {n.editedAt ? ` · edited ${fmtDate(businessDateOf(Date.parse(n.editedAt)))}` : ""}
                  </span>
                  {canTouch && !isEditing && (
                    <span>
                      {!fromBooking && (
                        <button
                          type="button"
                          style={iconButton}
                          aria-label="Edit note"
                          data-testid="note-edit"
                          onClick={() => setEditing({ id: n.id, text: n.text })}
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        style={{ ...iconButton, color: n.alert ? "var(--ink)" : "var(--ink-muted)" }}
                        aria-label={n.alert ? "Remove the alert from this note" : "Make this note an alert"}
                        aria-pressed={!!n.alert}
                        data-testid="note-alert"
                        onClick={() => setNoteAlert(db, clientId, n.id, !n.alert).catch(fail("Couldn't update the note."))}
                      >
                        <AlertTriangle size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        style={iconButton}
                        aria-label={n.pinned ? "Unpin note" : "Pin note"}
                        data-testid="note-pin"
                        onClick={() => setNotePinned(db, clientId, n.id, !n.pinned).catch(fail("Couldn't update the note."))}
                      >
                        {n.pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
                      </button>
                      {(!fromBooking || isOwner) && (
                        <button
                          type="button"
                          style={iconButton}
                          aria-label="Delete note"
                          data-testid="note-delete"
                          onClick={() => deleteNote(db, clientId, n.id).catch(fail("Couldn't delete the note."))}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ClientNotes;
