import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { COMPANY_PHONE, COMPANY_PHONE_LOCAL } from "../../../shared/constants/contact";
import { Stepper } from "../../../shared/components/Stepper";
import { WidgetError } from "../../../shared/components/WidgetError";
import { careServiceImage } from "../../../shared/utils/careServiceImage";
import { facilityArrivalSource, fetchFacilityPage, isFacilityPageMissing } from "../../../shared/libs/facilityPage";
import {
  fetchHomeCareServices,
  type HomeCareClinic,
  type HomeCareRequestResult,
  type HomeCareService
} from "../../../shared/libs/homeCarePublic";
import { homeCareBookingPath } from "../../../shared/utils/returnPath";
import { DetailsStep } from "../components/homeCare/DetailsStep";
import { DoneStep } from "../components/homeCare/DoneStep";
import { PayStep } from "../components/homeCare/PayStep";
import { PlaceStep, type VisitPlace } from "../components/homeCare/PlaceStep";
import { ServiceStep, type ClinicOffer } from "../components/homeCare/ServiceStep";
import { TimeStep, type VisitTime } from "../components/homeCare/TimeStep";

const STEPS = [{ title: "Care" }, { title: "Place" }, { title: "Time" }, { title: "Details" }];
// An ambulance is needed now, so there is no time to choose.
const AMBULANCE_STEPS = [{ title: "Service" }, { title: "Place" }, { title: "Details" }];
const REGION_LABELS = ["Choose the care you need", "Confirm where we should come", "Choose a time", "Your details", "Request sent"];

/**
 * Where a visitor who is not signed in asks for a carer to visit them at home. It is a page, not a popup, and it asks as little
 * as it can: the place is read from the device, the nearest clinic that reaches it is picked for them, and a text code takes
 * the place of a password. Home care is paid after the visit. An ambulance is paid
 * for before it is sent: after the request, PayStep follows the M-Pesa prompt until it is paid.
 */
