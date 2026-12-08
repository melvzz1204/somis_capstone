import {
  getPeriodState,
  getVisibleAcademicPeriods,
} from "../../util/academicPeriod";

const formatPeriodLabel = (academicYear, semester) =>
  `AY ${academicYear || "-"}${semester ? ` | ${semester}` : " | Annual"}`;

// Read-only historical period picker. The active period is fully editable;
// earlier semesters in the same academic year are Closed, past academic years
// are Archived, and later periods are Upcoming.
export default function PeriodSelector({
  periods = [],
  value,
  onChange,
  label = "Academic period",
  className = "",
  id = "academic-period-select",
}) {
  const uniquePeriods = periods.length
    ? periods
    : value
      ? [{ ...value, isActive: true }]
      : [];
  const activePeriod =
    uniquePeriods.find((period) => period.isActive) || value || null;
  const visiblePeriods = getVisibleAcademicPeriods(uniquePeriods, value);

  return (
    <label className={`block ${className}`}>
      <select
        id={id}
        aria-label={label}
        value={`${value?.academicYear || ""}|${value?.semester || ""}`}
        onChange={(event) => {
          const [academicYear, semester] = event.target.value.split("|");
          onChange?.({ academicYear, semester });
        }}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
      >
        {visiblePeriods.map((period) => {
          const key = `${period.academicYear}|${period.semester || ""}`;
          const state = getPeriodState(period, activePeriod);
          const isUpcoming = state === "upcoming";
          return (
            <option
              key={key}
              value={key}
              disabled={isUpcoming}
              className={isUpcoming ? "text-slate-400" : ""}
            >
              {formatPeriodLabel(period.academicYear, period.semester)}
              {state === "current"
                ? " (Current)"
                : state === "closed"
                  ? " (Closed)"
                  : state === "archived"
                    ? " (Archived)"
                    : isUpcoming
                      ? " (Upcoming)"
                      : ""}
            </option>
          );
        })}
      </select>
    </label>
  );
}

export function ArchivedPeriodNote({ visible, state = "archived" }) {
  if (!visible) return null;
  const isClosed = state === "closed";
  return (
    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
      {isClosed
        ? "Closed semester (read-only). Switch to the current semester to make changes."
        : "Archived academic year (read-only). Switch to the current academic year to make changes."}
    </p>
  );
}
