import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";

import { Button } from "../../../../shared/components/Button";
import { Skeleton } from "../../../../shared/components/Skeleton";
import { WidgetError } from "../../../../shared/components/WidgetError";
import {
  fetchSpecialistCoverage,
  specialistCoverageKey,
  type CoverageProvider,
  type CoverageProviderStatus,
  type CoverageSpecialty
} from "../../../../shared/libs/specialistCoverage";
import {
  DotStrip,
  FacilityDetail,
  GapBar,
  LevelPill,
  PROVIDER_STATUS,
  ProviderStatusPill,
  SidePanel,
  SpecialtyDetail
} from "./coverageParts";

// One screen for a super admin, in the order they ask:
// 1. Which specialties can patients not book, and why? (overview strip, filters) -> recruit or assign.
// 2. Which facilities have the biggest gaps? (ranked list) -> call the facility, assign providers.
// 3. Who can deliver a specialty, and where? (provider list, filterable) -> route bookings, fix what is in the way.
// Detail opens beside the overview, never as a page jump, so nobody scrolls through hundreds of rows to get an answer.

type LevelFilter = "all" | "gap" | "thin" | "ok";
type DetailTab = "facilities" | "providers";
type Selection = { kind: "specialty"; id: string } | { kind: "facility"; id: string } | null;

const isGap = (row: CoverageSpecialty) => row.level === "none" || row.level === "not_bookable";

const LEVEL_FILTERS: Array<{ key: LevelFilter; label: string; test: (row: CoverageSpecialty) => boolean }> = [
  { key: "all", label: "All", test: () => true },
  { key: "gap", label: "Can't be booked", test: isGap },
  { key: "thin", label: "One provider", test: (row) => row.level === "thin" },
  { key: "ok", label: "Covered", test: (row) => row.level === "ok" }
];

const STATUS_FILTERS: Array<"all" | CoverageProviderStatus> = ["all", "bookable", "video_off", "not_offered", "no_specialty"];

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

// Not every browser (nor the test DOM) has scrollIntoView; without it the page simply does not scroll.
const scrollToDetail = () => document.getElementById("coverage-detail")?.scrollIntoView?.({ behavior: "smooth", block: "start" });

const matches = (text: string, needle: string) => text.toLowerCase().includes(needle.trim().toLowerCase());

const chip = (active: boolean) =>
  `inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-sm font-medium ring-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50 ${
    active ? "bg-tiba-blue text-white ring-tiba-blue" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"
  }`;

const field =
  "min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-tiba-blue focus:outline-none focus:ring-2 focus:ring-tiba-blue/20";

const panel = "rounded-xl bg-white ring-1 ring-slate-200";

const LoadingState = () => (
  <div className="space-y-4" aria-busy="true" aria-label="Loading specialist coverage">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((index) => (
        <Skeleton key={index} height={88} />
      ))}
    </div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Skeleton height={420} />
      <Skeleton height={420} />
    </div>
  </div>
);

// A headline number that is also the way into the rows behind it.
const SummaryButton = ({
  label,
  value,
  caption,
  tone,
  pressed,
  onClick
}: {
  label: string;
  value: number | string;
  caption: string;
  tone?: "bad" | "warn" | "good";
  pressed?: boolean;
  onClick?: () => void;
}) => {
  const valueTone = tone === "bad" ? "text-red-800" : tone === "warn" ? "text-amber-900" : tone === "good" ? "text-emerald-800" : "text-slate-950";
  const body = (
    <>
      <span className="block text-sm font-medium text-slate-700">{label}</span>
      <span className={`mt-1 block text-2xl font-bold tabular-nums ${valueTone}`}>{value}</span>
      {/* On a phone the cards sit two across; the number and its label carry it. */}
      <span className="mt-0.5 hidden text-sm text-slate-600 sm:block">{caption}</span>
    </>
  );
  const base = `min-w-0 rounded-xl bg-white p-4 text-left ring-1 ${pressed ? "ring-2 ring-tiba-blue" : "ring-slate-200"}`;
  if (!onClick) return <div className={base}>{body}</div>;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`${base} hover:ring-tiba-blue/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50`}
    >
      {body}
    </button>
  );
};

