// DetailsStep.tsx
// Step 3 — customer details form with a compact booking summary at the top
//
// Receives selectedServices with priceDisplay already computed (accounting
// for the chosen stylist level), so this component does no price maths.
//
// Phone number is entered manually — the public form deliberately never
// looks up a customer's identity by phone: `customerLookups` reads are
// staff-only (see firestore.rules), because a get-by-phone would let an
// anonymous visitor learn another customer's name and visit count just
// by knowing/guessing their number. See BookingForm.handlePhoneChange.
//
// Validation errors (phone / name / email) are set by BookingForm on submit and
// cleared here on each keystroke so feedback disappears as soon as the user
// starts correcting.

import { parseLocalDate } from "../../lib/dates";
import type { ConsultationDraft } from "../../lib/consultation";
import ConsultationQuestionnaire from "./ConsultationQuestionnaire";
import { FINAL_PRICE_NOTE } from "../../lib/priceLabel";

interface SelectedServiceDisplay {
  id: string;
  name: string;
  priceDisplay: string; // "$45" or "$45 – $80" for first-available
  totalTime: number;
}

interface Props {
  selectedServices: SelectedServiceDisplay[];
  stylistName: string;
  date: string;
  time: string;
  totalTime: number;
  estimatedTotalDisplay: string; // "$120" or "$120 – $180"
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  notes: string;
  consent: boolean;
  marketing: boolean;
  // a named stylist was chosen: ask what should happen if they cannot make it
  stylistChosen?: boolean;
  stylistOnly?: boolean;
  onStylistOnlyChange?: (value: boolean) => void;
  errors: { name?: string; phone?: string; email?: string };
  // a chosen service needs a phone consultation first: the questionnaire is shown and required
  needsConsultation?: boolean;
  consultation?: ConsultationDraft;
  onConsultationChange?: (value: ConsultationDraft) => void;
  onPhoneChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onConsentChange: (value: boolean) => void;
  onMarketingChange: (value: boolean) => void;
}

const LABEL_STYLE: React.CSSProperties = {
  display: "block",
  fontSize: "0.65rem",
  fontWeight: 700,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  color: "var(--ink-soft)",
  marginBottom: "0.5rem",
};

const INPUT_BASE: React.CSSProperties = {
  width: "100%",
  padding: "0.875rem 1rem",
  border: `1.5px solid var(--border)`,
  borderRadius: "8px",
  fontSize: "1rem", // 16px minimum — below this iOS Safari auto-zooms on focus
  background: "var(--surface)",
  color: "var(--ink)",
  outline: "none",
  boxSizing: "border-box",
  fontFamily: "var(--font-body)",
  transition: "border-color var(--transition-fast)",
};

