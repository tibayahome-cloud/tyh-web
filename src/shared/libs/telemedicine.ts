import api from "./api";
import { facilityArrivalSource } from "./facilityPage";
import type {
  TechnicalIssueCategory,
  TelemedicineAssignmentBooking,
  TelemedicineHold,
  TelemedicineJitsiHealth,
  TelemedicinePolicy,
  TelemedicineSessionJoin,
  TelemedicineSlot,
  TelemedicineTechnicalIssue
} from "../schemas/telemedicine";
import {
  mapTelemedicineAssignmentBookings,
  mapTelemedicineHold,
  mapTelemedicineJitsiHealth,
  mapTelemedicinePolicy,
  mapTelemedicineSessionJoin,
  mapTelemedicineSlots,
  mapTelemedicineTechnicalIssue,
  mapTelemedicineTechnicalIssues
} from "../schemas/telemedicine";

export type RemoteFacility = {
  id: string;
  name: string;
  facilityType: string | null;
  address: string | null;
  county: string | null;
  facilityServiceId: string;
  priceCents: number;
  currency: string;
  estimateDurationMinutes: number | null;
  earliestAvailableAt: string | null;
  availableSlotCount: number;
  // The zone this facility's appointments are scheduled and displayed in. Null when the API
  // did not send one, so callers fall back explicitly rather than silently assuming a default.
  timezone: string | null;
};

// Browsing needs no account, so the clinics, the open times and the policy come from the public routes. They return the
// same shapes as the signed-in routes (open times without the provider count, which nothing here uses).
export const discoverRemoteFacilities = async (
  serviceId: string,
  countryCode?: string,
  options: { ranking?: "earliest_slot" } = {}
): Promise<RemoteFacility[]> => {
  const response = await api.get("/public/telemedicine/facilities", {
    params: {
      service_id: serviceId,
      ...(countryCode ? { country_code: countryCode } : {}),
      ...(options.ranking ? { ranking: options.ranking } : {})
    }
  });
  const payload = (response.data ?? {}) as Record<string, unknown>;
  const data = Array.isArray(payload.data) ? payload.data : [];
  return data
    .map((entry: Record<string, unknown>) => {
      const service = (entry.service ?? {}) as Record<string, unknown>;
      const facilityServiceId = service.facility_service_id;
      if (typeof entry.id !== "string" || typeof facilityServiceId !== "string") {
        return null;
      }
      return {
        id: entry.id,
        name: typeof entry.name === "string" ? entry.name : "",
        facilityType: typeof entry.facility_type === "string" ? entry.facility_type : null,
        address: typeof entry.address === "string" ? entry.address : null,
        county: typeof entry.county === "string" ? entry.county : null,
        facilityServiceId,
        priceCents: typeof service.price_cents === "number" ? service.price_cents : 0,
        currency: typeof service.currency === "string" ? service.currency : "KES",
        estimateDurationMinutes:
          typeof service.estimate_duration_minutes === "number" ? service.estimate_duration_minutes : null,
        earliestAvailableAt: typeof entry.earliest_available_at === "string" ? entry.earliest_available_at : null,
        availableSlotCount: typeof entry.available_slot_count === "number" ? entry.available_slot_count : 0,
        timezone: typeof entry.timezone === "string" && entry.timezone ? entry.timezone : null
      } satisfies RemoteFacility;
    })
    .filter((entry): entry is RemoteFacility => Boolean(entry));
};

export type AvailableSlotsResult = {
  slots: TelemedicineSlot[];
  // The facility's scheduling zone, travelling with the instants it explains. start_at and
  // end_at are UTC; pairing them with the wrong zone is the bug this closes, so the two are
  // returned together rather than resolved separately by each caller.
  timezone: string | null;
};

export const fetchAvailableSlots = async (
  facilityId: string,
  facilityServiceId: string,
  startDate: string,
  endDate?: string
): Promise<AvailableSlotsResult> => {
  const response = await api.get(`/public/telemedicine/facilities/${facilityId}/available-slots`, {
    params: {
      facility_service_id: facilityServiceId,
      start_date: startDate,
      end_date: endDate ?? startDate
    }
  });
  const meta = (response.data?.meta ?? {}) as Record<string, unknown>;
  return {
    slots: mapTelemedicineSlots(response.data?.data),
    timezone: typeof meta.timezone === "string" && meta.timezone ? meta.timezone : null
  };
};

export const createHold = async (
  facilityId: string,
  input: { facilityServiceId: string; startAt: string; idempotencyKey?: string }
): Promise<TelemedicineHold> => {
  // Credited to the facility's link or QR code when this tab came from its page (see recordFacilityVisit).
  const source = facilityArrivalSource(facilityId);
  const response = await api.post(`/facilities/${facilityId}/telemedicine/holds`, {
    facility_service_id: input.facilityServiceId,
    start_at: input.startAt,
    idempotency_key: input.idempotencyKey,
    ...(source ? { source } : {})
  });
  const hold = mapTelemedicineHold(response.data?.data);
  if (!hold) {
    throw new Error("Failed to create telemedicine hold");
  }
  return hold;
};

