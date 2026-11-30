import classNames from "classnames";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, MessageCircle, RotateCcw } from "lucide-react";

import { Button } from "../../../../shared/components/Button";
import { Input } from "../../../../shared/components/Input";
import { Skeleton } from "../../../../shared/components/Skeleton";
import { createStaffBooking, fetchSlotDoctors, fetchStaffServices, findCaller, type FinderService } from "../../../../shared/libs/staffBooking";
import { useAvailableSlots } from "../../../../shared/hooks/useTelemedicine";
import { discoverRemoteFacilities } from "../../../../shared/libs/telemedicine";
import { getApiError } from "../../../../shared/utils/errors";
import { normalizeMpesaPhone } from "../../../../shared/utils/mpesaPhone";
import {
  facilityLocalDateRange,
  facilityLocalDayLabel,
  facilityToday,
  formatTelemedicineDateTime,
  groupSlotsByFacilityLocalDate,
  TELEMEDICINE_DEFAULT_TIMEZONE
} from "../../../../shared/utils/telemedicine";
import { CallSlip, STEPS, type StepIndex } from "./CallSlip";
import { emptyDraft, loadDraft, money, saveBooked, saveDraft, type CallDraft } from "./draft";
import { groupLabel, matchServices } from "./serviceFinder";

// One week at a time: the open-times request is limited to a week (and to 45 days ahead, below).
const DAYS_SHOWN = 7;
// The furthest ahead open times can be asked for.
const LATEST_DATE_DAYS = 45;

/** A calendar date n days after another (n may be negative), as YYYY-MM-DD. */
const addDays = (date: string, n: number) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + n)).toISOString().slice(0, 10);
};


const focusRing = "focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue focus-visible:ring-offset-1";

/** The question to ask the caller, word for word, above the field it fills. */
const Say = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-lg font-semibold leading-snug text-slate-900">
    <MessageCircle aria-hidden="true" size={20} className="mt-1 shrink-0 text-tiba-blue" />
    <span>
      <span className="sr-only">Ask: </span>&ldquo;{children}&rdquo;
    </span>
  </p>
);

const Notice = ({ tone, children }: { tone: "info" | "warn" | "stop" | "ok"; children: ReactNode }) => (
  <div
    role={tone === "stop" ? "alert" : "status"}
    className={classNames(
      "flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm",
      tone === "stop" && "bg-red-50 text-red-900 ring-1 ring-red-200",
      tone === "warn" && "bg-amber-50 text-amber-900 ring-1 ring-amber-200",
      tone === "ok" && "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200",
      tone === "info" && "bg-slate-50 text-slate-800 ring-1 ring-slate-200"
    )}
  >
    {tone === "ok" ? (
      <CheckCircle2 aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
    ) : tone !== "info" ? (
      <AlertTriangle aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
    ) : null}
    <div>{children}</div>
  </div>
);

/** One choice in a list of choices: a large row with the details staff need to say it out loud. */
const ChoiceRow = ({
  name,
  checked,
  onChange,
  title,
  detail,
  disabled
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  detail?: ReactNode;
  disabled?: boolean;
}) => (
  <label
    className={classNames(
      "flex min-h-[52px] cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 ring-1 transition-colors focus-within:ring-2 focus-within:ring-tiba-blue",
      checked ? "bg-sky-50 ring-tiba-blue" : "bg-white ring-slate-200 hover:ring-slate-300",
      disabled && "cursor-not-allowed opacity-60"
    )}
  >
    <input type="radio" name={name} checked={checked} onChange={onChange} disabled={disabled} className="mt-1 h-4 w-4 accent-tiba-blue" />
    <span className="min-w-0">
      <span className="block text-sm font-semibold text-slate-900">{title}</span>
      {detail && <span className="block text-sm text-slate-600">{detail}</span>}
    </span>
  </label>
);

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

/**
 * A super admin books a video consultation for someone on the phone, in the order the call goes: who is calling and who
 * it is for, what they need, when and with which doctor, their agreement, then payment on the next page. Staff fill it
 * in as the caller answers; every step can be opened again until the booking is made, and nothing they have typed is
 * lost to a reload.
 */
