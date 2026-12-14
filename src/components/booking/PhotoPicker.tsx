// PhotoPicker.tsx
// The optional photo slots on the details step: the owner's labels, guide text and example
// pictures, up to two photos each, and "Hide my face" with a cover the client places. Nothing
// is sent from here; the photos go after the request is accepted.

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { MAX_PHOTOS_PER_SLOT, PHOTO_CONSENT_LINE, PHOTO_SLOTS, type PhotoSettings, type PhotoSlotId } from "../../lib/photos";
import { DEFAULT_COVER, drawPhoto, guessCover, loadImage, type FaceCover } from "../../lib/imagePrep";

export interface ChosenPhoto {
  key: string;
  slot: PhotoSlotId;
  file: File;
  cover: FaceCover | null;
}

interface Props {
  settings: PhotoSettings;
  photos: ChosenPhoto[];
  onChange: Dispatch<SetStateAction<ChosenPhoto[]>>;
}

const BUTTON: React.CSSProperties = {
  padding: "0.55rem 0.9rem",
  borderRadius: 8,
  border: "1.5px solid var(--border)",
  background: "var(--surface)",
  color: "var(--ink)",
  cursor: "pointer",
  fontFamily: "var(--font-body)",
  fontSize: "0.85rem",
};

interface PreviewProps {
  photo: ChosenPhoto;
  label: string;
  onCover: (c: FaceCover | null) => void;
  /** moves the cover only if the client has not touched it since it was put on */
  onFound: (c: FaceCover) => void;
  onRemove: () => void;
}

const Preview = ({ photo, label, onCover, onFound, onRemove }: PreviewProps) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadImage(photo.file)
      .then((img) => {
        if (live && canvas.current) drawPhoto(canvas.current, img, photo.cover, 320);
      })
      .catch((e: Error) => live && setProblem(e.message));
    return () => {
      live = false;
    };
  }, [photo.file, photo.cover]);

  // The cover goes on at once, so pressing send straight away can never send the face
  // uncovered; where the browser can find the face, the cover then moves to it
  const toggle = async (on: boolean) => {
    if (!on) return onCover(null);
    onCover(DEFAULT_COVER);
    const guess = await loadImage(photo.file).then(guessCover).catch(() => null);
    if (guess) onFound(guess);
  };

  const slider = (name: string, key: keyof FaceCover, min: number) => (
    <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8rem" }}>
      <span style={{ width: "5.5rem" }}>{name}</span>
      <input
        type="range"
        min={min}
        max={1}
        step={0.01}
        aria-label={`${name}, ${label}`}
        value={photo.cover?.[key] ?? 0}
        onChange={(e) => photo.cover && onCover({ ...photo.cover, [key]: Number(e.target.value) })}
        style={{ flex: 1 }}
      />
    </label>
  );

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
      {problem ? (
        <p role="alert" style={{ color: "var(--error)", fontSize: "0.8rem", margin: 0 }}>{problem}</p>
      ) : (
        <canvas ref={canvas} aria-label={`Preview of ${label}`} style={{ width: "100%", borderRadius: 8 }} />
      )}
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.85rem" }}>
        <input type="checkbox" checked={photo.cover !== null} onChange={(e) => void toggle(e.target.checked)} />
        Hide my face
      </label>
      {photo.cover && (
        <>
          {slider("Left - right", "x", 0)}
          {slider("Up - down", "y", 0)}
          {slider("Cover size", "size", 0.1)}
          <span style={{ fontSize: "0.75rem", color: "var(--grey-muted)" }}>Check the preview: only what you see here is sent.</span>
        </>
      )}
      <button type="button" style={BUTTON} onClick={onRemove}>Remove photo</button>
    </div>
  );
};

const PhotoPicker = ({ settings, photos, onChange }: Props) => (
  <section data-testid="photo-picker" style={{ marginTop: "1.5rem", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
    <div>
      <h3 style={{ fontFamily: "var(--font-display)", fontWeight: 400, margin: "0 0 0.25rem" }}>Photos (optional)</h3>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--grey-muted)" }}>
        {PHOTO_CONSENT_LINE} <a href="/privacy" target="_blank" rel="noreferrer">Privacy notice</a>. You can leave this out.
      </p>
    </div>
    {PHOTO_SLOTS.filter((s) => settings.slots[s].enabled).map((slot) => {
      const { label, guide, imageUrl } = settings.slots[slot];
      const chosen = photos.filter((p) => p.slot === slot);
      const room = MAX_PHOTOS_PER_SLOT - chosen.length;
      const add = (files: FileList | null) => {
        const added = Array.from(files ?? []).slice(0, room).map((file) => ({ key: crypto.randomUUID(), slot, file, cover: null }));
        if (added.length) onChange([...photos, ...added]);
      };
      const picker = (text: string, camera: boolean) => (
        <label style={BUTTON}>
          {text}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            {...(camera ? { capture: "environment" as const } : { multiple: true })}
            data-testid={`photo-${slot}-${camera ? "camera" : "gallery"}`}
            aria-label={`${text}: ${label}`}
            style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      );
      return (
        <div key={slot} data-testid={`photo-slot-${slot}`}>
          <h4 style={{ margin: "0 0 0.25rem", fontSize: "0.95rem" }}>{label}</h4>
          <p style={{ whiteSpace: "pre-line", fontSize: "0.8rem", color: "var(--ink-muted)", margin: "0 0 0.5rem" }}>{guide}</p>
          {imageUrl && <img src={imageUrl} alt={`Example: ${label}`} style={{ maxWidth: 200, width: "100%", borderRadius: 8, marginBottom: "0.5rem" }} />}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "0.75rem", marginBottom: "0.5rem" }}>
            {chosen.map((p) => (
              <Preview
                key={p.key}
                photo={p}
                label={label}
                onCover={(cover) => onChange((all) => all.map((x) => (x.key === p.key ? { ...x, cover } : x)))}
                onFound={(cover) => onChange((all) => all.map((x) => (x.key === p.key && x.cover === DEFAULT_COVER ? { ...x, cover } : x)))}
                onRemove={() => onChange((all) => all.filter((x) => x.key !== p.key))}
              />
            ))}
          </div>
          {room > 0 && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              {picker("Take photo", true)}
              {picker("Choose from gallery", false)}
            </div>
          )}
        </div>
      );
    })}
  </section>
);

export default PhotoPicker;
