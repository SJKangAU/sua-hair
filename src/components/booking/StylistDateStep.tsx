// StylistDateStep.tsx
// Step 2 — choose a stylist, then pick a date and time (merged step)
//
// Reads stylists from SalonDataContext and passes them to the radio list.
// Calendar view state (viewYear / viewMonth) is owned internally — it resets
// on remount, which is acceptable because the displayed month is cosmetic.
//
// serviceHash (joined sorted service IDs) is passed to useBookingAvailability
// as the serviceId dependency so that changing the selected services on Step 1
// triggers a fresh availability search even though the hook only uses totalTime
// and activeTime for the actual slot computation.
//
// Navigation guard: useBookingAvailability was updated with an isFirstRender
// ref so that mounting this step during back-navigation does NOT clear the
// already-selected date/time.  Clearing still happens when the user actively
// changes stylistId or serviceHash while on this step.

import { useState } from "react";
import { useSalonData } from "../../context/SalonDataContext";
import useBookingAvailability from "../../hooks/useBookingAvailability";
import useFirstAvailable from "../../hooks/useFirstAvailable";
import { todayString, parseLocalDate } from "../../lib/dates";
import type { FirstSlot } from "../../lib/firstAvailable";
import type { Phase } from "../../types";

import MonthCalendar from "./MonthCalendar";
import TimeSlotGrid from "./TimeSlotGrid";
import TileCheck from "./TileCheck";

interface Props {
  stylistId: string;
  date: string;
  time: string;
  totalTime: number;
  totalActiveTime: number;
  // The booking's phases (omitted for a plain hands-on + processing booking)
  phases?: Phase[];
  serviceHash: string; // joined sorted service IDs — triggers re-availability on change
  onStylistSelect: (id: string) => void;
  onDateSelect: (date: string) => void;
  onTimeSelect: (time: string) => void;
}

const Avatar = ({ label, photoUrl }: { label: string; photoUrl?: string }) =>
  photoUrl ? (
    <img src={photoUrl} alt="" className="bk-avatar" style={{ objectFit: "cover" }} />
  ) : (
    <span aria-hidden="true" className="bk-avatar">
      {label}
    </span>
  );

// "Next: Tue 16 Dec, 10:30 AM" (or "Next: today, ..." / "tomorrow")
const nextLabel = (slot: FirstSlot | undefined, loading: boolean, today: string): string => {
  if (!slot) return loading ? "Checking times..." : "No times in the next 2 weeks";
  const d = parseLocalDate(slot.date);
  const tomorrow = parseLocalDate(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day =
    slot.date === today
      ? "today"
      : slot.date === `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`
      ? "tomorrow"
      : d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  return `Next: ${day}, ${slot.time}`;
};

const StylistDateStep = ({
  stylistId,
  date,
  time,
  totalTime,
  totalActiveTime,
  phases,
  serviceHash,
  onStylistSelect,
  onDateSelect,
  onTimeSelect,
}: Props) => {
  const { stylists, salonSettings } = useSalonData();
  const today = todayString();

  // Calendar view state (internal — resets on remount, which is fine)
  const initialDate = date ? parseLocalDate(date) : parseLocalDate(today);
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  const allStylistIds = stylists.map((s) => s.id);
  const isAny = stylistId === "any";
  const stylistsLoaded = stylists.length > 0;

  const { slots, loadingSlots, availableDays } = useBookingAvailability({
    stylistId,
    serviceId: serviceHash,
    date,
    totalTime,
    activeTime: totalActiveTime,
    phases,
    allStylistIds,
    isAny,
    viewYear,
    viewMonth,
    stylistsLoaded,
    onDateSelect,
    onTimeSelect,
    onViewChange: (y, m) => {
      setViewYear(y);
      setViewMonth(m);
    },
  });

  const first = useFirstAvailable(allStylistIds, totalTime, totalActiveTime, phases, serviceHash);

  const selectedStylist = stylists.find((s) => s.id === stylistId);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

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
          Who and when?
        </h2>
        <p style={{ fontSize: "var(--text-base)", color: "var(--ink-muted)", margin: 0 }}>
          Not fussy about who? Leave it on "Any available" to see the most times.
        </p>
      </div>

      {/* Stylist selection */}
      <div style={{ marginBottom: "1.75rem" }}>
        <p
          style={{
            fontSize: "var(--text-xs)",
            fontWeight: 700,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--ink-muted)",
            marginBottom: "0.75rem",
          }}
        >
          1 · Choose your stylist
        </p>

        <div className="bk-tiles bk-tiles--people">
          <button
            className="bk-tile bk-tile--wide"
            onClick={() => onStylistSelect("any")}
            aria-pressed={isAny}
          >
            <Avatar label="★" />
            <span className="bk-tile-body">
              <span className="bk-tile-name">Any Available Stylist</span>
              <span className="bk-tile-meta">
                {first.any ? nextLabel(first.any, false, today) : "We'll match you with whoever is free"}
              </span>
            </span>
            <TileCheck selected={isAny} />
          </button>

          {stylists.map((stylist) => {
            const isSelected = stylistId === stylist.id;
            return (
              <button
                key={stylist.id}
                className="bk-tile bk-tile--person"
                onClick={() => onStylistSelect(stylist.id)}
                aria-pressed={isSelected}
              >
                <Avatar label={stylist.name.charAt(0)} photoUrl={stylist.photoUrl} />
                <span className="bk-tile-body">
                  <span className="bk-tile-name">{stylist.name}</span>
                  <span className="bk-tile-meta">{stylist.role}</span>
                  <span className="bk-tile-meta bk-tile-next">{nextLabel(first.byStylist[stylist.id], first.loading, today)}</span>
                </span>
                <TileCheck selected={isSelected} />
              </button>
            );
          })}
        </div>
      </div>

      {/* Calendar section */}
      <div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "0.75rem",
          }}
        >
          <p
            style={{
              fontSize: "var(--text-xs)",
              fontWeight: 700,
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "var(--grey-muted)",
              margin: 0,
            }}
          >
            {isAny
              ? "2 · Pick a day"
              : `2 · Pick a day with ${selectedStylist?.name ?? "your stylist"}`}
          </p>
        </div>

        <MonthCalendar
          viewYear={viewYear}
          viewMonth={viewMonth}
          selectedDate={date}
          today={today}
          availableDays={availableDays}
          salonSettings={salonSettings}
          onDateSelect={(d) => {
            onDateSelect(d);
            onTimeSelect("");
          }}
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
        />

        {/* Time slots — shown once a date is selected */}
        {date && (
          <TimeSlotGrid
            date={date}
            time={time}
            slots={slots}
            loading={loadingSlots}
            onTimeSelect={onTimeSelect}
            stylistId={stylistId}
          />
        )}
      </div>
    </div>
  );
};

export default StylistDateStep;
