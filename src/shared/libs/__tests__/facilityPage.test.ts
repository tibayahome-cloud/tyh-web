import { describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ value: false }));
vi.mock("../capacitor", () => ({ isNativePlatform: () => native.value }));

import { facilityTypeLabel, isFacilityPageMissing, mapFacilityPage, publicSiteOrigin } from "../facilityPage";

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