export const BookHomeCare = () => {
  // The same flow serves an ambulance (?care=ambulance): the services shown are ambulance services, there is no time to
  // choose, and the numbers to call stay at the top for anyone in real danger.
  const [searchParams] = useSearchParams();
  const ambulance = searchParams.get("care") === "ambulance";
  // Opened from a facility's page (?clinic=<link name>&service=<id>): that service is chosen and the visit is pinned to that
  // facility. A page that is gone or switched off says so and then offers the ordinary booking, so the visitor is never
  // stuck; any other failure to load it asks to try again, so a visit meant for that facility never goes elsewhere quietly.
  const clinicSlug = ambulance ? "" : (searchParams.get("clinic") ?? "").trim();
  const wantedService = ambulance ? "" : (searchParams.get("service") ?? "").trim();
  const clinicQuery = useQuery({
    queryKey: ["public", "facility-page", clinicSlug],
    queryFn: () => fetchFacilityPage(clinicSlug),
    enabled: Boolean(clinicSlug),
    staleTime: 60_000,
    retry: (count, error) => !isFacilityPageMissing(error) && count < 2
  });
  const clinic = clinicSlug && clinicQuery.data?.id ? clinicQuery.data : null;
  const pinned = useMemo(() => (clinic ? { id: clinic.id, name: clinic.name } : null), [clinic]);
  const clinicServiceIds = useMemo(() => (clinic ? clinic.homeServices.map((item) => item.serviceId) : null), [clinic]);
  const clinicOffer = useMemo<ClinicOffer | null>(
    () =>
      clinic
        ? { name: clinic.name, prices: new Map(clinic.homeServices.map((item) => [item.serviceId, { cents: item.priceCents, currency: item.currency }])) }
        : null,
    [clinic]
  );
  // Judged only while there is no usable clinic: a background refresh that fails later keeps the clinic already shown.
  const noClinicYet = Boolean(clinicSlug) && !clinic;
  // Not found, or an answer with no facility in it: either way this clinic cannot be booked through the link.
  const clinicGone =
    noClinicYet && ((clinicQuery.isError && isFacilityPageMissing(clinicQuery.error)) || (clinicQuery.isSuccess && !clinicQuery.data?.id));
  const clinicFailed = noClinicYet && clinicQuery.isError && !clinicGone;
  // Pending, not only loading: a request paused while offline is still waiting, and the booking must not start unpinned.
  const clinicPending = noClinicYet && clinicQuery.isPending;
  const waitingForClinic = clinicPending || clinicFailed;
  const services = useQuery({
    queryKey: ["public", "home-care", "services", "home"],
    queryFn: () => fetchHomeCareServices("home"),
    enabled: Boolean(wantedService),
    staleTime: 60_000
  });
  const steps = ambulance ? AMBULANCE_STEPS : STEPS;
  const [step, setStep] = useState(0);
  const [service, setService] = useState<HomeCareService | null>(null);
  const [place, setPlace] = useState<VisitPlace>({ place: null, landmark: "" });
  const [clinics, setClinics] = useState<HomeCareClinic[]>([]);
  const [time, setTime] = useState<VisitTime>({ mode: "asap" });
  const [result, setResult] = useState<HomeCareRequestResult | null>(null);
  const [phoneUsed, setPhoneUsed] = useState("");
  // An ambulance is paid for before it is sent: after the request, the page waits for the M-Pesa payment.
  const [paid, setPaid] = useState(false);
  const markPaid = useCallback(() => setPaid(true), []);
  const region = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  // The service named in the link is chosen once, when the list (and the clinic, if any) has loaded. A service the clinic
  // does not offer at home is not chosen: the visitor picks from its list instead.
  const preselected = useRef(false);
  useEffect(() => {
    if (preselected.current || !wantedService || waitingForClinic || !services.data) return;
    preselected.current = true;
    const found = services.data.find((item) => item.id === wantedService);
    if (!found || (clinicServiceIds && !clinicServiceIds.includes(found.id))) return;
    setService(found);
    setStep(1);
  }, [wantedService, waitingForClinic, services.data, clinicServiceIds]);

  // Any change of pin (leaving it with "See other clinics" or "Find a clinic that does", or coming back to it with the
  // browser's Back) keeps the service and the place but not the answer about who reaches it, which was for the old
  // choice. Back to the place, where coverage is checked again, so a request never mixes one clinic with another's pin.
  // Keyed on the clinic in the address as well as the loaded pin, so the change counts even before the clinic has loaded.
  const pinKey = `${clinicSlug}|${pinned?.id ?? ""}`;
  const lastPin = useRef(pinKey);
  useEffect(() => {
    const now = pinKey;
    if (lastPin.current === now) return;
    lastPin.current = now;
    setClinics([]);
    // Back at a facility that does not offer the chosen care at home: choose again from its own list.
    if (service && clinicServiceIds && !clinicServiceIds.includes(service.id)) {
      setService(null);
      setStep(0);
      return;
    }
    setStep((current) => (current > 1 ? 1 : current));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on a change of pin only; service and list are read as they are then
  }, [pinKey]);

  // A change of step moves the screen reader and the scroll to the new step, as the telemedicine page does.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    region.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step, result]);

  const done = result !== null;
  const stepperCurrent = ambulance ? Math.min(step === 3 ? 2 : step, 2) : Math.min(step, STEPS.length - 1);

  return (
    <section className="container mx-auto px-4 pb-16 pt-4 sm:pt-8 md:px-6">
      <div className={step === 0 && !done ? "w-full" : "mx-auto w-full max-w-2xl"}>
        <h1 className="mb-3 text-xl font-bold tracking-tight text-slate-950 sm:mb-5 sm:text-3xl">
          {ambulance ? "Request an ambulance" : pinned ? `Book a home visit with ${pinned.name}` : "Book home care"}
        </h1>

        {pinned && !done && (
          <p className="-mt-1 mb-4 text-sm text-slate-600">
            Your visit goes to {pinned.name}.{" "}
            <Link
              to={homeCareBookingPath(service ? { service: service.id } : {})}
              className="inline-flex min-h-[44px] items-center font-semibold text-tiba-blue underline underline-offset-2"
            >
              See other clinics
            </Link>
          </p>
        )}

        {clinicPending && !clinicFailed && (
          <p role="status" aria-live="polite" className="mb-4 text-sm text-slate-600">
            Loading the clinic…
          </p>
        )}

        {clinicFailed && <WidgetError what="the clinic" onRetry={() => void clinicQuery.refetch()} className="mb-4" />}

        {clinicGone && !done && (
          <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            The clinic in your link is not taking bookings here right now. You can book with a clinic that visits you below.
          </p>
        )}

        {ambulance && !done && (
          <div className="mb-5 rounded-2xl border-2 border-tiba-blue bg-white p-4" role="note">
            <p className="mb-3 font-semibold text-slate-900">
              Need an ambulance? Book now below, or call {COMPANY_PHONE_LOCAL} <span className="font-normal text-slate-600">(non-emergency)</span>
            </p>
            <a
              href={`tel:${COMPANY_PHONE}`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-tiba-blue px-4 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tiba-blue"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
              Call {COMPANY_PHONE_LOCAL}
            </a>
          </div>
        )}

        {!done && (
          <div className="mb-5">
            <Stepper steps={steps} current={stepperCurrent} compactOnMobile showDescriptions={false} />
          </div>
        )}

        {!done && step > 0 && service && (
          <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
            <img src={careServiceImage(service)} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" />
            <span className="font-semibold text-slate-900">{service.name}</span>
            <button type="button" className="min-h-[44px] font-semibold text-tiba-blue underline underline-offset-2" onClick={() => setStep(0)}>
              Change
            </button>
          </p>
        )}

        {/* While the clinic in the link is loading or failed, no step is shown: nothing can be booked without its pin. */}
        <div ref={region} role="region" aria-label={REGION_LABELS[done ? 4 : step]} tabIndex={-1} className="outline-none" hidden={waitingForClinic && !done}>
          {done && result && service && ambulance && result.payment && !paid && (
            <PayStep result={result} phone={phoneUsed} onPaid={markPaid} />
          )}
          {done && result && service && (!ambulance || !result.payment || paid) && (
            <DoneStep result={result} serviceName={service.name} phone={phoneUsed} ambulance={ambulance} />
          )}

          {!done && step === 0 && !waitingForClinic && (
            <ServiceStep
              kind={ambulance ? "ambulance" : "home"}
              clinic={clinicOffer}
              onChoose={(chosen) => {
                if (service?.id !== chosen.id) setClinics([]);
                setService(chosen);
                setStep(1);
              }}
            />
          )}

          {!done && step === 1 && service && (
            <PlaceStep
              service={service}
              value={place}
              onChange={setPlace}
              ambulance={ambulance}
              pinned={pinned}
              onContinue={(reaching) => {
                setClinics(reaching);
                setStep(ambulance ? 3 : 2);
              }}
            />
          )}

          {!done && step === 2 && <TimeStep value={time} onContinue={(chosen) => { setTime(chosen); setStep(3); }} />}

          {!done && step === 3 && service && place.place && clinics[0] && (
            <DetailsStep
              serviceId={service.id}
              facilityId={clinics[0].id}
              place={{ ...place.place.coords, address: place.place.name, landmark: place.landmark }}
              scheduledAt={time.mode === "later" ? new Date(time.at).toISOString() : null}
              ambulance={ambulance}
              pinnedFacilityId={pinned?.id ?? null}
              source={pinned ? facilityArrivalSource(pinned.id) : null}
              pinnedName={pinned?.name ?? null}
              onDone={(created, phone) => {
                setResult(created);
                setPhoneUsed(phone);
              }}
            />
          )}
        </div>

        {!done && step > 0 && !waitingForClinic && (
          <button
            type="button"
            className="mt-4 min-h-[44px] font-semibold text-slate-600 underline underline-offset-2"
            onClick={() => setStep(ambulance && step === 3 ? 1 : step - 1)}
          >
            Back
          </button>
        )}
      </div>
    </section>
  );
};

export default BookHomeCare;
