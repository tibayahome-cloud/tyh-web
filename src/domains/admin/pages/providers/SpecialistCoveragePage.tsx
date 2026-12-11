import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import { Button } from "../../../../shared/components/Button";
import { KpiCard } from "../../../../shared/components/KpiCard";
import { Skeleton } from "../../../../shared/components/Skeleton";
import { WidgetError } from "../../../../shared/components/WidgetError";
import {
  fetchSpecialistCoverage,
  specialistCoverageKey,
  type CoverageFacility,
  type CoverageKind,
  type CoverageLevel,
  type CoverageSpecialty
} from "../../../../shared/libs/specialistCoverage";

// The page answers three questions for a super admin, gaps first:
// 1. What does a facility offer that nobody there can deliver? -> add or assign a provider, or stop offering it.
// 2. Which specialties have nobody, or only one person? -> recruit.
// 3. Where does demand outrun the people we have? -> recruit there first.

const KIND_LABEL: Record<CoverageKind, string> = { video: "Video consultation", home: "Home visit" };
// A value the page does not know yet (the server may add one) gets a plain label rather than breaking the page.
const kindLabel = (kind: string) => KIND_LABEL[kind as CoverageKind] ?? "Other";

const LEVEL: Record<CoverageLevel, { label: string; className: string }> = {
  none: { label: "No provider", className: "bg-red-50 text-red-800 ring-red-200" },
  // Someone holds the specialty, but no facility of theirs offers it: patients cannot book anyone.
  not_bookable: { label: "Can't be booked", className: "bg-red-50 text-red-800 ring-red-200" },
  thin: { label: "One provider", className: "bg-amber-50 text-amber-900 ring-amber-200" },
  ok: { label: "Covered", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" }
};

const UNKNOWN_LEVEL = { label: "Unknown", className: "bg-slate-50 text-slate-800 ring-slate-200" };

// Null when the server's time is missing or unreadable: the "Updated" line is then left out instead of breaking the page.
const updatedAt = (iso: string | null | undefined) => {
  const when = iso ? new Date(iso) : null;
  if (!when || Number.isNaN(when.getTime())) return null;
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Nairobi"
  }).format(when);
};

