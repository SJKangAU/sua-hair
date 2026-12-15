// AlertDirectoryContext.ts
// Which clients have an alert (DEC-070), shared by everything that shows a booking: the
// timeline, Today, the bookings list. One live query (AlertDirectoryProvider) rather than a
// look-up per booking. The default is "nobody", so a screen outside the provider shows none.

import { createContext, useContext } from "react";
import type { ClientAlert } from "../types";

export type AlertDirectory = ReadonlyMap<string, ClientAlert[]>;

export const alertDirectoryContext = createContext<AlertDirectory>(new Map());

/** The alerts of one client ([] when none, or when the client is not one this person may open). */
export const useAlertsFor = (clientId: string | null | undefined): ClientAlert[] => {
  const map = useContext(alertDirectoryContext);
  return (clientId ? map.get(clientId) : undefined) ?? [];
};
