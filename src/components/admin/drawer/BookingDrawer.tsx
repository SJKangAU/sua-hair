// BookingDrawer.tsx
// Right-hand drawer for a single booking — replaces the old centred modal.
//
// Sections, top to bottom:
//   Status         badge, Confirm (pending) and the progress row
//                  Arrived / In service / Completed / No-show
//   When & who     date, time, stylist, and a Reschedule action
//   Service        services + price, the Apply | Processing | Finish phase
//                  bar with -15 / +15 min buttons and Edit phases
//   Notes          editable
//   History        created, confirmed, moved... with timestamps
//   Footer (sticky) Save changes, Message, Cancel booking (Restore if released)
//
// Status, move and cancel actions apply immediately and the drawer stays open,
// re-rendering from the live booking in context. Notes and phase lengths are
// held as a draft until Save changes; closing with a draft asks first.
// Everything status-related goes through useBookingActions, so toasts, the
// cancel Undo and the restore-time slot check behave as they do elsewhere.

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  CalendarClock,
  Check,
  MessageSquare,
  RotateCcw,
  Save,
} from "lucide-react";
import Drawer from "../../ui/Drawer";
import Badge from "../../ui/Badge";
import StatusIcon from "../../ui/StatusIcon";
import PhaseBar from "./PhaseBar";
import ConsultationSection from "./ConsultationSection";
import HairAnswers from "../HairAnswers";
import BookingPhotos from "../BookingPhotos";
import PhasesEditor from "../PhasesEditor";
import BookingHistory from "./BookingHistory";
import RescheduleForm from "./RescheduleForm";
import ConflictNotice from "../ConflictNotice";
import { useBookingContext } from "../../../context/BookingContext";
import { useToastContext } from "../../../context/ToastContext";
import useBookingActions from "../../../hooks/useBookingActions";
import {
  describeConflict,
  getSalonHoursForDate,
  minutesToTimeString,
  timeStringToMinutes,
} from "../../../lib/scheduling";
import {
  formatClockTime,
  getRestoreStatus,
  getStatusActions,
  isSlotFreeing,
  STATUS_LABELS,
} from "../../../lib/bookingStatus";
import { buildHistoryView } from "../../../lib/bookingHistory";
import { resolvePhases, segmentsFor } from "../../../lib/bookingPhases";
import { planPhaseEdit } from "../../../lib/phaseEdit";
import { freeWindowSentence, freeWindows, type FreeWindow } from "../../../lib/processingWindow";
import { BookingConflictError } from "../../../lib/bookingConflicts";
import { useSalonData } from "../../../context/SalonDataContext";
import { formatDisplayDate } from "../../../lib/dates";
import { auth } from "../../../lib/firebase";
import useAppUser from "../../../hooks/useAppUser";
import { clientIdOfBookingRow, useClientAlerts } from "../../../hooks/useClientAlerts";
import { NOTES_HINT } from "../../../lib/clientActions";
import { AlertBadge, RequestedHeart } from "../ClientBadges";
import AlertAckDialog from "../AlertAckDialog";
import type { Booking, BookingStatus, Phase } from "../../../types";
import { fromPrice } from "../../../lib/priceLabel";
import { stylistRequestLabel, stylistRequestOf } from "../../../lib/stylistRequest";

interface Props {
  bookingId: string;
  onClose: () => void;
  // "Book someone into this gap": the page opens the new-booking form for the stylist and the free window
  onBookGap?: (booking: Booking, window: FreeWindow) => void;
}

// The four check-in steps shown as a button row
const PROGRESS_STEPS: { status: BookingStatus; label: string }[] = [
  { status: "arrived", label: "Arrived" },
  { status: "in_service", label: "In service" },
  { status: "completed", label: "Completed" },
  { status: "no_show", label: "No-show" },
];

// Only real service bookings have a lifecycle and apply/processing phases;
// breaks and training blocks are just time held in the diary.
const isServiceBooking = (b: Booking): boolean =>
  b.bookingType === "customer" || b.bookingType === "walkin";

// ── Small layout helpers ─────────────────────────────────────────────────────

