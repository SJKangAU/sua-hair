// BookingPhotos.tsx
// A booking's client photos, fetched only when a staff member asks to see them.

import { useState } from "react";
import { getBookingPhotos } from "../../lib/photoApi";

const BookingPhotos = ({ bookingId }: { bookingId: string }) => {
  const [photos, setPhotos] = useState<{ name: string; dataUrl: string }[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  const load = async () => {
    setState("loading");
    try {
      setPhotos(await getBookingPhotos(bookingId));
      setState("idle");
    } catch (err) {
      console.error("Loading photos:", err);
      setState("failed");
    }
  };

  if (!photos) {
    return (
      <div>
        <button
          type="button"
          data-testid="show-photos"
          disabled={state === "loading"}
          onClick={() => void load()}
          style={{ padding: "0.4rem 0.8rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--ink)", cursor: "pointer", fontFamily: "inherit" }}
        >
          {state === "loading" ? "Loading..." : "Show client photos"}
        </button>
        {state === "failed" && <span role="alert" style={{ marginLeft: "0.5rem", color: "var(--error)" }}>Could not load. Try again.</span>}
      </div>
    );
  }
  return (
    <div data-testid="booking-photos" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "0.5rem" }}>
      {photos.length === 0 && <p style={{ margin: 0 }}>No photos.</p>}
      {photos.map((p) => (
        <figure key={p.name} style={{ margin: 0 }}>
          <img src={p.dataUrl} alt={p.name.startsWith("current") ? "Client's hair now" : "Hair the client wants"} style={{ width: "100%", borderRadius: 8 }} />
          <figcaption style={{ fontSize: "0.75rem" }}>{p.name.startsWith("current") ? "Now" : "Wanted"}</figcaption>
        </figure>
      ))}
    </div>
  );
};

export default BookingPhotos;