const LevelPill = ({ level }: { level: CoverageLevel }) => {
  const shown = LEVEL[level] ?? UNKNOWN_LEVEL;
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${shown.className}`}>
      {shown.label}
    </span>
  );
};

// The wrapper scrolls sideways on a phone; it takes focus so the hidden columns can be reached with the keyboard too.
const TableShell = ({ caption, children }: { caption: string; children: React.ReactNode }) => (
  <div
    role="region"
    aria-label={caption}
    tabIndex={0}
    className="overflow-x-auto rounded-xl bg-white ring-1 ring-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50"
  >
    <table className="min-w-full text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      {children}
    </table>
  </div>
);

const th = "whitespace-nowrap px-4 py-3 text-xs font-semibold text-slate-600";
const td = "px-4 py-3 align-top text-slate-800";
const num = "px-4 py-3 align-top text-right tabular-nums text-slate-800";

const LoadingState = () => (
  <div className="space-y-6" aria-busy="true" aria-label="Loading specialist coverage">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((index) => (
        <Skeleton key={index} height={112} />
      ))}
    </div>
    <Skeleton height={220} />
    <Skeleton height={320} />
  </div>
);

const SpecialtyTable = ({ rows }: { rows: CoverageSpecialty[] }) => {
  if (!rows.length) {
    return (
      <p className="rounded-xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200">
        There are no active specialties yet. Add them under Services, then give providers the specialty.
      </p>
    );
  }
  return (
    <TableShell caption="Providers and demand for each specialty, biggest gap first">
      <thead className="border-b border-slate-200 bg-slate-50">
        <tr>
          <th scope="col" className={th}>Specialty</th>
          <th scope="col" className={th}>Coverage</th>
          <th scope="col" className={`${th} text-right`}>Providers</th>
          <th scope="col" className={`${th} text-right`}>Bookable</th>
          <th scope="col" className={`${th} text-right`}>Facilities offering</th>
          <th scope="col" className={`${th} text-right`}>Bookings, 30 days</th>
          <th scope="col" className={`${th} text-right`}>Bookings, 90 days</th>
          <th scope="col" className={`${th} text-right`}>Per provider, 90 days</th>
          <th scope="col" className={`${th} text-right`}>Waiting now</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row" className={`${td} font-medium`}>
              {row.name}
              <span className="block text-xs font-normal text-slate-600">{row.category_name}</span>
            </th>
            <td className={td}>
              <LevelPill level={row.level} />
            </td>
            <td className={num}>{row.providers}</td>
            <td className={num}>{row.bookable_clinicians}</td>
            <td className={num}>
              {row.facilities_offering}
              {row.facilities_without_clinician > 0 && (
                <span className="block text-xs text-red-800">{row.facilities_without_clinician} with nobody</span>
              )}
            </td>
            <td className={num}>{row.bookings_30d}</td>
            <td className={num}>{row.bookings_90d}</td>
            <td className={num}>{row.bookings_90d_per_provider ?? "No providers"}</td>
            <td className={num}>{row.waiting_for_clinician}</td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
};

const FacilityList = ({ facilities }: { facilities: CoverageFacility[] }) => {
  if (!facilities.length) {
    return (
      <p className="rounded-xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200">
        No active facility offers a service yet.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {facilities.map((facility) => (
        <li key={facility.id} className="rounded-xl bg-white ring-1 ring-slate-200">
          <details className="group">
            <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2 font-medium text-slate-900">
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-90" aria-hidden="true" />
                {facility.name}
                {facility.county && <span className="ml-2 text-sm font-normal text-slate-600">{facility.county}</span>}
              </span>
              <span className="text-sm text-slate-700">
                {facility.services_offered} {facility.services_offered === 1 ? "service" : "services"}
                {facility.services_without_provider > 0 ? (
                  <span className="ml-2 font-semibold text-red-800">{facility.services_without_provider} with nobody</span>
                ) : (
                  <span className="ml-2 text-emerald-800">all covered</span>
                )}
              </span>
            </summary>
            <div className="border-t border-slate-100 px-4 py-3">
              <ul className="divide-y divide-slate-100 text-sm">
                {facility.services.map((service) => (
                  <li key={service.service_id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      {service.name}
                      <span className="block text-xs text-slate-600">
                        {kindLabel(service.kind)}
                        {service.specialty_name ? `, ${service.specialty_name}` : ""}
                      </span>
                    </span>
                    <span className={`shrink-0 tabular-nums ${service.providers ? "text-slate-800" : "font-semibold text-red-800"}`}>
                      {service.providers ? `${service.providers} ${service.providers === 1 ? "provider" : "providers"}` : "Nobody"}
                    </span>
                  </li>
                ))}
              </ul>
              <Link
                to={`/admin/facilities/${facility.id}`}
                className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-tiba-blue underline-offset-2 hover:underline"
              >
                Open {facility.name}
              </Link>
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
};

const SpecialistCoveragePage = () => {
  const query = useQuery({ queryKey: specialistCoverageKey, queryFn: fetchSpecialistCoverage, staleTime: 60_000 });
  const data = query.data;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Specialist coverage</h1>
          <p className="mt-1 text-sm text-slate-700">
            Where providers are missing, thin or stretched, and what facilities offer that nobody there can deliver.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {data && updatedAt(data.generated_at) && (
            <p className="text-sm text-slate-600">
              Updated {updatedAt(data.generated_at)}, Nairobi time
            </p>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={() => query.refetch()} disabled={query.isFetching}>
            {query.isFetching ? "Refreshing" : "Refresh"}
          </Button>
        </div>
      </header>

      {query.isError && <WidgetError what="specialist coverage" onRetry={() => query.refetch()} />}
      {query.isLoading && <LoadingState />}

      {data && (
        <>
          <section aria-label="Summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Offered, nobody to do it"
              value={data.totals.offered_without_provider}
              caption="Active offerings with no provider at that facility"
            />
            <KpiCard
              label="Specialties with no provider"
              value={data.totals.specialisations_without_provider}
              caption={
                data.totals.specialisations_not_bookable
                  ? `Of ${data.totals.specialisations} active specialties; ${data.totals.specialisations_not_bookable} more can't be booked`
                  : `Of ${data.totals.specialisations} active specialties`
              }
            />
            <KpiCard
              label="Specialties with one provider"
              value={data.totals.specialisations_with_one_provider}
              caption="One absence and nobody can take these"
            />
            <KpiCard
              label="Waiting for a clinician"
              value={data.totals.waiting_for_clinician}
              caption="Paid video consultations, right now"
              action={data.totals.waiting_for_clinician > 0 ? { label: "Assign now", to: "/admin/telemedicine" } : undefined}
            />
          </section>

          <section aria-labelledby="coverage-gaps" className="space-y-3">
            <h2 id="coverage-gaps" className="text-lg font-semibold text-slate-950">
              Offered, nobody to do it
            </h2>
            {data.offered_without_provider.length ? (
              <TableShell caption="Services a facility offers that no provider there can deliver">
                <thead className="border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th scope="col" className={th}>Facility</th>
                    <th scope="col" className={th}>Service</th>
                    <th scope="col" className={`${th} hidden sm:table-cell`}>Kind</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.offered_without_provider.map((gap) => (
                    <tr key={`${gap.facility_id}:${gap.service_id}`}>
                      <th scope="row" className={`${td} font-medium`}>
                        <Link
                          to={`/admin/facilities/${gap.facility_id}`}
                          className="text-tiba-blue underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50"
                        >
                          {gap.facility_name}
                        </Link>
                        {gap.county && <span className="block text-xs font-normal text-slate-600">{gap.county}</span>}
                      </th>
                      <td className={td}>
                        {gap.service_name}
                        <span className="block text-xs text-slate-600">
                          <span className="sm:hidden">{kindLabel(gap.kind)}</span>
                          {gap.specialty_name && <span className="hidden sm:inline">{gap.specialty_name}</span>}
                        </span>
                      </td>
                      <td className={`${td} hidden sm:table-cell`}>{kindLabel(gap.kind)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            ) : (
              <p className="rounded-xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200">
                Every active offering has at least one provider who can deliver it.
              </p>
            )}
          </section>

          <section aria-labelledby="coverage-specialties" className="space-y-3">
            <div>
              <h2 id="coverage-specialties" className="text-lg font-semibold text-slate-950">
                By specialty
              </h2>
              <p className="text-sm text-slate-700">Biggest gap first: nobody, then one person, then the most bookings per provider.</p>
            </div>
            <SpecialtyTable rows={data.specialisations} />
          </section>

          <section aria-labelledby="coverage-facilities" className="space-y-3">
            <div>
              <h2 id="coverage-facilities" className="text-lg font-semibold text-slate-950">
                By facility
              </h2>
              <p className="text-sm text-slate-700">Facilities with uncovered services first. Open one to see each service.</p>
            </div>
            <FacilityList facilities={data.facilities} />
          </section>

          <details className="rounded-xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200">
            <summary className="cursor-pointer font-semibold text-slate-900">How these are counted</summary>
            <dl className="mt-3 space-y-2">
              {Object.entries(data.definitions).map(([key, text]) => (
                <div key={key}>
                  <dt className="font-medium text-slate-900">{DEFINITION_LABEL[key] ?? key}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </div>
  );
};

const DEFINITION_LABEL: Record<string, string> = {
  provider: "Provider",
  facility_offering: "Facility offering",
  bookable_clinicians: "Bookable",
  bookings: "Bookings",
  waiting_for_clinician: "Waiting now",
  facility_services: "By facility"
};

export default SpecialistCoveragePage;
