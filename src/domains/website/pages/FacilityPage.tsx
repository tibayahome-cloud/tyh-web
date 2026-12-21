import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { BadgeCheck, House, Video } from "lucide-react";

import { Skeleton } from "../../../shared/components/Skeleton";
import { WidgetError } from "../../../shared/components/WidgetError";
import {
  facilityTypeLabel,
  fetchFacilityPage,
  isFacilityPageMissing,
  isPreviewVisit,
  linkSourceFrom,
  recordFacilityVisit,
  type FacilityPage as FacilityPageData,
  type FacilityPageService
} from "../../../shared/libs/facilityPage";
import { homeCareBookingPath, PUBLIC_TELEMEDICINE_BOOKING_PATH, telemedicineBookingPath } from "../../../shared/utils/returnPath";

// Whole shillings without decimals ("KES 500"); otherwise always two ("KES 123.50").
const money = (cents: number, currency: string) => {
  const digits = cents % 100 === 0 ? 0 : 2;
  return `${currency} ${(cents / 100).toLocaleString("en-KE", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tiba-blue";

const ServiceRow = ({ service, action }: { service: FacilityPageService; action?: React.ReactNode }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:flex-nowrap">
    <div className="min-w-0 flex-1">
      <p className="font-semibold text-slate-900">{service.name}</p>
      {service.estimateMinutes ? <p className="text-sm text-slate-600">{service.estimateMinutes} minutes</p> : null}
    </div>
    <p className="font-semibold tabular-nums text-slate-900">{money(service.priceCents, service.currency)}</p>
    {action}
  </li>
);

const Loaded = ({ page }: { page: FacilityPageData }) => {
  const place = [facilityTypeLabel(page.facilityType), page.county ? `in ${page.county}` : ""].filter(Boolean).join(" ");
  const nothingToBook = page.videoServices.length === 0 && page.homeServices.length === 0;

  return (
    <>
      <header className="space-y-3">
        <p className="text-slate-700">{place}</p>
        <h1 className="text-3xl font-bold leading-tight text-tiba-blue sm:text-4xl">{page.name}</h1>
        <p className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-800">
          <BadgeCheck className="h-4 w-4" aria-hidden="true" />
          Approved on Tiba Ya Home
        </p>
      </header>

      {page.videoServices.length > 0 && (
        <section aria-labelledby="facility-video-heading" className="space-y-3">
          <div className="flex items-center gap-2">
            <Video className="h-5 w-5 text-tiba-blue" aria-hidden="true" />
            <h2 id="facility-video-heading" className="text-lg font-bold text-slate-900">
              Video consultations
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            Choose a consultation, then a time. You pay with M-Pesa before the consultation.
          </p>
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {page.videoServices.map((service) => (
              <ServiceRow
                key={service.serviceKey}
                service={service}
                action={
                  <Link
                    to={telemedicineBookingPath(false, { service: service.serviceKey, facility: page.id })}
                    aria-label={`Book ${service.name} with ${page.name}`}
                    className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-tiba-blue px-5 text-sm font-semibold text-white hover:bg-tiba-blue/90 ${focusRing}`}
                  >
                    Book
                  </Link>
                }
              />
            ))}
          </ul>
        </section>
      )}

      {page.homeServices.length > 0 && (
        <section aria-labelledby="facility-home-heading" className="space-y-3">
          <div className="flex items-center gap-2">
            <House className="h-5 w-5 text-tiba-blue" aria-hidden="true" />
            <h2 id="facility-home-heading" className="text-lg font-bold text-slate-900">
              Home visits
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            Choose a service, then show us where you are. {page.name} visits if your place is in its area. You pay after the visit.
          </p>
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            {page.homeServices.map((service) => (
              <ServiceRow
                key={service.serviceKey}
                service={{ ...service, estimateMinutes: null }}
                action={
                  <Link
                    to={homeCareBookingPath({ service: service.serviceId, clinic: page.slug })}
                    aria-label={`Book ${service.name} at home with ${page.name}`}
                    className={`inline-flex min-h-11 items-center justify-center rounded-xl bg-tiba-blue px-5 text-sm font-semibold text-white hover:bg-tiba-blue/90 ${focusRing}`}
                  >
                    Book
                  </Link>
                }
              />
            ))}
          </ul>
        </section>
      )}

      {nothingToBook && (
        <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-6 text-slate-700">
          {page.name} has no consultations you can book online right now.
        </p>
      )}

      <footer className="space-y-1 border-t border-slate-200 pt-5 text-sm text-slate-600">
        <p>
          Not what you need?{" "}
          <Link to={PUBLIC_TELEMEDICINE_BOOKING_PATH} className={`font-semibold text-tiba-blue underline-offset-2 hover:underline ${focusRing}`}>
            See other clinics
          </Link>
        </p>
        <p>Tiba Ya Home lists approved clinics and hospitals, and handles booking and payment.</p>
      </footer>
    </>
  );
};

/**
 * A facility's own page on Tiba Ya Home, opened from its link or QR code. Shows what can be booked there, with prices, and
 * books a video consultation with that facility. Public facts only. The server answers "not found" for an unknown link, a
 * facility that is not approved, and while facility pages are switched off.
 */
export const FacilityPage = () => {
  const { slug = "" } = useParams();
  const query = useQuery({
    queryKey: ["public", "facility-page", slug],
    queryFn: () => fetchFacilityPage(slug),
    enabled: Boolean(slug),
    staleTime: 60_000,
    retry: (count, error) => !isFacilityPageMissing(error) && count < 2
  });
  const missing = !slug || (query.isError && isFacilityPageMissing(query.error));
  const { search } = useLocation();
  const loaded = query.data;

  // Counted once the page is really there (a missing page counts nothing); once per tab, see recordFacilityVisit.
  useEffect(() => {
    if (loaded?.id && loaded.slug && !isPreviewVisit(search)) void recordFacilityVisit(loaded, linkSourceFrom(search));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per facility; a changed query string is not a new visit
  }, [loaded?.id]);

  return (
    <section className="container mx-auto max-w-3xl space-y-8 px-4 pb-16 pt-4 sm:pt-8 md:px-6">
      {query.isLoading && slug && (
        <div className="space-y-4" role="status" aria-busy="true">
          <h1 className="sr-only">Loading the clinic</h1>
          <Skeleton height={24} width="40%" />
          <Skeleton height={44} width="70%" />
          <Skeleton height={180} />
        </div>
      )}

      {missing && (
        <div className="space-y-3">
          <h1 className="text-2xl font-bold text-tiba-blue">This page is not available</h1>
          <p className="text-slate-700">
            The link may be mistyped, or the clinic is not taking bookings on Tiba Ya Home at the moment.
          </p>
          <Link
            to={PUBLIC_TELEMEDICINE_BOOKING_PATH}
            className={`inline-flex min-h-11 items-center rounded-xl bg-tiba-blue px-5 text-sm font-semibold text-white hover:bg-tiba-blue/90 ${focusRing}`}
          >
            See clinics you can book
          </Link>
        </div>
      )}

      {query.isError && !missing && (
        <>
          <h1 className="sr-only">Clinic page</h1>
          <WidgetError what="this clinic's page" onRetry={() => void query.refetch()} />
        </>
      )}

      {query.data && <Loaded page={query.data} />}
    </section>
  );
};

export default FacilityPage;
