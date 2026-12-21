import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SpecialistCoveragePage from "../SpecialistCoveragePage";
import type { SpecialistCoverage } from "../../../../../shared/libs/specialistCoverage";

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("../../../../../shared/libs/api", () => ({ api: { get: apiGet }, default: { get: apiGet } }));

const coverage = (overrides: Partial<SpecialistCoverage> = {}): SpecialistCoverage => ({
  generated_at: "2026-12-10T07:30:00+00:00",
  definitions: { provider: "Verified, active provider." },
  totals: {
    specialisations: 3,
    specialisations_without_provider: 1,
    specialisations_with_one_provider: 1,
    offered_without_provider: 2,
    waiting_for_clinician: 1
  },
  offered_without_provider: [
    {
      facility_id: "f-1",
      facility_name: "Example Clinic A",
      county: "Nairobi",
      service_id: "s-1",
      service_name: "Video dermatology",
      kind: "video",
      specialty_id: "sp-1",
      specialty_name: "Dermatology"
    },
    {
      facility_id: "f-2",
      facility_name: "Example Clinic B",
      county: "Nairobi",
      service_id: "s-2",
      service_name: "Wound care",
      kind: "home",
      specialty_id: null,
      specialty_name: null
    }
  ],
  specialisations: [
    {
      id: "sp-1",
      name: "Dermatology",
      category_name: "Specialist care",
      providers: 0,
      bookable_clinicians: 0,
      facilities_offering: 1,
      facilities_without_clinician: 1,
      bookings_30d: 0,
      bookings_90d: 2,
      bookings_90d_per_provider: null,
      waiting_for_clinician: 1,
      level: "none",
      facilities: [{ facility_id: "f-1", name: "Example Clinic A", county: "Nairobi", bookable_clinicians: 0 }]
    },
    {
      id: "sp-2",
      name: "Cardiology",
      category_name: "Specialist care",
      providers: 4,
      bookable_clinicians: 3,
      facilities_offering: 2,
      facilities_without_clinician: 0,
      bookings_30d: 6,
      bookings_90d: 14,
      bookings_90d_per_provider: 3.5,
      waiting_for_clinician: 0,
      level: "ok",
      facilities: [
        { facility_id: "f-2", name: "Example Clinic B", county: "Nairobi", bookable_clinicians: 2 },
        { facility_id: "f-3", name: "Example Clinic C", county: "Mombasa", bookable_clinicians: 1 }
      ]
    }
  ],
  facilities: [
    {
      id: "f-2",
      name: "Example Clinic B",
      county: "Nairobi",
      services_offered: 2,
      services_without_provider: 1,
      services: [
        { service_id: "s-2", name: "Wound care", kind: "home", specialty_id: null, specialty_name: null, providers: 0 },
        { service_id: "s-3", name: "Video cardiology", kind: "video", specialty_id: "sp-2", specialty_name: "Cardiology", providers: 2 }
      ]
    }
  ],
  providers: [
    {
      id: "p-1",
      name: "Dr Example One",
      facility_id: "f-2",
      facility_name: "Example Clinic B",
      county: "Nairobi",
      video_on: true,
      status: "bookable",
      specialties: [{ id: "sp-2", name: "Cardiology", bookable: true }]
    },
    {
      id: "p-2",
      name: "Dr Example Two",
      facility_id: "f-2",
      facility_name: "Example Clinic B",
      county: "Nairobi",
      video_on: false,
      status: "video_off",
      specialties: [{ id: "sp-2", name: "Cardiology", bookable: false }]
    },
    {
      id: "p-3",
      name: "Nurse Example Three",
      facility_id: "f-1",
      facility_name: "Example Clinic A",
      county: "Nairobi",
      video_on: true,
      status: "no_specialty",
      specialties: []
    }
  ],
  ...overrides
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

const load = async (data = coverage()) => {
  apiGet.mockResolvedValue({ data: { data } });
  render(<SpecialistCoveragePage />, { wrapper });
  return screen.findByRole("list", { name: /Specialties, biggest gap first/ });
};

describe("SpecialistCoveragePage", () => {
  beforeEach(() => apiGet.mockReset());

  it("asks the coverage route once and opens on the system-wide overview, not a long table", async () => {
    await load();

    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith("/admin/specialist-coverage");
    expect(screen.getByRole("heading", { name: "Specialties, system wide" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Facilities with most gaps" })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /nobody there can deliver/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Nairobi time/)).toBeInTheDocument();
  });

  it("sums up what patients can book, and filters the specialties from each headline", async () => {
    const list = await load();

    expect(within(screen.getByRole("button", { name: /Specialties patients can book/ })).getByText("1 of 2")).toBeInTheDocument();
    expect(within(list).getAllByRole("button")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: /^Can't be booked 1/ }));
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    expect(within(list).getByText("Dermatology")).toBeInTheDocument();
  });

  it("shows each specialty's facilities as dots, in words for a screen reader", async () => {
    const list = await load();

    expect(within(list).getByRole("img", { name: "Offered at 2 facilities; 2 can take bookings" })).toBeInTheDocument();
    expect(within(list).getByRole("img", { name: "Offered at 1 facility; 0 can take bookings" })).toBeInTheDocument();
    expect(within(list).getByText("No provider")).toBeInTheDocument();
    expect(within(list).getByText("Covered")).toBeInTheDocument();
  });

  it("searches and narrows the specialties by care area", async () => {
    const list = await load();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search specialties" }), { target: { value: "card" } });
    expect(within(list).queryByText("Dermatology")).not.toBeInTheDocument();
    expect(within(list).getByText("Cardiology")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search specialties" }), { target: { value: "zzz" } });
    expect(screen.getByText("No specialty matches these filters.")).toBeInTheDocument();
  });

  it("opens a specialty beside the overview with its facilities and providers, and from there a facility", async () => {
    const list = await load();

    fireEvent.click(within(list).getByText("Cardiology"));
    const panel = await screen.findByRole("dialog", { name: "Cardiology" });
    const clinicB = within(panel).getByRole("button", { name: /^Example Clinic B.*2 can be booked/ });
    expect(clinicB).toBeInTheDocument();
    expect(within(panel).getByText("Dr Example One")).toBeInTheDocument();
    expect(within(panel).getByText("Video off")).toBeInTheDocument();

    fireEvent.click(clinicB);
    const facility = await screen.findByRole("dialog", { name: "Example Clinic B" });
    expect(within(facility).getByText("Wound care")).toBeInTheDocument();
    expect(within(facility).getByRole("link", { name: "Open the facility page" })).toHaveAttribute("href", "/admin/facilities/f-2");
  });

  it("ranks facilities by gaps and opens one from the ranking", async () => {
    await load();

    const ranking = screen.getByRole("heading", { name: "Facilities with most gaps" }).closest("section") as HTMLElement;
    fireEvent.click(within(ranking).getByText("Example Clinic B"));

    expect(await screen.findByRole("dialog", { name: "Example Clinic B" })).toBeInTheDocument();
  });

  it("filters providers by specialty and status, and clears the filters in one go", async () => {
    await load();
    fireEvent.click(screen.getByRole("tab", { name: /Providers/ }));

    const table = screen.getByRole("table", { name: /Providers with their specialties/ });
    expect(within(table).getAllByRole("row")).toHaveLength(4); // header + 3

    fireEvent.change(screen.getByLabelText("Specialty"), { target: { value: "sp-2" } });
    expect(within(table).getAllByRole("row")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: /^Video off/ }));
    expect(within(table).getByText("Dr Example Two")).toBeInTheDocument();
    expect(within(table).queryByText("Dr Example One")).not.toBeInTheDocument();
    expect(within(table).getByText("Their facility offers their specialty: switch on video consultations")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(within(table).getAllByRole("row")).toHaveLength(4);
  });

  it("takes a specialty straight to the provider list filtered to it", async () => {
    const list = await load();
    fireEvent.click(within(list).getByText("Cardiology"));
    fireEvent.click(await screen.findByRole("button", { name: "Show in the provider list" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cardiology" })).not.toBeInTheDocument());
    expect(screen.getByRole("tab", { name: /Providers/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Specialty")).toHaveValue("sp-2");
  });

  it("lists facilities with gaps first and can show them all", async () => {
    await load();

    const table = screen.getByRole("table", { name: /Facilities, most gaps first/ });
    expect(within(table).getByText("Example Clinic B")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search facilities" }), { target: { value: "nothing" } });
    expect(screen.getByText("No facility matches these filters.")).toBeInTheDocument();
  });

  it("names what failed and retries instead of showing zeros", async () => {
    apiGet.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    const retry = await screen.findByRole("button", { name: /try again|retry/i });
    expect(screen.queryByText("1 of 2")).not.toBeInTheDocument();
    fireEvent.click(retry);
    expect(await screen.findByText("1 of 2")).toBeInTheDocument();
  });

  it("works with an older server that sends no facilities per specialty or provider list", async () => {
    const data = coverage();
    delete (data as Partial<SpecialistCoverage>).providers;
    data.specialisations = data.specialisations.map(({ facilities: _ignored, ...rest }) => rest);
    const list = await load(data);

    expect(within(list).getAllByRole("img", { name: "Not offered at any facility" })).toHaveLength(2);
    fireEvent.click(screen.getByRole("tab", { name: "Providers" }));
    expect(screen.getByText("The provider list appears once the server is updated.")).toBeInTheDocument();
  });

  it("does not break on a coverage level or provider status it does not know", async () => {
    const data = coverage();
    data.specialisations[0] = { ...data.specialisations[0], level: "stretched" as never };
    data.providers = [{ ...(data.providers ?? [])[0], status: "paused" as never }];
    const list = await load(data);

    expect(within(list).getByText("Unknown")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /Providers/ }));
    expect(screen.getAllByText("Unknown").length).toBeGreaterThan(0);
  });

  it("opens a provider's facility even when it offers nothing yet", async () => {
    await load();
    fireEvent.click(screen.getByRole("tab", { name: /Providers/ }));

    fireEvent.click(screen.getByRole("button", { name: "Example Clinic A" }));

    const facility = await screen.findByRole("dialog", { name: "Example Clinic A" });
    expect(within(facility).getByText("Nurse Example Three")).toBeInTheDocument();
    expect(within(facility).getByText("Every service here has someone who can deliver it.")).toBeInTheDocument();
  });
});

