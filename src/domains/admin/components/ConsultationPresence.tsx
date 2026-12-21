import type { ConsultationPresence as Presence, ParticipantPresence } from "../../../shared/libs/telemedicine";
import { formatTelemedicineDateTime } from "../../../shared/utils/telemedicine";

// Who is in a video consultation right now, for admins (#381). Every state is said in words next to its dot, so
// colour is never the only signal. The data refreshes every 10 seconds; nothing here announces itself to a screen
// reader on each refresh, which would talk over everything else on the page.

const TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };

// A side that has not joined this long after the start is worth a call to them.
const LATE_AFTER_MS = 5 * 60_000;

type Tone = "good" | "warn" | "quiet";

const DOT: Record<Tone, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  quiet: "bg-slate-300"
};

const PILL: Record<Tone, string> = {
  good: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  warn: "bg-amber-50 text-amber-900 ring-amber-200",
  quiet: "bg-slate-50 text-slate-700 ring-slate-200"
};

// Null for a missing or unreadable time, so a bad value never reads as "joined Not scheduled".
const at = (iso: string | null, timezone: string | undefined) => {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return null;
  return formatTelemedicineDateTime(iso, timezone, TIME);
};

const minutesSince = (iso: string | null | undefined, now: number) => {
  if (!iso) return null;
  const start = new Date(iso).getTime();
  if (Number.isNaN(start)) return null;
  return Math.floor((now - start) / 60_000);
};

const sideLine = (
  side: ParticipantPresence,
  late: boolean,
  timezone: string | undefined
): { tone: Tone; text: string } => {
  const joined = at(side.joinedAt, timezone);
  switch (side.state) {
    case "in_call":
      return { tone: "good", text: joined ? `In the call · joined ${joined}` : "In the call" };
    case "left": {
      const left = at(side.leftAt, timezone);
      return { tone: "quiet", text: left ? `Left at ${left}` : "Left the call" };
    }
    case "no_signal":
      // Joined, never hung up, and the page has stopped saying it is there: a closed tab or a lost connection.
      return { tone: "warn", text: joined ? `Signal lost · joined ${joined}, did not hang up` : "Signal lost" };
    case "not_joined":
      return late ? { tone: "warn", text: "Not joined yet" } : { tone: "quiet", text: "Not joined yet" };
    default:
      return { tone: "quiet", text: "Unknown" };
  }
};

// "7 min ago", "3 h ago", "2 days ago": a count of minutes stops meaning anything past an hour.
export const ago = (minutes: number) => {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  return `${days} ${days === 1 ? "day" : "days"} ago`;
};

const summaryOf = (
  presence: Presence,
  lateMinutes: number | null,
  minutesSinceEnd: number | null
): { tone: Tone; text: string } => {
  const late = lateMinutes !== null && lateMinutes * 60_000 >= LATE_AFTER_MS;
  switch (presence.summary) {
    case "both_in_call":
      return { tone: "good", text: "Both in the call" };
    case "provider_only":
      return { tone: "warn", text: "Only the provider is in the call" };
    case "client_only":
      return { tone: "warn", text: "Only the client is in the call" };
    case "ended":
      return { tone: "quiet", text: "Call ended" };
    case "nobody":
      // Once the booked slot is over, how long ago it ended is what matters, not how long ago it started.
      if (minutesSinceEnd !== null && minutesSinceEnd >= 0) {
        return { tone: "warn", text: `Slot ended ${ago(minutesSinceEnd)} · nobody in the call` };
      }
      return late && lateMinutes !== null
        ? { tone: "warn", text: `Nobody in the call · started ${ago(lateMinutes)}` }
        : { tone: "quiet", text: "Nobody in the call yet" };
    default:
      return { tone: "quiet", text: "Unknown" };
  }
};

type ConsultationPresenceProps = {
  presence: Presence;
  scheduledAt: string | null | undefined;
  // The booked length; taken as 60 minutes when the booking does not say, as the server does.
  durationMinutes?: number | null;
  timezone: string | undefined;
  now: number;
};

export const ConsultationPresence = ({ presence, scheduledAt, durationMinutes, timezone, now }: ConsultationPresenceProps) => {
  const sinceStart = minutesSince(scheduledAt, now);
  const late = sinceStart !== null && sinceStart * 60_000 >= LATE_AFTER_MS && !presence.ended;
  const sinceEnd = sinceStart === null ? null : sinceStart - (durationMinutes && durationMinutes > 0 ? durationMinutes : 60);
  const summary = summaryOf(presence, sinceStart, sinceEnd);
  const sides: Array<{ label: string; side: ParticipantPresence }> = [
    { label: "Client", side: presence.client },
    { label: "Provider", side: presence.provider }
  ];

  return (
    <div className="mt-3 border-t border-slate-100 pt-3" role="group" aria-label="Who is in the call">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${PILL[summary.tone]}`}
      >
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[summary.tone]}`} />
        {summary.text}
      </span>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {sides.map(({ label, side }) => {
          const line = sideLine(side, late, timezone);
          return (
            <div key={label} className="contents">
              <dt className="font-medium text-slate-600">{label}</dt>
              <dd className="flex items-center gap-1.5 text-slate-800">
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOT[line.tone]}`} />
                {line.text}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
};

export default ConsultationPresence;
