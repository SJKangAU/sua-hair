// HairStep.tsx
// The "Your hair" step (shown when a chosen service asks about the client's hair): what the
// hair is like now (Current hair) and what they want (Desired hair), as picture tiles - swatches,
// icons or the owner's own images - plus one optional note per section. The options are the
// owner's, edited in Manage (salonSettings/hairOptions). The form holds only option ids; the
// booking function re-checks them and stores the labels.

import HairVisualView from "../hair/HairVisualView";
import {
  MAX_HAIR_NOTES,
  togglePick,
  visibleQuestions,
  type HairAnswersInput,
  type HairQuestion,
  type HairSection,
  type HairServiceKind,
} from "../../lib/hairProfile";

interface Props {
  /** the sections to show on this screen (one at a time: Current hair, then Desired hair) */
  sections: HairSection[];
  /** the kinds of service being booked: only the questions asked for them are shown */
  kinds: readonly HairServiceKind[];
  /** which screen this is, for "Part 1 of 2" (0-based) and how many there are */
  partIndex: number;
  partCount: number;
  value: HairAnswersInput;
  onChange: (next: HairAnswersInput) => void;
}

// Columns that fill the rows evenly, so a question never leaves one tile alone on its last row:
// 2 or 3 options in one row, 4 as two by two, more as threes
const columnsFor = (n: number): number => (n === 4 ? 2 : Math.min(Math.max(n, 2), 3));

const picksOf = (value: HairAnswersInput, id: HairSection["id"], q: string): string[] =>
  value[id]?.picks?.[q] ?? [];

const HairStep = ({ sections, kinds, partIndex, partCount, value, onChange }: Props) => {
  const toggle = (section: HairSection, q: HairQuestion, optionId: string) => {
    const next = togglePick(q, picksOf(value, section.id, q.id), optionId);
    onChange({
      ...value,
      [section.id]: { ...value[section.id], picks: { ...value[section.id]?.picks, [q.id]: next } },
    });
  };
  const setNotes = (section: HairSection, notes: string) =>
    onChange({ ...value, [section.id]: { ...value[section.id], notes } });

  return (
    <div data-testid="hair-step">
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
        Your hair
      </h2>
      <p style={{ fontSize: "var(--text-sm)", color: "var(--grey-muted)", margin: "0 0 1.5rem" }}>
        {partCount > 1 ? `Part ${partIndex + 1} of ${partCount}. ` : ""}
        Tell us what your hair is like now and what you would like. Your stylist uses this to prepare.
      </p>

      {sections.map((section) => {
        const questions = visibleQuestions(section, kinds);
        if (questions.length === 0) return null;
        return (
          <section
            key={section.id}
            aria-labelledby={`hair-${section.id}`}
            style={{ marginBottom: "2rem" }}
            data-testid={`hair-section-${section.id}`}
          >
            <h3
              id={`hair-${section.id}`}
              style={{
                fontSize: "var(--text-md)",
                fontWeight: 600,
                color: "var(--ink)",
                margin: "0 0 0.75rem",
                paddingBottom: "0.5rem",
                borderBottom: "2px solid var(--ink)",
              }}
            >
              {section.title}
            </h3>

            {questions.map((q) => (
              <fieldset key={q.id} style={{ border: "none", padding: 0, margin: "0 0 1.25rem" }} data-testid={`hair-q-${q.id}`}>
                <legend
                  style={{ fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--ink)", padding: 0, marginBottom: "0.5rem" }}
                >
                  {q.label}
                  {q.required ? (
                    <span style={{ fontWeight: 400, color: "var(--grey-muted)" }}> (required)</span>
                  ) : (
                    <span style={{ fontWeight: 400, color: "var(--grey-muted)" }}> (optional)</span>
                  )}
                  {q.multi && (
                    <span style={{ fontWeight: 400, color: "var(--grey-muted)" }}> · choose all that apply</span>
                  )}
                </legend>
                {q.help && (
                  <p data-testid={`hair-help-${q.id}`} style={{ margin: "0 0 0.5rem", fontSize: "var(--text-xs)", color: "var(--grey-muted)" }}>
                    {q.help}
                  </p>
                )}
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${columnsFor(q.options.length)}, minmax(0, 1fr))`, gap: "0.75rem" }}>
                  {q.options.map((o, oi) => {
                    const on = picksOf(value, section.id, q.id).includes(o.id);
                    const cols = columnsFor(q.options.length);
                    // a tile that would sit alone on the last row takes the whole row instead
                    const alone = oi === q.options.length - 1 && q.options.length > 1 && q.options.length % cols === 1;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        data-testid={`hair-opt-${section.id}-${q.id}-${o.id}`}
                        onClick={() => toggle(section, q, o.id)}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          gap: "0.375rem",
                          padding: "1.25rem 0.75rem",
                          borderRadius: 14,
                          cursor: "pointer",
                          fontFamily: "var(--font-body)",
                          gridColumn: alone ? "1 / -1" : undefined,
                          background: on ? "var(--ink)" : "var(--surface)",
                          color: on ? "var(--surface)" : "var(--ink)",
                          border: `1.5px solid ${on ? "var(--ink)" : "var(--border-strong)"}`,
                          transition: "all 0.15s ease",
                        }}
                      >
                        {/* the tile turns dark when chosen, so the picture sits on a light patch */}
                        <span
                          style={{ background: "var(--surface)", color: "var(--ink)", borderRadius: 10, padding: 4, display: "inline-flex" }}
                        >
                          <HairVisualView visual={o.visual} size={64} />
                        </span>
                        <span style={{ fontSize: "var(--text-base)", fontWeight: on ? 600 : 400, textAlign: "center", lineHeight: 1.25 }}>
                          {o.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}

            <label
              htmlFor={`hair-notes-${section.id}`}
              style={{ display: "block", fontSize: "var(--text-sm)", fontWeight: 600, color: "var(--ink)", marginBottom: "0.375rem" }}
            >
              Anything else? <span style={{ fontWeight: 400, color: "var(--grey-muted)" }}>(optional)</span>
            </label>
            <textarea
              id={`hair-notes-${section.id}`}
              data-testid={`hair-notes-${section.id}`}
              value={value[section.id]?.notes ?? ""}
              maxLength={MAX_HAIR_NOTES}
              rows={2}
              onChange={(e) => setNotes(section, e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "0.625rem 0.75rem",
                border: "1.5px solid var(--border-strong)",
                borderRadius: 8,
                fontFamily: "var(--font-body)",
                fontSize: "var(--text-base)",
                background: "var(--surface)",
                color: "var(--ink)",
                resize: "vertical",
              }}
            />
          </section>
        );
      })}
    </div>
  );
};

export default HairStep;
