// hairEdit.ts
// The pure edits the Manage "Hair options" screen makes to a HairConfig (add, rename, reorder,
// hide, delete, set the call flag, change the picture). Each returns a NEW config and never
// changes its input, so the screen can keep an undo-able draft and the edits are unit-tested.
// Ids are made once, when an item is added, and never change (answers refer to them).

import {
  HAIR_ICONS,
  MAX_OPTIONS_PER_QUESTION,
  MAX_QUESTIONS_PER_SECTION,
  resolveShared,
  slugId,
  type HairConfig,
  type HairOption,
  type HairQuestion,
  type HairSectionId,
  type HairVisual,
} from "./hairProfile";

/** Moves list[index] by delta places (-1 up, +1 down), staying inside the list. */
export const moveItem = <T>(list: readonly T[], index: number, delta: -1 | 1): T[] => {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
};

/** Takes list[from] out and puts it at index `to` (drag and drop). Out-of-range indexes change nothing. */
export const moveTo = <T>(list: readonly T[], from: number, to: number): T[] => {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

const mapSection = (c: HairConfig, id: HairSectionId, f: (qs: HairQuestion[]) => HairQuestion[]): HairConfig => ({
  sections: c.sections.map((s) => (s.id === id ? { ...s, questions: f(s.questions) } : s)),
});

const mapQuestion = (c: HairConfig, section: HairSectionId, qid: string, f: (q: HairQuestion) => HairQuestion): HairConfig =>
  mapSection(c, section, (qs) => qs.map((q) => (q.id === qid ? f(q) : q)));

const mapOption = (c: HairConfig, section: HairSectionId, qid: string, oid: string, f: (o: HairOption) => HairOption): HairConfig =>
  mapQuestion(c, section, qid, (q) => ({ ...q, options: q.options.map((o) => (o.id === oid ? f(o) : o)) }));

const idsOfQuestions = (c: HairConfig) => c.sections.flatMap((s) => s.questions.map((q) => q.id));

/** Drops the keys that say "the default": false flags, empty lists, empty text, undefined. */
const tidyKeys = <T extends object>(o: T): T => {
  const out = { ...o } as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) {
    if (v === undefined || v === false || v === "" || (Array.isArray(v) && v.length === 0 && k !== "options")) delete out[k];
  }
  return out as T;
};

// ── Picture style: one per question ─────────────────────────────────────────────

export type VisualKind = HairVisual["kind"];

/** How a question's options are drawn: the style its first option uses (icon when it has none). */
export const displayOf = (q: HairQuestion): VisualKind => q.options[0]?.visual.kind ?? "icon";

/** A starting picture of the given style for an option with this label. */
export const defaultVisual = (kind: VisualKind, label: string): HairVisual => {
  if (kind === "swatch") return { kind, color: "#999999" };
  if (kind === "image") return { kind, url: "" };
  if (kind === "text") return { kind, text: label.trim().slice(0, 20) || "Option" };
  return { kind: "icon", icon: HAIR_ICONS[0] };
};

/** Gives every option of the question the chosen picture style (each keeps its own value where it
 *  already has that style, and gets a starting picture otherwise). */
export const setQuestionStyle = (c: HairConfig, section: HairSectionId, qid: string, kind: VisualKind): HairConfig =>
  mapQuestion(c, section, qid, (q) => ({
    ...q,
    options: q.options.map((o) => (o.visual.kind === kind ? o : { ...o, visual: defaultVisual(kind, o.label) })),
  }));

// ── Sections and questions ──────────────────────────────────────────────────────

export const renameSection = (c: HairConfig, id: HairSectionId, title: string): HairConfig => ({
  sections: c.sections.map((s) => (s.id === id ? { ...s, title } : s)),
});

export const addQuestion = (c: HairConfig, section: HairSectionId, label: string): HairConfig => {
  const target = c.sections.find((s) => s.id === section);
  if (!target || target.questions.length >= MAX_QUESTIONS_PER_SECTION || !label.trim()) return c;
  const q: HairQuestion = { id: slugId(label, idsOfQuestions(c)), label: label.trim(), options: [] };
  return mapSection(c, section, (qs) => [...qs, q]);
};

export type QuestionPatch = Partial<Pick<HairQuestion, "label" | "multi" | "required" | "hidden" | "help" | "showFor" | "optionsFrom">>;

