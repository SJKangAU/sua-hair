// BookingConfirmation.tsx
// "Request received" / "Booked" screen shown after the server accepts a booking —
// B&W luxury theme. A request is NOT a confirmation: it is confirmed only when the
// salon approves it (DEC-038), unless every service needs no approval (DEC-059). It shows what the SERVER decided: the stylist
// who was assigned (which matters for "Any Available Stylist") and the exact price.
//
// Calendar export buttons (marked "requested"/tentative until confirmed):
//   Google Calendar — opens a pre-filled URL in a new tab (getGoogleCalendarLink)
//   Apple / Outlook — downloads an .ics file (downloadICSFile)

import { getGoogleCalendarLink, downloadICSFile } from "../../lib/calendar";
import { phasesFromLegacy } from "../../lib/bookingPhases";
import { DurationNote } from "../ui/ProcessingNote";
import { parseLocalDate } from "../../lib/dates";
import { SALON_CONFIG } from "../../lib/config";
import type { BookingRequestResult } from "../../lib/bookingApi";
import { fromPrice, FINAL_PRICE_NOTE } from "../../lib/priceLabel";

interface Props {
  result: BookingRequestResult;
  customerName: string;
  /** words to finish "We aim to call you ...", when the salon rings first */
  callWhen?: string;
  onReset: () => void;
}

const CONFIRM_CSS = `
  @keyframes bkConfirmIn {
    from { opacity: 0; transform: translateY(20px); }
    to   { opacity: 1; transform: translateY(0); }
  }
`;

