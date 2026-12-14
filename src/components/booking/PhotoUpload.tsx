// PhotoUpload.tsx
// Sends the chosen photos once the request has been accepted, one at a time, and says how it
// went. A photo that fails never affects the booking; it can be tried again.

import { useCallback, useEffect, useRef, useState } from "react";
import { preparePhoto } from "../../lib/imagePrep";
import { uploadBookingPhoto } from "../../lib/photoApi";
import type { ChosenPhoto } from "./PhotoPicker";

const PhotoUpload = ({ bookingId, token, photos }: { bookingId: string; token: string; photos: ChosenPhoto[] }) => {
  const [sent, setSent] = useState(0);
  const [failed, setFailed] = useState(false);
  const done = useRef(new Set<string>());
  const running = useRef(false);

  const send = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    const counts: Record<string, number> = {};
    for (const p of photos) {
      const index = counts[p.slot] ?? 0;
      counts[p.slot] = index + 1;
      if (done.current.has(p.key)) continue;
      try {
        await uploadBookingPhoto(bookingId, token, p.slot, index, await preparePhoto(p.file, p.cover));
        done.current.add(p.key);
        setSent(done.current.size);
      } catch (err) {
        console.error("Photo upload failed:", err);
        setFailed(true);
      }
    }
    running.current = false;
  }, [bookingId, token, photos]);

  useEffect(() => {
    void send();
  }, [send]);

  return (
    <p role="status" data-testid="photo-upload" style={{ margin: 0, padding: "0.75rem 1.5rem 0", fontSize: "0.85rem", textAlign: "center", color: "var(--grey-muted)" }}>
      {sent === photos.length
        ? "Your photos were sent."
        : failed
          ? "Some photos did not send. Your request is safe. "
          : `Sending your photos (${sent} of ${photos.length}). Please keep this page open.`}
      {failed && sent < photos.length && (
        <button type="button" onClick={() => { setFailed(false); void send(); }} style={{ textDecoration: "underline", background: "none", border: 0, cursor: "pointer", color: "var(--ink)" }}>
          Try again
        </button>
      )}
    </p>
  );
};

export default PhotoUpload;
