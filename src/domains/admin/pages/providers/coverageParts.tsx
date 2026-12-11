import type { ReactNode } from "react";
import Drawer from "@mui/material/Drawer";
import { Link } from "react-router-dom";
import { X } from "lucide-react";

import type {
  CoverageFacility,
  CoverageKind,
  CoverageLevel,
  CoverageProvider,
  CoverageProviderStatus,
  CoverageSpecialty,
  CoverageSpecialtyFacility
} from "../../../../shared/libs/specialistCoverage";

// Building blocks of the Specialist coverage page. Colour is reserved for meaning: emerald for someone who can be
// booked, amber for one person only, red for nobody. Every colour sits next to words, never alone.

const KIND_LABEL: Record<CoverageKind, string> = { video: "Video", home: "Home visit" };
export const kindLabel = (kind: string) => KIND_LABEL[kind as CoverageKind] ?? "Other";

export const LEVEL: Record<CoverageLevel, { label: string; className: string }> = {
  none: { label: "No provider", className: "bg-red-50 text-red-800 ring-red-200" },
  // Someone holds the specialty, but no facility of theirs offers it: patients cannot book anyone.
  not_bookable: { label: "Can't be booked", className: "bg-red-50 text-red-800 ring-red-200" },
  thin: { label: "One provider", className: "bg-amber-50 text-amber-900 ring-amber-200" },
  ok: { label: "Covered", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" }
};
const UNKNOWN = { label: "Unknown", className: "bg-slate-50 text-slate-800 ring-slate-200" };

const PILL = "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1";

export const LevelPill = ({ level }: { level: CoverageLevel | string }) => {
  const shown = LEVEL[level as CoverageLevel] ?? UNKNOWN;
  return <span className={`${PILL} ${shown.className}`}>{shown.label}</span>;
};

export const PROVIDER_STATUS: Record<CoverageProviderStatus, { label: string; className: string; hint: string }> = {
  bookable: { label: "Can be booked", className: "bg-emerald-50 text-emerald-800 ring-emerald-200", hint: "" },
  video_off: {
    label: "Video off",
    className: "bg-amber-50 text-amber-900 ring-amber-200",
    hint: "Their facility offers their specialty: switch on video consultations"
  },
  not_offered: {
    label: "Not offered there",
    className: "bg-red-50 text-red-800 ring-red-200",
    hint: "Their facility does not offer any of their specialties"
  },
  no_specialty: {
    label: "No video specialty",
    className: "bg-slate-50 text-slate-700 ring-slate-200",
    hint: "Home or in-person work only, or no specialty given yet"
  }
};

export const ProviderStatusPill = ({ status }: { status: string }) => {
  const shown = PROVIDER_STATUS[status as CoverageProviderStatus] ?? { ...UNKNOWN, hint: "" };
  return <span className={`${PILL} ${shown.className}`}>{shown.label}</span>;
};

// One dot per facility offering the specialty: filled when someone there can be booked, hollow when nobody can.
// The breadth (how many dots) and the depth (how many filled) read in one glance.
const MAX_DOTS = 12;

export const DotStrip = ({ facilities }: { facilities: CoverageSpecialtyFacility[] }) => {
  const ready = facilities.filter((item) => item.bookable_clinicians > 0).length;
  const label = facilities.length
    ? `Offered at ${facilities.length} ${facilities.length === 1 ? "facility" : "facilities"}; ${ready} can take bookings`
    : "Not offered at any facility";
  return (
    <span className="flex min-h-[12px] flex-wrap items-center gap-1" role="img" aria-label={label}>
      {facilities.length === 0 && <span className="text-xs text-slate-500">Not offered</span>}
      {facilities.slice(0, MAX_DOTS).map((item) => (
        <span
          key={item.facility_id}
          title={`${item.name}: ${item.bookable_clinicians ? `${item.bookable_clinicians} can be booked` : "nobody can be booked"}`}
          className={
            item.bookable_clinicians
              ? "h-2.5 w-2.5 rounded-full bg-emerald-500"
              : "h-2.5 w-2.5 rounded-full bg-white ring-2 ring-inset ring-red-400"
          }
        />
      ))}
      {facilities.length > MAX_DOTS && <span className="text-xs text-slate-600">+{facilities.length - MAX_DOTS}</span>}
    </span>
  );
};

// A share of a whole as a thin bar, with the numbers written beside it.
export const GapBar = ({ part, whole }: { part: number; whole: number }) => {
  const share = whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
      <span className="block h-full rounded-full bg-red-400" style={{ width: `${share}%` }} />
    </span>
  );
};

