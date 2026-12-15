// ClientFinder.tsx
// "Find an existing client" in the staff booking form (DEC-086). Search by mobile number (the
// first digits, from 4, in 04XX or +61 form) or by name; pick a match to see their details and
// recent history; press "Add to this appointment" to fill the booking with them. Nothing is
// added until that button. A number with no match is simply typed in the phone box below: the
// client record is created from it when the booking is saved, and the client id is the
// normalised number, so the same number can never become two clients.
//
// Staff-only: it reads the clients collection, which only the owner can (the booking form is
// the owner's). There is no lookup of this kind on the public booking page.

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { db } from "../../../lib/firebase";
import { fetchClientPage } from "../../../lib/clientDirectory";
import { phoneQueryDigits, formatMobile } from "../../../lib/phoneSearch";
import { businessToday } from "../../../lib/businessTime";
import { fmtDate, sinceLabel } from "../../../lib/clientFormat";
import { useClientBookings } from "../../../hooks/useClientData";
import ClientBadges from "../ClientBadges";
import type { Client } from "../../../types";

interface Props {
  onUse: (client: Client) => void;
}

const MIN_DIGITS = 4;
const MIN_NAME = 2;
const DEBOUNCE_MS = 300;

const button: React.CSSProperties = {
  padding: "0.5rem 1rem",
  borderRadius: 6,
  border: "1px solid var(--border-strong)",
  background: "transparent",
  color: "var(--ink)",
  cursor: "pointer",
  fontSize: "var(--text-sm)",
  fontWeight: 500,
};

