/**
 * From a facility's own page (its link or QR code) the booking starts with that facility: its times come first, and
 * "See other clinics" lets the patient choose any clinic. If the facility does not offer the consultation, the full list
 * shows with a note.
 */

import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const fetchCategoriesMock = vi.fn();
const fetchSubcategoriesMock = vi.fn();
const fetchCatalogServicesMock = vi.fn();

vi.mock("../../../../shared/libs/telemedicineCatalog", () => ({
  fetchTelemedicineCategories: (...args: unknown[]) => fetchCategoriesMock(...args),
  fetchTelemedicineSubcategories: (...args: unknown[]) => fetchSubcategoriesMock(...args),
  fetchTelemedicineCatalogServices: (...args: unknown[]) => fetchCatalogServicesMock(...args)
}));

const clinic = (id: string, name: string, priceCents: number) => ({
  id, name, facilityType: "clinic", address: null, county: "Mombasa", facilityServiceId: `fs-${id}`, priceCents,
  currency: "KES", estimateDurationMinutes: 30, earliestAvailableAt: null, availableSlotCount: 0, timezone: "Africa/Nairobi"
});
const CLINICS = [clinic("fac-a", "Sample Clinic A", 50000), clinic("fac-b", "Sample Clinic B", 80000)];

vi.mock("../../../../shared/hooks/useTelemedicine", () => ({
  useAvailableSlots: () => ({ data: [], isLoading: false, isError: false }),
  useRemoteFacilities: (serviceId: string | null) =>
    serviceId ? { data: CLINICS, isLoading: false, isSuccess: true } : { data: undefined, isLoading: false, isSuccess: false },
  useRemoteServiceOptions: () => ({ data: [], isLoading: false }),
  useTelemedicinePolicy: () => ({ data: { defaultTimezone: "Africa/Nairobi" } }),
  useCreateHoldMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useReleaseHoldMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
  useInitiateHoldPaymentMutation: () => ({ mutateAsync: vi.fn(), isPending: false, isSuccess: false }),
  useHoldQuery: () => ({ data: undefined, isLoading: false })
}));

vi.mock("../../../../shared/hooks/useAuth", () => ({
  useAuth: () => ({ user: { phone: "+254700000001", countryCode: "KE" }, isAuthenticated: true })
}));

vi.mock("../../../../shared/components/ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn(), push: vi.fn() })
}));

import { TelemedicineRequestDialog } from "../TelemedicineRequestDialog";

class NoopIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", NoopIntersectionObserver);
});

const SERVICES = [
  {
    id: "svc-gp", subcategoryId: "sub-gp", key: "first-medical-consultation", name: "First Video Doctor Consultation",
    description: null, basePriceCents: 100000, currency: "KES", defaultEstimateMinutes: 30, isEmergencyCapable: false,
    status: "active", tags: []
  },
  {
    id: "svc-follow", subcategoryId: "sub-gp", key: "follow-up", name: "Follow-up Consultation",
    description: null, basePriceCents: 60000, currency: "KES", defaultEstimateMinutes: 20, isEmergencyCapable: false,
    status: "active", tags: []
  }
];

describe("TelemedicineRequestDialog opened from a facility's page", () => {
  let client: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    fetchCategoriesMock.mockResolvedValue([
      { id: "cat-first", key: "firstcare", name: "FirstCare", description: null, status: "active", displayOrder: 0 }
    ]);
    fetchSubcategoriesMock.mockResolvedValue([
      { id: "sub-gp", categoryId: "cat-first", key: "gp", name: "General Practitioners", description: null, status: "active", displayOrder: 0 }
    ]);
    fetchCatalogServicesMock.mockResolvedValue(SERVICES);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => cleanup());

  const renderDialog = (facilityId: string) =>
    render(
      <QueryClientProvider client={client}>
        <TelemedicineRequestDialog open onClose={vi.fn()} serviceKey="first-medical-consultation" facilityId={facilityId} />
      </QueryClientProvider>
    );

  it("goes straight to that facility's times and says who the booking is with", async () => {
    renderDialog("fac-b");

    // The first look waits longer: under a full parallel test run the catalogue can take over a second to load.
    expect(await screen.findByText(/Booking with/, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText("Sample Clinic B")).toBeInTheDocument();
    expect(screen.getByText(/Booking with/)).toHaveTextContent("Booking with Sample Clinic B.");
    expect(screen.queryByText("Sample Clinic A")).not.toBeInTheDocument();
  });

  it("lets the patient see every clinic instead", async () => {
    renderDialog("fac-b");
    await screen.findByText(/Booking with/, undefined, { timeout: 5000 });

    fireEvent.click(screen.getByRole("button", { name: "See other clinics" }));

    expect(await screen.findByText("Sample Clinic A")).toBeInTheDocument();
    expect(screen.getByText("Sample Clinic B")).toBeInTheDocument();
    expect(screen.getByText("Fastest available")).toBeInTheDocument();
    expect(screen.queryByText(/Booking with/)).not.toBeInTheDocument();
  });

  it("going back from the times shows only that facility, still with the way out", async () => {
    renderDialog("fac-b");
    await screen.findByText(/Booking with/, undefined, { timeout: 5000 });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));

    await waitFor(() => expect(screen.queryByText(/Booking with/)).not.toBeInTheDocument());
    expect(screen.getByText("Sample Clinic B")).toBeInTheDocument();
    expect(screen.queryByText("Sample Clinic A")).not.toBeInTheDocument();
    expect(screen.queryByText("Fastest available")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See other clinics" })).toBeInTheDocument();
  });

  it("drops the note once the patient chooses another consultation", async () => {
    renderDialog("fac-gone");
    await screen.findByText(/does not offer this consultation/, undefined, { timeout: 5000 });

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(await screen.findByText("Follow-up Consultation"));

    await screen.findByText("Sample Clinic A");
    expect(screen.queryByText(/does not offer this consultation/)).not.toBeInTheDocument();
  });

  it("shows every clinic, with a note, when that facility does not offer the consultation", async () => {
    renderDialog("fac-gone");

    expect(await screen.findByText(/does not offer this consultation/, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText("Sample Clinic A")).toBeInTheDocument();
    expect(screen.getByText("Sample Clinic B")).toBeInTheDocument();
  });
});
