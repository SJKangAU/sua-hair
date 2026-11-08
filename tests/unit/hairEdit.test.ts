// tests/unit/hairEdit.test.ts
// The Manage "Hair options" edits are pure, never touch their input, keep ids stable, and
// always leave a config the booking function will accept.
import { describe, expect, it } from "vitest";
import { DEFAULT_HAIR_CONFIG, MAX_OPTIONS_PER_QUESTION, hairConfigProblem, resolveShared, type HairConfig } from "../../src/lib/hairProfile";
import {
  addOption, addQuestion, defaultVisual, displayOf, moveItem, moveOption, moveQuestion, moveTo, removeOption, removeQuestion,
  renameSection, reorderOption, reorderQuestion, setQuestionStyle, setVisual, updateOption, updateQuestion, giveOwnOptions,
} from "../../src/lib/hairEdit";

const base = (): HairConfig => structuredClone(DEFAULT_HAIR_CONFIG);
const q = (c: HairConfig, id: string) => c.sections.flatMap((s) => s.questions).find((x) => x.id === id)!;

describe("moveItem and moveTo", () => {
  it("moves one place and stays inside the list", () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 9, 1)).toEqual([1, 2, 3]);
  });
  it("drags an item to a place, and ignores a place that does not exist", () => {
    expect(moveTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveTo(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveTo(["a", "b"], 1, 1)).toEqual(["a", "b"]);
    expect(moveTo(["a", "b"], 5, 0)).toEqual(["a", "b"]);
    expect(moveTo(["a", "b"], 0, -1)).toEqual(["a", "b"]);
  });
});

