import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { Clock, Copy, Download, ExternalLink, MessageCircle } from "lucide-react";

import { Button } from "../../../../shared/components/Button";
import { Card } from "../../../../shared/components/Card";
import { ConfirmDialog } from "../../../../shared/components/ConfirmDialog";
import { Skeleton } from "../../../../shared/components/Skeleton";
import { WidgetError } from "../../../../shared/components/WidgetError";
import { isNativePlatform } from "../../../../shared/libs/capacitor";
import {
  fetchFacilityPublicLink,
  PREVIEW_QUERY,
  publicSiteOrigin,
  setFacilityPagesEnabled,
  type FacilityPublicLink
} from "../../../../shared/libs/facilityPage";
import { FacilityLinkStats } from "./FacilityLinkStats";

type FacilityShareCardProps = {
  facilityId: string;
  facilityName: string;
  /** Super admins also see, and can flip, the switch that shows facility pages to patients. */
  isSuperAdmin?: boolean;
};

// Print-ready: the standard four-module quiet zone, and error correction that survives a smudged or folded poster.
const QR_OPTIONS = { errorCorrectionLevel: "Q" as const, margin: 4, color: { dark: "#000000", light: "#ffffff" } };

const download = (href: string, filename: string) => {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
};

const tallSmall = "min-h-11";

const actionClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:border-tiba-blue hover:text-tiba-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tiba-blue";

