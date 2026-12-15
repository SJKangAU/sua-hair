# Functional Requirements

Each requirement lists the test that verifies it. `TC-nnn` are the browser scenarios in `08-test-scenarios.md` (run by `npm run test:e2e`); `unit` / `rules` / `admin` / `smoke` are the automated suites in `tests/`. Results are in `docs/PILOT_READINESS.md` and `docs/test-runs/`.

## FR-001 — Customer Booking Flow

**Description:** A three-step form allowing customers to book without an account.

**Steps:**

1. **Services** — pick one or more services (grouped by category). Each shows its duration and a price ("from $X" until a stylist is chosen). Totals of active and rest time are summed.
2. **Date & Stylist** — pick a stylist (or "Any Available Stylist", listed in the order the owner set — FR-008), a date from the month calendar and a time. The next available date/time is pre-selected, but a date the customer picks is never overwritten. The time is chosen on a **day grid with a hover preview** (FR-001a). If the whole day is full, the customer is offered the waitlist (FR-010). **Review Booking** opens a summary sheet (services, stylist, date, time, duration, total) → **Confirm & Continue**. With "Any Available Stylist" the prices read **"from $X"** (the lowest tier): the stylist is not known until the request is received.
3. **Your Details** — mobile number (Australian, `^04\d{8}$`), full name (letters and spaces, ≥ 2 characters), email (optional, for confirmation and reminder emails), notes (optional), and a **required privacy consent** tick.
4. **Request Booking** → sends the customer's *choices* (service ids, stylist or "any", date, time, name, phone, email, notes, consent) to the `createBookingRequest` function (FR-018), which validates them, recomputes price, duration and phases from its own records, picks a real stylist for "any", and holds the slot. The **"Request received"** screen shows what the server decided: the **assigned stylist**, the **exact price** and the time held, says plainly that it is **not confirmed yet** and that the salon will confirm within 24 hours, and offers Add-to-Calendar links marked tentative (Google, Apple/Outlook `.ics`). If the time was just taken the customer is sent back to choose another; a blocked client is told to call the salon.
5. A "we have your request" email is sent if an email address was given; the "confirmed" email follows only when the owner approves (FR-012).

**Time blocks (FR-001a):** the chosen date lists every start the scheduling engine offers as buttons grouped into **Morning** and **Afternoon** ("10:00 AM", "10:15 AM"...). A booking can start every 15 minutes (`slotIntervalMinutes: 15`, DEC-024). A time that cannot be booked (clash, too soon, would finish after closing, closed day) is shown greyed out and struck through with the reason, never hidden (TC-008). A start inside another booking's processing gap **is** offered when the new service's hands-on time fits, and a booking's later hands-on blocks must be free too (DEC-027). Choosing a button selects the time and the flow continues as before (request, same validation). Buttons are at least 44 px tall for touch and are real buttons, so they work with the keyboard and screen readers. When nothing is free the customer can join the waitlist.

**Not in the flow:** the form does **not** look the customer up by phone number or greet returning customers. Customer identity is staff-readable only (DEC-014).

**Acceptance criteria:**

- [x] New customer booking is saved as pending with all required fields and consent timestamp (TC-001); the screen says "Request received", never "confirmed", and shows the assigned stylist and the exact price (TC-087)
- [x] "Any Available Stylist" shows "from $X" before sending, then the real stylist and exact price; the stored booking never has stylist `any` (TC-088; `functions` createBookingRequest)
- [x] A previously used phone number is not recognised and nothing is pre-filled — no personal data is returned to an anonymous visitor (TC-002, `security`)
- [x] Service price updates when the stylist's tier changes (TC-005)
- [x] Monday dates are not selectable (TC-003)
- [x] Same-day bookings are blocked after 5pm (TC-004)
- [x] A date the customer chooses is not replaced by the auto-suggested one (TC-001 — failed before fix D6)
- [x] Slots inside another booking's rest period are available if the new service fits (TC-006)
- [x] Booking cannot be submitted without consent (unit/rules: `consentGivenAt` required by the public create rule)
- [x] The day's offered starts are buttons grouped into Morning and Afternoon, every 15 minutes; an unavailable one is greyed out with the reason and cannot be chosen (TC-007, TC-008)
- [x] A start inside another booking's processing gap is offered when the new service's hands-on time fits, and a service with a later hands-on block is offered only where every busy block is free (TC-006, TC-050)
- [x] Choosing a time continues the flow: the request is saved pending and the screen says "Request received" (TC-001, TC-087)

---

## FR-002 — Scheduling Engine

**Description:** Logic to determine slot availability for a stylist on a given date. All business rules are in `src/lib/config.ts`, except opening hours, which are owner-editable (FR-008).

**Rules:**

- Opening hours for a date = a **date override** (closed, or custom open/close) if one exists, otherwise the **weekly schedule**, otherwise the `config.ts` default (10:00–18:00, closed Monday). A stylist's own **working hours** narrow that further.
- Customer slots are generated every 15 minutes (`slotIntervalMinutes`, DEC-024); a service must finish by closing time.
- A booking is an ordered list of **phases** (DEC-026): each is `active` (the stylist is hands-on, so they are busy) or `rest` (the client sits while product sets, so the stylist is free). A service's phases are its default; a booking stores its own copy. A service with no stored phases derives them from `activeTime` / `restTime`, so every existing service and booking behaves as before.
- **Conflict rule (DEC-027):** only **busy** (active) blocks occupy the stylist. A slot is unavailable if any busy block of the new booking overlaps a busy block of an existing booking, or if the point where the stylist returns to a client (the end of a trailing rest phase) falls strictly inside the other booking's busy block. The rule is symmetric: it does not matter which booking was made first.
- **Rest rule (DEC-007, amended by DEC-029):** inside another booking's rest phase the stylist is free, so another client can be booked there if all of that client's busy blocks fit. The new booking's own rest phase may now also run over an existing booking, which the old engine refused. Example: Digital Perm = 60 hands-on + 30 processing + 30 return; a cut booked in the 30-minute gap is fine, but a start whose return block would land on another booking is not offered.
- A stylist can return to the same client for more hands-on time after a gap; that later block stays blocked like any other.
- Minimum notice of 2 hours; same-day bookings stop at 5pm. All of it — "today", "now", the cutoff, the notice, opening hours and the weekday of a date — is judged on **Melbourne's clock** (`src/lib/businessTime.ts`, DEC-034), whatever time zone the visitor's browser or the server is in; the server applies the same rules again when a request arrives (FR-018).
- Cancelled and no-show bookings do not block time; pending, confirmed, arrived, in-service and completed ones do.
- Closed days return no slots.

**Acceptance criteria:**

- [x] No double bookings possible through the customer flow (TC-007; `unit` scheduling suite)
- [x] A stylist is bookable during another booking's rest period if the service fits, and not if it does not (TC-006: a 20-minute Beard Trim fits a 30-minute rest window; a 45-minute Men's Cut does not)
- [x] A three-phase service (hands-on, processing, hands-on) is offered only where every busy block is free, and the gap can hold another client (TC-050, TC-051; `unit` bookingPhases suite)
- [x] The owner can change the length of every phase of one booking, at creation and afterwards, in 15-minute steps; later phases move with a change and the new end time is shown live (TC-052, TC-057)
- [x] Every phase change re-checks all busy blocks inside a transaction; a refusal names the clashing booking and time and offers to move the return to the next free time (TC-053, TC-054)
- [x] Hands-on phases are at least 15 minutes, processing may be 0, a booking must end before closing, and the stored price never changes (TC-055)
- [x] The owner edits a service's default phases in Manage; existing bookings are unchanged (TC-056)
- [x] The `slotBlocks` projection carries busy segments only and no personal data (TC-058)
- [x] Unavailable slots are shown greyed out, not hidden (TC-008)
- [x] A stale async response cannot overwrite the UI (cancellation flags in `useBookingAvailability`)
- [x] A closed date override makes that date unselectable (TC-036)

---

## FR-003 — Admin Timeline (Today)

**Description:** A grid showing all active stylists' columns for a selected date, live.

**Requirements:**

- One column per active stylist working that day, driven by Firestore (not hardcoded)
- The grid follows **the salon's opening hours for that date** (override → weekly schedule), stretching in whole hours so a booking outside the hours is never hidden; unavailable time (outside a stylist's own working hours, a closed day, the past) has a muted fill
- Current-time line, updated live
- Booking blocks show customer, service and status; pending is dashed; cancelled / no-show appear as faint "ghost" blocks that can be hidden ("Hide cancelled & no-shows"); breaks have their own treatment
- **A booking with phases (FR-002) is drawn in parts**: a solid block for each hands-on phase, a hatched band for each processing gap labelled e.g. "Processing 30 · back 12:30" (or the live countdown while it runs), and the hands-on block after a gap marked "Return". All parts open the same booking, except that pointing into the gap books another client (below)
- **Empty time has no buttons, labels or dashed borders**, only faint hour and half-hour lines
- **Create by pointing (DEC-030).** Pointing at empty time in a stylist's column highlights a 30-minute block snapped to 15 minutes, labelled with its range ("11:15 – 11:45 am"). There is no highlight over a booking, a break, a return block, unavailable time, or where 30 minutes would not fit. Pressing and dragging up or down in the same column sets the length (live label with range and length, "11:15 am – 12:15 pm, 1h"), clamped at the next conflicting busy block or break; releasing opens the create form (Walk-in / Block Time) pre-filled with stylist, start and length. A plain click makes the 30-minute block. Escape cancels; the grid edge-scrolls while dragging. Starting a drag on a booking moves that booking instead. A block may sit inside another booking's processing gap (and is then offered only services whose hands-on time fits), but never on a hands-on block or a return. The past (before the current quarter hour today) and times outside the stylist's hours are refused
- **Touch:** a long press (about 300 ms) starts the drag so scrolling still works; a short tap previews the 30-minute block with a Create button. **Keyboard:** the timeline is focusable; arrow up / down move the highlight 15 minutes, left / right change stylist, Shift + up / down change its length, Enter opens the form, Escape cancels; the position is announced (aria-live) and the focus ring is visible. Reduced motion removes the highlight's transition
- The create form has **Client returns after processing**: it adds (or removes) the hands-on phase after the gap, and the owner sets the hands-on, processing and return lengths in 15-minute steps. Choosing a service pre-fills that service's phases, which the owner can still change. The save re-checks every busy block inside the transaction that writes the booking and its `slotBlocks` document, so two people cannot create overlapping bookings
- Clicking a booking opens a **quick-action popover** (status actions, Cancel / Restore, View details); **View details** opens the full booking drawer (FR-016)
- A booking can be **dragged** to another time or stylist; the **bottom edge of each phase** can be dragged (15-minute steps; later phases move along). Both are conflict-checked (FR-013), a phase cannot be dragged into another client's hands-on time or past closing (same messages as the booking panel), and offer Undo
- Day navigation: previous/next, **Today**, jump-to-date, and `?date=` in the URL; Ctrl K searches clients and bookings
- Phones get an agenda list instead of the grid

