// callApi.ts
// The browser's side of the call commands (functions/src/calls.ts).

import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";
import type { CallOutcome, CallPreference } from "./calls";

const call = async <In, Out>(name: string, data: In): Promise<Out> =>
  (await httpsCallable<In, Out>(functions, name)(data)).data;

/** The server's words when it refuses; a plain fallback when it could not be reached. */
export const callErrorText = (err: unknown): string => {
  const e = err as { code?: string; message?: string };
  const code = (e.code ?? "").replace(/^functions\//, "");
  return !e.message || ["internal", "unknown", "unavailable", "deadline-exceeded"].includes(code)
    ? "Something went wrong. Please check your connection and try again."
    : e.message;
};

export const saveCallPreference = (bookingId: string, token: string, preference: CallPreference, note: string) =>
  call<object, { callByAt: string }>("saveCallPreference", { bookingId, token, preference, ...(note ? { note } : {}) });

export const claimCall = (bookingId: string, release = false) =>
  call<object, { status: string }>("claimCall", { bookingId, ...(release ? { release: true } : {}) });

export const recordCallOutcome = (bookingId: string, outcome: CallOutcome, note: string) =>
  call<object, { status: string }>("recordCallOutcome", { bookingId, outcome, ...(note ? { note } : {}) });
