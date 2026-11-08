// HairOptionsEditor.tsx
// Manage tab section (owner only): the "Your hair" choices customers see when they book a
// service that asks about their hair. Two sections (Current hair, Desired hair), each a list of
// questions, each a list of options. The owner can add, rename, reorder (drag, or the arrow
// buttons for keyboards), hide and delete anything; choose how each question's choices are drawn;
// say which answers call for a phone call and for which kinds of service; and preview exactly
// what a customer sees. Edits are a draft: Undo steps back, nothing is saved until Save, and
// before a delete the screen says how many past bookings used the choice.
// Saved as one document, salonSettings/hairOptions (public read, owner write).

import { useEffect, useMemo, useState } from "react";
import { collection, doc, getCountFromServer, getDoc, query, setDoc, where } from "firebase/firestore";
import { ChevronDown, ChevronUp, Eye, GripVertical, Phone, Plus, Trash2, Undo2 } from "lucide-react";
import { db } from "../../../lib/firebase";
import HairVisualView from "../../hair/HairVisualView";
import HairStep from "../../booking/HairStep";
import ImageField from "./ImageField";
import {
  DEFAULT_HAIR_CONFIG,
  HAIR_ICONS,
  callFlagCount,
  hairConfigProblem,
  mergeNewSeed,
  resolveShared,
  visibleQuestions,
  type HairAnswersInput,
  type HairConfig,
  type HairOption,
  type HairQuestion,
  type HairSection,
  type HairServiceKind,
  type HairVisual,
} from "../../../lib/hairProfile";
import {
  addOption,
  addQuestion,
  displayOf,
  moveOption,
  moveQuestion,
  removeOption,
  removeQuestion,
  renameSection,
  reorderOption,
  reorderQuestion,
  setQuestionStyle,
  setVisual,
  updateOption,
  updateQuestion,
  giveOwnOptions,
  type VisualKind,
} from "../../../lib/hairEdit";

interface Props {
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const CSS = `
  .ho-btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem; min-height: 36px; padding: 0.35rem 0.75rem;
    border: 1px solid var(--border-strong, var(--border)); border-radius: 6px; background: var(--surface); color: var(--ink);
    font: inherit; font-size: 0.85rem; cursor: pointer; }
  .ho-btn:hover:not([disabled]) { background: var(--surface-raised, var(--surface)); }
  .ho-btn[disabled] { opacity: 0.4; cursor: default; }
  .ho-btn.primary { background: var(--ink); color: var(--surface); border-color: var(--ink); }
  .ho-btn.danger { color: var(--error, #b00020); }
  .ho-icon { min-width: 36px; padding: 0.35rem; }
  .ho-toggle { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; font-size: 0.85rem; cursor: pointer; white-space: nowrap; }
  .ho-switch { appearance: none; -webkit-appearance: none; flex-shrink: 0; margin: 0; width: 44px; height: 26px; border-radius: 13px; position: relative;
    background: var(--border-strong, #bbb); cursor: pointer; transition: background 0.15s; }
  .ho-switch::after { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%;
    background: var(--surface); transition: transform 0.15s; box-shadow: 0 1px 2px rgba(0,0,0,0.3); }
  .ho-switch:checked { background: var(--ink); }
  .ho-switch:checked::after { transform: translateX(18px); }
  .ho-switch:focus-visible, .ho-btn:focus-visible, .ho-grip:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  .ho-grip { cursor: grab; display: inline-flex; align-items: center; padding: 0.25rem; color: var(--admin-muted, var(--grey-muted)); }
  .ho-dragover { outline: 2px dashed var(--ink); outline-offset: 2px; }
  .ho-input { padding: 0.4rem 0.55rem; border: 1px solid var(--border); border-radius: 6px; font: inherit; font-size: 0.9rem;
    background: var(--surface); color: var(--ink); box-sizing: border-box; min-height: 36px; }
  .ho-flagged { border-left: 3px solid var(--ink); padding-left: 0.5rem; }
  @media (prefers-reduced-motion: reduce) { .ho-switch, .ho-switch::after { transition: none; } }
`;

const card: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: "10px",
  padding: "1.25rem",
  display: "flex",
  flexDirection: "column",
  gap: "1rem",
};