**Acceptance criteria:**

- [x] Renders every active stylist and the day's bookings, with the current-time line (TC-009)
- [x] Next day shows that day's bookings (TC-010)
- [x] Clicking a booking opens its actions, not the create form; View details opens the booking (TC-011)
- [x] Pointing at and clicking empty time opens the create form pre-filled; there are no Open slot buttons (TC-012, TC-060, TC-061, TC-065)
- [x] Dragging sets the length in 15-minute steps, stops at the next booking or break, can go up as well as down, and Escape cancels (TC-062, TC-063, TC-064, TC-066)
- [x] The past and times outside the stylist's hours cannot be booked (TC-067; `unit` timelineCreate)
- [x] A booking with a processing gap is drawn solid / hatched / solid; another client can be booked in the gap and the return stays reserved (TC-068, TC-069, TC-070)
- [x] Dragging the edge of a phase changes it, and a conflicting change is refused with the booking panel's message (TC-071; `unit` phaseResize)
- [x] A conflicting save is rejected when it is made (TC-072; `admin` suite)
- [x] The create form adds processing and return phases, pre-filled from the chosen service (TC-077)
- [x] Touch long-press, tap-then-Create and the keyboard cursor all work (TC-073 to TC-075); reduced motion is respected (TC-076)
- [x] The grid uses the date's configured hours (Playwright "D3"; `unit` adminLifecycle, timelineLayout)
- [x] Cancelled bookings can be shown and restored (Playwright "D2")

---

## FR-004 — Bookings Tab

**Description:** Full searchable, filterable list of all bookings.

**Requirements:**

- Search by customer name or phone (300 ms debounce)
- Filter by stylist, date range, status (all seven statuses including Cancelled) and "flagged only"
- **Upcoming first:** grouped by day (Today, Tomorrow, then dates, soonest first); past days are hidden until "Show past bookings" is pressed, or a search / date filter is used, and then follow in newest-first order
- Per-booking status actions: Confirm, Arrived, Start service, No-show, Cancel, **Restore** (cancelled / no-show), Flag
- Bulk confirm and bulk cancel for selected bookings — **one summary toast** ("3 bookings confirmed"), one Undo for a bulk cancel
- Export CSV of every booking matching the filters (including past ones the list hides): Date, Time, Customer Name, Phone, Stylist, Service, Price, Duration, Status, Type, Notes
- Type badge (Customer / Walk-in / Break / Training); daily and weekly stat tiles

**Acceptance criteria:**

- [x] Search by name and by phone filters the list (TC-016, TC-017)
- [x] Stylist filter (TC-018); filters combine
- [x] Upcoming bookings appear before past ones, soonest first (Playwright "D4"; `unit` createBooking)
- [x] Bulk confirm confirms the selected pending bookings with one toast (TC-019)
- [x] CSV downloads with all columns (TC-020)

---

## FR-005 — Clients Tab

**Description:** CRM-style client search and profile view.

**Requirements:**

- Search by name (prefix, case-insensitive) or mobile number; minimum 2 characters
- Profile: name, phone, visits, total spend, first/last visit, favourite stylist
- Visits and spend count only bookings that count as revenue (confirmed → completed); pending, cancelled and no-show do not
- Expandable history, newest first; **Book again** pre-fills the create form; **Delete customer data** (FR-014)

**Acceptance criteria:**

- [x] Name search finds the client with the right visit count and spend (TC-021 — failed before fix D8)
- [x] History is newest first (TC-022)
- [x] Book again pre-fills name and phone (TC-023)
- [x] A cancelled booking is not counted in spend (TC-024)

---

## FR-006 — Training Tab

**Description:** Create and track after-hours training sessions.

**Requirements:**

- Trainer must have `isTrainer: true`; trainee is any other active stylist
- Start times are after-hours only (before 10am or after 6pm)
- Saved as bookings with `bookingType: 'training'`, auto-confirmed, through the same conflict-checked write as other admin bookings (FR-013)
- List split into Upcoming and Past Sessions
- Training sessions do not appear on the customer-facing timeline

**Acceptance criteria:**

- [x] Session appears under Upcoming with a toast (TC-025)
- [x] Shown on the Today timeline of its day (the stylist is busy then); the grid stretches in whole hours to include it (TC-026). Not on the customer-facing page
- [x] A session dated in the past appears under Past Sessions (TC-027)
- [x] A second session overlapping the trainer's is refused (`admin` suite)

---

## FR-007 — Analytics Tab (owner only)

**Description:** Revenue and performance metrics.

**Requirements:**

- Computed from the full booking history, not the 90-day working window
- Counts only revenue statuses (confirmed, arrived, in service, completed); excludes pending, cancelled, no-show, breaks and training
- Summary stats, weekly revenue chart (last 12 weeks), revenue by stylist
- Not rendered, or even queried, for a non-owner; opening `/admin/analytics` directly stays on Analytics once the role has loaded

**Acceptance criteria:**

- [x] Deep link / refresh stays on Analytics (Playwright "D7")
- [ ] Figures are not independently re-verified against a hand count (pilot task)

---

## FR-008 — Manage Tab

**Description:** Add, edit, deactivate and reactivate stylists and services, and set hours, without code.

**Stylists:** add (name, role, level, Instagram, trainer flag), edit, deactivate (hides from booking, keeps history; asks to confirm), reactivate. **Reorder (owner only):** drag a row by its handle, or use Move up / Move down (for keyboard and phones), to set the order stylists appear in on the customer booking page and the admin timeline. The order is saved as `stylists/{id}.order`; only `order` is written; the change is optimistic and rolls back with an error toast if saving fails. A stylist with no saved `order` (existing data, or added later) follows the ordered ones in the previous order, so nothing breaks before the owner reorders. Only the owner's account can write `order` (Firestore rules).
**Services:** add (name, category, active time, rest time, three-tier price), edit, deactivate / reactivate, reorder (arrows set the order customers see). A price change keeps the previous price in `priceHistory`.
**Opening hours (owner):** weekly schedule per day, and date overrides (closed, or custom hours).
**Stylist working hours:** per stylist per weekday.
**Owner notifications (owner):** switch on an email for every new online booking and set the address (stored privately, FR-012).

**Acceptance criteria:**

- [x] A new stylist appears in the roster and the booking form (TC-028)
- [x] A deactivated stylist disappears from the booking form; their bookings remain (TC-029); reactivation restores them (TC-030)
- [x] A price change is reflected in the booking form and the old price is logged with a timestamp (TC-031)
- [x] A deactivated service leaves the booking form (TC-032)
- [x] A closed date override makes the date unbookable (TC-036)
- [x] Reordering stylists persists after reload and shows on the booking page and the timeline (TC-045); drag, buttons and keyboard all work (TC-046); a failed save is rolled back with an error toast (TC-047); missing `order` falls back (TC-048; `unit` stylistOrder); only the owner can write `order` (`rules`)

---

## FR-009 — Approvals

**Description:** Online requests are created `pending` — "request received", not confirmed (DEC-038). The owner reviews them; only approval confirms.

**Requirements:**

- **Approvals** page and the Today right rail list pending bookings, oldest first
- **Approve** → confirmed (the `approveBooking` command re-checks the slot under the stylist-day lock and **refuses with a clear message if it no longer fits**); **Decline** → cancelled (`declineBooking`, with Undo)
- **Suggest time** opens the owner's own messaging app with a text proposing the nearest free time for the same stylist. Nothing is sent by the platform.
- Walk-ins, breaks and training are created already confirmed
- A pending request already holds its slot (other customers cannot book it), for **24 hours**. After that it is released automatically (the slot opens, the customer is emailed that it was not confirmed) unless the owner approved it; the owner can approve or decline any time before then (DEC-036)
- A booking stored with stylist "any" (made before the server assigned stylists) shows **Needs stylist** and an assign control instead of Approve (FR-018)

**Acceptance criteria:**

- [x] Approving turns a pending booking confirmed and mirrors the status to `slotBlocks` (TC-015, TC-089, SMOKE; `functions` ownerCommands)
- [x] Approving a request whose slot has since been taken is refused with a message naming the clash, and nothing changes (TC-092; `functions`)
- [x] A request not approved within 24 hours is released, booking and slotBlocks together; an approved one is left alone (`functions`)
- [x] A legacy "any" booking shows "Needs stylist"; assigning one is conflict-checked and re-priced, then it can be approved (TC-091; `functions`)

---

## FR-010 — Waitlist

**Description:** When a stylist's day has no free time, the customer can ask to be told when something opens.

