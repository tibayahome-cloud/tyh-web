import classNames from "classnames";
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Clock, Loader2, MessageCircle, Smartphone } from "lucide-react";

import { Button } from "../../../../shared/components/Button";
import { ConfirmDialog } from "../../../../shared/components/ConfirmDialog";
import { Input } from "../../../../shared/components/Input";
import { Skeleton } from "../../../../shared/components/Skeleton";
import { releaseHold } from "../../../../shared/libs/telemedicine";
import { fetchStaffPayment, sendStaffPaymentPrompt, type StaffPaymentState } from "../../../../shared/libs/staffBooking";
import { bookingReference } from "../../../../shared/utils/bookingReference";
import { getApiError } from "../../../../shared/utils/errors";
import { normalizeMpesaPhone } from "../../../../shared/utils/mpesaPhone";
import { formatTelemedicineDateTime } from "../../../../shared/utils/telemedicine";
import { CallSlip } from "./CallSlip";
import { emptyDraft, keepWhoAndWhat, loadBooked, localNumber, money, saveDraft } from "./draft";

const STILL_MOVING: StaffPaymentState["state"][] = ["sending", "waiting"];

const secondsUntil = (iso: string | null, now: number) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000)) : 0);

const clock = (iso: string) => formatTelemedicineDateTime(iso, undefined, { hour: "2-digit", minute: "2-digit" });

const Panel = ({ tone, icon, title, children }: { tone: "wait" | "stop" | "ok" | "warn"; icon: ReactNode; title: string; children?: ReactNode }) => (
  <div
    role="status"
    aria-live="polite"
    className={classNames(
      "rounded-2xl p-4 ring-1 sm:p-5",
      tone === "wait" && "bg-sky-50 ring-sky-200",
      tone === "stop" && "bg-red-50 ring-red-200",
      tone === "warn" && "bg-amber-50 ring-amber-200",
      tone === "ok" && "bg-emerald-50 ring-emerald-200"
    )}
  >
    <div className="flex items-start gap-3">
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {icon}
      </span>
      <div className="min-w-0 space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {children && <div className="space-y-2 text-sm text-slate-800">{children}</div>}
      </div>
    </div>
  </div>
);

const Say = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-base font-semibold leading-snug text-slate-900">
    <MessageCircle aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-tiba-blue" />
    <span>
      <span className="sr-only">Say: </span>&ldquo;{children}&rdquo;
    </span>
  </p>
);

/**
 * The last step of a phone booking: the M-Pesa prompt, to any number the caller names. The page follows the prompt and
 * always offers the next thing to do: wait, send again (to the same or another number, once the server would accept
 * it), start again with the same details, or cancel. It is opened by booking id, so a reload picks up where it was.
 */