describe("edits", () => {
  it("never change the config they were given", () => {
    const c = base();
    const before = JSON.stringify(c);
    addOption(c, "current", "length", "Very long");
    removeQuestion(c, "current", "length");
    removeQuestion(c, "desired", "colour-want");
    renameSection(c, "desired", "What you want");
    updateOption(c, "current", "history", "never", { label: "Virgin hair" });
    setQuestionStyle(c, "current", "length", "text");
    reorderQuestion(c, "current", "length", 0);
    giveOwnOptions(c, "current", "colour-now");
    expect(JSON.stringify(c)).toBe(before);
  });

  it("renames a section, a question and an option, keeping their ids", () => {
    let c = renameSection(base(), "desired", "What you want");
    c = updateQuestion(c, "current", "length", { label: "How long" });
    c = updateOption(c, "current", "length", "short", { label: "Above shoulder" });
    expect(c.sections[1].title).toBe("What you want");
    expect(q(c, "length").label).toBe("How long");
    expect(q(c, "length").options[0]).toMatchObject({ id: "short", label: "Above shoulder" });
    expect(hairConfigProblem(c)).toBeNull();
  });

  it("adds a question and an option with unique ids, in the question's picture style", () => {
    let c = addQuestion(base(), "desired", "Fringe");
    c = addQuestion(c, "desired", "Fringe");
    const ids = c.sections[1].questions.map((x) => x.id);
    expect(ids.slice(-2)).toEqual(["fringe", "fringe-2"]);
    c = addOption(c, "desired", "fringe", "Curtain");
    c = addOption(c, "desired", "fringe", "Curtain");
    expect(q(c, "fringe").options.map((o) => o.id)).toEqual(["curtain", "curtain-2"]);
    expect(q(c, "fringe").options[0].visual).toEqual({ kind: "text", text: "Curtain" }); // first option: a word
    // a new option in a question of swatches is a swatch
    c = addOption(c, "desired", "colour-want", "Rose gold");
    expect(q(c, "colour-want").options.at(-1)!.visual.kind).toBe("swatch");
    expect(hairConfigProblem(c)).toBeNull();
  });

  it("ignores a blank name and stops at the limits", () => {
    const c = base();
    expect(addQuestion(c, "current", "   ")).toBe(c);
    expect(addOption(c, "current", "length", "")).toBe(c);
    let full = c;
    for (let i = 0; i < MAX_OPTIONS_PER_QUESTION + 3; i++) full = addOption(full, "current", "length", `Size ${i}`);
    expect(q(full, "length").options).toHaveLength(MAX_OPTIONS_PER_QUESTION);
  });

  it("will not add options to a question that uses another question's list", () => {
    const c = base();
    expect(addOption(c, "current", "colour-now", "Pink")).toBe(c);
  });

  it("hides, shows, flags and unflags an option, storing only what is not the default", () => {
    let c = updateOption(base(), "current", "length", "short", { hidden: true, callFlag: true });
    expect(q(c, "length").options[0]).toMatchObject({ hidden: true, callFlag: true });
    c = updateOption(c, "current", "length", "short", { hidden: false, callFlag: false });
    expect(q(c, "length").options[0]).not.toHaveProperty("hidden");
    expect(q(c, "length").options[0]).not.toHaveProperty("callFlag");
  });

  it("sets which services a call flag is for, and forgets that when the flag is turned off", () => {
    let c = updateOption(base(), "current", "history", "bleached", { callFor: ["colour"] });
    expect(q(c, "history").options.find((o) => o.id === "bleached")).toMatchObject({ callFlag: true, callFor: ["colour"] });
    c = updateOption(c, "current", "history", "bleached", { callFor: [] });
    expect(q(c, "history").options.find((o) => o.id === "bleached")).not.toHaveProperty("callFor");
    c = updateOption(c, "current", "history", "coloured", { callFor: ["perm"] });
    c = updateOption(c, "current", "history", "coloured", { callFlag: false });
    expect(q(c, "history").options.find((o) => o.id === "coloured")).not.toHaveProperty("callFor");
    expect(hairConfigProblem(c)).toBeNull();
  });

  it("turns 'chooses alone' and 'help me decide' on and off", () => {
    let c = updateOption(base(), "current", "history", "permed", { exclusive: true, decide: true });
    expect(q(c, "history").options.find((o) => o.id === "permed")).toMatchObject({ exclusive: true, decide: true });
    c = updateOption(c, "current", "history", "permed", { exclusive: false, decide: false });
    expect(q(c, "history").options.find((o) => o.id === "permed")).not.toHaveProperty("exclusive");
  });

  it("sets help text, who a question is shown for, and clears them", () => {
    let c = updateQuestion(base(), "current", "length", { help: "Because.", showFor: ["perm"] });
    expect(q(c, "length")).toMatchObject({ help: "Because.", showFor: ["perm"] });
    c = updateQuestion(c, "current", "length", { help: "", showFor: [] });
    expect(q(c, "length")).not.toHaveProperty("help");
    expect(q(c, "length")).not.toHaveProperty("showFor");
  });

  it("changes the picture of an option, to a swatch, an uploaded image or text", () => {
    let c = setVisual(base(), "current", "length", "short", { kind: "swatch", color: "#112233" });
    c = setVisual(c, "current", "length", "long", { kind: "image", url: "https://firebasestorage.googleapis.com/x.webp" });
    expect(q(c, "length").options[0].visual).toEqual({ kind: "swatch", color: "#112233" });
    expect(hairConfigProblem(c)).toBeNull();
  });

  it("gives a whole question one picture style, keeping any option that already has it", () => {
    expect(displayOf(q(base(), "length"))).toBe("icon");
    expect(displayOf(q(base(), "colour-want"))).toBe("swatch");
    const c = setQuestionStyle(base(), "current", "length", "text");
    expect(q(c, "length").options.map((o) => o.visual)).toEqual([
      { kind: "text", text: "Short" }, { kind: "text", text: "Shoulder" }, { kind: "text", text: "Long" },
    ]);
    const same = setQuestionStyle(base(), "desired", "colour-want", "swatch");
    expect(q(same, "colour-want").options[0].visual).toEqual({ kind: "swatch", color: "#6b4a32" }); // unchanged
    expect(defaultVisual("image", "x")).toEqual({ kind: "image", url: "" });
  });

  it("reorders questions and options, by arrows and by dragging, and deletes them", () => {
    let c = moveQuestion(base(), "current", "length", -1);
    const order = () => c.sections[0].questions.map((x) => x.id);
    expect(order().indexOf("length")).toBe(order().indexOf("texture-now") - 1);
    c = moveOption(c, "current", "length", "long", -1);
    expect(q(c, "length").options.map((o) => o.id)).toEqual(["short", "long", "shoulder"]);
    c = reorderOption(c, "current", "length", "long", 0);
    expect(q(c, "length").options.map((o) => o.id)).toEqual(["long", "short", "shoulder"]);
    c = reorderQuestion(c, "current", "condition", 0);
    expect(order()[0]).toBe("condition");
    c = removeOption(c, "current", "length", "long");
    c = removeQuestion(c, "current", "thickness");
    expect(q(c, "length").options.map((o) => o.id)).toEqual(["short", "shoulder"]);
    expect(order()).not.toContain("thickness");
    expect(hairConfigProblem(c)).toBeNull();
  });
});

describe("shared option lists", () => {
  it("lets a question start sharing another's list (its own options step aside)", () => {
    const c = updateQuestion(base(), "current", "length", { optionsFrom: "condition" });
    expect(q(c, "length").options).toEqual([]);
    expect(hairConfigProblem(c)).toBeNull();
    expect(q(resolveShared(c), "length").options.map((o) => o.id)).toEqual(["healthy", "dry", "damaged"]);
  });

  it("takes a copy of the shared list when a question goes back to its own", () => {
    const c = giveOwnOptions(base(), "current", "colour-now");
    expect(q(c, "colour-now")).not.toHaveProperty("optionsFrom");
    expect(q(c, "colour-now").options.map((o) => o.id)).toEqual(["natural-brown", "black", "blonde", "ash", "warm", "fashion"]);
    expect(hairConfigProblem(c)).toBeNull();
  });

  it("keeps a borrowing question working when the question it borrowed from is deleted", () => {
    const c = removeQuestion(base(), "desired", "colour-want");
    expect(q(c, "colour-now")).not.toHaveProperty("optionsFrom");
    expect(q(c, "colour-now").options.length).toBe(6); // without 'help me decide'
    expect(hairConfigProblem(c)).toBeNull();
  });
});
