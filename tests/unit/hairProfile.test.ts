// tests/unit/hairProfile.test.ts
// The "Your hair" answers: validated against the CURRENT owner-edited options, stored as a
// label snapshot, with the call flag worked out. Unknown or hidden options are refused. Also the
// Phase A rules: exclusive answers, call flags per kind of service, questions shown per kind of
// service, shared option lists, and a saved set from before those rules still working.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_HAIR_CONFIG, callFlagCount, checkHairAnswers, hairConfigProblem, hairOneLine, hairPartProblem, hairSummary,
  mergeNewSeed, resolveShared, serviceKindsOf, slugId, togglePick, visibleQuestions,
  type HairConfig, type HairQuestion,
} from "../../src/lib/hairProfile";

const clone = (): HairConfig => structuredClone(DEFAULT_HAIR_CONFIG);
const q = (c: HairConfig, id: string): HairQuestion => c.sections.flatMap((s) => s.questions).find((x) => x.id === id)!;
const ok = { current: { picks: { history: ["never"] } }, desired: { picks: { "colour-want": ["blonde"] } } };
const COLOUR = ["colour"] as const;
const PERM = ["perm"] as const;

describe("the seed", () => {
  it("is itself a valid config", () => expect(hairConfigProblem(DEFAULT_HAIR_CONFIG)).toBeNull());
  it("flags coloured, highlights, bleached and not-sure for a call; never-coloured and permed do not", () => {
    const flagged = DEFAULT_HAIR_CONFIG.sections[0].questions[0].options.filter((o) => o.callFlag).map((o) => o.id);
    expect(flagged).toEqual(["coloured", "highlights", "bleached", "not-sure"]);
  });
  it("leaves the recency answers unflagged until the owner decides", () => {
    expect(q(DEFAULT_HAIR_CONFIG, "last-colour").options.some((o) => o.callFlag)).toBe(false);
  });
  it("makes 'never coloured' and 'not sure' exclusive", () => {
    const ex = q(DEFAULT_HAIR_CONFIG, "history").options.filter((o) => o.exclusive).map((o) => o.id);
    expect(ex).toEqual(["never", "not-sure"]);
  });
  it("shares one colour list between 'colour now' and 'colour family', leaving 'help me decide' out of the first", () => {
    const resolved = resolveShared(DEFAULT_HAIR_CONFIG);
    const now = q(resolved, "colour-now").options.map((o) => o.id);
    const want = q(resolved, "colour-want").options.map((o) => o.id);
    expect(want).toContain("help-decide");
    expect(now).not.toContain("help-decide");
    expect(now).toEqual(want.filter((id) => id !== "help-decide"));
  });
  it("counts the answers that call for a phone call", () => expect(callFlagCount(DEFAULT_HAIR_CONFIG)).toBe(4));
});

describe("serviceKindsOf", () => {
  it("maps categories to colour and perm, and a cut to neither", () => {
    expect(serviceKindsOf(["cut"])).toEqual([]);
    expect(serviceKindsOf(["colour", "cut"])).toEqual(["colour"]);
    expect(serviceKindsOf(["perm", "colour", "colour"])).toEqual(["colour", "perm"]);
  });
});

