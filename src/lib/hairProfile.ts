// hairProfile.ts
// The "Your hair" step: what a client's hair is like now (Current hair) and what they want
// (Desired hair). The questions and options are DATA the owner edits in Manage, stored as one
// document (salonSettings/hairOptions), never code. Pure and dependency-free, so the booking
// form, the Manage editor, the booking function and the admin all share it (it is compiled into
// functions/ too). The answers are personal information, so everything is whitelisted: the
// client sends option ids, the function re-checks them against the CURRENT options, drops
// anything unknown or hidden, and stores a snapshot of the labels so a later rename or delete
// never changes an old booking.
//
// Rules the owner can set (all optional, absent = the old behaviour, so a saved set from before
// they existed keeps working unchanged):
//   option   exclusive   choosing it clears every other answer to that question ("Never coloured")
//            callFlag    this answer calls for a phone call
//            callFor     ...but only for these kinds of service (absent = every service)
//            decide      a "not sure, help me decide" choice: left out of shared lists, and
//                        shown to staff as something to talk through on the call
//   question showFor     only ask for these kinds of service (colour / perm); absent = always
//            help        a line of help under the question
//            optionsFrom use another question's options (one list, edited once)

export const MAX_HAIR_NOTES = 300;
export const MAX_LABEL = 60;
export const MAX_HELP = 140;
export const MAX_OPTIONS_PER_QUESTION = 20;
export const MAX_QUESTIONS_PER_SECTION = 14;

/** The kinds of service the hair questions and call flags can depend on. */
export type HairServiceKind = "colour" | "perm";
export const HAIR_SERVICE_KINDS: readonly HairServiceKind[] = ["colour", "perm"];

/** Which kind of hair service a service category is (a cut is neither). */
export const serviceKindsOf = (categories: readonly string[]): HairServiceKind[] => {
  const kinds = new Set<HairServiceKind>();
  for (const c of categories) {
    if (c === "colour") kinds.add("colour");
    if (c === "perm") kinds.add("perm");
  }
  return HAIR_SERVICE_KINDS.filter((k) => kinds.has(k));
};

/** How an option looks: a colour swatch, a built-in icon, the owner's own image, or plain text. */
export type HairVisual =
  | { kind: "swatch"; color: string } // "#rrggbb"
  | { kind: "icon"; icon: HairIconKey }
  | { kind: "image"; url: string } // an https URL (Firebase Storage)
  | { kind: "text"; text: string }; // shown instead of a picture, e.g. "Short"

export const HAIR_ICONS = [
  "short", "shoulder", "long", // length
  "fine", "medium", "thick", // thickness
  "healthy", "dry", "damaged", // condition
  "wave", "curl", "coil", "straight", // texture
  "scissors", "colour", "bleach", "perm", "untouched", "unsure", // history and misc
] as const;
export type HairIconKey = (typeof HAIR_ICONS)[number];

export interface HairOption {
  id: string;
  label: string;
  visual: HairVisual;
  hidden?: boolean; // not offered to clients; old answers keep their label
  /** choosing this clears the other answers, and choosing another clears this */
  exclusive?: boolean;
  /** "this answer needs a phone call" (used by the call request, a later phase) */
  callFlag?: boolean;
  /** the call flag only applies to these kinds of service; absent or empty = every service */
  callFor?: HairServiceKind[];
  /** "not sure, help me decide": not copied into a shared list; staff see it as a prompt for the call */
  decide?: boolean;
}

export interface HairQuestion {
  id: string;
  label: string;
  multi?: boolean; // several answers allowed (default: one)
  required?: boolean;
  hidden?: boolean;
  /** a line of help under the question ("This helps your stylist choose the right treatment.") */
  help?: string;
  /** only asked for these kinds of service; absent or empty = every service */
  showFor?: HairServiceKind[];
  /** use the options of this other question (by id) instead of a list of its own */
  optionsFrom?: string;
  options: HairOption[];
}

export type HairSectionId = "current" | "desired";

export interface HairSection {
  id: HairSectionId;
  title: string; // "Current hair"
  questions: HairQuestion[];
}

export interface HairConfig {
  sections: HairSection[];
}

// ── Seed (what the owner starts with; editable in Manage) ───────────────────────

const sw = (color: string): HairVisual => ({ kind: "swatch", color });
const ic = (icon: HairIconKey): HairVisual => ({ kind: "icon", icon });
const tx = (text: string): HairVisual => ({ kind: "text", text });
const opt = (id: string, label: string, visual: HairVisual, extra: Partial<HairOption> = {}): HairOption => ({
  id, label, visual, ...extra,
});
const DECIDE = opt("help-decide", "Not sure, help me decide", ic("unsure"), { decide: true });

