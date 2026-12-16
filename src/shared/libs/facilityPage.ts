import api from "./api";
import { isNativePlatform } from "./capacitor";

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

/** The facility's current link name for a QR short code (codes never change; link names can). */
export const fetchFacilitySlugByCode = async (code: string): Promise<string> => {
  const response = await api.get(`/public/facilities/by-code/${encodeURIComponent(code)}`);
  const slug = str(((response.data as { data?: Record<string, unknown> } | undefined)?.data ?? {}).slug);
  if (!slug) throw Object.assign(new Error("No facility page for this code"), { response: { status: 404 } });
  return slug;
};

/** What a facility admin shares: its page link, the short link its QR code points at, and whether either works yet. */
export type FacilityPublicLink = {
  slug: string;
  code: string;
  path: string;
  shortPath: string;
  /** The facility is approved and not suspended, so its page can be shown. */
  listed: boolean;
  /** Facility pages are switched on for the whole platform. */
  pagesEnabled: boolean;
};

export const mapFacilityPublicLink = (value: unknown): FacilityPublicLink => {
  const row = (value ?? {}) as Record<string, unknown>;
  return {
    slug: str(row.slug),
    code: str(row.code),
    path: str(row.path),
    shortPath: str(row.short_path),
    listed: row.listed === true,
    pagesEnabled: row.pages_enabled === true
  };
};

export const fetchFacilityPublicLink = async (facilityId: string): Promise<FacilityPublicLink> => {
  const response = await api.get(`/facilities/${encodeURIComponent(facilityId)}/public-link`);
  return mapFacilityPublicLink((response.data as { data?: unknown } | undefined)?.data);
};

/** Super admin: switch facility pages on or off for every facility. */
export const setFacilityPagesEnabled = async (enabled: boolean): Promise<boolean> => {
  const response = await api.put("/facilities/public-pages", { enabled });
  return ((response.data as { data?: { enabled?: unknown } } | undefined)?.data?.enabled ?? false) === true;
};

export const PUBLIC_SITE_ORIGIN = "https://tibayahome.com";

/**
 * The public site's address for links people share. In the browser that is the site itself. Inside the Android app the
 * page address is the app's own (https://localhost), which means nothing to anyone else, so the public site is used.
 */
export const publicSiteOrigin = () => {
  if (isNativePlatform()) return PUBLIC_SITE_ORIGIN;
  const { protocol, origin } = window.location;
  return protocol === "http:" || protocol === "https:" ? origin : PUBLIC_SITE_ORIGIN;
};
