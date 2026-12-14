// CallFlow.tsx
// What follows Send request when the salon needs to ring first: the owner's notice, then
// "When should we call you?". The request is already saved (as soon as possible), so leaving
// at any point still gets the client a call.

import { useEffect, useState } from "react";
import Modal from "../ui/Modal";
import useCallSettings from "../../hooks/useCallSettings";
import { useSalonData } from "../../context/SalonDataContext";
import { callErrorText, saveCallPreference } from "../../lib/callApi";
import {
  CALL_WINDOWS,
  MAX_CALL_NOTE,
  callDays,
  firstDayFor,
  isOpenNow,
  nextOpening,
  windowsFor,
  type CallPreference,
  type CallWindow,
  type PopupSettings,
} from "../../lib/calls";
import { parseLocalDate } from "../../lib/dates";
import { minutesToTimeString } from "../../lib/scheduling";
import { SALON_CONFIG } from "../../lib/config";

interface Props {
  bookingId: string;
  token: string;
  phone: string;
  /** the part of the day already chosen in the colour questions */
  preferred?: CallWindow;
  /** words to finish "We aim to call you ..." */
  onDone: (when: string) => void;
}

const BUTTON: React.CSSProperties = {
  padding: "0.75rem 1.5rem",
  borderRadius: 8,
  border: "1.5px solid var(--border)",
  background: "var(--surface)",
  color: "var(--ink)",
  cursor: "pointer",
  fontFamily: "var(--font-body)",
  fontSize: "var(--text-base)",
};
const PRIMARY: React.CSSProperties = { ...BUTTON, background: "var(--ink)", borderColor: "var(--ink)", color: "var(--surface)", fontWeight: 600 };
const FIELD: React.CSSProperties = { ...BUTTON, width: "100%", cursor: "auto" };

const Popup = ({ popup, onClose, children }: { popup: PopupSettings; onClose: () => void; children: React.ReactNode }) => (
  <Modal title={popup.title} onClose={onClose}>
    {popup.imageUrl && <img src={popup.imageUrl} alt="" style={{ width: "100%", borderRadius: 8, marginBottom: "0.75rem" }} />}
    <p style={{ whiteSpace: "pre-line", lineHeight: 1.6, margin: "0 0 1.25rem" }}>{popup.body}</p>
    <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "flex-end" }}>{children}</div>
  </Modal>
);

const dayLabel = (date: string): string =>
  parseLocalDate(date).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" });