const COLOUR_FAMILIES: HairOption[] = [
  opt("natural-brown", "Natural brown", sw("#6b4a32")),
  opt("black", "Black", sw("#1c1a1a")),
  opt("blonde", "Blonde", sw("#d9bf8c")),
  opt("ash", "Ash", sw("#9a9690")),
  opt("warm", "Warm tones", sw("#b0562f")),
  opt("fashion", "Fashion colour", sw("#8a4fd1")),
];

const WHY = "This helps your stylist choose the right treatment.";

export const DEFAULT_HAIR_CONFIG: HairConfig = {
  sections: [
    {
      id: "current",
      title: "Current hair",
      questions: [
        {
          id: "history", label: "Hair history", multi: true, required: true, help: WHY,
          options: [
            opt("never", "Never coloured or treated", ic("untouched"), { exclusive: true }),
            opt("coloured", "Coloured", ic("colour"), { callFlag: true }),
            opt("highlights", "Highlights, balayage or ombré", ic("colour"), { callFlag: true }),
            opt("bleached", "Bleached", ic("bleach"), { callFlag: true }),
            opt("permed", "Permed or straightened", ic("perm")),
            // unknown history is the riskiest case, so it calls for a phone call
            opt("not-sure", "Not sure", ic("unsure"), { exclusive: true, callFlag: true }),
          ],
        },
        {
          id: "last-colour", label: "How long ago was your last colour or bleach?", showFor: ["colour"],
          help: "Recent colour changes what is safe to do next.",
          options: [
            // "under 3 months" is a likely reason for a call, but that is the owner's decision: off until switched on
            opt("under-3-months", "Under 3 months", tx("< 3 mo")),
            opt("3-12-months", "3 to 12 months", tx("3-12 mo")),
            opt("over-a-year", "Over a year", tx("1 yr+")),
            opt("never-coloured", "Never", tx("Never")),
          ],
        },
        {
          id: "colour-source", label: "Who did your last colour?", showFor: ["colour"],
          help: "Home or box dye can behave differently from salon colour.",
          options: [
            opt("salon", "A salon", ic("scissors")),
            opt("home", "At home or box dye", ic("colour")),
            opt("both", "Both", ic("untouched")),
          ],
        },
        {
          id: "other-treatments", label: "Any other treatments?", multi: true,
          help: "Keratin, relaxers and henna all affect colour and perms.",
          options: [
            opt("keratin", "Keratin or smoothing", ic("straight")),
            opt("relaxer", "Relaxer", ic("straight")),
            opt("henna", "Henna", ic("colour")),
            opt("none", "None of these", ic("untouched"), { exclusive: true }),
          ],
        },
        { id: "colour-now", label: "Colour now", showFor: ["colour"], optionsFrom: "colour-want", options: [] },
        {
          id: "texture-now", label: "Current texture", showFor: ["perm"],
          help: "Your natural texture affects how a perm takes.",
          options: [opt("straight", "Straight", ic("straight")), opt("wavy", "Wavy", ic("wave")), opt("curly", "Curly", ic("curl"))],
        },
        {
          id: "length", label: "Length",
          options: [opt("short", "Short", ic("short")), opt("shoulder", "Shoulder", ic("shoulder")), opt("long", "Long", ic("long"))],
        },
        {
          id: "thickness", label: "Thickness",
          options: [opt("fine", "Fine", ic("fine")), opt("medium", "Medium", ic("medium")), opt("thick", "Thick", ic("thick"))],
        },
        {
          id: "condition", label: "Condition",
          options: [opt("healthy", "Healthy", ic("healthy")), opt("dry", "Dry", ic("dry")), opt("damaged", "Damaged", ic("damaged"))],
        },
      ],
    },
    {
      id: "desired",
      title: "Desired hair",
      questions: [
        { id: "colour-want", label: "Colour family", showFor: ["colour"], help: "Pick the closest, we will talk it through with you.", options: [...COLOUR_FAMILIES, DECIDE] },
        {
          id: "texture", label: "Texture", showFor: ["perm"],
          options: [opt("light-wave", "Light wave", ic("wave")), opt("medium-curl", "Medium curl", ic("curl")), opt("tight-curl", "Tight curl", ic("coil")), DECIDE],
        },
        {
          id: "length-change", label: "Length change",
          options: [opt("keep", "Keep", ic("scissors")), opt("shorter", "Shorter", ic("short")), opt("longer", "Longer", ic("long")), DECIDE],
        },
      ],
    },
  ],
};