- Customer enters name and mobile number; the entry stores the requested date and, if they chose one, the stylist (no stylist field when they have no preference). It is created by the `joinWaitlist` function: validated, rate limited (5 per phone a day, 20 per address an hour), one entry per phone and date, refused for a blocked client, and it raises the owner's notification
- Owner sees entries on the Bookings page (status pending / contacted / resolved) and in the Today rail, and can **Offer slot** (opens the owner's own messaging app with the text filled in)

**Acceptance criteria:**

- [x] A client joins the waitlist for a full day and the owner sees the entry (TC-034)

---

## FR-011 — In-app notifications

**Description:** A bell with an unread count for the owner and for each stylist.

- A new online request writes a notification for the owner and for the assigned stylist (written by `createBookingRequest`; an expired request and a waitlist entry notify the owner); a walk-in's are written by the owner's own screen. Customers cannot create notifications. A stylist sees only their own
- Clicking a notification opens that booking on its date
- Mark read / mark all read; the 30 most recent are shown

**Acceptance criteria:**

- [x] A new online booking raises the owner's badge live and the notification opens the booking (TC-035)

---

## FR-012 — Email (Cloud Functions + Resend)

**Description:** Transactional emails sent by Cloud Functions. **Built and unit-tested (templates) but not exercised end to end and not deployed as of this document — see PILOT_READINESS.md.**

- **Request received** — when an online request is created and has an email address: "we have your request", explicitly *not* a confirmation (DEC-038)
- **Confirmed** — only when the owner **approves** (pending → confirmed; `onBookingUpdated`), or for a booking created already confirmed
- **Not confirmed** — when a request is declined or lapses after 24 hours: the time is no longer held
- **Reminder** — hourly scheduler emails customers whose **confirmed** appointment starts 24–25 hours away, once (`reminderSentAt`); a request still awaiting approval is not an appointment
- **Owner notification** — if the owner has switched it on (Manage), an email for each new online request; address stored in `privateSettings/notifications` (owner-only), never in the world-readable `salonSettings`
- Each send uses an idempotency key (`received-`, `confirmed-`, `notconfirmed-<bookingId>`), so a repeated trigger cannot send twice; the Functions emulator logs "email not sent" instead of sending
- Requires the `RESEND_API_KEY` secret, the `EMAIL_FROM` parameter (a domain verified with Resend), and a Firebase plan that allows Cloud Functions

**Acceptance criteria:**

- [x] Email templates render the right content; "received" never says confirmed; the right email for each status change (`unit` emailTemplates, emailEvents)
- [ ] Delivery to a real inbox — **not tested** (TC-037)

---

## FR-013 — Admin write safety (no overwrites, no double bookings)

**Description:** Every admin action that takes or retakes a slot is checked and written safely.

- **Unique IDs:** bookings always get auto-generated document IDs; the readable reference lives in `bookingRef`. Two bookings can never overwrite each other.
- **Conflict check:** a walk-in, break, training session, restore of a cancelled / no-show booking, or reschedule is checked with the same rest-aware rules as the customer flow. A clash is refused with a message naming the clashing booking and its time range, and nothing is written.
- **No admin race:** these writes run in a Firestore transaction that reads and bumps `stylistDayLocks/{date}_{stylistId}` before committing, so two admins saving the same slot at once cannot both succeed.
- A new booking, its `slotBlocks` projection and its customer record commit together or not at all.
- **Online requests take the same lock** (FR-018): `createBookingRequest` runs on the Admin SDK in a transaction that reads and bumps the same `stylistDayLocks` document, so a customer's request and an admin walk-in for one slot cannot both succeed (this was the "known limit" in earlier versions).

**Acceptance criteria:**

- [x] Overlapping walk-in blocked, nothing written (TC-033; `admin` suite)
- [x] Walk-in inside a rest window allowed (TC-033b; `admin`)
- [x] Overlapping break blocked (TC-033c; `admin`)
- [x] Document IDs are unique; reusing a freed slot creates a new document (`admin`)
- [x] Two admins saving the same slot simultaneously: exactly one booking (Playwright "D1"; `admin` — failed 4/4 before the transaction)
- [x] Restore is refused if the slot was taken; two restores or a restore and a walk-in racing: one wins (`admin`; Playwright "D2")
- [x] Reschedule into an occupied slot is refused (`admin`)
- [x] An owner walk-in written from the browser SDK and an online request for the same slot, started together: exactly one wins, twelve rounds in a row (`functions` ownerCommands)

---

## FR-014 — Privacy and data protection

- **Consent:** the booking form requires a privacy consent tick; the time is stored (`consentGivenAt`)
- **Public data exposure:** anonymous visitors can read reference data (stylists, services, hours) and the PII-free `slotBlocks` projection (stylist, date, time, durations, busy blocks, status only) — and nothing else; they cannot write anything (requests, waitlist and notifications go through functions). Customer identity and the blocked flag (`customerLookups`) are owner-only.
- **Roles:** owner / stylist / unprovisioned / anonymous (FR-019); finance (Analytics) and owner settings are owner-only
- **Erasure:** the owner can delete a customer's data by phone number — all their bookings are anonymised (name, phone, email, notes removed; service, price, date, status kept) and their visit record deleted
- Privacy Policy and Terms of Service pages are linked from the footer
- **Imported client data** (FR-017) stays in Firestore only. The Fresha export is never committed (`exports/`, `*.csv` and `*.xlsx` are ignored; only two synthetic fixtures with fake people are allowed), is read in the owner's browser and never uploaded, and the local file should be deleted once the import is done. Names, numbers and emails never appear in logs, toasts, error reports or test output

**Acceptance criteria:**

- [x] Rules permission matrix for every collection under all four roles, and PII-leak evidence (`rules`, `security`; see test-runs)
- [x] An anonymous visitor cannot write bookings, slotBlocks, waitlist, notifications or client records (`rules`; `npm run test:lockdown`; `scripts/verify-lockdown.mjs` against the live project)
- [ ] Erasure function not exercised in this pass (needs the Functions emulator)

---

## FR-015 — Stylist schedule

A stylist signs in (separate login page) and sees a **read-only** schedule of their own bookings for a chosen day, plus their notification bell. A stylist account cannot open the owner dashboard. In the rules a stylist can read only **their own stylist's** bookings and notifications, and may only move their own booking along its day (arrived, in service, completed, no-show) or add a note — never approve, cancel, move, re-price, create or delete (FR-019).

**Acceptance criteria:**

- [x] A stylist sees only their own bookings; another stylist's are not readable (TC-097; `rules` roles)

---

## FR-016 — Booking lifecycle and booking detail

**Statuses:** `pending → confirmed → arrived → in_service → completed`, plus `no_show` and `cancelled`. Cancelled and no-show free the slot; everything else holds it. A cancelled / no-show booking can be **restored** to the status it had (the `restoreBooking` command re-checks the slot, FR-013 / FR-018). Cancel and no-show offer an **Undo** toast. Approve, decline, cancel and restore are server commands; arrived, in service, completed and no-show are direct writes.

**Booking drawer** (`?booking=<id>` opens it from anywhere): status progress, edit apply / processing lengths (15-minute steps, conflict-checked), **Reschedule** (date, time, stylist — price follows the new stylist's tier), notes, flag for owner follow-up, and a history log of changes.

**Acceptance criteria:**

- [x] Cancel from the timeline shows Undo, and Undo restores the booking (Playwright "D2" — failed before fix D2b)
- [x] Restore is refused when the slot has been taken (Playwright "D2"; `admin`)
- [x] Status patch / restore-status logic (`unit` adminLifecycle, bookingStatus)

---

## FR-017 — Import clients from Fresha (owner only)

**Description:** The owner can load a Fresha **client list** export (.csv or .xlsx) so existing clients are recognised as returning clients when their number is entered. The export contains clients only (no appointments, services, staff or prices), so what is imported is each client's **name and mobile number**: `customerLookups/{04xxxxxxxx}` = `{ name, lastVisit: "", visitCount: 0 }` (exactly the three fields the public booking rule allows, DEC-032). Location: Manage → Import clients.

**Requirements:**

- **Owner only.** The section is not shown to stylist accounts; its ledger (`importBatches`) is owner-only in `firestore.rules`
- **Read in the browser.** The file is parsed in the page (papaparse for csv, read-excel-file for xlsx, loaded on demand), size-limited (10 MB, 20,000 rows; lowered from 50,000, DEC-042) and never uploaded
- **Dry run first.** Counts of rows, new clients, clients already in the app (left exactly as they are, except that a blocked one gets the flag), skipped rows, clients merged because they share a number, and **blocked clients with a clear warning**; what the import leaves out (emails, landlines, genders, birth dates, staff alerts); a downloadable error report with **row numbers and reasons only**. Nothing is written until the owner confirms
- **Normalising.** `61 4xx xxx xxx` and `04xx xxx xxx` become `04xxxxxxxx` (`^04\d{8}$`); anything else (missing, landline, overseas) is skipped and reported, never guessed. Names are trimmed and space-collapsed (Full Name, else First + Last) and may be in any script. Two clients sharing a number become one record with the most recently added name
- **Existing clients are never overwritten.** A number that already has a record (real visit history) is left alone, even if it was created while the import was running — the only change is the blocked flag on one Fresha has blocked
- **Idempotent.** The number is the record ID, so importing the same file again (as csv or xlsx) adds nobody
- **Batches.** Written in transactions of 400 clients plus one ledger entry (under Firestore's 500-write limit); a stopped import leaves a ledger of exactly what was written
- **Rollback.** "Roll back" removes only the clients that import created, and only while their record is still as imported; a client who has booked since is kept and counted. It also **removes the blocked flag the import set** (from a kept or an existing record) and never one that was there before. The ledger keeps no phone numbers once handled
- **Recognition.** Entering an imported client's number in the walk-in form fills their name and shows "Returning client" (with the visit count once they have booked through the app)
- **Blocked clients are imported as blocked** (DEC-039, FR-020): the one extra field, `blocked: true`
- **Not imported (no home in the app, DEC-032):** email, telephone, gender, birth date, address, marketing flags, referral source, Staff alert (may hold personal notes), Block Reason, Fresha's client ID and "Added" date
- Imported clients do **not** appear in the Clients page or Today search, which are built from bookings; they appear there after their first booking

**Acceptance criteria:**

- [x] csv and xlsx parse to the same plan; phone, name, duplicate and invalid-row rules (`unit` clientImport, clientImportFile)
- [x] Dry run counts, the blocked count and warning, error report with row numbers only, nothing written before confirming (TC-079)
- [x] Import writes name + phone only, existing client untouched (TC-080; `admin` clientImport)
- [x] Imported client shows "Returning client" in the walk-in form (TC-081)
- [x] Re-import adds nobody (TC-082; `admin`), xlsx matches csv (TC-083)
- [x] Rollback removes only that import's clients and keeps one who has booked since (TC-084; `admin`)
- [x] A wrong file is refused (TC-085); a stylist never sees the section (TC-078); the ledger is owner-only (`rules`, `admin`)
- [x] 1,250 clients import in batches of 400; an imported record still accepts the booking function's merge (`admin`, `functions`)

---

## FR-018 — Booking commands (server-side, authoritative)

**Description:** Everything that creates or changes the standing of an online booking happens in a Cloud Function, never in the browser (DEC-035). The browser sends choices; the server decides. Logic: `functions/src/bookingCommands.ts` (tested against the Firestore emulator), callables in `functions/src/index.ts`, browser client `src/lib/bookingApi.ts`.

**`createBookingRequest`** (public, rate limited, App Check when enabled):

- **Validates every input again:** phone `^04\d{8}$`, name 2–100 letters, optional email, notes ≤ 500, consent required, 1–6 distinct service ids, a stylist id or "any", a real calendar date and a 12-hour time; refuses with a message fit to show
- **Services and stylist must exist and be active.** Price, duration and phases are **recomputed from the service and stylist records**; a price, phases, totals, names or status in the request are never read
- **Business rules on Melbourne time:** not in the past, within 365 days, not today after 5 pm, at least 2 hours' notice, not a closed day or date override, inside the stylist's working hours, finishing by closing time, on the 15-minute grid
- **Blocked client** → "Please call the salon to book" (FR-020); **more than 2 pending requests** for the phone → refused; **rate limits** per phone and per address
- **"Any Available Stylist"** → a real stylist among those free for **all** busy segments; ties → fewest bookings that day → lowest `order`; price from that stylist's tier; `any` is never stored (DEC-037). No stylist free → "that time was just taken", nothing written
- **Re-runs the shared conflict check inside a transaction** that reads and bumps `stylistDayLocks/{date}_{stylistId}` (the same lock the owner's browser writes use), then writes the booking, its `slotBlocks`, the visit record and the notifications **together**
- Returns request received, the assigned stylist, the exact price per service and in total, and when the hold ends. A retry with the same `requestId` returns the same booking

**Owner commands** (`approveBooking`, `declineBooking`, `cancelBooking`, `restoreBooking`, `assignStylist`): require the owner (checked against `users/{uid}`); each runs in the locked transaction, **re-checks the slot where it claims one** (approve, restore, assign) and refuses with a clear message naming the clash if it no longer fits; updates the booking and `slotBlocks` together; appends a history line.

**`releaseExpiredRequests`** (every 15 minutes): cancels pending requests whose 24-hour hold has run out (booking and `slotBlocks` together), leaves approved ones alone, notifies the owner.

**`joinWaitlist`**: FR-010.

**App Check:** reCAPTCHA v3 is wired in the browser when `VITE_RECAPTCHA_SITE_KEY` is set; the callables require it only when `ENFORCE_APP_CHECK=true`. Console steps: `DEPLOYMENT.md`.

**Acceptance criteria** (`functions` = `tests/functions`, emulator-backed):

- [x] Every bad input is refused and nothing is written: bad phone, name, email, notes, consent, services, stylist, date, time, past, too far, Monday, closure, outside hours, off-grid, notice, cutoff (`functions`)
- [x] The server recomputes price and phases; a submitted price, phases, stylist name/level or status has no effect (`functions`)
- [x] "Any" picks correctly (fewest that day, then order, all busy segments free, return phases respected) and fails cleanly when nobody is free (`functions`)
- [x] Two, eight or seven simultaneous requests for one slot create exactly the right number of bookings (one; one; five on five stylists); overlapping simultaneous requests: one (`functions`; TC-090 in the browser)
- [x] A request colliding with an existing admin booking is refused (`functions`); an owner walk-in racing a request: exactly one wins (`functions`)
- [x] Approve, restore and assign re-check the slot; decline frees it; two simultaneous approvals confirm once (`functions`)
- [x] The pending limit holds under concurrency; only pending counts (`functions`; TC-094)
- [x] Expiry releases booking and slotBlocks, frees the slot, leaves approved and legacy no-hold bookings alone (`functions`)
- [x] Rate limits per phone and per address; counters hold no phone or address (`functions`)
- [x] The booking/owner callables are reachable from the browser through the Functions emulator (TC-087 to TC-094)

---

## FR-019 — Roles and access

**Description:** Who may do what is enforced by `firestore.rules`, from custom claims on the sign-in token (DEC-033).

| Role | How it is known | Can |
| ---- | --------------- | --- |
| **Owner** | claim `role: owner` | everything: services, prices, stylists, settings and hours, imports, deleting bookings, roles |
| **Stylist** | claim `role: stylist` + `stylistId` (+ `clientsAll` / `clientStylists` when the owner has widened whose clients they may open, FR-025) | read and update **only their own stylist's** bookings (day-of status and notes), read and mark read their own notifications, read public data. No deletes, no settings, prices, stylist or client lists |
| **Unprovisioned** | signed in, no claim | nothing beyond what an anonymous visitor can do |
| **Anonymous** | not signed in | read stylists, services, hours and `slotBlocks`; call the public functions |

- Roles are granted only by the Admin SDK: `functions/scripts/provision-roles.ts` (grant, verify, list, revoke, rollback) and the owner-only `setUserRole` function. The script refuses to remove the last owner or let an owner demote themself; `verify` is the lock-out check run **before** the rules are deployed
- A new claim reaches the browser on its next token refresh; the app forces one when it finds no role. Removing a role also revokes refresh tokens; rules honour the old claim until the token expires (up to an hour), functions stop honouring it at once
- The admin routes require the owner role, the stylist route the stylist role; a signed-in account with no role sees an explicit "No access yet" screen

**Acceptance criteria:**

- [x] For every collection, owner / stylist / unprovisioned / anonymous behave as in the table (`rules` roles.test.ts)
- [x] A stylist cannot edit services, prices, stylists, settings or hours, delete anything, or touch another stylist's booking (`rules`)
- [x] An unprovisioned account has no access to any collection (`rules`)
- [x] Provisioning sets claim and record together, verifies, protects the last owner, and can be rolled back (`functions` roles)
- [x] A stylist account is sent to its own area and never sees Manage (TC-078)

---

## FR-020 — Blocked clients

**Description:** A client Fresha has Blocked cannot book online (DEC-039).

- The client import stores `blocked: true` on their `customerLookups` record (owner-only readable), also on an existing record, and counts them with a warning in the dry run (FR-017)
- `createBookingRequest` and `joinWaitlist` refuse them with the generic **"Please call the salon to book"**; nothing is written, no notification is raised, the flag is untouched
- The walk-in form shows **BLOCKED CLIENT** instead of "Returning client" and does not pre-fill their name; the owner decides
- Rolling the import back removes the flag it set (and no other)

**Acceptance criteria:**

- [x] Blocked parsing (Yes in any case), shared numbers, unusable rows, dry-run counts (`unit` clientImport)
- [x] Flag stored on new and existing records; ledger records it; rollback removes exactly it; idempotent (`admin` clientImport)
- [x] A blocked client's request and waitlist entry are refused with the generic message (`functions`; TC-093, TC-095)
- [x] Import → blocked client refused → rollback → can book (TC-095); walk-in warning (TC-096)

---

## FR-021 — Client directory

**Description:** The owner can find ANY client and see who needs attention, without loading every client or every booking. A stylist can find their own clients. Location: Clients (owner), My clients (stylist). Decisions: DEC-044, DEC-046, DEC-047.

**Requirements:**

- **Search** (300 ms after typing stops, 2 characters minimum): by a **word of the name** ("lee" finds "Jade Lee"), by the **start of the name**, or by the **start of the mobile number** (any way it is written: `0412`, `61 412`, `+61412`). Accents are ignored. Results come 25 at a time with **Show more**
- **List:** name, mobile, last visit, next booking, visits, spend (owner only), tags and a **Blocked** badge. Sorted by **last visit** (default), name, visits or spend. A table on a wide screen, cards on a phone
- **Filters** (owner): **lapsed** (visited before, none in 90 days; the number of days is configurable in `src/lib/clients.ts`), **new** (added in the last 30 days), **blocked**, **has a booking**, **has no-shows**. A filter has its own order (the index each one needs); with a typed search the filters apply to the results
- **States:** loading, an error with Try again, and "No clients yet / No clients match" with what to do. Keyboard accessible (every row is a button; the filter chips and sort are labelled)
- **Stylist:** the same list for **their own clients only** (clients who have a booking with them): name, mobile, tags. No spend, no filters. A stylist's search is by name start or number; a whole-word search is not available to them (Firestore cannot combine two array queries)
- The Today page's search sends the owner here with the search filled in (`/admin/clients?q=`)

**Acceptance criteria:**

- [x] Search by name word, name start and number; under 2 characters is not a search (TC-098, TC-099; `unit` clients)
- [x] Filters and sorts (TC-105); paging of the list and of a search (TC-106)
- [x] A stylist sees only their own clients and no spend (TC-107; `rules` clientsRules)
- [x] Never loads all clients or all bookings: 25 per query with a cursor (`unit` and the code in `src/lib/clientDirectory.ts`)

---

## FR-022 — Client page, notes and housekeeping

**Description:** Everything staff need about one person. Route `/admin/clients/:clientId`, also as a drawer from the list; stylists have `/stylist/clients/:clientId`. Decisions: DEC-044, DEC-047, DEC-048.

**Requirements:**

- **Header:** name, mobile, email, client since, tags, **Blocked** badge (with the private reason, owner only), other names seen (aliases), and **Book again** (opens the create-booking form with the client filled in)
- **Key numbers (owner):** visits, total spend, average spend, first and last visit, next appointment, average days between visits, favourite stylist and services, cancellations, no-shows. A visit is a customer or walk-in booking that has happened (completed, arrived, in service, or confirmed and dated today or earlier); spend is the price of visits only, so cancelled, pending, future bookings, breaks and training never count
- **Booking history:** upcoming then past, newest first: date, time, services, stylist, price, status and source (online or walk-in), 25 at a time, **only this client's bookings** (an indexed query). A row opens the booking. A stylist sees only their own bookings with the client
- **Notes:** pinned first, then newest, each with its author and date; add, pin and unpin; delete: the owner any note, a stylist only their own. Notes are never edited (append-only)
- **Housekeeping (owner):** edit name, email and tags (a name set by hand is kept even if a later booking spells it differently); **block / unblock** with a private reason; **merge** a duplicate (choose which record to keep; bookings and notes move over, the other name becomes an alias, tags carry over, **blocked wins**); **export** everything held about the client as JSON (for a privacy request); **anonymise** (see below); **recalculate figures**
- **Anonymise** removes the name, mobile, email and notes. The bookings stay for the accounts, with price, date, status and services but no longer linked to a person (`clientId` becomes a "deleted-..." id). The dialog shows how many bookings are affected and needs a tick; it cannot be undone
- **Audit trail (owner):** who did what and when for edit, block, unblock, merge, anonymise and export
- A stylist sees none of: total spend or the key numbers, other stylists' bookings, the blocked reason, housekeeping, Book again

**Acceptance criteria:**

- [x] History, last visit and key numbers, in a drawer and on the full page (TC-100; TC-021 to TC-024 on the same data)
- [x] Notes: add, pin, authors, delete (TC-101)
- [x] Block shows a badge and an audit entry, and the booking command refuses the client (TC-102)
- [x] Merge moves bookings and keeps an alias (TC-103; `functions` clients); anonymise keeps the bookings (TC-104; `functions` clients)
- [x] Export records an audit entry (`functions` clients); the stylist's view has no spend, housekeeping or reason (TC-107; `rules`)

---

## FR-023 — Client records and the figures on them

**Description:** `clients/{phone}` exists for every person with a valid mobile number who has booked or been imported, and its figures always follow their bookings. Decisions: DEC-044, DEC-045, DEC-049.

**Requirements:**

- **Every booking stores `clientId`** (the normalised mobile) when it has a valid number; breaks, training and bookings with no valid number have none
- **The figures are kept current** by: the booking commands (request, approve, decline, cancel, restore, assign a stylist, the 24-hour release), which update the client **in the same transaction** as the booking; and a trigger after **any** booking write (the owner's walk-ins, edits and deletes, a stylist's status change), which recomputes the client within seconds. A nightly job refreshes clients whose next booking has become a visit as its day arrives. The owner can **recalculate** one client or all
- **Build the client list** (Manage, owner only): creates clients from every booking with a valid number and from the clients the Fresha import added, and links the bookings. **Dry run first** (counts and a downloadable report of rows to look at: a row number and a reason only), then apply; idempotent; batched; **rollback by batch** removes the clients it made (one with a note is kept) and the links
- Edge cases: the same number under different spellings keeps the most recent name and the others as aliases; a missing or invalid number is reported and never guessed; an old booking with stylist "any" counts for the client but ties no stylist to them; breaks and training are not clients' bookings
- **The Fresha import** also creates a client record (source `fresha-import`, dated when Fresha added them) in the same transaction as the visit record; an existing client is never recreated or overwritten; its rollback removes the client records it made while they are untouched (FR-017)
- **Blocked** lives on the client record (and the visit record the import set); the booking command refuses either

**Acceptance criteria:**

- [x] A client and card are made and updated in the booking transaction; a recompute finds nothing to change (`functions` clients)
- [x] The trigger repairs the owner's browser writes: a walk-in, a move, a delete, a no-show (`functions` clients)
- [x] Backfill: dry run writes nothing; apply; idempotent; never overwrites the owner's edits; rollback; more than one batch (`functions` clients; TC-109)
- [x] The import makes and removes client records and never overwrites an existing one (`admin` clientImport; TC-108)

---

## FR-024 — Text messages about a booking

**Description:** The salon can text a client about their booking, in wording the owner controls. Four messages mirror the emails (DEC-038): **request received** (says it is not confirmed yet), **confirmed**, **not confirmed** and a **24-hour reminder**. They are sent by the same booking triggers as the emails, through ClickSend. Decision: DEC-050.

**Requirements:**

- **Owner controls (Manage → Text messages, owner only):** a switch for texts as a whole (off until the owner turns it on); a switch for each of the four messages; the **sender name** (3–11 letters or numbers); and the **wording** of each message, written with placeholders `{name} {service} {stylist} {date} {time} {salon} {phone} {ref}`. The wording is up to 320 characters; an unknown placeholder or stray brace is named and blocks saving
- **Editor aids:** placeholder buttons that insert at the cursor; a live preview filled in with a sample booking ("What the client sees"); a character count and the number of text messages it will cost (160 characters in one, 153 per part after that; 70 / 67 if it contains a curly quote, dash or emoji, which is flagged); **Reset to default** per message
- **Send me a test:** texts the *saved* wording, filled in with a made-up booking, to a mobile number the owner enters; works while texts are switched off; limited to 10 an hour
- **Recent texts:** the last eight (message, last three digits of the number, sent / failed / not sent because of the daily limit, time). The log holds no message text and no full number
- **Who is texted:** a booking with a valid Australian mobile (`04XXXXXXXX`, however it was typed); customer and walk-in bookings only (never breaks or training); not a client the owner has marked **Stop texts** on their page (a "No texts" badge shows; **Allow texts** reverses it; merging two clients keeps the stop)
- **When:** on a request (received), on approval or a confirmed walk-in (confirmed), on decline or expiry (not confirmed) and 24–25 hours before a confirmed appointment (reminder) — the same events as the emails, whether or not the client gave an email address
- **Exactly once:** one record per booking and message (`smsLog/{bookingId}_{kind}`) is created before sending, so a trigger delivered twice or two overlapping reminder runs send one text. A failed send is recorded and **not** retried automatically
- **Caps:** 6 texts a day to one number and 400 a day for the whole salon; further texts are recorded as "not sent (daily limit)"
- **Never in the way of a booking:** every failure is caught and logged; a booking is already saved before any text is attempted
- The booking form tells the customer "We may text you about this booking."
- Nothing is ever sent from the Functions emulator (local runs and the browser tests): the message is written to `smsOutbox` instead

**Acceptance criteria:**

- [x] Default wording is plain GSM-7 and at most two parts filled in; the request-received text says it is not confirmed yet (unit `sms`)
- [x] Placeholders, validation, sanitising of customer-supplied values, segment counting, sender-name rules (unit `sms`)
- [x] Off by default; each message can be switched off; the owner's wording is what is sent; a bad stored template falls back to the default (`functions` sms)
- [x] No valid mobile, or an opted-out client: nothing sent; once-only under a repeated or simultaneous trigger; daily caps; a failing provider never throws and is recorded; the log keeps no message and no full number (`functions` sms)
- [x] Only the owner reads or writes the settings and the log; only well-formed settings are accepted; nobody writes the log from a browser (`rules` smsRules)
- [x] Manage shows the section, edits with a live preview and validation, saves and reloads (TC-111 to TC-113)
- [x] A real booking trigger produces a text in the owner's wording, nothing while off, nothing for "Stop texts" (TC-114); the test text (TC-115)
- [ ] Delivery to a real phone — **not verified**; needs a ClickSend account and a registered sender name (`docs/DEPLOYMENT.md`)

**Privacy and law (for the owner):** these are service messages about a booking the client made, with the salon's name and number in them. Under the Spam Act, messages like that are generally exempt from the consent and unsubscribe rules but must still identify the sender (the salon's name is in every default message); confirm this with your own adviser. The **Stop texts** switch is there to honour a client who asks. A sender name cannot be replied to, so the default wording says to call the salon to change a booking.

---

## FR-025 — Team access: roles, and whose clients a stylist may open

**Description:** The owner manages who can sign in and as what, and decides, per stylist, whose clients that stylist may open. By default a stylist opens only the clients who have a booking with them (FR-021, FR-022, DEC-047); the owner can widen that to named colleagues' clients or to every client. Decision: DEC-051. This amends the stylist rules of FR-021 and FR-022.

**Requirements:**

- **Manage → Team access (owner only):** lists everyone with a role (owners, then stylists with the stylist they are) and, for each stylist, a choice: **their own clients only**, **their own and chosen colleagues' clients** (tick the colleagues), or **every client**. **Save** applies it; **Remove access** (with a confirm) takes the role away
- **Give someone access:** the email they sign in with, a role (stylist or owner), which stylist they are, and their client access. They need a login first (created in the Firebase console); with no login the owner is told "No account with that email. Create the login first."
- **What a stylist with extra access sees:** a **Show** picker on **My clients** (My clients, each colleague's clients, Everyone's clients); a colleague's client opens with their card, notes and booking history; the history shows the colleague's name and **no price**; never total spend, the email, the blocked reason, housekeeping or the audit trail. A stylist can add a note to a client they can open and delete or pin only their own notes
- **Enforced by the database, not the page:** the setting is a custom claim on the stylist's sign-in token (`clientStylists: [ids]` or `clientsAll: true`) written only by the Admin SDK, with the role, and mirrored in `users/{uid}.clientAccess`. `firestore.rules` lets such a stylist read the cards, notes and (read-only) the bookings of those colleagues, and nothing else. A stylist cannot change a colleague's booking, a card, or the owner's client record
- **It takes effect on their open screen** within moments (the app watches its own role record and refreshes the token), with no sign-out
- Limits: at most 12 colleagues (a claim is part of every request); a stylist's own id is ignored; an unknown stylist is refused; an owner cannot be given client access (they see everyone). Re-granting a role without stating access (for example with the provisioning script) **keeps** what the stylist had; changing the stylist or the role resets it. `provision-roles.ts grant ... --clients all|id,id` sets it from the command line
- The existing protections hold: the last owner cannot be removed and an owner cannot remove their own access

**Acceptance criteria:**

- [x] Cleaning, the claim round trip, the picker's options and which bookings make a history (unit `clientAccess`)
- [x] A grant sets claim and record together, verifies, caps and cleans the list, refuses an unknown stylist, keeps access on a re-grant and resets it on a change (`functions` roles)
- [x] With no extra access nothing changes from DEC-047; with colleagues, their cards, notes, bookings and `array-contains` / `in` queries open and others stay closed; with all, every card and booking history opens; malformed claims, an unprovisioned account and an anonymous visitor get nothing; no write is widened; the owner reads every role record and a stylist only their own (`rules` clientAccessRules; TC-125)
- [x] The owner adds a stylist and the team list shows them (TC-120); a stylist without extra access sees only their own and no picker (TC-121); named colleagues open with history and no prices, others closed (TC-122); a change reaches the open screen without signing out (TC-123); removal, and the owner cannot remove themself (TC-124)
- [ ] The same in production: **not verified** (provision, deploy functions, app and rules; `docs/DEPLOYMENT.md`)

---

## FR-026 — Permissions: what a stylist may do beyond the day-to-day

**Description:** The owner can do everything, always. Everything else a stylist might do beyond their own day is a named permission the owner grants to **all stylists** (a role default: "every stylist can ...") and/or to **one stylist** (an override: "Elly can", "Harry can't"). Decision: DEC-052.

**The five permissions:** *Manage all bookings* (DEC-078: see every stylist's bookings and approve, decline, cancel, restore, move and reassign them from Today, Approvals and Bookings; **on for every stylist until the owner first saves the role defaults**), *Edit message wording* (the emails and texts, and send tests), *Send win-back messages* (FR-030), *Approve time off* (FR-029), *Edit client records* (colour formulas and patch tests, FR-031).

**Requirements:**

- **Manage → Team & permissions (owner only):** a card of role defaults ("Every stylist can ...", one tick-box per permission) and, for each stylist, the same tick-boxes showing what they can do now. Ticking something the default does not give is a grant for that stylist; unticking something it does give is a denial. **Save** applies it
- **The effective list** of a stylist is (defaults + their grants) minus their denials; a denial always wins. Changing the role defaults re-applies to every stylist (their own overrides are kept)
- **Enforced, not just hidden:** the list is a short-code claim on the sign-in token (`caps`: `msg`, `winback`, `timeoff`, `records`) written only by the Admin SDK, and mirrored in `users/{uid}.effectiveCaps`. `firestore.rules` reads the claim; the functions read the record, so taking a permission away stops it **at once** in the functions and when the token refreshes in the rules. The app refreshes the token when its own role record changes, so an open screen follows without signing out
- A stylist with *Edit message wording* gets **Messages** (`/stylist/messages`): the same text and email editors, test sends and the send log; they cannot read the owner's notification address or the permission settings
- Re-granting a role without stating permissions **keeps** what the stylist had; changing the role or the stylist resets it

**Acceptance criteria:**

- [x] Effective list, overrides from tick-boxes, claim round trip, tolerance of malformed claims (unit `permissions`)
- [x] Grants set claim and record together, defaults re-apply to all stylists, a denial wins, unknown permissions are refused (`functions` roles)
- [x] A stylist with the claim reads and writes the text and email wording and the send log and gets nothing else of the owner's; without it, nothing; malformed claims, no role and anonymous get nothing (`rules` permissionsRules)
- [x] Every stylist can edit wording once the owner allows it (TC-139); one stylist can be allowed or stopped on their own (TC-140); taking a permission away reaches an open screen without signing out (TC-141)
- [ ] The same in production: **not verified**

---

## FR-027 — Editable booking emails

**Description:** The owner (and a stylist allowed to edit wording) controls what each email says. The layout (header, details table, buttons) is fixed so every email looks right; the words are theirs. Decision: DEC-053.

**Requirements:**

- **Manage → Emails:** five emails - request received, confirmed, not confirmed, reminder, and the win-back invitation (FR-030). Each has: on/off, **subject**, preview line, **headline**, intro, closing, and tick-boxes for the booking details table, the reference, a **Call us** button, a **Change or cancel** button (FR-028) and, for the invitation, a **Book now** button; the confirmed email also has **Add to calendar** (an `.ics` attachment) with its own event title. A live preview shows each with a sample booking, and **Send me a test** sends it to an address of the owner's choosing
- Placeholders in subject, headline, intro, closing and calendar title: `{name} {service} {stylist} {date} {time} {salon} {phone} {ref}`; unknown ones are refused on save and replaced safely at send. Customer-supplied values are sanitised. Limits: subject 150, preview 200, headline 200, intro 1,000, closing 600 characters
- The same renderer (`src/lib/emailRender.ts`) draws the preview and the real email, so what the owner sees is what is sent. A missing or invalid setting falls back to the default wording
- Stored in `privateSettings/email`; the rules require a complete, well-formed template (a whole-document check kept under Firestore's 1,000-expression limit, which an earlier version exceeded)
- Emails carry a `List-Unsubscribe` header on the invitation, and the booking emails carry the change-or-cancel link when that button is on

**Acceptance criteria:**

- [x] Rendering, placeholders, validation, fallbacks, calendar event, escaping (unit `emailRender`)
- [x] The complete default document is accepted by the rules for the owner and an allowed stylist; missing fields, unknown fields or emails, wrong types and over-long text are refused (`rules` permissionsRules)
- [x] Editing the wording, the preview, a saved full default document, and a test send (TC-139 saves the full default document)
- [ ] Real delivery, spam filing and how each email looks in Gmail / Outlook / iOS Mail: **not verified** (needs a Resend key and a verified domain)

---

## FR-028 — A customer changes or cancels their own booking

**Description:** The email and text for a booking carry a private link. It opens a page where the customer sees their booking and does what the owner's policy allows: cancel it, or ask to move it. Decision: DEC-054.

**Requirements:**

- **The link** is `/manage?b=<booking id>&t=<secret>`. The secret (`manageToken`, 128 random bits) is stored on the booking, which only the owner and its stylist can read, and is compared in constant time. A wrong or missing secret shows only "We couldn't find that booking" (no hint whether the booking exists)
- **The page** shows the booking (services, stylist, date and time, status) and, depending on the policy: **Cancel** (asks first), **Ask to move** (pick a date, then a free time; times come from the same checks as the owner's tools), or the salon's own message and phone number when it is too late
- **Owner's policy, Manage → Cancellation & change policy** (`salonSettings/policy`): allow cancelling, allow moving, how many hours before the appointment changes close (**default 24**, 0 = until the start), what a customer reads once it is too late, and **how a move works**: *as a request the owner approves* (default - the original booking stays until the owner approves; if it is declined or lapses the customer keeps their original time) or *moves straight away* if the new time is free
- A **pending** request can always be cancelled. A cancelled booking frees the time and tells the owner
- A move arrives in Approvals as **"Request to move a booking (now ...)"**; approving it releases the original (`cancelReason: rescheduled`, linked both ways)
- Public callables (`getManagedBooking`, `listChangeSlots`, `cancelManagedBooking`, `requestBookingChange`) are rate limited per address and per booking and run the same booking commands as the owner's tools, so a customer cannot take a time the owner could not
- The confirmed email can carry the appointment as an `.ics` calendar file ("Add to calendar", FR-027)

**Acceptance criteria:**

- [x] Policy defaults, rights by time and status, validation (unit `changePolicy`, `icsEvent`)
- [x] View, cancel, slots and request-change commands: secret checks, cutoff, pending vs confirmed, original kept until approved, instant mode, a taken time is refused, rate limits (`functions` customerChange)
- [x] TC-128 to TC-133 in the browser
- [ ] In production, and links in real emails and texts: **not verified**

---

## FR-029 — Stylist days off and blocked times

**Description:** A stylist asks for a day off (one or more whole days) or a blocked time (a stretch of one day). The owner - or a stylist the owner trusts with *Approve time off* - decides. The owner's own entries apply at once. Decision: DEC-055.

**Requirements:**

- **Stylists:** `/stylist/time-off` - ask (kind, dates, times for a block, reason), see their requests and their state (waiting, approved, declined, withdrawn), withdraw one. Ranges up to 60 days, at most a year ahead
- **Owner:** **Time off** tab - requests waiting, with **the clients' bookings the request would clash with** listed first; approving can cancel the bookings chosen (through the normal cancel command), keep the others where they are (the block is laid around them) and tells the stylist; declining releases anything held and tells the stylist. The owner can also add time off for anyone, applied at once with the bookings in the way to cancel
- **While a request waits** (Manage → Time-off requests, `privateSettings/timeOff`): *Hold the time straight away* (default - it shows as a break and customers cannot book it), *Don't block until approved*, or *Apply short blocks at once* (up to N hours on one day, default 3; longer ones are held). The owner is told when a short block applied itself
- It becomes ordinary **break** bookings that the timeline, the customer booking page and every conflict check already understand, laid under the same stylist-day locks as every booking and re-generated from the current state, so an interrupted run is repaired by running it again
- A stylist with *Approve time off* sees other stylists' requests and decides them; without it they see only their own. Browsers cannot write requests (functions only)

**Acceptance criteria:**

- [x] Parsing, clashes, the break plan, policy (unit `timeOff`)
- [x] Request, preview, decide, withdraw, policy modes, locks, repair on re-run, permissions (`functions` timeOff); read rules (`rules` permissionsRules)
- [x] TC-134 to TC-138 in the browser
- [ ] In production: **not verified**

---

## FR-030 — Inviting lapsed clients back

**Description:** The owner - or a stylist allowed to - emails and/or texts clients who have not been in for a while, inviting them to return. This is **marketing**, so it goes only to clients who agreed, and every message can be stopped. Decision: DEC-056.

**Requirements:**

- **Consent:** an optional, **unticked** box on the booking form ("I'd like to hear from Sua Hair about coming back"; one tick covers email and text), the same box on the owner's walk-in form, or the owner recording it on a client's page (**Record consent**, with a warning and an audit entry). It is kept with its date and where it was given. **Clients imported from another system have no consent and are never invited until it is recorded.** The latest word wins: an unsubscribe ends consent until they tick the box again
- **Clients → Invite lapsed clients back:** choose how long counts as lapsed (60 to 365 days, default 90), email and/or text, untick anyone, then send. The list holds only clients who agreed, are lapsed, have nothing booked, are not blocked and were not invited in the last **60 days**; a stylist sees only clients they may open. The owner also sees how many lapsed clients have **not** agreed. Up to 100 per send; 10 sends a person a day
- **Every client is checked again at the moment of sending**, and the result says how many were reached and why others were left out
- **Wording:** the invitation is one of the five emails (FR-027) and one of the text messages (FR-024); the text must contain `{unsubscribeLink}` (a stored wording without it is replaced by the default). Texts are once-only and use the same caps as booking texts; emails carry `List-Unsubscribe`
- **Unsubscribe:** `/unsubscribe?c=<client>&t=<secret>`, a page that does nothing until the button is pressed (so a mail scanner opening the link changes nothing). The secret is per client; a wrong secret, wrong client or malformed link all get the same answer. Booking messages are unaffected
- Needs *Send win-back messages* for a stylist; the owner always can. A `winBackLog` record of each send is kept (who, when, counts); the client's history notes "invited back by ..."

**Acceptance criteria:**

- [x] Consent rules: latest agreement wins, unsubscribe outranks an older tick, imports carry none, merge keeps the latest word (unit `marketing`; `functions` winBack)
- [x] Candidates, scope, cool-down, channels, re-checks at send, once-only text, caps, switched-off messages, own wording, rate limits, unsubscribe token handling (`functions` winBack, 31 tests); log rules (`rules` permissionsRules)
- [x] TC-142 to TC-146 in the browser
- [ ] Real email and text delivery, and that the unsubscribe link works from a real inbox: **not verified**

---

## FR-031 — Colour formulas and patch tests

**Description:** On a client's page, stylists record the colour formula used at a visit and any patch test, so the next visit can repeat the formula and nobody colours a client who is not covered. Decision: DEC-057. Photos are a later addition.

**Requirements:**

- **Colour formulas & patch tests** section on the client page (owner and stylists who may open the client). It leads with a **patch-test status**: *clear* (covers colour for **6 months**, with the date it runs to), *expired* (test again before colour), *reacted* (shown as a reaction, with the product, until a later clear test) or *none on record*, and the **last formula** with a **Repeat** button that fills the form
- **Adding** (owner, or a stylist with *Edit client records*): choose Colour formula or Patch test, the date (not in the future), the formula text (up to 1,000 characters) or the product tested, clear / reacted, and an optional note. Entries are **never edited** - a correction is a new entry, or the author (or the owner) deletes the wrong one
- Anyone who may open the client **reads** the entries; only those with the permission add
- **Merge** moves them to the kept client; **anonymise** deletes them (a patch test is health information); **export** includes them
- Rules: `clients/{id}/records`, validated shape (a formula has text and no result; a patch test names the product and a result), signed by the writer, no updates

**Acceptance criteria:**

- [x] Validation, month arithmetic, patch status (the newest test decides), last formula (unit `clientRecords`)
- [x] Read / add / delete rules for the owner, an allowed stylist, one without the permission, another stylist's client, malformed entries, no edits (`rules` permissionsRules)
- [x] Merge, anonymise and export handle them (`functions` clients)
- [x] TC-147 to TC-149 in the browser
- [ ] In production: **not verified**. Not built (by decision): photos, and showing the formula and patch status inside the booking panel

## FR-032 — Import bookings from a Fresha appointments export

**Description:** The owner can load a Fresha **appointments** export (.csv or .xlsx; columns Ref #, Client, Service, Scheduled Date, Time, Duration, Staff, Price, Status...) and have each row become a booking. Location: Manage → Import bookings (owner only).

- The file is read in the browser and never uploaded. Each Fresha staff name is matched to a stylist by the owner (suggested by name; "Leave out" skips that person's rows).
- **Dry run first**: new bookings, cancelled ones, already imported, staff left out, rows overlapping another row for the same stylist, invalid rows (row number and reason only, downloadable). Nothing is written until the owner confirms.
- Each row is one booking: client name, date, time, the Fresha service name / price / duration as a single hands-on service, the chosen stylist, `Booked` → confirmed, `Canceled` → cancelled. The export has **no phone number**, so the booking has none, is not linked to a client and sends no message; its type is `walkin` for the same reason (no owner heads-up email).
- **Mobile numbers (optional):** the owner can also load the Fresha client list; each new booking's client is looked up **by name**. The dry run lists one row per client with the number found and warnings ("added to Fresha after this booking was made", "number is also on a client with a different name"); a name with several numbers or none gets no suggestion. Only clients the owner **ticks** get the number (nothing is ticked by default; "Tick all without a warning" is offered). A ticked booking carries `customerPhone` and `clientId`, so the clients trigger files it under that client. Every imported booking has `importedFrom`, which stops the "booking confirmed" email / text on creation; the day-before reminder text still goes to a booking with a number.
- Search: the Bookings list, Today search and Clients search find a number however it is typed (`0412 345 678`, `0412-345-678`, `+61 412 345 678`, part of it); booking cards show it as `0412 345 678`.
- The Fresha ref is the booking's `bookingRef` (`FR-...`), so importing the same file again adds nothing.
- Each confirmed booking is written under the stylist-day lock like a walk-in; one that clashes with a booking already in the app is skipped and counted, never double-booked.
- **Roll back** by batch removes only bookings still exactly as imported (no history entry). The ledger `importBatches/{id}/chunks/{bookingId}` = `{ phones: [], bookings: [id] }`, written in the same transaction as the booking.

**Acceptance criteria:**

- [x] Row rules, staff matching, overlaps, the booking built from a row (unit `bookingImport`)
- [x] Write path, idempotency lookup, clash skip, cancelled holds no slot, rollback, owner-only ledger (`firestore` `bookingImport`, `npm run test:admin`)
- [x] Name matching, warnings, ordering, confirmed-only numbers; number search (unit `bookingImport`, `phoneSearch`)
- [ ] Browser spec: **not written**; the `importedFrom` guard in `onBookingCreated` has no test
- [ ] In production: **not verified**; deploy `firestore.rules` (the ledger's `bookings` key) BEFORE the site, and the functions (`importedFrom` guard) BEFORE importing bookings that carry a number

## FR-033 — Confirm on the spot, or hold for approval, per service; retouch period

**Description:** Each service has a "Hold online bookings until I confirm them" setting (Manage → Services). Location: Manage → Services (owner).

- **Off (the default, also for services saved before this existed):** a customer's online booking is confirmed immediately: no hold, no Approvals entry, the "confirmed" email / text goes out, the page says **Booked**, and the time is theirs. The owner and stylist get a "New booking" notification.
- **On:** the time is held and the booking is pending until the owner approves or declines it, as before (DEC-038). If a booking contains several services, **any** one with the setting holds the whole booking.
- A request to move a confirmed booking always waits for the salon (DEC-059); bookings that need no approval do not count towards the limit of requests waiting for the salon.
- A service also has an optional **retouch period** in whole weeks (1 to 104), stored as `retouchWeeks` and shown in the services list. Nothing reads it yet.
- Services already have a name, category, prices by stylist level, and phases (hands-on time and setting / processing time); adding a service uses the same form.

**Acceptance criteria:**

- [x] Confirmed on the spot, no hold, history entry, slot claimed, a second request refused; absent flag = no approval; any one service holds the booking; not counted in the pending limit (`tests/functions/createBookingRequest.test.ts`, `npm run test:functions`)
- [ ] Browser spec for the form and the "Booked" screen: **not written**. The e2e seed marks every service as held so the existing specs keep their meaning
- [ ] In production: **not verified**; deploy the functions BEFORE the site

## FR-034 — Client profile details, a richer client list and client page

**Description:** A client can hold a **birthday**, **pronouns**, a **preferred way to be contacted** (text, call, email) and **allergies / sensitivities**, set by the owner in Edit details. Location: Clients (owner), Clients (stylist, for allergies and pronouns only).

- Allergies and pronouns are also on the card a stylist reads (`clientCards`), so a stylist sees an **Allergy** badge in the list and a red banner on the client page. Birthday and preferred contact stay on the owner-only record.
- The list opens with a summary strip (everyone, lapsed, new, blocked; one-shot count queries that match the filters); rows have an avatar, "last seen ..." text and badges (New, Lapsed, no-shows, Allergy, Blocked); loading shows placeholder rows.
- The client page has the header, the allergy banner, pinned and recent notes first, a Contact and consent card (preferred contact, birthday, source, texts, invitation consent, last invited) and the figures in four groups (Value, Rhythm, Preferences, Reliability, with a no-show rate).
- Profile details are kept when a client is recomputed from their bookings, joined on a merge (allergies are never lost), and removed on anonymise.

**Acceptance criteria:**

- [x] Profile fields survive a recompute and reach only the allergy and pronouns fields of the card; merge keeps the kept client's own and fills gaps (`tests/functions/clients.test.ts`)
- [x] Birthday and label helpers (`tests/unit/clients.test.ts`); list, page, edit and stylist view (`e2e/12-clients.spec.ts` TC-150 to TC-152, TC-107)
- [ ] In production: **not verified**; deploy the functions BEFORE the site

## FR-035 — Approvals: choose per service whether online bookings confirm automatically

**Description:** The Approvals page (owner) has a "How each service is booked" panel with a switch per service: **Confirm automatically** or **Hold for my approval**. It writes the same `requiresApproval` field as the service editor (FR-033), so a change applies to the next online booking and never to one already waiting. A service that needs a consultation (FR-037) is always held and its switch is locked.

**Acceptance criteria:**

- [x] The switch writes the service and the label follows (`e2e/21-approval-settings.spec.ts` TC-153)

## FR-036 — While a client is processing, the stylist is free: say so

**Description:** During a booking's processing (rest) time the stylist can take another client. The admin and the customer are told in the same plain words (`src/lib/processingWindow.ts`).

- **Admin:** each booking in the Bookings list with processing time shows "Stylist free 11:00 AM – 11:30 AM (30 min)" and a legend explains the hatching; the booking drawer says it too and has **Book someone into this gap**, which opens the new-booking form for that stylist and window.
- **Customer:** only how long it takes. The service list shows the hands-on and setting minutes; the review sheet and the confirmation say "Allow 1 hr in all, including 30 min of setting time. You'll be finished around 12:00 PM."; the manage-booking page shows how long to allow. The customer is never told that the stylist is free or with someone else meanwhile (owner's instruction).

**Acceptance criteria:**

- [x] Window and wording helpers (`tests/unit/processingWindow.test.ts`)
- [x] List chip and legend, drawer callout and gap form (`e2e/22-processing-visibility.spec.ts` TC-154, TC-155); the customer sees duration only (TC-156)

## FR-037 — Colour services need a phone consultation first

**Description:** A service can be marked **Needs a phone consultation first** (Manage → Stylists & services). Booking it online asks the client to answer the colour questions (coloured or treated before, last coloured, current colour, what they want, other treatments in the past year, any reaction to hair dye, a recent patch test, anything we should know, best time to call). The booking is **held as a request until the salon has rung**, whatever the service's confirm-automatically setting, and is confirmed on the Approvals page.

- The server requires the answers for such a service and validates them (a fixed set of choices, short free text, unknown keys dropped); they are stored on the booking (`consultation`, `needsConsultation`) and never in the public slot projection. A move of an existing booking does not ask again.
- The owner sees **Call needed** on the booking, the number to ring and when, the answers with the ones worth a look marked, and can copy allergy notes onto the client's record with one button (nothing is copied automatically). The booked stylist reads the answers on their schedule and cannot edit them.
- The request-received email and text say the salon will call. The owner's notification says a call is needed (no health details in the email). The privacy notice describes these answers as sensitive information. Anonymise removes them from the bookings.

**Acceptance criteria:**

- [x] Questionnaire checks and read-back (`tests/unit/consultation.test.ts`); email wording (`tests/unit/emailRender.test.ts`)
- [x] Missing / invalid answers refused, forced pending, stored, not in the slot projection, notification wording, cleaned, limit (`tests/functions/createBookingRequest.test.ts`); anonymise removes them (`tests/functions/clients.test.ts`); a stylist cannot edit them (`tests/firestore/roles.test.ts`)
- [x] Browser: questions required, held, owner view, copy to record, locked switch (`e2e/23-colour-consultation.spec.ts` TC-157 to TC-159)
- [ ] In production: **not verified**; deploy the functions BEFORE the site; tick the setting on the colour services in Manage

## FR-038 — Admin navigation: Manage tabs, day view, hours, dark mode

**Description:** Four changes to make the admin area quicker to use. None changes what is stored, except "Apply to all stylists", which writes each stylist's `workingHours`.

- **Manage is split into tabs** (`ManagePage.tsx`): Stylists & services, Hours, Team access, Policies, Messages, Import. Only the open tab is drawn.
- **Day view** (`TodayPage.tsx`, `Timeline.tsx`): the previous/next-day arrows keep their place (the "Today" shortcut hides rather than moves them); the date itself is a button that opens the calendar from anywhere on it. A row of chips above the columns filters by stylist: **All**, one chip per stylist, and **Seniors** / **Juniors** groups (shown only when both levels exist). Picking chips shows just those columns; picking All, or clearing the last chip, shows everyone. From FR-039 the choice is remembered per user.
- **Hours:** an **Apply to all stylists** button on the stylist hours editor copies the hours on screen to every active stylist after a confirm. It is disabled with fewer than two active stylists.
- **Dark mode:** a Light / Dark toggle in the sidebar (More sheet on phones). Saved in that browser only, light by default, admin pages only; the booking site is never affected.

**Acceptance criteria:**

- [x] Stylist chips and the Seniors / Juniors groups (`e2e/02-admin-today.spec.ts` TC-160)
- [x] Dark mode toggles, survives a reload, stays off the booking site; phone toggle (`e2e/20-dark-mode.spec.ts` TC-161)
- [x] The Manage tests open each tab before acting (`e2e/03-admin-pages.spec.ts`, TC-028 to TC-032)
- [ ] Apply to all stylists, and the fixed day arrows / date button: **no automated test**; checked by hand only

## FR-039 — Quick UI wins: "from" prices, stylist colours, full-width Today, notifications, stylist filter

**Description:** Five changes from the 6 Nov 2026 meeting. None changes how a price is calculated or who may read what.

- **"from $X" (DEC-064).** Every service price reads "from $X": the booking flow and review sheet, the confirmation screen, emails and the calendar entry, the admin booking list, card, drawer and walk-in form, the Manage service list ("from $75 / $65 / $55" for the three levels) and history notes. The stored value is unchanged. The CSV export keeps numbers.
- **Stylist colours (DEC-065).** Each stylist has a colour: Manage, Stylists, Edit has ten swatches plus **Automatic**. It shows as a bar and avatar on the Today column head, a stripe on each Today block, the phone list and bookings-list cards, a dot on the filter chips and in the roster. By default no two stylists share a colour. All label text on a colour is 4.5:1 or better.
- **Full-width Today (DEC-066).** No maximum width. Columns grow with the window and the grid scrolls sideways only below 140px per column. Phones (under 900px) get the day list.
- **Notifications (DEC-067).** A distinct warm colour; a bigger bell panel; and a large corner popup. A booking request stays until acknowledged; other notifications pop up and can be dismissed.
- **Stylist filter (DEC-068).** Multi-select chips on Today (grid and phone list) and the bookings list; All by default; the last choice remembered per signed-in account in that browser. Staff only see what the rules already let them read.

**Acceptance criteria:**

- [x] Prices read "from" in every place listed (`tests/unit/priceLabel.test.ts`, the email unit tests, `e2e/25-batch1-ui.spec.ts` TC-162, `e2e/11-booking-commands.spec.ts`)
- [x] Palette contrast, unique defaults, owner's choice wins, stable defaults (`tests/unit/stylistColors.test.ts`); colours render on columns, blocks, chips, cards and roster, and the Manage picker saves and clears (`e2e/25` TC-163, TC-164); the rule accepts only owner-written short text (`tests/firestore/rules.test.ts`)
- [x] Today fills 1280, 1920, 2560 and 390 px with no sideways page scroll; screenshots in `docs/test-runs/batch1-screenshots/` (`e2e/25` TC-166)
- [x] Request popup persists until acknowledged, survives reload and navigation; other popups dismiss; wording pinned to the functions; colour contrast 7:1 for text (`tests/unit/notificationPopups.test.ts`, `e2e/25` TC-167, TC-168)
- [x] Multi-select, remembered, shared between Today and the bookings list, per-account key, phone list (`tests/unit/stylistFilter.test.ts`, `e2e/25` TC-165)
- [ ] **Not verified:** the new rule is not deployed; Safari / iOS and a real phone; how readable the popup is on a real wall screen; a second real account for "per user" (checked through the key and unit tests only).

## FR-040 — "Your hair": current and desired hair, owner-editable options, service pictures

**Requirement.** A service the owner marks "Ask about the client's hair" adds a **Your hair** step to the booking page (between Services and Date & Stylist). The client says what their hair is like now (**Current hair**) and what they want (**Desired hair**) by choosing picture tiles: colour swatches, built-in icons, or pictures the owner uploaded. Each section has an optional note. A phone call can be flagged per answer (stored now; the call request itself is a later phase). The questions and options are the owner's, edited in **Manage, Hair options** (add, rename, reorder, hide, delete; swatch, icon, own picture or word; "needs a call"). Each service also shows a picture on the booking page: a built-in illustration for its category, or the owner's own upload. "Final price is confirmed at your appointment." sits under every total a customer sees (DEC-064).

**Where it lives.** Options: `salonSettings/hairOptions` (public read, owner write). Answers: sent as option ids, re-checked by `createBookingRequest` against the CURRENT options, stored on the booking as `hair` with the labels frozen (`src/lib/hairProfile.ts`, shared with the functions). Pictures: Firebase Storage `site-images/` (public read, owner-only write, JPEG/PNG/WebP under 2 MB; `storage.rules`). Staff see the answers in the booking drawer and on a stylist's schedule; the public availability data never carries them.

**Acceptance criteria:**

- [x] Answers validated and stored as a label snapshot; unknown or hidden options refused; a deleted question never fails a booking (`tests/unit/hairProfile.test.ts`, `tests/functions/createBookingRequest.test.ts`)
- [x] Owner edits are pure and always leave a valid config (`tests/unit/hairEdit.test.ts`)
- [x] Public can read the options and not change them; stylists and the public cannot edit a booking's hair answers or read it (`tests/firestore/roles.test.ts`, `tests/firestore/security.test.ts`)
- [x] Storage: public read of `site-images/`, owner-only write, type and size limits, `client-photos/` and everything else closed (`tests/storage/storageRules.test.ts`, `npm run test:storage`)
- [x] Prices written through `priceLabel`, with a scan that fails on a hand-written "$" amount (`tests/unit/fromPriceEverywhere.test.ts`); note under the totals (`e2e/26`)
- [x] The whole flow in a browser, including an owner picture upload to the Storage emulator (`e2e/26-your-hair.spec.ts` TC-170 to TC-175)
- [x] Presentation (DEC-072): one screen per section with "Part 1 of 2", "(required)" and a line saying why Continue is off, tiles that fill their rows, the Back / Continue bar kept on screen on a phone, a shorter header on a phone, the first category open on a first visit (`e2e/26` TC-170, TC-176; `tests/unit/hairProfile.test.ts`)
- [x] Phase A (DEC-073 to DEC-075): exclusive answers, call flags per kind of service, questions shown per kind of service, shared option lists, help lines, "not sure, help me decide", the new seeded questions (last colour or bleach, salon or home colour, other treatments, current texture), "add the new suggested questions" for a saved set, Manage with collapsing sections, a call summary, large switches, drag to reorder, undo, a delete that counts past bookings, preview as a customer and one picture style per question, and a one-line hair summary with a "Call advised" badge on booking cards and the timeline (`tests/unit/hairProfile.test.ts`, `tests/unit/hairEdit.test.ts`, `tests/functions/createBookingRequest.test.ts`, `e2e/26-your-hair.spec.ts` TC-170 to TC-180)
- [ ] **Open for the owner (Phase A):** whether "Permed or straightened" and "last colour under 3 months" should call for a phone call, and for which services; sensitivities (allergies, scalp) are not asked yet; "one question per screen" was not built.
- [ ] **Not built (later phases):** customers' own hair photos and Storage rules for them, the call request (day and window), the "Calls to make" list, the approval block until the call is done, the disclosure popup. **Not verified:** a real Storage bucket (needs enabling in the Firebase console), Safari / phones, the booking summary sheet showing service pictures.

## FR-041 — Client badges, notes, alerts, the heart and finding a client

**Description:** (DEC-083 to DEC-086)

- **Client record.** Birthday (day and month, year optional, owner-only; kept, exported and anonymised as before), `firstVisitAt` / `lastVisitAt`, and three badges: **Loyal**, **Lapsed**, **High spender**. Numbers are editable in Manage > Policies > Client badges. Badges show in the client directory (with filters) and on the client page; a stylist sees Loyal and Lapsed on their own clients, never High spender.
- **Notes.** Timestamped and attributed; the author edits or deletes their own, the owner moderates; newest first (pinned first). A reminder says to keep them factual and professional.
- **Appointment note.** A staff-only note on a booking (drawer, or the booking form) is copied into the client's notes with the visit's date and service, edited in place, removed when cleared.
- **Alerts.** A note marked Alert shows a badge on the client page, timeline, bookings list, Today agenda, the booking drawer and the booking form, and a popup that must be acknowledged when the client is chosen or the booking is opened. Staff only.
- **The heart.** A booking the client asked a particular stylist for shows a heart, cannot be dragged, and rescheduling it needs a confirmation. Online, a customer who names a stylist is asked what should happen if they can't make it (flexible by default, or "[Name] only - call me first"); only the second gives the heart.
- **Finding a client.** In the booking form, search by mobile number (04 or +61, from 4 digits) or name, see details and history, then add them; no match creates a client when the booking is saved; never two clients for one number.

**Acceptance criteria:**

- [x] Thresholds, boundaries, windows, ties and phone normalisation (`tests/unit/clientCategories.test.ts`, `tests/unit/requestedStylist.test.ts`)
- [x] Rules: every new field denied to the public, stylists limited to their own clients, owner as specified (`tests/firestore/clientsRules.test.ts`)
- [x] Functions: badges and dates on commands, the trigger and the nightly settle; alerts; the appointment note copy; the heart (`tests/functions/clientBadgesNotes.test.ts`)
- [x] Browser: notes, alert popup, finder, no duplicates, heart, thresholds, stylist view (`e2e/26-clients-notes-alerts.spec.ts`, TC-188 to TC-197)
- [ ] The three new Firestore indexes (`clients`: categories + lastVisit; `clientCards`: stylistIds + hasAlert) are in `firestore.indexes.json` but **not deployed**; the emulator does not check indexes
- [ ] Imported Fresha clients get badges only after the next recompute or nightly run; **not tested against real imported data**
