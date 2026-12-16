/** "Share your page": a facility's link and QR code, and the platform switch for super admins. */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({
  fetchFacilityPublicLink: vi.fn(),
  setFacilityPagesEnabled: vi.fn(),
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
    expect(screen.getByRole("link", { name: /Open your page/ })).toHaveAttribute("href", "https://tibayahome.com/f/pwani-family-clinic");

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

  it("shows a facility admin nothing while facility pages are off", async () => {
    lib.fetchFacilityPublicLink.mockResolvedValue({ ...LINK, pagesEnabled: false });
    const { container } = show();

    await waitFor(() => expect(lib.fetchFacilityPublicLink).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container).toBeEmptyDOMElement();
    expect(qr.toDataURL).not.toHaveBeenCalled();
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

    expect(await screen.findByText(/visible to patients once the facility is approved/)).toBeInTheDocument();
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
});
