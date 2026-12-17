import { useId } from "react";
import { useQuery } from "@tanstack/react-query";

import { Skeleton } from "../../../../shared/components/Skeleton";
import { WidgetError } from "../../../../shared/components/WidgetError";
import { fetchFacilityLinkStats, type FacilityLinkStats as Stats } from "../../../../shared/libs/facilityPage";

const whole = (value: number) => value.toLocaleString("en-KE");
// "2026-12-05" -> "5 Dec". Read as a calendar date, never shifted by the browser's time zone.
const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "UTC" });
};
const plural = (n: number, one: string, many: string) => `${whole(n)} ${n === 1 ? one : many}`;

const Figure = ({ value, label, note }: { value: number; label: string; note: string }) => (
  <div className="min-w-0 rounded-xl bg-slate-50 px-4 py-3">
    <dt className="text-sm font-semibold text-slate-700">{label}</dt>
    <dd className="text-2xl font-bold tabular-nums text-slate-900">{whole(value)}</dd>
    <dd className="mt-1 text-xs text-slate-600">{note}</dd>
  </div>
);

const lastWeek = (stats: Stats) => {
  const days = stats.daily.slice(-7);
  return {
    qr: days.reduce((sum, day) => sum + day.qrVisits, 0),
    link: days.reduce((sum, day) => sum + day.linkVisits, 0)
  };
};

const VisitsByDay = ({ stats }: { stats: Stats }) => {
  const visits = stats.daily.map((day) => day.qrVisits + day.linkVisits);
  const peak = Math.max(...visits, 1);
  const busiest = stats.daily[visits.indexOf(Math.max(...visits))];
  const summary = `Visits per day over the last ${stats.days} days, ${whole(stats.totals.visits)} in all${
    busiest && stats.totals.visits > 0 ? `; the busiest day was ${shortDate(busiest.date)}` : ""
  }.`;

  return (
    <figure className="space-y-1">
      <div role="img" aria-label={summary} className="flex h-12 items-end gap-[2px]">
        {stats.daily.map((day, index) => (
          <span
            key={day.date}
            title={`${shortDate(day.date)}: ${plural(visits[index], "visit", "visits")}`}
            className={visits[index] > 0 ? "flex-1 rounded-sm bg-tiba-blue" : "flex-1 rounded-sm bg-slate-200"}
            style={{ height: visits[index] > 0 ? `${Math.max(12, (visits[index] / peak) * 100)}%` : "2px" }}
          />
        ))}
      </div>
      <figcaption className="flex justify-between text-xs text-slate-600">
        <span>{stats.daily[0] ? shortDate(stats.daily[0].date) : ""}</span>
        <span>Visits per day</span>
        <span>Today</span>
      </figcaption>
    </figure>
  );
};

/**
 * How the facility's link and QR code are doing: visits from each, and paid bookings made through them, for the last
 * 30 days. The server counts per day only, never who visited.
 */
export const FacilityLinkStats = ({ facilityId }: { facilityId: string }) => {
  const headingId = useId();
  const query = useQuery({
    queryKey: ["admin", "facilities", facilityId, "link-stats"],
    queryFn: () => fetchFacilityLinkStats(facilityId),
    staleTime: 60_000
  });

  return (
    <section aria-labelledby={headingId} className="mt-6 space-y-3 border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={headingId} className="text-sm font-semibold text-slate-900">
          Last 30 days
        </h3>
        <p className="text-xs text-slate-600">Counted in Nairobi time. No visitor details are kept.</p>
      </div>

      {query.isLoading && <Skeleton height={96} />}
      {query.isError && <WidgetError what="your page's visits" onRetry={() => void query.refetch()} />}

      {query.data && query.data.totals.visits === 0 && query.data.totals.bookings === 0 && (
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
          No visits yet. Each time someone scans your QR code or opens your link, it is counted here, along with the
          bookings they make.
        </p>
      )}

      {query.data && (query.data.totals.visits > 0 || query.data.totals.bookings > 0) && (
        <>
          <dl className="grid gap-2 sm:grid-cols-3">
            <Figure
              value={query.data.totals.qrVisits}
              label="QR code scans"
              note={`${whole(lastWeek(query.data).qr)} in the last 7 days`}
            />
            <Figure
              value={query.data.totals.linkVisits}
              label="Link opens"
              note={`${whole(lastWeek(query.data).link)} in the last 7 days`}
            />
            <Figure
              value={query.data.totals.bookings}
              label="Paid bookings"
              note={`${whole(query.data.totals.qrBookings)} from the QR code, ${whole(query.data.totals.linkBookings)} from the link`}
            />
          </dl>
          <VisitsByDay stats={query.data} />
          {query.data.limited && (
            <p className="text-sm text-slate-700">
              Some days reached the daily counting limit, so their visits were not all counted. Unusually high numbers on
              those days may not be real patients.
            </p>
          )}
        </>
      )}
    </section>
  );
};

export default FacilityLinkStats;
