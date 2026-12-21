/**
 * The public page where a visitor with no account asks for a carer to visit them at home.
 *
 * It asks as little as it can: the place is read from the device, the nearest clinic that reaches it is picked, and a texted
 * code replaces a password. Payment is after the visit, so there is no payment step. The API calls are replaced; what is
 * pinned here is what the visitor sees and what the page sends.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchHomeCareServices: vi.fn(),
  fetchHomeCareCoverage: vi.fn(),
  sendHomeCareCode: vi.fn(),
  createHomeCareRequest: vi.fn(),
  fetchHomeCarePrices: vi.fn()
}));

vi.mock("../../../../shared/libs/homeCarePublic", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../shared/libs/homeCarePublic")>()),
  ...api
}));

vi.mock("../../../../shared/utils/geocoding", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../shared/utils/geocoding")>()),
  describePlace: vi.fn(async () => ({ address: "Argwings Kodhek Road, Kilimani, Nairobi", plusCode: "7GRP+J3 Nairobi" }))
}));

const facility = vi.hoisted(() => ({ fetchFacilityPage: vi.fn(), facilityArrivalSource: vi.fn() }));
vi.mock("../../../../shared/libs/facilityPage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../shared/libs/facilityPage")>()),
  ...facility
}));

// The real picker draws a Google map and searches Google Places; here it only shows the chosen place and lets a test change it.
vi.mock("../../../client/components/PlacePicker", () => ({
  PlacePicker: ({ value, onChange }: { value: { name: string } | null; onChange: (place: { name: string; coords: { lat: number; lng: number } }) => void }) => (
    <div>
      <p data-testid="chosen-place">{value ? value.name : "no place yet"}</p>
      <button type="button" onClick={() => onChange({ name: "Pinned location", coords: { lat: -1.3, lng: 36.8 } })}>
        Pin somewhere unnamed
      </button>
    </div>
  )
}));

import { BookHomeCare } from "../BookHomeCare";
import { formatMoney } from "../../components/homeCare/format";

const SERVICES = [
  { id: "svc-wound", key: "wound_care_home", name: "Wound dressing", description: "Dressing at home", base_price_cents: 100000, default_estimate_minutes: 45, category: { id: "c-nurse", name: "Nursing" } },
  { id: "svc-physio", key: "physiotherapy_home", name: "Physiotherapy", description: "Exercises at home", base_price_cents: 200000, default_estimate_minutes: 60, category: { id: "c-rehab", name: "Rehabilitation" } }
];
const CLINIC = { id: "fac-1", name: "Kilimani Clinic", distance_km: 3.8, price_cents: 250000, currency: "KES", estimate_duration_minutes: 45 };

const renderPage = (path = "/book/home-care") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <BookHomeCare />
      </MemoryRouter>
    </QueryClientProvider>
  );

const allowLocation = () =>
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude: -1.2921, longitude: 36.8219, accuracy: 20 } })
    }
  });
const refuseLocation = () =>
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: (_ok: unknown, fail: (e: unknown) => void) => fail({ code: 1, PERMISSION_DENIED: 1, TIMEOUT: 3 }) }
  });

const reachPlaceStep = async (user: ReturnType<typeof userEvent.setup>, name = "Wound dressing") => {
  renderPage();
  await user.click(await screen.findByRole("button", { name: new RegExp(name) }));
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.fetchHomeCareServices.mockResolvedValue(SERVICES);
  api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", facilities: [CLINIC] });
  api.fetchHomeCarePrices.mockResolvedValue([]);
  allowLocation();
  window.scrollTo = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

describe("choosing the care", () => {
  it("is a page with a heading, not a popup, and lists the services", async () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "Book home care" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Wound dressing/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows a picture on each service card and beside the chosen service on the later steps", async () => {
    const user = userEvent.setup();
    renderPage();
    const card = await screen.findByRole("button", { name: /Wound dressing/ });

    expect(card.querySelector("img")).toHaveAttribute("src");
    expect(card.querySelector("img")).toHaveAttribute("alt", "");

    await user.click(card);
    await screen.findByText("We can reach you.");
    const chosen = screen.getAllByText("Wound dressing")[0].parentElement as HTMLElement;
    expect(chosen.querySelector("img")).toHaveAttribute("src");
  });

  it("narrows the list by search and by kind of care", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("button", { name: /Wound dressing/ });

    await user.click(screen.getByRole("button", { name: "Rehabilitation" }));
    expect(screen.queryByRole("button", { name: /Wound dressing/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Physiotherapy/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All care" }));
    await user.type(screen.getByRole("searchbox", { name: "Search care" }), "dressing");
    expect(screen.getByRole("button", { name: /Wound dressing/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Physiotherapy/ })).not.toBeInTheDocument();

    await user.clear(screen.getByRole("searchbox", { name: "Search care" }));
    await user.type(screen.getByRole("searchbox", { name: "Search care" }), "zzz");
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
  });

  it("says what to do when no service is open for booking", async () => {
    api.fetchHomeCareServices.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText(/No home care services are open for booking online/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /\+254 712 444 422/ })).toHaveAttribute("href", "tel:+254712444422");
  });

  it("says what failed and offers a retry when the services cannot load", async () => {
    api.fetchHomeCareServices.mockRejectedValueOnce(new Error("down")).mockResolvedValue(SERVICES);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /retry|try again/i }));
    expect(await screen.findByRole("button", { name: /Wound dressing/ })).toBeInTheDocument();
  });
});

describe("the place", () => {
  it("reads the device location, names it, checks coverage and shows the clinic and the price after the visit", async () => {
    const user = userEvent.setup();
    await reachPlaceStep(user);

    expect(await screen.findByText("We can reach you.")).toBeInTheDocument();
    expect(screen.getByTestId("chosen-place")).toHaveTextContent("Argwings Kodhek Road, Kilimani, Nairobi");
    expect(screen.getByText(/Kilimani Clinic is 3\.8 km away/)).toHaveTextContent(/paid after the visit/);
    expect(api.fetchHomeCareCoverage).toHaveBeenCalledWith("svc-wound", { lat: -1.2921, lng: 36.8219 }, expect.anything());
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeEnabled();
  });

  it("does not offer a price of zero", async () => {
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", facilities: [{ ...CLINIC, price_cents: 0 }] });
    const user = userEvent.setup();
    await reachPlaceStep(user);

    expect(await screen.findByText(/The clinic confirms the price/)).toBeInTheDocument();
    expect(screen.queryByText(/KES\s?0\b/)).not.toBeInTheDocument();
  });

  it("says when no clinic reaches the place and gives the phone number, and does not continue", async () => {
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: false, service_id: "svc-wound", facilities: [] });
    const user = userEvent.setup();
    await reachPlaceStep(user);

    expect(await screen.findByText("No clinic visits this place yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /\+254 712 444 422/ })).toHaveAttribute("href", "tel:+254712444422");
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeDisabled();
  });

  it("explains a refused location and does not continue until a place is chosen", async () => {
    refuseLocation();
    const user = userEvent.setup();
    await reachPlaceStep(user);

    expect(await screen.findByText(/did not share your location/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeDisabled();
    expect(api.fetchHomeCareCoverage).not.toHaveBeenCalled();
  });

  it("asks for a street or landmark when the place has no real name", async () => {
    const user = userEvent.setup();
    await reachPlaceStep(user);
    await screen.findByText("We can reach you.");

    await user.click(screen.getByRole("button", { name: "Pin somewhere unnamed" }));
    expect(await screen.findByText(/Tell us the street or a landmark/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeDisabled();

    await user.type(screen.getByLabelText(/Street, gate or landmark/), "Opposite the petrol station");
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeEnabled();
  });

  it("goes back to the care step with Change", async () => {
    const user = userEvent.setup();
    await reachPlaceStep(user);
    await screen.findByText("We can reach you.");

    await user.click(screen.getByRole("button", { name: "Change" }));

    expect(await screen.findByRole("heading", { name: "What care do you need at home?" })).toBeInTheDocument();
  });
});

describe("the time", () => {
  it("defaults to as soon as possible, and a chosen time must be at least two hours away", async () => {
    const user = userEvent.setup();
    await reachPlaceStep(user);
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));

    expect(await screen.findByRole("heading", { name: "When should we come?" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /As soon as possible/ })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: /On a day and time I choose/ }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });
});

describe("the details and the code", () => {
  const reachDetails = async (user: ReturnType<typeof userEvent.setup>) => {
    await reachPlaceStep(user);
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Who is the visit for?" });
  };
  const fillDetails = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByLabelText(/Full name/), "Amina Wanjiru");
    await user.type(screen.getByLabelText(/Phone number/), "0712345678");
  };

  it("asks for the code only after the details and the agreement, then sends the request and shows the reference", async () => {
    api.sendHomeCareCode.mockResolvedValue({ status: "sent", expires_in: 600, resend_after: 120 });
    api.createHomeCareRequest.mockResolvedValue({
      booking_id: "abcd1234-0000", reference: "abcd1234", status: "broadcasting", scheduled_at: null,
      facility: { id: "fac-1", name: "Kilimani Clinic" }, price_cents: 250000, currency: "KES", account_created: true
    });
    const user = userEvent.setup();
    await reachDetails(user);

    expect(screen.getByRole("button", { name: "Text me a code" })).toBeDisabled();
    await fillDetails(user);
    expect(screen.getByRole("button", { name: "Text me a code" })).toBeDisabled(); // not agreed yet
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    expect(api.sendHomeCareCode).toHaveBeenCalledWith({ phone: "0712345678", service_id: "svc-wound", lat: -1.2921, lng: 36.8219 });
    const code = await screen.findByLabelText(/6-digit code/);
    expect(screen.getByRole("button", { name: "Request my visit" })).toBeDisabled();
    await user.type(code, "123456");
    await user.click(screen.getByRole("button", { name: "Request my visit" }));

    expect(api.createHomeCareRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: "0712345678", code: "123456", full_name: "Amina Wanjiru", service_id: "svc-wound", facility_id: "fac-1",
        lat: -1.2921, lng: 36.8219, address_text: "Argwings Kodhek Road, Kilimani, Nairobi", scheduled_at: null,
        legal_documents: expect.arrayContaining([{ type: "terms", version: expect.any(String) }])
      })
    );
    expect(await screen.findByRole("heading", { name: "Your visit is requested" })).toBeInTheDocument();
    expect(screen.getByText("ABCD1234")).toBeInTheDocument();
    expect(screen.getByText(/Kilimani Clinic/)).toBeInTheDocument();
    expect(screen.getByText(/will call 0712345678/)).toBeInTheDocument();
  });

  it("sends a person whose number already has an account to sign in, with no code field", async () => {
    api.sendHomeCareCode.mockResolvedValue({ status: "sign_in", expires_in: 600, resend_after: 120 });
    const user = userEvent.setup();
    await reachDetails(user);
    await fillDetails(user);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/already has an account/)).toBeInTheDocument();
    expect(within(alert).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(screen.queryByLabelText(/6-digit code/)).not.toBeInTheDocument();
  });

  it("says to call when codes cannot be texted right now", async () => {
    api.sendHomeCareCode.mockRejectedValue({
      isAxiosError: true,
      response: { status: 503, data: { error: { message: "We cannot text codes right now. Please call us to book your visit.", details: { code: "codes_unavailable" } } } }
    });
    const user = userEvent.setup();
    await reachDetails(user);
    await fillDetails(user);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/cannot text codes right now/)).toBeInTheDocument();
    expect(within(alert).getByRole("link", { name: /\+254 712 444 422/ })).toHaveAttribute("href", "tel:+254712444422");
  });

  it("keeps the code field and says how many tries are left after a wrong code, and asks for a new code once it has expired", async () => {
    api.sendHomeCareCode.mockResolvedValue({ status: "sent", expires_in: 600, resend_after: 120 });
    api.createHomeCareRequest
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 400, data: { error: { message: "That code is not right. 4 tries left.", details: { code: "code_wrong" } } } } })
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 400, data: { error: { message: "That code has expired. Ask for a new one.", details: { code: "code_expired" } } } } });
    const user = userEvent.setup();
    await reachDetails(user);
    await fillDetails(user);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    await user.type(await screen.findByLabelText(/6-digit code/), "111111");
    await user.click(screen.getByRole("button", { name: "Request my visit" }));
    expect(await screen.findByText("That code is not right. 4 tries left.")).toBeInTheDocument();
    expect(screen.getByLabelText(/6-digit code/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Request my visit" }));
    expect(await screen.findByText(/has expired/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Text me a code" })).toBeInTheDocument());
  });
});


describe("through a facility's page (?clinic=<link name>&service=<id>)", () => {
  const SAMPLE = {
    id: "fac-9",
    slug: "sample-clinic",
    name: "Sample Clinic",
    facilityType: "clinic",
    county: "Nairobi",
    videoServices: [],
    homeServices: [{ serviceId: "svc-wound", serviceKey: "wound_care_home", name: "Wound dressing", priceCents: 300000, currency: "KES", estimateMinutes: null }]
  };
  const SAMPLE_REACH = { id: "fac-9", name: "Sample Clinic", distance_km: 12.4, price_cents: 300000, currency: "KES", estimate_duration_minutes: 45 };
  const PINNED_PATH = "/book/home-care?service=svc-wound&clinic=sample-clinic";

  beforeEach(() => {
    facility.fetchFacilityPage.mockReset();
    facility.facilityArrivalSource.mockReset();
    facility.fetchFacilityPage.mockResolvedValue(SAMPLE);
    facility.facilityArrivalSource.mockReturnValue("qr");
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", pinned_facility_id: "fac-9", facilities: [SAMPLE_REACH] });
  });

  it("opens on the place with the service chosen, checks only that facility, and says it will visit", async () => {
    renderPage(PINNED_PATH);

    expect(await screen.findByRole("heading", { level: 1, name: "Book a home visit with Sample Clinic" })).toBeInTheDocument();
    expect(await screen.findByText("Sample Clinic can reach you.")).toBeInTheDocument();
    expect(screen.getByText(/It is 12 km away and will visit/)).toHaveTextContent(/paid after the visit/);
    expect(facility.fetchFacilityPage).toHaveBeenCalledWith("sample-clinic");
    expect(api.fetchHomeCareCoverage).toHaveBeenCalledWith("svc-wound", { lat: -1.2921, lng: 36.8219 }, expect.anything(), "fac-9");
    expect(screen.queryByText(/more nearby/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See other clinics" })).toHaveAttribute("href", "/book/home-care?service=svc-wound");
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeEnabled();
  });

  it("says plainly when that facility does not visit the place, offers clinics that do, and does not continue", async () => {
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: false, service_id: "svc-wound", pinned_facility_id: "fac-9", facilities: [] });
    renderPage(PINNED_PATH);

    expect(await screen.findByText("Sample Clinic does not visit this place yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find a clinic that does" })).toHaveAttribute("href", "/book/home-care?service=svc-wound");
    expect(screen.queryByText("No clinic visits this place yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeDisabled();
  });

  it("sends the pin with the code and the request, and the QR source with the request", async () => {
    api.sendHomeCareCode.mockResolvedValue({ status: "sent", expires_in: 600, resend_after: 120 });
    api.createHomeCareRequest.mockResolvedValue({
      booking_id: "abcd1234-0000", reference: "abcd1234", status: "broadcasting", scheduled_at: null,
      facility: { id: "fac-9", name: "Sample Clinic" }, price_cents: 300000, currency: "KES", account_created: true
    });
    const user = userEvent.setup();
    renderPage(PINNED_PATH);
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText(/Full name/), "Amina Wanjiru");
    await user.type(screen.getByLabelText(/Phone number/), "0712345678");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    expect(api.sendHomeCareCode).toHaveBeenCalledWith(
      { phone: "0712345678", service_id: "svc-wound", lat: -1.2921, lng: 36.8219, pinned_facility_id: "fac-9" }
    );
    await user.type(await screen.findByLabelText(/6-digit code/), "123456");
    await user.click(screen.getByRole("button", { name: "Request my visit" }));

    expect(api.createHomeCareRequest).toHaveBeenCalledWith(
      expect.objectContaining({ facility_id: "fac-9", pinned_facility_id: "fac-9", source: "qr" })
    );
    expect(facility.facilityArrivalSource).toHaveBeenCalledWith("fac-9");
  });

  it("explains a refusal because the facility stopped reaching the place", async () => {
    api.sendHomeCareCode.mockRejectedValue({
      response: { status: 400, data: { error: { message: "This facility does not visit that place yet.", details: { code: "facility_not_covering" } } } }
    });
    const user = userEvent.setup();
    renderPage(PINNED_PATH);
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText(/Full name/), "Amina Wanjiru");
    await user.type(screen.getByLabelText(/Phone number/), "0712345678");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    expect(await screen.findByText(/This clinic does not visit that place/)).toBeInTheDocument();
  });

  it("lists only that facility's home services when the link names a service it does not offer", async () => {
    renderPage("/book/home-care?service=svc-physio&clinic=sample-clinic");

    expect(await screen.findByRole("button", { name: /Wound dressing/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Physiotherapy/ })).not.toBeInTheDocument();
    expect(api.fetchHomeCareCoverage).not.toHaveBeenCalled();
  });

  it("says the clinic's page is not available, then offers the ordinary booking with the service still chosen", async () => {
    facility.fetchFacilityPage.mockRejectedValue({ response: { status: 404 } });
    renderPage(PINNED_PATH);

    expect(await screen.findByText(/The clinic in your link is not taking bookings here right now/)).toBeInTheDocument();
    expect(await screen.findByText("We can reach you.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Book home care" })).toBeInTheDocument();
    expect(api.fetchHomeCareCoverage).toHaveBeenCalledWith("svc-wound", { lat: -1.2921, lng: 36.8219 }, expect.anything());
  });

  it("goes back to the place and checks every clinic again after See other clinics, keeping the service", async () => {
    const user = userEvent.setup();
    renderPage(PINNED_PATH);
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await screen.findByRole("button", { name: "Continue" });
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", facilities: [CLINIC] });

    await user.click(screen.getByRole("link", { name: "See other clinics" }));

    expect(await screen.findByText("We can reach you.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Book home care" })).toBeInTheDocument();
    expect(screen.getByText(/Kilimani Clinic is 3\.8 km away/)).toBeInTheDocument();
    expect(api.fetchHomeCareCoverage).toHaveBeenLastCalledWith("svc-wound", { lat: -1.2921, lng: 36.8219 }, expect.anything());
  });

  it("asks to try again, and books nothing elsewhere, when the clinic cannot be loaded for another reason", { timeout: 10000 }, async () => {
    facility.fetchFacilityPage.mockRejectedValue({ response: { status: 503 } });
    renderPage(PINNED_PATH);

    // The page tries twice more before giving up, as the facility page does.
    expect(await screen.findByText(/We could not load the clinic/, undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again|Retry/ })).toBeInTheDocument();
    expect(screen.queryByText("We can reach you.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Wound dressing/ })).not.toBeInTheDocument();
    expect(api.fetchHomeCareCoverage).not.toHaveBeenCalled();
  });

  it("never offers another clinic under the facility's name, even if the answer lists one", async () => {
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", facilities: [CLINIC] });
    renderPage(PINNED_PATH);

    expect(await screen.findByText("Sample Clinic does not visit this place yet.")).toBeInTheDocument();
    expect(screen.queryByText(/Kilimani Clinic/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yes, come here" })).toBeDisabled();
  });

  it("checks coverage again when the browser's Back returns to the facility after See other clinics", async () => {
    const BackButton = () => {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(-1)}>
          Browser back
        </button>
      );
    };
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[PINNED_PATH]}>
          <BookHomeCare />
          <BackButton />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText("Sample Clinic can reach you.");
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", facilities: [CLINIC] });
    await user.click(screen.getByRole("link", { name: "See other clinics" }));
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await screen.findByRole("button", { name: "Continue" });
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", pinned_facility_id: "fac-9", facilities: [SAMPLE_REACH] });

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("Sample Clinic can reach you.")).toBeInTheDocument();
    // Back on the place step: the other clinic's answer is gone and the facility's own answer (from the cache) is shown.
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Kilimani Clinic/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Book a home visit with Sample Clinic" })).toBeInTheDocument();
  });

  it("shows the facility's own prices on its service list, not the nearest clinic's", async () => {
    api.fetchHomeCarePrices.mockResolvedValue([
      { service_id: "svc-wound", from_cents: 100000, currency: "KES", nearest: { facility_id: "fac-1", facility_name: "Kilimani Clinic", distance_km: 3.8, price_cents: 150000, currency: "KES" } }
    ]);
    renderPage("/book/home-care?clinic=sample-clinic");

    const card = await screen.findByRole("button", { name: /Wound dressing/ });
    expect(card).toHaveTextContent(formatMoney(300000, "KES").replace(/\s/g, " "));
    expect(card).not.toHaveTextContent(/1,500/);
    expect(within(card).queryByText(/Kilimani Clinic/)).not.toBeInTheDocument();
    expect(screen.getByText("Prices at Sample Clinic. You pay after the visit.")).toBeInTheDocument();
    expect(api.fetchHomeCarePrices).not.toHaveBeenCalled();
  });

  it("asks to choose again when the browser's Back returns to a facility that does not offer the care chosen meanwhile", async () => {
    const BackButton = () => {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(-1)}>
          Browser back
        </button>
      );
    };
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[PINNED_PATH]}>
          <BookHomeCare />
          <BackButton />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText("Sample Clinic can reach you.");
    await user.click(screen.getByRole("link", { name: "See other clinics" }));
    await user.click(await screen.findByRole("button", { name: "Change" }));
    await user.click(await screen.findByRole("button", { name: /Physiotherapy/ }));
    await screen.findByRole("heading", { name: "Where should we come?" });

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Book a home visit with Sample Clinic" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Wound dressing/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Physiotherapy/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Where should we come?" })).not.toBeInTheDocument();
  });

  it("treats a clinic answer with no facility in it as not available, and says so", async () => {
    facility.fetchFacilityPage.mockResolvedValue({ ...SAMPLE, id: "" });
    renderPage(PINNED_PATH);

    expect(await screen.findByText(/The clinic in your link is not taking bookings here right now/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Book home care" })).toBeInTheDocument();
  });

  it("tells a visitor whose number has an account that a visit booked after signing in is not tied to the facility", async () => {
    api.sendHomeCareCode.mockResolvedValue({ status: "sign_in", expires_in: 0, resend_after: 0 });
    const user = userEvent.setup();
    renderPage(PINNED_PATH);
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText(/Full name/), "Amina Wanjiru");
    await user.type(screen.getByLabelText(/Phone number/), "0712345678");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Text me a code" }));

    expect(await screen.findByText(/A visit you book after signing in is not tied to Sample Clinic/)).toBeInTheDocument();
  });

  it("shows no step that could book while Back returns to a clinic that is still loading", async () => {
    const BackButton = () => {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(-1)}>
          Browser back
        </button>
      );
    };
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[PINNED_PATH]}>
          <BookHomeCare />
          <BackButton />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText("Sample Clinic can reach you.");
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-wound", facilities: [CLINIC] });
    await user.click(screen.getByRole("link", { name: "See other clinics" }));
    await user.click(await screen.findByRole("button", { name: "Yes, come here" }));
    await user.click(await screen.findByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Who is the visit for?" });
    // The clinic has to be fetched again (as after the cache expired) and does not answer yet.
    client.removeQueries({ queryKey: ["public", "facility-page"] });
    facility.fetchFacilityPage.mockReturnValue(new Promise(() => {}));

    await user.click(screen.getByRole("button", { name: "Browser back" }));

    expect(await screen.findByText("Loading the clinic…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Who is the visit for?" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Text me a code|Request my visit/ })).not.toBeInTheDocument();
  });

  it("chooses the service from a plain link with no facility", async () => {
    renderPage("/book/home-care?service=svc-wound");

    expect(await screen.findByText("We can reach you.")).toBeInTheDocument();
    expect(facility.fetchFacilityPage).not.toHaveBeenCalled();
  });
});

describe("requesting an ambulance (the same page with ?care=ambulance)", () => {
  const AMBULANCE = {
    id: "svc-amb", key: "ambulance_transport", name: "Ambulance transport", description: "Transport to hospital",
    base_price_cents: 500000, default_estimate_minutes: 30, category: { id: "c-amb", name: "Ambulance" }
  };

  it("asks the API for ambulance services, with our number to call at the top", async () => {
    api.fetchHomeCareServices.mockResolvedValue([AMBULANCE, { ...AMBULANCE, id: "svc-amb2", name: "Ambulance with oxygen" }]);
    renderPage("/book/home-care?care=ambulance");

    expect(screen.getByRole("heading", { level: 1, name: "Request an ambulance" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Ambulance transport/ })).toBeInTheDocument();
    expect(api.fetchHomeCareServices).toHaveBeenCalledWith("ambulance");
    const note = screen.getByRole("note");
    expect(within(note).getByText(/Need an ambulance\? Book now below, or call 0712 444 422/)).toBeInTheDocument();
    expect(within(note).getByText("(non-emergency)")).toBeInTheDocument();
    expect(within(note).getByRole("link", { name: "Call 0712 444 422" })).toHaveAttribute("href", "tel:+254712444422");
    expect(within(note).queryByRole("link", { name: /999|112/ })).not.toBeInTheDocument();
  });

  it("goes straight to the place when only one ambulance service is on offer, and has no time step", async () => {
    api.fetchHomeCareServices.mockResolvedValue([AMBULANCE]);
    api.fetchHomeCareCoverage.mockResolvedValue({ covered: true, service_id: "svc-amb", facilities: [CLINIC] });
    const user = userEvent.setup();
    renderPage("/book/home-care?care=ambulance");

    await screen.findByText("We can reach you.");
    expect(screen.queryByRole("button", { name: /Ambulance transport/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Time")).not.toBeInTheDocument();
    // An ambulance is paid for before it is sent; only home care is paid after the visit.
    expect(screen.getByText(/Kilimani Clinic is 3\.8 km away/)).toHaveTextContent(/will send the ambulance\. .*paid before the ambulance is sent\./);
    expect(document.body.textContent).not.toMatch(/pay after|paid after|will visit/);

    await user.click(screen.getByRole("button", { name: "Yes, come here" }));

    expect(await screen.findByRole("region", { name: "Your details" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Who is the ambulance for?" })).toBeInTheDocument();
    expect(screen.getByText("The facility calls this number about the ambulance.")).toBeInTheDocument();
  });

  it("tells the visitor on the service step that an ambulance is paid for before it is sent", async () => {
    api.fetchHomeCareServices.mockResolvedValue([AMBULANCE, { ...AMBULANCE, id: "svc-amb2", name: "Ambulance with oxygen" }]);
    renderPage("/book/home-care?care=ambulance");

    expect(await screen.findByText("An ambulance comes to you. You pay before it is sent.")).toBeInTheDocument();
  });

  it("keeps the ordinary home care page unchanged", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: /Wound dressing/ })).toBeInTheDocument();
    expect(api.fetchHomeCareServices).toHaveBeenCalledWith("home");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});


describe("prices on the service cards", () => {
  const AMB = [
    { id: "svc-bls", key: "bls", name: "BLS with oxygen", description: "Basic life support", base_price_cents: 500000, default_estimate_minutes: 120, category: { id: "c-amb", name: "Ambulance" } },
    { id: "svc-als", key: "als", name: "Advanced life support", description: "Paramedic on board", base_price_cents: 900000, default_estimate_minutes: 60, category: { id: "c-amb", name: "Ambulance" } }
  ];
  const grantLocation = (state: PermissionState) =>
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: vi.fn(async () => ({ state })) }
    });

  afterEach(() => Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined }));

  it("shows the lowest price each service costs anywhere, and offers exact prices for the visitor's location", async () => {
    grantLocation("prompt");
    api.fetchHomeCareServices.mockResolvedValue(AMB);
    api.fetchHomeCarePrices.mockResolvedValue([
      { service_id: "svc-bls", from_cents: 805000, currency: "KES", nearest: null },
      { service_id: "svc-als", from_cents: null, currency: null, nearest: null }
    ]);
    renderPage("/book/home-care?care=ambulance");

    const card = await screen.findByRole("button", { name: /BLS with oxygen/ });
    await waitFor(() => expect(card).toHaveTextContent(/From Ksh\s?8,050/));
    expect(screen.getByRole("button", { name: /Advanced life support/ })).not.toHaveTextContent(/Ksh/);
    expect(api.fetchHomeCarePrices).toHaveBeenCalledWith("ambulance", null);
    expect(screen.getByRole("button", { name: "Use my location for exact prices" })).toBeInTheDocument();
  });

  it("uses a location the visitor already allowed, with no prompt, and shows what they will pay", async () => {
    grantLocation("granted");
    api.fetchHomeCareServices.mockResolvedValue(AMB);
    api.fetchHomeCarePrices.mockImplementation(async (_kind: string, coords: unknown) =>
      coords
        ? [{ service_id: "svc-bls", from_cents: 805000, currency: "KES", nearest: { facility_id: "f1", facility_name: "OCOA Ambulance", distance_km: 7.9, price_cents: 1725000, currency: "KES" } }]
        : []
    );
    renderPage("/book/home-care?care=ambulance");

    const card = await screen.findByRole("button", { name: /BLS with oxygen/ });
    await waitFor(() => expect(card).toHaveTextContent(/Ksh\s?17,250 · OCOA Ambulance, 7\.9 km/));
    expect(api.fetchHomeCarePrices).toHaveBeenCalledWith("ambulance", { lat: -1.292, lng: 36.822 });
    expect(screen.getByText("Prices are for where you are now.")).toBeInTheDocument();
  });

  it("asks for the location only when the visitor taps the button", async () => {
    grantLocation("prompt");
    const ask = vi.spyOn(navigator.geolocation, "getCurrentPosition");
    api.fetchHomeCareServices.mockResolvedValue(AMB);
    const user = userEvent.setup();
    renderPage("/book/home-care?care=ambulance");

    await screen.findByRole("button", { name: /BLS with oxygen/ });
    expect(ask).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Use my location for exact prices" }));
    expect(ask).toHaveBeenCalled();
  });
});
