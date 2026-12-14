// useBookingAvailability.ts
// Encapsulates all async availability fetching for the booking flow:
//   - Time slots for a selected date (with proper cancellation on rapid date changes)
//   - Available-day dots for the month view
//   - Next-available date/time pre-selection on mount
//
// Back-navigation guard: the [stylistId, serviceId] effect uses isFirstRender
// to skip clearing the selection on the initial mount.  Without this, navigating
// back to Step 2 would wipe the already-chosen date/time even though nothing
// actually changed.  The clear + re-find still fires on any subsequent change to
// stylistId or serviceId (i.e. when the user actively picks a different stylist).

import { useState, useEffect, useRef, useCallback } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  generateSlots,
  isSalonClosed,
  isPastSameDayCutoff,
  getMinBookableDate,
} from "../lib/scheduling";
import {
  todayString,
  parseLocalDate,
  addDays,
  getDaysInMonth,
} from "../lib/dates";
import { useSalonData } from "../context/SalonDataContext";
import type { Phase, SlotBlock, StylistWeeklyHours } from "../types";
import { firstAvailableByStylist } from "../lib/firstAvailable";

export interface Slot {
  time: string;
  available: boolean;
  reason?: string;
}

interface Options {
  stylistId: string;
  serviceId: string;
  date: string;
  totalTime: number;
  activeTime: number;
  // The selected services' combined phases (DEC-026): lets the engine offer only
  // starts where every hands-on block is free. Absent = hands-on + processing.
  phases?: Phase[];
  allStylistIds: string[];
  isAny: boolean;
  viewYear: number;
  viewMonth: number;
  stylistsLoaded: boolean;
  onDateSelect: (date: string) => void;
  onTimeSelect: (time: string) => void;
  onViewChange: (year: number, month: number) => void;
}

