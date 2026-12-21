/**
 * The page a patient booked over the phone opens from their SMS: no account, no sign-in. It says when the consultation
 * is, lets them join only when the call is open (and says when that will be otherwise), and always gives the number to
 * call, because the person here has nothing else to fall back on.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({
  fetchJoinLink: vi.fn(),
  joinByLink: vi.fn(),
  confirmJoinedByLink: vi.fn(),
  leaveByLink: vi.fn()
}));
vi.mock("../../../../shared/libs/joinLink", () => lib);

// The call itself is the shared call screen; here it only has to start the session through the link and be leavable.
vi.mock("../../../../shared/components/TelemedicineCallPanel", () => ({
  TelemedicineCallPanel: ({ linkSession, onLeave }: { linkSession: { join: () => Promise<unknown>; displayName: string }; onLeave: () => void }) => {
    useEffect(() => {
      void linkSession.join();
    }, [linkSession]);
    return (
      <div>
        <p>Call screen for {linkSession.displayName}</p>
        <button type="button" onClick={onLeave}>
          Leave call
        </button>
      </div>
    );
  }
}));

import type { JoinLinkDetails } from "../../../../shared/libs/joinLink";
import { JoinByLink } from "../JoinByLink";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const details = (overrides: Partial<JoinLinkDetails>): JoinLinkDetails => ({
  state: "too_early",
  patientFirstName: "Wanjiru",
  service: "General consultation",
  doctor: "Dr Achieng Otieno",
  facility: "Mwangaza Clinic",
  timezone: "Africa/Nairobi",
  scheduledAt: inMinutes(70),
  durationMinutes: 30,
  opensAt: inMinutes(60),
  closesAt: inMinutes(130),
  ...overrides
});

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/j/${TOKEN}`]}>
        <Routes>
          <Route path="/j/:token" element={<JoinByLink />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

const callUs = () => screen.getByRole("link", { name: /Call 0712 444 422/ });

beforeEach(() => {
  Object.values(lib).forEach((mock) => mock.mockReset());
  lib.joinByLink.mockResolvedValue({});
  lib.confirmJoinedByLink.mockResolvedValue({});
  lib.leaveByLink.mockResolvedValue({});
});

describe("before the call opens", () => {
  it("greets them, shows when and with whom, and says when Join opens", async () => {
    lib.fetchJoinLink.mockResolvedValue(details({}));
    renderPage();

    expect(await screen.findByText("Hello Wanjiru,")).toBeInTheDocument();
    expect(screen.getByText(/General consultation with Dr Achieng Otieno, Mwangaza Clinic/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Join opens at/ })).toBeDisabled();
    expect(screen.getByText(/Opens in/)).toHaveTextContent(/1 hour|60 min/);
    expect(callUs()).toHaveAttribute("href", expect.stringMatching(/^tel:/));
  });

  it("opens Join on time by the page's own clock, without waiting for a refresh", async () => {
    lib.fetchJoinLink.mockResolvedValue(details({ opensAt: inMinutes(-0.1) }));
    renderPage();

    expect(await screen.findByRole("button", { name: /Join the call/ })).toBeEnabled();
  });
});

describe("when the call is open", () => {
  it("joins through the link, as the patient, and can join again after leaving", async () => {
    lib.fetchJoinLink.mockResolvedValue(details({ state: "open", opensAt: inMinutes(-5) }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Join the call/ }));
    expect(await screen.findByText("Call screen for Wanjiru")).toBeInTheDocument();
    await waitFor(() => expect(lib.joinByLink).toHaveBeenCalledWith(TOKEN));

    fireEvent.click(screen.getByRole("button", { name: "Leave call" }));
    await waitFor(() => expect(lib.leaveByLink).toHaveBeenCalledWith(TOKEN));
    expect(screen.getByRole("button", { name: /Join again/ })).toBeEnabled();
  });
});

describe("when there is no call to join", () => {
  it.each([
    ["ended", "This consultation has ended"],
    ["cancelled", "This consultation was cancelled"],
    ["not_confirmed", "Your consultation is being confirmed"]
  ] as const)("%s: says so, with the number to call", async (state, title) => {
    lib.fetchJoinLink.mockResolvedValue(details({ state }));
    renderPage();

    expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Join/ })).not.toBeInTheDocument();
    expect(callUs()).toBeInTheDocument();
  });

  it("says a broken link does not open a consultation, with the number to call", async () => {
    lib.fetchJoinLink.mockRejectedValue({ isAxiosError: true, response: { status: 404 } });
    renderPage();

    expect(await screen.findByRole("heading", { name: "This link does not open a consultation" })).toBeInTheDocument();
    expect(callUs()).toBeInTheDocument();
  });

  it("retries a weak connection by itself, then offers to try again", async () => {
    lib.fetchJoinLink.mockRejectedValue(new Error("Network Error"));
    renderPage();

    const retry = await screen.findByRole("button", { name: "Try again" }, { timeout: 8000 });
    expect(lib.fetchJoinLink).toHaveBeenCalledTimes(3);
    lib.fetchJoinLink.mockResolvedValue(details({}));
    fireEvent.click(retry);
    expect(await screen.findByText("Hello Wanjiru,")).toBeInTheDocument();
  }, 15000);
});