const PhoneBookingPaymentPage = () => {
  const { bookingId = "" } = useParams();
  const navigate = useNavigate();
  const booked = loadBooked(bookingId);
  const draft = booked?.draft ?? emptyDraft();

  const payment = useQuery({
    queryKey: ["staff", "booking-payment", bookingId],
    queryFn: () => fetchStaffPayment(bookingId),
    enabled: Boolean(bookingId),
    // Quick while a prompt is out; slower otherwise, so a hold running out still shows; never once it is settled.
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      // Paid, but the booking has not moved on yet: the doctor is being confirmed; look again shortly.
      if (state === "paid" && query.state.data?.bookingStatus === "telemedicine_payment_pending") return 2000;
      if (state === "paid" || state === "expired") return false;
      return state && STILL_MOVING.includes(state) ? 3000 : 10000;
    }
  });
  const data = payment.data;

  const [phone, setPhone] = useState<string>(draft.phone);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [phoneEdited, setPhoneEdited] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Ticks only while a countdown or the hold clock is on screen.
  const ticking = Boolean(data && data.state !== "paid" && data.state !== "expired");
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);

  // Sending again goes to the number last used, unless staff type another.
  useEffect(() => {
    if (data?.payerPhone && !phoneEdited) setPhone(localNumber(data.payerPhone));
  }, [data?.payerPhone, phoneEdited]);

  const send = useMutation({
    mutationFn: () => sendStaffPaymentPrompt(bookingId, phone.trim()),
    onSuccess: () => void payment.refetch()
  });
  const cancel = useMutation({
    mutationFn: () => releaseHold(booked!.holdId),
    onSuccess: () => {
      setCancelled(true);
      setCancelOpen(false);
      void payment.refetch();
    }
  });

  const startAgain = () => {
    saveDraft(booked ? keepWhoAndWhat(booked.draft) : null);
    navigate("/admin/book-for-caller");
  };
  const nextCaller = () => {
    saveDraft(null);
    navigate("/admin/book-for-caller");
  };

  const phoneOk = Boolean(normalizeMpesaPhone(phone));
  const wait = data ? secondsUntil(data.canResendAt, now) : 0;
  const holdLeft = data?.slotHeldUntil ? secondsUntil(data.slotHeldUntil, now) : 0;
  const amount = data ? money(data.amountCents, data.currency) : draft.facility ? money(draft.facility.priceCents, draft.facility.currency) : "";
  const sentTo = localNumber(data?.payerPhone ?? phone);
  const canCancel =
    Boolean(booked?.holdId) && !cancelled && data !== undefined && (data.state === "none" || data.state === "failed" || data.state === "exhausted" || data.sendingStuck);

  const numberField = (
    <Input
      label="Number to prompt"
      type="tel"
      inputMode="tel"
      value={phone}
      onChange={(event) => {
        setPhone(event.target.value);
        setPhoneEdited(true);
      }}
      onBlur={() => setPhoneTouched(true)}
      hint="Any number can pay, for example a relative's."
      error={phoneTouched && !phoneOk ? "Enter a Safaricom number, like 0712 345 678." : undefined}
    />
  );
  const sendError = send.error ? <p className="text-sm font-medium text-red-700">{getApiError(send.error, "The prompt could not be sent. Try again.")}</p> : null;
  const sendAgain = (label: string) => (
    <div className="space-y-3 rounded-xl bg-white p-3 ring-1 ring-slate-200">
      {numberField}
      <Button type="button" onClick={() => send.mutate()} loading={send.isPending} disabled={!phoneOk || wait > 0} className="min-h-[44px]">
        {wait > 0 ? `Send again in ${wait} s` : label}
      </Button>
      {sendError}
    </div>
  );

  let body: ReactNode;
  if (payment.isLoading) {
    body = <Skeleton className="h-40 w-full rounded-2xl" />;
  } else if (payment.isError || !data) {
    body = (
      <Panel tone="warn" icon={<AlertTriangle size={22} className="text-amber-700" />} title="Could not check the payment">
        <p>{getApiError(payment.error, "The server did not answer.")}</p>
        <Button type="button" variant="outline" onClick={() => payment.refetch()} className="min-h-[44px]">
          Check again
        </Button>
      </Panel>
    );
  } else if (data.state === "paid" && data.bookingStatus === "telemedicine_payment_pending") {
    body = (
      <Panel tone="wait" icon={<Loader2 size={22} className="animate-spin text-tiba-blue motion-reduce:animate-none" />} title="Payment received">
        <p>Confirming the doctor. This takes a few seconds.</p>
      </Panel>
    );
  } else if (data.state === "paid") {
    const queued = data.bookingStatus === "telemedicine_paid_pending_assignment";
    const when = draft.startAt ? formatTelemedicineDateTime(draft.startAt, draft.facility?.timezone) : "the booked time";
    const who = draft.forSomeoneElse ? draft.patientName || "the patient" : draft.callerName || "the caller";
    body = queued ? (
      <Panel tone="warn" icon={<AlertTriangle size={22} className="text-amber-700" />} title="Paid. The doctor now needs to be chosen again">
        <p>
          {draft.doctor?.name ?? "The doctor chosen"} can no longer take it, so the paid booking is in the telemedicine queue. Assign another
          doctor there; the time stays {when}.
        </p>
        <Say>Your payment of {amount} is received. We will text you the doctor&rsquo;s name shortly.</Say>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/telemedicine" className="inline-flex min-h-[44px] items-center rounded-xl bg-tiba-blue px-4 text-sm font-semibold text-white">
            Open the telemedicine queue
          </Link>
          <Button type="button" variant="outline" onClick={nextCaller} className="min-h-[44px]">
            Book for another caller
          </Button>
        </div>
      </Panel>
    ) : (
      <Panel tone="ok" icon={<CheckCircle2 size={22} className="text-emerald-700" />} title="Paid and confirmed">
        <p>
          {draft.doctor?.name ?? "The doctor"} will see {who} on {when}.
        </p>
        <Say>Your payment of {amount} is received and the consultation is booked. You will get an SMS with the time and a link to join.</Say>
        <Button type="button" onClick={nextCaller} className="min-h-[44px]">
          Book for another caller
        </Button>
      </Panel>
    );
  } else if (data.state === "expired") {
    body = cancelled ? (
      <Panel tone="ok" icon={<CheckCircle2 size={22} className="text-emerald-700" />} title="Booking cancelled">
        <p>The slot is released and nothing was charged.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={startAgain} className="min-h-[44px]">
            Start again with the same details
          </Button>
          <Button type="button" variant="outline" onClick={nextCaller} className="min-h-[44px]">
            Book for another caller
          </Button>
        </div>
      </Panel>
    ) : (
      <Panel tone="warn" icon={<Clock size={22} className="text-amber-700" />} title="The slot is no longer held">
        <p>The 30 minutes to pay ran out, so the time was released. Nothing was charged.</p>
        <Button type="button" onClick={startAgain} className="min-h-[44px]">
          Choose a new time with the same details
        </Button>
      </Panel>
    );
  } else if (data.state === "none") {
    body = (
      <div className="space-y-4">
        <Say>Which number should I send the M-Pesa prompt to, for {amount}?</Say>
        <div className="space-y-3">
          {numberField}
          <Button type="button" onClick={() => send.mutate()} loading={send.isPending} disabled={!phoneOk} className="min-h-[44px]">
            Send M-Pesa prompt
          </Button>
          {sendError}
        </div>
      </div>
    );
  } else if (data.state === "sending") {
    body = data.sendingStuck ? (
      <Panel tone="warn" icon={<AlertTriangle size={22} className="text-amber-700" />} title="The prompt has not reached the phone">
        <p>It has been sending for over two minutes. Send it again, to the same or another number.</p>
        {sendAgain("Send again")}
      </Panel>
    ) : (
      <Panel tone="wait" icon={<Loader2 size={22} className="animate-spin text-tiba-blue motion-reduce:animate-none" />} title={`Sending the prompt to ${sentTo}`}>
        <Say>A prompt for {amount} from Tiba Ya Home is on its way to your phone.</Say>
      </Panel>
    );
  } else if (data.state === "waiting") {
    body = (
      <Panel tone="wait" icon={<Smartphone size={22} className="text-tiba-blue" />} title={`The prompt is on ${sentTo}`}>
        <Say>Please check your phone and enter your M-Pesa PIN to pay {amount}.</Say>
        <p>
          Prompt {data.promptsSent} of {data.maxPrompts}. If it did not arrive, or they closed it, send it again
          {wait > 0 ? " once the countdown ends" : ""}.
        </p>
        {sendAgain("Send again")}
      </Panel>
    );
  } else if (data.state === "failed") {
    body = (
      <Panel tone="stop" icon={<AlertTriangle size={22} className="text-red-700" />} title={data.failure ?? "The payment did not go through"}>
        <p>
          Nothing was charged. Prompt {data.promptsSent} of {data.maxPrompts} used.
        </p>
        <Say>The payment did not go through. Shall I send the prompt again, to this number or another?</Say>
        {sendAgain("Send again")}
      </Panel>
    );
  } else {
    // exhausted
    body = (
      <Panel tone="stop" icon={<AlertTriangle size={22} className="text-red-700" />} title={`The prompt was sent ${data.maxPrompts} times without payment`}>
        <p>
          No more prompts can be sent for this booking. Ask them to check their M-Pesa balance and PIN, then start again with the same
          details, or cancel. The slot is held until {data.slotHeldUntil ? clock(data.slotHeldUntil) : "it runs out"}.
        </p>
        <Button type="button" onClick={startAgain} className="min-h-[44px]">
          Start again with the same details
        </Button>
      </Panel>
    );
  }

  const holdLine =
    data && data.slotHeld && data.state !== "paid" ? (
      <p className={classNames("flex items-center gap-1.5 text-sm font-medium", holdLeft < 300 ? "text-amber-800" : "text-slate-700")}>
        <Clock aria-hidden="true" size={16} />
        Slot held until {clock(data.slotHeldUntil!)} ({Math.ceil(holdLeft / 60)} min left)
      </p>
    ) : null;

  const paymentRow = data ? (
    data.state === "paid" ? (
      <span className="font-semibold text-emerald-800">Paid {amount}</span>
    ) : data.state === "none" ? (
      `${amount}, not sent yet`
    ) : (
      `${amount}, prompt ${data.promptsSent} of ${data.maxPrompts}${data.payerPhone ? ` to ${localNumber(data.payerPhone)}` : ""}`
    )
  ) : null;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Book for a caller</h1>
        <p className="text-sm text-slate-600">
          {draft.callerName ? `${draft.callerName}, ` : ""}booking {bookingReference(bookingId)}
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <section aria-label="Payment" className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-6">
          <h2 className="text-sm font-medium text-slate-600">Step 5 of 5: Payment</h2>
          {holdLine && <div className="lg:hidden">{holdLine}</div>}
          {body}
          {canCancel && (
            <div className="border-t border-slate-100 pt-4">
              <Button type="button" variant="ghost" onClick={() => setCancelOpen(true)} className="min-h-[44px] text-red-700 hover:bg-red-50">
                Cancel this booking
              </Button>
            </div>
          )}
          {!booked?.holdId && data && data.state !== "paid" && data.state !== "expired" && data.slotHeldUntil && (
            <p className="text-sm text-slate-600">If it is not paid, the slot is released by itself at {clock(data.slotHeldUntil)}.</p>
          )}
        </section>
        <div className="lg:sticky lg:top-4">
          <CallSlip draft={draft} current={data?.state === "paid" ? 5 : 4} payment={paymentRow} hold={holdLine} />
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this booking?"
        description="The slot is released and nothing is charged. The caller's details stay on this page if you want to start again."
        confirmLabel="Cancel booking"
        cancelLabel="Keep it"
        loading={cancel.isPending}
        error={cancel.error ? getApiError(cancel.error, "The booking could not be cancelled. Try again.") : undefined}
        onConfirm={() => cancel.mutate()}
        onClose={() => setCancelOpen(false)}
      />
    </div>
  );
};

export default PhoneBookingPaymentPage;
