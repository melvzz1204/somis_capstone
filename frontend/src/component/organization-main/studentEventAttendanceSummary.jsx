import {
  getAttendanceScanCount,
  getCreatedAttendanceCheckpoints,
  groupAttendanceCheckpointsByDay,
} from "../../util/eventAttendance";

const formatDate = (value) => {
  if (!value) return "N/A";
  const clean = String(value).split("T")[0];
  const [year, month, day] = clean.split("-");
  if (!year || !month || !day) return String(value);
  return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(
    "en-PH",
    { month: "short", day: "numeric", year: "numeric" },
  );
};

const isSameCalendarDay = (startValue, endValue) => {
  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return true;
  return (
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate()
  );
};

const formatEventDateSpan = (startValue, endValue) => {
  if (!startValue) return "N/A";
  const start = new Date(startValue);
  if (Number.isNaN(start.getTime())) return "N/A";

  if (!endValue || isSameCalendarDay(startValue, endValue)) {
    return start.toLocaleDateString("en-PH", { dateStyle: "medium" });
  }

  const end = new Date(endValue);
  const sameYear = start.getFullYear() === end.getFullYear();
  const startText = start.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const endText = end.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${startText} - ${endText}`;
};

export default function StudentEventAttendanceSummary({ event, record }) {
  if (!event || !record) return null;

  const createdCheckpoints = getCreatedAttendanceCheckpoints(event);
  const checkpointCount = getAttendanceScanCount(record, createdCheckpoints);
  const attendanceDays = groupAttendanceCheckpointsByDay(createdCheckpoints);
  const isPresent = record.status === "Present";

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/70 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                isPresent
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {isPresent ? "Attendance verified" : "Pending attendance"}
            </span>
            <span className="text-[10px] font-bold text-slate-400">
              {event.category}
            </span>
          </div>
          <h4 className="mt-2 text-sm font-extrabold capitalize text-[#4A0E17]">
            {event.title}
          </h4>
          <p className="mt-1 text-[11px] text-slate-500">
            {formatEventDateSpan(
              event.startDateTime,
              event.endDateTime,
            )}{" "}
            • {event.venue || "Venue not set"}
          </p>
        </div>
        {createdCheckpoints.length > 0 && (
          <div className="shrink-0 text-left sm:text-right">
            <p className="text-lg font-extrabold text-[#4A0E17]">
              {checkpointCount}/{createdCheckpoints.length}
            </p>
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              created QR codes scanned
            </p>
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        {attendanceDays.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
            The secretary has not created attendance QR codes for this event.
          </p>
        ) : (
          attendanceDays.map((day) => {
            const dailyRecord = record.days?.find(
              (entry) => Number(entry.day) === day.day,
            );
            return (
              <div
                key={`${record._id}-${day.day}`}
                className="rounded-xl border border-slate-200 p-3"
              >
                <p className="mb-3 text-[10px] font-black uppercase tracking-wider text-[#7A610D]">
                  Day {day.day} • {formatDate(day.date)}
                </p>
                <div
                  className={`grid grid-cols-1 gap-2 ${
                    day.checkpoints.length > 1 ? "sm:grid-cols-2" : ""
                  } ${day.checkpoints.length > 2 ? "lg:grid-cols-4" : ""}`}
                >
                  {day.checkpoints.map((checkpoint) => {
                    const scannedAt = dailyRecord
                      ? dailyRecord[checkpoint.field]
                      : day.day === 1
                        ? record[checkpoint.field]
                        : null;
                    return (
                      <div
                        key={checkpoint.key}
                        className={`rounded-lg border p-2.5 ${
                          scannedAt
                            ? "border-emerald-200 bg-emerald-50"
                            : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <p className="text-[10px] font-bold text-slate-500">
                          {checkpoint.label}
                        </p>
                        <p
                          className={`mt-1 text-xs font-extrabold ${
                            scannedAt ? "text-emerald-800" : "text-slate-400"
                          }`}
                        >
                          {scannedAt
                            ? new Date(scannedAt).toLocaleTimeString("en-PH", {
                                hour: "numeric",
                                minute: "2-digit",
                              })
                            : "Not scanned"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