const ShareTools = ({ link, facilityName }: { link: FacilityPublicLink; facilityName: string }) => {
  const origin = publicSiteOrigin();
  const pageUrl = `${origin}${link.path}`;
  // The QR code carries the short link, which never changes, so printed codes survive a rename.
  const qrUrl = `${origin}${link.shortPath}`;
  const [pngDataUrl, setPngDataUrl] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  // Feedback stays next to what was pressed: "Copied" on the button, or a short line under the actions.
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(qrUrl, { ...QR_OPTIONS, width: 1024 })
      .then((url) => !cancelled && setPngDataUrl(url))
      .catch(() => !cancelled && setQrFailed(true));
    return () => {
      cancelled = true;
    };
  }, [qrUrl]);

  const fileBase = `tiba-ya-home-${link.slug || "facility"}-qr`;
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(
    `Book a video consultation with ${facilityName} on Tiba Ya Home: ${pageUrl}`
  )}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      setProblem(null);
      setCopied(true);
    } catch {
      setProblem("The link could not be copied. Select it and copy it by hand.");
    }
  };

  const downloadSvg = async () => {
    try {
      const svg = await QRCode.toString(qrUrl, { ...QR_OPTIONS, type: "svg" });
      const href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      download(href, `${fileBase}.svg`);
      // Released a little later: revoking at once can cancel the download in some browsers.
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      setProblem("The SVG file could not be made. Try the PNG instead.");
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-start">
      <div className="min-w-0 space-y-4">
        <div className="space-y-1">
          <label htmlFor="facility-page-link" className="text-sm font-semibold text-slate-900">
            Your page
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="facility-page-link"
              readOnly
              value={pageUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
            />
            <Button type="button" variant="primary" className="min-h-11 shrink-0 whitespace-nowrap" onClick={() => void copy()} icon={<Copy className="h-4 w-4" aria-hidden="true" />}>
              {copied ? "Copied" : "Copy link"}
            </Button>
            <span className="sr-only" aria-live="polite">
              {copied ? "Link copied" : ""}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={actionClass}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            Share on WhatsApp
          </a>
          {/* Marked as a preview, so the facility's own look at its page is not counted as a visit. */}
          <a href={`${pageUrl}?${PREVIEW_QUERY}`} target="_blank" rel="noopener noreferrer" className={actionClass}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Open your page
          </a>
        </div>
        {problem && (
          <p className="text-sm text-danger-600" role="alert">
            {problem}
          </p>
        )}
        <p className="text-sm text-slate-600">
          Print the QR code on posters, cards and flyers. It keeps working if your facility is renamed.
        </p>
      </div>

      <figure className="flex flex-col items-center gap-3">
        {pngDataUrl ? (
          <img
            src={pngDataUrl}
            alt={`QR code that opens ${facilityName}'s page on Tiba Ya Home`}
            width={176}
            height={176}
            className="h-44 w-44 rounded-xl border border-slate-200"
          />
        ) : qrFailed ? (
          <p className="w-44 text-center text-sm text-slate-600">The QR code could not be made. Reload the page to try again.</p>
        ) : (
          <Skeleton height={176} width={176} />
        )}
        <figcaption className="sr-only">QR code for {qrUrl}</figcaption>
        {isNativePlatform() ? (
          // The app cannot save files from a page, so the download is left to the website.
          <p className="w-44 text-center text-sm text-slate-600">To print the QR code, download it on a computer.</p>
        ) : (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={tallSmall}
              disabled={!pngDataUrl}
              onClick={() => pngDataUrl && download(pngDataUrl, `${fileBase}.png`)}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              PNG
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={tallSmall}
              disabled={qrFailed}
              onClick={() => void downloadSvg()}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              SVG
            </Button>
          </div>
        )}
      </figure>
    </div>
  );
};

// Why there is nothing to share yet. A clock icon with the words, so the state never rests on colour alone.
const NotYet = ({ children }: { children: string | string[] }) => (
  <p className="flex items-start gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
    <span>{children}</span>
  </p>
);

/**
 * "Share your page": the facility's own link and QR code, so it can bring patients to book with it on Tiba Ya Home.
 * Facility admins always see it for their facility, with a line saying why when there is nothing to share yet; super
 * admins see it for any facility, plus the platform-wide switch.
 */
export const FacilityShareCard = ({ facilityId, facilityName, isSuperAdmin = false }: FacilityShareCardProps) => {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<null | boolean>(null);
  const linkQuery = useQuery({
    queryKey: ["admin", "facilities", facilityId, "public-link"],
    queryFn: () => fetchFacilityPublicLink(facilityId)
  });
  const switchMutation = useMutation({
    mutationFn: setFacilityPagesEnabled,
    onSuccess: () => {
      setConfirming(null);
      void queryClient.invalidateQueries({ queryKey: ["admin", "facilities"] });
    }
  });

  const link = linkQuery.data;

  return (
    <Card
      title="Share your page"
      description="Your facility's own link and QR code. Patients who use them land on your page and book a video consultation with you."
    >
      {linkQuery.isLoading && <Skeleton height={120} />}
      {linkQuery.isError && <WidgetError what="your page link" onRetry={() => void linkQuery.refetch()} />}

      {link && !link.pagesEnabled && (
        <NotYet>
          {isSuperAdmin
            ? "Facility pages are switched off, so no facility's page, link or QR code works yet."
            : "Your link and QR code will appear here once Tiba Ya Home opens facility pages."}
        </NotYet>
      )}
      {link && link.pagesEnabled && !link.listed && (
        <NotYet>
          Your page, link and QR code will appear here once this facility is approved and active. The status above shows
          what is left.
        </NotYet>
      )}
      {link && link.pagesEnabled && link.listed && (
        <>
          <ShareTools link={link} facilityName={facilityName} />
          <FacilityLinkStats facilityId={facilityId} />
        </>
      )}

      {link && isSuperAdmin && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <p className="text-sm text-slate-700">
            Facility pages for every facility: <span className="font-semibold">{link.pagesEnabled ? "on" : "off"}</span>
          </p>
          <Button type="button" variant="outline" size="sm" className={tallSmall} onClick={() => setConfirming(!link.pagesEnabled)}>
            {link.pagesEnabled ? "Turn off" : "Turn on"}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? "Turn facility pages on?" : "Turn facility pages off?"}
        description={
          confirming
            ? "Every approved facility's page, link and QR code starts working for patients."
            : "Every facility's page, link and QR code stops working until they are turned on again. Printed codes show a message instead."
        }
        confirmLabel={confirming ? "Turn on" : "Turn off"}
        loading={switchMutation.isPending}
        error={switchMutation.isError ? "The switch did not change. Try again." : undefined}
        onConfirm={() => confirming !== null && switchMutation.mutate(confirming)}
        onClose={() => {
          setConfirming(null);
          switchMutation.reset();
        }}
      />
    </Card>
  );
};

export default FacilityShareCard;
