import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  assignProvider,
  confirmSessionJoin,
  createHold,
  discoverRemoteFacilities,
  endSession,
  fetchAssignmentQueue,
  fetchAvailableSlots,
  fetchConsultationPresence,
  fetchJitsiHealth,
  fetchTechnicalIssues,
  fetchTelemedicinePolicy,
  getHold,
  initiateHoldPayment,
  joinSession,
  leaveSession,
  proposeRebooking,
  releaseHold,
  reportNoShow,
  reportTechnicalIssue,
  reassignProvider,
  reviewTechnicalIssue
} from "../libs/telemedicine";
import { fetchRescheduleRequests, fetchRescheduleSlots } from "../libs/telemedicineOps";
import type { TechnicalIssueCategory, TelemedicineHold } from "../schemas/telemedicine";
import { bookingKeys } from "./useBookings";

export const telemedicineKeys = {
  remoteFacilities: (serviceId: string, countryCode?: string) =>
    ["telemedicine", "remote-facilities", serviceId, countryCode ?? null] as const,
  slots: (facilityId: string, facilityServiceId: string, startDate: string, endDate?: string) =>
    ["telemedicine", "slots", facilityId, facilityServiceId, startDate, endDate ?? startDate] as const,
  hold: (holdId: string) => ["telemedicine", "hold", holdId] as const,
  assignments: () => ["telemedicine", "assignments"] as const,
  policy: () => ["telemedicine", "policy"] as const,
  jitsiHealth: () => ["telemedicine", "jitsi-health"] as const,
  technicalIssues: () => ["telemedicine", "technical-issues"] as const,
  reschedules: (bookingId: string) => ["telemedicine", "reschedules", bookingId] as const
};

export const useTelemedicineReschedules = (bookingId: string | null, options?: { enabled?: boolean }) => {
  return useQuery({
    queryKey: telemedicineKeys.reschedules(bookingId ?? "unknown"),
    queryFn: () => {
      if (!bookingId) {
        return Promise.reject(new Error("bookingId required"));
      }
      return fetchRescheduleRequests(bookingId);
    },
    enabled: Boolean(bookingId) && (options?.enabled ?? true)
  });
};

// The join/cancellation window, supported countries, and display timezone are backend policy,
// not app constants -- this is the only place that should ever fetch them. Rarely changes, so a
// long staleTime avoids refetching it on every telemedicine screen mount.
export const useTelemedicinePolicy = () => {
  return useQuery({
    queryKey: telemedicineKeys.policy(),
    queryFn: fetchTelemedicinePolicy,
    staleTime: 5 * 60_000
  });
};

export const useRemoteFacilities = (
  serviceId: string | null,
  countryCode?: string,
  options?: { enabled?: boolean }
) => {
  return useQuery({
    queryKey: telemedicineKeys.remoteFacilities(serviceId ?? "unknown", countryCode),
    queryFn: () => {
      if (!serviceId) {
        return Promise.reject(new Error("serviceId required"));
      }
      return discoverRemoteFacilities(serviceId, countryCode);
    },
    enabled: Boolean(serviceId) && (options?.enabled ?? true)
  });
};

export const useAvailableSlots = (
  facilityId: string | null,
  facilityServiceId: string | null,
  startDate: string | null,
  endDate?: string,
  options?: { enabled?: boolean }
) => {
  return useQuery({
    queryKey: telemedicineKeys.slots(facilityId ?? "unknown", facilityServiceId ?? "unknown", startDate ?? "unknown", endDate),
    queryFn: () => {
      if (!facilityId || !facilityServiceId || !startDate) {
        return Promise.reject(new Error("facilityId, facilityServiceId, and startDate are required"));
      }
      return fetchAvailableSlots(facilityId, facilityServiceId, startDate, endDate);
    },
    enabled: Boolean(facilityId && facilityServiceId && startDate) && (options?.enabled ?? true),
    // Slot availability changes when a hold is created, but not every time the dialog renders.
    // Reusing a recent date also makes moving back and forth between dates feel immediate.
    staleTime: 30_000,
    placeholderData: (previousData) => previousData
  });
};

export const useCreateHoldMutation = () => {
  return useMutation({
    mutationFn: ({
      facilityId,
      facilityServiceId,
      startAt,
      idempotencyKey
    }: {
      facilityId: string;
      facilityServiceId: string;
      startAt: string;
      idempotencyKey?: string;
    }) => createHold(facilityId, { facilityServiceId, startAt, idempotencyKey })
  });
};

type HoldRefetchInterval =
  | number
  | false
  | ((query: { state: { data?: TelemedicineHold } }) => number | false);

export const useHoldQuery = (holdId: string | null, options?: { enabled?: boolean; refetchInterval?: HoldRefetchInterval }) => {
  return useQuery({
    queryKey: telemedicineKeys.hold(holdId ?? "unknown"),
    queryFn: () => {
      if (!holdId) {
        return Promise.reject(new Error("holdId required"));
      }
      return getHold(holdId);
    },
    enabled: Boolean(holdId) && (options?.enabled ?? true),
    refetchInterval: options?.refetchInterval
  });
};

export const useReleaseHoldMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (holdId: string) => releaseHold(holdId),
    onSuccess: (hold) => {
      queryClient.setQueryData(telemedicineKeys.hold(hold.id), hold);
    }
  });
};

export const useInitiateHoldPaymentMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ holdId, phone, method, preference }: {
      holdId: string;
      phone?: string;
      method?: string;
      preference?: { preferredGender?: string | null; preferredLanguage?: string | null; note?: string | null };
    }) => initiateHoldPayment(holdId, { phone, method, preference }),
    onSuccess: ({ hold }) => {
      queryClient.setQueryData(telemedicineKeys.hold(hold.id), hold);
    }
  });
};

