import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchCategoriesMock = vi.fn();
const fetchSubcategoriesMock = vi.fn();

vi.mock("../../../../shared/libs/telemedicineCatalog", () => ({
  fetchTelemedicineCategories: (...args: unknown[]) => fetchCategoriesMock(...args),
  fetchTelemedicineSubcategories: (...args: unknown[]) => fetchSubcategoriesMock(...args)
}));

import { FindSpecialist } from "../FindSpecialist";

const CATEGORIES = [
  { id: "cat-specialist", key: "specialistcare", name: "Specialist care", description: null, status: "active", displayOrder: 1 },
  { id: "cat-mind", key: "mental-health", name: "Mental health", description: null, status: "active", displayOrder: 2 }
];
const SPECIALTIES = [
  { id: "sub-cardio", categoryId: "cat-specialist", key: "cardiology", name: "Cardiology", description: "Heart and blood pressure", status: "active", displayOrder: 0, bookableClinicians: 3 },
  { id: "sub-derm", categoryId: "cat-specialist", key: "dermatology", name: "Dermatology", description: "Skin, hair and nails", status: "active", displayOrder: 1, bookableClinicians: 1 }
];

const Landed = () => {
  const location = useLocation();
  return <p data-testid="landed">{`${location.pathname}${location.search}`}</p>;
};

const renderFinder = (inApp = false) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/find"]}>
        <Routes>
          <Route path="/find" element={<FindSpecialist inApp={inApp} />} />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("Find a specialist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchCategoriesMock.mockResolvedValue(CATEGORIES);
    fetchSubcategoriesMock.mockResolvedValue(SPECIALTIES);
  });

  it("lists the specialties someone can be booked for, under their care area, with how many clinicians", async () => {
    renderFinder();

    const area = await screen.findByRole("region", { name: "Specialist care" });
    expect(within(area).getByRole("link", { name: /Cardiology/ })).toHaveTextContent("3 clinicians available");
    expect(within(area).getByRole("link", { name: /Dermatology/ })).toHaveTextContent("1 clinician available");
    // A care area with no bookable specialty is not shown at all.
    expect(screen.queryByRole("region", { name: "Mental health" })).not.toBeInTheDocument();
  });

  it("opens the public booking on the chosen specialty", async () => {
    renderFinder();

    fireEvent.click(await screen.findByRole("link", { name: /Dermatology/ }));

    expect(screen.getByTestId("landed")).toHaveTextContent("/book/telemedicine?specialty=sub-derm");
  });

  it("opens the booking inside the app for a signed-in client", async () => {
    renderFinder(true);

    fireEvent.click(await screen.findByRole("link", { name: /Cardiology/ }));

    expect(screen.getByTestId("landed")).toHaveTextContent("/app/telemedicine?book=1&specialty=sub-cardio");
  });

  it("narrows the list by search and offers a way back", async () => {
    renderFinder();

    fireEvent.change(await screen.findByRole("searchbox", { name: "Search specialties" }), { target: { value: "skin" } });
    expect(screen.getByRole("link", { name: /Dermatology/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Cardiology/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search specialties" }), { target: { value: "bones" } });
    fireEvent.click(screen.getByRole("button", { name: "Show all specialties" }));
    expect(screen.getByRole("link", { name: /Cardiology/ })).toBeInTheDocument();
  });

  it("sends people to a video doctor when no specialist can be booked", async () => {
    fetchSubcategoriesMock.mockResolvedValue([]);
    renderFinder();

    fireEvent.click(await screen.findByRole("link", { name: "Book a video doctor" }));

    expect(screen.getByTestId("landed")).toHaveTextContent("/book/telemedicine?category=firstcare");
  });

  it("says what failed and retries, instead of an empty list", async () => {
    fetchSubcategoriesMock.mockRejectedValueOnce(new Error("down"));
    renderFinder();

    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the list of specialists.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /Cardiology/ })).toBeInTheDocument();
  });
});