/** The questions of the starting set that a saved set does not have yet (matched by id), in the
 *  section they belong to. Used by "add the new suggested questions": never changes or removes
 *  anything the owner already has. */
export const mergeNewSeed = (config: HairConfig): { config: HairConfig; added: string[] } => {
  const have = new Set(config.sections.flatMap((s) => s.questions.map((q) => q.id)));
  const added: string[] = [];
  const sections = config.sections.map((s) => {
    const seed = DEFAULT_HAIR_CONFIG.sections.find((x) => x.id === s.id);
    const extra = (seed?.questions ?? []).filter((q) => !have.has(q.id));
    extra.forEach((q) => added.push(q.label));
    return extra.length ? { ...s, questions: [...s.questions, ...structuredClone(extra)] } : s;
  });
  return { config: { sections }, added };
};

// ── Shared lists ────────────────────────────────────────────────────────────────

/** A config where every question that uses another's options carries a copy of them. A "help me
 *  decide" choice is not copied (it only makes sense where the client is choosing what they WANT).
 *  A reference to a missing question, or to a question that itself borrows, gives an empty list. */
export const resolveShared = (config: HairConfig): HairConfig => {
  const byId = new Map<string, HairQuestion>();
  for (const s of config.sections) for (const q of s.questions) byId.set(q.id, q);
  return {
    sections: config.sections.map((s) => ({
      ...s,
      questions: s.questions.map((q) => {
        if (!q.optionsFrom) return q;
        const source = byId.get(q.optionsFrom);
        const options = source && !source.optionsFrom ? source.options.filter((o) => !o.decide) : [];
        return { ...q, options };
      }),
    })),
  };
};

// ── What the client sends and what is stored ────────────────────────────────────

/** question id -> chosen option ids, per section, plus one optional note per section */
export interface HairAnswersInput {
  current?: { picks?: Record<string, string[]>; notes?: string };
  desired?: { picks?: Record<string, string[]>; notes?: string };
}

export interface HairAnswerItem {
  questionId?: string; // absent on bookings made before the ids were stored
  question: string; // label at booking time
  answers: { id?: string; label: string; visual: HairVisual; decide?: boolean }[]; // labels at booking time
}

export interface HairSnapshotSection {
  id: HairSectionId;
  title: string;
  items: HairAnswerItem[];
  notes: string;
}

/** What is stored on the booking: labels frozen at booking time. */
export interface HairSnapshot {
  sections: HairSnapshotSection[];
  /** true when any chosen option carries a call flag that applies to the booked services */
  callFlagged: boolean;
  /** true when the client chose a "help me decide" answer */
  needsAdvice?: boolean;
}

