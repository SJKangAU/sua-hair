// StylistSchedulePage.tsx
// Read-only daily schedule view for authenticated stylists.
// Shows only the logged-in stylist's bookings for the selected date.
// Includes the NotificationBell scoped to this stylist's recipientId.

import BookingMarks from "../components/admin/BookingMarks";
import { useState } from "react";
import { signOut } from "firebase/auth";
import { Link, useNavigate } from "react-router-dom";
import { auth } from "../lib/firebase";
import useAppUser from "../hooks/useAppUser";
import { can } from "../lib/permissions";
import { useSalonData } from "../context/SalonDataContext";
import { SalonDataProvider } from "../context/SalonDataProvider";
import { NotificationProvider } from "../context/NotificationProvider";
import NotificationBell from "../components/ui/NotificationBell";
import NotificationPopups from "../components/ui/NotificationPopups";
import CallCentre from "../components/calls/CallCentre";
import { todayString, addDays, formatDisplayDate } from "../lib/dates";
import { blocksSlot, STATUS_LABELS } from "../lib/bookingStatus";
import type { Booking, BookingStatus } from "../types";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import ConsultationAnswers from "../components/admin/ConsultationAnswers";
import HairAnswers from "../components/admin/HairAnswers";
import { useEffect } from "react";
import { stylistRequestOf } from "../lib/stylistRequest";

// Monochrome status treatment on dark cards — shade encodes state, not colour
const STATUS_COLORS: Record<BookingStatus, string> = {
  confirmed: "var(--surface)",
  arrived: "var(--surface)",
  in_service: "var(--surface)",
  completed: "var(--admin-dimmer)",
  pending: "var(--admin-faint)",
  no_show: "var(--admin-dim)",
  cancelled: "var(--admin-dim)",
};