const Section = ({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section style={{ marginBottom: "1.5rem" }}>
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.75rem",
        marginBottom: "0.625rem",
      }}
    >
      <h3
        style={{
          margin: 0,
          fontSize: "var(--text-xs)",
          fontWeight: 700,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--ink-muted)",
        }}
      >
        {title}
      </h3>
      {action}
    </div>
    {children}
  </section>
);

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div
    style={{
      display: "grid",
      gridTemplateColumns: "88px 1fr",
      gap: "0.75rem",
      padding: "0.5rem 0",
      borderBottom: "1px solid var(--admin-row-border)",
      fontSize: "var(--text-base)",
      alignItems: "baseline",
    }}
  >
    <span style={{ color: "var(--ink-muted)", fontSize: "var(--text-sm)" }}>
      {label}
    </span>
    <span style={{ color: "var(--ink)", minWidth: 0, overflowWrap: "anywhere" }}>
      {children}
    </span>
  </div>
);

const outlinedButton: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "0.4rem",
  padding: "0.5rem 0.9rem",
  background: "transparent",
  color: "var(--ink)",
  border: "1px solid var(--border-strong)",
  borderRadius: "6px",
  fontSize: "var(--text-sm)",
  fontWeight: 500,
  fontFamily: "var(--font-body)",
  cursor: "pointer",
};

const filledButton: React.CSSProperties = {
  ...outlinedButton,
  background: "var(--accent)",
  color: "var(--surface)",
  border: "1px solid var(--accent)",
  fontWeight: 600,
};

// ── The drawer ───────────────────────────────────────────────────────────────

// Looks the booking up live so every optimistic update (status, move, notes,
// timings) shows straight away; renders nothing if it no longer exists.
const BookingDrawer = ({ bookingId, onClose, onBookGap }: Props) => {
  const { bookings } = useBookingContext();
  const booking = bookings.find((b) => b.id === bookingId);

  useEffect(() => {
    if (!booking) onClose();
  }, [booking, onClose]);

  if (!booking) return null;
  return <DrawerContent key={booking.id} booking={booking} onClose={onClose} onBookGap={onBookGap} />;
};

