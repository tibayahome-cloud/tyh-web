import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useParams } from "react-router-dom";

import { Skeleton } from "../../../shared/components/Skeleton";
import { WidgetError } from "../../../shared/components/WidgetError";
import { fetchFacilitySlugByCode, isFacilityPageMissing } from "../../../shared/libs/facilityPage";
import { PUBLIC_TELEMEDICINE_BOOKING_PATH } from "../../../shared/utils/returnPath";

/**
 * `/q/<code>`: where a facility's QR code points. The code never changes, so a printed poster keeps working after the
 * facility is renamed; this looks up the facility's current page and goes there, marked as a visit from a QR code.
 */
export const FacilityShortLink = () => {
  const { code = "" } = useParams();
  const query = useQuery({
    queryKey: ["public", "facility-code", code],
    queryFn: () => fetchFacilitySlugByCode(code),
    enabled: Boolean(code),
    retry: (count, error) => !isFacilityPageMissing(error) && count < 2
  });

  if (query.data) {
    return <Navigate to={`/f/${encodeURIComponent(query.data)}?from=qr`} replace />;
  }

  const missing = !code || (query.isError && isFacilityPageMissing(query.error));

  return (
    <section className="container mx-auto max-w-3xl space-y-4 px-4 pb-16 pt-4 sm:pt-8 md:px-6">
      {query.isLoading && code && (
        <div className="space-y-4" role="status" aria-busy="true">
          <h1 className="sr-only">Opening the clinic's page</h1>
          <Skeleton height={44} width="70%" />
          <Skeleton height={120} />
        </div>
      )}
      {missing && (
        <div className="space-y-3">
          <h1 className="text-2xl font-bold text-tiba-blue">This code does not open a clinic page</h1>
          <p className="text-slate-700">
            The clinic may not be taking bookings on Tiba Ya Home at the moment. You can still book a video consultation
            with another clinic.
          </p>
          <Link
            to={PUBLIC_TELEMEDICINE_BOOKING_PATH}
            className="inline-flex min-h-11 items-center rounded-xl bg-tiba-blue px-5 text-sm font-semibold text-white hover:bg-tiba-blue/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tiba-blue"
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
    </section>
  );
};

export default FacilityShortLink;
