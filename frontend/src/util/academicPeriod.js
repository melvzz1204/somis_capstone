export const ACADEMIC_PERIOD_SEMESTERS = [
  "1st Semester",
  "2nd Semester",
  "Summer",
];

export const ACADEMIC_SEMESTER_RANK = {
  "1st Semester": 1,
  "2nd Semester": 2,
  Summer: 3,
};

export function compareAcademicPeriods(left, right) {
  const leftYear = Number(String(left?.academicYear || "").slice(0, 4)) || 0;
  const rightYear = Number(String(right?.academicYear || "").slice(0, 4)) || 0;
  if (leftYear !== rightYear) return leftYear - rightYear;
  return (
    (ACADEMIC_SEMESTER_RANK[left?.semester] || 0) -
    (ACADEMIC_SEMESTER_RANK[right?.semester] || 0)
  );
}

// Current = the active period, Closed = an earlier semester in the same
// academic year, Archived = a past academic year, Upcoming = a later semester
// or a future academic year. Closed and Archived are read-only.
export function getPeriodState(period, activePeriod) {
  if (!period?.academicYear || !activePeriod?.academicYear) return "unknown";
  const periodYear = Number(String(period.academicYear).slice(0, 4));
  const activeYear = Number(String(activePeriod.academicYear).slice(0, 4));
  if (!Number.isInteger(periodYear) || !Number.isInteger(activeYear)) {
    return "unknown";
  }
  if (periodYear < activeYear) return "archived";
  if (periodYear > activeYear) return "upcoming";

  const periodRank = ACADEMIC_SEMESTER_RANK[period.semester] || 0;
  const activeRank = ACADEMIC_SEMESTER_RANK[activePeriod.semester] || 0;
  if (periodRank === activeRank) return "current";
  return periodRank < activeRank ? "closed" : "upcoming";
}

export function isPeriodReadOnly(period, activePeriod) {
  const state = getPeriodState(period, activePeriod);
  return state === "closed" || state === "archived";
}

export function getAutomaticAcademicPeriod(date = new Date()) {
  const month = date.getMonth() + 1;
  const year = date.getFullYear();

  if (month >= 8) {
    return {
      academicYear: `${year}-${year + 1}`,
      semester: "1st Semester",
      mode: "automatic",
      source: "calendar",
    };
  }

  if (month <= 5) {
    return {
      academicYear: `${year - 1}-${year}`,
      semester: "2nd Semester",
      mode: "automatic",
      source: "calendar",
    };
  }

  return {
    academicYear: `${year}-${year + 1}`,
    semester: "1st Semester",
    mode: "automatic",
    source: "calendar",
  };
}

export function getEffectiveAcademicPeriod(organization, date = new Date()) {  const configured = organization?.academicPeriod;
  if (
    configured?.mode === "manual" &&
    /^\d{4}-\d{4}$/.test(configured.academicYear || "") &&
    ACADEMIC_PERIOD_SEMESTERS.includes(configured.semester)
  ) {
    return { ...configured, source: "admin" };
  }

  return getAutomaticAcademicPeriod(date);
}

export function formatAcademicPeriod(period, includeSemester = true) {  const academicYear = String(period?.academicYear || "").replace("-", "-");
  if (!academicYear) return "Academic period unavailable";
  return includeSemester
    ? `AY ${academicYear} / ${period.semester}`
    : `AY ${academicYear}`;
}

export function getAcademicPeriodDateRange(period) {
  const startYear = Number(String(period?.academicYear || "").slice(0, 4));
  const semester = String(period?.semester || "");
  if (!semester || !Number.isInteger(startYear) || startYear < 2000) {
    return null;
  }

  if (semester === "1st Semester") {
    return {
      start: new Date(Date.UTC(startYear, 7, 1)),
      end: new Date(Date.UTC(startYear + 1, 0, 1)),
    };
  }
  if (semester === "2nd Semester") {
    return {
      start: new Date(Date.UTC(startYear + 1, 0, 1)),
      end: new Date(Date.UTC(startYear + 1, 5, 1)),
    };
  }
  return {
    start: new Date(Date.UTC(startYear + 1, 5, 1)),
    end: new Date(Date.UTC(startYear + 1, 7, 1)),
  };
}

// Annual entries (no semester) should not duplicate an academic year that
// already has semester-scoped entries. Keep the selected entry so the select
// does not lose its value when an older catalog is still cached.
export function getVisibleAcademicPeriods(periods = [], selected = null) {
  const list = Array.isArray(periods) ? periods : [];
  const yearsWithSemester = new Set(
    list
      .filter((period) => String(period?.semester || "").trim())
      .map((period) => period.academicYear),
  );
  const seen = new Set();

  return list.filter((period) => {
    const academicYear = String(period?.academicYear || "").trim();
    if (!academicYear) return false;
    const semester = String(period?.semester || "").trim();
    const key = `${academicYear}|${semester}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (semester) return true;
    if (!yearsWithSemester.has(academicYear)) return true;
    return (
      String(selected?.academicYear || "").trim() === academicYear &&
      !String(selected?.semester || "").trim()
    );
  });
}

export function getAcademicYearOptions(activeAcademicYear, range = 2) {
  const activeStart = Number(String(activeAcademicYear || "").slice(0, 4));
  const currentYear = new Date().getFullYear();
  const center = Number.isInteger(activeStart) ? activeStart : currentYear;

  return Array.from({ length: range * 2 + 1 }, (_, index) => {
    const start = center - range + index;
    return `${start}-${start + 1}`;
  });
}