const DetailsStep = ({
  selectedServices,
  stylistName,
  date,
  time,
  totalTime,
  estimatedTotalDisplay,
  customerName,
  customerPhone,
  customerEmail,
  notes,
  consent,
  marketing,
  stylistChosen = false,
  stylistOnly = false,
  onStylistOnlyChange,
  errors,
  needsConsultation,
  consultation,
  onConsultationChange,
  onPhoneChange,
  onNameChange,
  onEmailChange,
  onNotesChange,
  onConsentChange,
  onMarketingChange,
}: Props) => {
  const formattedDate = date
    ? parseLocalDate(date).toLocaleDateString("en-AU", {
        weekday: "short",
        day: "numeric",
        month: "long",
      })
    : "";

  return (
    <div>
      {/* Heading */}
      <div style={{ marginBottom: "1.5rem" }}>
        <h2
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "2rem",
            fontWeight: 300,
            color: "var(--ink)",
            letterSpacing: "-0.01em",
            margin: "0 0 0.25rem",
            lineHeight: 1.15,
          }}
        >
          Your Details
        </h2>
        <p
          style={{
            fontSize: "var(--text-sm)",
            color: "var(--grey-muted)",
            margin: 0,
          }}
        >
          Almost there — just a few details
        </p>
      </div>

      {/* Compact booking summary */}
      <div
        style={{
          background: "var(--paper)",
          borderRadius: "10px",
          padding: "1.125rem",
          marginBottom: "1.75rem",
        }}
      >
        <p
          style={{
            fontSize: "var(--text-2xs)",
            fontWeight: 700,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--grey-muted)",
            margin: "0 0 0.875rem",
          }}
        >
          Your Booking
        </p>

        {/* Services */}
        {selectedServices.map((s) => (
          <div
            key={s.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "0.375rem",
            }}
          >
            <span style={{ fontSize: "var(--text-sm)", color: "var(--ink)" }}>
              {s.name}
            </span>
            <span
              style={{
                fontSize: "var(--text-sm)",
                fontWeight: 600,
                color: "var(--ink)",
              }}
            >
              {s.priceDisplay}
            </span>
          </div>
        ))}

        {/* Stylist / date / time */}
        <div
          style={{
            borderTop: `1px solid var(--border)`,
            marginTop: "0.75rem",
            paddingTop: "0.75rem",
          }}
        >
          <p
            style={{
              margin: "0 0 2px",
              fontSize: "var(--text-xs)",
              color: "var(--ink-muted)",
            }}
          >
            {stylistName}
          </p>
          <p
            style={{
              margin: 0,
              fontSize: "var(--text-xs)",
              color: "var(--ink-muted)",
            }}
          >
            {formattedDate}
            {time ? ` · ${time}` : ""}
            {totalTime ? ` · ${totalTime} min` : ""}
          </p>
        </div>

        {/* Total */}
        <div
          style={{
            borderTop: `1px solid var(--border)`,
            marginTop: "0.75rem",
            paddingTop: "0.75rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span
            style={{
              fontSize: "var(--text-xs)",
              fontWeight: 600,
              color: "var(--ink)",
            }}
          >
            Estimated Total
          </span>
          <span
            style={{
              fontSize: "var(--text-md)",
              fontWeight: 700,
              color: "var(--ink)",
            }}
          >
            {estimatedTotalDisplay}
          </span>
        </div>
        <p data-testid="final-price-note" style={{ margin: "0.375rem 0 0", fontSize: "var(--text-xs)", color: "var(--grey-muted)" }}>
          {FINAL_PRICE_NOTE}
        </p>
      </div>

      {/* Form fields */}
      <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
        {/* Phone */}
        <div>
          <label htmlFor="booking-phone" style={LABEL_STYLE}>
            Mobile Number
          </label>
          <input
            id="booking-phone"
            type="tel"
            autoComplete="tel"
            value={customerPhone}
            onChange={(e) => onPhoneChange(e.target.value)}
            placeholder="e.g. 0412 345 678"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "booking-phone-error" : undefined}
            style={{
              ...INPUT_BASE,
              borderColor: errors.phone ? "var(--error)" : "var(--border)",
            }}
          />
          {!errors.phone && (
            <p style={{ color: "var(--ink-muted)", fontSize: "0.75rem", marginTop: "0.375rem" }}>
              We may text you about this booking.
            </p>
          )}
          {errors.phone && (
            <p
              id="booking-phone-error"
              role="alert"
              style={{
                color: "var(--error)",
                fontSize: "0.75rem",
                marginTop: "0.375rem",
              }}
            >
              {errors.phone}
            </p>
          )}
        </div>

        {/* Name */}
        <div>
          <label htmlFor="booking-name" style={LABEL_STYLE}>
            Full Name
          </label>
          <input
            id="booking-name"
            type="text"
            autoComplete="name"
            value={customerName}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Your full name"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "booking-name-error" : undefined}
            style={{
              ...INPUT_BASE,
              borderColor: errors.name ? "var(--error)" : "var(--border)",
            }}
          />
          {errors.name && (
            <p
              id="booking-name-error"
              role="alert"
              style={{
                color: "var(--error)",
                fontSize: "0.75rem",
                marginTop: "0.375rem",
              }}
            >
              {errors.name}
            </p>
          )}
        </div>

        {/* Email — optional; phone stays the primary identifier */}
        <div>
          <label htmlFor="booking-email" style={LABEL_STYLE}>
            Email{" "}
            <span
              style={{
                fontWeight: 400,
                textTransform: "none",
                letterSpacing: 0,
                color: "var(--grey-muted)",
              }}
            >
              — for updates about your booking (optional)
            </span>
          </label>
          <input
            id="booking-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={customerEmail}
            onChange={(e) => onEmailChange(e.target.value)}
            placeholder="you@example.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "booking-email-error" : undefined}
            style={{
              ...INPUT_BASE,
              borderColor: errors.email ? "var(--error)" : "var(--border)",
            }}
          />
          {errors.email && (
            <p
              id="booking-email-error"
              role="alert"
              style={{
                color: "var(--error)",
                fontSize: "0.75rem",
                marginTop: "0.375rem",
              }}
            >
              {errors.email}
            </p>
          )}
        </div>

        {needsConsultation && consultation && onConsultationChange && (
          <ConsultationQuestionnaire
            value={consultation}
            onChange={onConsultationChange}
            phone={customerPhone}
          />
        )}

        {/* Notes */}
        <div>
          <label htmlFor="booking-notes" style={LABEL_STYLE}>
            Notes{" "}
            <span
              style={{
                fontWeight: 400,
                textTransform: "none",
                letterSpacing: 0,
                color: "var(--grey-muted)",
              }}
            >
              (optional)
            </span>
          </label>
          <textarea
            id="booking-notes"
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Any special requests or preferences..."
            rows={3}
            style={{
              ...INPUT_BASE,
              resize: "vertical",
              lineHeight: 1.5,
            }}
          />
        </div>

        {/* A named stylist: is this a preference, or the only stylist they want? "Only" puts a heart on
            the booking so the salon does not move it without calling (DEC-085). Defaults to flexible. */}
        {stylistChosen && onStylistOnlyChange && (
          <fieldset
            data-testid="stylist-preference"
            style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "0.75rem 0.9rem", margin: 0, display: "grid", gap: "0.5rem" }}
          >
            <legend style={{ ...LABEL_STYLE, padding: "0 0.4rem" }}>If {stylistName} can&apos;t make it</legend>
            {[
              { value: false, id: "stylist-flexible", testid: "stylist-flexible", label: `I'm happy with another stylist if ${stylistName} isn't free` },
              { value: true, id: "stylist-only", testid: "stylist-only", label: `${stylistName} only - please call me before changing anything` },
            ].map((o) => (
              <label key={o.id} htmlFor={o.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.625rem", cursor: "pointer", fontSize: "var(--text-sm)", color: "var(--ink)", lineHeight: 1.5 }}>
                <input
                  id={o.id}
                  data-testid={o.testid}
                  type="radio"
                  name="stylist-preference"
                  checked={stylistOnly === o.value}
                  onChange={() => onStylistOnlyChange(o.value)}
                  style={{ width: "18px", height: "18px", marginTop: "1px", flexShrink: 0, accentColor: "var(--ink)", cursor: "pointer" }}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </fieldset>
        )}

        {/* Privacy consent — required before the booking can be submitted.
            The timestamp of consent is recorded on the booking document by
            BookingForm.handleSubmit (consentGivenAt). */}
        <label
          htmlFor="booking-consent"
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "0.625rem",
            cursor: "pointer",
            fontSize: "var(--text-sm)",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          <input
            id="booking-consent"
            type="checkbox"
            checked={consent}
            onChange={(e) => onConsentChange(e.target.checked)}
            required
            style={{
              width: "18px",
              height: "18px",
              marginTop: "1px",
              flexShrink: 0,
              accentColor: "var(--ink)",
              cursor: "pointer",
            }}
          />
          <span>
            I agree to my details being stored to manage my booking. See our{" "}
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "var(--ink)", textDecoration: "underline" }}
            >
              Privacy Policy
            </a>
            .
          </span>
        </label>

        {/* Optional, never pre-ticked: agreeing to hear from the salon about coming back
            (FR-030). A booking confirmation and reminder are sent either way. */}
        <label
          htmlFor="booking-marketing"
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "0.625rem",
            cursor: "pointer",
            fontSize: "var(--text-sm)",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          <input
            id="booking-marketing"
            data-testid="booking-marketing"
            type="checkbox"
            checked={marketing}
            onChange={(e) => onMarketingChange(e.target.checked)}
            style={{
              width: "18px",
              height: "18px",
              marginTop: "1px",
              flexShrink: 0,
              accentColor: "var(--ink)",
              cursor: "pointer",
            }}
          />
          <span>Send me offers and reminders to come back (optional). You can unsubscribe at any time.</span>
        </label>
      </div>
    </div>
  );
};

export default DetailsStep;
