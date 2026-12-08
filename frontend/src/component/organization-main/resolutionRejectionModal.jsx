import { getRejectionReview } from "../../util/resolutionStatus";

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not set";

// Shows the comment left by the reviewer who rejected a submission so the
// rest of the signatory chain can read it from a single dialog. The same
// dialog is reused for resolutions and organization documents.
export default function ResolutionRejectionModal({
  resolution,
  isOpen,
  onClose,
  subject = "resolution",
}) {
  if (!isOpen || !resolution) return null;

  const rejection = getRejectionReview(resolution);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rejection-modal-title"
        className="w-full max-w-lg rounded-xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h3
              id="rejection-modal-title"
              className="text-sm font-extrabold text-[#4A0E17]"
            >
              Rejection Comment
            </h3>
            <p className="mt-1 truncate text-xs text-slate-500">
              {resolution.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-500 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>

        <div className="px-5 py-4">
          {rejection ? (
            <>
              <p className="text-[10px] font-black uppercase tracking-wide text-slate-400">
                Rejected by
              </p>
              <p className="mt-1 text-sm font-bold text-slate-800">
                {rejection.review.reviewedBy?.name || rejection.label}
              </p>
              {rejection.review.digitalSignature && (
                <p className="mt-0.5 text-xs italic text-slate-600">
                  {rejection.review.digitalSignature}
                </p>
              )}
              <p className="mt-0.5 text-[11px] text-slate-500">
                {formatDateTime(rejection.review.reviewedAt)}
              </p>
              <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-3">
                <p className="whitespace-pre-wrap text-xs font-semibold leading-5 text-rose-900">
                  {rejection.review.remarks || "No comment was recorded."}
                </p>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">
              No rejection comment was recorded for this {subject}.
            </p>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#2e080e]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