type Scope = "all" | "colour" | "perm" | "both";
const SCOPE_LABEL: Record<Scope, string> = { all: "Every service", colour: "Colour only", perm: "Perm only", both: "Colour or perm" };
const scopeOf = (list: readonly HairServiceKind[] | undefined): Scope =>
  !list || list.length === 0 ? "all" : list.length > 1 ? "both" : list[0];
const kindsOfScope = (s: Scope): HairServiceKind[] | undefined =>
  s === "all" ? undefined : s === "both" ? ["colour", "perm"] : [s];

const STYLE_LABEL: Record<VisualKind, string> = { icon: "Icons", swatch: "Colours", image: "My pictures", text: "Words" };

/** A switch with its words, a 44px target, labelled for screen readers. */
const Toggle = (p: { label: string; aria: string; on: boolean; onChange: (v: boolean) => void; testId?: string }) => (
  <label className="ho-toggle">
    <input className="ho-switch" type="checkbox" role="switch" aria-label={p.aria} data-testid={p.testId} checked={p.on} onChange={(e) => p.onChange(e.target.checked)} />
    {p.label}
  </label>
);

type Drag = { type: "question"; section: HairSection["id"]; qid: string } | { type: "option"; section: HairSection["id"]; qid: string; oid: string };

interface Pending {
  kind: "option" | "question";
  section: HairSection["id"];
  qid: string;
  oid?: string;
  label: string;
  /** how many past bookings chose it; null while counting, -1 if it could not be counted */
  count: number | null;
}