export type HairResult = { ok: true; value: HairSnapshot; picks: string[] } | { ok: false; problem: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const tidy = (v: unknown, max: number): string | null => {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? null : t;
};

const applies = (list: readonly HairServiceKind[] | undefined, kinds: readonly HairServiceKind[] | undefined): boolean =>
  !list || list.length === 0 || !kinds || list.some((k) => kinds.includes(k));

/** Questions a client sees: not hidden, with at least one visible option, and (when the kinds of
 *  service being booked are given) asked for those kinds. Options are the resolved ones, so pass
 *  a section from resolveShared(). */
export const visibleQuestions = (section: HairSection, kinds?: readonly HairServiceKind[]): HairQuestion[] =>
  section.questions
    .filter((q) => !q.hidden && (kinds === undefined || applies(q.showFor, kinds)))
    .map((q) => ({ ...q, options: q.options.filter((o) => !o.hidden) }))
    .filter((q) => q.options.length > 0);

/** The new list of picks for a question after the client taps an option: a single-choice
 *  question swaps (tapping the chosen one clears it); in a multi-choice one an "exclusive"
 *  option clears the others and any other option clears the exclusive ones. */
export const togglePick = (q: HairQuestion, current: readonly string[], optionId: string): string[] => {
  const has = current.includes(optionId);
  if (!q.multi) return has ? [] : [optionId];
  if (has) return current.filter((x) => x !== optionId);
  const tapped = q.options.find((o) => o.id === optionId);
  if (tapped?.exclusive) return [optionId];
  const exclusiveIds = new Set(q.options.filter((o) => o.exclusive).map((o) => o.id));
  return [...current.filter((x) => !exclusiveIds.has(x)), optionId];
};

// Validates and cleans whatever arrived against the current config. Unknown keys, hidden or
// unknown options are a problem (the form only offers visible ones) except unknown QUESTION
// keys, which are dropped silently so an owner deleting a question mid-booking doesn't fail it.
// `kinds` = the kinds of service being booked: questions asked only for other kinds are not
// asked (so not required, and an answer to one is ignored) and a call flag counts only if it
// applies to them. Never throws.
export const checkHairAnswers = (raw: unknown, config: HairConfig, kinds?: readonly HairServiceKind[]): HairResult => {
  if (raw === undefined || raw === null) return { ok: false, problem: "Please tell us about your hair." };
  if (!isRecord(raw)) return { ok: false, problem: "Please tell us about your hair." };
  const resolved = resolveShared(config);

  const sections: HairSnapshotSection[] = [];
  const picks: string[] = [];
  let callFlagged = false;
  let needsAdvice = false;

  for (const section of resolved.sections) {
    const input = raw[section.id];
    if (input !== undefined && !isRecord(input)) return { ok: false, problem: "Please tell us about your hair." };
    const given = isRecord(input) && input.picks !== undefined ? input.picks : {};
    if (!isRecord(given)) return { ok: false, problem: "Please tell us about your hair." };

    const notes = tidy(isRecord(input) ? input.notes : undefined, MAX_HAIR_NOTES);
    if (notes === null) return { ok: false, problem: `Your ${section.title.toLowerCase()} note can be at most ${MAX_HAIR_NOTES} characters.` };

    const items: HairAnswerItem[] = [];
    for (const q of visibleQuestions(section, kinds)) {
      const chosen = given[q.id];
      const ids = chosen === undefined ? [] : chosen;
      if (!Array.isArray(ids) || ids.some((x) => typeof x !== "string") || ids.length > MAX_OPTIONS_PER_QUESTION) {
        return { ok: false, problem: `Please check your answer for "${q.label}".` };
      }
      const unique = [...new Set(ids as string[])];
      if (!q.multi && unique.length > 1) return { ok: false, problem: `Please choose one answer for "${q.label}".` };
      const answers: HairAnswerItem["answers"] = [];
      for (const id of unique) {
        const o = q.options.find((x) => x.id === id);
        if (!o) return { ok: false, problem: `"${q.label}" has an answer that is no longer offered. Please choose again.` };
        answers.push({ id: o.id, label: o.label, visual: o.visual, ...(o.decide ? { decide: true } : {}) });
        picks.push(`${q.id}/${o.id}`);
        if (o.callFlag && applies(o.callFor, kinds)) callFlagged = true;
        if (o.decide) needsAdvice = true;
      }
      // an exclusive answer ("Never coloured or treated") cannot sit with another
      const alone = answers.length > 1 && q.options.find((o) => o.exclusive && unique.includes(o.id));
      if (alone) {
        return { ok: false, problem: `For "${q.label}", "${alone.label}" can't be chosen together with another answer.` };
      }
      if (q.required && answers.length === 0) return { ok: false, problem: `Please answer "${q.label}".` };
      if (answers.length > 0) items.push({ questionId: q.id, question: q.label, answers });
    }
    sections.push({ id: section.id, title: section.title, items, notes });
  }
  return { ok: true, value: { sections, callFlagged, ...(needsAdvice ? { needsAdvice: true } : {}) }, picks };
};

/** The first required question in this section the client has not answered, as a short
 *  sentence for the screen ("Choose your hair history to continue."), or null. */
export const hairPartProblem = (
  section: HairSection,
  input: HairAnswersInput,
  kinds?: readonly HairServiceKind[],
): string | null => {
  const picks = input[section.id]?.picks ?? {};
  for (const q of visibleQuestions(section, kinds)) {
    if (q.required && !(picks[q.id]?.some((id) => q.options.some((o) => o.id === id)))) {
      return `Choose your ${q.label.toLowerCase()} to continue.`;
    }
  }
  return null;
};

/** One readable line for notifications and history. */
export const hairSummary = (h: HairSnapshot): string =>
  h.sections
    .map((s) => {
      const parts = s.items.map((i) => `${i.question}: ${i.answers.map((a) => a.label).join(", ")}`);
      if (s.notes) parts.push(`Note: ${s.notes}`);
      return parts.length ? `${s.title} - ${parts.join("; ")}` : "";
    })
    .filter(Boolean)
    .join(" | ");

/** The short line for a booking card: "Bleached · Long · Thick · wants Ash". Current answers first,
 *  then what they want. Cut at `max` characters. */
export const hairOneLine = (h: HairSnapshot, max = 90): string => {
  const words = (id: HairSectionId) =>
    (h.sections.find((s) => s.id === id)?.items ?? []).flatMap((i) => i.answers.map((a) => a.label));
  const now = words("current");
  const want = words("desired");
  const line = [...now, ...(want.length ? [`wants ${want.join(" / ")}`] : [])].join(" · ");
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

/** How many answers the client could give that would call for a phone call (shown options only). */
export const callFlagCount = (config: HairConfig): number =>
  resolveShared(config).sections.reduce(
    (n, s) => n + s.questions.filter((q) => !q.hidden).reduce((m, q) => m + q.options.filter((o) => !o.hidden && o.callFlag).length, 0),
    0,
  );

// ── Validating the owner's edits (the Manage editor and the settings write) ─────

const HEX = /^#[0-9a-fA-F]{6}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Slug an owner-typed label into an id that is safe to store. */
export const slugId = (label: string, taken: Iterable<string>): string => {
  const used = new Set(taken);
  const base = label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "option";
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
};

const visualProblem = (v: unknown): string | null => {
  if (!isRecord(v)) return "Each option needs a picture or text.";
  if (v.kind === "swatch") return typeof v.color === "string" && HEX.test(v.color) ? null : "A swatch needs a colour.";
  if (v.kind === "icon") return typeof v.icon === "string" && (HAIR_ICONS as readonly string[]).includes(v.icon) ? null : "Unknown icon.";
  if (v.kind === "image") return typeof v.url === "string" && v.url.length <= 600 && /^https:\/\//.test(v.url) ? null : "An image needs a web address that starts with https://.";
  if (v.kind === "text") return typeof v.text === "string" && v.text.trim().length > 0 && v.text.length <= 20 ? null : "Text shown in place of a picture can be 1 to 20 characters.";
  return "Each option needs a picture or text.";
};

const kindsProblem = (v: unknown): boolean =>
  v !== undefined && (!Array.isArray(v) || v.length > HAIR_SERVICE_KINDS.length || v.some((k) => !(HAIR_SERVICE_KINDS as readonly unknown[]).includes(k)));

/** The first problem with a config the owner is saving, or null when it is fine. */
export const hairConfigProblem = (c: unknown): string | null => {
  if (!isRecord(c) || !Array.isArray(c.sections) || c.sections.length !== 2) return "The hair options are not in the expected shape.";
  const sectionIds = new Set<string>();
  const questions = new Map<string, Record<string, unknown>>();
  for (const s of c.sections as unknown[]) {
    if (!isRecord(s) || (s.id !== "current" && s.id !== "desired") || sectionIds.has(s.id)) return "The hair options are not in the expected shape.";
    sectionIds.add(s.id);
    if (typeof s.title !== "string" || !s.title.trim() || s.title.length > MAX_LABEL) return "Each section needs a title.";
    if (!Array.isArray(s.questions) || s.questions.length > MAX_QUESTIONS_PER_SECTION) return `A section can have at most ${MAX_QUESTIONS_PER_SECTION} questions.`;
    for (const q of s.questions as unknown[]) {
      if (!isRecord(q) || typeof q.id !== "string" || !ID.test(q.id) || questions.has(q.id)) return "Each question needs a unique id.";
      questions.set(q.id, q);
      if (typeof q.label !== "string" || !q.label.trim() || q.label.length > MAX_LABEL + 20) return "Each question needs a name.";
      if (q.help !== undefined && (typeof q.help !== "string" || q.help.length > MAX_HELP)) return `Help text can be at most ${MAX_HELP} characters.`;
      if (kindsProblem(q.showFor)) return "A question can be shown for colour, perm, or both.";
      if (q.optionsFrom !== undefined && (typeof q.optionsFrom !== "string" || !ID.test(q.optionsFrom) || q.optionsFrom === q.id)) {
        return "A question can only share the options of another question.";
      }
      if (!Array.isArray(q.options) || q.options.length > MAX_OPTIONS_PER_QUESTION) return `A question can have at most ${MAX_OPTIONS_PER_QUESTION} options.`;
      const oIds = new Set<string>();
      for (const o of q.options as unknown[]) {
        if (!isRecord(o) || typeof o.id !== "string" || !ID.test(o.id) || oIds.has(o.id)) return "Each option needs a unique id.";
        oIds.add(o.id);
        if (typeof o.label !== "string" || !o.label.trim() || o.label.length > MAX_LABEL) return "Each option needs a name.";
        if (kindsProblem(o.callFor)) return "A call can be asked for colour, perm, or both.";
        const vp = visualProblem(o.visual);
        if (vp) return vp;
      }
    }
  }
  // a shared list must point at a question that has a list of its own
  for (const q of questions.values()) {
    if (typeof q.optionsFrom === "string") {
      const source = questions.get(q.optionsFrom);
      if (!source || source.optionsFrom !== undefined) return "A question can only share the options of another question that has its own list.";
    }
  }
  return null;
};