const useBookingAvailability = ({
  stylistId,
  serviceId,
  date,
  totalTime,
  activeTime,
  phases,
  allStylistIds,
  isAny,
  viewYear,
  viewMonth,
  stylistsLoaded,
  onDateSelect,
  onTimeSelect,
  onViewChange,
}: Options) => {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [availableDays, setAvailableDays] = useState<Set<string>>(new Set());

  const { salonSettings, stylists } = useSalonData();
  const salonSettingsRef = useRef(salonSettings);
  useEffect(() => {
    salonSettingsRef.current = salonSettings;
  });
  // Each stylist's own working hours: a time outside them is not offered (the server refuses it)
  const hoursRef = useRef<Record<string, StylistWeeklyHours | undefined>>({});
  useEffect(() => {
    hoursRef.current = Object.fromEntries(stylists.map((s) => [s.id, s.workingHours]));
  });

  const effTotal = totalTime > 0 ? totalTime : 30;
  const effActive = activeTime > 0 ? activeTime : 30;

  // Refs for values that change often but shouldn't re-trigger effects
  const allStylistIdsRef = useRef(allStylistIds);
  const isAnyRef = useRef(isAny);
  const stylistIdRef = useRef(stylistId);
  const dateRef = useRef(date);
  // The month the calendar is showing, as one comparable value
  const viewKey = `${viewYear}-${viewMonth}`;
  const viewRef = useRef(viewKey);
  const effTotalRef = useRef(effTotal);
  const effActiveRef = useRef(effActive);
  // The phases as a stable key: a new array with the same content is not a change
  const phasesKey = phases ? JSON.stringify(phases) : "";
  const phasesRef = useRef(phases);
  const onDateSelectRef = useRef(onDateSelect);
  const onTimeSelectRef = useRef(onTimeSelect);
  const onViewChangeRef = useRef(onViewChange);

  useEffect(() => {
    allStylistIdsRef.current = allStylistIds;
  });
  useEffect(() => {
    isAnyRef.current = isAny;
  });
  useEffect(() => {
    stylistIdRef.current = stylistId;
  });
  useEffect(() => {
    dateRef.current = date;
  });
  useEffect(() => {
    viewRef.current = viewKey;
  });
  useEffect(() => {
    effTotalRef.current = effTotal;
  });
  useEffect(() => {
    effActiveRef.current = effActive;
  });
  useEffect(() => {
    phasesRef.current = phases;
  });
  useEffect(() => {
    onDateSelectRef.current = onDateSelect;
  });
  useEffect(() => {
    onTimeSelectRef.current = onTimeSelect;
  });
  useEffect(() => {
    onViewChangeRef.current = onViewChange;
  });

  // ── Fetch slots for selected date ─────────────────────────────────────────
  // Cancellation is handled at the effect level — if the user picks a new date
  // before the previous fetch completes, the stale result is discarded.
  useEffect(() => {
    if (!date || isSalonClosed(date, salonSettings)) {
      setSlots([]);
      return;
    }
    // today is read when the effect runs, not at render, so it is not a dependency
    if (date === todayString() && isPastSameDayCutoff(date)) {
      setSlots([]);
      return;
    }

    const ids = isAnyRef.current
      ? allStylistIdsRef.current
      : stylistId
      ? [stylistId]
      : [];
    if (ids.length === 0) {
      setSlots([]);
      return;
    }

    let cancelled = false;
    setLoadingSlots(true);

    (async () => {
      try {
        // Read from the PII-free `slotBlocks` projection, not `bookings` —
        // this collection never contains customerName/customerPhone/notes,
        // so a public availability query can't leak booking PII even if the
        // Firestore query itself is replayed directly by a third party.
        const snap = await getDocs(
          query(collection(db, "slotBlocks"), where("date", "==", date)),
        );
        if (cancelled) return;

        const settings = salonSettingsRef.current;
        const bookings = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as SlotBlock),
        );
        const availMap: Record<string, boolean> = {};
        ids.forEach((id) => {
          generateSlots(
            date,
            id,
            effTotal,
            effActive,
            bookings,
            settings,
            hoursRef.current[id],
            phasesRef.current,
          ).forEach((slot) => {
            if (slot.available) availMap[slot.time] = true;
            else if (!(slot.time in availMap)) availMap[slot.time] = false;
          });
        });

        // The rows shown: one stylist's own hours, or - for "Any" - the salon's hours, so the
        // grid is never empty because the first stylist in the list happens to be off. Whether
        // each row can be booked comes from availMap (every stylist, each in their own hours).
        const base = generateSlots(
          date,
          ids[0],
          effTotal,
          effActive,
          bookings,
          settings,
          isAny ? undefined : hoursRef.current[ids[0]],
          phasesRef.current,
        );
        setSlots(
          base.map((slot) => ({
            time: slot.time,
            available: availMap[slot.time] ?? false,
            reason: availMap[slot.time] ? undefined : "No stylists available",
          })),
        );
      } catch (err) {
        if (!cancelled) console.error("Error fetching slots:", err);
      } finally {
        if (!cancelled) setLoadingSlots(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [date, stylistId, effTotal, effActive, phasesKey, salonSettings]);

  // ── Fetch available days for current month ────────────────────────────────
  useEffect(() => {
    if (!stylistsLoaded) return;

    const ids = isAnyRef.current
      ? allStylistIdsRef.current
      : stylistId
      ? [stylistId]
      : [];
    if (ids.length === 0) return;

    const settings = salonSettingsRef.current;
    const days = getDaysInMonth(viewYear, viewMonth);
    const minDate = getMinBookableDate();
    const futureDays = days.filter(
      (d) => d >= minDate && !isSalonClosed(d, settings),
    );

    const monthStart = `${viewYear}-${String(viewMonth + 1).padStart(
      2,
      "0",
    )}-01`;
    const monthEnd = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-31`;

    // Cancellation guard — rapid month navigation must not let a stale
    // month's response overwrite the currently-viewed month's dots
    let cancelled = false;

    (async () => {
      try {
        // See note above — availability reads only ever hit the PII-free
        // `slotBlocks` projection collection.
        const snap = await getDocs(
          query(
            collection(db, "slotBlocks"),
            where("date", ">=", monthStart),
            where("date", "<=", monthEnd),
          ),
        );
        if (cancelled) return;
        const bookings = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as SlotBlock),
        );
        const available = new Set<string>();
        futureDays.forEach((day) => {
          for (const id of ids) {
            const daySlots = generateSlots(
              day,
              id,
              effTotalRef.current,
              effActiveRef.current,
              bookings,
              settings,
              hoursRef.current[id],
              phasesRef.current,
            );
            if (daySlots.some((s) => s.available)) {
              available.add(day);
              break;
            }
          }
        });
        setAvailableDays(available);
      } catch (err) {
        if (!cancelled)
          console.error("Error fetching month availability:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    viewYear,
    viewMonth,
    stylistsLoaded,
    stylistId,
    serviceId,
    effTotal,
    effActive,
    phasesKey,
    salonSettings,
  ]);

  // ── Find and pre-select next available slot ───────────────────────────────
  // One range query covers the whole 14-day search window — previously this
  // fired up to 14 sequential per-day queries. buildTimeBlocks (inside
  // generateSlots) filters the fetched bookings by date, so passing the full
  // window's bookings to every day's generateSlots call is correct.
  // Stable callback — reads all dynamic values from refs.
  // Generation counter: a newer call (stylist/service changed mid-flight) or
  // unmount invalidates any in-flight search so a stale result can't apply
  // an outdated date/time selection.
  const findGeneration = useRef(0);
  useEffect(() => {
    // the same counter object, named so the cleanup does not read a ref's .current
    // off a possibly-replaced node (it is a plain counter, never a DOM ref)
    const generation = findGeneration;
    return () => {
      generation.current++; // invalidate in-flight searches on unmount
    };
  }, []);

  const findNextAvailable = useCallback(async () => {
    const generation = ++findGeneration.current;
    // The month on screen when the search started (see the check before applying)
    const viewAtStart = viewRef.current;

    const ids = isAnyRef.current
      ? allStylistIdsRef.current
      : stylistIdRef.current
      ? [stylistIdRef.current]
      : [];
    if (ids.length === 0) return;

    const effT = effTotalRef.current;
    const effA = effActiveRef.current;
    const settings = salonSettingsRef.current;

    const windowStart = getMinBookableDate();
    const windowEnd = addDays(windowStart, 13); // 14 days inclusive

    let bookings: SlotBlock[] = [];
    try {
      // See note above — availability reads only ever hit the PII-free
      // `slotBlocks` projection collection.
      const snap = await getDocs(
        query(
          collection(db, "slotBlocks"),
          where("date", ">=", windowStart),
          where("date", "<=", windowEnd),
        ),
      );
      bookings = snap.docs.map((d) => ({ id: d.id, ...d.data() } as SlotBlock));
    } catch (err) {
      console.error("findNextAvailable range fetch:", err);
      return;
    }

    if (generation !== findGeneration.current) return; // superseded

    const found = firstAvailableByStylist({
      stylistIds: ids,
      windowStart,
      totalTime: effT,
      activeTime: effA,
      phases: phasesRef.current,
      bookings,
      settings,
      stylistHours: hoursRef.current,
    });
    // "Any" takes the earliest time across everyone: the same one the stylist tile shows
    const first = isAnyRef.current ? found.any : found.byStylist[ids[0]] ? { ...found.byStylist[ids[0]], stylistId: ids[0] } : null;
    if (!first) return;
    // The search is async. If the customer has already picked a date while it was in flight,
    // keep their choice - never overwrite it with the suggestion (it used to jump them to a
    // different day).
    if (dateRef.current) return;
    // Same for the month: a customer who has paged ahead is looking at that month on purpose;
    // applying the suggestion would snap the calendar back to the month it is in.
    if (viewRef.current !== viewAtStart) return;
    onDateSelectRef.current(first.date);
    onTimeSelectRef.current(first.time);
    const d = parseLocalDate(first.date);
    onViewChangeRef.current(d.getFullYear(), d.getMonth());
  }, []); // stable — all values read from refs

  // Pre-select next available on mount (only when no date is already set)
  useEffect(() => {
    if (stylistsLoaded && !date) findNextAvailable();
  }, [stylistsLoaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-find when stylist or service changes.
  // On first mount, skip clearing to preserve selection when navigating back to this step.
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (!stylistsLoaded) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      if (!date) findNextAvailable();
      return;
    }
    onDateSelectRef.current("");
    onTimeSelectRef.current("");
    findNextAvailable();
  }, [stylistId, serviceId]); // eslint-disable-line react-hooks/exhaustive-deps

  return { slots, loadingSlots, availableDays };
};

export default useBookingAvailability;
