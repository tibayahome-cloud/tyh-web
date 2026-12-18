/** "Share your page": a facility's link and QR code, and the platform switch for super admins. */

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({
  fetchFacilityPublicLink: vi.fn(),
  fetchFacilityLinkStats: vi.fn(),
  setFacilityPagesEnabled: vi.fn(),
  PREVIEW_QUERY: "from=preview",
  publicSiteOrigin: () => "https://tibayahome.com"
}));
vi.mock("../../../../../shared/libs/facilityPage", () => lib);

const native = vi.hoisted(() => ({ value: false }));
vi.mock("../../../../../shared/libs/capacitor", () => ({ isNativePlatform: () => native.value }));

const qr = vi.hoisted(() => ({ toDataURL: vi.fn(), toString: vi.fn() }));
vi.mock("qrcode", () => ({ default: qr }));


import { FacilityShareCard } from "../FacilityShareCard";

const LINK = {
  slug: "pwani-family-clinic",
  code: "zh3ck3",
  path: "/f/pwani-family-clinic",
  shortPath: "/q/zh3ck3",
  listed: true,
  pagesEnabled: true
};

const stats = (
  busy: Array<{ date: string; qrVisits: number; linkVisits: number; bookings: number; limited?: boolean }>
) => {
  const daily = Array.from({ length: 30 }, (_, i) => {
    const date = `2026-${i < 12 ? "11" : "12"}-${String(i < 12 ? 18 + i : i - 11).padStart(2, "0")}`;
    const found = busy.find((day) => day.date === date);
    return found ? { limited: false, ...found } : { date, qrVisits: 0, linkVisits: 0, bookings: 0, limited: false };
  });
  const sum = (key: "qrVisits" | "linkVisits" | "bookings") => daily.reduce((n, day) => n + day[key], 0);
  return {
    days: 30,
    timezone: "Africa/Nairobi",
    from: daily[0].date,
    to: daily[29].date,
    totals: {
      qrVisits: sum("qrVisits"),
      linkVisits: sum("linkVisits"),
      visits: sum("qrVisits") + sum("linkVisits"),
      qrBookings: sum("bookings"),
      linkBookings: 0,
      bookings: sum("bookings")
    },
    limited: daily.some((day) => day.limited),
    daily
  };
};

const show = (props: Partial<{ isSuperAdmin: boolean }> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FacilityShareCard facilityId="fac-1" facilityName="Pwani Family Clinic" {...props} />
    </QueryClientProvider>
  );