export const updateQuestion = (c: HairConfig, section: HairSectionId, qid: string, patch: QuestionPatch): HairConfig => {
  const next = mapQuestion(c, section, qid, (q) => tidyKeys({ ...q, ...patch }));
  // starting to share another question's list: take that list's place (own options are not kept hidden behind it)
  if (patch.optionsFrom) return mapQuestion(next, section, qid, (q) => ({ ...q, options: [] }));
  return next;
};

/** Stops a question borrowing another's list, keeping a copy of the options it was using. */
export const giveOwnOptions = (c: HairConfig, section: HairSectionId, qid: string): HairConfig => {
  const resolved = resolveShared(c);
  const copy = resolved.sections.flatMap((s) => s.questions).find((q) => q.id === qid)?.options ?? [];
  return mapQuestion(c, section, qid, (q) => {
    const rest = { ...q };
    delete rest.optionsFrom;
    return { ...rest, options: structuredClone(copy) };
  });
};

export const removeQuestion = (c: HairConfig, section: HairSectionId, qid: string): HairConfig => {
  // a question that borrowed this one's list keeps a copy of it, so it still has options
  const resolved = resolveShared(c);
  const copies = new Map(resolved.sections.flatMap((s) => s.questions).filter((q) => q.optionsFrom === qid).map((q) => [q.id, q.options]));
  const detached: HairConfig = {
    sections: c.sections.map((s) => ({
      ...s,
      questions: s.questions.map((q) => {
        if (q.optionsFrom !== qid) return q;
        const rest = { ...q };
        delete rest.optionsFrom;
        return { ...rest, options: structuredClone(copies.get(q.id) ?? []) };
      }),
    })),
  };
  return mapSection(detached, section, (qs) => qs.filter((q) => q.id !== qid));
};

export const moveQuestion = (c: HairConfig, section: HairSectionId, qid: string, delta: -1 | 1): HairConfig =>
  mapSection(c, section, (qs) => moveItem(qs, qs.findIndex((q) => q.id === qid), delta));

/** Drag and drop: put question `qid` where question `beforeId` is (same section). */
export const reorderQuestion = (c: HairConfig, section: HairSectionId, qid: string, toIndex: number): HairConfig =>
  mapSection(c, section, (qs) => moveTo(qs, qs.findIndex((q) => q.id === qid), toIndex));

// ── Options ─────────────────────────────────────────────────────────────────────

export const addOption = (c: HairConfig, section: HairSectionId, qid: string, label: string): HairConfig => {
  const q = c.sections.find((s) => s.id === section)?.questions.find((x) => x.id === qid);
  if (!q || q.optionsFrom || q.options.length >= MAX_OPTIONS_PER_QUESTION || !label.trim()) return c;
  // option ids only need to be unique inside the question; a new option is drawn in the question's style
  const option: HairOption = {
    id: slugId(label, q.options.map((o) => o.id)),
    label: label.trim(),
    visual: defaultVisual(q.options.length ? displayOf(q) : "text", label),
  };
  return mapQuestion(c, section, qid, (x) => ({ ...x, options: [...x.options, option] }));
};

export type OptionPatch = Partial<Pick<HairOption, "label" | "hidden" | "callFlag" | "callFor" | "exclusive" | "decide" | "visual">>;

export const updateOption = (c: HairConfig, section: HairSectionId, qid: string, oid: string, patch: OptionPatch): HairConfig =>
  mapOption(c, section, qid, oid, (o) => {
    const next = tidyKeys({ ...o, ...patch });
    // a call scope means nothing without the call flag
    if (!next.callFlag) delete next.callFor;
    return next;
  });

export const setVisual = (c: HairConfig, section: HairSectionId, qid: string, oid: string, visual: HairVisual): HairConfig =>
  updateOption(c, section, qid, oid, { visual });

export const removeOption = (c: HairConfig, section: HairSectionId, qid: string, oid: string): HairConfig =>
  mapQuestion(c, section, qid, (q) => ({ ...q, options: q.options.filter((o) => o.id !== oid) }));

export const moveOption = (c: HairConfig, section: HairSectionId, qid: string, oid: string, delta: -1 | 1): HairConfig =>
  mapQuestion(c, section, qid, (q) => ({ ...q, options: moveItem(q.options, q.options.findIndex((o) => o.id === oid), delta) }));

/** Drag and drop: put option `oid` at index `toIndex` of its question. */
export const reorderOption = (c: HairConfig, section: HairSectionId, qid: string, oid: string, toIndex: number): HairConfig =>
  mapQuestion(c, section, qid, (q) => ({ ...q, options: moveTo(q.options, q.options.findIndex((o) => o.id === oid), toIndex) }));