const CallFlow = ({ bookingId, token, phone, preferred, onDone }: Props) => {
  const { settings, loading } = useCallSettings();
  const { salonSettings } = useSalonData();
  const [acknowledged, setAcknowledged] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [now] = useState(() => Date.now());
  const [choice, setChoice] = useState<"asap" | "hour" | "window">(preferred ? "window" : "asap");
  const [day, setDay] = useState("");
  const [part, setPart] = useState<CallWindow | "">(preferred ?? "");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const days = callDays(now, salonSettings);
  const preferredDay = preferred ? firstDayFor(preferred, now, salonSettings) : undefined;
  const chosenDay = day || preferredDay || days[0] || "";
  const parts = chosenDay ? windowsFor(chosenDay, now, salonSettings) : [];
  const chosenPart = part && parts.includes(part) ? part : parts[0];
  const open = isOpenNow(now, salonSettings);
  const next = nextOpening(now, salonSettings);
  const asapWords = open
    ? `within ${settings.targetMinutes} minutes`
    : next
      ? `when we open at ${minutesToTimeString(next.minutes)} on ${dayLabel(next.date)}`
      : "as soon as we can";
  const windowWords = (date: string, window: CallWindow) => `on ${dayLabel(date)} in the ${CALL_WINDOWS[window].label.toLowerCase()}`;
  // what we will do if they leave without pressing "Call me then"
  const leftWords = preferred && preferredDay ? windowWords(preferredDay, preferred) : asapWords;

  // closing or refreshing the tab asks first (browsers only allow their own wording here)
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const send = async () => {
    const preference: CallPreference =
      choice === "window" && chosenPart
        ? { key: "window", date: chosenDay, window: chosenPart }
        : { key: choice === "hour" ? "hour" : "asap" };
    setSaving(true);
    setProblem(null);
    try {
      await saveCallPreference(bookingId, token, preference, note.trim());
      onDone(
        preference.key === "window"
          ? windowWords(preference.date, preference.window)
          : preference.key === "hour"
            ? "in about an hour"
            : asapWords,
      );
    } catch (err) {
      setProblem(callErrorText(err));
      setSaving(false);
    }
  };

  if (loading) return null;

  const radio = (value: typeof choice, label: string) => (
    <label style={{ display: "flex", gap: "0.6rem", alignItems: "center", padding: "0.5rem 0", cursor: "pointer" }}>
      <input type="radio" name="call-when" checked={choice === value} onChange={() => setChoice(value)} />
      <span>{label}</span>
    </label>
  );

  return (
    <div style={{ padding: "2rem 1.5rem", fontFamily: "var(--font-body)", color: "var(--ink)" }} data-testid="call-flow">
      {settings.disclosure.enabled && !acknowledged && (
        <Popup popup={settings.disclosure} onClose={() => setAcknowledged(true)}>
          <button type="button" style={PRIMARY} onClick={() => setAcknowledged(true)}>I understand</button>
        </Popup>
      )}
      {leaving && (
        <Popup popup={settings.unconfirmed} onClose={() => setLeaving(false)}>
          <button type="button" style={BUTTON} onClick={() => onDone(leftWords)}>Leave anyway</button>
          <button type="button" style={PRIMARY} onClick={() => setLeaving(false)}>Choose a call time</button>
        </Popup>
      )}

      <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 300, margin: "0 0 0.5rem" }}>When should we call you?</h2>
      <p style={{ fontSize: "0.85rem", color: "var(--grey-muted)", lineHeight: 1.6 }}>
        Your request is saved. It is not confirmed until we speak. We will ring {phone}.
        {!open && ` We are closed now; the earliest we can call is ${asapWords}.`}
      </p>

      <fieldset style={{ border: 0, padding: 0, margin: "0 0 1rem" }} aria-label="Call time">
        {radio("asap", `As soon as possible (we aim to call you ${asapWords})`)}
        {open && radio("hour", "In about 1 hour")}
        {days.length > 0 && radio("window", "Choose a day and time")}
      </fieldset>
      {choice === "window" && (
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
          <select aria-label="Day to call" style={{ ...FIELD, flex: 2 }} value={chosenDay} onChange={(e) => setDay(e.target.value)}>
            {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
          </select>
          <select aria-label="Time of day" style={{ ...FIELD, flex: 1 }} value={chosenPart ?? ""} onChange={(e) => setPart(e.target.value as CallWindow)}>
            {parts.map((w) => <option key={w} value={w}>{CALL_WINDOWS[w].label}</option>)}
          </select>
        </div>
      )}
      <label style={{ display: "block", fontSize: "0.85rem", marginBottom: "0.25rem" }} htmlFor="call-note">
        Anything we should know? For example, please text first.
      </label>
      <textarea id="call-note" rows={2} maxLength={MAX_CALL_NOTE} value={note} onChange={(e) => setNote(e.target.value)} style={FIELD} />
      {problem && <p role="alert" style={{ color: "var(--error)", fontSize: "0.85rem" }}>{problem}</p>}
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", marginTop: "1.25rem", flexWrap: "wrap" }}>
        <button type="button" style={BUTTON} onClick={() => (settings.unconfirmed.enabled ? setLeaving(true) : onDone(leftWords))}>Skip</button>
        <button type="button" style={PRIMARY} disabled={saving} onClick={() => void send()}>{saving ? "Saving..." : "Call me then"}</button>
      </div>
      <p style={{ fontSize: "0.78rem", color: "var(--grey-muted)", marginTop: "1rem" }}>
        Missed our call? Ring us on {SALON_CONFIG.salonPhone}.
      </p>
    </div>
  );
};

export default CallFlow;
