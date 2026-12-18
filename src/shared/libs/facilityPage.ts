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

/** How a visitor reached a facility's page: its printed QR code (`/q/<code>` adds `?from=qr`) or its link. */
export type FacilityLinkSource = "qr" | "link";

export const linkSourceFrom = (search: string): FacilityLinkSource =>
  new URLSearchParams(search).get("from") === "qr" ? "qr" : "link";

/** The facility's own admin opening their page from the Share card: not a patient, so not counted. */
export const PREVIEW_QUERY = "from=preview";
export const isPreviewVisit = (search: string) => new URLSearchParams(search).get("from") === "preview";

const VISIT_KEY_PREFIX = "tyh.facilityVisit:";
const ARRIVAL_KEY = "tyh.facilityArrival";
// Long enough to sign up and pay; short enough that a booking days later is not credited to an old visit.
const ARRIVAL_TTL_MS = 2 * 60 * 60 * 1000;

const session = (): Storage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null; // storage blocked (private mode, strict settings): counting is best effort
  }
};

/**
 * Count this visit once per browser tab, and remember the facility so a booking made with it can say it came through
 * the link. Sends only the source; the server stores a number per day and nothing about the visitor. Never throws: a
 * visit that could not be counted must not disturb the page.
 */
export const recordFacilityVisit = async (page: { id: string; slug: string }, source: FacilityLinkSource) => {
  const storage = session();
  try {
    // A QR scan is the stronger signal: opening the same facility's link again in this tab keeps it as qr.
    const kept = facilityArrivalSource(page.id) === "qr" ? "qr" : source;
    storage?.setItem(ARRIVAL_KEY, JSON.stringify({ facilityId: page.id, source: kept, at: Date.now() }));
  } catch {
    // ignore
  }
  const visitKey = `${VISIT_KEY_PREFIX}${page.slug}`;
  if (storage?.getItem(visitKey)) return;
  // Marked before sending, so a second mount (React's StrictMode) sees it at once; cleared again if sending failed, so
  // the next load in this tab tries again.
  try {
    storage?.setItem(visitKey, "1");
  } catch {
    // ignore
  }
  try {
    await api.post(`/public/facilities/${encodeURIComponent(page.slug)}/visits`, { source });
  } catch {
    try {
      storage?.removeItem(visitKey);
    } catch {
      // ignore
    }
  }
};

/** "qr" or "link" when this tab arrived at this facility's page recently, so a hold with it is credited to the link. */
export const facilityArrivalSource = (facilityId: string): FacilityLinkSource | null => {
  try {
    const raw = session()?.getItem(ARRIVAL_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { facilityId?: unknown; source?: unknown; at?: unknown };
    if (value.facilityId !== facilityId || typeof value.at !== "number") return null;
    if (Date.now() - value.at > ARRIVAL_TTL_MS) return null;
    return value.source === "qr" || value.source === "link" ? value.source : null;
  } catch {
    return null;
  }
};

/** Visits and bookings from a facility's link and QR code, per day, for its admins. */
export type FacilityLinkStatsDay = { date: string; qrVisits: number; linkVisits: number; bookings: number; limited: boolean };

export type FacilityLinkStats = {
  days: number;
  timezone: string;
  from: string;
  to: string;
  totals: { qrVisits: number; linkVisits: number; visits: number; qrBookings: number; linkBookings: number; bookings: number };
  /** Some day reached the server's daily counting limit, so its number is not the whole story. */
  limited: boolean;
  /** One row per day, oldest first, ending today. */
  daily: FacilityLinkStatsDay[];
};

const count = (value: unknown) => {
  const n = num(value);
  return n !== null && n > 0 ? Math.floor(n) : 0;
};

export const mapFacilityLinkStats = (value: unknown): FacilityLinkStats => {
  const row = (value ?? {}) as Record<string, unknown>;
  const totals = (row.totals ?? {}) as Record<string, unknown>;
  const daily = (Array.isArray(row.daily) ? row.daily : []).map((item) => {
    const day = (item ?? {}) as Record<string, unknown>;
    return {
      date: str(day.date),
      qrVisits: count(day.qr_visits),
      linkVisits: count(day.link_visits),
      bookings: count(day.bookings),
      limited: day.limited === true
    };
  });
  return {
    days: count(row.days) || daily.length,
    timezone: str(row.timezone) || "Africa/Nairobi",
    from: str(row.from),
    to: str(row.to),
    totals: {
      qrVisits: count(totals.qr_visits),
      linkVisits: count(totals.link_visits),
      visits: count(totals.visits),
      qrBookings: count(totals.qr_bookings),
      linkBookings: count(totals.link_bookings),
      bookings: count(totals.bookings)
    },
    limited: row.limited === true,
    daily: daily.filter((day) => day.date).sort((a, b) => a.date.localeCompare(b.date))
  };
};

export const fetchFacilityLinkStats = async (facilityId: string): Promise<FacilityLinkStats> => {
  const response = await api.get(`/facilities/${encodeURIComponent(facilityId)}/link-stats`);
  return mapFacilityLinkStats((response.data as { data?: unknown } | undefined)?.data);
};
