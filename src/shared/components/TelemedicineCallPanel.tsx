import { useEffect, useMemo, useRef, useState } from "react";
import { PhoneOff, X } from "lucide-react";

import { Button } from "./Button";
import { Loading } from "./Loading";
import { useAuth } from "../hooks/useAuth";
import { sendSessionHeartbeat } from "../libs/telemedicine";
import { useConfirmSessionJoinMutation, useEndSessionMutation, useJoinSessionMutation } from "../hooks/useTelemedicine";
import type { TelemedicineSessionJoin } from "../schemas/telemedicine";
import { friendlyJoinError, isInAppBrowser, waitingMessage } from "../utils/callJoin";
import { PreCallCheck } from "./PreCallCheck";

interface JitsiMeetExternalAPIInstance {
  dispose: () => void;
  getNumberOfParticipants?: () => number;
  addEventListener: (event: string, listener: (...args: unknown[]) => void) => void;
}

type JitsiMeetExternalAPIConstructor = new (
  domain: string,
  options: Record<string, unknown>
) => JitsiMeetExternalAPIInstance;

declare global {
  interface Window {
    JitsiMeetExternalAPI?: JitsiMeetExternalAPIConstructor;
  }
}

const loadedDomains = new Set<string>();

const loadJitsiScript = (domain: string): Promise<void> => {
  if (window.JitsiMeetExternalAPI) {
    loadedDomains.add(domain);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-jitsi-domain="${domain}"]`);
    if (existing) {
      if (window.JitsiMeetExternalAPI) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load the video call script")));
      return;
    }
    const script = document.createElement("script");
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.dataset.jitsiDomain = domain;
    script.onload = () => {
      loadedDomains.add(domain);
      resolve();
    };
    script.onerror = () => reject(new Error("Failed to load the video call script"));
    document.body.appendChild(script);
  });
};

/**
 * For a patient who joins from the link in their SMS, with no account: the session comes from the link instead of the
 * signed-in routes. Everything else about the call is the same.
 */
export type LinkSession = {
  join: () => Promise<TelemedicineSessionJoin>;
  confirmJoined: () => void;
  /** Tells the server this patient is still in the call; admins see who is in each consultation from it. */
  heartbeat?: () => Promise<unknown>;
  displayName: string;
};

// While connected, the page says so every 25 seconds. The server forgets it after 70, so a closed tab or a lost signal
// shows as "no signal" to admins within about a minute, without anyone having to hang up.
const HEARTBEAT_INTERVAL_MS = 25_000;

type TelemedicineCallPanelProps = {
  bookingId: string;
  onLeave: () => void;
  linkSession?: LinkSession;
};

// Self-hosted Jitsi, backend-issued opaque room + short-lived JWT (see the Telemedicine Plan's
// session-boundary decisions). This component never invents a room name or token itself -- it
// only renders what useJoinSessionMutation returns.
export const TelemedicineCallPanel = ({ bookingId, onLeave, linkSession }: TelemedicineCallPanelProps) => {
  const { user } = useAuth();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<JitsiMeetExternalAPIInstance | null>(null);
  const hasLeftRef = useRef(false);
  const heartbeatRef = useRef<number | null>(null);
  // "check" is the camera and microphone step; the call itself only starts once the person taps Join.
  const [stage, setStage] = useState<"check" | "call">("check");
  const [loading, setLoading] = useState(true);
  // True while nobody else is in the room, so the screen can say who we are waiting for.
  const [alone, setAlone] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [endError, setEndError] = useState<string | null>(null);
  const [joinDetails, setJoinDetails] = useState<TelemedicineSessionJoin | null>(null);
  const [isEndingSession, setIsEndingSession] = useState(false);
  // Ending a consultation ends it for the client too, so it takes a second tap.
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const inAppBrowser = useMemo(() => isInAppBrowser(typeof navigator === "undefined" ? "" : navigator.userAgent), []);
  // Bumping this re-runs the join effect below, so "Reconnect" can retry a failed connection
  // attempt (token fetch or Jitsi script load) without the caller having to unmount and remount
  // this whole panel.
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const joinMutation = useJoinSessionMutation();
  const confirmJoinMutation = useConfirmSessionJoinMutation();
  const endSessionMutation = useEndSessionMutation();

  const stopHeartbeat = () => {
    if (heartbeatRef.current !== null) {
      window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  };

  const leaveLocalCall = () => {
    if (hasLeftRef.current) {
      return;
    }
    hasLeftRef.current = true;
    stopHeartbeat();
    apiRef.current?.dispose();
    apiRef.current = null;
    onLeave();
  };

  const handleReconnect = () => {
    setConnectionError(null);
    setLoading(true);
    setConnectionAttempt((attempt) => attempt + 1);
  };

  useEffect(() => {
    if (stage !== "call") return;
    let cancelled = false;
    hasLeftRef.current = false;

    const setup = async () => {
      try {
        const join = linkSession ? await linkSession.join() : await joinMutation.mutateAsync(bookingId);
        if (cancelled) return;
        setJoinDetails(join);
        await loadJitsiScript(join.domain);
        if (cancelled || !containerRef.current || !window.JitsiMeetExternalAPI) {
          return;
        }
        const api = new window.JitsiMeetExternalAPI(join.domain, {
          roomName: join.roomName,
          jwt: join.token,
          parentNode: containerRef.current,
          width: "100%",
          height: "100%",
          userInfo: { displayName: linkSession?.displayName || user?.fullName || "Participant" },
          // Without disableDeepLinking a phone browser can show "open in the app / download the app"
          // instead of the call. The room and token belong to this site, so the app could not open it.
          configOverwrite: { prejoinPageEnabled: false, disableDeepLinking: true },
          interfaceConfigOverwrite: {
            APP_NAME: "Tiba Ya Home",
            NATIVE_APP_NAME: "Tiba Ya Home",
            PROVIDER_NAME: "Tiba Ya Home",
            SHOW_BRAND_WATERMARK: false,
            SHOW_JITSI_WATERMARK: false,
            SHOW_POWERED_BY: false,
            SHOW_WATERMARK_FOR_GUESTS: false
          }
        });
        apiRef.current = api;
        // This is the real attendance signal: a token was issued above, but that only proves
        // authorization, not that the browser actually reached the room (blocked WebRTC, the
        // Jitsi deployment being down, etc. can all fail silently after the token is minted).
        const refreshAlone = () => setAlone((api.getNumberOfParticipants?.() ?? 1) <= 1);
        const handleJoined = () => {
          if (linkSession) linkSession.confirmJoined();
          else confirmJoinMutation.mutate(bookingId);
          refreshAlone();
          // Only after the call really connected: a page that never reached the call must not look present.
          stopHeartbeat();
          heartbeatRef.current = window.setInterval(() => {
            const beat = linkSession ? linkSession.heartbeat?.() : sendSessionHeartbeat(bookingId);
            void beat?.catch(() => undefined);
          }, HEARTBEAT_INTERVAL_MS);
        };
        api.addEventListener("participantJoined", refreshAlone);
        api.addEventListener("participantLeft", refreshAlone);
        api.addEventListener("readyToClose", leaveLocalCall);
        api.addEventListener("videoConferenceLeft", leaveLocalCall);
        api.addEventListener("videoConferenceJoined", handleJoined);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setConnectionError(friendlyJoinError(err));
          setLoading(false);
        }
      }
    };

    setup();

    return () => {
      cancelled = true;
      stopHeartbeat();
      apiRef.current?.dispose();
      apiRef.current = null;
    };
    // Re-run when the target booking changes, or connectionAttempt is bumped by "Reconnect" --
    // join/end mutations are stable identities from react-query and re-running on every render
    // would tear down and rejoin the call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, connectionAttempt, stage]);

  // Keep the phone awake while the call is up; a screen that dims mid-consultation drops the video. Not
  // every browser has this, and refusing it is harmless, so every failure is ignored.
  useEffect(() => {
    if (stage !== "call" || loading || connectionError) return;
    type Sentinel = { release: () => Promise<void> };
    let sentinel: Sentinel | null = null;
    let cancelled = false;
    const request = () => {
      const wakeLock = (navigator as unknown as { wakeLock?: { request: (type: "screen") => Promise<Sentinel> } }).wakeLock;
      wakeLock
        ?.request("screen")
        .then((lock) => {
          if (cancelled) void lock.release().catch(() => undefined);
          else sentinel = lock;
        })
        .catch(() => undefined);
    };
    // The lock is released whenever the page is hidden, so take it again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") request();
    };
    request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, [stage, loading, connectionError]);

  const handleManualLeave = () => {
    leaveLocalCall();
  };

  const handleEndConsultation = async () => {
    setEndError(null);
    setIsEndingSession(true);
    try {
      await endSessionMutation.mutateAsync(bookingId);
      leaveLocalCall();
    } catch (err) {
      setEndError(err instanceof Error ? err.message : "Unable to end the consultation.");
      setIsEndingSession(false);
    }
  };
  const canEndConsultation = joinDetails?.role === "provider";

  return (
    <div className="fixed left-0 right-0 top-[var(--app-header-height,0px)] bottom-[var(--app-bottom-nav-height,0px)] z-[2000] flex min-h-0 flex-col overflow-hidden bg-slate-950 lg:left-[var(--app-sidebar-width,0px)] lg:bottom-0">
      <div className="flex items-center justify-between bg-slate-900 px-4 py-2 text-white">
        <span className="text-sm font-semibold">Consultation call</span>
        <div className="flex items-center gap-2">
          {canEndConsultation && (
            <button
              type="button"
              onClick={() => setConfirmingEnd(true)}
              disabled={isEndingSession}
              title="End the consultation for both participants"
              className="flex min-h-[44px] items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-70"
            >
              <PhoneOff size={16} />
              {isEndingSession ? "Ending..." : "End consultation"}
            </button>
          )}
          <button
            type="button"
            onClick={handleManualLeave}
            title="Leave the call screen. The consultation carries on and you can rejoin."
            className="flex min-h-[44px] items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
          >
            <X size={16} />
            Leave call
          </button>
        </div>
      </div>
      {inAppBrowser && (
        <div role="status" className="bg-amber-100 px-4 py-2 text-sm font-medium text-amber-950">
          If the camera or microphone does not work, open this page in Chrome or Safari instead of from inside another app.
        </div>
      )}
      {confirmingEnd && !isEndingSession && (
        <div role="alertdialog" aria-label="End the consultation" className="flex flex-wrap items-center justify-between gap-2 bg-red-950 px-4 py-3 text-sm text-red-50">
          <span>End the consultation for everyone? The client will be taken out of the call too.</span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmingEnd(false);
                void handleEndConsultation();
              }}
              className="min-h-[44px] rounded-lg bg-red-600 px-3 py-2 font-semibold hover:bg-red-500"
            >
              End for everyone
            </button>
            <button
              type="button"
              onClick={() => setConfirmingEnd(false)}
              className="min-h-[44px] rounded-lg bg-white/10 px-3 py-2 font-semibold hover:bg-white/20"
            >
              Keep going
            </button>
          </span>
        </div>
      )}
      {endError && <div className="bg-red-950 px-4 py-2 text-sm font-medium text-red-100">{endError}</div>}
      {stage === "check" && (
        <PreCallCheck inAppBrowser={inAppBrowser} onJoin={() => setStage("call")} onCancel={onLeave} />
      )}
      {stage === "call" && alone && !loading && !connectionError && (
        <div role="status" className="bg-sky-900 px-4 py-2 text-center text-sm font-medium text-sky-50">
          {waitingMessage(joinDetails?.role)}
        </div>
      )}
      {stage === "call" && loading && (
        <div className="flex flex-1 items-center justify-center text-white">
          <Loading label="Connecting to your consultation…" />
        </div>
      )}
      {connectionError && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-white">
          <p className="text-sm">{connectionError}</p>
          <div className="flex gap-2">
            <Button type="button" onClick={handleReconnect}>
              Reconnect
            </Button>
            <Button type="button" variant="secondary" onClick={onLeave}>
              Close
            </Button>
          </div>
        </div>
      )}
      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-hidden"
        style={{ display: stage !== "call" || loading || connectionError ? "none" : "block" }}
      />
    </div>
  );
};

export default TelemedicineCallPanel;
