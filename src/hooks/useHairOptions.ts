// useHairOptions.ts
// Live subscription to the owner's "Your hair" options (salonSettings/hairOptions). Until the
// owner saves their own, or if what is stored is not valid, the seed is used, so the booking
// flow is never blocked. Publicly readable like the rest of salonSettings; owner-write.

import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import { DEFAULT_HAIR_CONFIG, hairConfigProblem, resolveShared, type HairConfig } from "../lib/hairProfile";

interface Result {
  /** with shared option lists copied in, ready to show */
  config: HairConfig;
  loading: boolean;
  /** true when the owner has saved their own options */
  custom: boolean;
}

// the seed with its shared lists copied in, made once
const SEED = resolveShared(DEFAULT_HAIR_CONFIG);

const useHairOptions = (): Result => {
  const [state, setState] = useState<Result>({ config: SEED, loading: true, custom: false });

  useEffect(
    () =>
      onSnapshot(
        doc(db, "salonSettings", "hairOptions"),
        (snap) => {
          const c = snap.data()?.config;
          if (c && hairConfigProblem(c) === null) setState({ config: resolveShared(c as HairConfig), loading: false, custom: true });
          else setState({ config: SEED, loading: false, custom: false });
        },
        (err) => {
          console.error("useHairOptions:", err);
          setState({ config: SEED, loading: false, custom: false });
        },
      ),
    [],
  );

  return state;
};

export default useHairOptions;
