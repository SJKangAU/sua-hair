// CallCentre.tsx
// Calls to make, for every signed-in owner and stylist: a button with the count, the list
// ordered by when to ring, and a large alert for a new request that stays until someone takes
// it. It turns red and alerts again if nobody has after UNCLAIMED_ALERT_MINUTES.

import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../lib/firebase";
import useAuth from "../../hooks/useAuth";
import Modal from "../ui/Modal";
import BookingPhotos from "../admin/BookingPhotos";
import { callErrorText, claimCall, recordCallOutcome } from "../../lib/callApi";
import {
  MAX_CALL_NOTE,
  UNCLAIMED_ALERT_MINUTES,
  callUrgency,
  preferenceLabel,
  type CallOutcome,
  type CallRecord,
} from "../../lib/calls";
import { businessDateOf, formatBusinessClock } from "../../lib/businessTime";

// a colour of its own, unlike any other notification
const CALL_COLOUR = "#6b21a8";

const URGENCY = { normal: CALL_COLOUR, soon: "#92400e", late: "#b91c1c" };

const BUTTON: React.CSSProperties = {
  padding: "0.5rem 0.9rem",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--surface)",
  color: "var(--ink)",
  cursor: "pointer",
  fontFamily: "inherit",
};
const PRIMARY: React.CSSProperties = { ...BUTTON, background: CALL_COLOUR, borderColor: CALL_COLOUR, color: "#fff", fontWeight: 600 };

const OUTCOMES: { id: CallOutcome; label: string }[] = [
  { id: "confirmed", label: "Called, confirmed" },
  { id: "changes", label: "Needs changes" },
  { id: "no_answer", label: "No answer" },
  { id: "cancelled", label: "Client cancelled" },
];

// "Not me" is remembered for this tab, so the alert does not come back on every page load
const PUT_OFF_KEY = "calls-put-off";
const readPutOff = (): Set<string> => {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(PUT_OFF_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((k): k is string => typeof k === "string") : []);
  } catch {
    return new Set();
  }
};

const callBy = (iso: string, now: number): string => {
  const at = Date.parse(iso);
  const day = businessDateOf(at) === businessDateOf(now) ? "" : ` on ${businessDateOf(at)}`;
  return `${formatBusinessClock(at)}${day}`;
};

const Details = ({ call, now }: { call: CallRecord; now: number }) => (
  <div style={{ lineHeight: 1.6 }}>
    <div style={{ fontWeight: 700 }}>
      {call.customerName} · <a href={`tel:${call.customerPhone}`}>{call.customerPhone}</a>
    </div>
    <div>{call.services} with {call.stylistName}, {call.date} at {call.time}</div>
    {call.hairLine && <div>{call.hairLine}</div>}
    <div>
      Asked for: {preferenceLabel(call.preference)}
      {call.preferenceDefaulted && " (did not choose)"}
    </div>
    {call.note && <div>Note: {call.note}</div>}
    <div style={{ fontWeight: 700, color: URGENCY[callUrgency(call, now)] }}>Call by {callBy(call.callByAt, now)}</div>
  </div>
);

