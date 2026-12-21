import api from "./api";
import { mapTelemedicineSessionJoin, type TelemedicineSessionJoin } from "../schemas/telemedicine";

/**
 * A patient booked over the phone joins from the link in their SMS: no account, no sign-in. The token stands in for the
 * booking's own client, for that booking only, and the API applies the same rules as a signed-in join.
 */

export type JoinLinkState = "too_early" | "open" | "ended" | "not_confirmed" | "cancelled";

export type JoinLinkDetails = {
  state: JoinLinkState;
  patientFirstName: string;
  service: string;
  doctor: string | null;
  facility: string | null;
  timezone: string;
  scheduledAt: string | null;
  durationMinutes: number;
  opensAt: string | null;
  closesAt: string | null;
};

const base = (token: string) => `/public/telemedicine/join/${encodeURIComponent(token)}`;

export const fetchJoinLink = async (token: string): Promise<JoinLinkDetails> => {
  const response = await api.get(base(token));
  const raw = (response.data?.data ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  return {
    state: (raw.state as JoinLinkState) ?? "cancelled",
    patientFirstName: text(raw.patient_first_name) ?? "",
    service: text(raw.service) ?? "Video consultation",
    doctor: text(raw.doctor),
    facility: text(raw.facility),
    timezone: text(raw.timezone) ?? "Africa/Nairobi",
    scheduledAt: text(raw.scheduled_at),
    durationMinutes: typeof raw.duration_minutes === "number" ? raw.duration_minutes : 30,
    opensAt: text(raw.opens_at),
    closesAt: text(raw.closes_at)
  };
};

export const joinByLink = async (token: string): Promise<TelemedicineSessionJoin> => {
  const response = await api.post(`${base(token)}/session`);
  const join = mapTelemedicineSessionJoin(response.data?.data);
  if (!join) throw new Error("Failed to join the consultation");
  return join;
};

export const confirmJoinedByLink = (token: string) => api.post(`${base(token)}/session/confirm-join`, {});
export const leaveByLink = (token: string) => api.post(`${base(token)}/session/leave`, {});
export const heartbeatByLink = (token: string) => api.post(`${base(token)}/session/heartbeat`, {});
