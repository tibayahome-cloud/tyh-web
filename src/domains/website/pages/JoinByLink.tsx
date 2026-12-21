import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { CalendarClock, Phone, Video } from "lucide-react";

import { Button } from "../../../shared/components/Button";
import { Skeleton } from "../../../shared/components/Skeleton";
import { TelemedicineCallPanel, type LinkSession } from "../../../shared/components/TelemedicineCallPanel";
import { COMPANY_PHONE, COMPANY_PHONE_LOCAL } from "../../../shared/constants/contact";
import { confirmJoinedByLink, fetchJoinLink, heartbeatByLink, joinByLink, leaveByLink } from "../../../shared/libs/joinLink";
import { formatTelemedicineDateTime } from "../../../shared/utils/telemedicine";

const whenLong = (iso: string, timezone: string) =>
  formatTelemedicineDateTime(iso, timezone, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const clock = (iso: string, timezone: string) => formatTelemedicineDateTime(iso, timezone, { hour: "2-digit", minute: "2-digit" });

const countdown = (seconds: number) => {
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    return `${hours} hour${hours === 1 ? "" : "s"} ${Math.floor((seconds % 3600) / 60)} min`;
  }
  if (seconds >= 60) return `${Math.ceil(seconds / 60)} min`;
  return `${seconds} s`;
};

const CallUs = ({ lead = "Need help?" }: { lead?: string }) => (
  <a
    href={`tel:${COMPANY_PHONE}`}
    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl px-1 text-base font-semibold text-tiba-blue underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-tiba-blue"
  >
    <Phone aria-hidden="true" size={18} />
    {lead} Call {COMPANY_PHONE_LOCAL}
  </a>
);

const Shell = ({ children }: { children: ReactNode }) => (
  <main className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-8 sm:py-12">{children}</main>
);

const Message = ({ title, children }: { title: string; children?: ReactNode }) => (
  <Shell>
    <section className="space-y-3 rounded-3xl bg-white p-6 ring-1 ring-slate-200" role="status">
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      {children}
      <CallUs />
    </section>
  </Shell>
);

/**
 * The page a patient booked over the phone opens from their SMS. One job: say when the consultation is, and let them
 * join when it opens. The Join button only works when the call can be joined, and says when that will be otherwise;
 * the company number is on every state, because the person on this page has no account to fall back on.
 */
export const JoinByLink = () => {
  const { token = "" } = useParams();
  const [inCall, setInCall] = useState(false);
  const [leftCall, setLeftCall] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const details = useQuery({
    queryKey: ["public", "join-link", token],
    queryFn: () => fetchJoinLink(token),
    enabled: Boolean(token),
    retry: (count, error) => count < 2 && (error as { response?: { status?: number } })?.response?.status !== 404,
    // Look again now and then, so a confirmation or an ended call shows without a reload.
    refetchInterval: (query) => (query.state.data?.state === "ended" || query.state.data?.state === "cancelled" ? false : 30_000)
  });
  const data = details.data;

  const waiting = data?.state === "too_early";
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const opensIn = data?.opensAt ? Math.max(0, Math.ceil((new Date(data.opensAt).getTime() - now) / 1000)) : 0;
  // Opens on time by this page's own clock too, so nobody waits on the next refresh.
  const canJoin = data?.state === "open" || (data?.state === "too_early" && opensIn === 0);
  useEffect(() => {
    if (data?.state === "too_early" && opensIn === 0) void details.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.state, opensIn === 0]);

  const linkSession: LinkSession = useMemo(
    () => ({
      join: () => joinByLink(token),
      confirmJoined: () => void confirmJoinedByLink(token).catch(() => undefined),
      heartbeat: () => heartbeatByLink(token),
      displayName: data?.patientFirstName || "Patient"
    }),
    [token, data?.patientFirstName]
  );

  if (details.isLoading) {
    return (
      <Shell>
        <Skeleton className="h-64 w-full rounded-3xl" />
      </Shell>
    );
  }
  if (details.isError || !data) {
    const notFound = (details.error as { response?: { status?: number } } | null)?.response?.status === 404;
    return notFound ? (
      <Message title="This link does not open a consultation">
        <p className="text-base text-slate-700">Check that you opened the whole link from your SMS. If it still does not work, call us and we will help.</p>
      </Message>
    ) : (
      <Message title="Could not load your consultation">
        <p className="text-base text-slate-700">Check your internet connection and try again.</p>
        <Button type="button" size="lg" onClick={() => details.refetch()} className="min-h-[48px]">
          Try again
        </Button>
      </Message>
    );
  }

  if (data.state === "ended") {
    return (
      <Message title="This consultation has ended">
        <p className="text-base text-slate-700">If you still need to speak to a doctor, call us and we will book another time.</p>
      </Message>
    );
  }
  if (data.state === "cancelled") {
    return (
      <Message title="This consultation was cancelled">
        <p className="text-base text-slate-700">Call us if you did not expect this, or to book another time.</p>
      </Message>
    );
  }
  if (data.state === "not_confirmed") {
    return (
      <Message title="Your consultation is being confirmed">
        <p className="text-base text-slate-700">We will send you an SMS with your doctor&rsquo;s name. This page updates by itself.</p>
      </Message>
    );
  }

  return (
    <Shell>
      {inCall && (
        <TelemedicineCallPanel
          bookingId={token}
          linkSession={linkSession}
          onLeave={() => {
            setInCall(false);
            setLeftCall(true);
            void leaveByLink(token).catch(() => undefined);
            void details.refetch();
          }}
        />
      )}
      <section aria-labelledby="join-heading" className="space-y-5 rounded-3xl bg-white p-6 ring-1 ring-slate-200">
        <div className="space-y-1">
          <p className="text-base text-slate-700">{data.patientFirstName ? `Hello ${data.patientFirstName},` : "Hello,"}</p>
          <h1 id="join-heading" className="text-2xl font-bold leading-tight text-slate-900">
            Your video consultation
          </h1>
        </div>

        {data.scheduledAt && (
          <div className="flex items-start gap-3 rounded-2xl bg-sky-50 p-4">
            <CalendarClock aria-hidden="true" size={28} className="mt-0.5 shrink-0 text-tiba-blue" />
            <div>
              <p className="text-xl font-bold text-slate-900">{whenLong(data.scheduledAt, data.timezone)}</p>
              <p className="text-base text-slate-700">
                {data.service}
                {data.doctor ? ` with ${data.doctor}` : ""}
                {data.facility ? `, ${data.facility}` : ""}
              </p>
            </div>
          </div>
        )}

        {canJoin ? (
          <div className="space-y-2">
            <Button type="button" size="lg" fullWidth onClick={() => setInCall(true)} className="min-h-[56px] text-lg">
              <Video aria-hidden="true" size={22} className="mr-2" />
              {leftCall ? "Join again" : "Join the call"}
            </Button>
            <p className="text-sm text-slate-600">You will be asked to allow the camera and microphone. Find somewhere quiet with good signal.</p>
          </div>
        ) : (
          <div className="space-y-2" role="status" aria-live="polite">
            <Button type="button" size="lg" fullWidth disabled className="min-h-[56px] text-lg">
              {data.opensAt ? `Join opens at ${clock(data.opensAt, data.timezone)}` : "Join opens soon"}
            </Button>
            {data.opensAt && (
              <p className="text-base text-slate-700">
                Opens in <span className="font-semibold">{countdown(opensIn)}</span>. Keep this page open, or come back from your SMS link.
              </p>
            )}
          </div>
        )}

        <CallUs lead="Any problem?" />
      </section>
    </Shell>
  );
};

export default JoinByLink;