export const getHold = async (holdId: string): Promise<TelemedicineHold> => {
  const response = await api.get(`/telemedicine/holds/${holdId}`);
  const hold = mapTelemedicineHold(response.data?.data);
  if (!hold) {
    throw new Error("Telemedicine hold not found");
  }
  return hold;
};

export const releaseHold = async (holdId: string): Promise<TelemedicineHold> => {
  const response = await api.post(`/telemedicine/holds/${holdId}/release`);
  const hold = mapTelemedicineHold(response.data?.data);
  if (!hold) {
    throw new Error("Failed to release telemedicine hold");
  }
  return hold;
};

export const initiateHoldPayment = async (
  holdId: string,
  options: {
    phone?: string;
    method?: string;
    preference?: { preferredGender?: string | null; preferredLanguage?: string | null; note?: string | null };
  } = {}
): Promise<{ hold: TelemedicineHold; paymentId?: string; paymentStatus?: string }> => {
  const response = await api.post(`/telemedicine/holds/${holdId}/payment`, {
    phone: options.phone,
    method: options.method,
    ...(options.preference ? {
      preference: {
        preferred_gender: options.preference.preferredGender ?? null,
        preferred_language: options.preference.preferredLanguage ?? null,
        note: options.preference.note ?? null
      }
    } : {})
  });
  const hold = mapTelemedicineHold(response.data?.data);
  if (!hold) {
    throw new Error("Failed to initiate telemedicine payment");
  }
  return {
    hold,
    paymentId: response.data?.meta?.payment_id,
    paymentStatus: response.data?.meta?.payment_status
  };
};

export const joinSession = async (bookingId: string): Promise<TelemedicineSessionJoin> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/session/join`);
  const join = mapTelemedicineSessionJoin(response.data?.data);
  if (!join) {
    throw new Error("Failed to join telemedicine session");
  }
  return join;
};

// Call only once Jitsi actually reports a successful connection (videoConferenceJoined) --
// issuing a token above proves authorization, not that the participant ever reached the room.
export const confirmSessionJoin = async (bookingId: string): Promise<{ sessionId: string; status: string }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/session/confirm-join`);
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    sessionId: typeof data.session_id === "string" ? data.session_id : "",
    status: typeof data.status === "string" ? data.status : ""
  };
};

export const endSession = async (
  bookingId: string
): Promise<{ sessionId: string; status: string; endedAt: string | null }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/session/end`);
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    sessionId: typeof data.session_id === "string" ? data.session_id : "",
    status: typeof data.status === "string" ? data.status : "",
    endedAt: typeof data.ended_at === "string" ? data.ended_at : null
  };
};

export const reportNoShow = async (
  bookingId: string
): Promise<{ disputeId: string; disputeType: string; status: string; bookingStatus: string }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/no-show`);
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    disputeId: typeof data.dispute_id === "string" ? data.dispute_id : "",
    disputeType: typeof data.dispute_type === "string" ? data.dispute_type : "",
    status: typeof data.status === "string" ? data.status : "",
    bookingStatus: typeof data.booking_status === "string" ? data.booking_status : ""
  };
};

export const fetchAssignmentQueue = async (): Promise<TelemedicineAssignmentBooking[]> => {
  const response = await api.get("/telemedicine/assignments");
  return mapTelemedicineAssignmentBookings(response.data?.data);
};

export const assignProvider = async (
  bookingId: string,
  providerUserId: string
): Promise<{ id: string; status: string; providerUserId: string | null }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/assign`, {
    provider_user_id: providerUserId
  });
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    id: typeof data.id === "string" ? data.id : bookingId,
    status: typeof data.status === "string" ? data.status : "",
    providerUserId: typeof data.provider_user_id === "string" ? data.provider_user_id : null
  };
};

export const proposeRebooking = async (
  bookingId: string,
  proposedStartAt: string,
  reason?: string
): Promise<{ id: string; proposedStartAt: string; expiresAt: string }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/rebookings`, {
    proposed_start_at: proposedStartAt,
    ...(reason?.trim() ? { reason: reason.trim() } : {})
  });
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    id: typeof data.id === "string" ? data.id : "",
    proposedStartAt: typeof data.proposed_start_at === "string" ? data.proposed_start_at : proposedStartAt,
    expiresAt: typeof data.expires_at === "string" ? data.expires_at : ""
  };
};

