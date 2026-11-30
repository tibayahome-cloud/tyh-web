/**
 * The payment step of a phone booking. Whatever the prompt does, the page says what happened and offers the next thing
 * to do: send it (to any number), wait with a visible countdown, send again, start again with the same details, or
 * cancel. No state leaves staff with nothing to press.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({ fetchStaffPayment: vi.fn(), sendStaffPaymentPrompt: vi.fn() }));
vi.mock("../../../../../shared/libs/staffBooking", () => lib);
const tm = vi.hoisted(() => ({ releaseHold: vi.fn() }));
vi.mock("../../../../../shared/libs/telemedicine", () => tm);

import type { StaffPaymentState } from "../../../../../shared/libs/staffBooking";
import { emptyDraft, loadDraft, saveBooked } from "../draft";
import PhoneBookingPaymentPage from "../PhoneBookingPaymentPage";

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const state = (overrides: Partial<StaffPaymentState>): StaffPaymentState => ({
  state: "none",
  amountCents: 150000,
  currency: "KES",
  payerPhone: null,
  promptsSent: 0,
  maxPrompts: 3,
  canResendAt: null,
  failure: null,
  sendingStuck: false,
  slotHeld: true,
  slotHeldUntil: inMinutes(25),
  bookingStatus: "telemedicine_payment_pending",
  ...overrides
});

const draft = {
  ...emptyDraft(),
  phone: "0712345678",
  callerName: "Wanjiru Kamau",
  service: { id: "svc-1", name: "General consultation" },
  facility: { id: "fac-1", name: "Mwangaza Clinic", facilityServiceId: "fs-1", priceCents: 150000, currency: "KES", timezone: "Africa/Nairobi" },
  startAt: "2026-12-02T07:00:00.000Z",
  doctor: { id: "doc-1", name: "Dr Achieng" },
  agreed: true
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/admin/book-for-caller/b-1"]}>
        <Routes>
          <Route path="/admin/book-for-caller/:bookingId" element={<PhoneBookingPaymentPage />} />
          <Route path="/admin/book-for-caller" element={<p>Booking steps</p>} />
          <Route path="/admin/telemedicine" element={<p>Telemedicine queue</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(() => {
  window.sessionStorage.clear();
  saveBooked({ bookingId: "b-1", holdId: "h-1", draft });
  lib.fetchStaffPayment.mockReset();
  lib.sendStaffPaymentPrompt.mockReset().mockResolvedValue(state({ state: "sending" }));
  tm.releaseHold.mockReset().mockResolvedValue({});
});

describe("sending the prompt", () => {
  it("asks which number to prompt, and sends to any number the caller gives", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "none" }));
    renderPage();

    expect(await screen.findByText(/Which number should I send the M-Pesa prompt to, for KES 1,500\?/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Number to prompt/)).toHaveValue("0712345678");
    fireEvent.change(screen.getByLabelText(/Number to prompt/), { target: { value: "0722000111" } });
    fireEvent.click(screen.getByRole("button", { name: "Send M-Pesa prompt" }));

    await waitFor(() => expect(lib.sendStaffPaymentPrompt).toHaveBeenCalledWith("b-1", "0722000111"));
  });

  it("shows how long the slot is still held", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "none" }));
    renderPage();

    expect((await screen.findAllByText(/Slot held until .* \(25 min left\)/)).length).toBeGreaterThan(0);
  });
});

describe("while the prompt is out", () => {
  it("tells staff what to say, and counts down before send again is possible", async () => {
    lib.fetchStaffPayment.mockResolvedValue(
      state({ state: "waiting", payerPhone: "+254712345678", promptsSent: 1, canResendAt: new Date(Date.now() + 40_000).toISOString() })
    );
    renderPage();

    expect(await screen.findByText(/enter your M-Pesa PIN to pay KES 1,500/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send again in \d+ s/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Cancel this booking" })).not.toBeInTheDocument();
  });

  it("offers send again once a prompt is stuck at sending", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "sending", sendingStuck: true, promptsSent: 1 }));
    renderPage();

    expect(await screen.findByText("The prompt has not reached the phone")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(lib.sendStaffPaymentPrompt).toHaveBeenCalled());
  });
});

describe("when it does not go through", () => {
  it("says why in plain words and sends again, to another number if needed", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "failed", failure: "Not enough money in M-Pesa", promptsSent: 1 }));
    renderPage();

    expect(await screen.findByRole("heading", { name: "Not enough money in M-Pesa" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Number to prompt/), { target: { value: "0733000222" } });
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));

    await waitFor(() => expect(lib.sendStaffPaymentPrompt).toHaveBeenCalledWith("b-1", "0733000222"));
  });

  it("sends again to the number last used, shown the way it is read out", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "failed", failure: "Cancelled on the phone", payerPhone: "+254722000111", promptsSent: 1 }));
    renderPage();

    await waitFor(() => expect(screen.getByLabelText(/Number to prompt/)).toHaveValue("0722 000 111"));
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(lib.sendStaffPaymentPrompt).toHaveBeenCalledWith("b-1", "0722 000 111"));
  });

  it("shows the server's reason when send again is refused", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "failed", failure: "Cancelled on the phone", promptsSent: 1 }));
    lib.sendStaffPaymentPrompt.mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { error: { message: "Wait 12 seconds before sending again" } } }
    });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Send again" }));
    expect(await screen.findByText(/Wait 12 seconds before sending again/)).toBeInTheDocument();
  });

  it("after three prompts, starts again with the same caller and service, and a new time", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "exhausted", promptsSent: 3 }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Start again with the same details" }));

    expect(await screen.findByText("Booking steps")).toBeInTheDocument();
    const kept = loadDraft();
    expect(kept?.callerName).toBe("Wanjiru Kamau");
    expect(kept?.service?.name).toBe("General consultation");
    expect(kept?.startAt).toBeNull();
    expect(kept?.agreed).toBe(false);
  });

  it("cancels the booking on request, releasing the slot", async () => {
    lib.fetchStaffPayment.mockResolvedValueOnce(state({ state: "failed", failure: "Cancelled on the phone", promptsSent: 1 }));
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "expired", slotHeld: false, slotHeldUntil: null }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Cancel this booking" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    await waitFor(() => expect(tm.releaseHold).toHaveBeenCalledWith("h-1"));
    expect(await screen.findByRole("heading", { name: "Booking cancelled" })).toBeInTheDocument();
  });

  it("when the hold runs out, offers a new time with the same details", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "expired", slotHeld: false, slotHeldUntil: null }));
    renderPage();

    expect(await screen.findByRole("heading", { name: "The slot is no longer held" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose a new time with the same details" }));
    expect(await screen.findByText("Booking steps")).toBeInTheDocument();
  });
});

describe("once paid", () => {
  it("confirms the doctor and the time, and what to tell the caller", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "paid", bookingStatus: "scheduled", promptsSent: 1 }));
    renderPage();

    expect(await screen.findByRole("heading", { name: "Paid and confirmed" })).toBeInTheDocument();
    expect(screen.getByText(/Dr Achieng will see Wanjiru Kamau on/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book for another caller" })).toBeInTheDocument();
  });

  it("does not say confirmed until the booking has moved on from waiting for payment", async () => {
    lib.fetchStaffPayment
      .mockResolvedValueOnce(state({ state: "paid", bookingStatus: "telemedicine_payment_pending", promptsSent: 1 }))
      .mockResolvedValue(state({ state: "paid", bookingStatus: "scheduled", promptsSent: 1 }));
    renderPage();

    expect(await screen.findByRole("heading", { name: "Payment received" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Paid and confirmed" }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("when the doctor could not take it, says it is paid and in the queue, with the way there", async () => {
    lib.fetchStaffPayment.mockResolvedValue(state({ state: "paid", bookingStatus: "telemedicine_paid_pending_assignment", promptsSent: 1 }));
    renderPage();

    expect(await screen.findByRole("heading", { name: /Paid. The doctor now needs to be chosen again/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Open the telemedicine queue" }));
    expect(await screen.findByText("Telemedicine queue")).toBeInTheDocument();
  });
});

describe("when the payment cannot be checked", () => {
  it("says so and offers to check again", async () => {
    lib.fetchStaffPayment.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(state({ state: "none" }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Check again" }));
    expect(await screen.findByRole("button", { name: "Send M-Pesa prompt" })).toBeInTheDocument();
  });
});