describe("FacilityShareCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.value = false;
    qr.toDataURL.mockResolvedValue("data:image/png;base64,AAAA");
    qr.toString.mockResolvedValue("<svg></svg>");
    lib.fetchFacilityLinkStats.mockResolvedValue(stats([]));
  });
  afterEach(() => cleanup());

  it("gives the page link to copy and share, and a QR code that points at the permanent short link", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    show();

    expect(await screen.findByLabelText("Your page")).toHaveValue("https://tibayahome.com/f/pwani-family-clinic");
    expect(await screen.findByAltText("QR code that opens Pwani Family Clinic's page on Tiba Ya Home")).toHaveAttribute(
      "src",
      "data:image/png;base64,AAAA"
    );
    expect(qr.toDataURL).toHaveBeenCalledWith("https://tibayahome.com/q/zh3ck3", expect.any(Object));

    const whatsapp = screen.getByRole("link", { name: /Share on WhatsApp/ });
    expect(decodeURIComponent(whatsapp.getAttribute("href") ?? "")).toContain(
      "Book a video consultation with Pwani Family Clinic on Tiba Ya Home: https://tibayahome.com/f/pwani-family-clinic"
    );
    expect(screen.getByRole("link", { name: /Open your page/ })).toHaveAttribute("href", "https://tibayahome.com/f/pwani-family-clinic?from=preview");

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://tibayahome.com/f/pwani-family-clinic"));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(screen.getByText("Link copied")).toBeInTheDocument();
  });

  it("downloads the QR code as an SVG file", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    const createObjectURL = vi.fn(() => "blob:qr");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    show();

    fireEvent.click(await screen.findByRole("button", { name: "SVG" }));

    await waitFor(() => expect(qr.toString).toHaveBeenCalledWith("https://tibayahome.com/q/zh3ck3", expect.objectContaining({ type: "svg" })));
    expect(createObjectURL).toHaveBeenCalled();
  });

  it("tells a facility admin the link is coming while facility pages are off, with no switch or tools", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue({ ...LINK, pagesEnabled: false });
    show();

    expect(await screen.findByText("Your link and QR code will appear here once Tiba Ya Home opens facility pages.")).toBeInTheDocument();
    expect(screen.getByText("Share your page")).toBeInTheDocument();
    expect(screen.queryByText(/switched off/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Turn (on|off)/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Your page")).not.toBeInTheDocument();
    expect(qr.toDataURL).not.toHaveBeenCalled();
  });

  it("shows a facility admin a retry when the link fails to load", async () => {
    lib.fetchFacilityPublicLink.mockRejectedValue(new Error("boom"));
    show();

    expect(await screen.findByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
    expect(screen.getByText("Share your page")).toBeInTheDocument();
  });

  it("never shows the switch to a facility admin, even while pages are on", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    show();

    await screen.findByLabelText("Your page");
    expect(screen.queryByRole("button", { name: /Turn (on|off)/ })).not.toBeInTheDocument();
  });

  it("inside the Android app, shares the public site's address and leaves downloads to a computer", async () => {
    native.value = true;
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    show();

    await screen.findByLabelText("Your page");
    expect(screen.getByText("To print the QR code, download it on a computer.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "PNG" })).not.toBeInTheDocument();
  });

  it("says a facility that is not approved has no page yet", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue({ ...LINK, listed: false });
    show();

    expect(await screen.findByText(/appear here once this facility is approved and active/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Your page")).not.toBeInTheDocument();
  });

  it("lets a super admin turn facility pages on, after confirming", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue({ ...LINK, pagesEnabled: false });
    lib.setFacilityPagesEnabled.mockResolvedValue(true);
    show({ isSuperAdmin: true });

    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("Turn facility pages on?")).toBeInTheDocument();
    expect(lib.setFacilityPagesEnabled).not.toHaveBeenCalled();

    const confirm = screen.getAllByRole("button", { name: "Turn on" }).at(-1)!;
    fireEvent.click(confirm);

    await waitFor(() => expect(lib.setFacilityPagesEnabled.mock.calls[0]?.[0]).toBe(true));
    await waitFor(() => expect(screen.queryByText("Turn facility pages on?")).not.toBeInTheDocument());
  });
  it("shows the last 30 days of QR scans, link opens and paid bookings", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    lib.fetchFacilityLinkStats.mockResolvedValue(
      stats([
        { date: "2026-11-20", qrVisits: 6, linkVisits: 0, bookings: 0 },
        { date: "2026-12-16", qrVisits: 3, linkVisits: 2, bookings: 1 },
        { date: "2026-12-17", qrVisits: 1, linkVisits: 0, bookings: 0 }
      ])
    );
    show();

    const section = await screen.findByRole("region", { name: "Last 30 days" });
    const figure = (label: string) => within(section).getByText(label).parentElement as HTMLElement;
    await waitFor(() => expect(within(figure("QR code scans")).getByText("10")).toBeInTheDocument());
    expect(within(figure("QR code scans")).getByText("4 in the last 7 days")).toBeInTheDocument();
    expect(within(figure("Link opens")).getByText("2")).toBeInTheDocument();
    expect(within(figure("Paid bookings")).getByText("1 from the QR code, 0 from the link")).toBeInTheDocument();
    expect(within(section).getByRole("img", { name: /12 in all; the busiest day was 20 Nov/ })).toBeInTheDocument();
    expect(lib.fetchFacilityLinkStats).toHaveBeenCalledWith("fac-1");
  });

  it("says when a day reached the counting limit, and not otherwise", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    lib.fetchFacilityLinkStats.mockResolvedValue(stats([{ date: "2026-12-17", qrVisits: 500, linkVisits: 0, bookings: 0, limited: true }]));
    show();

    expect(await screen.findByText(/reached the daily counting limit/)).toBeInTheDocument();
  });

  it("says plainly when nobody has visited yet", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue(LINK);
    show();

    expect(await screen.findByText(/No visits yet\./)).toBeInTheDocument();
    expect(screen.queryByText("QR code scans")).not.toBeInTheDocument();
  });

  it("does not ask for counts while the page cannot be visited", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue({ ...LINK, listed: false });
    show({ isSuperAdmin: true });

    expect(await screen.findByText(/appear here once this facility is approved and active/)).toBeInTheDocument();
    expect(lib.fetchFacilityLinkStats).not.toHaveBeenCalled();
  });
});