describe("checkHairAnswers", () => {
  it("accepts a clean set and snapshots the labels, ids and picks", () => {
    const r = checkHairAnswers(ok, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.callFlagged).toBe(false);
    expect(r.value.sections[0].items[0]).toMatchObject({
      questionId: "history", question: "Hair history", answers: [{ id: "never", label: "Never coloured or treated" }],
    });
    expect(r.picks).toEqual(["history/never", "colour-want/blonde"]);
    expect(hairSummary(r.value)).toContain("Desired hair - Colour family: Blonde");
  });

  it("raises the call flag when a flagged option is chosen", () => {
    const r = checkHairAnswers({ ...ok, current: { picks: { history: ["bleached"] } } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r.ok && r.value.callFlagged).toBe(true);
  });

  it("flags 'not sure' (unknown history is the riskiest case)", () => {
    const r = checkHairAnswers({ ...ok, current: { picks: { history: ["not-sure"] } } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r.ok && r.value.callFlagged).toBe(true);
  });

  it("refuses an exclusive answer chosen together with another, on the server too", () => {
    const withBleached = checkHairAnswers({ ...ok, current: { picks: { history: ["never", "bleached"] } } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(withBleached).toMatchObject({ ok: false });
    expect(!withBleached.ok && withBleached.problem).toMatch(/Never coloured or treated/);
    expect(checkHairAnswers({ ...ok, current: { picks: { history: ["not-sure", "coloured"] } } }, DEFAULT_HAIR_CONFIG, COLOUR)).toMatchObject({ ok: false });
    // each on its own, and several non-exclusive answers together, are fine
    expect(checkHairAnswers({ ...ok, current: { picks: { history: ["coloured", "bleached"] } } }, DEFAULT_HAIR_CONFIG, COLOUR).ok).toBe(true);
  });

  it("requires a required question", () => {
    expect(checkHairAnswers({ current: { picks: {} } }, DEFAULT_HAIR_CONFIG, COLOUR)).toMatchObject({ ok: false });
  });

  it("refuses two answers to a single-choice question", () => {
    const r = checkHairAnswers({ ...ok, current: { picks: { history: ["never"], length: ["short", "long"] } } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r).toMatchObject({ ok: false });
  });

  it("refuses an unknown option and a hidden one", () => {
    expect(checkHairAnswers({ ...ok, current: { picks: { history: ["nope"] } } }, DEFAULT_HAIR_CONFIG, COLOUR)).toMatchObject({ ok: false });
    const c = clone();
    q(c, "history").options.find((o) => o.id === "coloured")!.hidden = true;
    expect(checkHairAnswers({ ...ok, current: { picks: { history: ["coloured"] } } }, c, COLOUR)).toMatchObject({ ok: false });
  });

  it("drops an answer for a question that no longer exists instead of failing", () => {
    const r = checkHairAnswers({ ...ok, current: { picks: { history: ["never"], deleted: ["x"] } } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r.ok).toBe(true);
  });

  it("does not require a hidden required question", () => {
    const c = clone();
    q(c, "history").hidden = true;
    expect(checkHairAnswers({ current: { picks: {} } }, c, COLOUR).ok).toBe(true);
  });

  it("tidies notes and refuses long ones, wrong types and junk shapes", () => {
    const r = checkHairAnswers({ ...ok, desired: { picks: {}, notes: "  a \n\n b\u0007 " } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r.ok && r.value.sections[1].notes).toBe("a b");
    expect(checkHairAnswers({ ...ok, desired: { notes: "x".repeat(301) } }, DEFAULT_HAIR_CONFIG, COLOUR)).toMatchObject({ ok: false });
    for (const junk of [undefined, null, "x", [], 5]) expect(checkHairAnswers(junk, DEFAULT_HAIR_CONFIG, COLOUR)).toMatchObject({ ok: false });
    expect(checkHairAnswers({ current: { picks: { history: "never" } } }, DEFAULT_HAIR_CONFIG, COLOUR)).toMatchObject({ ok: false });
  });

  it("keeps the old label in a stored snapshot even after the option is renamed", () => {
    const r = checkHairAnswers(ok, DEFAULT_HAIR_CONFIG, COLOUR);
    const c = clone();
    q(c, "history").options[0].label = "Virgin hair";
    expect(r.ok && r.value.sections[0].items[0].answers[0].label).toBe("Never coloured or treated");
    expect(q(c, "history").options[0].label).toBe("Virgin hair");
  });

  it("marks a 'help me decide' answer for the call and says the client needs advice", () => {
    const r = checkHairAnswers({ ...ok, desired: { picks: { "colour-want": ["help-decide"] } } }, DEFAULT_HAIR_CONFIG, COLOUR);
    expect(r.ok && r.value.needsAdvice).toBe(true);
    expect(r.ok && r.value.sections[1].items[0].answers[0]).toMatchObject({ id: "help-decide", decide: true });
    expect(r.ok && r.value.callFlagged).toBe(false); // advice is not the same as a call flag
  });
});

describe("call flags for a kind of service", () => {
  const scoped = (kinds: ("colour" | "perm")[] | undefined): HairConfig => {
    const c = clone();
    const o = q(c, "history").options.find((x) => x.id === "bleached")!;
    if (kinds) o.callFor = kinds;
    return c;
  };
  const bleached = { ...ok, current: { picks: { history: ["bleached"] } } };

  it("applies to every service when no scope is set (the old behaviour)", () => {
    for (const kinds of [[], ["colour"], ["perm"], ["colour", "perm"]] as const) {
      const r = checkHairAnswers(bleached, scoped(undefined), kinds);
      expect(r.ok && r.value.callFlagged).toBe(true);
    }
  });
  it("applies only to the chosen kinds of service", () => {
    const colourOnly = scoped(["colour"]);
    expect(checkHairAnswers(bleached, colourOnly, COLOUR)).toMatchObject({ ok: true, value: { callFlagged: true } });
    expect(checkHairAnswers(bleached, colourOnly, PERM)).toMatchObject({ ok: true, value: { callFlagged: false } });
    expect(checkHairAnswers(bleached, colourOnly, [])).toMatchObject({ ok: true, value: { callFlagged: false } });
    expect(checkHairAnswers(bleached, colourOnly, ["colour", "perm"])).toMatchObject({ ok: true, value: { callFlagged: true } });
  });
  it("counts as flagged when the booked kinds are unknown", () => {
    expect(checkHairAnswers(bleached, scoped(["perm"]))).toMatchObject({ ok: true, value: { callFlagged: true } });
  });
});

describe("questions shown for a kind of service", () => {
  const ids = (kinds?: readonly ("colour" | "perm")[]) =>
    resolveShared(DEFAULT_HAIR_CONFIG).sections.flatMap((s) => visibleQuestions(s, kinds).map((x) => x.id));

  it("shows colour questions for colour and texture questions for a perm", () => {
    expect(ids(COLOUR)).toContain("colour-want");
    expect(ids(COLOUR)).toContain("last-colour");
    expect(ids(COLOUR)).not.toContain("texture");
    expect(ids(COLOUR)).not.toContain("texture-now");
    expect(ids(PERM)).toContain("texture");
    expect(ids(PERM)).toContain("texture-now");
    expect(ids(PERM)).not.toContain("colour-want");
    expect(ids(PERM)).not.toContain("colour-now");
  });
  it("shows everything with no kind given (the editor preview), and only unscoped questions for a cut", () => {
    expect(ids(undefined)).toEqual(expect.arrayContaining(["colour-want", "texture", "history"]));
    const cut = ids([]);
    expect(cut).toEqual(expect.arrayContaining(["history", "length", "thickness", "condition", "other-treatments", "length-change"]));
    expect(cut).not.toContain("colour-want");
  });
  it("does not require, or accept, an answer to a question not asked for those services", () => {
    const c = clone();
    q(c, "colour-want").required = true;
    expect(checkHairAnswers({ current: { picks: { history: ["never"] } } }, c, PERM).ok).toBe(true);
    expect(checkHairAnswers({ current: { picks: { history: ["never"] } } }, c, COLOUR)).toMatchObject({ ok: false });
    const r = checkHairAnswers({ ...ok, desired: { picks: { "colour-want": ["blonde"] } } }, c, PERM);
    expect(r.ok && JSON.stringify(r.value)).not.toContain("Blonde");
  });
  it("names what is missing on one screen only for the questions asked", () => {
    const [current] = resolveShared(DEFAULT_HAIR_CONFIG).sections;
    expect(hairPartProblem(current, {}, COLOUR)).toBe("Choose your hair history to continue.");
  });
});

describe("togglePick (what a tap does)", () => {
  const history = q(DEFAULT_HAIR_CONFIG, "history");
  it("adds and removes in a multi-choice question", () => {
    expect(togglePick(history, [], "coloured")).toEqual(["coloured"]);
    expect(togglePick(history, ["coloured"], "bleached")).toEqual(["coloured", "bleached"]);
    expect(togglePick(history, ["coloured", "bleached"], "coloured")).toEqual(["bleached"]);
  });
  it("lets an exclusive answer clear the others, and any other answer clear it", () => {
    expect(togglePick(history, ["coloured", "bleached"], "never")).toEqual(["never"]);
    expect(togglePick(history, ["never"], "bleached")).toEqual(["bleached"]);
    expect(togglePick(history, ["not-sure"], "coloured")).toEqual(["coloured"]);
    expect(togglePick(history, ["never"], "not-sure")).toEqual(["not-sure"]);
    expect(togglePick(history, ["never"], "never")).toEqual([]);
  });
  it("swaps in a single-choice question and clears on a second tap", () => {
    const length = q(DEFAULT_HAIR_CONFIG, "length");
    expect(togglePick(length, ["short"], "long")).toEqual(["long"]);
    expect(togglePick(length, ["long"], "long")).toEqual([]);
  });
});

describe("a set saved before these rules existed", () => {
  it("still validates and works: no exclusive, no call scope, no help, no show-for", () => {
    const old: HairConfig = {
      sections: [
        { id: "current", title: "Current hair", questions: [{ id: "history", label: "Hair history", multi: true, required: true, options: [
          { id: "never", label: "Never", visual: { kind: "text", text: "Never" } },
          { id: "bleached", label: "Bleached", visual: { kind: "text", text: "Bleached" }, callFlag: true },
        ] }] },
        { id: "desired", title: "Desired hair", questions: [] },
      ],
    };
    expect(hairConfigProblem(old)).toBeNull();
    // not exclusive any more, so both can be chosen as before; the flag applies to every service
    const r = checkHairAnswers({ current: { picks: { history: ["never", "bleached"] } } }, old, []);
    expect(r).toMatchObject({ ok: true, value: { callFlagged: true } });
    // the first snapshot fields are still the same
    expect(r.ok && r.value.sections[0].items[0].question).toBe("Hair history");
  });
});

describe("mergeNewSeed (adding the new suggested questions to a saved set)", () => {
  const savedBeforePhaseA = (): HairConfig => {
    const c = clone();
    for (const s of c.sections) s.questions = s.questions.filter((x) => ["history", "colour-want", "length"].includes(x.id));
    return c;
  };
  it("adds only the questions that are missing, to their own section, and reports their names", () => {
    const { config, added } = mergeNewSeed(savedBeforePhaseA());
    expect(added).toEqual(expect.arrayContaining(["How long ago was your last colour or bleach?", "Current texture", "Texture"]));
    expect(q(config, "last-colour")).toBeDefined();
    expect(config.sections[0].questions.some((x) => x.id === "texture-now")).toBe(true);
    expect(config.sections[1].questions.some((x) => x.id === "texture")).toBe(true);
    expect(hairConfigProblem(config)).toBeNull();
  });
  it("never changes or removes what the owner already has", () => {
    const saved = savedBeforePhaseA();
    q(saved, "history").options[0].label = "Virgin hair";
    q(saved, "history").options = q(saved, "history").options.filter((o) => o.id !== "bleached");
    const { config } = mergeNewSeed(saved);
    expect(q(config, "history").options[0].label).toBe("Virgin hair");
    expect(q(config, "history").options.some((o) => o.id === "bleached")).toBe(false);
  });
  it("adds nothing to a set that is already complete", () => {
    expect(mergeNewSeed(clone()).added).toEqual([]);
  });
});

describe("hairOneLine (the line on a booking card)", () => {
  const snap = (history: string[], want: string[]) => {
    const r = checkHairAnswers(
      { current: { picks: { history, length: ["long"], thickness: ["thick"] } }, desired: { picks: { "colour-want": want } } },
      DEFAULT_HAIR_CONFIG, COLOUR,
    );
    if (!r.ok) throw new Error(r.problem);
    return r.value;
  };
  it("lists what they have now, then 'wants' what they want", () => {
    expect(hairOneLine(snap(["bleached"], ["ash"]))).toBe("Bleached · Long · Thick · wants Ash");
  });
  it("leaves out 'wants' when nothing was chosen, and cuts a long line", () => {
    expect(hairOneLine(snap(["bleached"], []))).toBe("Bleached · Long · Thick");
    const long = hairOneLine(snap(["coloured", "highlights", "bleached", "permed"], ["blonde"]), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("visibleQuestions", () => {
  it("leaves out hidden questions, hidden options and questions with no visible option", () => {
    const c = clone();
    const s = c.sections[0];
    q(c, "length").hidden = true;
    q(c, "thickness").options.forEach((o) => (o.hidden = true));
    q(c, "condition").options[0].hidden = true; // healthy
    const shown = visibleQuestions(resolveShared(c).sections[0]);
    const ids = shown.map((x) => x.id);
    expect(ids).not.toContain("length");
    expect(ids).not.toContain("thickness");
    expect(shown.find((x) => x.id === "condition")!.options.map((o) => o.id)).toEqual(["dry", "damaged"]);
    expect(s.questions.length).toBeGreaterThan(ids.length);
  });
});

describe("hairConfigProblem (the owner's edits)", () => {
  const bad = (edit: (c: HairConfig) => void) => {
    const c = clone();
    edit(c);
    return hairConfigProblem(c);
  };
  it("accepts every kind of visual", () => {
    const c = clone();
    const o = q(c, "length").options;
    o[0].visual = { kind: "swatch", color: "#aabbcc" };
    o[1].visual = { kind: "image", url: "https://firebasestorage.googleapis.com/v0/b/x/o/y.png" };
    o[2].visual = { kind: "text", text: "Short" };
    expect(hairConfigProblem(c)).toBeNull();
  });
  it("rejects bad colours, non-https images, unknown icons and long text", () => {
    const visual = (v: unknown) => bad((c) => ((q(c, "length").options[0] as { visual: unknown }).visual = v));
    expect(visual({ kind: "swatch", color: "red" })).not.toBeNull();
    expect(visual({ kind: "image", url: "http://x.test/a.png" })).not.toBeNull();
    expect(visual({ kind: "image", url: "javascript:alert(1)" })).not.toBeNull();
    expect(visual({ kind: "icon", icon: "rocket" })).not.toBeNull();
    expect(visual({ kind: "text", text: "x".repeat(21) })).not.toBeNull();
    expect(visual(null)).not.toBeNull();
  });
  it("rejects duplicate ids, empty names, bad ids and the wrong shape", () => {
    expect(bad((c) => (q(c, "length").options[1].id = q(c, "length").options[0].id))).not.toBeNull();
    expect(bad((c) => (q(c, "history").label = "  "))).not.toBeNull();
    expect(bad((c) => (q(c, "history").id = "Has Spaces"))).not.toBeNull();
    expect(hairConfigProblem({ sections: [] })).not.toBeNull();
    expect(hairConfigProblem(null)).not.toBeNull();
  });
  it("rejects bad service kinds, long help text and a bad shared list", () => {
    expect(bad((c) => ((q(c, "length") as { showFor: unknown }).showFor = ["hat"]))).not.toBeNull();
    expect(bad((c) => ((q(c, "history").options[1] as { callFor: unknown }).callFor = "colour"))).not.toBeNull();
    expect(bad((c) => (q(c, "length").help = "x".repeat(141)))).not.toBeNull();
    expect(bad((c) => (q(c, "length").optionsFrom = "length"))).not.toBeNull(); // itself
    expect(bad((c) => (q(c, "length").optionsFrom = "nothing"))).not.toBeNull(); // missing
    expect(bad((c) => (q(c, "length").optionsFrom = "colour-now"))).not.toBeNull(); // itself borrows
  });
  it("accepts a good scope, help and shared list", () => {
    expect(bad((c) => {
      q(c, "length").showFor = ["colour", "perm"];
      q(c, "length").help = "Because.";
      q(c, "history").options[1].callFor = ["colour"];
    })).toBeNull();
  });
});

describe("slugId", () => {
  it("makes a safe id and avoids ones already taken", () => {
    expect(slugId("Rose Gold!", [])).toBe("rose-gold");
    expect(slugId("Rose Gold", ["rose-gold"])).toBe("rose-gold-2");
    expect(slugId("???", [])).toBe("option");
  });
});
