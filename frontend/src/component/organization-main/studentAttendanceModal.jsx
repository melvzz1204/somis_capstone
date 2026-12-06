import { X } from "lucide-react";
import StudentAttendanceTable from "./studentAttendanceTable";

export default function StudentAttendanceModal({
  isOpen,
  rows = [],
  onClose,
  onViewEvent,
}) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm"
      role="presentation"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-attendance-title"
        className="flex max-h-[90vh] w-[96vw] max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 bg-[#4A0E17] px-5 py-4 text-white">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
              Student records
            </p>
            <h3 id="student-attendance-title" className="mt-1 text-lg font-black">
              My Attendance
            </h3>
            <p className="mt-0.5 text-xs text-rose-100/80">
              {rows.length} event record{rows.length === 1 ? "" : "s"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attendance"
            className="shrink-0 rounded-lg border border-white/20 bg-white/10 p-1.5 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <StudentAttendanceTable
            rows={rows}
            onViewEvent={onViewEvent}
            emptyMessage="No attendance records yet. Join an event and scan a checkpoint QR code."
          />
        </div>

        <div className="flex justify-end border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