const DrawerContent = ({
  booking,
  onClose,
  onBookGap,
}: {
  booking: Booking;
  onClose: () => void;
  onBookGap?: Props["onBookGap"];
}) => {
  const { bookings, updatePhases, updateNotes, updateStaffNote, setRequestedStylist } = useBookingContext();
  const { appUser } = useAppUser();
  const isOwner = appUser?.role === "owner";
  // a client with an alert: a badge here, and a popup that must be acknowledged when the booking is opened
  // Only listen where the rules let this person read the client's card (the owner, a stylist on their own
  // booking, or one the owner has given access to): a denied live listener can crash the Firestore SDK
  const access = appUser?.clientAccess;
  const mayReadCard =
    isOwner ||
    (appUser?.role === "stylist" &&
      (booking.stylistId === appUser.stylistId || access?.all === true || access?.stylistIds.includes(booking.stylistId) === true));
  const clientAlerts = useClientAlerts(mayReadCard ? clientIdOfBookingRow(booking) : null);
  const [alertAcked, setAlertAcked] = useState(false);
  const { salonSettings, stylists: allStylists } = useSalonData();
  const stylistNameOf = (id: string) => allStylists.find((s) => s.id === id)?.name;
  const { addToast } = useToastContext();
  const { changeStatus } = useBookingActions();

  // Drafts: null means "untouched — show what is saved"
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [staffNoteDraft, setStaffNoteDraft] = useState<string | null>(null);
  const [phasesDraft, setPhasesDraft] = useState<Phase[] | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const isService = isServiceBooking(booking);
  const released = isSlotFreeing(booking.status);
  const actions = getStatusActions(booking.status);
  const canCancel = actions.some((a) => a.status === "cancelled");
  const canReschedule =
    !released &&
    (booking.status === "pending" ||
      booking.status === "confirmed" ||
      booking.status === "arrived");
  const canEditPhases =
    isService && !released && booking.status !== "completed";

  // This booking's phases: its own, or derived from hands-on + processing for
  // bookings made before phases existed
  const savedPhases = resolvePhases(booking);
  const phases = phasesDraft ?? savedPhases;
  const notes = notesDraft ?? booking.notes ?? "";
  const staffNote = staffNoteDraft ?? booking.staffNote ?? "";

  const phasesDirty =
    phasesDraft !== null &&
    JSON.stringify(phasesDraft) !== JSON.stringify(savedPhases);
  const notesDirty =
    notesDraft !== null && notesDraft.trim() !== (booking.notes ?? "").trim();
  const staffNoteDirty =
    staffNoteDraft !== null && staffNoteDraft.trim() !== (booking.staffNote ?? "").trim();
  const dirty = phasesDirty || notesDirty || staffNoteDirty;

  const startMinutes = timeStringToMinutes(booking.time);
  const hours = getSalonHoursForDate(booking.date, salonSettings);
  const closeMinutes = hours ? hours.close * 60 : null;

  // Every change is checked against every busy block of every other booking for
  // this stylist (the save repeats the check inside a transaction)
  const plan = phasesDirty
    ? planPhaseEdit(
        {
          id: booking.id,
          stylistId: booking.stylistId,
          date: booking.date,
          time: booking.time,
        },
        phases,
        bookings,
        closeMinutes,
        describeConflict,
        savedPhases,
      )
    : null;
  const phaseProblem = plan && !plan.ok ? plan : null;

  // New end time, live as the numbers change
  const lengths = phases.every((p) => Number.isFinite(p.minutes));
  const shownPhases = lengths ? phases : savedPhases;
  const shownSegments = segmentsFor(startMinutes, shownPhases);
  const endTime = minutesToTimeString(
    shownSegments.length > 0
      ? shownSegments[shownSegments.length - 1].end
      : startMinutes,
  );
  const gapWindows = freeWindows(booking.time, shownPhases);
  const gapOpen = ["pending", "confirmed", "arrived", "in_service"].includes(booking.status);
  const firstRest = shownSegments.find((seg) => seg.type === "rest");
  const returnTime = firstRest ? minutesToTimeString(firstRest.end) : undefined;

  const requestClose = () => {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (phasesDirty) {
        await updatePhases(booking.id, phases);
      }
      if (notesDirty) await updateNotes(booking.id, notes);
      if (staffNoteDirty) {
        const user = auth.currentUser;
        await updateStaffNote(booking.id, staffNote, {
          uid: user?.uid ?? "",
          name: user?.displayName || user?.email || "Staff",
        });
      }
      setPhasesDraft(null);
      setNotesDraft(null);
      setStaffNoteDraft(null);
      addToast("Changes saved", "success");
    } catch (err) {
      // A collision found at save time (someone booked the time meanwhile):
      // say who, and nothing was saved
      addToast(
        err instanceof BookingConflictError
          ? err.message
          : "Failed to save changes. Please try again.",
        "error",
      );
    }
    setSaving(false);
  };

  const phone = booking.customerPhone?.trim();
  const arrival = formatClockTime(booking.arrivedAt);
  const services =
    booking.services && booking.services.length > 0
      ? booking.services.map((s) => ({ name: s.name, price: s.price }))
      : [{ name: booking.serviceName, price: booking.servicePrice }];

  const canSave = dirty && !phaseProblem && !saving;

  // ── Header ─────────────────────────────────────────────────────────────────
  const subtitle = (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "0.5rem",
      }}
    >
      <Badge variant={booking.status} />
      {booking.requestedStylist && <RequestedHeart />}
      {clientAlerts.length > 0 && <AlertBadge count={clientAlerts.length} />}
      {booking.bookingType !== "customer" && (
        <Badge variant={booking.bookingType} />
      )}
      {booking.status === "arrived" && arrival && (
        <span style={{ fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
          at {arrival}
        </span>
      )}
    </div>
  );

  // ── Footer ─────────────────────────────────────────────────────────────────
  const footer = (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem" }}>
      {confirmDiscard && (
        <div
          role="alertdialog"
          aria-label="Unsaved changes"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            flexWrap: "wrap",
            padding: "0.625rem 0.75rem",
            border: "1px solid var(--ink)",
            borderRadius: "6px",
            fontSize: "var(--text-sm)",
          }}
        >
          <span>You have unsaved changes.</span>
          <span style={{ display: "flex", gap: "0.5rem" }}>
            <button
              className="bk-ghost"
              onClick={() => setConfirmDiscard(false)}
              style={outlinedButton}
            >
              Keep editing
            </button>
            <button className="bk-cta" onClick={onClose} style={filledButton}>
              Discard
            </button>
          </span>
        </div>
      )}
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button
          className="bk-cta"
          onClick={handleSave}
          disabled={!canSave}
          style={{
            ...filledButton,
            flex: "1 1 auto",
            background: canSave ? "var(--accent)" : "var(--border)",
            color: canSave ? "var(--surface)" : "var(--grey-muted)",
            border: `1px solid ${canSave ? "var(--accent)" : "var(--border)"}`,
            cursor: canSave ? "pointer" : "not-allowed",
          }}
        >
          <Save size={15} strokeWidth={2} aria-hidden="true" />
          {saving ? "Saving…" : "Save changes"}
        </button>

        {isService &&
          (phone ? (
            <a
              className="bk-ghost"
              href={`sms:${phone}`}
              style={{ ...outlinedButton, textDecoration: "none" }}
            >
              <MessageSquare size={15} strokeWidth={2} aria-hidden="true" />
              Message
            </a>
          ) : (
            <button
              disabled
              title="No phone number on this booking"
              style={{
                ...outlinedButton,
                color: "var(--grey-muted)",
                cursor: "not-allowed",
              }}
            >
              <MessageSquare size={15} strokeWidth={2} aria-hidden="true" />
              Message
            </button>
          ))}

        {released ? (
          <button
            className="bk-ghost"
            onClick={() => void changeStatus(booking.id, getRestoreStatus(booking))}
            style={outlinedButton}
          >
            <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
            Restore
          </button>
        ) : (
          <button
            className="bk-ghost"
            onClick={() => void changeStatus(booking.id, "cancelled")}
            disabled={!canCancel}
            title={
              canCancel
                ? undefined
                : "A booking can't be cancelled once service has started"
            }
            style={{
              ...outlinedButton,
              color: canCancel ? "var(--ink)" : "var(--grey-muted)",
              cursor: canCancel ? "pointer" : "not-allowed",
            }}
          >
            Cancel booking
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {clientAlerts.length > 0 && !alertAcked && (
        <AlertAckDialog clientName={booking.customerName} alerts={clientAlerts} onAcknowledge={() => setAlertAcked(true)} />
      )}
    <Drawer
      title={booking.customerName}
      subtitle={subtitle}
      onClose={requestClose}
      footer={footer}
    >
      {/* ── Status ── */}
      {isService && (
        <Section title="Status">
          {released ? (
            <p
              style={{
                margin: 0,
                padding: "0.75rem 0.9rem",
                border: "1px dashed var(--border-strong)",
                borderRadius: "6px",
                fontSize: "var(--text-sm)",
                color: "var(--ink-muted)",
                lineHeight: 1.5,
              }}
            >
              This booking is {STATUS_LABELS[booking.status].toLowerCase()}, so
              its time is free for other clients. Restore it to bring it back.
            </p>
          ) : (
            <>
              {booking.status === "pending" && (
                <button
                  className="bk-cta"
                  onClick={() => void changeStatus(booking.id, "confirmed")}
                  style={{
                    ...filledButton,
                    width: "100%",
                    marginBottom: "0.625rem",
                    padding: "0.65rem 0.9rem",
                  }}
                >
                  <Check size={16} strokeWidth={2} aria-hidden="true" />
                  Confirm booking
                </button>
              )}
              <div
                role="group"
                aria-label="Check-in progress"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, 1fr)",
                  gap: "0.5rem",
                }}
              >
                {PROGRESS_STEPS.map((step) => {
                  const current = booking.status === step.status;
                  const allowed = actions.some((a) => a.status === step.status);
                  return (
                    <button
                      key={step.status}
                      className={current ? undefined : "bk-ghost"}
                      aria-pressed={current}
                      disabled={!allowed && !current}
                      onClick={() => void changeStatus(booking.id, step.status)}
                      title={
                        !allowed && !current && booking.status === "pending"
                          ? "Confirm the booking first"
                          : undefined
                      }
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "0.3rem",
                        padding: "0.6rem 0.25rem",
                        borderRadius: "8px",
                        fontSize: "var(--text-xs)",
                        fontWeight: current ? 700 : 500,
                        fontFamily: "var(--font-body)",
                        background: current ? "var(--accent)" : "transparent",
                        color: current
                          ? "var(--surface)"
                          : allowed
                          ? "var(--ink)"
                          : "var(--grey-muted)",
                        border: `1px solid ${
                          current
                            ? "var(--accent)"
                            : allowed
                            ? "var(--border-strong)"
                            : "var(--border)"
                        }`,
                        cursor: allowed ? "pointer" : "default",
                        opacity: allowed || current ? 1 : 0.6,
                      }}
                    >
                      <StatusIcon status={step.status} size={16} />
                      {step.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </Section>
      )}

      {/* ── When & who ── */}
      <Section
        title="When and who"
        action={
          canReschedule && !rescheduling ? (
            <button
              className="bk-ghost"
              onClick={() => setRescheduling(true)}
              style={outlinedButton}
            >
              <CalendarClock size={15} strokeWidth={2} aria-hidden="true" />
              Reschedule
            </button>
          ) : undefined
        }
      >
        <div>
          {isService && phone && (
            <Row label="Phone">
              <a
                href={`tel:${phone}`}
                style={{ color: "var(--ink)", textDecoration: "underline" }}
              >
                {phone}
              </a>
            </Row>
          )}
          <Row label="Date">
            {formatDisplayDate(booking.date, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </Row>
          <Row label="Time">
            {booking.time} – {endTime}
          </Row>
          <Row label="Stylist">
            {booking.stylistName}
            {stylistRequestLabel(booking, stylistNameOf) && (
              <span
                data-testid="drawer-stylist-request"
                style={{ marginLeft: 8, fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--ink-muted)" }}
              >
                {stylistRequestOf(booking) === "requested"
                  ? `· ${stylistRequestLabel(booking, stylistNameOf)}, keep with them`
                  : "· Client doesn't mind who"}
              </span>
            )}
          </Row>
        </div>
        {rescheduling && (
          <RescheduleForm
            booking={booking}
            onDone={() => setRescheduling(false)}
          />
        )}
      </Section>

      {/* ── Colour consultation: ring them first, and what they answered ── */}
      {booking.consultation && (
        <Section title="Colour consultation">
          <ConsultationSection booking={booking} />
        </Section>
      )}

      {/* ── Your hair: current and desired hair, with the client's pictures ── */}
      {booking.hair && (
        <Section title="Their hair">
          <HairAnswers hair={booking.hair} />
        </Section>
      )}

        {booking.photos && booking.photos.length > 0 && (
          <Section title="Their photos">
            <BookingPhotos key={booking.id} bookingId={booking.id} />
          </Section>
        )}

      {/* ── Service ── */}
      {isService ? (
        <Section title="Service">
          <div style={{ marginBottom: "1rem" }}>
            {services.map((s, i) => (
              <div
                key={`${s.name}-${i}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "1rem",
                  padding: "0.4rem 0",
                  fontSize: "var(--text-base)",
                }}
              >
                <span>{s.name}</span>
                <span style={{ fontWeight: 600 }}>{fromPrice(s.price)}</span>
              </div>
            ))}
            {services.length > 1 && (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "0.5rem 0 0",
                  marginTop: "0.25rem",
                  borderTop: "1px solid var(--border)",
                  fontSize: "var(--text-base)",
                  fontWeight: 700,
                }}
              >
                <span>Total</span>
                <span>{fromPrice(booking.servicePrice)}</span>
              </div>
            )}
            {booking.stylistId === "any" && (
              <p
                style={{
                  margin: "0.4rem 0 0",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-muted)",
                }}
              >
                Estimate — the final price depends on which stylist takes it.
              </p>
            )}
          </div>

          <PhaseBar phases={shownPhases} returnTime={returnTime} />

          {/* The stylist is free while the product processes: say so, and offer the gap */}
          {gapOpen &&
            gapWindows.map((w) => (
              <div
                key={w.start}
                data-testid="drawer-free-window"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem 1rem",
                  marginTop: "0.75rem",
                  padding: "0.6rem 0.75rem",
                  border: "1px solid var(--border-strong)",
                  borderRadius: 8,
                  background: "var(--surface-raised)",
                  fontSize: "var(--text-sm)",
                  color: "var(--ink)",
                }}
              >
                <span style={{ minWidth: 0 }}>{freeWindowSentence(w)}</span>
                {onBookGap && (
                  <button
                    type="button"
                    data-testid="book-into-gap"
                    onClick={() => onBookGap(booking, w)}
                    style={{ ...outlinedButton, width: "auto", whiteSpace: "nowrap" }}
                  >
                    Book someone into this gap
                  </button>
                )}
              </div>
            ))}

          {canEditPhases && (
            <div style={{ marginTop: "1rem" }}>
              <p
                style={{
                  margin: "0 0 0.625rem",
                  fontSize: "var(--text-xs)",
                  color: "var(--ink-muted)",
                  lineHeight: 1.5,
                }}
              >
                Change this booking's phases in 15-minute steps. Everything after a
                change moves with it. This booking only - the service in Manage →
                Services is unchanged.
              </p>
              <PhasesEditor
                phases={phases}
                onChange={setPhasesDraft}
                disabled={saving}
              />
              <p
                data-testid="phase-end-time"
                style={{
                  margin: "0.75rem 0 0",
                  fontSize: "var(--text-sm)",
                  fontWeight: 600,
                  color: "var(--ink)",
                }}
              >
                {booking.time} – {endTime}
                {returnTime ? ` · stylist back at ${returnTime}` : ""}
              </p>

              {phaseProblem && (
                <div style={{ marginTop: "0.75rem" }}>
                  <ConflictNotice message={phaseProblem.message} />
                  {phaseProblem.reason === "conflict" && phaseProblem.suggestion && (
                    <button
                      type="button"
                      className="bk-cta"
                      onClick={() => setPhasesDraft(phaseProblem.suggestion)}
                      style={{
                        ...outlinedButton,
                        background: "var(--ink)",
                        color: "var(--surface)",
                      }}
                    >
                      Move the return to the next free time
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </Section>
      ) : (
        <Section title="Block">
          <Row label="Type">{booking.serviceName || "Blocked time"}</Row>
          <Row label="Length">{booking.totalTime} min</Row>
        </Section>
      )}

      {/* ── Notes ── */}
      <Section title="Notes">
        <textarea
          value={notes}
          onChange={(e) => setNotesDraft(e.target.value)}
          rows={3}
          aria-label="Notes"
          placeholder="Add a note for this booking…"
          style={{
            width: "100%",
            padding: "0.65rem 0.75rem",
            border: "1px solid var(--border-strong)",
            borderRadius: "8px",
            fontSize: "var(--text-base)",
            fontFamily: "var(--font-body)",
            lineHeight: 1.5,
            color: "var(--ink)",
            background: "var(--surface)",
            resize: "vertical",
            boxSizing: "border-box",
          }}
        />
      </Section>

      {/* ── Staff note: copied into the client's history, linked to this booking ── */}
      {isService && (
        <Section title="Staff note">
          <textarea
            value={staffNote}
            onChange={(e) => setStaffNoteDraft(e.target.value)}
            rows={3}
            maxLength={2000}
            aria-label="Staff note"
            data-testid="staff-note-input"
            placeholder="A note for staff about this appointment (also saved to the client's history)…"
            style={{
              width: "100%",
              padding: "0.65rem 0.75rem",
              border: "1px solid var(--border-strong)",
              borderRadius: "8px",
              fontSize: "var(--text-base)",
              fontFamily: "var(--font-body)",
              lineHeight: 1.5,
              color: "var(--ink)",
              background: "var(--surface)",
              resize: "vertical",
              boxSizing: "border-box",
            }}
          />
          <p style={{ margin: "0.35rem 0 0", fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
            Staff only. {NOTES_HINT}
          </p>
          {booking.staffNoteBy && booking.staffNote && (
            <p data-testid="staff-note-by" style={{ margin: "0.25rem 0 0", fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
              Last written by {booking.staffNoteBy}
            </p>
          )}
        </Section>
      )}

      {/* ── The client asked for this stylist (the heart): owner sets it ── */}
      {isService && isOwner && booking.stylistId !== "any" && (
        <Section title="Stylist request">
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "var(--text-sm)" }}>
            <input
              type="checkbox"
              data-testid="requested-stylist-toggle"
              checked={!!booking.requestedStylist}
              onChange={(e) =>
                void setRequestedStylist(booking.id, e.target.checked).catch(() =>
                  addToast("Couldn't update the booking. Please try again.", "error"),
                )
              }
            />
            <span>The client asked for this stylist by name (shows a heart; please don't move it)</span>
          </label>
        </Section>
      )}

      {/* ── History ── */}
      <Section title="History">
        <BookingHistory entries={buildHistoryView(booking)} />
      </Section>
    </Drawer>
    </>
  );
};

export default BookingDrawer;