export const reassignProvider = async (
  bookingId: string,
  providerUserId: string,
  reason?: string
): Promise<{ id: string; status: string; providerUserId: string | null }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/reassign`, {
    provider_user_id: providerUserId,
    ...(reason?.trim() ? { reason: reason.trim() } : {})
  });
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    id: typeof data.id === "string" ? data.id : bookingId,
    status: typeof data.status === "string" ? data.status : "",
    providerUserId: typeof data.provider_user_id === "string" ? data.provider_user_id : null
  };
};

export const fetchTelemedicinePolicy = async (): Promise<TelemedicinePolicy> => {
  const response = await api.get("/public/telemedicine/policy");
  const policy = mapTelemedicinePolicy(response.data?.data);
  if (!policy) {
    throw new Error("Failed to load telemedicine policy");
  }
  return policy;
};

export const fetchJitsiHealth = async (): Promise<TelemedicineJitsiHealth> => {
  // The backend returns 503 (not 200) when Jitsi is degraded, with a populated body describing
  // why -- that's a valid, informative result, not a request failure, so it must resolve instead
  // of rejecting like a real error (auth failure, network drop) would.
  const response = await api.get("/admin/telemedicine/jitsi-health", {
    validateStatus: (status) => (status >= 200 && status < 300) || status === 503
  });
  const health = mapTelemedicineJitsiHealth(response.data?.data);
  if (!health) {
    throw new Error("Failed to load Jitsi health status");
  }
  return health;
};

export const reportTechnicalIssue = async (
  bookingId: string,
  input: { category: TechnicalIssueCategory; description: string }
): Promise<TelemedicineTechnicalIssue> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/technical-issues`, {
    category: input.category,
    description: input.description
  });
  const issue = mapTelemedicineTechnicalIssue(response.data?.data);
  if (!issue) {
    throw new Error("Failed to report the technical issue");
  }
  return issue;
};

export const fetchTechnicalIssues = async (): Promise<TelemedicineTechnicalIssue[]> => {
  const response = await api.get("/telemedicine/technical-issues");
  return mapTelemedicineTechnicalIssues(response.data?.data);
};

export const reviewTechnicalIssue = async (
  issueId: string,
  input: { status: "under_review" | "resolved"; adminNote?: string }
): Promise<TelemedicineTechnicalIssue> => {
  const response = await api.patch(`/telemedicine/technical-issues/${issueId}`, {
    status: input.status,
    admin_note: input.adminNote
  });
  const issue = mapTelemedicineTechnicalIssue(response.data?.data);
  if (!issue) {
    throw new Error("Failed to update the technical issue");
  }
  return issue;
};

export const leaveSession = async (bookingId: string): Promise<{ sessionId: string; status: string }> => {
  const response = await api.post(`/telemedicine/bookings/${bookingId}/session/leave`);
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  return {
    sessionId: typeof data.session_id === "string" ? data.session_id : "",
    status: typeof data.status === "string" ? data.status : ""
  };
};

/** The call page says it is still connected. Sent every 25 seconds once the join is confirmed; failures are ignored. */
export const sendSessionHeartbeat = (bookingId: string) =>
  api.post(`/telemedicine/bookings/${bookingId}/session/heartbeat`, {});

export type ParticipantPresenceState = "in_call" | "left" | "no_signal" | "not_joined";
export type ConsultationPresenceSummary = "both_in_call" | "provider_only" | "client_only" | "nobody" | "ended";

export type ParticipantPresence = {
  // A value the page does not know yet stays a string, so a newer server never breaks the page.
  state: ParticipantPresenceState | string;
  joinedAt: string | null;
  lastSeenAt: string | null;
  leftAt: string | null;
};

export type ConsultationPresence = {
  sessionStatus: string;
  ended: boolean;
  client: ParticipantPresence;
  provider: ParticipantPresence;
  summary: ConsultationPresenceSummary | string;
};

const presenceText = (value: unknown) => (typeof value === "string" && value ? value : null);

const mapParticipantPresence = (value: unknown): ParticipantPresence => {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    // Missing data is "unknown", never a confident "not joined".
    state: presenceText(raw.state) ?? "unknown",
    joinedAt: presenceText(raw.joined_at),
    lastSeenAt: presenceText(raw.last_seen_at),
    leftAt: presenceText(raw.left_at)
  };
};

/** Who is in each consultation right now, for admins. Bookings without a session, or outside the admin's scope, are absent. */
export const fetchConsultationPresence = async (bookingIds: string[]): Promise<Record<string, ConsultationPresence>> => {
  if (bookingIds.length === 0) return {};
  const response = await api.get("/telemedicine/presence", { params: { booking_ids: bookingIds.join(",") } });
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  const result: Record<string, ConsultationPresence> = {};
  for (const [bookingId, value] of Object.entries(data)) {
    const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    result[bookingId] = {
      sessionStatus: presenceText(raw.session_status) ?? "",
      ended: Boolean(raw.ended),
      client: mapParticipantPresence(raw.client),
      provider: mapParticipantPresence(raw.provider),
      summary: presenceText(raw.summary) ?? "unknown"
    };
  }
  return result;
};
