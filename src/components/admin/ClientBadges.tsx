// ClientBadges.tsx
// The small marks next to a client's name: the alert flag, the Loyal / Lapsed / High spender
// badges, and the heart on an appointment the client asked a particular stylist for.
// Monochrome, like the rest of the admin (the alert is the heaviest: filled ink).

import { AlertTriangle, Heart } from "lucide-react";
import { CATEGORY_LABELS, type ClientCategory } from "../../lib/clientCategories";

const base: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 3,
  borderRadius: 999,
  padding: "0 7px",
  fontSize: "var(--text-xs)",
  lineHeight: 1.6,
  whiteSpace: "nowrap",
};

export const AlertBadge = ({ count = 1, compact = false }: { count?: number; compact?: boolean }) => (
  <span
    data-testid="alert-badge"
    title="This client has an alert - open it to read"
    style={{ ...base, background: "var(--ink)", color: "var(--surface)", fontWeight: 700, padding: compact ? "0 5px" : "0 8px" }}
  >
    <AlertTriangle size={11} aria-hidden="true" />
    {compact ? <span className="sr-only">Alert</span> : "ALERT"}
    {count > 1 && !compact ? ` ${count}` : ""}
  </span>
);

export const CategoryBadge = ({ category }: { category: ClientCategory }) => (
  <span
    data-testid={`category-${category}`}
    style={{ ...base, border: "1px solid var(--border-strong)", color: "var(--ink-soft)", fontWeight: 500 }}
  >
    {CATEGORY_LABELS[category]}
  </span>
);

/** The heart on an appointment the client asked a particular stylist for. */
export const RequestedHeart = ({ size = 14 }: { size?: number }) => (
  <span
    data-testid="requested-heart"
    role="img"
    aria-label="Client asked for this stylist - please do not move this booking"
    title="Client asked for this stylist - please do not move this booking"
    style={{ display: "inline-flex", color: "var(--ink)" }}
  >
    <Heart size={size} fill="currentColor" aria-hidden="true" />
  </span>
);

interface Props {
  categories?: readonly string[];
  alertCount?: number;
}

const ClientBadges = ({ categories = [], alertCount = 0 }: Props) => {
  const known = categories.filter((c): c is ClientCategory => c in CATEGORY_LABELS);
  if (alertCount === 0 && known.length === 0) return null;
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
      {alertCount > 0 && <AlertBadge count={alertCount} />}
      {known.map((c) => (
        <CategoryBadge key={c} category={c} />
      ))}
    </span>
  );
};

export default ClientBadges;