export const useJoinSessionMutation = () => {
  return useMutation({
    mutationFn: (bookingId: string) => joinSession(bookingId)
  });
};

export const useConfirmSessionJoinMutation = () => {
  return useMutation({
    mutationFn: (bookingId: string) => confirmSessionJoin(bookingId)
  });
};

export const useEndSessionMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bookingId: string) => endSession(bookingId),
    onSuccess: (_result, bookingId) => {
      queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: bookingKeys.lists(), exact: false }).catch(() => undefined);
    }
  });
};

export const useReportNoShowMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bookingId: string) => reportNoShow(bookingId),
    onSuccess: (_result, bookingId) => {
      queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: bookingKeys.lists(), exact: false }).catch(() => undefined);
    }
  });
};

// Participant-scoped: records presence without ending the session, so this only ever
// invalidates the one booking's detail, never the session/call state itself.
export const useLeaveSessionMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (bookingId: string) => leaveSession(bookingId),
    onSuccess: (_result, bookingId) => {
      queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) }).catch(() => undefined);
    }
  });
};

export const useReportTechnicalIssueMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      bookingId,
      category,
      description
    }: {
      bookingId: string;
      category: TechnicalIssueCategory;
      description: string;
    }) => reportTechnicalIssue(bookingId, { category, description }),
    onSuccess: (_result, { bookingId }) => {
      queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: telemedicineKeys.technicalIssues(), exact: false }).catch(() => undefined);
    }
  });
};

export const useTechnicalIssues = (options?: { enabled?: boolean; refetchInterval?: number | false }) => {
  return useQuery({
    queryKey: telemedicineKeys.technicalIssues(),
    queryFn: fetchTechnicalIssues,
    enabled: options?.enabled ?? true,
    refetchInterval: options?.refetchInterval
  });
};

export const useReviewTechnicalIssueMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ issueId, status, adminNote }: { issueId: string; status: "under_review" | "resolved"; adminNote?: string }) =>
      reviewTechnicalIssue(issueId, { status, adminNote }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telemedicineKeys.technicalIssues(), exact: false }).catch(() => undefined);
    }
  });
};

export const useJitsiHealth = (options?: { enabled?: boolean; refetchInterval?: number | false }) => {
  return useQuery({
    queryKey: telemedicineKeys.jitsiHealth(),
    queryFn: fetchJitsiHealth,
    enabled: options?.enabled ?? true,
    refetchInterval: options?.refetchInterval
  });
};

export const useAssignmentQueue = (options?: { enabled?: boolean; refetchInterval?: number | false }) => {
  return useQuery({
    queryKey: telemedicineKeys.assignments(),
    queryFn: () => fetchAssignmentQueue(),
    enabled: options?.enabled ?? true,
    refetchInterval: options?.refetchInterval
  });
};

export const useAssignProviderMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, providerUserId }: { bookingId: string; providerUserId: string }) =>
      assignProvider(bookingId, providerUserId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telemedicineKeys.assignments() }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: bookingKeys.lists(), exact: false }).catch(() => undefined);
    }
  });
};

export const useProposeRebookingMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, proposedStartAt, reason }: { bookingId: string; proposedStartAt: string; reason?: string }) =>
      proposeRebooking(bookingId, proposedStartAt, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: telemedicineKeys.assignments() }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: bookingKeys.lists(), exact: false }).catch(() => undefined);
    }
  });
};

export const useReassignTelemedicineProviderMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bookingId, providerUserId }: { bookingId: string; providerUserId: string }) =>
      reassignProvider(bookingId, providerUserId),
    onSuccess: (_result, { bookingId }) => {
      queryClient.invalidateQueries({ queryKey: telemedicineKeys.assignments() }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: bookingKeys.detail(bookingId) }).catch(() => undefined);
      queryClient.invalidateQueries({ queryKey: bookingKeys.lists(), exact: false }).catch(() => undefined);
    }
  });
};

/** How far ahead a replacement time can be chosen. */
export const RESCHEDULE_LOOKAHEAD_DAYS = 14;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Open times for moving one consultation. The window starts at today's UTC date, which is never later than the
 * facility's own date, and the server drops anything already past, so an early start only costs a few empty hours.
 */
export const useRescheduleSlots = (bookingId: string | null, options?: { enabled?: boolean }) => {
  const start = isoDay(new Date());
  const end = isoDay(new Date(Date.now() + RESCHEDULE_LOOKAHEAD_DAYS * 86_400_000));
  return useQuery({
    queryKey: ["telemedicine", "reschedule-slots", bookingId ?? "none", start],
    queryFn: () => fetchRescheduleSlots(bookingId as string, start, end),
    enabled: Boolean(bookingId) && (options?.enabled ?? true),
    staleTime: 30_000
  });
};

/**
 * Who is in each consultation right now, for admins. Refreshed every 10 seconds while the page is open and visible;
 * paused in a background tab. Ids are sorted so the same set is cached once.
 */
export const useConsultationPresence = (bookingIds: string[], options?: { enabled?: boolean }) => {
  const ids = [...bookingIds].sort();
  return useQuery({
    queryKey: ["telemedicine", "presence", ids.join(",")],
    queryFn: () => fetchConsultationPresence(ids),
    enabled: (options?.enabled ?? true) && ids.length > 0,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    placeholderData: (previous) => previous,
    staleTime: 5_000
  });
};