const CallCentre = () => {
  const { user } = useAuth();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // alerts already put off on this screen ("id" when new, "id:late" for the second alert)
  const [dismissed, setDismissed] = useState<Set<string>>(readPutOff);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(
    () =>
      onSnapshot(
        query(collection(db, "calls"), where("status", "in", ["waiting", "claimed", "unreachable"])),
        (snap) => {
          setNow(Date.now());
          setCalls(
            snap.docs
              .map((d) => ({ ...(d.data() as Omit<CallRecord, "id">), id: d.id }))
              .sort((a, b) => a.callByAt.localeCompare(b.callByAt)),
          );
        },
        (err) => console.error("CallCentre:", err),
      ),
    [],
  );
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);

  const keyOf = (c: CallRecord) =>
    now - Date.parse(c.createdAt) > UNCLAIMED_ALERT_MINUTES * 60_000 ? `${c.id}:late` : c.id;
  const alerting = calls.find((c) => c.status === "waiting" && c.attempts === 0 && !dismissed.has(keyOf(c)));
  const late = alerting ? keyOf(alerting).endsWith(":late") : false;

  const putOff = (key: string) => {
    const next = new Set(dismissed).add(key);
    setDismissed(next);
    try {
      sessionStorage.setItem(PUT_OFF_KEY, JSON.stringify([...next]));
    } catch {
      /* private browsing: it stays put off until the page is reloaded */
    }
  };

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(callErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (calls.length === 0) return null;

  return (
    <>
      <button
        type="button"
        data-testid="calls-button"
        onClick={() => setOpen(true)}
        style={{ ...PRIMARY, position: "fixed", right: "1rem", bottom: "5.5rem", zIndex: 60, borderRadius: 999, boxShadow: "var(--shadow-lg)" }}
      >
        Calls to make ({calls.length})
      </button>

      {alerting && !open && (
        <div
          role="alertdialog"
          aria-label="New call request"
          data-testid="call-alert"
          style={{
            position: "fixed",
            top: "1rem",
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(560px, calc(100vw - 2rem))",
            zIndex: 1100,
            background: "var(--surface)",
            color: "var(--ink)",
            border: `6px solid ${late ? URGENCY.late : CALL_COLOUR}`,
            borderRadius: 14,
            padding: "1.25rem",
            boxShadow: "var(--shadow-lg)",
            fontSize: "1.05rem",
          }}
        >
          <h2 style={{ margin: "0 0 0.5rem", color: late ? URGENCY.late : CALL_COLOUR, fontSize: "1.3rem" }}>
            {late ? "Still nobody calling" : "Please call a client"}
          </h2>
          <Details call={alerting} now={now} />
          {problem && <p role="alert" style={{ color: "var(--error)" }}>{problem}</p>}
          <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end", marginTop: "1rem" }}>
            <button type="button" style={BUTTON} onClick={() => putOff(keyOf(alerting))}>Not me</button>
            <button
              type="button"
              style={PRIMARY}
              disabled={busy}
              onClick={() => void act(async () => { await claimCall(alerting.id); setOpen(true); })}
            >
              I'll call
            </button>
          </div>
        </div>
      )}

      {open && (
        <Modal title="Calls to make" onClose={() => setOpen(false)} width="640px">
          {problem && <p role="alert" style={{ color: "var(--error)" }}>{problem}</p>}
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {calls.map((c) => {
              const mine = c.claimedBy === user?.uid;
              return (
                <li key={c.id} style={{ border: "1px solid var(--border)", borderLeft: `6px solid ${URGENCY[callUrgency(c, now)]}`, borderRadius: 10, padding: "0.75rem 1rem" }}>
                  <Details call={c} now={now} />
                  <BookingPhotos bookingId={c.id} />
                  {c.attempts > 0 && <div>Tried {c.attempts} time{c.attempts > 1 ? "s" : ""}{c.outcomeNote ? `: ${c.outcomeNote}` : ""}</div>}
                  {c.status === "unreachable" && <div style={{ color: URGENCY.late }}>Not reached. Text or email them to ring the salon.</div>}
                  {c.status === "claimed" && <div>{mine ? "You are calling" : `${c.claimedByName ?? "Someone"} is calling`}</div>}
                  {c.status === "claimed" && mine && (
                    <textarea
                      aria-label={`Note about the call to ${c.customerName}`}
                      placeholder="Note (optional)"
                      rows={2}
                      maxLength={MAX_CALL_NOTE}
                      value={notes[c.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))}
                      style={{ ...BUTTON, width: "100%", marginTop: "0.5rem", cursor: "auto" }}
                    />
                  )}
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                    {c.status === "claimed" && mine && (
                      <>
                        {OUTCOMES.map((o) => (
                          <button key={o.id} type="button" style={BUTTON} disabled={busy} onClick={() => void act(() => recordCallOutcome(c.id, o.id, (notes[c.id] ?? "").trim()))}>
                            {o.label}
                          </button>
                        ))}
                        <button type="button" style={BUTTON} disabled={busy} onClick={() => void act(() => claimCall(c.id, true))}>Give back</button>
                      </>
                    )}
                    {c.status !== "claimed" && (
                      <button type="button" style={PRIMARY} disabled={busy} onClick={() => void act(() => claimCall(c.id))}>I'll call</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p style={{ fontSize: "0.8rem", color: "var(--admin-muted)" }}>
            Please ring from the salon phone. After "Client cancelled" or "Needs changes", cancel or move the booking as well.
          </p>
        </Modal>
      )}
    </>
  );
};

export default CallCentre;
