import classNames from "classnames";
import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { formatTelemedicineDateTime } from "../../../../shared/utils/telemedicine";
import { money, type CallDraft } from "./draft";

export const STEPS = ["Caller", "Service", "Time and doctor", "Agree and book", "Payment"] as const;
export type StepIndex = 0 | 1 | 2 | 3 | 4;

type Props = {
  draft: CallDraft;
  /** The step staff are on; 5 once everything is done (paid). */
  current: StepIndex | 5;
  /** Before the booking is made, a finished step can be opened again to change it. */
  onOpenStep?: (step: StepIndex) => void;
  /** The payment row, once there is one. */
  payment?: ReactNode;
  /** The slot hold line, once the slot is held. */
  hold?: ReactNode;
};

const whoFor = (draft: CallDraft) =>
  draft.forSomeoneElse
    ? `${draft.patientName || "Someone else"}${draft.patientAge ? `, ${draft.patientAge} years` : ""}`
    : "The caller";

/**
 * The booking as it builds up during the call, in the order the call goes. Staff read it back to the caller before
 * booking, and it stays in view while the payment goes through.
 */
export const CallSlip = ({ draft, current, onOpenStep, payment, hold }: Props) => {
  const rows: { step: StepIndex; value: ReactNode }[] = [
    {
      step: 0,
      value: draft.callerName ? (
        <>
          {draft.callerName}
          <span className="block text-slate-600">{draft.phone}</span>
          <span className="block text-slate-600">For: {whoFor(draft)}</span>
        </>
      ) : null
    },
    {
      step: 1,
      value: draft.service ? (
        <>
          {draft.service.name}
          {draft.reason && <span className="block text-slate-600">&ldquo;{draft.reason}&rdquo;</span>}
        </>
      ) : null
    },
    {
      step: 2,
      value:
        draft.startAt && draft.facility ? (
          <>
            {formatTelemedicineDateTime(draft.startAt, draft.facility.timezone, {
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit"
            })}
            <span className="block text-slate-600">
              {draft.doctor?.name ?? "Doctor not chosen"}, {draft.facility.name}
            </span>
            <span className="block font-semibold text-slate-900">{money(draft.facility.priceCents, draft.facility.currency)}</span>
          </>
        ) : null
    },
    { step: 3, value: draft.agreed ? "Agreed by phone" : null },
    { step: 4, value: payment ?? null }
  ];

  return (
    <aside aria-label="Booking so far" className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-5">
      <h2 className="text-base font-semibold text-slate-900">Booking so far</h2>
      {hold && <div className="mt-2">{hold}</div>}
      <ol className="mt-3 space-y-1">
        {rows.map(({ step, value }) => {
          const done = step < current && value !== null;
          const here = step === current;
          const canOpen = Boolean(onOpenStep) && step < current && current < 4;
          const label = (
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={classNames(
                  "grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold",
                  done ? "bg-emerald-600 text-white" : here ? "bg-tiba-blue text-white" : "bg-slate-100 text-slate-600"
                )}
              >
                {done ? <Check size={14} /> : step + 1}
              </span>
              <span className={classNames("text-sm", here ? "font-semibold text-slate-900" : "text-slate-700")}>{STEPS[step]}</span>
              {canOpen && <span className="ml-auto text-xs font-semibold text-tiba-blue">Change</span>}
            </span>
          );
          return (
            <li key={step} aria-current={here ? "step" : undefined} className="rounded-xl">
              {canOpen ? (
                <button
                  type="button"
                  onClick={() => onOpenStep?.(step)}
                  className="min-h-[44px] w-full rounded-xl px-2 py-2 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue"
                >
                  {label}
                </button>
              ) : (
                <div className="px-2 py-2">{label}</div>
              )}
              {value !== null && <div className="pb-2 pl-10 pr-2 text-sm text-slate-900">{value}</div>}
            </li>
          );
        })}
      </ol>
    </aside>
  );
};
