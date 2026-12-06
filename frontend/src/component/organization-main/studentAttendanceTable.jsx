import {
  getAttendanceScanCount,
  getCreatedAttendanceCheckpoints,
} from "../../util/eventAttendance";

const formatEventDate = (event) => {
  if (!event?.startDateTime) return "N/A";
  const start = new Date(event.startDateTime);
  if (Number.isNaN(start.getTime())) return "N/A";
  return start.toLocaleDateString("en-PH", { dateStyle: "medium" });
};

export default function StudentAttendanceTable({
  rows = [],
  onViewEvent,
  emptyMessage = "No attendance records yet.",
}) {
  const sortedRows = [...rows].sort(
    (first, second) =>
      new Date(second.event?.startDateTime || 0).getTime() -
      new Date(first.event?.startDateTime || 0).getTime(),
  );

  if (sortedRows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-400">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-auto rounded-2xl border border-slate-200">
      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-slate-100 text-[10px] font-black uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Event</th>
            <th className="px-4 py-3">Date</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Checkpoints</th>
            <th className="px-4 py-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {sortedRows.map(({ record, event }) => {
            const checkpoints = getCreatedAttendanceCheckpoints(event);
            const scanned = getAttendanceScanCount(record, checkpoints);
            const isPresent = record.status === "Present";
            return (
              <tr key={record._id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <p className="font-bold text-slate-800">
                    {event.title || "Untitled event"}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {[event.category, event.venue].filter(Boolean).join(" • ")}
                  </p>
                </td>
                <td className="px-4 py-3 font-semibold text-slate-600">
                  {formatEventDate(event)}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black ${
                      isPresent
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-amber-200 bg-amber-50 text-amber-700"
                    }`}
                  >
                    {isPresent ? "Present" : "Pending"}
                  </span>
                </td>
                <td className="px-4 py-3 font-bold text-slate-600">
                  {checkpoints.length > 0
                    ? `${scanned}/${checkpoints.length} scanned`
                    : "No QR codes"}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onViewEvent?.({ record, event })}
                    className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-1.5 text-[10px] font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                  >
                    Attendance
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
