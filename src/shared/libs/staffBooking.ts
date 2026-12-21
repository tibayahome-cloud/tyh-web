import api from "./api";

/**
 * A super admin books a video consultation for someone on the phone. These calls are refused for anyone else by the API.
 */

export type CallerLookup = {
  phone: string;
  patient: { id: string; name: string } | null;
  /** The number belongs to a staff member: it cannot be booked as a patient (their name is not shown). */
  staffAccount: boolean;
};

export const findCaller = async (phone: string): Promise<CallerLookup> => {
  const response = await api.get("/telemedicine/staff/patients", { params: { phone } });
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  const patient = data.patient as { id?: unknown; name?: unknown } | null;
  return {
    phone: typeof data.phone === "string" ? data.phone : phone,
    patient: patient && typeof patient.id === "string" ? { id: patient.id, name: typeof patient.name === "string" ? patient.name : "" } : null,
    staffAccount: data.staff_account === true
  };
};

export type SlotDoctor = { providerUserId: string; name: string };

export const fetchSlotDoctors = async (facilityId: string, facilityServiceId: string, startAt: string): Promise<SlotDoctor[]> => {
  const response = await api.get("/telemedicine/staff/slot-doctors", {
    params: { facility_id: facilityId, facility_service_id: facilityServiceId, start_at: startAt }
  });
  const rows = Array.isArray(response.data?.data) ? response.data.data : [];
  return rows
    .filter((row: Record<string, unknown>) => typeof row.provider_user_id === "string")
    .map((row: Record<string, unknown>) => ({ providerUserId: row.provider_user_id as string, name: String(row.name ?? "Doctor") }));
};

export type StaffBookingInput = {
  facilityId: string;
  facilityServiceId: string;
  startAt: string;
  providerUserId: string;
  caller: { name: string; phone: string };
  patient: { forSomeoneElse: boolean; name?: string; age?: number | null };
  reason?: string;
  agreedByPhone: boolean;
  idempotencyKey: string;
};

export type StaffBookingResult = {
  bookingId: string;
  priceCents: number;
  currency: string;
  patient: { id: string; name: string; created: boolean };
  holdId: string;
  holdExpiresAt: string;
};

export const createStaffBooking = async (input: StaffBookingInput): Promise<StaffBookingResult> => {
  const response = await api.post("/telemedicine/staff/bookings", {
    facility_id: input.facilityId,
    facility_service_id: input.facilityServiceId,
    start_at: input.startAt,
    provider_user_id: input.providerUserId,
    caller: input.caller,
    patient: input.patient.forSomeoneElse
      ? { for_someone_else: true, name: input.patient.name, age: input.patient.age ?? null }
      : { for_someone_else: false },
    reason: input.reason || undefined,
    agreed_by_phone: input.agreedByPhone,
    idempotency_key: input.idempotencyKey
  });
  const data = response.data?.data ?? {};
  return {
    bookingId: String(data.booking_id),
    priceCents: Number(data.price_cents ?? 0),
    currency: String(data.currency ?? "KES"),
    patient: { id: String(data.patient?.id ?? ""), name: String(data.patient?.name ?? ""), created: Boolean(data.patient?.created) },
    holdId: String(data.hold?.id ?? ""),
    holdExpiresAt: String(data.hold?.expires_at ?? "")
  };
};

export type StaffPaymentState = {
  state: "none" | "sending" | "waiting" | "paid" | "failed" | "exhausted" | "expired";
  amountCents: number;
  currency: string;
  payerPhone: string | null;
  promptsSent: number;
  maxPrompts: number;
  canResendAt: string | null;
  failure: string | null;
  sendingStuck: boolean;
  slotHeld: boolean;
  slotHeldUntil: string | null;
  bookingStatus: string;
};

const mapPayment = (raw: Record<string, unknown>): StaffPaymentState => ({
  state: (raw.state as StaffPaymentState["state"]) ?? "none",
  amountCents: Number(raw.amount_cents ?? 0),
  currency: String(raw.currency ?? "KES"),
  payerPhone: typeof raw.payer_phone === "string" ? raw.payer_phone : null,
  promptsSent: Number(raw.prompts_sent ?? 0),
  maxPrompts: Number(raw.max_prompts ?? 3),
  canResendAt: typeof raw.can_resend_at === "string" ? raw.can_resend_at : null,
  failure: typeof raw.failure === "string" ? raw.failure : null,
  sendingStuck: raw.sending_stuck === true,
  slotHeld: raw.slot_held === true,
  slotHeldUntil: typeof raw.slot_held_until === "string" ? raw.slot_held_until : null,
  bookingStatus: String(raw.booking_status ?? "")
});

export const fetchStaffPayment = async (bookingId: string): Promise<StaffPaymentState> => {
  const response = await api.get(`/telemedicine/staff/bookings/${bookingId}/payment`);
  return mapPayment(response.data?.data ?? {});
};

export const sendStaffPaymentPrompt = async (bookingId: string, phone: string): Promise<StaffPaymentState> => {
  const response = await api.post(`/telemedicine/staff/bookings/${bookingId}/payment`, { phone });
  return mapPayment(response.data?.data ?? {});
};

/** A video consultation staff can book: offered online by at least one clinic now. */
export type FinderService = {
  id: string;
  name: string;
  description: string;
  tags: string[];
  specialtyId: string;
  specialty: string;
  categoryId: string | null;
  fromPriceCents: number;
  currency: string;
  bookedLately: number;
};

export type StaffServiceGroup = { id: string; name: string; description: string; specialties: { id: string; name: string }[] };

export type StaffServices = {
  groups: StaffServiceGroup[];
  services: FinderService[];
  popular: string[];
  generalServiceId: string | null;
  notOfferedCount: number;
};

/** What staff can book for a caller: groups, the services a clinic offers online now, quick picks and the fallback. */
export const fetchStaffServices = async (): Promise<StaffServices> => {
  const response = await api.get("/telemedicine/staff/services");
  const data = (response.data?.data ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(data.services) ? (data.services as Record<string, unknown>[]) : [];
  const groups = Array.isArray(data.categories) ? (data.categories as Record<string, unknown>[]) : [];
  return {
    groups: groups.map((group) => ({
      id: String(group.id),
      name: String(group.name ?? ""),
      description: String(group.description ?? ""),
      specialties: Array.isArray(group.specialties)
        ? (group.specialties as Record<string, unknown>[]).map((s) => ({ id: String(s.id), name: String(s.name ?? "") }))
        : []
    })),
    services: rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ""),
      description: String(row.description ?? ""),
      tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
      specialtyId: String(row.specialty_id ?? ""),
      specialty: String(row.specialty ?? ""),
      categoryId: typeof row.category_id === "string" ? row.category_id : null,
      fromPriceCents: Number(row.from_price_cents ?? 0),
      currency: String(row.currency ?? "KES"),
      bookedLately: Number(row.booked_lately ?? 0)
    })),
    popular: Array.isArray(data.popular) ? data.popular.map(String) : [],
    generalServiceId: typeof data.general_service_id === "string" ? data.general_service_id : null,
    notOfferedCount: Number(data.not_offered_count ?? 0)
  };
};
