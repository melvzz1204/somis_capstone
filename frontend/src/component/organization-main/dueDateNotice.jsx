import { AlertTriangle, Clock3 } from "lucide-react";
import { getDueDateNotice } from "../../util/dueDateNotice";

const TONE_CLASSES = {
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  urgent: "border-rose-200 bg-rose-50 text-rose-700",
};

// Shared due-date reminder rendered on dues cards across every portal.
export default function DueDateNotice({ fee, paid = false, className = "" }) {
  if (!fee || paid) return null;
  if (fee.treasurerArchived) return null;
  if (fee.status === "closed") return null;
  if (fee.status && fee.status !== "active") return null;

  const notice = getDueDateNotice(fee.dueDate);
  if (!notice) return null;

  const urgent = notice.tone === "urgent";
  const Icon = urgent ? AlertTriangle : Clock3;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${
        TONE_CLASSES[notice.tone]
      } ${className}`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {notice.label}
    </span>
  );
}
