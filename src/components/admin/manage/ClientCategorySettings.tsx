// ClientCategorySettings.tsx
// Manage tab section (owner only): the numbers behind the Loyal, Lapsed and High spender badges
// (DEC-069). Stored in "privateSettings/clientCategories" (owner-only in firestore.rules); the
// functions read it when they work out a client's badges. Saving also recomputes every client so
// the badges change straight away rather than at the next nightly run.

import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../../../lib/firebase";
import { recomputeClients } from "../../../lib/clientCommands";
import {
  CATEGORY_LIMITS,
  DEFAULT_CATEGORY_THRESHOLDS,
  effectiveThresholds,
  thresholdProblems,
  type CategoryThresholds,
} from "../../../lib/clientCategories";

interface Props {
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const SETTINGS_PATH = ["privateSettings", "clientCategories"] as const;

type Row = { key: keyof CategoryThresholds; unit: string };
const GROUPS: { title: string; help: string; rows: Row[] }[] = [
  {
    title: "Loyal",
    help: "Comes often: at least this many visits within the period.",
    rows: [
      { key: "loyalVisits", unit: "visits" },
      { key: "loyalMonths", unit: "months" },
    ],
  },
  {
    title: "Lapsed",
    help: "Used to come, then stopped: no visit for longer than this, and at least this many visits before.",
    rows: [
      { key: "lapsedDays", unit: "days" },
      { key: "lapsedMinVisits", unit: "visits" },
    ],
  },
  {
    title: "High spender (owner only)",
    help: "Spent at least this much within the period. Stylists never see this badge.",
    rows: [
      { key: "highSpendAmount", unit: "dollars" },
      { key: "highSpendMonths", unit: "months" },
    ],
  },
];

const ClientCategorySettings = ({ onSuccess, onError }: Props) => {
  const [text, setText] = useState<Record<keyof CategoryThresholds, string>>(
    () => Object.fromEntries(Object.entries(DEFAULT_CATEGORY_THRESHOLDS).map(([k, v]) => [k, String(v)])) as never,
  );
  const [saved, setSaved] = useState(JSON.stringify(DEFAULT_CATEGORY_THRESHOLDS));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, ...SETTINGS_PATH))
      .then((snap) => {
        if (cancelled) return;
        const loaded = effectiveThresholds(snap.exists() ? snap.data() : undefined);
        setText(Object.fromEntries(Object.entries(loaded).map(([k, v]) => [k, String(v)])) as never);
        setSaved(JSON.stringify(loaded));
      })
      .catch(() => {
        if (!cancelled) onError("Failed to load the client badge settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // onError is a fresh closure each render of the parent; load once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const candidate = Object.fromEntries(
    (Object.keys(text) as (keyof CategoryThresholds)[]).map((k) => [k, text[k].trim() === "" ? NaN : Number(text[k])]),
  ) as unknown as CategoryThresholds;
  const problems = thresholdProblems(candidate);
  const dirty = JSON.stringify(candidate) !== saved;
  const busy = loading || saving;

  const handleSave = async () => {
    if (problems.length > 0) return;
    setSaving(true);
    try {
      await setDoc(doc(db, ...SETTINGS_PATH), candidate);
      setSaved(JSON.stringify(candidate));
    } catch {
      onError("Failed to save the client badge settings. Please try again.");
      setSaving(false);
      return;
    }
    try {
      const r = await recomputeClients();
      onSuccess(`Client badge settings saved. ${r.changed} client${r.changed === 1 ? "" : "s"} updated.`);
    } catch {
      onSuccess("Settings saved. Badges will update overnight (or use Recalculate under Import).");
    }
    setSaving(false);
  };

  return (
    <div data-testid="client-category-settings">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", gap: "1rem" }}>
        <div>
          <h3 style={{ fontSize: "1rem", fontWeight: 600, margin: 0 }}>Client badges</h3>
          <p style={{ fontSize: "0.8rem", color: "var(--grey-muted)", margin: "0.2rem 0 0" }}>
            When a client is marked Loyal, Lapsed or a High spender. A client can have more than one.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={busy || !dirty || problems.length > 0}
          data-testid="client-category-save"
          style={{
            padding: "0.55rem 1.25rem",
            background: busy || !dirty || problems.length > 0 ? "var(--border-strong)" : "var(--accent)",
            color: busy || !dirty || problems.length > 0 ? "var(--grey-muted)" : "var(--surface)",
            border: "none",
            borderRadius: "6px",
            cursor: busy || !dirty || problems.length > 0 ? "not-allowed" : "pointer",
            fontWeight: 500,
            fontSize: "0.875rem",
            flexShrink: 0,
          }}
        >
          {saving ? "Saving…" : dirty ? "Save" : "Saved"}
        </button>
      </div>

      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1.1rem" }}>
        {GROUPS.map((g) => (
          <fieldset key={g.title} style={{ border: "none", padding: 0, margin: 0 }}>
            <legend style={{ fontWeight: 600, fontSize: "0.9rem", padding: 0 }}>{g.title}</legend>
            <p style={{ margin: "0.15rem 0 0.5rem", fontSize: "0.75rem", color: "var(--ink-muted)" }}>{g.help}</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
              {g.rows.map((r) => (
                <label key={r.key} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "0.8rem" }}>
                  {CATEGORY_LIMITS[r.key].label}
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={CATEGORY_LIMITS[r.key].min}
                      max={CATEGORY_LIMITS[r.key].max}
                      value={text[r.key]}
                      disabled={loading}
                      data-testid={`client-category-${r.key}`}
                      onChange={(e) => setText((t) => ({ ...t, [r.key]: e.target.value }))}
                      style={{ width: 110, padding: "0.45rem", border: "1px solid var(--admin-input-border)", borderRadius: 6 }}
                    />
                    {r.unit}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {problems.length > 0 && (
          <ul role="alert" data-testid="client-category-problems" style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.8rem", color: "var(--error)" }}>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default ClientCategorySettings;