const BookForCallerPage = () => {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<CallDraft>(() => loadDraft() ?? emptyDraft());
  const [step, setStep] = useState<StepIndex>(() => {
    const saved = loadDraft();
    if (!saved) return 0;
    if (saved.doctor && saved.startAt) return 3;
    if (saved.service) return 2;
    if (saved.callerName) return 1;
    return 0;
  });
  const [timeProblem, setTimeProblem] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => saveDraft(draft), [draft]);
  // A new step is announced and focused, so keyboard and screen-reader users land on it.
  useEffect(() => headingRef.current?.focus(), [step]);

  const update = (patch: Partial<CallDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const startNewCall = () => {
    setDraft(emptyDraft());
    setTimeProblem(null);
    setStep(0);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Book for a caller</h1>
          <p className="text-sm text-slate-600">A video consultation, filled in as you talk. Payment comes last.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={startNewCall} className="min-h-[44px]">
          <RotateCcw aria-hidden="true" size={16} className="mr-1.5" />
          Start a new call
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <section aria-labelledby="call-step-heading" className="space-y-5 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-6">
          <h2 id="call-step-heading" ref={headingRef} tabIndex={-1} className="text-sm font-medium text-slate-600 focus:outline-none">
            Step {step + 1} of {STEPS.length}: {STEPS[step]}
          </h2>
          {step === 0 && <CallerStep draft={draft} update={update} onNext={() => setStep(1)} />}
          {step === 1 && (
            <ServiceStep
              draft={draft}
              update={update}
              onBack={() => setStep(0)}
              onNext={() => setStep(2)}
            />
          )}
          {step === 2 && (
            <TimeStep
              draft={draft}
              update={update}
              problem={timeProblem}
              onBack={() => setStep(1)}
              onNext={() => {
                setTimeProblem(null);
                setStep(3);
              }}
            />
          )}
          {step === 3 && (
            <AgreeStep
              draft={draft}
              update={update}
              onBack={() => setStep(2)}
              onTimeGone={(message) => {
                // The time or the doctor went while the call went on: choose again, keeping everything else.
                update({ startAt: null, doctor: null, agreed: false });
                setTimeProblem(message);
                setStep(2);
              }}
              onBooked={(result) => {
                saveBooked({ bookingId: result.bookingId, holdId: result.holdId, draft });
                saveDraft(null);
                navigate(`/admin/book-for-caller/${result.bookingId}`);
              }}
            />
          )}
        </section>

        <div className="lg:sticky lg:top-4">
          <CallSlip draft={draft} current={step} onOpenStep={(target) => setStep(target)} />
        </div>
      </div>
    </div>
  );
};

type StepProps = { draft: CallDraft; update: (patch: Partial<CallDraft>) => void };

