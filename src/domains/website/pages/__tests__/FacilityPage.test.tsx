/**
 * A facility's own page, opened from its link or QR code: what can be booked there, with prices, and booking a video
 * consultation with that facility.
 */

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());
const visitMock = vi.hoisted(() => vi.fn());
vi.mock("../../../../shared/libs/facilityPage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../shared/libs/facilityPage")>()),
  fetchFacilityPage: fetchMock,
  recordFacilityVisit: visitMock
}));

import { mapFacilityPage } from "../../../../shared/libs/facilityPage";

import { FacilityPage } from "../FacilityPage";

const PAGE = {
  id: "fac-1",
  slug: "sample-clinic-mombasa",
  name: "Sample Clinic",
  facility_type: "clinic",
  county: "Mombasa",
  video_services: [
    { service_id: "s1", service_key: "first-medical-consultation", name: "Video doctor consultation", price_cents: 50000, currency: "KES", estimate_minutes: 30 }
  ],
  home_services: [{ service_id: "s2", service_key: "wound-dressing", name: "Wound dressing", price_cents: 150000, currency: "KES" }]
};

const show = (slug = "sample-clinic-mombasa", search = "") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/f/${slug}${search}`]}>
        <Routes>
          <Route path="/f/:slug" element={<FacilityPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("FacilityPage", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    visitMock.mockReset();
  });
  afterEach(() => fetchMock.mockReset());
  afterEach(() => cleanup());

  it("shows the facility, its consultations with prices, and books video with that facility", async () => {
    fetchMock.mockResolvedValue(mapFacilityPage(PAGE));
    show();

    expect(await screen.findByRole("heading", { level: 1, name: "Sample Clinic" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("sample-clinic-mombasa");
    expect(screen.getByText("Clinic in Mombasa")).toBeInTheDocument();
    expect(screen.getByText("Approved on Tiba Ya Home")).toBeInTheDocument();

    const video = screen.getByRole("region", { name: "Video consultations" });
    expect(within(video).getByText("KES 500")).toBeInTheDocument();
    expect(within(video).getByText("30 minutes")).toBeInTheDocument();
    expect(within(video).getByRole("link", { name: "Book Video doctor consultation with Sample Clinic" })).toHaveAttribute(
      "href",
      "/book/telemedicine?service=first-medical-consultation&facility=fac-1"
    );
  });

  it("shows odd cents with two decimals", async () => {
    fetchMock.mockResolvedValue(
      mapFacilityPage({ ...PAGE, video_services: [{ ...PAGE.video_services[0], price_cents: 12350 }], home_services: [] })
    );
    show();

    expect(await screen.findByText("KES 123.50")).toBeInTheDocument();
  });

  it("lists home visits with prices and books each one pinned to the facility, with that service chosen", async () => {
    fetchMock.mockResolvedValue(mapFacilityPage(PAGE));
    show();

    const home = await screen.findByRole("region", { name: "Home visits" });
    expect(within(home).getByText("Wound dressing")).toBeInTheDocument();
    expect(within(home).getByText("KES 1,500")).toBeInTheDocument();
    expect(within(home).getByText(/You pay after the visit/)).toBeInTheDocument();
    expect(within(home).queryByText(/coming soon/)).not.toBeInTheDocument();
    expect(within(home).getByRole("link", { name: "Book Wound dressing at home with Sample Clinic" })).toHaveAttribute(
      "href",
      "/book/home-care?service=s2&clinic=sample-clinic-mombasa"
    );
  });

  it("always offers other clinics", async () => {
    fetchMock.mockResolvedValue(mapFacilityPage(PAGE));
    show();

    expect(await screen.findByRole("link", { name: "See other clinics" })).toHaveAttribute("href", "/book/telemedicine");
  });

  it("says so when nothing can be booked online", async () => {
    fetchMock.mockResolvedValue(mapFacilityPage({ ...PAGE, video_services: [], home_services: [] }));
    show();

    expect(await screen.findByText("Sample Clinic has no consultations you can book online right now.")).toBeInTheDocument();
  });

  it("explains an unknown or unavailable page and points to clinics that can be booked", async () => {
    fetchMock.mockRejectedValue({ isAxiosError: true, response: { status: 404 } });
    show("no-such-clinic");

    expect(await screen.findByRole("heading", { name: "This page is not available" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See clinics you can book" })).toHaveAttribute("href", "/book/telemedicine");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("offers a retry when the page could not be loaded", { timeout: 10000 }, async () => {
    fetchMock.mockRejectedValue(new Error("Network Error"));
    show();

    // A network failure is retried twice (a missing page is not), so the message comes after a few seconds.
    expect(await screen.findByRole("button", { name: /try again/i }, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.queryByText("This page is not available")).not.toBeInTheDocument();
  });
  it("counts the visit as a QR scan when it came from the short link", async () => {
    fetchMock.mockResolvedValue(mapFacilityPage(PAGE));
    show("sample-clinic-mombasa", "?from=qr");

    await screen.findByRole("heading", { level: 1, name: "Sample Clinic" });
    await waitFor(() => expect(visitMock).toHaveBeenCalledTimes(1));
    expect(visitMock).toHaveBeenCalledWith(expect.objectContaining({ id: "fac-1", slug: "sample-clinic-mombasa" }), "qr");
  });

  it("does not count the facility's own preview", async () => {
    fetchMock.mockResolvedValue(mapFacilityPage(PAGE));
    show("sample-clinic-mombasa", "?from=preview");

    await screen.findByRole("heading", { level: 1, name: "Sample Clinic" });
    expect(visitMock).not.toHaveBeenCalled();
  });

  it("counts a visit from the link, and nothing for a page that is not there", async () => {
    fetchMock.mockResolvedValueOnce(mapFacilityPage(PAGE));
    show();
    await screen.findByRole("heading", { level: 1, name: "Sample Clinic" });
    await waitFor(() => expect(visitMock).toHaveBeenCalledWith(expect.anything(), "link"));
    cleanup();
    visitMock.mockReset();

    fetchMock.mockRejectedValueOnce({ response: { status: 404 } });
    show("no-such-clinic");
    await screen.findByRole("heading", { level: 1, name: "This page is not available" });
    expect(visitMock).not.toHaveBeenCalled();
  });
});
