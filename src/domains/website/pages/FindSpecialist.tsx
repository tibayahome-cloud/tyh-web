import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, Stethoscope } from "lucide-react";

import { Input } from "../../../shared/components/Input";
import { Skeleton } from "../../../shared/components/Skeleton";
import { WidgetError } from "../../../shared/components/WidgetError";
import {
  fetchTelemedicineCategories,
  fetchTelemedicineSubcategories,
  type TelemedicineSubcategory
} from "../../../shared/libs/telemedicineCatalog";
import { telemedicineBookingPath } from "../../../shared/utils/returnPath";

type FindSpecialistProps = {
  /** True inside the app for a signed-in client: the booking then opens in the app. */
  inApp?: boolean;
};

const clinicians = (count: number) => `${count} ${count === 1 ? "clinician" : "clinicians"} available`;

/**
 * "Find a specialist": the person picks the kind of specialist first, then books it. Only specialties someone can actually
 * be booked for are listed (the server leaves out the rest), each going straight to the booking on that specialty.
 */
export const FindSpecialist = ({ inApp = false }: FindSpecialistProps) => {
  const [search, setSearch] = useState("");
  // The same cache entries the booking uses, so the specialty chosen here is in the list the booking opens with.
  const categoriesQuery = useQuery({
    queryKey: ["client", "telemedicine", "categories"],
    queryFn: fetchTelemedicineCategories,
    staleTime: 5 * 60_000
  });
  const specialtiesQuery = useQuery({
    queryKey: ["client", "telemedicine", "subcategories"],
    queryFn: () => fetchTelemedicineSubcategories(),
    staleTime: 60_000
  });

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const byCategory = new Map<string, TelemedicineSubcategory[]>();
    (specialtiesQuery.data ?? [])
      .filter((item) => !term || `${item.name} ${item.description ?? ""}`.toLowerCase().includes(term))
      .forEach((item) => byCategory.set(item.categoryId, [...(byCategory.get(item.categoryId) ?? []), item]));
    return (categoriesQuery.data ?? [])
      .filter((category) => byCategory.has(category.id))
      .map((category) => ({ category, specialties: byCategory.get(category.id) ?? [] }));
  }, [categoriesQuery.data, specialtiesQuery.data, search]);

  const loading = categoriesQuery.isLoading || specialtiesQuery.isLoading;
  const failed = categoriesQuery.isError || specialtiesQuery.isError;
  // Nothing to show without a search term means nothing can be booked (also when no listed specialty has an active area).
  const nothingBookable = !loading && !failed && groups.length === 0 && !search.trim();

  return (
    <section className="container mx-auto max-w-4xl space-y-6 px-4 pb-16 pt-4 sm:pt-8 md:px-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-tiba-blue sm:text-3xl">Find a specialist</h1>
        <p className="text-slate-700">Choose the kind of specialist you need. Next you pick a clinic and a time for a video consultation.</p>
      </header>

      {!nothingBookable && !failed && (
        <div className="sm:max-w-sm">
          <Input
            type="search"
            aria-label="Search specialties"
            placeholder="Search, for example skin or heart"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}

      {failed && (
        <WidgetError
          what="the list of specialists"
          onRetry={() => {
            void categoriesQuery.refetch();
            void specialtiesQuery.refetch();
          }}
        />
      )}

      {loading && (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true" aria-label="Loading specialists">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} height={88} />
          ))}
        </div>
      )}

      {nothingBookable && (
        <div className="rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center">
          <p className="text-slate-700">No specialist can be booked right now. A general doctor can see you by video today.</p>
          <Link
            to={telemedicineBookingPath(inApp, { category: "firstcare" })}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-tiba-blue px-5 text-sm font-semibold text-white hover:bg-tiba-blue/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tiba-blue"
          >
            Book a video doctor
          </Link>
        </div>
      )}

      {!loading && !failed && !nothingBookable && groups.length === 0 && (
        <p className="text-slate-700">
          No specialty matches “{search.trim()}”.{" "}
          <button
            type="button"
            onClick={() => setSearch("")}
            className="min-h-11 font-semibold text-tiba-blue underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-tiba-blue"
          >
            Show all specialties
          </button>
        </p>
      )}

      {groups.map(({ category, specialties }) => (
        <section key={category.id} aria-labelledby={`specialist-area-${category.id}`} className="space-y-3">
          <h2 id={`specialist-area-${category.id}`} className="text-lg font-bold text-slate-900">
            {category.name}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {specialties.map((specialty) => (
              <li key={specialty.id}>
                <Link
                  to={telemedicineBookingPath(inApp, { specialty: specialty.id })}
                  className="group flex h-full min-h-[88px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-tiba-blue/40 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tiba-blue"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-tiba-blue/10 text-tiba-blue">
                    <Stethoscope className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-slate-900">{specialty.name}</span>
                    {specialty.description && (
                      <span className="mt-0.5 line-clamp-2 block text-sm text-slate-600">{specialty.description}</span>
                    )}
                    {specialty.bookableClinicians != null && (
                      <span className="mt-1 block text-sm text-slate-700">{clinicians(specialty.bookableClinicians)}</span>
                    )}
                  </span>
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
};

export default FindSpecialist;