const SpecialistCoveragePage = () => {
  const query = useQuery({ queryKey: specialistCoverageKey, queryFn: fetchSpecialistCoverage, staleTime: 60_000 });
  const data = query.data;

  const [level, setLevel] = useState<LevelFilter>("all");
  const [category, setCategory] = useState("");
  const [specialtySearch, setSpecialtySearch] = useState("");
  const [tab, setTab] = useState<DetailTab>("facilities");
  const [facilitySearch, setFacilitySearch] = useState("");
  const [onlyGaps, setOnlyGaps] = useState(true);
  const [providerSpecialty, setProviderSpecialty] = useState("");
  const [providerFacility, setProviderFacility] = useState("");
  const [providerStatus, setProviderStatus] = useState<"all" | CoverageProviderStatus>("all");
  const [providerSearch, setProviderSearch] = useState("");
  const [selection, setSelection] = useState<Selection>(null);

  const specialties = useMemo(() => data?.specialisations ?? [], [data]);
  const facilities = useMemo(() => data?.facilities ?? [], [data]);
  // Null when the API is older than the provider list: the Providers tab then says so instead of claiming nobody.
  const providers: CoverageProvider[] | null = data?.providers ?? null;

  const categories = useMemo(() => [...new Set(specialties.map((row) => row.category_name))].sort(), [specialties]);
  const levelTest = LEVEL_FILTERS.find((item) => item.key === level)?.test ?? (() => true);
  const shownSpecialties = specialties.filter(
    (row) => levelTest(row) && (!category || row.category_name === category) && (!specialtySearch.trim() || matches(row.name, specialtySearch))
  );

  const gapRanking = facilities.filter((item) => item.services_without_provider > 0).slice(0, 8);
  const shownFacilities = facilities.filter(
    (item) => (!onlyGaps || item.services_without_provider > 0) && (!facilitySearch.trim() || matches(item.name, facilitySearch))
  );
  const providersByFacility = useMemo(() => {
    const counts = new Map<string, number>();
    (providers ?? []).forEach((item) => counts.set(item.facility_id, (counts.get(item.facility_id) ?? 0) + 1));
    return counts;
  }, [providers]);
  const providerBase = (providers ?? []).filter(
    (item) =>
      (!providerSpecialty || item.specialties.some((sp) => sp.id === providerSpecialty)) &&
      (!providerFacility || item.facility_id === providerFacility) &&
      (!providerSearch.trim() || matches(item.name, providerSearch))
  );
  const shownProviders = providerBase.filter((item) => providerStatus === "all" || item.status === providerStatus);
  const providerFiltersActive = Boolean(providerSpecialty || providerFacility || providerSearch.trim() || providerStatus !== "all");

  const gapCount = specialties.filter(isGap).length;
  const thinCount = specialties.filter((row) => row.level === "thin").length;
  // Only the levels that mean someone can be booked; a level the page does not know yet is not counted as covered.
  const bookableCount = specialties.filter((row) => row.level === "thin" || row.level === "ok").length;

  const selectedSpecialty = selection?.kind === "specialty" ? specialties.find((row) => row.id === selection.id) : undefined;
  // A provider's facility may offer nothing yet, so it is not in the facility view: open it from the provider list anyway.
  const selectedFacility =
    selection?.kind === "facility"
      ? facilities.find((row) => row.id === selection.id) ??
        (() => {
          const someone = (providers ?? []).find((item) => item.facility_id === selection.id);
          return someone
            ? { id: someone.facility_id, name: someone.facility_name, county: someone.county, services: [], services_offered: 0, services_without_provider: 0 }
            : undefined;
        })()
      : undefined;
  const facilityOptions = useMemo(() => {
    const byId = new Map<string, string>();
    facilities.forEach((item) => byId.set(item.id, item.name));
    (providers ?? []).forEach((item) => byId.set(item.facility_id, item.facility_name));
    return [...byId.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [facilities, providers]);

  const showProvidersFor = (specialtyId: string) => {
    setProviderSpecialty(specialtyId);
    setProviderFacility("");
    setProviderStatus("all");
    setTab("providers");
    setSelection(null);
    window.requestAnimationFrame(scrollToDetail);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-950">Specialist coverage</h1>
          <p className="mt-1 text-sm text-slate-700">Which specialties patients can book, where the gaps are, and who can fill them.</p>
        </div>
        <div className="flex items-center gap-3">
          {data && updatedAt(data.generated_at) && <p className="text-sm text-slate-600">Updated {updatedAt(data.generated_at)}, Nairobi time</p>}
          <Button type="button" variant="secondary" size="sm" onClick={() => query.refetch()} disabled={query.isFetching}>
            {query.isFetching ? "Refreshing" : "Refresh"}
          </Button>
        </div>
      </header>

      {query.isError && <WidgetError what="specialist coverage" onRetry={() => query.refetch()} />}
      {query.isLoading && <LoadingState />}

      {data && (
        <>
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <SummaryButton
              label="Specialties patients can book"
              value={`${bookableCount} of ${specialties.length}`}
              caption="At least one clinician can be booked"
              tone="good"
              pressed={level === "all"}
              onClick={() => setLevel("all")}
            />
            <SummaryButton
              label="Can't be booked"
              value={gapCount}
              caption="Nobody holds it, or nobody where it is offered"
              tone={gapCount ? "bad" : undefined}
              pressed={level === "gap"}
              onClick={() => setLevel("gap")}
            />
            <SummaryButton
              label="One provider only"
              value={thinCount}
              caption="One absence and nobody can take these"
              tone={thinCount ? "warn" : undefined}
              pressed={level === "thin"}
              onClick={() => setLevel("thin")}
            />
            <div className="min-w-0 rounded-xl bg-white p-4 ring-1 ring-slate-200">
              <span className="block text-sm font-medium text-slate-700">Waiting for a clinician</span>
              <span className={`mt-1 block text-2xl font-bold tabular-nums ${data.totals.waiting_for_clinician ? "text-amber-900" : "text-slate-950"}`}>
                {data.totals.waiting_for_clinician}
              </span>
              <span className="mt-0.5 block text-sm text-slate-600">
                <span className="hidden sm:inline">Paid video consultations, right now</span>
                {data.totals.waiting_for_clinician > 0 && (
                  <>
                    <span className="hidden sm:inline">{" · "}</span>
                    <Link to="/admin/telemedicine" className="inline-flex min-h-[44px] items-center font-semibold text-tiba-blue hover:underline">
                      Assign now
                    </Link>
                  </>
                )}
              </span>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section aria-labelledby="coverage-specialties" className={`${panel} flex flex-col`}>
              <div className="space-y-3 border-b border-slate-100 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="coverage-specialties" className="text-lg font-semibold text-slate-950">
                    Specialties, system wide
                  </h2>
                  <p className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" /> facility with someone bookable
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full ring-2 ring-inset ring-red-400" aria-hidden="true" /> offered, nobody
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div role="group" aria-label="Coverage" className="flex flex-wrap gap-1.5">
                    {LEVEL_FILTERS.map((item) => (
                      <button key={item.key} type="button" aria-pressed={level === item.key} onClick={() => setLevel(item.key)} className={chip(level === item.key)}>
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <label className="sr-only" htmlFor="coverage-category">
                    Care area
                  </label>
                  <select id="coverage-category" value={category} onChange={(event) => setCategory(event.target.value)} className={field}>
                    <option value="">All care areas</option>
                    {categories.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <label className="relative min-w-[10rem] flex-1">
                    <span className="sr-only">Search specialties</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      type="search"
                      value={specialtySearch}
                      onChange={(event) => setSpecialtySearch(event.target.value)}
                      placeholder="Search specialties"
                      className={`${field} w-full pl-9`}
                    />
                  </label>
                </div>
              </div>
              {shownSpecialties.length ? (
                <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto" aria-label="Specialties, biggest gap first">
                  {shownSpecialties.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: "specialty", id: row.id })}
                        className="grid w-full grid-cols-1 items-center gap-1 px-4 py-2.5 text-left hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tiba-blue/50 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:gap-4"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900">{row.name}</span>
                          <span className="block truncate text-xs text-slate-600">{row.category_name}</span>
                        </span>
                        <DotStrip facilities={row.facilities ?? []} />
                        <span className="flex items-center gap-2 sm:justify-end">
                          <span className="whitespace-nowrap text-sm tabular-nums text-slate-700">
                            {row.bookable_clinicians} {row.bookable_clinicians === 1 ? "clinician" : "clinicians"}
                          </span>
                          <LevelPill level={row.level} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="p-4 text-sm text-slate-700">
                  {specialties.length
                    ? "No specialty matches these filters."
                    : "There are no active specialties yet. Add them under Services, then give providers the specialty."}
                </p>
              )}
            </section>

            <section aria-labelledby="coverage-gap-facilities" className={`${panel} flex flex-col`}>
              <div className="border-b border-slate-100 p-4">
                <h2 id="coverage-gap-facilities" className="text-lg font-semibold text-slate-950">
                  Facilities with most gaps
                </h2>
                <p className="text-sm text-slate-600">
                  {data.totals.offered_without_provider} offerings across all facilities have nobody to deliver them.
                </p>
              </div>
              {gapRanking.length ? (
                <ol className="flex-1 divide-y divide-slate-100">
                  {gapRanking.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => setSelection({ kind: "facility", id: item.id })}
                        className="block w-full px-4 py-2.5 text-left hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tiba-blue/50"
                      >
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 truncate text-sm font-medium text-slate-900">{item.name}</span>
                          <span className="shrink-0 text-sm tabular-nums">
                            <span className="font-semibold text-red-800">{item.services_without_provider}</span>
                            <span className="text-slate-500"> of {item.services_offered}</span>
                          </span>
                        </span>
                        <span className="mt-1.5 block">
                          <GapBar part={item.services_without_provider} whole={item.services_offered} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="p-4 text-sm text-slate-700">Every facility has someone for each service it offers.</p>
              )}
              {facilities.length > gapRanking.length && (
                <button
                  type="button"
                  onClick={() => {
                    setTab("facilities");
                    setOnlyGaps(false);
                    scrollToDetail();
                  }}
                  className="min-h-[44px] border-t border-slate-100 px-4 text-left text-sm font-semibold text-tiba-blue hover:bg-slate-50"
                >
                  All {facilities.length} facilities
                </button>
              )}
            </section>
          </div>

          <section id="coverage-detail" aria-label="Details" className={panel}>
            <div role="tablist" aria-label="Details" className="flex gap-1 border-b border-slate-100 px-3 pt-3">
              {(
                [
                  ["facilities", `Facilities (${facilities.length})`],
                  ["providers", providers ? `Providers (${providers.length})` : "Providers"]
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`coverage-tab-${key}`}
                  aria-selected={tab === key}
                  aria-controls={tab === key ? `coverage-panel-${key}` : undefined}
                  tabIndex={tab === key ? 0 : -1}
                  onClick={() => setTab(key)}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                    const next: DetailTab = tab === "facilities" ? "providers" : "facilities";
                    setTab(next);
                    window.requestAnimationFrame(() => document.getElementById(`coverage-tab-${next}`)?.focus());
                  }}
                  className={`min-h-[44px] rounded-t-lg px-4 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50 ${
                    tab === key ? "border-b-2 border-tiba-blue text-tiba-blue" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "facilities" && (
              <div id="coverage-panel-facilities" role="tabpanel" aria-labelledby="coverage-tab-facilities" className="p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <label className="relative min-w-[12rem] flex-1">
                    <span className="sr-only">Search facilities</span>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input type="search" value={facilitySearch} onChange={(event) => setFacilitySearch(event.target.value)} placeholder="Search facilities" className={`${field} w-full pl-9`} />
                  </label>
                  <button type="button" aria-pressed={onlyGaps} onClick={() => setOnlyGaps((value) => !value)} className={chip(onlyGaps)}>
                    Only with gaps
                  </button>
                </div>
                {shownFacilities.length ? (
                  <div className="overflow-x-auto" role="region" aria-label="Facilities" tabIndex={0}>
                    <table className="min-w-full text-left text-sm">
                      <caption className="sr-only">Facilities, most gaps first</caption>
                      <thead className="border-b border-slate-200 text-xs text-slate-600">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-semibold">Facility</th>
                          <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">Services</th>
                          <th scope="col" className="px-3 py-2 font-semibold">Nobody to do it</th>
                          {providers && <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">Providers</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {shownFacilities.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50">
                            <th scope="row" className="px-3 py-2 font-medium">
                              <button type="button" onClick={() => setSelection({ kind: "facility", id: item.id })} className="min-h-[44px] text-left text-tiba-blue hover:underline">
                                {item.name}
                              </button>
                              {item.county && <span className="block text-xs font-normal text-slate-600">{item.county}</span>}
                            </th>
                            <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{item.services_offered}</td>
                            <td className="w-28 px-3 py-2 sm:w-48">
                              <span className={`block tabular-nums ${item.services_without_provider ? "font-semibold text-red-800" : "text-emerald-800"}`}>
                                {item.services_without_provider ? item.services_without_provider : "None"}
                              </span>
                              {item.services_without_provider > 0 && <GapBar part={item.services_without_provider} whole={item.services_offered} />}
                            </td>
                            {providers && <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{providersByFacility.get(item.id) ?? 0}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-slate-700">{facilities.length ? "No facility matches these filters." : "No active facility offers a service yet."}</p>
                )}
              </div>
            )}

            {tab === "providers" && (
              <div id="coverage-panel-providers" role="tabpanel" aria-labelledby="coverage-tab-providers" className="p-4">
                {!providers ? (
                  <p className="text-sm text-slate-700">The provider list appears once the server is updated.</p>
                ) : (
                  <>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor="provider-specialty">
                        Specialty
                      </label>
                      <select id="provider-specialty" value={providerSpecialty} onChange={(event) => setProviderSpecialty(event.target.value)} className={field}>
                        <option value="">All specialties</option>
                        {[...specialties]
                          .sort((a, b) => a.name.localeCompare(b.name))
                          .map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.name}
                            </option>
                          ))}
                      </select>
                      <label className="sr-only" htmlFor="provider-facility">
                        Facility
                      </label>
                      <select id="provider-facility" value={providerFacility} onChange={(event) => setProviderFacility(event.target.value)} className={`${field} max-w-[16rem]`}>
                        <option value="">All facilities</option>
                        {facilityOptions.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))}
                      </select>
                      <label className="relative min-w-[10rem] flex-1">
                        <span className="sr-only">Search providers</span>
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input type="search" value={providerSearch} onChange={(event) => setProviderSearch(event.target.value)} placeholder="Search providers" className={`${field} w-full pl-9`} />
                      </label>
                      {providerFiltersActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setProviderSpecialty("");
                            setProviderFacility("");
                            setProviderStatus("all");
                            setProviderSearch("");
                          }}
                          className="min-h-[44px] px-2 text-sm font-semibold text-tiba-blue hover:underline"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                    <div role="group" aria-label="Status" className="mb-3 flex flex-wrap gap-1.5">
                      {STATUS_FILTERS.map((key) => {
                        const count = key === "all" ? providerBase.length : providerBase.filter((item) => item.status === key).length;
                        return (
                          <button key={key} type="button" aria-pressed={providerStatus === key} onClick={() => setProviderStatus(key)} className={chip(providerStatus === key)}>
                            {key === "all" ? "All" : PROVIDER_STATUS[key].label}
                            <span className="tabular-nums opacity-80">{count}</span>
                          </button>
                        );
                      })}
                    </div>
                    {shownProviders.length ? (
                      <div className="overflow-x-auto" role="region" aria-label="Providers" tabIndex={0}>
                        <table className="min-w-full text-left text-sm">
                          <caption className="sr-only">Providers with their specialties and whether they can be booked</caption>
                          <thead className="border-b border-slate-200 text-xs text-slate-600">
                            <tr>
                              <th scope="col" className="px-3 py-2 font-semibold">Provider</th>
                              <th scope="col" className="px-3 py-2 font-semibold">Specialties</th>
                              <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {shownProviders.map((item) => (
                              <tr key={item.id}>
                                <th scope="row" className="px-3 py-2 align-top font-medium text-slate-900">
                                  {item.name}
                                  <button
                                    type="button"
                                    onClick={() => setSelection({ kind: "facility", id: item.facility_id })}
                                    className="block min-h-[44px] text-left text-xs font-normal text-tiba-blue hover:underline"
                                  >
                                    {item.facility_name}
                                  </button>
                                </th>
                                <td className="px-3 py-2 align-top">
                                  {item.specialties.length ? (
                                    <span className="flex flex-wrap gap-1">
                                      {item.specialties.map((sp) => (
                                        <span
                                          key={sp.id}
                                          className={`rounded-md px-1.5 py-0.5 text-xs ${sp.bookable ? "bg-emerald-50 text-emerald-900" : "bg-slate-100 text-slate-600 line-through decoration-slate-400"}`}
                                        >
                                          {sp.name}
                                          {!sp.bookable && <span className="sr-only"> (cannot be booked)</span>}
                                        </span>
                                      ))}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-500">None</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 align-top">
                                  <ProviderStatusPill status={item.status} />
                                  {PROVIDER_STATUS[item.status]?.hint && <span className="mt-1 block text-xs text-slate-600">{PROVIDER_STATUS[item.status].hint}</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-700">{providers.length ? "No provider matches these filters." : "No verified provider yet."}</p>
                    )}
                  </>
                )}
              </div>
            )}
          </section>

          <details className="rounded-xl bg-white p-4 text-sm text-slate-700 ring-1 ring-slate-200">
            <summary className="min-h-[24px] cursor-pointer font-semibold text-slate-900">How these are counted</summary>
            <dl className="mt-3 space-y-2">
              {Object.entries(data.definitions).map(([key, text]) => (
                <div key={key}>
                  <dt className="font-medium text-slate-900">{DEFINITION_LABEL[key] ?? key}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </details>

          <SidePanel
            open={Boolean(selectedSpecialty || selectedFacility)}
            title={selectedSpecialty?.name ?? selectedFacility?.name ?? ""}
            subtitle={
              selectedSpecialty ? (
                <span className="flex flex-wrap items-center gap-2">
                  {selectedSpecialty.category_name} <LevelPill level={selectedSpecialty.level} />
                </span>
              ) : (
                selectedFacility?.county
              )
            }
            onClose={() => setSelection(null)}
          >
            {selectedSpecialty && (
              <SpecialtyDetail
                specialty={selectedSpecialty}
                providers={providers}
                onOpenFacility={(id) => setSelection({ kind: "facility", id })}
                onShowProviders={() => showProvidersFor(selectedSpecialty.id)}
              />
            )}
            {selectedFacility && (
              <FacilityDetail facility={selectedFacility} providers={providers} onOpenSpecialty={(id) => setSelection({ kind: "specialty", id })} />
            )}
          </SidePanel>
        </>
      )}
    </div>
  );
};

const DEFINITION_LABEL: Record<string, string> = {
  provider: "Provider",
  facility_offering: "Facility offering",
  bookable_clinicians: "Can be booked",
  bookings: "Bookings",
  waiting_for_clinician: "Waiting now",
  facility_services: "Facilities",
  providers: "Provider list"
};

export default SpecialistCoveragePage;
