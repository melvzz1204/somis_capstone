import { getPeriodState } from "../../util/academicPeriod";

const formatPeriodLabel = (academicYear, semester) =>
  `AY ${academicYear || "-"}${semester ? ` | ${semester}` : ""}`;

// Read-only historical period picker. The active period is fully editable;
// earlier periods are labelled Archived (view-only) and later periods are
// greyed out as Upcoming.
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
        {uniquePeriods.map((period) => {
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

export function ArchivedPeriodNote({ visible }) {
  if (!visible) return null;
  return (
    <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
      Archived period (read-only). Switch to the current academic period to make
      changes.
    </p>
  );
}
