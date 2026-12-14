// PhotoSettingsEditor.tsx
// Manage -> Client photos (owner): whether clients are asked for photos, which slots, and
// each slot's title, guide text and example picture.

import { useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../../../lib/firebase";
import usePhotoSettings from "../../../hooks/usePhotoSettings";
import ImageField from "./ImageField";
import { MAX_SLOT_GUIDE, MAX_SLOT_LABEL, PHOTO_SLOTS, photoSettingsFrom, type PhotoSettings, type PhotoSlot } from "../../../lib/photos";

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

const Form = ({ initial, onSuccess, onError }: Props & { initial: PhotoSettings }) => {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const setSlot = (id: (typeof PHOTO_SLOTS)[number], patch: Partial<PhotoSlot>) =>
    setDraft((d) => ({ ...d, slots: { ...d.slots, [id]: { ...d.slots[id], ...patch } } }));

  const save = async () => {
    setSaving(true);
    try {
      await setDoc(doc(db, "salonSettings", "photoSettings"), photoSettingsFrom(draft));
      onSuccess("Client photo settings saved");
    } catch (err) {
      console.error("Saving photo settings:", err);
      onError("Could not save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "1rem", maxWidth: 640 }}>
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontWeight: 600 }}>
        <input type="checkbox" data-testid="photos-enabled" checked={draft.enabled} onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))} />
        Ask clients for photos when they book colour or perm work
      </label>
      {PHOTO_SLOTS.map((id) => {
        const slot = draft.slots[id];
        return (
          <fieldset key={id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <legend style={{ fontWeight: 600, padding: "0 0.4rem" }}>{id === "current" ? "Current hair slot" : "Wanted hair slot"}</legend>
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <input type="checkbox" checked={slot.enabled} onChange={(e) => setSlot(id, { enabled: e.target.checked })} />
              Show this slot
            </label>
            <label>
              Title
              <input style={FIELD} maxLength={MAX_SLOT_LABEL} value={slot.label} onChange={(e) => setSlot(id, { label: e.target.value })} />
            </label>
            <label>
              How to take a good photo
              <textarea style={FIELD} rows={5} maxLength={MAX_SLOT_GUIDE} value={slot.guide} onChange={(e) => setSlot(id, { guide: e.target.value })} />
            </label>
            <ImageField label="Example picture (optional)" kind="photo-example" testId={`photo-example-${id}`} value={slot.imageUrl} onChange={(imageUrl) => setSlot(id, { imageUrl })} />
          </fieldset>
        );
      })}
      <div>
        <button type="button" data-testid="photos-save" disabled={saving} onClick={() => void save()} style={{ ...FIELD, width: "auto", fontWeight: 600, cursor: "pointer" }}>
          {saving ? "Saving..." : "Save photo settings"}
        </button>
      </div>
    </section>
  );
};

const PhotoSettingsEditor = (props: Props) => {
  const { settings, loading } = usePhotoSettings();
  return loading ? null : <Form {...props} initial={settings} />;
};

export default PhotoSettingsEditor;