const Preview = ({ client, onUse, onBack }: { client: Client; onUse: () => void; onBack: () => void }) => {
  const history = useClientBookings(client.id, "owner");
  const today = businessToday();
  const recent = history.rows.filter((b) => b.bookingType === "customer" || b.bookingType === "walkin").slice(0, 5);
  return (
    <div data-testid="client-preview" style={{ border: "1px solid var(--border-strong)", borderRadius: 8, padding: "0.8rem", display: "grid", gap: "0.5rem" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <strong data-testid="client-preview-name">{client.name}</strong>
        <span style={{ color: "var(--ink-muted)", fontSize: "var(--text-sm)" }}>{formatMobile(client.phone)}</span>
        <ClientBadges categories={client.categories} alertCount={client.alerts?.length ?? 0} />
      </div>
      {client.blocked && (
        <strong data-testid="client-preview-blocked" style={{ border: "2px solid var(--ink)", borderRadius: 4, padding: "0.2rem 0.5rem", fontSize: "var(--text-sm)" }}>
          BLOCKED CLIENT - check before booking them in.
        </strong>
      )}
      {(client.alerts?.length ?? 0) > 0 && (
        <div data-testid="client-preview-alerts" style={{ border: "2px solid var(--ink)", borderRadius: 6, padding: "0.5rem 0.65rem", fontSize: "var(--text-sm)" }}>
          <strong>Alert</strong>
          {client.alerts!.map((a) => (
            <p key={a.noteId} style={{ margin: "0.2rem 0 0", whiteSpace: "pre-wrap" }}>
              {a.text}
            </p>
          ))}
        </div>
      )}
      {client.allergies && (
        <p style={{ margin: 0, fontSize: "var(--text-sm)" }}>
          <strong>Allergies:</strong> {client.allergies}
        </p>
      )}
      <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
        {client.totalVisits} visit{client.totalVisits === 1 ? "" : "s"}
        {client.lastVisit ? ` · last seen ${sinceLabel(client.lastVisit, today)}` : ""}
      </p>
      <div data-testid="client-preview-history">
        <p style={{ margin: "0 0 0.25rem", fontSize: "var(--text-xs)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em" }}>Recent history</p>
        {history.loading ? (
          <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>Loading…</p>
        ) : recent.length === 0 ? (
          <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>No visits yet.</p>
        ) : (
          <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 2, fontSize: "var(--text-sm)" }}>
            {recent.map((b) => (
              <li key={b.id}>
                {fmtDate(b.date)} · {b.services?.length ? b.services.map((s) => s.name).join(", ") : b.serviceName}
                {b.stylistId !== "any" && b.stylistName ? ` · ${b.stylistName}` : ""}
                <span style={{ color: "var(--ink-muted)" }}> ({b.status.replace("_", " ")})</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" data-testid="client-use" onClick={onUse} style={{ ...button, background: "var(--accent)", color: "var(--surface)", border: "none", fontWeight: 600 }}>
          Add to this appointment
        </button>
        <button type="button" onClick={onBack} style={button}>
          Back to results
        </button>
        <a href={`/admin/clients/${client.id}`} target="_blank" rel="noreferrer" style={{ fontSize: "var(--text-sm)", color: "var(--ink)", display: "inline-flex", gap: 4, alignItems: "center" }}>
          Open full client page <ExternalLink size={13} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
};

const ClientFinder = ({ onUse }: Props) => {
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  // results are kept with the search they answer, so a stale answer is never shown for a newer search
  const [found, setFound] = useState<{ key: string; items: Client[] | null } | null>(null);
  const [picked, setPicked] = useState<Client | null>(null);
  const request = useRef(0);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(text), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text]);

  const typed = debounced.trim();
  const isPhone = /^[\d\s+()-]+$/.test(typed);
  const digitsOk = isPhone && phoneQueryDigits(typed, MIN_DIGITS) !== "";
  const searchable = isPhone ? digitsOk : typed.length >= MIN_NAME;

  useEffect(() => {
    const id = ++request.current;
    if (!searchable) return;
    fetchClientPage(db, { search: typed, filter: "all", sort: "name", today: businessToday() }, null)
      .then((page) => {
        if (id === request.current) setFound({ key: typed, items: page.items.filter((c) => !c.anonymised).slice(0, 8) });
      })
      .catch(() => {
        if (id === request.current) setFound({ key: typed, items: null });
      });
  }, [typed, searchable]);

  const current = searchable && found?.key === typed ? found : null;
  const results = current?.items ?? null;
  const failed = current !== null && current.items === null;

  return (
    <div data-testid="client-finder" style={{ display: "grid", gap: "0.5rem", marginBottom: "1rem" }}>
      <label style={{ fontWeight: 500, fontSize: "var(--text-base)", color: "var(--ink)" }}>
        Find an existing client
        <span style={{ position: "relative", display: "block", marginTop: "0.25rem" }}>
          <Search size={15} aria-hidden="true" style={{ position: "absolute", left: 10, top: 12, color: "var(--ink-muted)" }} />
          <input
            type="search"
            data-testid="client-finder-input"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPicked(null);
            }}
            placeholder="Mobile number (from 4 digits, 04… or +61…) or name"
            autoComplete="off"
            style={{
              width: "100%",
              padding: "0.65rem 0.65rem 0.65rem 2rem",
              border: "1px solid var(--admin-input-border)",
              borderRadius: 6,
              fontSize: "var(--text-base)",
              boxSizing: "border-box",
            }}
          />
        </span>
      </label>
      {text.trim() !== "" && !searchable && (
        <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--ink-muted)" }}>
          {isPhone ? `Type at least ${MIN_DIGITS} digits of the number.` : `Type at least ${MIN_NAME} letters of the name.`}
        </p>
      )}
      {failed && (
        <p role="alert" style={{ margin: 0, fontSize: "var(--text-sm)" }}>
          Couldn't search clients. Check your connection and try again.
        </p>
      )}
      {picked ? (
        <Preview
          client={picked}
          onBack={() => setPicked(null)}
          onUse={() => {
            onUse(picked);
            setPicked(null);
            setText("");
            setDebounced("");
          }}
        />
      ) : (
        searchable &&
        results && (
          <ul data-testid="client-finder-results" style={{ margin: 0, padding: 0, listStyle: "none", border: "1px solid var(--border)", borderRadius: 6 }}>
            {results.length === 0 ? (
              <li data-testid="client-finder-none" style={{ padding: "0.6rem 0.75rem", fontSize: "var(--text-sm)", color: "var(--ink-muted)" }}>
                No client found. Type their name and mobile number below and they are added as a new client when you save.
              </li>
            ) : (
              results.map((c) => (
                <li key={c.id} style={{ borderTop: "1px solid var(--border)" }}>
                  <button
                    type="button"
                    data-testid="client-finder-result"
                    onClick={() => setPicked(c)}
                    style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "0.55rem 0.75rem", cursor: "pointer", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: "var(--text-sm)", color: "var(--ink)" }}
                  >
                    <strong>{c.name}</strong>
                    <span style={{ color: "var(--ink-muted)" }}>{formatMobile(c.phone)}</span>
                    <ClientBadges categories={c.categories} alertCount={c.alerts?.length ?? 0} />
                  </button>
                </li>
              ))
            )}
          </ul>
        )
      )}
    </div>
  );
};

export default ClientFinder;
