/** `/q/<code>`: where a facility's QR code points; it opens the facility's current page. */

import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchSlug = vi.hoisted(() => vi.fn());
vi.mock("../../../../shared/libs/facilityPage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../shared/libs/facilityPage")>()),
  fetchFacilitySlugByCode: fetchSlug
}));

import { FacilityShortLink } from "../FacilityShortLink";

const Landed = () => {
  const location = useLocation();
  return <p>landed on {`${location.pathname}${location.search}`}</p>;
};

const show = (code: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/q/${code}`]}>
        <Routes>
          <Route path="/q/:code" element={<FacilityShortLink />} />
          <Route path="/f/:slug" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("FacilityShortLink", () => {
  beforeEach(() => fetchSlug.mockReset());
  afterEach(() => {
    cleanup();
    fetchSlug.mockReset();
  });

  it("opens the facility's current page, marked as a visit from a QR code", async () => {
    fetchSlug.mockResolvedValue("pwani-family-clinic");
    show("zh3ck3");

    expect(await screen.findByText("landed on /f/pwani-family-clinic?from=qr")).toBeInTheDocument();
    expect(fetchSlug).toHaveBeenCalledWith("zh3ck3");
  });

  it("explains a code that opens nothing and points to clinics that can be booked", async () => {
    fetchSlug.mockRejectedValue({ isAxiosError: true, response: { status: 404 } });
    show("nope00");

    expect(await screen.findByRole("heading", { name: "This code does not open a clinic page" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See clinics you can book" })).toHaveAttribute("href", "/book/telemedicine");
    expect(fetchSlug).toHaveBeenCalledTimes(1);
  });
});
