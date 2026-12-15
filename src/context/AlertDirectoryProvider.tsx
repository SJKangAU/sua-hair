// AlertDirectoryProvider.tsx
// Keeps a live list of the clients who have an alert, read from their cards (clientCards, which
// carry `hasAlert`). The owner reads every card; a stylist asks for their own clients' cards (the
// rules allow a card query only when it is limited to the stylist's own clients).

import { useEffect, useState, type ReactNode } from "react";
import { collection, onSnapshot, query, where, type Query } from "firebase/firestore";
import { db } from "../lib/firebase";
import useAppUser from "../hooks/useAppUser";
import { alertDirectoryContext, type AlertDirectory } from "./AlertDirectoryContext";
import type { ClientAlert } from "../types";

export const AlertDirectoryProvider = ({ children }: { children: ReactNode }) => {
  const { appUser } = useAppUser();
  const role = appUser?.role;
  const stylistId = appUser?.stylistId;
  const [map, setMap] = useState<AlertDirectory>(new Map());

  useEffect(() => {
    let q: Query | null = null;
    if (role === "owner") {
      q = query(collection(db, "clientCards"), where("hasAlert", "==", true));
    } else if (role === "stylist" && stylistId) {
      q = query(collection(db, "clientCards"), where("stylistIds", "array-contains", stylistId), where("hasAlert", "==", true));
    }
    if (!q) return;
    return onSnapshot(
      q,
      (snap) =>
        setMap(
          new Map(
            snap.docs
              .map((d) => [d.id, (d.data().alerts ?? []) as ClientAlert[]] as const)
              .filter(([, a]) => Array.isArray(a) && a.length > 0),
          ),
        ),
      () => setMap(new Map()), // never blocks the schedule: no alerts shown if the read fails
    );
  }, [role, stylistId]);

  return <alertDirectoryContext.Provider value={map}>{children}</alertDirectoryContext.Provider>;
};