const StepActions = ({ onBack, children }: { onBack?: () => void; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
    {onBack ? (
      <Button type="button" variant="ghost" onClick={onBack} className="min-h-[44px]">
        Back
      </Button>
    ) : (
      <span />
    )}
    {children}
  </div>
);

// ---------------------------------------------------------------- 1. Caller

const CallerStep = ({ draft, update, onNext }: StepProps & { onNext: () => void }) => {
  const [phoneTouched, setPhoneTouched] = useState(false);
  const normalized = normalizeMpesaPhone(draft.phone);
  const lookup = useQuery({
    queryKey: ["staff", "caller", normalized],
    queryFn: () => findCaller(draft.phone),
    enabled: Boolean(normalized),
    retry: false,
    staleTime: 60_000
  });

  // A returning caller's name is filled in from their record, once, if staff have not typed one.
  const known = lookup.data?.patient?.name ?? null;
  useEffect(() => {
    if (lookup.data) update({ knownName: known, callerName: draft.callerName || known || "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookup.data]);

  const staffNumber = lookup.data?.staffAccount === true;
  const ageNumber = draft.patientAge ? Number(draft.patientAge) : null;
  const ageWrong = draft.forSomeoneElse && draft.patientAge !== "" && (!Number.isInteger(ageNumber) || (ageNumber ?? 0) < 0 || (ageNumber ?? 0) > 120);
  const ready =
    Boolean(normalized) &&
    !staffNumber &&
    draft.callerName.trim().length > 0 &&
    (!draft.forSomeoneElse || draft.patientName.trim().length > 0) &&
    !ageWrong;

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Say>What number are you calling from?</Say>
        <Input
          label="Caller's phone"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={draft.phone}
          onChange={(event) => update({ phone: event.target.value, knownName: null })}
          onBlur={() => setPhoneTouched(true)}
          placeholder="0712 345 678"
          error={phoneTouched && draft.phone && !normalized ? "Enter a Kenyan number, like 0712 345 678." : undefined}
        />
        {normalized && lookup.isFetching && <p className="text-sm text-slate-600">Checking the number…</p>}
        {normalized && !lookup.isFetching && lookup.isError && (
          <Notice tone="warn">
            Could not check the number. You can carry on: it is matched when you book.{" "}
            <button type="button" className={`font-semibold underline ${focusRing}`} onClick={() => lookup.refetch()}>
              Check again
            </button>
          </Notice>
        )}
        {staffNumber && (
          <Notice tone="stop">This number belongs to a staff account, so it cannot be booked as a patient. Ask for another number.</Notice>
        )}
        {lookup.data && !staffNumber && known && (
          <Notice tone="ok">
            Already with us as <strong>{known}</strong>. Ask: &ldquo;Am I speaking with {known.split(" ")[0]}?&rdquo;
          </Notice>
        )}
        {lookup.data && !staffNumber && !known && <Notice tone="info">New caller. There is nothing for them to set up.</Notice>}
      </div>

      <div className="space-y-2">
        <Say>And your name, please?</Say>
        <Input label="Caller's name" value={draft.callerName} onChange={(event) => update({ callerName: event.target.value })} autoComplete="off" />
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2">
          <Say>Is the consultation for you, or for someone else?</Say>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <ChoiceRow name="who-for" checked={!draft.forSomeoneElse} onChange={() => update({ forSomeoneElse: false })} title="For the caller" />
          <ChoiceRow name="who-for" checked={draft.forSomeoneElse} onChange={() => update({ forSomeoneElse: true })} title="For someone else" />
        </div>
      </fieldset>

      {draft.forSomeoneElse && (
        <div className="space-y-2">
          <Say>What is their name, and how old are they?</Say>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
            <Input label="Their name" value={draft.patientName} onChange={(event) => update({ patientName: event.target.value })} autoComplete="off" />
            <Input
              label="Age in years (optional)"
              inputMode="numeric"
              value={draft.patientAge}
              onChange={(event) => update({ patientAge: event.target.value.replace(/[^0-9]/g, "").slice(0, 3) })}
              error={ageWrong ? "Enter an age from 0 to 120." : undefined}
            />
          </div>
        </div>
      )}

      <StepActions>
        <Button type="button" onClick={onNext} disabled={!ready} className="min-h-[44px]">
          Continue to service
        </Button>
      </StepActions>
      {!ready && (
        <p className="text-right text-sm text-slate-600">
          {!normalized
            ? "Enter the caller's number to continue."
            : staffNumber
              ? "Use a number that is not a staff account."
              : !draft.callerName.trim()
                ? "Enter the caller's name to continue."
                : draft.forSomeoneElse && !draft.patientName.trim()
                  ? "Enter the name of the person the consultation is for."
                  : null}
        </p>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- 2. Service

const ServiceRow = ({ service, checked, onChoose, lead }: { service: FinderService; checked: boolean; onChoose: () => void; lead?: string }) => (
  <ChoiceRow
    name="service"
    checked={checked}
    onChange={onChoose}
    title={lead ? `${lead} ${service.name}` : service.name}
    detail={
      <>
        {service.specialty}. From {money(service.fromPriceCents, service.currency)}
        {service.description && <span className="mt-0.5 hidden truncate text-slate-500 sm:block">{service.description}</span>}
      </>
    }
  />
);

/**
 * The clinics for a service, with each one's earliest time. The earliest time is only worked out when asked for; without
 * it every clinic reads as having no times. Shared so the service step can start loading it the moment a service is
 * chosen, and the next step opens with it ready.
 */
const clinicsQuery = (serviceId: string) => ({
  queryKey: ["staff", "remote-facilities", serviceId, "earliest"] as const,
  queryFn: () => discoverRemoteFacilities(serviceId, undefined, { ranking: "earliest_slot" }),
  staleTime: 60_000
});

const ServiceStep = ({ draft, update, onBack, onNext }: StepProps & { onBack: () => void; onNext: () => void }) => {
  const catalogue = useQuery({ queryKey: ["staff", "services"], queryFn: fetchStaffServices, staleTime: 5 * 60_000 });
  const [view, setView] = useState<"suggestions" | "browse">("suggestions");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [specialtyId, setSpecialtyId] = useState<string | null>(null);

  const services = useMemo(() => catalogue.data?.services ?? [], [catalogue.data]);
  const byId = useMemo(() => new Map(services.map((service) => [service.id, service])), [services]);
  const general = catalogue.data?.generalServiceId ? byId.get(catalogue.data.generalServiceId) ?? null : null;
  const said = draft.reason.trim();
  const matches = useMemo(() => matchServices(said, services).filter((service) => service.id !== general?.id), [said, services, general]);
  const popular = useMemo(
    () => (catalogue.data?.popular ?? []).map((id) => byId.get(id)).filter((s): s is FinderService => Boolean(s) && s!.id !== general?.id),
    [catalogue.data, byId, general]
  );
  const groups = useMemo(
    () => (catalogue.data?.groups ?? []).filter((group) => services.some((service) => service.categoryId === group.id)),
    [catalogue.data, services]
  );
  const openGroup = groups.find((group) => group.id === groupId) ?? groups[0] ?? null;
  const browsing = services.filter(
    (service) => service.categoryId === openGroup?.id && (!specialtyId || service.specialtyId === specialtyId)
  );

  const queryClient = useQueryClient();
  const choose = (service: FinderService) => {
    void queryClient.prefetchQuery(clinicsQuery(service.id));
    if (draft.service?.id === service.id) return;
    // A different service means different clinics, prices and times.
    update({ service: { id: service.id, name: service.name }, facility: null, startAt: null, doctor: null, agreed: false });
  };
  const row = (service: FinderService, lead?: string) => (
    <ServiceRow key={service.id} service={service} checked={draft.service?.id === service.id} onChoose={() => choose(service)} lead={lead} />
  );
  const fallback = general && row(general, "Not sure?");

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Say>What is the problem? Tell me in your own words.</Say>
        <label className="block text-sm font-medium text-slate-700">
          In the caller&rsquo;s words (the doctor sees this)
          <textarea
            value={draft.reason}
            onChange={(event) => update({ reason: event.target.value.slice(0, 1000) })}
            rows={2}
            placeholder="For example: my child is not eating well"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-tiba-blue focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue/40"
          />
        </label>
      </div>

      {catalogue.isLoading ? (
        <div className="space-y-2" aria-hidden="true">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-[60px] w-full rounded-xl" />
          ))}
        </div>
      ) : catalogue.isError ? (
        <Notice tone="warn">
          Could not load the services.{" "}
          <button type="button" className={`font-semibold underline ${focusRing}`} onClick={() => catalogue.refetch()}>
            Try again
          </button>
        </Notice>
      ) : services.length === 0 ? (
        <Notice tone="stop">
          No clinic offers a video consultation online yet, so nothing can be booked. A clinic needs to offer a service online in
          Facilities first.
        </Notice>
      ) : (
        <div className="space-y-3">
          <div role="tablist" aria-label="How to find the service" className="flex rounded-2xl bg-slate-100 p-1">
            {(
              [
                ["suggestions", said ? "Matches" : "Most booked"],
                ["browse", "Browse by group"]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={classNames(
                  "min-h-[44px] flex-1 rounded-xl text-sm font-semibold",
                  focusRing,
                  view === key ? "bg-white text-tiba-blue shadow-sm ring-1 ring-tiba-blue/30" : "text-slate-700"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {view === "suggestions" ? (
            <div role="radiogroup" aria-label="Service" className="space-y-2">
              {said ? (
                matches.length > 0 ? (
                  <>
                    <p className="text-sm text-slate-600">Best matches for what they said:</p>
                    {matches.map((service) => row(service))}
                  </>
                ) : (
                  <Notice tone="info">
                    Nothing matches &ldquo;{said}&rdquo;. Book a general doctor below: they assess and refer if needed. Or browse by group.
                  </Notice>
                )
              ) : (
                <>
                  <p className="text-sm text-slate-600">Booked most often. Type what the caller says to see matches.</p>
                  {popular.map((service) => row(service))}
                </>
              )}
              {fallback && (
                <div className="border-t border-slate-100 pt-2">
                  {fallback}
                  <p className="mt-1 pl-1 text-sm text-slate-600">A doctor assesses the problem and refers them if needed.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {groups.map((group) => {
                  const label = groupLabel(group.name);
                  const active = openGroup?.id === group.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setGroupId(group.id);
                        setSpecialtyId(null);
                      }}
                      className={classNames(
                        "min-h-[56px] rounded-xl px-3 py-2 text-left ring-1",
                        focusRing,
                        active ? "bg-sky-50 ring-tiba-blue" : "bg-white ring-slate-200 hover:ring-slate-300"
                      )}
                    >
                      <span className="block text-sm font-semibold text-slate-900">{label.label}</span>
                      {label.hint && <span className="block text-sm text-slate-600">{label.hint}</span>}
                    </button>
                  );
                })}
              </div>
              {openGroup && openGroup.specialties.length > 1 && (
                <div className="flex flex-wrap gap-2" aria-label="Specialty">
                  {[{ id: null as string | null, name: "All" }, ...openGroup.specialties].map((specialty) => (
                    <button
                      key={specialty.id ?? "all"}
                      type="button"
                      aria-pressed={specialtyId === specialty.id}
                      onClick={() => setSpecialtyId(specialty.id)}
                      className={classNames(
                        "min-h-[40px] rounded-full px-3 text-sm font-medium ring-1",
                        focusRing,
                        specialtyId === specialty.id ? "bg-tiba-blue text-white ring-tiba-blue" : "bg-white text-slate-800 ring-slate-200"
                      )}
                    >
                      {specialty.name}
                    </button>
                  ))}
                </div>
              )}
              <div role="radiogroup" aria-label="Service" className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {browsing.map((service) => row(service))}
              </div>
            </div>
          )}

          {(catalogue.data?.notOfferedCount ?? 0) > 0 && (
            <p className="text-xs text-slate-500">
              {catalogue.data!.notOfferedCount} more services in the catalogue have no clinic offering them online yet, so they are not
              shown.
            </p>
          )}
        </div>
      )}

      <StepActions onBack={onBack}>
        <Button type="button" onClick={onNext} disabled={!draft.service} className="min-h-[44px]">
          Continue to time and doctor
        </Button>
      </StepActions>
      {!draft.service && services.length > 0 && <p className="text-right text-sm text-slate-600">Choose a service to continue.</p>}
    </div>
  );
};

// ---------------------------------------------------------------- 3. Time and doctor

const timeLabel = (iso: string, timezone: string) =>
  formatTelemedicineDateTime(iso, timezone, { hour: "2-digit", minute: "2-digit" });
const dayAndTimeLabel = (iso: string, timezone: string) =>
  formatTelemedicineDateTime(iso, timezone, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const TimeStep = ({
  draft,
  update,
  problem,
  onBack,
  onNext
}: StepProps & { problem: string | null; onBack: () => void; onNext: () => void }) => {
  const facilities = useQuery({ ...clinicsQuery(draft.service?.id ?? ""), enabled: Boolean(draft.service) });
  const sorted = useMemo(
    () =>
      [...(facilities.data ?? [])].sort((a, b) => {
        if (!a.earliestAvailableAt) return 1;
        if (!b.earliestAvailableAt) return -1;
        return a.earliestAvailableAt.localeCompare(b.earliestAvailableAt);
      }),
    [facilities.data]
  );
  // The clinic with the earliest time is chosen for staff, so the common case is one tap on a time.
  useEffect(() => {
    if (!draft.facility && sorted[0]?.earliestAvailableAt) {
      const first = sorted[0];
      update({
        facility: {
          id: first.id,
          name: first.name,
          facilityServiceId: first.facilityServiceId,
          priceCents: first.priceCents,
          currency: first.currency,
          timezone: first.timezone ?? TELEMEDICINE_DEFAULT_TIMEZONE
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted]);

  const timezone = draft.facility?.timezone ?? TELEMEDICINE_DEFAULT_TIMEZONE;
  const today = facilityToday(timezone);
  const latestDate = addDays(today, LATEST_DATE_DAYS);
  // The week shown starts today, or on the date staff moved to for a caller who wants a later day.
  const [fromDate, setFromDate] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const windowStart = fromDate && fromDate > today ? (fromDate > latestDate ? latestDate : fromDate) : today;
  const days = useMemo(
    () => facilityLocalDateRange(windowStart, DAYS_SHOWN).filter((date) => date <= latestDate),
    [windowStart, latestDate]
  );
  const nextWeek = addDays(windowStart, DAYS_SHOWN);
  const moveTo = (date: string | null) => {
    setFromDate(date);
    setDay(date);
    update({ startAt: null, doctor: null, agreed: false });
  };
  const slots = useAvailableSlots(draft.facility?.id ?? null, draft.facility?.facilityServiceId ?? null, days[0] ?? null, days[days.length - 1], {
    enabled: Boolean(draft.facility)
  });
  const byDay = useMemo(() => groupSlotsByFacilityLocalDate(slots.data?.slots ?? [], timezone), [slots.data, timezone]);
  const firstOpenDay = days.find((day) => (byDay.get(day)?.length ?? 0) > 0) ?? null;
  const shownDay = day && (byDay.get(day)?.length ?? 0) > 0 ? day : firstOpenDay;

  const doctors = useQuery({
    queryKey: ["staff", "slot-doctors", draft.facility?.id, draft.facility?.facilityServiceId, draft.startAt],
    queryFn: () => fetchSlotDoctors(draft.facility!.id, draft.facility!.facilityServiceId, draft.startAt!),
    enabled: Boolean(draft.facility && draft.startAt),
    retry: false
  });
  // One doctor free: chosen for staff.
  useEffect(() => {
    if (doctors.data?.length === 1 && draft.doctor?.id !== doctors.data[0].providerUserId) {
      update({ doctor: { id: doctors.data[0].providerUserId, name: doctors.data[0].name } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctors.data]);

  const earliest = sorted.find((facility) => facility.id === draft.facility?.id)?.earliestAvailableAt ?? null;

  return (
    <div className="space-y-5">
      {problem && <Notice tone="warn">{problem} Choose another time or doctor; everything else is kept.</Notice>}

      <div className="space-y-2">
        <Say>
          {earliest ? `The earliest we have is ${dayAndTimeLabel(earliest, timezone)}. Does that suit you?` : "When would suit you?"}
        </Say>
        {facilities.isLoading ? (
          <Skeleton className="h-[52px] w-full rounded-xl" />
        ) : facilities.isError ? (
          <Notice tone="warn">
            Could not load the clinics.{" "}
            <button type="button" className={`font-semibold underline ${focusRing}`} onClick={() => facilities.refetch()}>
              Try again
            </button>
          </Notice>
        ) : sorted.length === 0 ? (
          <Notice tone="info">
            No clinic offers {draft.service?.name ?? "this service"} by video yet.{" "}
            <button type="button" className={`font-semibold underline ${focusRing}`} onClick={onBack}>
              Choose another service
            </button>
          </Notice>
        ) : (
          <div role="radiogroup" aria-label="Clinic" className="grid gap-2 sm:grid-cols-2">
            {sorted.map((facility) => (
              <ChoiceRow
                key={facility.id}
                name="facility"
                checked={draft.facility?.id === facility.id}
                onChange={() =>
                  update({
                    facility: {
                      id: facility.id,
                      name: facility.name,
                      facilityServiceId: facility.facilityServiceId,
                      priceCents: facility.priceCents,
                      currency: facility.currency,
                      timezone: facility.timezone ?? TELEMEDICINE_DEFAULT_TIMEZONE
                    },
                    startAt: null,
                    doctor: null,
                    agreed: false
                  })
                }
                title={facility.name}
                detail={
                  <>
                    {money(facility.priceCents, facility.currency)}.{" "}
                    {facility.earliestAvailableAt
                      ? `Earliest ${dayAndTimeLabel(facility.earliestAvailableAt, facility.timezone ?? TELEMEDICINE_DEFAULT_TIMEZONE)}`
                      : "No open times in the next 7 days"}
                  </>
                }
              />
            ))}
          </div>
        )}
      </div>

      {draft.facility && (
        <div className="space-y-3">
          {slots.isLoading ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : slots.isError ? (
            <Notice tone="warn">
              Could not load the open times.{" "}
              <button type="button" className={`font-semibold underline ${focusRing}`} onClick={() => slots.refetch()}>
                Try again
              </button>
            </Notice>
          ) : !firstOpenDay ? (
            <Notice tone="info">
              {draft.facility.name} has no open times {windowStart === today ? "this week" : "in this week"}. Try the next week or another
              date below, or another clinic above.
            </Notice>
          ) : (
            <>
              <div role="tablist" aria-label="Day" className="flex gap-2 overflow-x-auto pb-1">
                {days.map((date) => {
                  const count = byDay.get(date)?.length ?? 0;
                  const label = facilityLocalDayLabel(date);
                  const active = date === shownDay;
                  return (
                    <button
                      key={date}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={count === 0}
                      onClick={() => setDay(date)}
                      className={classNames(
                        "min-h-[56px] min-w-[64px] shrink-0 rounded-xl px-2 text-center text-sm ring-1",
                        focusRing,
                        active ? "bg-tiba-blue text-white ring-tiba-blue" : "bg-white text-slate-800 ring-slate-200",
                        count === 0 && "cursor-not-allowed bg-slate-50 text-slate-400"
                      )}
                    >
                      <span className="block font-semibold">{label.weekday}</span>
                      <span className="block">{label.day}</span>
                      <span className="sr-only">{count === 0 ? ", no open times" : `, ${count} open times`}</span>
                    </button>
                  );
                })}
              </div>
              <div role="radiogroup" aria-label="Time" className="flex flex-wrap gap-2">
                {(byDay.get(shownDay ?? "") ?? []).map((slot) => {
                  const chosen = draft.startAt === slot.startAt;
                  return (
                    <button
                      key={slot.startAt}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => update({ startAt: slot.startAt, doctor: null, agreed: false })}
                      className={classNames(
                        "min-h-[44px] min-w-[76px] rounded-xl px-3 text-sm font-semibold ring-1",
                        focusRing,
                        chosen ? "bg-tiba-blue text-white ring-tiba-blue" : "bg-white text-slate-800 ring-slate-200 hover:ring-tiba-blue"
                      )}
                    >
                      {timeLabel(slot.startAt, timezone)}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Date
              <input
                type="date"
                min={today}
                max={latestDate}
                value={shownDay ?? windowStart}
                onChange={(event) => {
                  const picked = event.target.value;
                  if (!picked || picked < today || picked > latestDate) return;
                  moveTo(picked === today ? null : picked);
                }}
                className={`mt-1 block h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 ${focusRing}`}
              />
            </label>
            {windowStart > today && (
              <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => moveTo(addDays(windowStart, -DAYS_SHOWN) > today ? addDays(windowStart, -DAYS_SHOWN) : null)}>
                Earlier
              </Button>
            )}
            {nextWeek <= latestDate && (
              <Button type="button" variant="outline" size="sm" className="min-h-[44px]" onClick={() => moveTo(nextWeek)}>
                Next week
              </Button>
            )}
          </div>
        </div>
      )}

      {draft.startAt && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">Doctor free at {timeLabel(draft.startAt, timezone)}</h3>
          {doctors.isLoading ? (
            <Skeleton className="h-[52px] w-full rounded-xl" />
          ) : doctors.isError ? (
            <Notice tone="warn">
              Could not check which doctors are free.{" "}
              <button type="button" className={`font-semibold underline ${focusRing}`} onClick={() => doctors.refetch()}>
                Try again
              </button>
            </Notice>
          ) : (doctors.data ?? []).length === 0 ? (
            <Notice tone="warn">Nobody is free at this time any more. Choose another time.</Notice>
          ) : (
            <div role="radiogroup" aria-label="Doctor" className="grid gap-2 sm:grid-cols-2">
              {(doctors.data ?? []).map((doctor) => (
                <ChoiceRow
                  key={doctor.providerUserId}
                  name="doctor"
                  checked={draft.doctor?.id === doctor.providerUserId}
                  onChange={() => update({ doctor: { id: doctor.providerUserId, name: doctor.name }, agreed: false })}
                  title={doctor.name}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <StepActions onBack={onBack}>
        <Button type="button" onClick={onNext} disabled={!draft.startAt || !draft.doctor} className="min-h-[44px]">
          Continue to agreement
        </Button>
      </StepActions>
    </div>
  );
};

// ---------------------------------------------------------------- 4. Agree and book

/** Refusals that mean the time or the doctor went while the call went on, so staff choose again rather than retry. */
const TIME_GONE = /not free|no longer|capacity|fully booked|lead time|booked at least|already (?:held|taken)/i;

const AgreeStep = ({
  draft,
  update,
  onBack,
  onTimeGone,
  onBooked
}: StepProps & {
  onBack: () => void;
  onTimeGone: (message: string) => void;
  onBooked: (result: { bookingId: string; holdId: string }) => void;
}) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key for this exact booking: a double click or a retry after a dropped answer makes the same booking, not two.
  const keyRef = useRef<{ signature: string; key: string } | null>(null);
  const signature = `${draft.phone}|${draft.facility?.facilityServiceId}|${draft.startAt}|${draft.doctor?.id}`;
  if (keyRef.current?.signature !== signature) keyRef.current = { signature, key: newKey() };

  const price = draft.facility ? money(draft.facility.priceCents, draft.facility.currency) : "";

  const book = async () => {
    if (!draft.facility || !draft.startAt || !draft.doctor) return;
    setBusy(true);
    setError(null);
    try {
      const result = await createStaffBooking({
        facilityId: draft.facility.id,
        facilityServiceId: draft.facility.facilityServiceId,
        startAt: draft.startAt,
        providerUserId: draft.doctor.id,
        caller: { name: draft.callerName.trim(), phone: draft.phone.trim() },
        patient: draft.forSomeoneElse
          ? { forSomeoneElse: true, name: draft.patientName.trim(), age: draft.patientAge ? Number(draft.patientAge) : null }
          : { forSomeoneElse: false },
        reason: draft.reason.trim(),
        agreedByPhone: draft.agreed,
        idempotencyKey: keyRef.current!.key
      });
      onBooked(result);
    } catch (err) {
      const message = getApiError(err, "The booking could not be made. Try again.");
      if (TIME_GONE.test(message)) onTimeGone(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <Say>
          Before I book: the consultation costs {price} and is paid by M-Pesa before it starts. By booking, you agree to Tiba Ya
          Home&rsquo;s terms of service and privacy policy. Do you agree?
        </Say>
        <p className="pl-7 text-sm text-slate-600">
          If they ask, the{" "}
          <a href="/terms" target="_blank" rel="noreferrer" className={`font-semibold text-tiba-blue underline ${focusRing}`}>
            terms of service
          </a>{" "}
          and{" "}
          <a href="/privacy" target="_blank" rel="noreferrer" className={`font-semibold text-tiba-blue underline ${focusRing}`}>
            privacy policy
          </a>{" "}
          open in a new tab. The SMS they receive links to them too.
        </p>
        <label className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl bg-slate-50 px-3 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-tiba-blue">
          <input
            type="checkbox"
            checked={draft.agreed}
            onChange={(event) => update({ agreed: event.target.checked })}
            className="h-5 w-5 accent-tiba-blue"
          />
          <span className="text-sm font-semibold text-slate-900">The caller agreed</span>
        </label>
      </div>

      <Notice tone="info">Read the booking back to them from &ldquo;Booking so far&rdquo;, then book. The slot is held for 30 minutes while they pay.</Notice>
      {error && (
        <Notice tone="stop">
          {error} Nothing was booked. Check the details and book again.
        </Notice>
      )}

      <StepActions onBack={onBack}>
        <Button type="button" onClick={book} loading={busy} disabled={!draft.agreed} className="min-h-[44px]">
          Book and hold the slot
        </Button>
      </StepActions>
      {!draft.agreed && <p className="text-right text-sm text-slate-600">Tick that the caller agreed to book.</p>}
    </div>
  );
};

export default BookForCallerPage;