const BookingConfirmation = ({ result, customerName, callWhen, onReset }: Props) => {
  const formattedDate = parseLocalDate(result.date).toLocaleDateString(
    "en-AU",
    { weekday: "long", day: "numeric", month: "long" },
  );

  // What the calendar links need: the request, with the service names joined
  const calendar = {
    date: result.date,
    time: result.time,
    totalTime: result.totalTime,
    stylistName: result.stylistName,
    serviceName: result.services.map((s) => s.name).join(" + "),
    servicePrice: result.total,
  };
  const holdsFor = SALON_CONFIG.pendingHoldHours;
  const confirmed = result.status === "confirmed";

  return (
    <>
      <style>{CONFIRM_CSS}</style>
      <div
        style={{
          padding: "2.5rem 1.75rem",
          fontFamily: "var(--font-body)",
          textAlign: "center",
          animation: "bkConfirmIn 0.4s cubic-bezier(0.22, 1, 0.36, 1) both",
        }}
      >
        {/* Check circle */}
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "var(--ink)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto 1.25rem",
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path
              d="M4 12l5 5 11-11"
              stroke="var(--surface)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <h2
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "clamp(1.65rem, 6.5vw, 2.1rem)",
            fontWeight: 300,
            color: "var(--ink)",
            letterSpacing: "-0.01em",
            margin: "0 0 0.5rem",
            lineHeight: 1.15,
          }}
        >
          {confirmed ? "Booked" : "Request received"}, {customerName.split(" ")[0]}.
        </h2>
        <p
          style={{
            fontSize: "0.82rem",
            color: "var(--grey-muted)",
            marginBottom: "2rem",
            lineHeight: 1.6,
          }}
        >
          {confirmed
            ? "Your booking is confirmed. We will email you if you gave us an address."
            : callWhen
              ? `We aim to call you ${callWhen} to confirm your hair details and booking. Your booking is not confirmed until we speak. If you miss our call, please ring ${SALON_CONFIG.salonPhone}.`
            : result.needsConsultation
              ? `This is not confirmed yet. We will call you to talk through your colour, then confirm your booking. We are holding this time for you for ${holdsFor} hours. If you do not hear from us, please call ${SALON_CONFIG.salonPhone}.`
              : `This is not confirmed yet. We are holding this time for you and the salon will confirm your booking within ${holdsFor} hours — we will email you if you gave us an address.`}
        </p>

        {/* Booking details */}
        <div
          style={{
            background: "var(--paper)",
            borderRadius: "10px",
            padding: "1.25rem",
            marginBottom: "1.75rem",
            textAlign: "left",
            border: `1px solid var(--border)`,
          }}
        >
          {/* Stylist row */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.875rem",
              padding: "0.4rem 0",
              borderBottom: `1px solid var(--border)`,
            }}
          >
            <span style={{ color: "var(--ink-soft)" }}>
              {result.assignedAutomatically ? "Your stylist" : "Stylist"}
            </span>
            <span
              style={{ fontWeight: 500, color: "var(--ink)" }}
              data-testid="confirmation-stylist"
            >
              {result.stylistName}
            </span>
          </div>

          {/* Services rows */}
          {result.services.map((s, i) => (
              <div
                key={s.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.875rem",
                  padding: "0.4rem 0",
                  borderBottom: `1px solid var(--border)`,
                }}
              >
                <span style={{ color: "var(--ink-soft)" }}>
                  {i === 0 ? "Service" : ""}
                </span>
                <span style={{ fontWeight: 500, color: "var(--ink)" }}>
                  {s.name} · {fromPrice(s.price)}
                </span>
              </div>
            ))}

          {/* Date */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.875rem",
              padding: "0.4rem 0",
              borderBottom: `1px solid var(--border)`,
            }}
          >
            <span style={{ color: "var(--ink-soft)" }}>Date</span>
            <span style={{ fontWeight: 500, color: "var(--ink)" }}>
              {formattedDate}
            </span>
          </div>

          {/* Time */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.875rem",
              padding: "0.4rem 0",
              borderBottom: `1px solid var(--border)`,
            }}
          >
            <span style={{ color: "var(--ink-soft)" }}>Time</span>
            <span style={{ fontWeight: 500, color: "var(--ink)" }}>
              {result.time}
            </span>
          </div>

          {/* Total */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: "0.875rem",
              padding: "0.5rem 0 0",
            }}
          >
            <span style={{ color: "var(--ink-soft)" }}>Total</span>
            <span
              style={{ fontWeight: 700, color: "var(--ink)" }}
              data-testid="confirmation-total"
            >
              {fromPrice(result.total)}
            </span>
          </div>
          <p data-testid="final-price-note" style={{ margin: "0.25rem 0 0", fontSize: "var(--text-xs)", color: "var(--grey-muted)", textAlign: "right" }}>
            {FINAL_PRICE_NOTE}
          </p>

          {result.restTime > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
              <DurationNote
                startTime={result.time}
                phases={phasesFromLegacy(result.activeTime, result.restTime, result.totalTime)}
              />
            </div>
          )}
        </div>

        {/* Calendar buttons */}
        <p
          style={{
            fontSize: "0.68rem",
            fontWeight: 700,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--grey-muted)",
            marginBottom: "0.75rem",
          }}
        >
          Add to calendar
        </p>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            justifyContent: "center",
            marginBottom: "1.75rem",
          }}
        >
          <a
            href={getGoogleCalendarLink(calendar)}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              padding: "0.65rem 1.25rem",
              background: "var(--surface)",
              border: `1.5px solid var(--border)`,
              borderRadius: "8px",
              textDecoration: "none",
              fontSize: "0.82rem",
              color: "var(--ink)",
              fontFamily: "var(--font-body)",
              fontWeight: 500,
              transition: "border-color 0.15s ease",
            }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.borderColor = "var(--ink)")
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.borderColor = "var(--border)")
            }
          >
            Google Calendar
          </a>
          <button
            onClick={() => downloadICSFile(calendar)}
            style={{
              padding: "0.65rem 1.25rem",
              background: "var(--surface)",
              border: `1.5px solid var(--border)`,
              borderRadius: "8px",
              cursor: "pointer",
              fontSize: "0.82rem",
              color: "var(--ink)",
              fontFamily: "var(--font-body)",
              fontWeight: 500,
              transition: "border-color 0.15s ease",
            }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.borderColor = "var(--ink)")
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.borderColor = "var(--border)")
            }
          >
            Apple / Outlook
          </button>
        </div>

        {/* Contact note */}
        <p
          style={{
            fontSize: "0.82rem",
            color: "var(--grey-muted)",
            marginBottom: "1.75rem",
          }}
        >
          Need to make changes? Call us on{" "}
          <a
            href={`tel:${SALON_CONFIG.salonPhone.replace(/\D/g, "")}`}
            style={{
              color: "var(--ink)",
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            {SALON_CONFIG.salonPhone}
          </a>
        </p>

        {/* Where to find us */}
        <p
          style={{
            fontSize: "0.82rem",
            color: "var(--grey-muted)",
            marginTop: "-1rem",
            marginBottom: "1.75rem",
          }}
        >
          {SALON_CONFIG.salonAddress} ·{" "}
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              SALON_CONFIG.salonAddress,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: "var(--ink)",
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            Open in Maps
          </a>
        </p>

        {/* Book again */}
        <button
          className="bk-cta"
          onClick={onReset}
          style={{
            padding: "0.75rem 2.5rem",
            background: "var(--ink)",
            color: "var(--surface)",
            border: "none",
            borderRadius: "8px",
            cursor: "pointer",
            fontSize: "var(--text-base)",
            fontWeight: 500,
            fontFamily: "var(--font-body)",
            letterSpacing: "0.04em",
          }}
        >
          Make another booking
        </button>
      </div>
    </>
  );
};

export default BookingConfirmation;
