export type CancellationReason = {
  value: string;
  label: string;
  description?: string;
};

export const ADMIN_CANCELLATION_REASONS: CancellationReason[] = [
  {
    value: "client_request",
    label: "Client asked us to cancel",
    description: "The client called or wrote to say they no longer need it."
  },
  {
    value: "provider_no_show",
    label: "Provider did not show up",
    description: "The provider missed the appointment."
  },
  {
    value: "safety_concern",
    label: "Safety concern",
    description: "Something about the booking is unsafe or breaks our rules."
  },
  {
    value: "scheduling_conflict",
    label: "Time no longer works",
    description: "The time clashes with something and cannot go ahead."
  },
  {
    value: "other",
    label: "Something else",
    description: "Write what happened in the note."
  }
];

// The stored text always says an administrator cancelled it. "Client asked us to cancel" is the
// reason given, not who pressed the button; without the suffix it read as if the client cancelled.
export const ADMIN_CANCELLATION_SUFFIX = "(cancelled by an administrator)";

export const formatCancellationReason = (reasonValue: string, note?: string) => {
  const reason = ADMIN_CANCELLATION_REASONS.find((entry) => entry.value === reasonValue);
  const base = reason ? `[${reason.value}] ${reason.label} ${ADMIN_CANCELLATION_SUFFIX}` : note ? note : "Unknown reason";
  return note && reason ? `${base} - ${note}` : base;
};
