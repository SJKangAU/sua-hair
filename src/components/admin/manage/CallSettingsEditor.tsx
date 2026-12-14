// CallSettingsEditor.tsx
// Manage -> Calls & popups (owner): the popups a client sees after Send request, which services
// always need a call, and how quickly the salon aims to ring.

import { useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../../../lib/firebase";
import useCallSettings from "../../../hooks/useCallSettings";
import { useSalonData } from "../../../context/SalonDataContext";
import ImageField from "./ImageField";
import { MAX_POPUP_BODY, MAX_POPUP_TITLE, callSettingsFrom, type CallSettings, type PopupSettings } from "../../../lib/calls";

interface Props {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

const FIELD: React.CSSProperties = {
  width: "100%",
  padding: "0.5rem 0.65rem",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--surface)",
  color: "var(--ink)",
  fontFamily: "inherit",
};

const PopupFields = ({ heading, id, value, onChange }: { heading: string; id: string; value: PopupSettings; onChange: (p: PopupSettings) => void }) => (
  <fieldset style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
    <legend style={{ fontWeight: 600, padding: "0 0.4rem" }}>{heading}</legend>
    <label style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
      <input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} />
      Show this popup
    </label>
    <label>
      Title
      <input style={FIELD} maxLength={MAX_POPUP_TITLE} value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} />
    </label>
    <label>
      Text
      <textarea style={FIELD} rows={5} maxLength={MAX_POPUP_BODY} value={value.body} onChange={(e) => onChange({ ...value, body: e.target.value })} />
    </label>
    <ImageField label="Picture (optional)" kind="popup" testId={id} value={value.imageUrl} onChange={(imageUrl) => onChange({ ...value, imageUrl })} />
  </fieldset>
);

const Form = ({ initial, onSuccess, onError }: Props & { initial: CallSettings }) => {
  const { services } = useSalonData();
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);

  const toggle = (id: string) =>
    setDraft((d) => ({
      ...d,
      triggerServiceIds: d.triggerServiceIds.includes(id) ? d.triggerServiceIds.filter((x) => x !== id) : [...d.triggerServiceIds, id],
    }));

  const save = async () => {
    setSaving(true);
    try {
      // tidied the same way it is read, which also leaves out an unset picture
      await setDoc(doc(db, "salonSettings", "callSettings"), callSettingsFrom(draft));
      onSuccess("Calls and popups saved");
    } catch (err) {
      console.error("Saving call settings:", err);
      onError("Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "1rem", maxWidth: 640 }}>
      <p style={{ margin: 0, color: "var(--admin-muted)", fontSize: "0.85rem" }}>
        A client is asked when to call if a chosen service is ticked below, or they pick a hair answer marked "needs a call" (Hair options).
      </p>
      <fieldset style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "1rem" }}>
        <legend style={{ fontWeight: 600, padding: "0 0.4rem" }}>Services that always need a call</legend>
        {services.map((s) => (
          <label key={s.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", padding: "0.25rem 0" }}>
            <input type="checkbox" checked={draft.triggerServiceIds.includes(s.id)} onChange={() => toggle(s.id)} />
            {s.name}
          </label>
        ))}
      </fieldset>
      <label>
        We aim to call within (minutes)
        <input
          type="number"
          min={5}
          max={240}
          style={{ ...FIELD, maxWidth: 140, display: "block" }}
          value={draft.targetMinutes}
          onChange={(e) => setDraft((d) => ({ ...d, targetMinutes: Number(e.target.value) }))}
        />
      </label>
      <PopupFields heading="After Send request" id="popup-disclosure" value={draft.disclosure} onChange={(disclosure) => setDraft((d) => ({ ...d, disclosure }))} />
      <PopupFields heading="Leaving without choosing a call time" id="popup-unconfirmed" value={draft.unconfirmed} onChange={(unconfirmed) => setDraft((d) => ({ ...d, unconfirmed }))} />
      <div>
        <button type="button" disabled={saving} onClick={() => void save()} style={{ ...FIELD, width: "auto", fontWeight: 600, cursor: "pointer" }}>
          {saving ? "Saving..." : "Save calls and popups"}
        </button>
      </div>
    </section>
  );
};

const CallSettingsEditor = (props: Props) => {
  const { settings, loading } = useCallSettings();
  return loading ? null : <Form {...props} initial={settings} />;
};

export default CallSettingsEditor;
