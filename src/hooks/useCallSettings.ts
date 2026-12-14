// useCallSettings.ts
// The owner's call and popup settings (salonSettings/callSettings), public like the rest of
// salonSettings. The seed until the owner saves their own.

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import { DEFAULT_CALL_SETTINGS, callSettingsFrom, type CallSettings } from "../lib/calls";

const useCallSettings = (): { settings: CallSettings; loading: boolean } => {
  const [state, setState] = useState({ settings: DEFAULT_CALL_SETTINGS, loading: true });

  useEffect(
    () =>
      onSnapshot(
        doc(db, "salonSettings", "callSettings"),
        (snap) => setState({ settings: callSettingsFrom(snap.data()), loading: false }),
        (err) => {
          console.error("useCallSettings:", err);
          setState({ settings: DEFAULT_CALL_SETTINGS, loading: false });
        },
      ),
    [],
  );

  return state;
};

export default useCallSettings;
