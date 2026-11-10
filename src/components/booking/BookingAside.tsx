// BookingAside.tsx
// "Your booking" panel beside the form on wide screens (CSS hides it below 1000px, where the
// summary sheet and the Continue bar do this job). It only mirrors choices already made, so it
// holds no state of its own.

import { parseLocalDate } from "../../lib/dates";

interface Props {
  services: { id: string; name: string; priceDisplay: string; totalTime: number }[];
  stylistName: string;
  date: string;
  time: string;
  totalTime: number;
  estimatedTotalDisplay: string;
  stylistChosen: boolean;
}

const LABEL: React.CSSProperties = {
  fontSize: "var(--text-xs)",
  fontWeight: 700,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "var(--ink-muted)",
  margin: "0 0 0.5rem",
};

const BookingAside = ({
  services,
  stylistName,
  date,
  time,
  totalTime,
  estimatedTotalDisplay,
  stylistChosen,
}: Props) => {
  const when = date
    ? `${parseLocalDate(date).toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "long",
      })}${time ? `, ${time}` : ""}`
    : "";

  return (
    <aside className="bk-aside" aria-label="Your booking so far">
      <h2
        style={{
          fontFamily: "var(--font-display)",
          fontSize: "1.35rem",
          fontWeight: 300,
          margin: "0 0 1rem",
          color: "var(--ink)",
        }}
      >
        Your booking
      </h2>

      {services.length === 0 ? (
        <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--ink-muted)", lineHeight: 1.5 }}>
          Nothing yet. The services you pick will appear here, with the time they take and a running price.
        </p>
      ) : (
        <>
          <p style={LABEL}>Services</p>
          <ul style={{ listStyle: "none", margin: "0 0 1rem", padding: 0 }}>
            {services.map((s) => (
              <li
                key={s.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                  padding: "0.4rem 0",
                  fontSize: "var(--text-base)",
                  color: "var(--ink)",
                }}
              >
                <span>
                  {s.name}
                  <span style={{ display: "block", fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
                    {s.totalTime} min
                  </span>
                </span>
                <span style={{ whiteSpace: "nowrap" }}>{s.priceDisplay}</span>
              </li>
            ))}
          </ul>

          {stylistChosen && (
            <>
              <p style={LABEL}>Stylist</p>
              <p style={{ margin: "0 0 1rem", fontSize: "var(--text-base)", color: "var(--ink)" }}>{stylistName}</p>
            </>
          )}
          {when && (
            <>
              <p style={LABEL}>When</p>
              <p style={{ margin: "0 0 1rem", fontSize: "var(--text-base)", color: "var(--ink)" }}>{when}</p>
            </>
          )}

          <div
            style={{
              borderTop: "1px solid var(--border)",
              paddingTop: "0.875rem",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              fontSize: "var(--text-md)",
              fontWeight: 600,
              color: "var(--ink)",
            }}
          >
            <span>Total</span>
            <span>{estimatedTotalDisplay}</span>
          </div>
          <p style={{ margin: "0.25rem 0 0", fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
            About {totalTime} min. Final price is confirmed by the salon.
          </p>
        </>
      )}
    </aside>
  );
};

export default BookingAside;
