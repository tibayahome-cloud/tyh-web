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
      level: "none"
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
      level: "ok"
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
  ...overrides
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

describe("SpecialistCoveragePage", () => {
  beforeEach(() => apiGet.mockReset());

  it("asks the coverage route once and shows the gaps first, each linking to its facility", async () => {
    apiGet.mockResolvedValue({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    const gaps = await screen.findByRole("table", { name: /no provider there can deliver/i });
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledWith("/admin/specialist-coverage");
    expect(within(gaps).getByRole("link", { name: "Example Clinic A" })).toHaveAttribute("href", "/admin/facilities/f-1");
    // Shown in its own column on wide screens and under the service on a phone.
    expect(within(gaps).getAllByText("Home visit")).toHaveLength(2);
    expect(within(gaps).getAllByText("Video consultation")).toHaveLength(2);
  });

  it("shows the server's totals with what each covers, and a way to the assignment queue when patients wait", async () => {
    apiGet.mockResolvedValue({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    const waiting = await screen.findByRole("group", { name: "Waiting for a clinician" });
    expect(within(waiting).getByText("1")).toBeInTheDocument();
    expect(within(waiting).getByRole("link", { name: "Assign now" })).toHaveAttribute("href", "/admin/telemedicine");
    expect(within(screen.getByRole("group", { name: "Specialties with no provider" })).getByText("Of 3 active specialties")).toBeInTheDocument();
    expect(screen.getByText(/Nairobi time/)).toBeInTheDocument();
  });

  it("labels coverage in words, never colour alone, and says 'No providers' instead of a made-up ratio", async () => {
    apiGet.mockResolvedValue({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    const table = await screen.findByRole("table", { name: /each specialty/i });
    const derm = within(table).getByRole("row", { name: /Dermatology/ });
    expect(within(derm).getByText("No provider")).toBeInTheDocument();
    expect(within(derm).getByText("No providers")).toBeInTheDocument();
    expect(within(derm).getByText("1 with nobody")).toBeInTheDocument();
    expect(within(within(table).getByRole("row", { name: /Cardiology/ })).getByText("Covered")).toBeInTheDocument();
  });

  it("names a specialty that has people but nobody can book, and counts it under the no-provider card", async () => {
    const data = coverage();
    data.totals.specialisations_not_bookable = 1;
    data.specialisations[1] = { ...data.specialisations[1], bookable_clinicians: 0, facilities_offering: 0, level: "not_bookable" };
    apiGet.mockResolvedValue({ data: { data } });
    render(<SpecialistCoveragePage />, { wrapper });

    const table = await screen.findByRole("table", { name: /each specialty/i });
    expect(within(within(table).getByRole("row", { name: /Cardiology/ })).getByText("Can't be booked")).toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Specialties with no provider" })).getByText("Of 3 active specialties; 1 more can't be booked")
    ).toBeInTheDocument();
  });

  it("opens a facility to show each service with its providers", async () => {
    apiGet.mockResolvedValue({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    fireEvent.click(await screen.findByText("Example Clinic B", { selector: "summary span" }));
    expect(screen.getByText("Nobody")).toBeInTheDocument();
    expect(screen.getByText("2 providers")).toBeInTheDocument();
  });

  it("says plainly when every offering is covered", async () => {
    apiGet.mockResolvedValue({
      data: { data: coverage({ offered_without_provider: [], totals: { ...coverage().totals, offered_without_provider: 0, waiting_for_clinician: 0 } }) }
    });
    render(<SpecialistCoveragePage />, { wrapper });

    expect(await screen.findByText(/Every active offering has at least one provider/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Assign now" })).not.toBeInTheDocument();
  });

  it("names what failed and retries instead of showing zeros", async () => {
    apiGet.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load specialist coverage.");
    expect(screen.queryByRole("group", { name: "Waiting for a clinician" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "Waiting for a clinician" })).toBeInTheDocument());
  });

  it("does not break on a coverage level, kind or time it does not know", async () => {
    const data = coverage({ generated_at: "not a date" });
    data.specialisations[0] = { ...data.specialisations[0], level: "stretched" as never };
    data.offered_without_provider[0] = { ...data.offered_without_provider[0], kind: "pharmacy" as never };
    apiGet.mockResolvedValue({ data: { data } });
    render(<SpecialistCoveragePage />, { wrapper });

    const table = await screen.findByRole("table", { name: /each specialty/i });
    expect(within(table).getByText("Unknown")).toBeInTheDocument();
    expect(screen.getAllByText("Other").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Nairobi time/)).not.toBeInTheDocument();
  });

  it("lets a keyboard user reach the scrolling tables", async () => {
    apiGet.mockResolvedValue({ data: { data: coverage() } });
    render(<SpecialistCoveragePage />, { wrapper });

    const region = await screen.findByRole("region", { name: /each specialty/i });
    expect(region).toHaveAttribute("tabindex", "0");
  });
});
