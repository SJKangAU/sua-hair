// useFirstAvailable.ts
// The first free slot per stylist for the chosen services, for the labels on the stylist
// tiles. One range read of the PII-free slotBlocks projection covers the whole window;
// the maths is lib/firstAvailable.ts. Re-runs when the services (duration) change.

import { useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import { addDays } from "../lib/dates";
import { getMinBookableDate } from "../lib/scheduling";
import { firstAvailableByStylist, SEARCH_DAYS } from "../lib/firstAvailable";
import type { FirstSlot } from "../lib/firstAvailable";
import { useSalonData } from "../context/SalonDataContext";
import type { Phase, SlotBlock } from "../types";

interface Result {
  loading: boolean;
  byStylist: Record<string, FirstSlot>;
  any: (FirstSlot & { stylistId: string }) | null;
}

const EMPTY: Result = { loading: true, byStylist: {}, any: null };

const useFirstAvailable = (
  stylistIds: string[],
  totalTime: number,
  activeTime: number,
  phases: Phase[] | undefined,
  serviceHash: string,
): Result => {
  const { salonSettings, stylists } = useSalonData();
  const [result, setResult] = useState<Result>(EMPTY);
  const idsKey = stylistIds.join("|");

  useEffect(() => {
    if (stylistIds.length === 0) return;
    let cancelled = false;
    setResult((r) => ({ ...r, loading: true }));
    const windowStart = getMinBookableDate();
    const windowEnd = addDays(windowStart, SEARCH_DAYS - 1);
    getDocs(
      query(collection(db, "slotBlocks"), where("date", ">=", windowStart), where("date", "<=", windowEnd)),
    )
      .then((snap) => {
        if (cancelled) return;
        const bookings = snap.docs.map((d) => ({ id: d.id, ...d.data() } as SlotBlock));
        const r = firstAvailableByStylist({
          stylistIds,
          windowStart,
          totalTime,
          activeTime,
          phases,
          bookings,
          settings: salonSettings,
          stylistHours: Object.fromEntries(stylists.map((s) => [s.id, s.workingHours])),
        });
        setResult({ loading: false, ...r });
      })
      .catch((err) => {
        console.error("useFirstAvailable:", err);
        if (!cancelled) setResult({ loading: false, byStylist: {}, any: null });
      });
    return () => {
      cancelled = true;
    };
    // phases/stylistIds are covered by serviceHash / idsKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, serviceHash, totalTime, activeTime, salonSettings, stylists]);

  return result;
};

export default useFirstAvailable;
