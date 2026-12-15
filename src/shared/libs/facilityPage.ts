import api from "./api";

/**
 * A facility's public page: what a patient sees after scanning the facility's QR code or opening its link. Public facts
 * only (the server sends no phone numbers, emails, addresses or staff).
 */
export type FacilityPageService = {
  serviceId: string;
  serviceKey: string;
  name: string;
  priceCents: number;
  currency: string;
  /** Video consultations only: how long the consultation is. */
  estimateMinutes: number | null;
};

export type FacilityPage = {
  id: string;
  slug: string;
  name: string;
  facilityType: string;
  county: string;
  videoServices: FacilityPageService[];
  homeServices: FacilityPageService[];
};

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

const mapService = (value: unknown): FacilityPageService | null => {
  const row = (value ?? {}) as Record<string, unknown>;
  const serviceKey = str(row.service_key);
  const priceCents = num(row.price_cents);
  if (!serviceKey || priceCents === null) return null;
  return {
    serviceId: str(row.service_id),
    serviceKey,
    name: str(row.name) || serviceKey,
    priceCents,
    currency: str(row.currency) || "KES",
    estimateMinutes: num(row.estimate_minutes)
  };
};

const mapServices = (value: unknown) =>
  (Array.isArray(value) ? value : []).map(mapService).filter((item): item is FacilityPageService => item !== null);

export const mapFacilityPage = (value: unknown): FacilityPage => {
  const row = (value ?? {}) as Record<string, unknown>;
  return {
    id: str(row.id),
    slug: str(row.slug),
    name: str(row.name),
    facilityType: str(row.facility_type),
    county: str(row.county),
    videoServices: mapServices(row.video_services),
    homeServices: mapServices(row.home_services)
  };
};

export const fetchFacilityPage = async (slug: string): Promise<FacilityPage> => {
  const response = await api.get(`/public/facilities/${encodeURIComponent(slug)}`);
  return mapFacilityPage((response.data as { data?: unknown } | undefined)?.data);
};

/** True when the server says there is no such page (unknown link, facility not listed, or pages switched off). */
export const isFacilityPageMissing = (error: unknown) =>
  (error as { response?: { status?: number } } | null)?.response?.status === 404;

const FACILITY_TYPE_LABELS: Record<string, string> = {
  hospital: "Hospital",
  clinic: "Clinic",
  agency: "Home care agency",
  other: "Health facility"
};

export const facilityTypeLabel = (value: string) => FACILITY_TYPE_LABELS[value] ?? "Health facility";
