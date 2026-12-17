import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ value: false }));
vi.mock("../capacitor", () => ({ isNativePlatform: () => native.value }));

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../api", () => ({ default: api }));

import {
  facilityArrivalSource,
  facilityTypeLabel,
  isFacilityPageMissing,
  isPreviewVisit,
  linkSourceFrom,
  mapFacilityLinkStats,
  mapFacilityPage,
  publicSiteOrigin,
  recordFacilityVisit
} from "../facilityPage";
import { createHold } from "../telemedicine";

describe("facility page data", () => {
  it("reads the server's answer and drops services it cannot price", () => {
    const page = mapFacilityPage({
      id: "fac-1",
      slug: "sample-clinic",
      name: "Sample Clinic",
      facility_type: "hospital",
      county: "Nairobi",
      video_services: [
        { service_id: "s1", service_key: "gp", name: "GP", price_cents: 50000, currency: "KES", estimate_minutes: 30 },
        { service_id: "s2", service_key: "broken", name: "No price" }
      ],
      home_services: "not a list"
    });

    expect(page).toMatchObject({ id: "fac-1", slug: "sample-clinic", name: "Sample Clinic", facilityType: "hospital", county: "Nairobi" });
    expect(page.videoServices).toEqual([
      { serviceId: "s1", serviceKey: "gp", name: "GP", priceCents: 50000, currency: "KES", estimateMinutes: 30 }
    ]);
    expect(page.homeServices).toEqual([]);
  });

  it("names facility types in plain words", () => {
    expect(facilityTypeLabel("agency")).toBe("Home care agency");
    expect(facilityTypeLabel("something-new")).toBe("Health facility");
  });

  it("knows a missing page from other failures", () => {
    expect(isFacilityPageMissing({ response: { status: 404 } })).toBe(true);
    expect(isFacilityPageMissing(new Error("Network Error"))).toBe(false);
  });

  it("shares the site's own address in a browser, and the public site's inside the Android app", () => {
    native.value = false;
    expect(publicSiteOrigin()).toBe(window.location.origin);
    native.value = true;
    expect(publicSiteOrigin()).toBe("https://tibayahome.com");
  });
});

describe("counting a facility page visit", () => {
  const PAGE = { id: "fac-1", slug: "sample-clinic" };
  const HOLD = { id: "hold-1", facility_id: "fac-1", facility_service_id: "fs-1", status: "active", start_at: "2026-12-18T07:00:00Z", end_at: "2026-12-18T07:30:00Z", expires_at: "2026-12-17T07:10:00Z" };

  beforeEach(() => {
    window.sessionStorage.clear();
    api.post.mockReset();
    api.post.mockResolvedValue({ data: { data: HOLD } });
  });
  afterEach(() => vi.useRealTimers());

  it("knows a QR scan from a link", () => {
    expect(linkSourceFrom("?from=qr")).toBe("qr");
    expect(linkSourceFrom("")).toBe("link");
    expect(linkSourceFrom("?from=somewhere")).toBe("link");
  });

  it("counts a visit once per tab and sends nothing but the source", async () => {
    await recordFacilityVisit(PAGE, "qr");
    await recordFacilityVisit(PAGE, "qr");

    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/public/facilities/sample-clinic/visits", { source: "qr" });
  });

  it("never lets a failed count disturb the page, and tries again on the next load", async () => {
    api.post.mockRejectedValueOnce(new Error("Network Error"));
    await expect(recordFacilityVisit(PAGE, "link")).resolves.toBeUndefined();
    await recordFacilityVisit(PAGE, "link");

    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("keeps a QR scan as the source when the same facility's link is opened later in the tab", async () => {
    await recordFacilityVisit(PAGE, "qr");
    await recordFacilityVisit(PAGE, "link");
    expect(facilityArrivalSource("fac-1")).toBe("qr");

    await recordFacilityVisit({ id: "fac-2", slug: "other-clinic" }, "link");
    expect(facilityArrivalSource("fac-2")).toBe("link");
    expect(facilityArrivalSource("fac-1")).toBeNull();
  });

  it("knows the facility's own preview from a patient's visit", () => {
    expect(isPreviewVisit("?from=preview")).toBe(true);
    expect(isPreviewVisit("?from=qr")).toBe(false);
  });

  it("credits a hold with the same facility to the link, but not one with another facility or one much later", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T08:00:00Z"));
    await recordFacilityVisit(PAGE, "qr");

    expect(facilityArrivalSource("fac-1")).toBe("qr");
    expect(facilityArrivalSource("fac-2")).toBeNull();

    await createHold("fac-1", { facilityServiceId: "fs-1", startAt: HOLD.start_at });
    expect(api.post).toHaveBeenLastCalledWith("/facilities/fac-1/telemedicine/holds", expect.objectContaining({ source: "qr" }));

    await createHold("fac-2", { facilityServiceId: "fs-9", startAt: HOLD.start_at });
    expect(api.post.mock.calls.at(-1)?.[1]).not.toHaveProperty("source");

    vi.setSystemTime(new Date("2026-12-17T10:30:00Z"));
    expect(facilityArrivalSource("fac-1")).toBeNull();
  });

  it("reads the link counts oldest day first, and drops rows it cannot place", () => {
    const stats = mapFacilityLinkStats({
      days: 30,
      timezone: "Africa/Nairobi",
      from: "2026-11-18",
      to: "2026-12-17",
      totals: { qr_visits: 4, link_visits: 2, visits: 6, qr_bookings: 1, link_bookings: 0, bookings: 1 },
      limited: true,
      daily: [
        { date: "2026-12-17", qr_visits: 4, link_visits: "2", bookings: -1, limited: true },
        { qr_visits: 1 },
        { date: "2026-12-16", qr_visits: 0, link_visits: 0, bookings: 0 }
      ]
    });

    expect(stats.totals).toEqual({ qrVisits: 4, linkVisits: 2, visits: 6, qrBookings: 1, linkBookings: 0, bookings: 1 });
    expect(stats.limited).toBe(true);
    expect(stats.daily).toEqual([
      { date: "2026-12-16", qrVisits: 0, linkVisits: 0, bookings: 0, limited: false },
      { date: "2026-12-17", qrVisits: 4, linkVisits: 0, bookings: 0, limited: true }
    ]);
  });
});
