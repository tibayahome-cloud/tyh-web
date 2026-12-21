/**
 * Book for a caller: a super admin fills the booking in as the call goes. Every stop says why and what to do next, so
 * the call never stalls: a staff number, a lookup that fails, a time that went while they talked, a booking refused.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({ findCaller: vi.fn(), fetchSlotDoctors: vi.fn(), createStaffBooking: vi.fn(), fetchStaffServices: vi.fn() }));
vi.mock("../../../../../shared/libs/staffBooking", () => lib);

// Tomorrow at 10:00 in Nairobi (07:00 UTC). A fixed date turns into the past and the page
// rightly hides past times, which broke these tests on 2026-12-03.
const slotDay = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const slotTime = `${slotDay}T07:00:00.000Z`;
const slotEnd = `${slotDay}T07:30:00.000Z`;
const tm = vi.hoisted(() => ({ facilities: [] as unknown[], slots: [] as unknown[], slotStarts: [] as unknown[] }));
const discover = vi.hoisted(() => vi.fn());
vi.mock("../../../../../shared/libs/telemedicine", () => ({ discoverRemoteFacilities: discover }));
vi.mock("../../../../../shared/hooks/useTelemedicine", () => ({
  useAvailableSlots: (_facility: unknown, _service: unknown, startDate: unknown) => (
    tm.slotStarts.push(startDate), { data: { slots: tm.slots, timezone: "Africa/Nairobi" }, isLoading: false, isError: false, refetch: vi.fn() }
  )
}));

import BookForCallerPage from "../BookForCallerPage";

const svc = (id: string, name: string, specialty: string, categoryId: string, extra: Partial<Record<string, unknown>> = {}) => ({
  id,
  name,
  description: `${name} by video.`,
  tags: [],
  specialtyId: `sp-${specialty}`,
  specialty,
  categoryId,
  fromPriceCents: 150000,
  currency: "KES",
  bookedLately: 0,
  ...extra
});

const catalogue = () => ({
  groups: [
    { id: "g-first", name: "FirstCare", description: "", specialties: [{ id: "sp-General Practitioners", name: "General Practitioners" }] },
    {
      id: "g-spec",
      name: "SpecialistCare",
      description: "",
      specialties: [
        { id: "sp-Paediatrics", name: "Paediatrics" },
        { id: "sp-Dermatology", name: "Dermatology" }
      ]
    }
  ],
  services: [
    svc("svc-1", "General consultation", "General Practitioners", "g-first"),
    svc("svc-gp", "First Video Doctor Consultation", "General Practitioners", "g-first"),
    svc("svc-child", "Child Growth and Development Review", "Paediatrics", "g-spec", { tags: ["nutrition", "growth"] }),
    svc("svc-skin", "Skin Condition Consultation", "Dermatology", "g-spec")
  ],
  popular: ["svc-1", "svc-skin"],
  generalServiceId: "svc-gp",
  notOfferedCount: 12
});

const clinic = {
  id: "fac-1",
  name: "Mwangaza Clinic",
  facilityServiceId: "fs-1",
  priceCents: 150000,
  currency: "KES",
  earliestAvailableAt: slotTime,
  availableSlotCount: 3,
  timezone: "Africa/Nairobi"
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/admin/book-for-caller"]}>
        <Routes>
          <Route path="/admin/book-for-caller" element={<BookForCallerPage />} />
          <Route path="/admin/book-for-caller/:bookingId" element={<p>Payment page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const next = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

const fillCaller = async () => {
  type("Caller's phone", "0712345678");
  await screen.findByText(/New caller/);
  type("Caller's name", "Wanjiru Kamau");
};

const throughToAgreement = async () => {
  await fillCaller();
  next(/Continue to service/);
  fireEvent.click(await screen.findByRole("radio", { name: /^General consultation/ }));
  next(/Continue to time and doctor/);
  fireEvent.click(await screen.findByRole("radio", { name: /^10:00/ }));
  await screen.findByRole("radio", { name: "Dr Achieng" });
  next(/Continue to agreement/);
};

beforeEach(() => {
  window.sessionStorage.clear();
  lib.findCaller.mockReset().mockResolvedValue({ phone: "+254712345678", patient: null, staffAccount: false });
  lib.fetchSlotDoctors.mockReset().mockResolvedValue([{ providerUserId: "doc-1", name: "Dr Achieng" }]);
  lib.createStaffBooking.mockReset();
  lib.fetchStaffServices.mockReset().mockResolvedValue(catalogue());
  tm.facilities = [clinic];
  discover.mockReset().mockImplementation(async () => tm.facilities);
  tm.slots = [{ startAt: slotTime, endAt: slotEnd }];
});

describe("the caller", () => {
  it("asks each question out loud, in the order of the call", async () => {
    renderPage();

    expect(screen.getByText(/What number are you calling from\?/)).toBeInTheDocument();
    expect(screen.getByText(/And your name, please\?/)).toBeInTheDocument();
    expect(screen.getByText(/Is the consultation for you, or for someone else\?/)).toBeInTheDocument();
  });

  it("stops at a staff member's number, says why, and moves on once another number is given", async () => {
    lib.findCaller.mockResolvedValueOnce({ phone: "+254711000000", patient: null, staffAccount: true });
    renderPage();
    type("Caller's phone", "0711000000");
    type("Caller's name", "Someone");

    expect(await screen.findByText(/belongs to a staff account/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue to service/ })).toBeDisabled();

    type("Caller's phone", "0712345678");
    await screen.findByText(/New caller/);
    expect(screen.getByRole("button", { name: /Continue to service/ })).toBeEnabled();
  });

  it("lets staff carry on when the number cannot be checked", async () => {
    lib.findCaller.mockRejectedValue(new Error("offline"));
    renderPage();
    type("Caller's phone", "0712345678");
    type("Caller's name", "Wanjiru");

    expect(await screen.findByText(/Could not check the number. You can carry on/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue to service/ })).toBeEnabled();
  });

  it("fills in a returning caller's name and suggests confirming it", async () => {
    lib.findCaller.mockResolvedValueOnce({ phone: "+254712345678", patient: { id: "u1", name: "Otieno Juma" }, staffAccount: false });
    renderPage();
    type("Caller's phone", "0712345678");

    expect(await screen.findByText(/Am I speaking with Otieno\?/)).toBeInTheDocument();
    expect(screen.getByLabelText("Caller's name")).toHaveValue("Otieno Juma");
  });

  it("asks the name and age when the consultation is for someone else", async () => {
    renderPage();
    await fillCaller();
    fireEvent.click(screen.getByRole("radio", { name: "For someone else" }));

    expect(screen.getByRole("button", { name: /Continue to service/ })).toBeDisabled();
    expect(screen.getByText("Enter the name of the person the consultation is for.")).toBeInTheDocument();
    type("Their name", "Mama Njeri");
    expect(screen.getByRole("button", { name: /Continue to service/ })).toBeEnabled();
  });
});

describe("service, time and doctor", () => {
  it("offers the earliest time out loud and chooses the only free doctor", async () => {
    renderPage();
    await fillCaller();
    next(/Continue to service/);
    fireEvent.click(await screen.findByRole("radio", { name: /^General consultation/ }));
    next(/Continue to time and doctor/);

    expect(await screen.findByText(/The earliest we have is/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("radio", { name: /^10:00/ }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Dr Achieng" })).toBeChecked());
    expect(screen.getByRole("button", { name: /Continue to agreement/ })).toBeEnabled();
  });

  it("says when nobody is free at the time any more, instead of a dead button", async () => {
    lib.fetchSlotDoctors.mockResolvedValue([]);
    renderPage();
    await fillCaller();
    next(/Continue to service/);
    fireEvent.click(await screen.findByRole("radio", { name: /^General consultation/ }));
    next(/Continue to time and doctor/);
    fireEvent.click(await screen.findByRole("radio", { name: /^10:00/ }));

    expect(await screen.findByText(/Nobody is free at this time any more. Choose another time/)).toBeInTheDocument();
  });

  it("sends staff back to choose another service when no clinic offers this one", async () => {
    tm.facilities = [];
    renderPage();
    await fillCaller();
    next(/Continue to service/);
    fireEvent.click(await screen.findByRole("radio", { name: /^General consultation/ }));
    next(/Continue to time and doctor/);

    fireEvent.click(await screen.findByRole("button", { name: "Choose another service" }));
    expect(screen.getByText(/What is the problem\? Tell me in your own words/)).toBeInTheDocument();
  });
});

describe("clinics", () => {
  it("asks the server for each clinic's earliest time, lists those with times first, and keeps the rest choosable", async () => {
    tm.facilities = [
      { ...clinic, id: "fac-none", name: "Quiet Clinic", earliestAvailableAt: null, availableSlotCount: 0 },
      clinic
    ];
    renderPage();
    await fillCaller();
    next(/Continue to service/);
    fireEvent.click(await screen.findByRole("radio", { name: /^General consultation/ }));
    next(/Continue to time and doctor/);

    await screen.findByText(/The earliest we have is/);
    expect(discover).toHaveBeenCalledWith("svc-1", undefined, { ranking: "earliest_slot" });
    const clinics = screen.getAllByRole("radio").filter((radio) => /Clinic/.test(radio.closest("label")?.textContent ?? ""));
    expect(clinics[0].closest("label")).toHaveTextContent("Mwangaza Clinic");
    expect(clinics[1].closest("label")).toHaveTextContent("No open times in the next 7 days");
    expect(clinics[1]).toBeEnabled();
  });
});

describe("dates", () => {
  const toTimes = async () => {
    renderPage();
    await fillCaller();
    next(/Continue to service/);
    fireEvent.click(await screen.findByRole("radio", { name: /^General consultation/ }));
    next(/Continue to time and doctor/);
    await screen.findByText(/The earliest we have is/);
  };
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
  const plus = (days: number) => {
    const [y, m, d] = today().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  };

  it("starts on today, one week at a time, so the open times request stays within its week", async () => {
    await toTimes();

    expect(tm.slotStarts.at(-1)).toBe(today());
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    const shown = (screen.getByLabelText("Date") as HTMLInputElement).value;
    expect(shown >= today() && shown <= plus(6)).toBe(true);
  });

  it("moves a week at a time, and back", async () => {
    await toTimes();

    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await waitFor(() => expect(tm.slotStarts.at(-1)).toBe(plus(7)));
    fireEvent.click(screen.getByRole("button", { name: "Earlier" }));
    await waitFor(() => expect(tm.slotStarts.at(-1)).toBe(today()));
  });

  it("jumps to a date the caller asks for, and refuses dates past 45 days", async () => {
    await toTimes();

    fireEvent.change(screen.getByLabelText("Date"), { target: { value: plus(21) } });
    await waitFor(() => expect(tm.slotStarts.at(-1)).toBe(plus(21)));
    expect(screen.getByLabelText("Date")).toHaveAttribute("max", plus(45));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: plus(60) } });
    expect(tm.slotStarts.at(-1)).toBe(plus(21));
  });
});

describe("agree and book", () => {
  it("books only once the caller agreed, with what was said on the call, then opens payment", async () => {
    lib.createStaffBooking.mockResolvedValue({ bookingId: "b-1", holdId: "h-1", priceCents: 150000, currency: "KES" });
    renderPage();
    await throughToAgreement();

    expect(screen.getByText(/costs KES 1,500 and is paid by M-Pesa before it starts/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book and hold the slot" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "The caller agreed" }));
    fireEvent.click(screen.getByRole("button", { name: "Book and hold the slot" }));

    expect(await screen.findByText("Payment page")).toBeInTheDocument();
    expect(lib.createStaffBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        facilityId: "fac-1",
        facilityServiceId: "fs-1",
        startAt: slotTime,
        providerUserId: "doc-1",
        caller: { name: "Wanjiru Kamau", phone: "0712345678" },
        patient: { forSomeoneElse: false },
        agreedByPhone: true
      })
    );
  });

  it("goes back to the time when the doctor went while they talked, keeping the caller and service", async () => {
    lib.createStaffBooking.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { error: { message: "That doctor is not free at this time. Choose another doctor or time" } } } });
    renderPage();
    await throughToAgreement();
    fireEvent.click(screen.getByRole("checkbox", { name: "The caller agreed" }));
    fireEvent.click(screen.getByRole("button", { name: "Book and hold the slot" }));

    expect(await screen.findByText(/everything else is kept/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Step 3 of 5/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Booking so far")).toHaveTextContent("Wanjiru Kamau");
    expect(screen.getByLabelText("Booking so far")).toHaveTextContent("General consultation");
  });

  it("keeps everything when another refusal comes back, and says nothing was booked", async () => {
    lib.createStaffBooking.mockRejectedValue(new Error("Network Error"));
    renderPage();
    await throughToAgreement();
    fireEvent.click(screen.getByRole("checkbox", { name: "The caller agreed" }));
    fireEvent.click(screen.getByRole("button", { name: "Book and hold the slot" }));

    expect(await screen.findByText(/Nothing was booked/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book and hold the slot" })).toBeEnabled();
  });

  it("uses the same request key when booking is pressed again, so a retry cannot book twice", async () => {
    lib.createStaffBooking.mockRejectedValueOnce(new Error("Network Error")).mockResolvedValueOnce({ bookingId: "b-1", holdId: "h-1" });
    renderPage();
    await throughToAgreement();
    fireEvent.click(screen.getByRole("checkbox", { name: "The caller agreed" }));
    fireEvent.click(screen.getByRole("button", { name: "Book and hold the slot" }));
    await screen.findByText(/Nothing was booked/);
    fireEvent.click(screen.getByRole("button", { name: "Book and hold the slot" }));
    await screen.findByText("Payment page");

    const keys = lib.createStaffBooking.mock.calls.map(([input]) => input.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
  });

  it("keeps what was typed through a reload", async () => {
    const { unmount } = renderPage();
    await fillCaller();
    unmount();

    renderPage();
    expect(screen.getByLabelText("Booking so far")).toHaveTextContent("Wanjiru Kamau");
  });
});

describe("finding the service", () => {
  const toServices = async () => {
    renderPage();
    await fillCaller();
    next(/Continue to service/);
  };

  it("shows the most booked before anything is typed, with the general doctor always there", async () => {
    await toServices();

    expect(await screen.findByText(/Booked most often/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^General consultation/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Skin Condition Consultation/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Not sure\? First Video Doctor Consultation/ })).toBeInTheDocument();
    expect(screen.getByText(/12 more services in the catalogue have no clinic offering them/)).toBeInTheDocument();
  });

  it("matches what the caller says, in their words, and keeps it as the note for the doctor", async () => {
    await toServices();
    await screen.findByText(/Booked most often/);
    type(/In the caller.s words/, "my child is not eating");

    const options = screen.getAllByRole("radio").map((radio) => radio.closest("label")?.textContent ?? "");
    expect(options[0]).toMatch(/^Child Growth and Development Review/);
    expect(screen.getByRole("radio", { name: /^Not sure\? First Video Doctor Consultation/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Child Growth/ }));
    expect(screen.getByLabelText("Booking so far")).toHaveTextContent("my child is not eating");
  });

  it("when nothing matches, says so and still offers the general doctor", async () => {
    await toServices();
    await screen.findByText(/Booked most often/);
    type(/In the caller.s words/, "zzzz qqqq");

    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Not sure\? First Video Doctor Consultation/ }));
    expect(screen.getByRole("button", { name: /Continue to time and doctor/ })).toBeEnabled();
  });

  it("browses by group in plain words, then by specialty", async () => {
    await toServices();
    await screen.findByText(/Booked most often/);
    fireEvent.click(screen.getByRole("tab", { name: "Browse by group" }));
    fireEvent.click(screen.getByRole("button", { name: /^Specialists/ }));
    fireEvent.click(screen.getByRole("button", { name: "Dermatology" }));

    expect(screen.getByRole("radio", { name: /^Skin Condition Consultation/ })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /^Child Growth/ })).not.toBeInTheDocument();
  });

  it("says plainly when no clinic offers anything online yet", async () => {
    lib.fetchStaffServices.mockResolvedValue({ ...catalogue(), services: [], popular: [], generalServiceId: null });
    await toServices();

    expect(await screen.findByText(/No clinic offers a video consultation online yet/)).toBeInTheDocument();
  });
});