const HairOptionsEditor = ({ onSuccess, onError }: Props) => {
  const [draft, setDraft] = useState<HairConfig>(DEFAULT_HAIR_CONFIG);
  const [saved, setSaved] = useState(JSON.stringify(DEFAULT_HAIR_CONFIG));
  const [undoStack, setUndoStack] = useState<HairConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [newQuestion, setNewQuestion] = useState<Record<string, string>>({});
  const [newOption, setNewOption] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, "salonSettings", "hairOptions"))
      .then((snap) => {
        if (cancelled) return;
        const c = snap.data()?.config;
        const loaded = c && hairConfigProblem(c) === null ? (c as HairConfig) : DEFAULT_HAIR_CONFIG;
        setDraft(loaded);
        setSaved(JSON.stringify(loaded));
      })
      .catch((err) => {
        console.error("HairOptionsEditor load:", err);
        onError("Could not load the hair options.");
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = JSON.stringify(draft) !== saved;
  const problem = hairConfigProblem(draft);
  const flags = callFlagCount(draft);
  const suggestions = useMemo(() => mergeNewSeed(draft).added, [draft]);

  /** Every edit goes through here, so Undo can step back through them. */
  const edit = (next: HairConfig) => {
    if (JSON.stringify(next) === JSON.stringify(draft)) return;
    setUndoStack((s) => [...s.slice(-29), draft]);
    setDraft(next);
  };
  const undo = () => {
    const prev = undoStack.at(-1);
    if (!prev) return;
    setUndoStack((s) => s.slice(0, -1));
    setDraft(prev);
  };

  const save = async () => {
    if (problem) return onError(problem);
    setSaving(true);
    try {
      await setDoc(doc(db, "salonSettings", "hairOptions"), { config: draft, updatedAt: new Date().toISOString() });
      setSaved(JSON.stringify(draft));
      setUndoStack([]);
      onSuccess("Hair options saved.");
    } catch (err) {
      console.error("HairOptionsEditor save:", err);
      onError("Could not save the hair options.");
    } finally {
      setSaving(false);
    }
  };

  // ── Delete: say how many past bookings used it first ────────────────────────
  const askDelete = async (p: Omit<Pending, "count">, picks: string[]) => {
    setPending({ ...p, count: null });
    try {
      const col = collection(db, "bookings");
      const q = picks.length === 1 ? query(col, where("hairPicks", "array-contains", picks[0])) : query(col, where("hairPicks", "array-contains-any", picks.slice(0, 30)));
      const n = (await getCountFromServer(q)).data().count;
      setPending((cur) => (cur && cur.qid === p.qid && cur.oid === p.oid ? { ...cur, count: n } : cur));
    } catch (err) {
      console.error("HairOptionsEditor count:", err);
      setPending((cur) => (cur && cur.qid === p.qid && cur.oid === p.oid ? { ...cur, count: -1 } : cur));
    }
  };

  const confirmDelete = () => {
    if (!pending) return;
    edit(pending.oid ? removeOption(draft, pending.section, pending.qid, pending.oid) : removeQuestion(draft, pending.section, pending.qid));
    setPending(null);
  };

  const countText = (p: Pending) =>
    p.count === null ? "Checking how many past bookings used it..." : p.count < 0 ? "Could not check how many past bookings used it." : p.count === 0 ? "No past bookings used it." : `${p.count} past booking${p.count === 1 ? "" : "s"} used it.`;

  const PendingPanel = ({ p }: { p: Pending }) => (
    <div role="alertdialog" aria-label={`Delete ${p.label}?`} data-testid="hair-delete-confirm" style={{ border: "1px solid var(--error, #b00020)", borderRadius: 8, padding: "0.75rem", margin: "0.5rem 0", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      <strong>Delete "{p.label}"?</strong>
      <span data-testid="hair-delete-count">{countText(p)} Past bookings keep their own wording either way.</span>
      <span style={{ fontSize: "0.82rem", color: "var(--admin-muted)" }}>
        <b>Hide</b> keeps it in the list but stops customers choosing it. <b>Delete</b> removes it from this list. You can undo a delete until you save.
      </span>
      <span style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {p.oid && (
          <button type="button" className="ho-btn" onClick={() => { edit(updateOption(draft, p.section, p.qid, p.oid!, { hidden: true })); setPending(null); }}>
            Hide instead
          </button>
        )}
        <button type="button" className="ho-btn danger" data-testid="hair-delete-yes" onClick={confirmDelete}>Delete</button>
        <button type="button" className="ho-btn" onClick={() => setPending(null)}>Cancel</button>
      </span>
    </div>
  );

  // ── Drag and drop (the arrow buttons do the same for a keyboard) ─────────────
  const dropOn = (target: Drag) => {
    if (!drag || drag.type !== target.type || drag.section !== target.section) return;
    const sec = draft.sections.find((s) => s.id === target.section)!;
    if (target.type === "question" && drag.type === "question") {
      edit(reorderQuestion(draft, target.section, drag.qid, sec.questions.findIndex((q) => q.id === target.qid)));
    } else if (target.type === "option" && drag.type === "option" && drag.qid === target.qid) {
      const q = sec.questions.find((x) => x.id === target.qid)!;
      edit(reorderOption(draft, target.section, target.qid, drag.oid, q.options.findIndex((o) => o.id === target.oid)));
    }
    setDrag(null);
    setOver(null);
  };
  const dragProps = (self: Drag, key: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (drag && drag.type === self.type && drag.section === self.section) {
        e.preventDefault();
        setOver(key);
      }
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      dropOn(self);
    },
    className: over === key ? "ho-dragover" : undefined,
  });

  // ── One picture control per option: only the one for the way it is drawn ────
  const visualControl = (section: HairSection, q: HairQuestion, o: HairOption) => {
    const v = o.visual;
    const set = (next: HairVisual) => edit(setVisual(draft, section.id, q.id, o.id, next));
    if (v.kind === "swatch") return <input type="color" aria-label={`Colour for ${o.label}`} value={v.color} onChange={(e) => set({ kind: "swatch", color: e.target.value })} style={{ width: 44, height: 36, padding: 0 }} />;
    if (v.kind === "icon") {
      return (
        <select className="ho-input" aria-label={`Icon for ${o.label}`} value={v.icon} onChange={(e) => set({ kind: "icon", icon: e.target.value as typeof v.icon })}>
          {HAIR_ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
      );
    }
    if (v.kind === "text") return <input className="ho-input" aria-label={`Word for ${o.label}`} style={{ width: "7rem" }} maxLength={20} value={v.text} onChange={(e) => set({ kind: "text", text: e.target.value })} />;
    return <ImageField label="" kind="hair" value={v.url || undefined} onChange={(url) => set({ kind: "image", url: url ?? "" })} testId={`hair-image-${section.id}-${q.id}-${o.id}`} />;
  };

  const optionRow = (section: HairSection, q: HairQuestion, o: HairOption, oi: number, shared: boolean) => {
    const self: Drag = { type: "option", section: section.id, qid: q.id, oid: o.id };
    const key = `o/${q.id}/${o.id}`;
    return (
      <li
        key={o.id}
        data-testid={`hair-edit-opt-${section.id}-${q.id}-${o.id}`}
        draggable={!shared}
        onDragStart={() => setDrag(self)}
        onDragEnd={() => { setDrag(null); setOver(null); }}
        {...dragProps(self, key)}
        style={{ display: "flex", flexDirection: "column", gap: "0.25rem", opacity: o.hidden ? 0.55 : 1, borderRadius: 6, padding: "0.25rem 0" }}
      >
        <div className={o.callFlag ? "ho-flagged" : undefined} style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {!shared && <span className="ho-grip" aria-hidden="true" title="Drag to reorder"><GripVertical size={16} /></span>}
          <HairVisualView visual={o.visual} size={32} />
          {shared ? (
            <span style={{ minWidth: "10rem" }}>{o.label}</span>
          ) : (
            <input className="ho-input" aria-label={`Name of ${o.label}`} value={o.label} maxLength={60} onChange={(e) => edit(updateOption(draft, section.id, q.id, o.id, { label: e.target.value }))} />
          )}
          {!shared && visualControl(section, q, o)}
          {o.callFlag && <span data-testid="hair-flag-chip" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: "0.78rem", fontWeight: 600, border: "1px solid var(--ink)", borderRadius: 999, padding: "1px 8px" }}><Phone size={11} aria-hidden="true" /> Call</span>}
          {!shared && (
            <span style={{ marginLeft: "auto", display: "inline-flex", gap: "0.25rem" }}>
              <button type="button" className="ho-btn ho-icon" disabled={oi === 0} aria-label={`Move ${o.label} up`} onClick={() => edit(moveOption(draft, section.id, q.id, o.id, -1))}><ChevronUp size={16} /></button>
              <button type="button" className="ho-btn ho-icon" disabled={oi === q.options.length - 1} aria-label={`Move ${o.label} down`} onClick={() => edit(moveOption(draft, section.id, q.id, o.id, 1))}><ChevronDown size={16} /></button>
              <button type="button" className="ho-btn ho-icon danger" aria-label={`Delete ${o.label}`} onClick={() => void askDelete({ kind: "option", section: section.id, qid: q.id, oid: o.id, label: o.label }, [`${q.id}/${o.id}`])}><Trash2 size={16} /></button>
            </span>
          )}
        </div>
        {!shared && (
          <div style={{ display: "flex", gap: "0.25rem 1rem", flexWrap: "wrap", alignItems: "center", paddingLeft: "2.5rem" }}>
            <Toggle label="Needs a call" aria={`Needs a call: ${o.label}`} on={o.callFlag === true} onChange={(v) => edit(updateOption(draft, section.id, q.id, o.id, { callFlag: v }))} />
            {o.callFlag && (
              <select className="ho-input" aria-label={`Call for which services: ${o.label}`} value={scopeOf(o.callFor)} onChange={(e) => edit(updateOption(draft, section.id, q.id, o.id, { callFor: kindsOfScope(e.target.value as Scope) }))}>
                {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
              </select>
            )}
            {q.multi && <Toggle label="Chooses alone" aria={`Chooses alone: ${o.label}`} on={o.exclusive === true} onChange={(v) => edit(updateOption(draft, section.id, q.id, o.id, { exclusive: v }))} />}
            <Toggle label="Help me decide" aria={`Help me decide: ${o.label}`} on={o.decide === true} onChange={(v) => edit(updateOption(draft, section.id, q.id, o.id, { decide: v }))} />
            <Toggle label="Hidden" aria={`Hide ${o.label}`} on={o.hidden === true} onChange={(v) => edit(updateOption(draft, section.id, q.id, o.id, { hidden: v }))} />
          </div>
        )}
        {pending && pending.oid === o.id && pending.qid === q.id && <PendingPanel p={pending} />}
      </li>
    );
  };

  const questionCard = (section: HairSection, resolved: HairSection, q: HairQuestion, qi: number) => {
    const self: Drag = { type: "question", section: section.id, qid: q.id };
    const shownOptions = resolved.questions.find((x) => x.id === q.id)?.options ?? q.options;
    const sourceChoices = draft.sections.flatMap((s) => s.questions).filter((x) => x.id !== q.id && !x.optionsFrom);
    const key = `q/${q.id}`;
    return (
      <div
        key={q.id}
        data-testid={`hair-edit-q-${q.id}`}
        draggable={false}
        {...dragProps(self, key)}
        style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.75rem", opacity: q.hidden ? 0.6 : 1 }}
      >
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <span
            className="ho-grip"
            tabIndex={-1}
            draggable
            title="Drag to reorder"
            aria-hidden="true"
            onDragStart={(e) => { setDrag(self); e.dataTransfer.effectAllowed = "move"; }}
            onDragEnd={() => { setDrag(null); setOver(null); }}
          >
            <GripVertical size={18} />
          </span>
          <input className="ho-input" aria-label="Question" style={{ fontWeight: 600, minWidth: "14rem" }} value={q.label} maxLength={80} onChange={(e) => edit(updateQuestion(draft, section.id, q.id, { label: e.target.value }))} />
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: "0.25rem" }}>
            <button type="button" className="ho-btn ho-icon" disabled={qi === 0} aria-label={`Move ${q.label} up`} onClick={() => edit(moveQuestion(draft, section.id, q.id, -1))}><ChevronUp size={16} /></button>
            <button type="button" className="ho-btn ho-icon" disabled={qi === section.questions.length - 1} aria-label={`Move ${q.label} down`} onClick={() => edit(moveQuestion(draft, section.id, q.id, 1))}><ChevronDown size={16} /></button>
            <button type="button" className="ho-btn ho-icon danger" aria-label={`Delete ${q.label}`} onClick={() => void askDelete({ kind: "question", section: section.id, qid: q.id, label: q.label }, shownOptions.length ? shownOptions.map((o) => `${q.id}/${o.id}`) : [`${q.id}/-`])}><Trash2 size={16} /></button>
          </span>
        </div>
        {pending && !pending.oid && pending.qid === q.id && <PendingPanel p={pending} />}

        <div style={{ display: "flex", gap: "0.25rem 1rem", flexWrap: "wrap", alignItems: "center" }}>
          <Toggle label="Choose several" aria={`Choose several: ${q.label}`} on={q.multi === true} onChange={(v) => edit(updateQuestion(draft, section.id, q.id, { multi: v }))} />
          <Toggle label="Required" aria={`Required: ${q.label}`} on={q.required === true} onChange={(v) => edit(updateQuestion(draft, section.id, q.id, { required: v }))} />
          <Toggle label="Hidden" aria={`Hidden: ${q.label}`} on={q.hidden === true} onChange={(v) => edit(updateQuestion(draft, section.id, q.id, { hidden: v }))} />
        </div>

        <div style={{ display: "flex", gap: "0.5rem 1rem", flexWrap: "wrap", alignItems: "center", margin: "0.25rem 0 0.5rem" }}>
          <label style={{ fontSize: "0.82rem", display: "inline-flex", gap: "0.4rem", alignItems: "center" }}>
            Show for
            <select className="ho-input" aria-label={`Show for: ${q.label}`} value={scopeOf(q.showFor)} onChange={(e) => edit(updateQuestion(draft, section.id, q.id, { showFor: kindsOfScope(e.target.value as Scope) ?? [] }))}>
              {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => <option key={s} value={s}>{SCOPE_LABEL[s]}</option>)}
            </select>
          </label>
          {!q.optionsFrom && q.options.length > 0 && (
            <label style={{ fontSize: "0.82rem", display: "inline-flex", gap: "0.4rem", alignItems: "center" }}>
              Pictures
              <select className="ho-input" aria-label={`Picture style: ${q.label}`} value={displayOf(q)} onChange={(e) => edit(setQuestionStyle(draft, section.id, q.id, e.target.value as VisualKind))}>
                {(Object.keys(STYLE_LABEL) as VisualKind[]).map((k) => <option key={k} value={k}>{STYLE_LABEL[k]}</option>)}
              </select>
            </label>
          )}
          <label style={{ fontSize: "0.82rem", display: "inline-flex", gap: "0.4rem", alignItems: "center" }}>
            Options
            <select
              className="ho-input"
              aria-label={`Options source: ${q.label}`}
              value={q.optionsFrom ?? ""}
              onChange={(e) => edit(e.target.value ? updateQuestion(draft, section.id, q.id, { optionsFrom: e.target.value }) : giveOwnOptions(draft, section.id, q.id))}
            >
              <option value="">Its own list</option>
              {sourceChoices.map((x) => <option key={x.id} value={x.id}>Same as "{x.label}"</option>)}
              {q.optionsFrom && !sourceChoices.some((x) => x.id === q.optionsFrom) && <option value={q.optionsFrom}>{q.optionsFrom}</option>}
            </select>
          </label>
        </div>
        <input
          className="ho-input"
          aria-label={`Help text: ${q.label}`}
          placeholder="Help line under the question (optional), e.g. why it is asked"
          style={{ width: "100%", marginBottom: "0.5rem" }}
          maxLength={140}
          value={q.help ?? ""}
          onChange={(e) => edit(updateQuestion(draft, section.id, q.id, { help: e.target.value }))}
        />

        {q.optionsFrom ? (
          <p style={{ fontSize: "0.82rem", color: "var(--admin-muted)", margin: "0 0 0.5rem" }}>
            Uses the same options as "{draft.sections.flatMap((s) => s.questions).find((x) => x.id === q.optionsFrom)?.label ?? q.optionsFrom}". Change them there, once. Choose "Its own list" to keep a separate copy.
          </p>
        ) : null}

        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.25rem" }}>
          {shownOptions.map((o, oi) => optionRow(section, q, o, oi, !!q.optionsFrom))}
        </ul>

        {!q.optionsFrom && (
          <form
            style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}
            onSubmit={(e) => {
              e.preventDefault();
              const k = `${section.id}/${q.id}`;
              edit(addOption(draft, section.id, q.id, newOption[k] ?? ""));
              setNewOption((n) => ({ ...n, [k]: "" }));
            }}
          >
            <input className="ho-input" aria-label={`New option for ${q.label}`} placeholder="New option" maxLength={60} value={newOption[`${section.id}/${q.id}`] ?? ""} onChange={(e) => setNewOption((n) => ({ ...n, [`${section.id}/${q.id}`]: e.target.value }))} />
            <button type="submit" className="ho-btn"><Plus size={14} /> Add option</button>
          </form>
        )}
      </div>
    );
  };

  // ── Preview as a customer ───────────────────────────────────────────────────
  const [pvWidth, setPvWidth] = useState<"phone" | "desktop">("phone");
  const [pvKind, setPvKind] = useState<"colour" | "perm" | "other">("colour");
  const [pvValue, setPvValue] = useState<HairAnswersInput>({});
  const resolvedDraft = useMemo(() => resolveShared(draft), [draft]);

  const previewPanel = () => {
    const kinds: HairServiceKind[] = pvKind === "other" ? [] : [pvKind];
    const parts = resolvedDraft.sections.filter((s) => visibleQuestions(s, kinds).length > 0);
    return (
      <div role="dialog" aria-label="Preview as a customer" data-testid="hair-preview" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <strong>What a customer sees</strong>
          <span style={{ display: "inline-flex", gap: 4 }} role="group" aria-label="Screen size">
            {(["phone", "desktop"] as const).map((w) => (
              <button key={w} type="button" className="ho-btn" aria-pressed={pvWidth === w} style={pvWidth === w ? { background: "var(--ink)", color: "var(--surface)" } : undefined} onClick={() => setPvWidth(w)}>{w === "phone" ? "Phone" : "Desktop"}</button>
            ))}
          </span>
          <span style={{ display: "inline-flex", gap: 4 }} role="group" aria-label="Service type">
            {(["colour", "perm", "other"] as const).map((k) => (
              <button key={k} type="button" className="ho-btn" aria-pressed={pvKind === k} style={pvKind === k ? { background: "var(--ink)", color: "var(--surface)" } : undefined} onClick={() => setPvKind(k)}>{k === "other" ? "Other service" : k === "colour" ? "Colour service" : "Perm service"}</button>
            ))}
          </span>
          <button type="button" className="ho-btn" style={{ marginLeft: "auto" }} onClick={() => setPreview(false)}>Close preview</button>
        </div>
        <div style={{ overflow: "auto", maxHeight: "70vh", background: "var(--paper, var(--surface))", padding: "1rem", borderRadius: 8 }}>
          <div style={{ width: pvWidth === "phone" ? 390 : 560, maxWidth: "100%", margin: "0 auto", background: "var(--surface)", borderRadius: 12, padding: "1.25rem", boxSizing: "border-box" }}>
            {parts.length === 0 && <p>Nothing would be asked for this kind of service.</p>}
            {parts.map((s, i) => (
              <HairStep key={s.id} sections={[s]} kinds={kinds} partIndex={i} partCount={parts.length} value={pvValue} onChange={setPvValue} />
            ))}
          </div>
        </div>
      </div>
    );
  };

  if (loading) return <div style={card}>Loading hair options...</div>;

  return (
    <div style={card} data-testid="hair-options-editor">
      <style>{CSS}</style>
      <div>
        <h3 style={{ margin: 0 }}>Hair options</h3>
        <p style={{ margin: "0.25rem 0 0", color: "var(--admin-muted)", fontSize: "0.85rem" }}>
          The choices customers see in the "Your hair" step (shown for services set to ask about hair). Changes apply to new bookings only.
          <b> Hidden</b> keeps a choice in the list but stops customers choosing it; <b>Delete</b> removes it. Past bookings keep their own wording either way.
        </p>
      </div>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        <span data-testid="hair-call-summary" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
          <Phone size={14} aria-hidden="true" /> {flags === 1 ? "1 answer triggers a call" : `${flags} answers trigger a call`}
        </span>
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="ho-btn" data-testid="hair-undo" disabled={undoStack.length === 0} onClick={undo}><Undo2 size={14} /> Undo</button>
          <button type="button" className="ho-btn" data-testid="hair-preview-open" onClick={() => setPreview((p) => !p)}><Eye size={14} /> Preview as customer</button>
        </span>
      </div>

      {suggestions.length > 0 && (
        <div data-testid="hair-suggestions" style={{ border: "1px dashed var(--border-strong, var(--border))", borderRadius: 8, padding: "0.75rem", display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.85rem" }}>New suggested questions you don't have yet: {suggestions.join(", ")}.</span>
          <button type="button" className="ho-btn" data-testid="hair-add-suggestions" onClick={() => edit(mergeNewSeed(draft).config)}>Add them</button>
        </div>
      )}

      {preview && previewPanel()}

      {draft.sections.map((section) => {
        const isOpen = open.has(section.id);
        const resolved = resolvedDraft.sections.find((s) => s.id === section.id)!;
        const sectionFlags = resolved.questions.reduce((n, q) => n + q.options.filter((o) => o.callFlag && !o.hidden).length, 0);
        return (
          <section key={section.id} data-testid={`hair-edit-${section.id}`} style={{ border: "1px solid var(--border)", borderRadius: 10 }}>
            <button
              type="button"
              data-testid={`hair-section-toggle-${section.id}`}
              aria-expanded={isOpen}
              onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(section.id)) n.delete(section.id); else n.add(section.id); return n; })}
              style={{ display: "flex", width: "100%", alignItems: "center", gap: "0.75rem", padding: "0.85rem 1rem", background: "none", border: "none", cursor: "pointer", font: "inherit", color: "inherit", textAlign: "left" }}
            >
              <ChevronDown size={18} aria-hidden="true" style={{ transform: isOpen ? "none" : "rotate(-90deg)", transition: "transform 0.15s" }} />
              <strong style={{ fontSize: "1rem" }}>{section.title}</strong>
              <span style={{ color: "var(--admin-muted)", fontSize: "0.82rem" }}>
                {section.questions.length} questions{sectionFlags > 0 ? ` · ${sectionFlags} trigger a call` : ""}
              </span>
            </button>
            {isOpen && (
              <div style={{ padding: "0 1rem 1rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                <input className="ho-input" aria-label={`${section.id} section title`} style={{ fontWeight: 600, maxWidth: "20rem" }} value={section.title} maxLength={60} onChange={(e) => edit(renameSection(draft, section.id, e.target.value))} />
                {section.questions.map((q, qi) => questionCard(section, resolved, q, qi))}
                <form
                  style={{ display: "flex", gap: "0.5rem" }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    edit(addQuestion(draft, section.id, newQuestion[section.id] ?? ""));
                    setNewQuestion((n) => ({ ...n, [section.id]: "" }));
                  }}
                >
                  <input className="ho-input" aria-label={`New question for ${section.title}`} placeholder="New question" maxLength={80} value={newQuestion[section.id] ?? ""} onChange={(e) => setNewQuestion((n) => ({ ...n, [section.id]: e.target.value }))} />
                  <button type="submit" className="ho-btn"><Plus size={14} /> Add question</button>
                </form>
              </div>
            )}
          </section>
        );
      })}

      {problem && <p role="alert" style={{ color: "var(--error)", margin: 0, fontSize: "0.85rem" }}>{problem}</p>}

      <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
        <button type="button" className="ho-btn primary" data-testid="hair-save" disabled={!dirty || saving || problem !== null} onClick={() => void save()}>
          {saving ? "Saving..." : "Save hair options"}
        </button>
        <button type="button" className="ho-btn" disabled={!dirty} onClick={() => { setDraft(JSON.parse(saved) as HairConfig); setUndoStack([]); setPending(null); }}>
          Discard changes
        </button>
        <button type="button" className="ho-btn" data-testid="hair-reset" onClick={() => edit(structuredClone(DEFAULT_HAIR_CONFIG))}>
          Reset to the original set
        </button>
      </div>
    </div>
  );
};

export default HairOptionsEditor;