const ScheduleInner = () => {
  const { appUser } = useAppUser();
  const { stylists } = useSalonData();
  const navigate = useNavigate();

  const [selectedDate, setSelectedDate] = useState(todayString);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  const stylistId = appUser?.stylistId ?? null;
  const stylist = stylists.find((s) => s.id === stylistId);

  useEffect(() => {
    if (!stylistId) return;

    const q = query(
      collection(db, "bookings"),
      where("stylistId", "==", stylistId),
      where("date", "==", selectedDate),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        setBookings(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking)),
        );
        setLoading(false);
      },
      () => setLoading(false),
    );

    return unsub;
  }, [stylistId, selectedDate]);

  const activeBookings = bookings
    .filter((b) => blocksSlot(b.status) && b.bookingType !== "break")
    .sort((a, b) => a.time.localeCompare(b.time));

  const handleSignOut = async () => {
    await signOut(auth);
    navigate("/stylist/login", { replace: true });
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--admin-bg-darker)",
        fontFamily: "Georgia, serif",
        color: "var(--surface)",
      }}
    >
      {/* Header */}
      <header
        style={{
          background: "var(--admin-panel)",
          padding: "1rem 1.5rem",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: "1px solid var(--admin-border)",
        }}
      >
        <div>
          <h1
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "1.3rem",
              fontWeight: 400,
              color: "var(--surface)",
              margin: 0,
            }}
          >
            Sua Hair Studio
          </h1>
          <p style={{ fontSize: "0.75rem", color: "var(--admin-dimmer)", margin: 0 }}>
            {stylist ? stylist.name : "Stylist Portal"}
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          {appUser?.stylistId && <NotificationBell />}
          {can(appUser, "manageBookings") && (
            <Link
              to="/admin/today"
              data-testid="stylist-all-bookings"
              style={{ color: "var(--admin-dimmer)", fontSize: "0.8rem" }}
            >
              All bookings
            </Link>
          )}
          <Link
            to="/stylist/clients"
            style={{ color: "var(--admin-dimmer)", fontSize: "0.8rem" }}
          >
            My clients
          </Link>
          <Link to="/stylist/time-off" style={{ color: "var(--admin-dimmer)", fontSize: "0.8rem" }}>
            Time off
          </Link>
          {can(appUser, "editMessages") && (
            <Link to="/stylist/messages" style={{ color: "var(--admin-dimmer)", fontSize: "0.8rem" }}>
              Messages
            </Link>
          )}
          <button
            onClick={handleSignOut}
            style={{
              background: "none",
              border: "1px solid var(--admin-dim)",
              color: "var(--admin-dimmer)",
              padding: "0.4rem 0.9rem",
              borderRadius: "4px",
              cursor: "pointer",
              fontSize: "0.8rem",
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <main style={{ maxWidth: "700px", margin: "0 auto", padding: "1.5rem" }}>
        {/* Date navigation */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            marginBottom: "1.5rem",
          }}
        >
          <button
            onClick={() => setSelectedDate((d) => addDays(d, -1))}
            style={{
              padding: "0.4rem 0.75rem",
              background: "var(--admin-border)",
              color: "var(--surface)",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            ‹
          </button>
          <span
            style={{
              fontWeight: 500,
              fontSize: "1rem",
              color: "var(--surface)",
              minWidth: 180,
              textAlign: "center",
            }}
          >
            {formatDisplayDate(selectedDate)}
          </span>
          <button
            onClick={() => setSelectedDate((d) => addDays(d, 1))}
            style={{
              padding: "0.4rem 0.75rem",
              background: "var(--admin-border)",
              color: "var(--surface)",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            ›
          </button>
          {selectedDate !== todayString() && (
            <button
              onClick={() => setSelectedDate(todayString())}
              style={{
                padding: "0.4rem 0.75rem",
                background: "var(--ink-soft)",
                color: "var(--surface)",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                fontSize: "0.8rem",
              }}
            >
              Today
            </button>
          )}
        </div>

        {/* Booking list */}
        {loading ? (
          <div style={{ color: "var(--admin-dim)", textAlign: "center", padding: "3rem" }}>
            Loading schedule…
          </div>
        ) : activeBookings.length === 0 ? (
          <div
            style={{
              background: "var(--admin-panel)",
              borderRadius: "10px",
              padding: "3rem",
              textAlign: "center",
              color: "var(--admin-dim)",
              fontSize: "0.9rem",
            }}
          >
            No bookings for this day.
          </div>
        ) : (
          <div
            style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
          >
            {activeBookings.map((b) => (
              <div
                key={b.id}
                style={{
                  background: "var(--admin-panel)",
                  border: "1px solid var(--admin-border)",
                  borderRadius: "10px",
                  padding: "1rem 1.25rem",
                  display: "grid",
                  gridTemplateColumns: "80px 1fr auto",
                  gap: "1rem",
                  alignItems: "center",
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: "1rem",
                      fontWeight: 600,
                      color: "var(--surface)",
                    }}
                  >
                    {b.time}
                  </div>
                  <div
                    style={{
                      fontSize: "0.75rem",
                      color: "var(--admin-dim)",
                      marginTop: "0.15rem",
                    }}
                  >
                    {b.totalTime} min
                  </div>
                </div>
                <div>
                  <div style={{ fontWeight: 500, fontSize: "0.95rem" }}>
                    {b.customerName}
                    <BookingMarks booking={b} />
                  </div>
                  <div
                    style={{
                      fontSize: "0.8rem",
                      color: "var(--admin-dimmer)",
                      marginTop: "0.2rem",
                    }}
                  >
                    {b.serviceName}
                  </div>
                  {stylistRequestOf(b) && (
                    <div
                      data-testid={`stylist-${stylistRequestOf(b)}`}
                      style={{ marginTop: "0.25rem", fontSize: "0.75rem", fontWeight: 600, color: "var(--admin-dim)" }}
                    >
                      {stylistRequestOf(b) === "requested"
                        ? "★ Client asked for you, keep with you"
                        : "Client doesn't mind who"}
                    </div>
                  )}
                  {b.consultation && (
                    <div style={{ marginTop: "0.4rem", color: "var(--admin-dim)" }} data-testid="stylist-consultation">
                      <ConsultationAnswers consultation={b.consultation} compact />
                    </div>
                  )}
                  {b.hair && (
                    <div style={{ marginTop: "0.4rem", color: "var(--admin-dim)" }} data-testid="stylist-hair">
                      <HairAnswers hair={b.hair} compact />
                    </div>
                  )}
                  {b.notes && (
                    <div
                      style={{
                        fontSize: "0.78rem",
                        color: "var(--admin-dim)",
                        marginTop: "0.2rem",
                        fontStyle: "italic",
                      }}
                    >
                      {b.notes}
                    </div>
                  )}
                </div>
                <span
                  style={{
                    fontSize: "0.75rem",
                    fontWeight: 500,
                    color: STATUS_COLORS[b.status] ?? "var(--admin-dimmer)",
                  }}
                >
                  {STATUS_LABELS[b.status] ?? b.status}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Summary */}
        {activeBookings.length > 0 && (
          <div
            style={{
              marginTop: "1.25rem",
              padding: "0.75rem 1rem",
              background: "var(--admin-panel)",
              borderRadius: "8px",
              fontSize: "0.82rem",
              color: "var(--admin-dim)",
              display: "flex",
              gap: "1.5rem",
            }}
          >
            <span>{activeBookings.length} bookings</span>
            <span>
              {activeBookings.reduce((sum, b) => sum + b.totalTime, 0)} min
              total
            </span>
          </div>
        )}
      </main>
      <NotificationPopups />
      <CallCentre />
    </div>
  );
};

// Outer wrapper provides contexts
const StylistSchedulePage = () => {
  const { appUser } = useAppUser();

  return (
    <SalonDataProvider>
      <NotificationProvider
        recipientId={appUser?.stylistId ?? appUser?.uid ?? ""}
      >
        <ScheduleInner />
      </NotificationProvider>
    </SalonDataProvider>
  );
};

export default StylistSchedulePage;
