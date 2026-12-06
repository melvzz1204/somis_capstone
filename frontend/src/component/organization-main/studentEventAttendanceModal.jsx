import { X } from "lucide-react";
import StudentEventAttendanceSummary from "./studentEventAttendanceSummary";

export default function StudentEventAttendanceModal({ summary, onClose }) {
  if (!summary?.event || !summary?.record) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm"
      role="presentation"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-event-attendance-title"
        className="flex max-h-[90vh] w-[95vw] max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-[#4A0E17] px-5 py-4 text-white">
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
              Attendance summary
            </p>
            <h3
              id="student-event-attendance-title"
              className="mt-1 truncate text-lg font-black"
            >
              {summary.event.title || "Event"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attendance summary"
            className="shrink-0 rounded-lg border border-white/20 bg-white/10 p-1.5 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 sm:p-5">
          <StudentEventAttendanceSummary
            event={summary.event}
            record={summary.record}
          />
        </div>

        <div className="flex justify-end border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
