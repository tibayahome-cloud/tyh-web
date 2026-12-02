import Dialog from "@mui/material/Dialog";
import { useEffect, useId, useState } from "react";

import { Button } from "../../../shared/components/Button";
import { ADMIN_CANCELLATION_REASONS, formatCancellationReason } from "../../../shared/constants/bookings";

type Props = {
  open: boolean;
  loading?: boolean;
  // A paid telemedicine booking cannot be undone and sends the payment to review.
  paidTelemedicine?: boolean;
  onClose: () => void;
  // Called with the text to store as the cancellation reason.
  onConfirm: (reason: string) => void;
};

// One cancel dialog for every admin booking screen. It is a single decision, so it stays a dialog,
// but it reads like the Book for a caller pages: every reason is visible as a choice (no cut-off
// dropdown text), nothing is chosen for you, "Something else" needs a note, and a paid video
// booking gets a plain warning first. The screens that open it send the administrator override,
// because choosing a reason here is that override.
export const CancelBookingDialog = ({ open, loading, paidTelemedicine = false, onClose, onConfirm }: Props) => {
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const titleId = useId();
  const noteId = useId();

  useEffect(() => {
    if (open) {
      setCode("");
      setNote("");
    }
  }, [open]);

  const needsNote = code === "other";
  const ready = Boolean(code) && (!needsNote || note.trim().length > 0);

  return (
    <Dialog
      disablePortal={false}
      container={() => document.body}
      open={open}
      onClose={loading ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby={titleId}
      PaperProps={{ sx: { borderRadius: "20px", m: { xs: 1.5, sm: 4 }, width: { xs: "calc(100% - 24px)", sm: undefined } } }}
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-slate-900">
            Cancel this booking?
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            The time is freed and the client and provider are told. Choose why, so the record is clear.
          </p>
        </div>

        {paidTelemedicine && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            <p className="font-semibold">This booking is already paid.</p>
            <p className="mt-1">
              Cancelling it cannot be undone. The time slot is released, nobody can be assigned to it afterwards, and the payment
              goes to review for a refund decision. To change who takes the call, reassign the provider instead.
            </p>
          </div>
        )}

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-800">Why is it being cancelled?</legend>
          <div className="flex flex-col gap-2">
            {ADMIN_CANCELLATION_REASONS.map((reason) => {
              const chosen = code === reason.value;
              return (
                <label
                  key={reason.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-primary-500/50 ${
                    chosen ? "border-primary-500 bg-primary-50" : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="cancel-reason"
                    value={reason.value}
                    checked={chosen}
                    onChange={() => setCode(reason.value)}
                    className="mt-1 h-4 w-4 accent-primary-600"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-900">{reason.label}</span>
                    {reason.description && <span className="block text-xs text-slate-600">{reason.description}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1">
          <label htmlFor={noteId} className="text-sm font-medium text-slate-800">
            {needsNote ? "Note (needed for Something else)" : "Note (optional, staff only)"}
          </label>
          <textarea
            id={noteId}
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/50"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={loading}
            fullWidth
            className="border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 sm:w-auto"
          >
            Keep booking
          </Button>
          <Button
            onClick={() => onConfirm(formatCancellationReason(code, note.trim() || undefined))}
            loading={loading}
            disabled={!ready}
            fullWidth
            className="bg-red-600 text-white hover:bg-red-700 sm:w-auto"
          >
            Cancel booking
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

export default CancelBookingDialog;