type SidePanelProps = { open: boolean; title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode };

// Drill-down beside the overview instead of a page jump, so the overview stays where it was. Full width on a phone.
export const SidePanel = ({ open, title, subtitle, onClose, children }: SidePanelProps) => (
  <Drawer
    anchor="right"
    open={open}
    onClose={onClose}
    PaperProps={{ role: "dialog", "aria-modal": true, "aria-label": title, sx: { width: { xs: "100%", sm: 480 }, maxWidth: "100%" } }}
    ModalProps={{ keepMounted: false }}
  >
    <div className="flex h-full flex-col">
      <div className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
          {subtitle && <div className="mt-1 text-sm text-slate-600">{subtitle}</div>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">{children}</div>
    </div>
  </Drawer>
);

export const Stat = ({ label, value, tone }: { label: string; value: ReactNode; tone?: "bad" | "warn" }) => (
  <div className="rounded-lg bg-slate-50 px-3 py-2">
    <dt className="text-xs text-slate-600">{label}</dt>
    <dd className={`text-lg font-semibold tabular-nums ${tone === "bad" ? "text-red-800" : tone === "warn" ? "text-amber-900" : "text-slate-950"}`}>
      {value}
    </dd>
  </div>
);

const rowButton =
  "flex w-full min-h-[44px] items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/50";

export const SpecialtyDetail = ({
  specialty,
  providers,
  onOpenFacility,
  onShowProviders
}: {
  specialty: CoverageSpecialty;
  providers: CoverageProvider[] | null;
  onOpenFacility: (facilityId: string) => void;
  onShowProviders: () => void;
}) => {
  const holders = (providers ?? []).filter((provider) => provider.specialties.some((item) => item.id === specialty.id));
  const facilities = specialty.facilities ?? [];
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Can be booked" value={specialty.bookable_clinicians} tone={specialty.bookable_clinicians ? undefined : "bad"} />
        <Stat label="Hold the specialty" value={specialty.providers} />
        <Stat label="Facilities offering" value={specialty.facilities_offering} />
        <Stat label="Bookings, 30 days" value={specialty.bookings_30d} />
        <Stat label="Bookings, 90 days" value={specialty.bookings_90d} />
        <Stat label="Waiting now" value={specialty.waiting_for_clinician} tone={specialty.waiting_for_clinician ? "warn" : undefined} />
        <Stat label="Bookings per holder, 90 days" value={specialty.bookings_90d_per_provider ?? "Nobody holds it"} />
      </dl>

      <section aria-labelledby="sp-facilities">
        <h3 id="sp-facilities" className="text-sm font-semibold text-slate-900">
          Facilities offering it
        </h3>
        {facilities.length ? (
          <ul className="mt-2 divide-y divide-slate-100">
            {facilities.map((item) => (
              <li key={item.facility_id}>
                <button type="button" className={rowButton} onClick={() => onOpenFacility(item.facility_id)}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-900">{item.name}</span>
                    {item.county && <span className="block text-xs text-slate-600">{item.county}</span>}
                  </span>
                  <span className={`shrink-0 text-sm tabular-nums ${item.bookable_clinicians ? "text-emerald-800" : "font-semibold text-red-800"}`}>
                    {item.bookable_clinicians ? `${item.bookable_clinicians} can be booked` : "Nobody can be booked"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-700">No facility offers it as a video consultation yet.</p>
        )}
      </section>

      {providers && (
        <section aria-labelledby="sp-providers">
          <div className="flex items-center justify-between gap-2">
            <h3 id="sp-providers" className="text-sm font-semibold text-slate-900">
              Providers with this specialty
            </h3>
            {holders.length > 0 && (
              <button type="button" onClick={onShowProviders} className="min-h-[44px] text-sm font-semibold text-tiba-blue hover:underline">
                Show in the provider list
              </button>
            )}
          </div>
          {holders.length ? (
            <ul className="mt-1 divide-y divide-slate-100 text-sm">
              {holders.map((provider) => (
                <li key={provider.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-900">{provider.name}</span>
                    <span className="block truncate text-xs text-slate-600">{provider.facility_name}</span>
                  </span>
                  <ProviderStatusPill status={provider.status} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-700">Nobody holds this specialty. Give it to a provider under their profile.</p>
          )}
        </section>
      )}
    </>
  );
};

export const FacilityDetail = ({
  facility,
  providers,
  onOpenSpecialty
}: {
  facility: CoverageFacility;
  providers: CoverageProvider[] | null;
  onOpenSpecialty: (specialtyId: string) => void;
}) => {
  const uncovered = facility.services.filter((service) => service.providers === 0);
  const covered = facility.services.filter((service) => service.providers > 0);
  const staff = (providers ?? []).filter((provider) => provider.facility_id === facility.id);
  const serviceRow = (service: CoverageFacility["services"][number]) => (
    <li key={service.service_id} className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-slate-900">{service.name}</span>
        <span className="block text-xs text-slate-600">
          {kindLabel(service.kind)}
          {service.specialty_name && service.specialty_id && (
            <>
              {", "}
              <button
                type="button"
                onClick={() => onOpenSpecialty(service.specialty_id as string)}
                className="inline-flex min-h-[44px] items-center text-tiba-blue hover:underline"
              >
                {service.specialty_name}
              </button>
            </>
          )}
        </span>
      </span>
      <span className={`shrink-0 tabular-nums ${service.providers ? "text-slate-800" : "font-semibold text-red-800"}`}>
        {service.providers ? `${service.providers} ${service.providers === 1 ? "provider" : "providers"}` : "Nobody"}
      </span>
    </li>
  );
  return (
    <>
      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Services offered" value={facility.services_offered} />
        <Stat label="Nobody to do it" value={facility.services_without_provider} tone={facility.services_without_provider ? "bad" : undefined} />
        <Stat label="Providers" value={providers ? staff.length : "-"} />
      </dl>

      <section aria-labelledby="fa-gaps">
        <h3 id="fa-gaps" className="text-sm font-semibold text-slate-900">
          Offered, nobody to do it ({uncovered.length})
        </h3>
        {uncovered.length ? (
          <ul className="mt-1 divide-y divide-slate-100 text-sm">{uncovered.map(serviceRow)}</ul>
        ) : (
          <p className="mt-2 text-sm text-slate-700">Every service here has someone who can deliver it.</p>
        )}
      </section>

      {providers && (
        <section aria-labelledby="fa-providers">
          <h3 id="fa-providers" className="text-sm font-semibold text-slate-900">
            Providers ({staff.length})
          </h3>
          {staff.length ? (
            <ul className="mt-1 divide-y divide-slate-100 text-sm">
              {staff.map((provider) => (
                <li key={provider.id} className="py-2">
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate font-medium text-slate-900">{provider.name}</span>
                    <ProviderStatusPill status={provider.status} />
                  </span>
                  {provider.specialties.length > 0 && (
                    <span className="mt-1 block text-xs text-slate-600">{provider.specialties.map((item) => item.name).join(", ")}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-700">No verified provider works here yet.</p>
          )}
        </section>
      )}

      {covered.length > 0 && (
        <details className="group">
          <summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-slate-900">
            Covered services ({covered.length})
          </summary>
          <ul className="divide-y divide-slate-100 text-sm">{covered.map(serviceRow)}</ul>
        </details>
      )}

      <Link
        to={`/admin/facilities/${facility.id}`}
        className="inline-flex min-h-[44px] items-center text-sm font-semibold text-tiba-blue underline-offset-2 hover:underline"
      >
        Open the facility page
      </Link>
    </>
  );
};
