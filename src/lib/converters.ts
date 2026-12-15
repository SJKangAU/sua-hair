// converters.ts
// Defensive Firestore data converters.
// Every read site that spreads doc.data() into a typed object is a silent
// runtime type failure waiting for a document that doesn't match the
// interface (hand-edited docs, pre-migration records, missing optionals).
// These converters apply safe defaults at the read boundary so downstream
// code can trust the shape.
//
// Applied so far: useBookings.ts, BookingForm.tsx (phone lookup).
// Remaining sites for follow-up migration: useBookingAvailability.ts (×3),
// StylistSchedulePage.tsx, AnalyticsPage.tsx, ClientSearch.tsx, plus
// dedicated converters for stylists/services/notifications/waitlist.

import type {
  FirestoreDataConverter,
  QueryDocumentSnapshot,
  SnapshotOptions,
} from "firebase/firestore";
import type { Booking } from "../types";

export const bookingConverter: FirestoreDataConverter<Booking> = {
  // Writes pass through untouched — creation sites build complete objects.
  // The doc ID lives on the reference, never as a field.
  toFirestore: (booking: Booking) => {
    const data: Record<string, unknown> = { ...booking };
    delete data.id;
    return data;
  },

  fromFirestore: (
    snapshot: QueryDocumentSnapshot,
    options?: SnapshotOptions,
  ): Booking => {
    const d = snapshot.data(options);
    return {
      id: snapshot.id,
      bookingRef: d.bookingRef,
      customerName: d.customerName ?? "",
      customerNameLower: d.customerNameLower,
      customerPhone: d.customerPhone ?? "",
      stylistId: d.stylistId ?? "",
      stylistName: d.stylistName ?? "",
      stylistLevel: d.stylistLevel ?? "junior",
      services: d.services,
      serviceId: d.serviceId ?? "",
      serviceName: d.serviceName ?? "",
      servicePrice: d.servicePrice ?? 0,
      activeTime: d.activeTime ?? 0,
      restTime: d.restTime ?? 0,
      totalTime: d.totalTime ?? d.activeTime ?? 0,
      phases: Array.isArray(d.phases) ? d.phases : undefined,
      segments: Array.isArray(d.segments) ? d.segments : undefined,
      returnTime: d.returnTime,
      date: d.date ?? "",
      time: d.time ?? "",
      notes: d.notes ?? "",
      status: d.status ?? "pending",
      arrivedAt: d.arrivedAt,
      restoreStatus: d.restoreStatus,
      history: Array.isArray(d.history) ? d.history : undefined,
      flagged: d.flagged ?? false,
      flagReason: d.flagReason ?? "",
      bookingType: d.bookingType ?? "customer",
      blockReason: d.blockReason,
      traineeId: d.traineeId,
      traineeName: d.traineeName,
      trainingTopic: d.trainingTopic,
      // a request to move a confirmed booking (FR-028) and who cancelled it
      replacesBookingId: d.replacesBookingId,
      replacesSummary: d.replacesSummary,
      cancelledBy: d.cancelledBy,
      marketingConsent: d.marketingConsent === true ? true : undefined,
      // the client record this booking belongs to, and a colour booking's consultation (the salon rings first)
      clientId: d.clientId,
      needsConsultation: d.needsConsultation === true ? true : undefined,
      consultation: d.consultation && typeof d.consultation === "object" ? d.consultation : undefined,
      // "Your hair": current and desired hair as the client chose them (labels frozen at booking)
      hair: d.hair && typeof d.hair === "object" && Array.isArray(d.hair.sections) ? d.hair : undefined,
      // the salon rings before confirming: approval waits, and the owner is asked before skipping it
      callStatus: d.callStatus,
      photos: Array.isArray(d.photos) ? d.photos : undefined,
      // the heart (the client asked for this stylist) and the staff-only note on the appointment (DEC-084, DEC-085)
      requestedStylist: d.requestedStylist === true ? true : undefined,
      staffNote: typeof d.staffNote === "string" && d.staffNote ? d.staffNote : undefined,
      staffNoteBy: typeof d.staffNoteBy === "string" ? d.staffNoteBy : undefined,
      staffNoteByUid: typeof d.staffNoteByUid === "string" ? d.staffNoteByUid : undefined,
      staffNoteAt: typeof d.staffNoteAt === "string" ? d.staffNoteAt : undefined,
      createdAt: d.createdAt ?? "",
    };
  },
};
