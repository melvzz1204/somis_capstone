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

// Current = the active period, Archived = earlier periods, Upcoming = later
// periods (disabled in the dashboard selectors).
export function getPeriodState(period, activePeriod) {
  if (!period?.academicYear || !activePeriod?.academicYear) return "unknown";
  const comparison = compareAcademicPeriods(period, activePeriod);
  if (comparison === 0) return "current";
  return comparison < 0 ? "archived" : "upcoming";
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

export function getAcademicYearOptions(activeAcademicYear, range = 2) {
  const activeStart = Number(String(activeAcademicYear || "").slice(0, 4));
  const currentYear = new Date().getFullYear();
  const center = Number.isInteger(activeStart) ? activeStart : currentYear;

  return Array.from({ length: range * 2 + 1 }, (_, index) => {
    const start = center - range + index;
    return `${start}-${start + 1}`;
  });
}
