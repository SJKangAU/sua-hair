// ServiceStep.tsx
// Step 1 of the booking flow — multi-select service picker
//
// Services arrive pre-sorted by sortOrder (from useServices) and are
// grouped by category while preserving that order.  The first category
// starts expanded; all others are collapsed.
//
// Prices are shown as "from $X" (minimum tier) because the stylist is not
// chosen until Step 2.  Exact prices appear in BookingSummarySheet and
// DetailsStep once a stylist is known.
//
// Toggling a service also clears date/time in the parent (BookingForm) because
// the totalTime passed to useBookingAvailability changes, making previously
// computed slots potentially invalid.

import { describePhases, resolvePhases } from "../../lib/bookingPhases";
import { useState } from "react";
import { fromPrice } from "../../lib/priceLabel";
import ServiceArt from "./ServiceArt";
import TileCheck from "./TileCheck";
import type { FirestoreService } from "../../hooks/useServices";

interface Props {
  selectedIds: string[];
  onToggle: (id: string) => void;
  services: FirestoreService[];
}

const CATEGORY_LABELS: Record<string, string> = {
  cut: "Haircuts",
  colour: "Colour",
  styling: "Styling",
  treatment: "Treatments",
  grooming: "Grooming",
  perm: "Perm / Texture",
};

const categoryLabel = (key: string) =>
  CATEGORY_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1);

const ServiceStep = ({ selectedIds, onToggle, services }: Props) => {
  // Group services preserving sortOrder within each category
  const categories: string[] = [];
  const grouped: Record<string, FirestoreService[]> = {};
  services.forEach((s) => {
    if (!grouped[s.category]) {
      grouped[s.category] = [];
      categories.push(s.category);
    }
    grouped[s.category].push(s);
  });

  // Which categories are open: the first by default, whenever the services arrive (they can
  // come after the first paint, with no cached copy on a first visit), and the customer's own
  // taps win over that default
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const isOpenCat = (cat: string) => picked[cat] ?? cat === categories[0];

  const toggleCategory = (cat: string) => {
    setPicked((prev) => ({ ...prev, [cat]: !(prev[cat] ?? cat === categories[0]) }));
  };

  const selectedServices = services.filter((s) => selectedIds.includes(s.id));
  const totalTime = selectedServices.reduce((sum, s) => sum + s.totalTime, 0);
  // Lowest tier per service: the stylist (and so the exact price) is chosen next
  const startingTotal = selectedServices.reduce(
    (sum, s) => sum + Math.min(s.price.director, s.price.senior, s.price.junior),
    0,
  );

  const getMinPrice = (s: FirestoreService) =>
    Math.min(s.price.director, s.price.senior, s.price.junior);

  return (
    <div>
      {/* Heading */}
      <div style={{ marginBottom: "1.5rem" }}>
        <h2
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "2rem",
            fontWeight: 300,
            color: "var(--ink)",
            letterSpacing: "-0.01em",
            margin: "0 0 0.25rem",
            lineHeight: 1.15,
          }}
        >
          What can we do for you?
        </h2>
        <p
          style={{
            fontSize: "var(--text-base)",
            color: "var(--ink-muted)",
            margin: 0,
          }}
        >
          Pick one or more services. Prices are a starting point; you'll see the exact price once you choose a stylist.
        </p>
      </div>

      {/* Category accordion */}
      <div>
        {categories.map((cat) => {
          const isOpen = isOpenCat(cat);
          const catServices = grouped[cat];

          return (
            <div key={cat}>
              {/* Category header */}
              <button
                className="bk-row"
                onClick={() => toggleCategory(cat)}
                aria-expanded={isOpen}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  width: "100%",
                  padding: "1.15rem 0",
                  background: "none",
                  border: "none",
                  borderTop: `1px solid var(--border)`,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span
                  style={{
                    fontFamily: "var(--font-display)",
                    fontSize: "1.4rem",
                    color: "var(--ink)",
                  }}
                >
                  {categoryLabel(cat)}
                  {(() => {
                    const n = catServices.filter((s) => selectedIds.includes(s.id)).length;
                    return n > 0 ? (
                      <span
                        style={{
                          marginLeft: "0.5rem",
                          padding: "1px 8px",
                          borderRadius: 999,
                          background: "var(--ink)",
                          color: "var(--surface)",
                          fontSize: "var(--text-xs)",
                          letterSpacing: 0,
                        }}
                      >
                        {n} picked
                      </span>
                    ) : null;
                  })()}
                </span>
                <span
                  aria-hidden="true"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    fontSize: "var(--text-xs)",
                    color: "var(--ink-muted)",
                  }}
                >
                  {catServices.length}
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    style={{
                      transform: isOpen ? "rotate(180deg)" : "none",
                      transition: "transform 0.22s ease",
                    }}
                  >
                    <path d="M2 4.25l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </button>

              {/* Services within category — animated accordion */}
              <div
                style={{
                  maxHeight: isOpen ? "6000px" : "0",
                  overflow: "hidden",
                  transition: "max-height 0.28s cubic-bezier(0.4, 0, 0.2, 1)",
                }}
              >
                <div className="bk-tiles">
                  {catServices.map((service) => {
                    const isSelected = selectedIds.includes(service.id);
                    const detail = describePhases(resolvePhases(service));
                    return (
                      <button
                        key={service.id}
                        className="bk-tile"
                        onClick={() => onToggle(service.id)}
                        aria-pressed={isSelected}
                      >
                        <ServiceArt category={service.category} imageUrl={service.imageUrl} tile />
                        <TileCheck selected={isSelected} />
                        <span className="bk-tile-body">
                          <span className="bk-tile-name">{service.name}</span>
                          <span className="bk-tile-meta">
                            {service.totalTime} min
                            {detail ? ` · ${detail}` : ""}
                          </span>
                          <span className="bk-tile-price">{fromPrice(getMinPrice(service))}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}

        {/* Bottom border after last category */}
        <div style={{ borderTop: `1px solid var(--border)` }} />
      </div>

      {/* Selection summary bar */}
      {selectedIds.length > 0 && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: "1.25rem",
            padding: "0.875rem 1rem",
            background: "var(--ink)",
            borderRadius: "8px",
            animation: "bkFadeIn 0.2s ease both",
          }}
        >
          <span style={{ fontSize: "var(--text-sm)", color: "var(--grey-muted)" }}>
            {selectedIds.length} service{selectedIds.length !== 1 ? "s" : ""}{" "}
            selected
          </span>
          <span
            style={{
              fontSize: "var(--text-base)",
              fontWeight: 600,
              color: "var(--surface)",
            }}
          >
            {fromPrice(startingTotal)} · {totalTime} min total
          </span>
        </div>
      )}
    </div>
  );
};

export default ServiceStep;
