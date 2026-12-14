// usePhotoSettings.ts
// The owner's photo slots (salonSettings/photoSettings); off until they switch it on.

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import { DEFAULT_PHOTO_SETTINGS, photoSettingsFrom } from "../lib/photos";

const usePhotoSettings = () => {
  const [state, setState] = useState({ settings: DEFAULT_PHOTO_SETTINGS, loading: true });

  useEffect(
    () =>
      onSnapshot(
        doc(db, "salonSettings", "photoSettings"),
        (snap) => setState({ settings: photoSettingsFrom(snap.data()), loading: false }),
        (err) => {
          console.error("usePhotoSettings:", err);
          setState({ settings: DEFAULT_PHOTO_SETTINGS, loading: false });
        },
      ),
    [],
  );

  return state;
};

export default usePhotoSettings;
