import {
  useCallback,
  useState,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
} from "react";
import { Html5Qrcode } from "html5-qrcode";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileImage,
  GraduationCap,
  LoaderCircle,
  Mail,
  Phone,
  QrCode,
  UploadCloud,
  UserCircle,
  X,
} from "lucide-react";
import API from "../../api/axios";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import {
  YEAR_LEVEL_OPTIONS,
  applySectionPrefix,
  formatSectionInput,
  getSectionPrefix,
  normalizeSection,
} from "../../util/academicSection";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import { useActivePeriodSync } from "../../util/useActivePeriodSync";
import PeriodSelector, { ArchivedPeriodNote } from "./PeriodSelector";
import {
  getPeriodState,
  isPeriodReadOnly,
} from "../../util/academicPeriod";
import {
  formatCountdown,
  getEventLifecycle,
  lifecycleStyles,
} from "../../util/eventLifecycle";
import {
  getAttendanceScanCount,
  getCreatedAttendanceCheckpoints,
  groupAttendanceCheckpointsByDay,
} from "../../util/eventAttendance";

// Sub-components
import LogoutButton from "../logoutButton";
import MobileTabBar from "../mobileTabBar";
import NavCountBadge from "../navCountBadge";
import StudentPaymentTracker from "./StudentPaymentTracker";
import DueDateNotice from "./dueDateNotice";
import StudentAttendanceFinesModal from "./studentAttendanceFinesModal";
import StudentAttendanceTable from "./studentAttendanceTable";
import StudentEventAttendanceModal from "./studentEventAttendanceModal";
import { useUnreadMeetings } from "../../util/useUnreadMeetings";
import {
  paymentCoversFee,
} from "../../util/paymentAllocations";
import DigitalClearance from "./DigitalClearance";
import MeetingList from "./meetingList";
import MemberAvatar from "./memberAvatar";
import { getClearanceSummary } from "../../util/clearanceStatus";
import {
  CONTACT_NUMBER_ERROR,
  CONTACT_NUMBER_LENGTH,
  isValidContactNumber,
  sanitizeContactNumber,
} from "../../util/contactNumber";
import {
  formatAcademicPeriod,
  getEffectiveAcademicPeriod,
} from "../../util/academicPeriod";

// Helper Date Formatter
const formatDate = (dateString) => {
  if (!dateString) return "N/A";
  const cleanDateStr = dateString.split("T")[0];
  const [year, month, day] = cleanDateStr.split("-");
  if (!year || !month || !day) return dateString;

  const dateObj = new Date(Number(year), Number(month) - 1, Number(day));
  return dateObj.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

// The Member Portal must only ever show adviser-approved dues. The API filters
// these already, but keep a defensive client-side guard so a stale or
// org-scoped response can never leak a pending collection into a member's
// payable list.
const getVisibleMemberFees = (feeList) =>
  (Array.isArray(feeList) ? feeList : []).filter(
    (fee) => !fee?.approvalStatus || fee.approvalStatus === "approved",
  );

// Helper: checks whether two datetimes fall on the same calendar day.
const isSameCalendarDay = (startDateTime, endDateTime) => {
  const start = new Date(startDateTime);
  const end = new Date(endDateTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return true;
  }
  return (
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate()
  );
};

// Helper: event date span. Same-day events render a single date (with the
// start time when requested); multi-day events render a range like
// "Sep 5 – Sep 10, 2026".
const formatEventDateSpan = (
  startDateTime,
  endDateTime,
  { includeTime = false } = {},
) => {
  if (!startDateTime) return "N/A";
  const start = new Date(startDateTime);
  if (Number.isNaN(start.getTime())) return "N/A";

  if (!endDateTime || isSameCalendarDay(startDateTime, endDateTime)) {
    return includeTime
      ? start.toLocaleString("en-PH", {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : start.toLocaleDateString("en-PH", { dateStyle: "medium" });
  }

  const end = new Date(endDateTime);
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

// Helper: full event schedule for the details modal. Same-day events keep a
// single date with both times; multi-day events repeat the date on both ends.
const formatEventSchedule = (startDateTime, endDateTime) => {
  if (!startDateTime) return "N/A";
  const start = new Date(startDateTime);
  if (Number.isNaN(start.getTime())) return "N/A";

  const startText = start.toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  if (!endDateTime) return startText;

  const end = new Date(endDateTime);
  if (isSameCalendarDay(startDateTime, endDateTime)) {
    return `${startText} - ${end.toLocaleTimeString("en-PH", {
      hour: "numeric",
      minute: "2-digit",
    })}`;
  }
  return `${startText} - ${end.toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  })}`;
};

// --- INLINE SVG ICON COMPONENTS (With Sizing Guarantees) ---
const LayoutDashboardIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
    />
  </svg>
);

const UserGroupIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
    />
  </svg>
);

const CalendarIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
    />
  </svg>
);

const MeetingIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
    />
  </svg>
);

const CreditCardIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M3 10h18M7 15h1m4 0h1m-7 4h12a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
    />
  </svg>
);

const CheckCircleIcon = ({ className = "" }) => (
  <svg
    className={`w-4 h-4 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const ShieldCheckIcon = ({ className = "" }) => (
  <svg
    className={`w-5 h-5 ${className}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  </svg>
);

const getRootBackendUrl = () => {
  try {
    const rawUrl = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";
    return new URL(rawUrl).origin;
  } catch {
    return "http://localhost:5000";
  }
};

const BACKEND_URL = getRootBackendUrl();

const getAvatarSrc = (avatarPath) => {
  if (!avatarPath) return null;
  if (
    avatarPath.startsWith("http") ||
    avatarPath.startsWith("blob:") ||
    avatarPath.startsWith("data:")
  ) {
    return avatarPath;
  }
  return `${BACKEND_URL}${avatarPath}`;
};

// Officer hierarchy: Dean -> Adviser -> President -> remaining officers.
const OFFICER_ROLE_RANK = [
  "Department Dean",
  "Faculty Adviser",
  "President",
  "Vice-President",
  "Secretary",
  "Treasurer",
  "Auditor",
  "Business Manager",
  "P.I.O",
  "Sgt. & Arms",
  "Muse",
  "Escort",
];

const getOfficerRoleRank = (role) => {
  const normalized = role?.trim().toLowerCase();
  const index = OFFICER_ROLE_RANK.findIndex(
    (rankedRole) => rankedRole.toLowerCase() === normalized,
  );
  return index === -1 ? OFFICER_ROLE_RANK.length : index;
};

const sortOfficersByRole = (officers) =>
  [...officers].sort((a, b) => {
    const rankA = getOfficerRoleRank(a.role);
    const rankB = getOfficerRoleRank(b.role);
    if (rankA !== rankB) return rankA - rankB;
    return (a.name || "").localeCompare(b.name || "");
  });

function AccountPanel({
  form,
  setForm,
  avatar,
  setAvatar,
  setFile,
  file,
  message,
  error,
  isSaving,
  onSave,
  academicLocked = false,
  academicLockReason = "",
  sectionOptions = [],
  programOptions = [],
  organization = null,
}) {
  const [colleges, setColleges] = useState([]);
  const [programsLoading, setProgramsLoading] = useState(true);
  const [programsError, setProgramsError] = useState("");

  useEffect(() => {
    let active = true;
    API.get("/colleges")
      .then((data) => {
        if (!active) return;
        setColleges(Array.isArray(data) ? data : []);
        setProgramsError("");
      })
      .catch(() => {
        if (active) {
          setProgramsError("Could not load the program list.");
        }
      })
      .finally(() => {
        if (active) setProgramsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const organizationCollegeKey = String(organization?.college || "")
    .trim()
    .toLowerCase();
  const matchingCollege = useMemo(
    () =>
      colleges.find(
        (college) =>
          String(college.code || "").toLowerCase() === organizationCollegeKey ||
          String(college.name || "").toLowerCase() === organizationCollegeKey,
      ) || null,
    [colleges, organizationCollegeKey],
  );
  const classProgram =
    organization?.organizationType === "class"
      ? String(organization.program || "").trim()
      : "";
  const rosterPrograms = useMemo(
    () =>
      [...new Set(
        (Array.isArray(programOptions) ? programOptions : [])
          .map((program) => String(program || "").trim())
          .filter(Boolean),
      )].sort((a, b) => a.localeCompare(b)),
    [programOptions],
  );
  const collegePrograms = useMemo(
    () =>
      (matchingCollege?.programs || [])
        .map((program) => String(program.name || "").trim())
        .filter(Boolean),
    [matchingCollege],
  );
  const availablePrograms = useMemo(() => {
    // The college catalog is the official list for parent and suborganizations.
    // Class organizations use their own program, and the roster is only a
    // fallback when the organization's college cannot be matched.
    const source = classProgram
      ? [classProgram]
      : matchingCollege
        ? collegePrograms
        : rosterPrograms;
    const combined = [...source];
    const seen = new Set(
      combined.map((program) => String(program).toLowerCase()),
    );
    const current = String(form.program || "").trim();
    if (current && !seen.has(current.toLowerCase())) {
      combined.push(current);
    }

    const unique = [];
    const keys = new Set();
    combined.forEach((program) => {
      const label = String(program || "").trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (keys.has(key)) return;
      keys.add(key);
      unique.push(label);
    });
    return unique.sort((a, b) => a.localeCompare(b));
  }, [
    classProgram,
    matchingCollege,
    collegePrograms,
    rosterPrograms,
    form.program,
  ]);
  const programSourceLabel = classProgram
    ? "Program for this class organization."
    : matchingCollege
      ? "Programs offered by your organization's college."
      : rosterPrograms.length
        ? "Programs currently in your organization."
        : "Type your program.";

  const sectionPrefix = getSectionPrefix(form.program, form.yearLevel);
  const sectionSuggestions = useMemo(() => {
    const all = (Array.isArray(sectionOptions) ? sectionOptions : [])
      .map((section) => String(section || "").trim())
      .filter(Boolean);
    if (!sectionPrefix) return all;
    const filtered = all.filter((section) =>
      section.toUpperCase().startsWith(sectionPrefix.toUpperCase()),
    );
    return filtered.length ? filtered : all;
  }, [sectionOptions, sectionPrefix]);

  const useProgramSelect =
    !programsLoading &&
    !programsError &&
    (availablePrograms.length > 1 ||
      Boolean(classProgram) ||
      Boolean(matchingCollege));

  const handleProgramChange = (event) => {
    const program = event.target.value;
    const prefix = getSectionPrefix(program, form.yearLevel);
    setForm({
      ...form,
      program,
      section: prefix ? applySectionPrefix(form.section, prefix) : form.section,
    });
  };

  const handleYearLevelChange = (event) => {
    const yearLevel = event.target.value;
    const prefix = getSectionPrefix(form.program, yearLevel);
    setForm({
      ...form,
      yearLevel,
      section: prefix ? applySectionPrefix(form.section, prefix) : form.section,
    });
  };

  const fieldClass =
    "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500";

  return (
    <form
      onSubmit={onSave}
      className="max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="border-b border-[#D4AF37]/30 bg-[#FFF8E1] px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#4A0E17] text-[#F3D27A]">
              <UserCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#7A610D]">
                Account settings
              </p>
              <h2 className="text-lg font-extrabold leading-tight text-[#4A0E17]">
                Your student account
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Keep your personal and academic details up to date.
              </p>
            </div>
          </div>
          <span className="rounded-full border border-[#D4AF37]/50 bg-white px-3 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#7A610D]">
            Student
          </span>
        </div>
      </div>

      <div className="space-y-5 p-5">
        <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:flex-row sm:items-center">
          <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#4A0E17] text-3xl font-bold text-[#D4AF37] ring-4 ring-white shadow-sm">
            {avatar ? (
              <img
                src={getAvatarSrc(avatar)}
                alt="Profile avatar"
                className="h-full w-full object-cover"
              />
            ) : (
              (form.name || "?").charAt(0).toUpperCase() || (
                <UserCircle className="h-12 w-12" />
              )
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-extrabold text-slate-800">
              {form.name || "Student"}
            </p>
            <p className="truncate text-xs font-semibold text-slate-500">
              {form.email || "No email yet"}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#4A0E17]/25 bg-white px-3 py-1.5 text-[11px] font-extrabold text-[#4A0E17] transition hover:bg-[#4A0E17]/5">
                <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                Choose avatar
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    if (selected) {
                      setFile(selected);
                      setAvatar(URL.createObjectURL(selected));
                    }
                  }}
                />
              </label>
              {file && (
                <span className="truncate text-[10px] font-semibold text-slate-500">
                  {file.name}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">
              PNG or JPG. A clear photo helps your organization identify you.
            </p>
          </div>
        </section>

        <section>
          <div className="mb-2 flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#4A0E17]/5 text-[#4A0E17]">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Personal details
            </h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-bold text-slate-700">
              Full name
              <input
                value={form.name || ""}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={fieldClass}
                required
              />
            </label>
            <label className="text-sm font-bold text-slate-700">
              Email address
              <input
                type="email"
                value={form.email || ""}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={fieldClass}
                required
              />
            </label>
            <label className="text-sm font-bold text-slate-700 sm:col-span-2">
              Contact number
              <div className="relative">
                <Phone
                  className="pointer-events-none absolute left-3 top-1/2 mt-0.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{11}"
                  minLength={CONTACT_NUMBER_LENGTH}
                  maxLength={CONTACT_NUMBER_LENGTH}
                  autoComplete="tel"
                  placeholder="09XX XXX XXXX"
                  title={CONTACT_NUMBER_ERROR}
                  value={form.contactNumber}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      contactNumber: sanitizeContactNumber(e.target.value),
                    })
                  }
                  onPaste={(e) => {
                    e.preventDefault();
                    setForm({
                      ...form,
                      contactNumber: sanitizeContactNumber(
                        e.clipboardData?.getData("text") ?? "",
                      ),
                    });
                  }}
                  className={`${fieldClass} pl-9`}
                />
              </div>
              <span className="mt-1 block text-xs font-normal text-slate-500">
                Numbers only, exactly 11 digits.
              </span>
            </label>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#4A0E17]/5 text-[#4A0E17]">
                <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Academic details
                </h3>
                <p className="text-[10px] text-slate-400">
                  Used for dues, meetings, and clearance targeting.
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${
                academicLocked
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
              }`}
            >
              {academicLocked ? "Locked" : "Editable"}
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-bold text-slate-700 sm:col-span-2">
              Program / Course
              {useProgramSelect ? (
                <select
                  value={form.program || ""}
                  onChange={handleProgramChange}
                  disabled={academicLocked}
                  className={fieldClass}
                  required
                >
                  <option value="" disabled>
                    Select program
                  </option>
                  {availablePrograms.map((program) => (
                    <option key={program} value={program}>
                      {program}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form.program || ""}
                  onChange={(e) =>
                    setForm({ ...form, program: e.target.value })
                  }
                  placeholder={
                    programsLoading
                      ? "Loading programs..."
                      : "BS Information Technology"
                  }
                  disabled={academicLocked}
                  className={fieldClass}
                  required
                />
              )}
              {!programsLoading && (
                <span className="mt-1 block text-[10px] font-semibold text-slate-400">
                  {programSourceLabel}
                </span>
              )}
              {programsError && (
                <span className="mt-1 block text-[10px] font-semibold text-amber-700">
                  {programsError} You can type the program instead.
                </span>
              )}
            </label>

            <label className="text-sm font-bold text-slate-700">
              Year Level
              <select
                value={form.yearLevel || ""}
                onChange={handleYearLevelChange}
                disabled={academicLocked}
                className={fieldClass}
                required
              >
                <option value="" disabled>
                  Select year level
                </option>
                {YEAR_LEVEL_OPTIONS.map((yearLevel) => (
                  <option key={yearLevel} value={yearLevel}>
                    {yearLevel}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm font-bold text-slate-700">
              Section
              <input
                value={form.section || ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    section: formatSectionInput(e.target.value),
                  })
                }
                list="student-account-section-options"
                placeholder={sectionPrefix ? `${sectionPrefix}A` : "BSIT-3A"}
                maxLength={50}
                disabled={academicLocked}
                className={fieldClass}
                required
              />
              <datalist id="student-account-section-options">
                {sectionSuggestions.map((section) => (
                  <option key={section} value={section} />
                ))}
              </datalist>
            </label>
          </div>

          {academicLocked ? (
            <p className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {academicLockReason === "dues_collection"
                  ? "Academic editing is locked because your organization already has an approved dues collection. Ask your adviser to unlock your account first."
                  : "Academic editing is locked because you already have attendance or dues payment records. Ask your adviser to unlock your account first."}
              </span>
            </p>
          ) : (
            <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                These details are shared with your organization roster and used
                for dues, meetings, and clearance targeting.
              </span>
            </p>
          )}
        </section>
      </div>

      {(error || message) && (
        <div className="space-y-2 px-5 pb-4">
          {error && (
            <p className="rounded-lg bg-rose-50 p-3 text-sm font-semibold text-rose-700">
              {error}
            </p>
          )}
          {message && (
            <p className="rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">
              {message}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[10px] leading-relaxed text-slate-500">
          Saving updates your account and the organization roster.
        </p>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#4A0E17] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#601520] disabled:opacity-50"
        >
          {isSaving && (
            <LoaderCircle
              className="h-4 w-4 animate-spin"
              aria-hidden="true"
            />
          )}
          {isSaving ? "Saving..." : "Save account changes"}
        </button>
      </div>
    </form>
  );
}

export default function StudentDashboard({ user: propsUser }) {
  const currentUser =
    propsUser || JSON.parse(localStorage.getItem("user") || "null");
  const userName = currentUser?.name || "Student";
  const upperName = userName.toUpperCase();
  const userEmail = currentUser?.email || "No email registered";
  const [accountForm, setAccountForm] = useState({
    name: currentUser?.name || "",
    email: currentUser?.email || "",
    contactNumber: "",
    program: "",
    section: "",
    yearLevel: "",
  });
  const [accountAvatar, setAccountAvatar] = useState(
    currentUser?.avatar || null,
  );
  const [accountFile, setAccountFile] = useState(null);
  const [accountMessage, setAccountMessage] = useState("");
  const [accountError, setAccountError] = useState("");
  const [isSavingAccount, setIsSavingAccount] = useState(false);

  const [activeTab, setActiveTab] = useState("overview");
  const { unreadCount: unreadMeetingCount, markAllViewed } =
    useUnreadMeetings();

  const selectTab = (tab) => {
    const pendingVerification =
      studentProfile?.verification?.status === "Pending";
    if (
      pendingVerification &&
      !["overview", "orgs"].includes(tab)
    ) {
      return;
    }
    setActiveTab(tab);
    if (tab === "meetings") markAllViewed();
  };
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [organization, setOrganization] = useState(null);
  const [activeAcademicPeriod, setActiveAcademicPeriod] = useState(() =>
    getEffectiveAcademicPeriod(null),
  );
  const [membership, setMembership] = useState(null);
  const [roster, setRoster] = useState([]);
  const [studentProfile, setStudentProfile] = useState(null);
  const accountSectionOptions = useMemo(() => {
    const sections = (Array.isArray(roster) ? roster : [])
      .map((row) => String(row.section || "").trim())
      .filter(Boolean);
    return [...new Set(sections)].sort((a, b) => a.localeCompare(b));
  }, [roster]);
  const accountProgramOptions = useMemo(() => {
    const programs = (Array.isArray(roster) ? roster : [])
      .map((row) => String(row.program || "").trim())
      .filter(Boolean);
    return [...new Set(programs)].sort((a, b) => a.localeCompare(b));
  }, [roster]);
  const [dismissedVerificationStatus, setDismissedVerificationStatus] =
    useState("");
  const [verificationIdDocument, setVerificationIdDocument] = useState(null);
  const [verificationCorDocument, setVerificationCorDocument] = useState(null);
  const [verificationError, setVerificationError] = useState("");
  const [verificationMessage, setVerificationMessage] = useState("");
  const [isResubmittingVerification, setIsResubmittingVerification] =
    useState(false);
  const [fees, setFees] = useState([]);
  const [attendanceFines, setAttendanceFines] = useState([]);
  const [attendanceFineTotal, setAttendanceFineTotal] = useState(0);
  const [attendanceFineError, setAttendanceFineError] = useState("");
  const [feeError, setFeeError] = useState("");
  const [clearanceFees, setClearanceFees] = useState([]);
  const [clearanceFeeError, setClearanceFeeError] = useState("");
  const [payments, setPayments] = useState([]);
  const [paymentLoadError, setPaymentLoadError] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [receiptMetadata, setReceiptMetadata] = useState(null);
  const [receiptPreview, setReceiptPreview] = useState("");
  const [receiptFileName, setReceiptFileName] = useState("");
  const [isParsingReceipt, setIsParsingReceipt] = useState(false);
  const [receiptProgress, setReceiptProgress] = useState(0);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("GCASH");
  const [selectedFee, setSelectedFee] = useState(null);
  const [bulkPaymentGroup, setBulkPaymentGroup] = useState(null);
  const [bulkSelectedFeeIds, setBulkSelectedFeeIds] = useState([]);
  const [bulkReferenceNumber, setBulkReferenceNumber] = useState("");
  const [bulkReceiptMetadata, setBulkReceiptMetadata] = useState(null);
  const [bulkReceiptPreview, setBulkReceiptPreview] = useState("");
  const [bulkReceiptFileName, setBulkReceiptFileName] = useState("");
  const [bulkIsParsingReceipt, setBulkIsParsingReceipt] = useState(false);
  const [bulkReceiptProgress, setBulkReceiptProgress] = useState(0);
  const [bulkIsSubmitting, setBulkIsSubmitting] = useState(false);
  const [bulkPaymentError, setBulkPaymentError] = useState("");
  const bulkReceiptInputRef = useRef(null);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [isAttendanceFinesOpen, setIsAttendanceFinesOpen] = useState(false);
  const [showDues, setShowDues] = useState(false);
  const [attendanceSummary, setAttendanceSummary] = useState(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [upcomingEvents, setUpcomingEvents] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [eventView, setEventView] = useState("active");
  const [eventError, setEventError] = useState("");
  const [attendance, setAttendance] = useState([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [scanning, setScanning] = useState(false);
  const [joiningEventId, setJoiningEventId] = useState("");
  const scannerRef = useRef(null);
  const scanHandledRef = useRef(false);
  const [announcements, setAnnouncements] = useState([]);
  const [announcementError, setAnnouncementError] = useState("");
  const [now, setNow] = useState(() => new Date().getTime());

  const handlePaymentChange = useCallback((updatedPayment) => {
    if (!updatedPayment?._id) return;

    setPayments((current) => {
      const paymentExists = current.some(
        (payment) => String(payment._id) === String(updatedPayment._id),
      );

      if (!paymentExists) return [updatedPayment, ...current];
      return current.map((payment) =>
        String(payment._id) === String(updatedPayment._id)
          ? updatedPayment
          : payment,
      );
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date().getTime()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // An adviser may extend a dues deadline while the student has this dashboard
  // open. Refresh fees/payments quietly on focus and periodically so the new
  // due date and the re-enabled Pay button appear without a manual reload.
  useEffect(() => {
    let mounted = true;
    const refreshFees = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const cacheBust = {
          params: { memberView: "true", _: Date.now() },
        };
        const [feeResult, paymentResult, clearanceFeeResult] =
          await Promise.allSettled([
            API.get("/fees", cacheBust),
            API.get("/payments/mine", cacheBust),
            // Clearance is derived from approved flagged collections, so it
            // must refresh with dues or an adviser approval would not appear
            // until the student reloads the dashboard.
            API.get("/fees/clearance", cacheBust),
          ]);
        if (!mounted) return;
        if (feeResult.status === "fulfilled") {
          setFees(getVisibleMemberFees(feeResult.value.data));
        }
        if (paymentResult.status === "fulfilled") {
          setPayments(paymentResult.value.data || []);
        }
        if (clearanceFeeResult.status === "fulfilled") {
          setClearanceFees(clearanceFeeResult.value.data || []);
          setClearanceFeeError("");
        }
      } catch {
        // Keep the existing list if a background refresh fails.
      }
    };
    window.addEventListener("focus", refreshFees);
    document.addEventListener("visibilitychange", refreshFees);
    const interval = window.setInterval(refreshFees, 30_000);
    return () => {
      mounted = false;
      window.removeEventListener("focus", refreshFees);
      document.removeEventListener("visibilitychange", refreshFees);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const request = window.setTimeout(async () => {
      setIsLoading(true);
      setLoadError("");
      setFees([]);
      setClearanceFees([]);
      setPayments([]);
      setUpcomingEvents([]);
      setMeetings([]);
      setAttendance([]);
      setAnnouncements([]);

      try {
        const [data, period] = await Promise.all([
          API.get("/orgmembers/mine"),
          API.get("/organizations/academic-period"),
        ]);
        setActiveAcademicPeriod(period || getEffectiveAcademicPeriod(null));
        setOrganization(data.organization || null);
        setMembership(data.membership || null);
        setRoster(data.roster || []);
        setStudentProfile(data.studentProfile || null);
        setAccountForm({
          name: data.user?.name || currentUser?.name || "",
          email: data.user?.email || currentUser?.email || "",
          contactNumber: data.studentProfile?.contactNumber || "",
          program: data.studentProfile?.program || "",
          section: data.studentProfile?.section || "",
          yearLevel: data.studentProfile?.yearLevel || "",
        });
        setAccountAvatar(data.user?.avatar || currentUser?.avatar || null);
        if (data.user) {
          localStorage.setItem("user", JSON.stringify(data.user));
        }

        if (data.organization?._id) {
          const [
            feeResult,
            clearanceFeeResult,
            paymentResult,
            eventResult,
            meetingResult,
            announcementResult,
            attendanceResult,
            finesResult,
          ] = await Promise.allSettled([
            API.get("/fees", { params: { memberView: "true" } }),
            API.get("/fees/clearance"),
            API.get("/payments/mine"),
            API.get("/events"),
            API.get("/meetings"),
            API.get("/announcements"),
            API.get("/events/attendance/mine"),
            API.get("/events/attendance/fines/mine", {
              params: { includeWaived: "true" },
            }),
          ]);

          if (feeResult.status === "fulfilled") {
            setFees(getVisibleMemberFees(feeResult.value.data));
            setFeeError("");
          } else {
            console.error(
              "Error fetching organization fees:",
              feeResult.reason,
            );
            setFees([]);
            setFeeError(
              feeResult.reason.message || "Unable to load organization fees.",
            );
          }

          if (clearanceFeeResult.status === "fulfilled") {
            setClearanceFees(clearanceFeeResult.value.data || []);
            setClearanceFeeError("");
          } else {
            console.error(
              "Error fetching clearance fee records:",
              clearanceFeeResult.reason,
            );
            setClearanceFees([]);
            setClearanceFeeError(
              clearanceFeeResult.reason.message ||
                "Unable to load historical clearance fees.",
            );
          }

          if (paymentResult.status === "fulfilled") {
            setPayments(paymentResult.value.data || []);
            setPaymentLoadError("");
          } else {
            console.error(
              "Error fetching student payments:",
              paymentResult.reason,
            );
            setPayments([]);
            setPaymentLoadError(
              paymentResult.reason.message || "Unable to load your payments.",
            );
          }

          if (eventResult.status === "fulfilled") {
            setUpcomingEvents(eventResult.value.data || []);
            setEventError("");
          } else {
            console.error(
              "Error fetching organization events:",
              eventResult.reason,
            );
            setUpcomingEvents([]);
            setEventError(
              eventResult.reason.message ||
                "Unable to load organization events.",
            );
          }

          if (meetingResult.status === "fulfilled") {
            setMeetings(meetingResult.value.data || []);
          } else {
            setMeetings([]);
          }

          if (announcementResult.status === "fulfilled") {
            setAnnouncements(announcementResult.value.data || []);
            setAnnouncementError("");
          } else {
            console.error(
              "Error fetching organization announcements:",
              announcementResult.reason,
            );
            setAnnouncements([]);
            setAnnouncementError(
              announcementResult.reason.message ||
                "Unable to load organization announcements.",
            );
          }

          if (attendanceResult.status === "fulfilled") {
            setAttendance(attendanceResult.value.data || []);
          } else {
            setAttendance([]);
          }

          if (finesResult.status === "fulfilled") {
            setAttendanceFines(finesResult.value.data || []);
            setAttendanceFineTotal(Number(finesResult.value.total || 0));
            setAttendanceFineError("");
          } else {
            setAttendanceFines([]);
            setAttendanceFineTotal(0);
            setAttendanceFineError(
              finesResult.reason?.message ||
                "Unable to load attendance fines.",
            );
          }
        } else {
          setAttendanceFines([]);
          setAttendanceFineTotal(0);
          setAttendanceFineError("");
          setFees([]);
          setClearanceFees([]);
          setPayments([]);
          setUpcomingEvents([]);
          setMeetings([]);
          setAttendance([]);
          setAnnouncements([]);
          setFeeError("");
          setClearanceFeeError("");
          setPaymentLoadError("");
          setPaymentError("");
          setEventError("");
          setAnnouncementError("");
        }
      } catch (err) {
        console.error("Error fetching student organization data:", err);
        setLoadError(err.message || "Unable to load organization details.");
      } finally {
        setIsLoading(false);
      }
    }, 0);

    return () => window.clearTimeout(request);
  }, [currentUser?._id]);

  const refreshStudentData = useCallback(async () => {
    const [
      feeResult,
      clearanceFeeResult,
      paymentResult,
      eventResult,
      meetingResult,
      announcementResult,
      finesResult,
    ] = await Promise.allSettled([
      API.get("/fees", { params: { memberView: "true" } }),
      API.get("/fees/clearance", { params: { _: Date.now() } }),
      API.get("/payments/mine"),
      API.get("/events"),
      API.get("/meetings"),
      API.get("/announcements"),
      API.get("/events/attendance/fines/mine", {
        params: { includeWaived: "true" },
      }),
    ]);

    if (feeResult.status === "fulfilled") {
      setFees(getVisibleMemberFees(feeResult.value.data));
    }
    if (clearanceFeeResult.status === "fulfilled") {
      setClearanceFees(clearanceFeeResult.value.data || []);
      setClearanceFeeError("");
    }
    if (paymentResult.status === "fulfilled") {
      setPayments(paymentResult.value.data || []);
    }
    if (eventResult.status === "fulfilled") {
      setUpcomingEvents(eventResult.value.data || []);
    }
    if (meetingResult.status === "fulfilled") {
      setMeetings(meetingResult.value.data || []);
    }
    if (announcementResult.status === "fulfilled") {
      setAnnouncements(announcementResult.value.data || []);
    }
    if (finesResult.status === "fulfilled") {
      setAttendanceFines(finesResult.value.data || []);
      setAttendanceFineTotal(Number(finesResult.value.total || 0));
      setAttendanceFineError("");
    } else {
      setAttendanceFineError(
        finesResult.reason?.message || "Unable to load attendance fines.",
      );
    }
  }, []);

  const refreshAttendanceFines = useCallback(async () => {
    const [finesResult, paymentResult] = await Promise.allSettled([
      API.get("/events/attendance/fines/mine", {
        params: { includeWaived: "true" },
      }),
      API.get("/payments/mine"),
    ]);
    if (finesResult.status === "fulfilled") {
      setAttendanceFines(finesResult.value.data || []);
      setAttendanceFineTotal(Number(finesResult.value.total || 0));
      setAttendanceFineError("");
    } else {
      setAttendanceFineError(
        finesResult.reason?.message || "Unable to load attendance fines.",
      );
    }
    if (paymentResult.status === "fulfilled") {
      setPayments(paymentResult.value.data || []);
    }
  }, []);

  useRealtimeRefresh(
    ["events", "meetings", "fees", "payments", "announcements"],
    refreshStudentData,
  );

  // Adviser approval or rejection changes the student's membership state, so
  // refresh the profile without waiting for a page reload.
  const refreshVerificationState = useCallback(async () => {
    try {
      const data = await API.get("/orgmembers/mine");
      setStudentProfile(data?.studentProfile || null);
      setMembership(data?.membership || null);
    } catch {
      // Keep the last known verification state when the refresh fails.
    }
  }, []);

  useRealtimeRefresh(["auth", "orgmembers"], refreshVerificationState);

  // OVPSAS changing the academic year must refresh this dashboard live too.
  const refreshAcademicPeriod = useCallback(async () => {
    try {
      const period = await API.get("/organizations/academic-period");
      setActiveAcademicPeriod(period || getEffectiveAcademicPeriod(null));
    } catch {
      // Keep the last known period.
    }
  }, []);

  useRealtimeRefresh(["organizations"], refreshAcademicPeriod);

  const [historyPeriod, setHistoryPeriod] = useState(() =>
    getEffectiveAcademicPeriod(null),
  );
  const { periods: academicPeriods } = useAcademicPeriods();
  const historyPeriodState = getPeriodState(
    historyPeriod,
    activeAcademicPeriod,
  );
  const isHistoryReadOnly = isPeriodReadOnly(
    historyPeriod,
    activeAcademicPeriod,
  );
  useActivePeriodSync(activeAcademicPeriod, (period) => {
    setHistoryPeriod((current) =>
      current.academicYear === period.academicYear &&
      current.semester === period.semester
        ? current
        : {
            academicYear: period.academicYear,
            semester: period.semester || "",
          },
    );
  });

  const loadHistoryPeriod = async (period) => {
    setHistoryPeriod(period);
    try {
      const [feeResponse, clearanceResponse] = await Promise.all([
        API.get("/fees", {
          params: {
            memberView: "true",
            academicYear: period.academicYear,
            semester: period.semester,
          },
        }),
        API.get("/fees/clearance", {
          params: { academicYear: period.academicYear },
        }),
      ]);
      setFees(getVisibleMemberFees(feeResponse.data));
      setClearanceFees(clearanceResponse.data || []);
      setClearanceFeeError("");
    } catch {
      // Keep the current lists when a historical fetch fails.
    }
  };

  const submitAttendanceCode = async (code) => {
    if (!String(code || "").trim() || scanning) return;
    setScanning(true);
    setScanError("");
    setScanMessage("");
    try {
      const response = await API.post("/events/attendance/scan", { code });
      const record = response.data;
      if (record) {
        setAttendance((current) => {
          const eventId = record.event?._id || record.event;
          const existing = current.find(
            (item) => (item.event?._id || item.event) === eventId,
          );
          return existing
            ? current.map((item) =>
                (item.event?._id || item.event) === eventId
                  ? { ...item, ...record }
                  : item,
              )
            : [record, ...current];
        });
      }
      setScanMessage(response.message || "Attendance updated successfully.");
    } catch (error) {
      setScanError(
        error.response?.data?.message ||
          error.message ||
          "Unable to process this attendance QR.",
      );
      scanHandledRef.current = false;
    } finally {
      setScanning(false);
    }
  };

  const submitScannedAttendance = useEffectEvent((code) => {
    submitAttendanceCode(code);
  });

  useEffect(() => {
    if (!scannerOpen) return undefined;
    let active = true;
    scanHandledRef.current = false;

    const disposeScanner = async (scanner) => {
      if (!scanner) return;
      try {
        if (scanner.isScanning) await scanner.stop();
      } catch {
        // The scanner may already be stopping or stopped.
      }
      try {
        await scanner.clear();
      } catch {
        // clear() throws synchronously if startup or shutdown is still active.
      }
    };

    const startScanner = async () => {
      try {
        const scanner = new Html5Qrcode("attendance-qr-reader");
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          async (decodedText) => {
            if (!active || scanHandledRef.current) return;
            scanHandledRef.current = true;
            try {
              if (scanner.isScanning) await scanner.stop();
            } catch {
              // The camera may already be stopped after a successful read.
            }
            submitScannedAttendance(decodedText);
          },
          () => {},
        );
        if (!active) await disposeScanner(scanner);
      } catch (error) {
        if (active) {
          setScanError(
            error?.message ||
              "Camera access is unavailable. Paste the QR payload below.",
          );
        }
      }
    };

    void startScanner();
    return () => {
      active = false;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      void disposeScanner(scanner);
    };
  }, [scannerOpen]);

  const openScanner = () => {
    setScanError("");
    setScanMessage("");
    setScannerOpen(true);
  };

  const closeScanner = () => {
    setScannerOpen(false);
    setScanError("");
    setScanMessage("");
  };

  const attendanceForEvent = (eventId) =>
    attendance.find(
      (record) => String(record.event?._id || record.event) === String(eventId),
    );

  const joinEvent = async (event) => {
    setJoiningEventId(event._id);
    setEventError("");
    try {
      const response = await API.post(`/events/${event._id}/join`);
      const record = response.data;
      if (record) {
        setAttendance((current) => {
          const existing = current.find(
            (item) => (item.event?._id || item.event) === event._id,
          );
          return existing
            ? current.map((item) =>
                (item.event?._id || item.event) === event._id
                  ? { ...item, ...record }
                  : item,
              )
            : [record, ...current];
        });
      }
    } catch (error) {
      setEventError(
        error.response?.data?.message ||
          error.message ||
          "Unable to join this event.",
      );
    } finally {
      setJoiningEventId("");
    }
  };

  const resetPaymentDialog = () => {
    setSelectedFee(null);
    setPaymentMethod("GCASH");
    setReferenceNumber("");
    setReceiptMetadata(null);
    setReceiptPreview("");
    setReceiptFileName("");
    setReceiptProgress(0);
    setPaymentError("");
  };

  const parseReceipt = async (file) => {
    setPaymentError("");
    setReferenceNumber("");
    setReceiptMetadata(null);
    setReceiptProgress(0);

    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPaymentError("Choose a JPEG, PNG, or WebP GCash receipt image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPaymentError("The receipt image must not exceed 5 MB.");
      return;
    }

    setReceiptFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setReceiptPreview(String(reader.result || ""));
    reader.readAsDataURL(file);

    const formData = new FormData();
    formData.append("receipt", file);
    formData.append("claimedAmount", String(selectedFee.amount));
    formData.append("parseOnly", "true");

    setIsParsingReceipt(true);
    try {
      const response = await API.post("/payments/upload-receipt", formData, {
        onUploadProgress: ({ loaded, total }) => {
          if (total) setReceiptProgress(Math.round((loaded / total) * 100));
        },
      });
      const extractedReference = String(response.referenceNumber || "");
      if (!/^\d{13}$/.test(extractedReference)) {
        throw new Error("A 13-digit reference number was not found.");
      }
      setReferenceNumber(extractedReference);
      setReceiptMetadata(response.data);
      setReceiptProgress(100);
    } catch (error) {
      setPaymentError(
        error.message ||
          "Unable to read a 13-digit reference from this receipt.",
      );
    } finally {
      setIsParsingReceipt(false);
    }
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    const normalizedReference = referenceNumber.replace(/\D/g, "");

    if (paymentMethod === "CASH") {
      setPaymentError(
        "Cash payments are completed in person. Please ask your treasurer to record the payment after you hand over the cash.",
      );
      return;
    }

    if (
      !selectedFee ||
      !receiptMetadata ||
      !/^\d{13}$/.test(normalizedReference)
    ) {
      setPaymentError(
        "Upload a receipt with a readable 13-digit GCash reference number.",
      );
      return;
    }

    setIsSubmittingPayment(true);
    setPaymentError("");

    try {
      const response = await API.post("/payments", {
        feeId: selectedFee._id,
        referenceNumber: normalizedReference,
        receiptImageUrl: receiptMetadata.receiptImageUrl,
        ocrRawText: receiptMetadata.ocrRawText,
        extractedAmount: receiptMetadata.extractedAmount,
      });
      setPayments((current) => [
        response.data,
        ...current.filter((payment) => payment._id !== response.data._id),
      ]);
      resetPaymentDialog();
    } catch (error) {
      setPaymentError(error.message || "Unable to submit the payment.");
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const trackedEvents = upcomingEvents
    .map((event) => ({
      ...event,
      lifecycle: getEventLifecycle(event, now),
    }))
    .sort((first, second) => {
      const statusOrder = { Ongoing: 0, Upcoming: 1, Ended: 2, Cancelled: 3 };
      const statusDifference =
        statusOrder[first.lifecycle.status] -
        statusOrder[second.lifecycle.status];
      if (statusDifference !== 0) return statusDifference;
      return (
        new Date(first.startDateTime).getTime() -
        new Date(second.startDateTime).getTime()
      );
    });

  const activeEvents = trackedEvents.filter(
    (event) => event.lifecycle.status !== "Ended",
  );
  const archivedEvents = trackedEvents
    .filter((event) => event.lifecycle.status === "Ended")
    .sort(
      (first, second) =>
        new Date(second.endDateTime).getTime() -
        new Date(first.endDateTime).getTime(),
    );
  const visibleEvents = eventView === "archive" ? archivedEvents : activeEvents;
  const attendanceRows = attendance
    .map((record) => ({
      record,
      event: trackedEvents.find(
        (event) =>
          String(event._id) === String(record.event?._id || record.event),
      ),
    }))
    .filter(({ event }) => Boolean(event))
    .sort(
      (first, second) =>
        new Date(second.event.startDateTime || 0).getTime() -
        new Date(first.event.startDateTime || 0).getTime(),
    );
  const unpaidAttendanceFines = attendanceFines.filter(
    (fine) => fine.status === "UNPAID",
  );
  const pendingAttendanceFineIds = new Set();
  payments.forEach((payment) => {
    if (payment.status !== "PENDING_MANUAL_REVIEW") return;
    (payment.fineAllocations || []).forEach((allocation) => {
      const fineId = String(allocation?.fine?._id || allocation?.fine || "");
      if (fineId) pendingAttendanceFineIds.add(fineId);
    });
  });
  const activeEventCount = activeEvents.filter((event) =>
    ["Upcoming", "Ongoing"].includes(event.lifecycle.status),
  ).length;
  const handleMeetingViewed = (meetingId) =>
    setMeetings((current) =>
      current.map((meeting) =>
        String(meeting._id) === String(meetingId)
          ? { ...meeting, viewed: true }
          : meeting,
      ),
    );
  const activeFeeCount = fees.filter((fee) => fee.status === "active").length;
  // Member-view fees include the owning organization so a class member paying
  // a parent-organization due sees the parent's GCash/PayMaya details.
  const paymentOrganization =
    selectedFee?.org &&
    typeof selectedFee.org === "object" &&
    selectedFee.org.name
      ? selectedFee.org
      : organization;
  const pendingPaymentCount = payments.filter(
    (payment) => payment.status === "PENDING_MANUAL_REVIEW",
  ).length;
  const activeFeeActivityCount = activeFeeCount + pendingPaymentCount;
  const officerRoster = sortOfficersByRole(
    roster.filter((member) => member.role?.trim().toLowerCase() !== "member"),
  );
  const findOfficerName = (role) =>
    officerRoster.find((officer) => officer.role?.trim().toLowerCase() === role)
      ?.name;
  const parentOrganization =
    organization?.parentOrganization &&
    typeof organization.parentOrganization === "object" &&
    organization.parentOrganization.name
      ? organization.parentOrganization
      : null;
  const deanName =
    findOfficerName("department dean") || parentOrganization?.dean || "";
  const adviserName =
    findOfficerName("faculty adviser") ||
    organization?.adviser ||
    parentOrganization?.adviser ||
    "";
  const presidentName =
    findOfficerName("president") || organization?.president || "";
  const otherOfficers = officerRoster.filter(
    (officer) =>
      !["department dean", "faculty adviser", "president"].includes(
        officer.role?.trim().toLowerCase(),
      ),
  );
  const activeMembershipsCount = organization ? 1 : 0;
  const clearanceSummary = getClearanceSummary(
    organization,
    clearanceFees,
    payments,
    activeAcademicPeriod.academicYear,
    attendanceFines,
  );
  const pendingClearanceCount =
    clearanceSummary.requirements.filter(
      (requirement) => !requirement.isSatisfied,
    ).length + (attendanceFineError ? 1 : 0);

  const clearanceRequirementsPending = clearanceSummary.requirements.filter(
    (requirement) => !requirement.isSatisfied,
  ).length;
  const clearanceStatusCard = clearanceFeeError
    ? { label: "Unavailable", badge: "Try again later", tone: "rose" }
    : clearanceSummary.requirements.length === 0
      ? {
          label: "Not yet available",
          badge: "Pending setup",
          tone: "slate",
        }
      : clearanceSummary.isCleared
        ? {
            label: "Cleared",
            badge: "All requirements met",
            tone: "emerald",
          }
        : {
            label: `${clearanceRequirementsPending} pending`,
            badge: "Incomplete requirements",
            tone: "amber",
          };
  const clearanceToneClasses = {
    slate: {
      text: "text-slate-600",
      badge: "text-slate-700 bg-slate-100 border-slate-200",
    },
    emerald: {
      text: "text-emerald-700",
      badge: "text-emerald-800 bg-emerald-50 border-emerald-200",
    },
    amber: {
      text: "text-amber-700",
      badge: "text-amber-800 bg-amber-50 border-amber-200",
    },
    rose: {
      text: "text-rose-700",
      badge: "text-rose-800 bg-rose-50 border-rose-200",
    },
  };

  const bulkEligibleFees = fees.filter((fee) => {
    if (fee.status !== "active") return false;
    if (fee.approvalStatus && fee.approvalStatus !== "approved") return false;
    if (!(Number(fee.amount) > 0)) return false;
    return !payments.some(
      (payment) =>
        ["PENDING_MANUAL_REVIEW", "VERIFIED"].includes(payment.status) &&
        paymentCoversFee(payment, fee._id),
    );
  });

  const buildBulkGroups = () => {
    const groups = new Map();
    bulkEligibleFees.forEach((fee) => {
      const orgRef =
        fee.org && typeof fee.org === "object" ? fee.org : organization;
      const orgId = String(fee.org?._id || fee.org || organization?._id || "org");
      if (!groups.has(orgId)) {
        groups.set(orgId, {
          id: orgId,
          org: orgRef || organization,
          fees: [],
          total: 0,
        });
      }
      const group = groups.get(orgId);
      group.fees.push(fee);
      group.total += Number(fee.amount || 0);
    });
    return [...groups.values()];
  };
  const bulkPaymentGroups = buildBulkGroups();

  const bulkSelectedFees = bulkPaymentGroup
    ? bulkPaymentGroup.fees.filter((fee) =>
        bulkSelectedFeeIds.includes(String(fee._id)),
      )
    : [];
  const bulkSelectedTotal = bulkSelectedFees.reduce(
    (sum, fee) => sum + Number(fee.amount || 0),
    0,
  );
  const allBulkFeesSelected =
    Boolean(bulkPaymentGroup?.fees?.length) &&
    bulkSelectedFeeIds.length === bulkPaymentGroup.fees.length;
  const someBulkFeesSelected =
    bulkSelectedFeeIds.length > 0 && !allBulkFeesSelected;
  const bulkSelectAllRef = useRef(null);

  useEffect(() => {
    if (bulkSelectAllRef.current) {
      bulkSelectAllRef.current.indeterminate = someBulkFeesSelected;
    }
  }, [someBulkFeesSelected]);

  const resetBulkReceiptFields = () => {
    setBulkReferenceNumber("");
    setBulkReceiptMetadata(null);
    setBulkReceiptPreview("");
    setBulkReceiptFileName("");
    setBulkReceiptProgress(0);
    setBulkPaymentError("");
    if (bulkReceiptInputRef.current) {
      bulkReceiptInputRef.current.value = "";
    }
  };

  const resetBulkPaymentDialog = () => {
    setBulkPaymentGroup(null);
    setBulkSelectedFeeIds([]);
    resetBulkReceiptFields();
    setBulkIsParsingReceipt(false);
    setBulkIsSubmitting(false);
  };

  const openBulkPayment = (group) => {
    resetBulkPaymentDialog();
    setBulkPaymentGroup(group);
    setBulkSelectedFeeIds(group.fees.map((fee) => String(fee._id)));
  };

  const toggleBulkFee = (feeId) => {
    const id = String(feeId);
    setBulkSelectedFeeIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
    resetBulkReceiptFields();
  };

  const toggleAllBulkFees = () => {
    if (!bulkPaymentGroup) return;
    const allIds = bulkPaymentGroup.fees.map((fee) => String(fee._id));
    setBulkSelectedFeeIds(
      bulkSelectedFeeIds.length === allIds.length ? [] : allIds,
    );
    resetBulkReceiptFields();
  };

  const parseBulkReceipt = async (file) => {
    setBulkPaymentError("");
    setBulkReferenceNumber("");
    setBulkReceiptMetadata(null);
    setBulkReceiptProgress(0);

    if (!bulkSelectedFees.length) {
      setBulkPaymentError("Select at least one dues collection first.");
      return;
    }

    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setBulkPaymentError("Choose a JPEG, PNG, or WebP GCash receipt image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setBulkPaymentError("The receipt image must not exceed 5 MB.");
      return;
    }

    setBulkReceiptFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setBulkReceiptPreview(String(reader.result || ""));
    reader.readAsDataURL(file);

    const formData = new FormData();
    formData.append("receipt", file);
    formData.append("claimedAmount", String(bulkSelectedTotal));
    formData.append("parseOnly", "true");

    setBulkIsParsingReceipt(true);
    try {
      const response = await API.post("/payments/upload-receipt", formData, {
        onUploadProgress: ({ loaded, total }) => {
          if (total) setBulkReceiptProgress(Math.round((loaded / total) * 100));
        },
      });
      const extractedReference = String(response.referenceNumber || "");
      if (!/^\d{13}$/.test(extractedReference)) {
        throw new Error("A 13-digit reference number was not found.");
      }
      setBulkReferenceNumber(extractedReference);
      setBulkReceiptMetadata(response.data);
      setBulkReceiptProgress(100);
    } catch (error) {
      setBulkPaymentError(
        error.message ||
          "Unable to read a 13-digit reference from this receipt.",
      );
    } finally {
      setBulkIsParsingReceipt(false);
    }
  };

  const submitBulkPayment = async (event) => {
    event.preventDefault();
    const normalizedReference = bulkReferenceNumber.replace(/\D/g, "");

    if (
      !bulkPaymentGroup ||
      !bulkSelectedFees.length ||
      !bulkReceiptMetadata ||
      !/^\d{13}$/.test(normalizedReference)
    ) {
      setBulkPaymentError(
        bulkSelectedFees.length
          ? "Upload a receipt with a readable 13-digit GCash reference number."
          : "Select at least one dues collection.",
      );
      return;
    }

    setBulkIsSubmitting(true);
    setBulkPaymentError("");

    try {
      const response = await API.post("/payments/bulk", {
        feeIds: bulkSelectedFees.map((fee) => fee._id),
        referenceNumber: normalizedReference,
        receiptImageUrl: bulkReceiptMetadata.receiptImageUrl,
        ocrRawText: bulkReceiptMetadata.ocrRawText,
        extractedAmount: bulkReceiptMetadata.extractedAmount,
      });
      setPayments((current) => [
        response.data,
        ...current.filter((payment) => payment._id !== response.data._id),
      ]);
      resetBulkPaymentDialog();
    } catch (error) {
      setBulkPaymentError(error.message || "Unable to submit the payment.");
    } finally {
      setBulkIsSubmitting(false);
    }
  };

  const handleResubmitVerification = async (event) => {
    event.preventDefault();
    setVerificationError("");
    setVerificationMessage("");

    if (!verificationIdDocument || !verificationCorDocument) {
      setVerificationError(
        "Upload both your valid ID and Certificate of Registration (COR).",
      );
      return;
    }

    setIsResubmittingVerification(true);
    try {
      const form = new FormData();
      form.append("idDocument", verificationIdDocument);
      form.append("corDocument", verificationCorDocument);
      const result = await API.post("/auth/student-verification", form);
      setStudentProfile((current) =>
        current ? { ...current, verification: result.verification } : current,
      );
      setVerificationIdDocument(null);
      setVerificationCorDocument(null);
      setDismissedVerificationStatus("");
      setVerificationMessage(
        "Documents resubmitted. Your membership is pending adviser verification again.",
      );
    } catch (error) {
      setVerificationError(
        error.message || "Unable to resubmit your documents.",
      );
    } finally {
      setIsResubmittingVerification(false);
    }
  };

  const verificationStatus =
    studentProfile?.verification?.status || "Verified";
  const verificationRemarks = studentProfile?.verification?.remarks || "";
  const verificationSubmittedAt =
    studentProfile?.verification?.submittedAt || null;
  const showVerificationGate =
    ["Pending", "Rejected"].includes(verificationStatus) &&
    dismissedVerificationStatus !== verificationStatus;

  // While the membership is pending, only Overview and My Organization can be
  // opened. Every other tab is visible but grayed out.
  const verificationPending = verificationStatus === "Pending";
  const lockedVerificationTabs = [
    "events",
    "meetings",
    "fees",
    "clearance",
    "account",
  ];
  const isTabLocked = (tab) =>
    verificationPending && lockedVerificationTabs.includes(tab);

  return (
    <div className="min-h-screen bg-[#FAFAFC] text-slate-800 font-sans flex">
      {showVerificationGate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#9A6F16]">
              Membership verification
            </p>
            <h2 className="mt-1 text-lg font-extrabold text-[#4A0E17]">
              {verificationStatus === "Pending"
                ? "Pending adviser verification"
                : "Verification needs attention"}
            </h2>

            {verificationStatus === "Pending" ? (
              <>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  Your registration and uploaded documents are waiting for your
                  faculty adviser's review. You can browse your dashboard, but
                  dues, events, and attendance unlock once you are verified.
                </p>
                {verificationSubmittedAt && (
                  <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                    Submitted on{" "}
                    {new Date(verificationSubmittedAt).toLocaleDateString(
                      "en-PH",
                      { dateStyle: "medium" },
                    )}
                  </p>
                )}
                {verificationMessage && (
                  <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800">
                    {verificationMessage}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setDismissedVerificationStatus(verificationStatus)}
                  className="mt-5 w-full rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-black text-white hover:bg-[#601520]"
                >
                  Continue to dashboard
                </button>
              </>
            ) : (
              <form onSubmit={handleResubmitVerification} className="mt-3 space-y-3">
                <p className="text-sm leading-relaxed text-slate-600">
                  Your adviser asked for changes before your membership can be
                  verified:
                </p>
                {verificationRemarks && (
                  <blockquote className="rounded-lg border-l-4 border-rose-400 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                    {verificationRemarks}
                  </blockquote>
                )}
                {[
                  ["Valid ID", setVerificationIdDocument, verificationIdDocument],
                  [
                    "Certificate of Registration (COR)",
                    setVerificationCorDocument,
                    verificationCorDocument,
                  ],
                ].map(([label, setter, file]) => (
                  <label key={label} className="block">
                    <span className="mb-1 block text-[11px] font-bold text-slate-700">
                      {label} <span className="text-rose-600">*</span>
                    </span>
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.pdf"
                      onChange={(event) =>
                        setter(event.target.files?.[0] || null)
                      }
                      className="w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[10px] text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-[#4A0E17] file:px-2.5 file:py-1 file:text-[10px] file:font-bold file:text-white"
                    />
                    <span className="mt-1 block text-[10px] leading-relaxed text-slate-500">
                      {label === "Valid ID"
                        ? "Upload the front of your ID with your name, year level, section, and ID number clearly visible."
                        : "Upload your COR with your name, program, year level, section, and student ID number clearly visible."}
                    </span>
                    {file && (
                      <span className="mt-1 block truncate text-[10px] font-semibold text-emerald-700">
                        {file.name}
                      </span>
                    )}
                  </label>
                ))}
                {verificationError && (
                  <p className="text-xs font-bold text-rose-600">
                    {verificationError}
                  </p>
                )}
                {verificationMessage && (
                  <p className="text-xs font-bold text-emerald-700">
                    {verificationMessage}
                  </p>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="submit"
                    disabled={isResubmittingVerification}
                    className="flex-1 rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-black text-white hover:bg-[#601520] disabled:opacity-60"
                  >
                    {isResubmittingVerification
                      ? "Submitting..."
                      : "Resubmit documents"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedVerificationStatus(verificationStatus)}
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Close
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
      {/* SIDEBAR NAVIGATION */}
      <aside className="w-64 h-screen sticky top-0 self-start bg-[#4A0E17] border-r border-[#36080E] flex flex-col justify-between hidden md:flex shrink-0 p-6 text-white shadow-2xl overflow-y-auto">
        <div className="space-y-8">
          {/* Logo & Portal Header */}
          <div className="flex items-center gap-3 pb-5 border-b border-[#601520]">
            <div className="p-1.5 bg-[#D4AF37]/10 rounded-xl border border-[#D4AF37]/30 flex items-center justify-center">
              <img
                src="/logo.png"
                alt="Logo"
                className="h-8 w-8 object-contain"
              />
            </div>
            <div>
              <span className="text-xs font-black tracking-widest text-[#D4AF37] uppercase block">
                SOMIS
              </span>
              <span className="text-[10px] font-medium text-rose-200/70 tracking-wider block">
                Student Portal
              </span>
            </div>
          </div>

          {/* Navigation Items */}
          <nav className="space-y-1.5 text-xs font-medium">
            <button
              onClick={() => setActiveTab("overview")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "overview"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <LayoutDashboardIcon
                className={
                  activeTab === "overview"
                    ? "text-[#D4AF37]"
                    : "text-rose-200/60"
                }
              />
              <span>Overview</span>
            </button>

            <button
              onClick={() => setActiveTab("orgs")}
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left cursor-pointer ${
                activeTab === "orgs"
                  ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <UserGroupIcon
                className={
                  activeTab === "orgs" ? "text-[#D4AF37]" : "text-rose-200/60"
                }
              />
              <span>My Organization</span>
              <NavCountBadge count={activeMembershipsCount} />
            </button>

            <button
              onClick={() => setActiveTab("events")}
              disabled={isTabLocked("events")}
              title={
                isTabLocked("events")
                  ? "Available after your adviser verifies your account"
                  : undefined
              }
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left ${
                isTabLocked("events")
                  ? "opacity-40 cursor-not-allowed"
                  : activeTab === "events"
                    ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md cursor-pointer"
                    : "text-rose-100/80 hover:bg-[#58111A] hover:text-white cursor-pointer"
              }`}
            >
              <CalendarIcon
                className={
                  activeTab === "events" ? "text-[#D4AF37]" : "text-rose-200/60"
                }
              />
              <span>Events & Activities</span>
              <NavCountBadge count={activeEventCount} />
            </button>

            <button
              onClick={() => selectTab("meetings")}
              disabled={isTabLocked("meetings")}
              title={
                isTabLocked("meetings")
                  ? "Available after your adviser verifies your account"
                  : undefined
              }
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left ${
                isTabLocked("meetings")
                  ? "opacity-40 cursor-not-allowed"
                  : activeTab === "meetings"
                    ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md cursor-pointer"
                    : "text-rose-100/80 hover:bg-[#58111A] hover:text-white cursor-pointer"
              }`}
            >
              <MeetingIcon
                className={
                  activeTab === "meetings"
                    ? "text-[#D4AF37]"
                    : "text-rose-200/60"
                }
              />
              <span>Meetings</span>
              <NavCountBadge count={unreadMeetingCount} />
            </button>

            <button
              onClick={() => setActiveTab("fees")}
              disabled={isTabLocked("fees")}
              title={
                isTabLocked("fees")
                  ? "Available after your adviser verifies your account"
                  : undefined
              }
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left ${
                isTabLocked("fees")
                  ? "opacity-40 cursor-not-allowed"
                  : activeTab === "fees"
                    ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md cursor-pointer"
                    : "text-rose-100/80 hover:bg-[#58111A] hover:text-white cursor-pointer"
              }`}
            >
              <CreditCardIcon
                className={
                  activeTab === "fees" ? "text-[#D4AF37]" : "text-rose-200/60"
                }
              />
              <span>Organization Fees</span>
              <NavCountBadge count={activeFeeActivityCount} />
            </button>

            <button
              onClick={() => setActiveTab("clearance")}
              disabled={isTabLocked("clearance")}
              title={
                isTabLocked("clearance")
                  ? "Available after your adviser verifies your account"
                  : undefined
              }
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left ${
                isTabLocked("clearance")
                  ? "opacity-40 cursor-not-allowed"
                  : activeTab === "clearance"
                    ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md cursor-pointer"
                    : "text-rose-100/80 hover:bg-[#58111A] hover:text-white cursor-pointer"
              }`}
            >
              <CheckCircleIcon
                className={
                  activeTab === "clearance"
                    ? "text-[#D4AF37]"
                    : "text-rose-200/60"
                }
              />
              <span>Digital Clearance</span>
              <NavCountBadge count={pendingClearanceCount} />
            </button>
            <button
              onClick={() => setActiveTab("account")}
              disabled={isTabLocked("account")}
              title={
                isTabLocked("account")
                  ? "Available after your adviser verifies your account"
                  : undefined
              }
              className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl transition-all text-left ${
                isTabLocked("account")
                  ? "opacity-40 cursor-not-allowed"
                  : activeTab === "account"
                    ? "bg-[#601520] text-[#D4AF37] font-semibold border-l-4 border-[#D4AF37] shadow-md cursor-pointer"
                    : "text-rose-100/80 hover:bg-[#58111A] hover:text-white cursor-pointer"
              }`}
            >
              <UserCircle className="h-4 w-4" />
              <span>Account</span>
            </button>
          </nav>
        </div>

        {/* User Profile & Email */}
        <div className="pt-6 border-t border-[#601520] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37] font-bold text-xs shrink-0">
              {userName.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-rose-100 truncate">
                {userName}
              </p>
              <p className="text-[10px] text-rose-300/70 truncate">
                {userEmail}
              </p>
            </div>
          </div>
          <LogoutButton variant="button" showConfirmModal={true} />
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-8 py-3 sticky top-0 z-10 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4A0E17] text-[#D4AF37] shadow-sm">
                <ShieldCheckIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#7A610D]">
                  Student Services
                </p>
                <h1 className="truncate text-base sm:text-lg font-extrabold text-[#4A0E17]">
                  Welcome back, {upperName}
                </h1>
                <p className="hidden sm:block truncate text-[11px] text-slate-500">
                  {organization?.name || "Student Portal"}{" "}
                  <span className="mx-1 text-slate-300">•</span> Stay updated
                  with your organization
                </p>
              </div>
            </div>
            <span className="shrink-0 px-3 py-1.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#7A610D] text-[11px] font-bold tracking-tight">
              {formatAcademicPeriod(activeAcademicPeriod)}
            </span>
          </div>
        </header>

        <MobileTabBar
          activeItem={activeTab}
          onChange={selectTab}
          items={[
            {
              id: "overview",
              label: "Overview",
              icon: <LayoutDashboardIcon />,
            },
            {
              id: "orgs",
              label: "Organization",
              shortLabel: "Org",
              icon: <UserGroupIcon />,
            },
            {
              id: "events",
              label: "Events",
              icon: <CalendarIcon />,
              count: activeEventCount,
              disabled: isTabLocked("events"),
            },
            {
              id: "meetings",
              label: "Meetings",
              icon: <MeetingIcon />,
              count: unreadMeetingCount,
              disabled: isTabLocked("meetings"),
            },
            {
              id: "fees",
              label: "Fees",
              icon: <CreditCardIcon />,
              count: activeFeeActivityCount,
              disabled: isTabLocked("fees"),
            },
            {
              id: "clearance",
              label: "Clearance",
              shortLabel: "Clear",
              icon: <CheckCircleIcon />,
              count: pendingClearanceCount,
              disabled: isTabLocked("clearance"),
            },
            {
              id: "account",
              label: "Account",
              icon: <UserCircle />,
              disabled: isTabLocked("account"),
            },
          ]}
        />

        <main className="p-4 pb-24 sm:p-6 sm:pb-24 md:p-8 md:pb-8 max-w-6xl w-full mx-auto space-y-8">
          {/* METRIC CARDS GRID */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {verificationPending && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-800">
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-amber-900">
                        Membership pending adviser verification
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-amber-800">
                        Your valid ID and Certificate of Registration are waiting
                        for your faculty adviser's review. Events, meetings,
                        fees, clearance, and account settings will unlock once
                        your membership is verified.
                      </p>
                    </div>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Active Memberships
                  </p>
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-2xl font-extrabold text-[#4A0E17]">
                      {activeMembershipsCount}
                    </h2>
                    <span className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-bold">
                      Enrolled
                    </span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Upcoming Events
                  </p>
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-2xl font-extrabold text-[#4A0E17]">
                      {
                        trackedEvents.filter(
                          (event) => event.lifecycle.status !== "Ended",
                        ).length
                      }
                    </h2>
                    <span className="text-[11px] text-[#7A610D] bg-[#D4AF37]/15 border border-[#D4AF37]/40 px-2 py-0.5 rounded-md font-bold">
                      Active
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => selectTab("clearance")}
                  disabled={
                    isTabLocked("clearance") ||
                    clearanceSummary.requirements.length === 0 ||
                    Boolean(clearanceFeeError)
                  }
                  className="space-y-1.5 rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-xs transition enabled:cursor-pointer enabled:hover:border-[#4A0E17]/40 disabled:cursor-default"
                >
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Clearance Status
                  </p>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2
                      className={`text-2xl font-extrabold ${
                        clearanceToneClasses[clearanceStatusCard.tone].text
                      }`}
                    >
                      {clearanceStatusCard.label}
                    </h2>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-md font-bold border ${
                        clearanceToneClasses[clearanceStatusCard.tone].badge
                      }`}
                    >
                      {clearanceStatusCard.badge}
                    </span>
                  </div>
                </button>
              </div>

              <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#4A0E17]">
                      Organization Announcements
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Official notices published by your P.I.O.
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] font-bold text-[#7A610D] bg-[#D4AF37]/15 border border-[#D4AF37]/30 px-2.5 py-1 rounded-md">
                    {announcements.length} active
                  </span>
                </div>

                {announcementError ? (
                  <div className="m-5 border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                    {announcementError}
                  </div>
                ) : isLoading ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Loading announcements...
                  </div>
                ) : announcements.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="text-xs font-bold text-slate-700">
                      No active announcements
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Published organization notices will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {announcements.map((announcement) => (
                      <article
                        key={announcement._id}
                        className={`p-5 ${
                          announcement.priority === "Urgent"
                            ? "border-l-4 border-l-rose-600 bg-rose-50/30"
                            : announcement.priority === "Important"
                              ? "border-l-4 border-l-[#D4AF37]"
                              : "border-l-4 border-l-transparent"
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-black uppercase tracking-wider text-[#7A610D]">
                                {announcement.category}
                              </span>
                              {announcement.priority !== "Normal" && (
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                                    announcement.priority === "Urgent"
                                      ? "border-rose-200 bg-rose-50 text-rose-700"
                                      : "border-amber-200 bg-amber-50 text-amber-800"
                                  }`}
                                >
                                  {announcement.priority}
                                </span>
                              )}
                            </div>
                            <h3 className="mt-2 text-sm font-extrabold text-slate-800 capitalize">
                              {announcement.title}
                            </h3>
                            <p className="mt-2 line-clamp-2 text-xs leading-6 text-slate-600">
                              {announcement.content}
                            </p>
                            <p className="mt-3 text-[10px] text-slate-400">
                              Published {formatDate(announcement.publishedAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedAnnouncement(announcement)
                            }
                            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-[#4A0E17] bg-white px-4 text-xs font-bold text-[#4A0E17] hover:bg-rose-50"
                          >
                            View
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 2: MY ORGANIZATION */}
          {activeTab === "orgs" && (
            <div className="space-y-6">
              {isLoading ? (
                <div className="bg-white p-12 rounded-2xl border border-slate-200/80 shadow-xs text-center">
                  <p className="text-xs font-bold text-slate-600">
                    Loading your organization and roster...
                  </p>
                </div>
              ) : loadError ? (
                <div className="bg-rose-50 p-6 rounded-2xl border border-rose-200 shadow-xs">
                  <h3 className="text-sm font-bold text-rose-800">
                    Unable to load My Organization
                  </h3>
                  <p className="text-xs text-rose-700 mt-1">{loadError}</p>
                </div>
              ) : !organization ? (
                <div className="bg-white border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-2 shadow-xs">
                  <p className="text-sm font-bold text-slate-700">
                    No Organization Assigned
                  </p>
                  <p className="text-xs text-slate-400 max-w-lg mx-auto">
                    No roster record matches your account email yet. Contact
                    your organization secretary or the student services office
                    to have your membership recorded.
                  </p>
                </div>
              ) : (
                <>
                  <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5">
                    <div className="border-b border-slate-100 pb-4">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#7A610D]">
                            My Organization
                          </p>
                          <h3 className="text-xl font-extrabold text-[#4A0E17] mt-1">
                            {organization.name}
                          </h3>
                          <p className="text-xs text-slate-500 mt-1">
                            {[organization.acronym, organization.college]
                              .filter(Boolean)
                              .join(" • ") || "University student organization"}
                          </p>
                        </div>
                        <span className="px-3 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 self-start">
                          {organization.status || "Active"}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-4">
                        <p className="text-[10px] uppercase font-bold text-slate-400">
                          Your Role
                        </p>
                        <p className="font-bold text-slate-800 mt-1">
                          {membership?.role || "Member"}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-4">
                        <p className="text-[10px] uppercase font-bold text-slate-400">
                          Faculty Adviser
                        </p>
                        <p className="font-bold text-slate-800 mt-1">
                          {organization.adviser || "Not recorded"}
                        </p>
                      </div>
                      {parentOrganization && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-4">
                          <p className="text-[10px] uppercase font-bold text-slate-400">
                            Parent Organization
                          </p>
                          <p className="font-bold text-slate-800 mt-1">
                            {parentOrganization.name}
                          </p>
                          {parentOrganization.acronym && (
                            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                              {parentOrganization.acronym}
                            </p>
                          )}
                        </div>
                      )}
                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-4">
                        <p className="text-[10px] uppercase font-bold text-slate-400">
                          President
                        </p>
                        <p className="font-bold text-slate-800 mt-1">
                          {organization.president || "Not recorded"}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-4">
                        <p className="text-[10px] uppercase font-bold text-slate-400">
                          Contact Email
                        </p>
                        <p className="font-bold text-slate-800 mt-1 break-all">
                          {organization.email || "Not recorded"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-4">
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#4A0E17]">
                          Organization Chart
                        </h3>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Registered leadership of{" "}
                          {organization.acronym || organization.name}
                          {parentOrganization
                            ? ` under ${parentOrganization.name}`
                            : ""}
                          .
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/15 px-2.5 py-1 text-[10px] font-bold text-[#6f1c1c]">
                        {officerRoster.length}{" "}
                        {officerRoster.length === 1 ? "Officer" : "Officers"}
                      </span>
                    </div>

                    {officerRoster.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center">
                        <p className="text-xs text-slate-400">
                          No organization officers are currently recorded.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl bg-slate-50/70 p-3 sm:p-5">
                        <div className="mx-auto min-w-[560px] max-w-4xl">
                          {parentOrganization && (
                            <>
                              <div className="flex justify-center">
                                <div className="w-56 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-center shadow-sm">
                                  <p className="text-[9px] font-black uppercase tracking-wider text-slate-500">
                                    Parent Organization
                                  </p>
                                  <p className="mt-1 truncate text-xs font-extrabold text-[#4A0E17]">
                                    {parentOrganization.name}
                                  </p>
                                  {parentOrganization.acronym && (
                                    <p className="mt-0.5 truncate text-[9px] font-bold uppercase tracking-wider text-slate-500">
                                      {parentOrganization.acronym}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="mx-auto h-5 w-px bg-[#D4AF37]" />
                            </>
                          )}
                          {/* Level 1: Department Dean */}
                          <div className="flex justify-center">
                            <div className="w-56 rounded-xl border border-[#D4AF37]/50 bg-white px-3 py-2 text-center shadow-sm">
                              <p className="text-[9px] font-black uppercase tracking-wider text-[#7A610D]">
                                Department Dean
                              </p>
                              <p className="mt-1 truncate text-xs font-extrabold text-[#4A0E17]">
                                {deanName || "Not recorded"}
                              </p>
                            </div>
                          </div>
                          <div className="mx-auto h-5 w-px bg-[#D4AF37]" />
                          {/* Level 2: Faculty Adviser */}
                          <div className="flex justify-center">
                            <div className="w-56 rounded-xl border border-[#D4AF37]/50 bg-white px-3 py-2 text-center shadow-sm">
                              <p className="text-[9px] font-black uppercase tracking-wider text-[#7A610D]">
                                Faculty Adviser
                              </p>
                              <p className="mt-1 truncate text-xs font-extrabold text-[#4A0E17]">
                                {adviserName || "Not recorded"}
                              </p>
                            </div>
                          </div>
                          <div className="mx-auto h-5 w-px bg-[#D4AF37]" />
                          {/* Level 3: Organization President */}
                          <div className="flex justify-center">
                            <div className="w-56 rounded-xl border border-[#D4AF37]/50 bg-white px-3 py-2 text-center shadow-sm">
                              <p className="text-[9px] font-black uppercase tracking-wider text-[#7A610D]">
                                Organization President
                              </p>
                              <p className="mt-1 truncate text-xs font-extrabold text-[#4A0E17]">
                                {presidentName || "Not recorded"}
                              </p>
                            </div>
                          </div>
                          {otherOfficers.length > 0 && (
                            <>
                              <div className="mx-auto h-5 w-px bg-[#D4AF37]" />
                              <div className="relative border-t border-[#D4AF37] pt-5">
                                <div className="absolute left-1/2 top-0 h-5 w-px -translate-x-1/2 bg-[#D4AF37]" />
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                  {otherOfficers.map((officer) => {
                                    return (
                                      <article
                                        key={officer._id}
                                        className="relative flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-sm"
                                      >
                                        <div className="absolute -top-5 left-1/2 h-5 w-px -translate-x-1/2 bg-[#D4AF37]" />
                                        <MemberAvatar
                                          memberId={officer._id}
                                          hasAvatar={officer.hasAvatar}
                                          version={officer.avatarVersion}
                                          alt={officer.name || "Officer"}
                                          imgClassName="h-15 w-15 shrink-0 rounded-full border-2 border-[#D4AF37]/60 object-cover object-top shadow-sm"
                                          wrapperClassName="shrink-0"
                                        >
                                          <div className="grid h-15 w-15 shrink-0 place-items-center rounded-full border-2 border-[#D4AF37]/60 bg-[#4A0E17]/10 text-xs font-extrabold uppercase text-[#4A0E17]">
                                            {officer.name?.charAt(0) || "?"}
                                          </div>
                                        </MemberAvatar>
                                        <div className="min-w-0">
                                          <p className="truncate text-[10px] font-black uppercase tracking-wide text-[#7A610D]">
                                            {officer.role || "Officer"}
                                          </p>
                                          <p
                                            className="truncate text-xs font-bold text-slate-800"
                                            title={officer.name}
                                          >
                                            {officer.name}
                                          </p>
                                          {(officer.year ||
                                            officer.section) && (
                                            <p className="truncate text-[10px] text-slate-500">
                                              {[officer.year, officer.section]
                                                .filter(Boolean)
                                                .join(" • ")}
                                            </p>
                                          )}
                                        </div>
                                      </article>
                                    );
                                  })}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: ORGANIZATION FEES */}
          {activeTab === "fees" && (
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
              <div className="border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <h3 className="text-base font-bold text-[#4A0E17]">
                    {organization?.acronym ||
                      organization?.name ||
                      "Organization"}{" "}
                    Fees
                  </h3>
                  <div className="flex flex-wrap items-end gap-2">
                    <PeriodSelector
                      periods={academicPeriods}
                      value={historyPeriod}
                      onChange={loadHistoryPeriod}
                      className="w-full sm:w-80"
                    />
                    <span className="text-[11px] font-bold text-slate-500">
                      {fees.length} available
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const cacheBust = {
                          params: {
                            memberView: "true",
                            academicYear: historyPeriod.academicYear,
                            semester: historyPeriod.semester,
                            _: Date.now(),
                          },
                        };
                        Promise.allSettled([
                          API.get("/fees", cacheBust),
                          API.get("/payments/mine", cacheBust),
                        ]).then(([feeResult, paymentResult]) => {
                          if (feeResult.status === "fulfilled") {
                            setFees(getVisibleMemberFees(feeResult.value.data));
                          }
                          if (paymentResult.status === "fulfilled") {
                            setPayments(paymentResult.value.data || []);
                          }
                        });
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Refresh
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Fees created by your organization secretary and applicable to
                  your membership.
                </p>
                <div className="mt-3">
                  <ArchivedPeriodNote
                    visible={isHistoryReadOnly}
                    state={historyPeriodState}
                  />
                </div>
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
                        Attendance fines
                      </p>
                      <p className="mt-1 text-xs text-rose-800">
                        Unpaid fines for events you missed
                      </p>
                      <p className="mt-1 text-[11px] font-bold text-rose-700">
                        {unpaidAttendanceFines.length} unpaid fine
                        {unpaidAttendanceFines.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lg font-black text-rose-800">
                        ₱
                        {attendanceFineTotal.toLocaleString("en-PH", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsAttendanceFinesOpen(true)}
                        className="rounded-lg bg-[#4A0E17] px-3 py-2 text-[11px] font-bold text-white hover:bg-[#601520]"
                      >
                        Attendance Fines
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {feeError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium">
                  {feeError}
                </div>
              )}

              {fees.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-50">
                  <div className="p-4">
                    {bulkPaymentGroups.length > 0 ? (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                            Pay all outstanding
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {bulkPaymentGroups.map((group) => (
                            <button
                              key={group.id}
                              type="button"
                              onClick={() => openBulkPayment(group)}
                              className="rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#601520]"
                            >
                              {bulkPaymentGroups.length > 1 && group.org?.name
                                ? `${group.org.name}: `
                                : "Pay all: "}
                              ₱
                              {group.total.toLocaleString("en-PH", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                          Dues collections
                        </p>
                        <p className="mt-1 text-xs font-semibold text-emerald-800">
                          No outstanding dues. Paid and pending collections can
                          be reviewed below.
                        </p>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDues((value) => !value)}
                    aria-expanded={showDues}
                    className="flex w-full items-center justify-between gap-3 border-t border-emerald-200 bg-white/70 px-4 py-3 text-left text-xs font-bold text-[#4A0E17] transition-colors hover:bg-white"
                  >
                    <span>
                      {showDues
                        ? "Hide dues collections"
                        : `Show dues collections (${fees.length})`}
                    </span>
                    {showDues ? (
                      <ChevronUp className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    )}
                  </button>
                </div>
              )}

              {fees.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    No active fees available
                  </p>
                  <p className="text-xs text-slate-400">
                    Your organization has not published an applicable fee yet.
                  </p>
                </div>
              ) : showDues ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                  {fees.map((fee) => {
                    const feePayments = payments.filter((payment) =>
                      paymentCoversFee(payment, fee._id),
                    );
                    const latestPayment = feePayments[0];
                    const canPay =
                      fee.status === "active" &&
                      (!latestPayment || latestPayment.status === "REJECTED");

                    return (
                      <article
                        key={fee._id}
                        className={`p-5 rounded-2xl border transition-all space-y-4 ${
                          fee.status === "closed"
                            ? "border-slate-200 bg-slate-100/80 opacity-80"
                            : "border-slate-200/80 bg-slate-50/60 hover:border-[#D4AF37]"
                        }`}
                      >
                        {/* Header & Price */}
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-[10px] uppercase tracking-wider font-bold text-[#7A610D]">
                                {fee.category || "Dues Collection"}
                              </p>
                              {fee.requiresClearance && (
                                <span className="rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-800">
                                  Clearance
                                </span>
                              )}
                              {fee.status === "closed" && (
                                <span className="rounded-md border border-slate-300 bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-slate-600">
                                  Closed
                                </span>
                              )}
                            </div>
                            <h4 className="font-bold text-[#4A0E17] text-sm mt-1">
                              {fee.title}
                            </h4>
                          </div>
                          <span className="text-sm font-black text-[#7A610D] bg-[#D4AF37]/20 border border-[#D4AF37]/40 px-2.5 py-1 rounded-lg shrink-0">
                            ₱
                            {Number(fee.amount || 0).toLocaleString("en-PH", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </div>

                        {/* Description */}
                        {fee.description && (
                          <p className="text-xs text-slate-600">
                            {fee.description}
                          </p>
                        )}

                        {/* Term & Dates */}
                        <div className="pt-3 border-t border-slate-200/80 space-y-1.5 text-[11px] text-slate-500">
                          <div className="flex items-center justify-between">
                            <span>Academic Term:</span>
                            <span className="font-bold text-slate-700">
                              {fee.academicYear}{" "}
                              {fee.semester ? `(${fee.semester})` : ""}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-amber-700 font-bold">
                            <span>Due Date:</span>
                            <span className="flex items-center gap-1.5">
                              {fee.dueDateExtendedFrom && (
                                <span
                                  title={`Extended from ${formatDate(fee.dueDateExtendedFrom)}`}
                                  className="rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800"
                                >
                                  Extended
                                </span>
                              )}
                              <span>{formatDate(fee.dueDate)}</span>
                            </span>
                          </div>
                          <DueDateNotice
                            fee={fee}
                            paid={latestPayment?.status === "VERIFIED"}
                          />
                        </div>

                        {/* Payment Tracker */}
                        {latestPayment && (
                          <div className="border-t border-slate-200/80 pt-3">
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Payment status
                              </p>
                              <span className="text-[10px] font-bold text-slate-400">
                                Submission {feePayments.length}
                              </span>
                            </div>
                            <StudentPaymentTracker
                              payment={latestPayment}
                              feeId={fee._id}
                              feeTitle={fee.title}
                              onPaymentChange={handlePaymentChange}
                            />
                          </div>
                        )}

                        {/* Action Buttons */}
                        <div className="flex items-center gap-2 pt-3 border-t border-slate-200/80">
                          <button
                            type="button"
                            onClick={() => {
                              resetPaymentDialog();
                              setSelectedFee(fee);
                            }}
                            disabled={!canPay}
                            className="flex-1 px-3 py-2.5 bg-[#4A0E17] hover:bg-[#601520] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer disabled:cursor-not-allowed disabled:bg-slate-300"
                          >
                            {latestPayment?.status === "VERIFIED"
                              ? "Paid"
                              : latestPayment?.status ===
                                  "PENDING_MANUAL_REVIEW"
                                ? "Pending review"
                                : fee.status === "closed"
                                  ? "Closed"
                                  : fee.status !== "active"
                                    ? "Collection expired"
                                    : "Pay Now"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
          {/* TAB 4: EVENTS & ACTIVITIES */}
          {activeTab === "events" && (
            <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-6">
              <div className="border-b border-slate-100 pb-4">
                <h3 className="text-base font-bold text-[#4A0E17]">
                  Events, Activities & Attendance
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Discover activities and review attendance recorded after your
                  successful QR scans.
                </p>
                <div
                  className="mt-4 inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1"
                  role="tablist"
                  aria-label="Event views"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={eventView === "active"}
                    onClick={() => setEventView("active")}
                    className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                      eventView === "active"
                        ? "bg-[#4A0E17] text-white shadow-sm"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    Events ({activeEvents.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={eventView === "archive"}
                    onClick={() => setEventView("archive")}
                    className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                      eventView === "archive"
                        ? "bg-[#4A0E17] text-white shadow-sm"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    Archive ({archivedEvents.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={eventView === "attendance"}
                    onClick={() => setEventView("attendance")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                      eventView === "attendance"
                        ? "bg-[#4A0E17] text-white shadow-sm"
                        : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    Attendance ({attendanceRows.length})
                  </button>
                </div>
              </div>

              {eventError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                  {eventError}
                </div>
              )}

              {eventView === "attendance" ? (
                <div className="space-y-5">
                  {attendanceRows.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 p-12 text-center space-y-2">
                      <ClipboardCheck className="mx-auto h-8 w-8 text-slate-300" />
                      <p className="text-xs font-bold text-slate-700">
                        No QR attendance recorded yet
                      </p>
                      <p className="mx-auto max-w-md text-xs text-slate-400">
                        After you join an event and successfully scan an active
                        checkpoint QR code, your attendance summary will appear
                        here.
                      </p>
                    </div>
                  ) : (
                    <StudentAttendanceTable
                      rows={attendanceRows}
                      onViewEvent={setAttendanceSummary}
                    />
                  )}
                </div>
              ) : visibleEvents.length === 0 ? (
                <div className="border border-dashed border-slate-200 rounded-2xl p-12 text-center space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    {eventView === "archive"
                      ? "No Archived Events"
                      : "No Active Events & Activities"}
                  </p>
                  <p className="text-xs text-slate-400">
                    {eventView === "archive"
                      ? "Events will appear here automatically after they end."
                      : "Check back later for newly approved activities from your organization."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  {visibleEvents.map((evt) => (
                    <div
                      key={evt._id}
                      className="p-4 bg-slate-50/80 border border-slate-200/60 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 bg-[#4A0E17]/10 text-[#4A0E17] text-[10px] font-bold rounded-md">
                            {organization?.acronym ||
                              organization?.name ||
                              "My Organization"}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${lifecycleStyles[evt.lifecycle.status]}`}
                          >
                            {evt.lifecycle.status}
                          </span>
                          {evt.lifecycle.status === "Ongoing" && (
                            <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                              {new Date().toLocaleDateString("en-PH", {
                                dateStyle: "medium",
                              })}
                            </span>
                          )}
                          {attendanceForEvent(evt._id) &&
                            getCreatedAttendanceCheckpoints(evt).length > 0 && (
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${getAttendanceScanCount(attendanceForEvent(evt._id), getCreatedAttendanceCheckpoints(evt)) === getCreatedAttendanceCheckpoints(evt).length ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}
                              >
                                {getAttendanceScanCount(
                                  attendanceForEvent(evt._id),
                                  getCreatedAttendanceCheckpoints(evt),
                                )}
                                /{getCreatedAttendanceCheckpoints(evt).length}{" "}
                                checkpoints
                              </span>
                            )}
                        </div>
                        <h4 className="font-bold text-slate-800 text-sm">
                          {evt.title}
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          📍 {evt.venue} • 📅{" "}
                          {formatEventDateSpan(
                            evt.startDateTime,
                            evt.endDateTime,
                            {
                              includeTime: true,
                            },
                          )}
                        </p>
                        {evt.lifecycle.target && (
                          <p
                            className={`font-bold ${evt.lifecycle.status === "Ongoing" ? "text-emerald-700" : "text-amber-700"}`}
                          >
                            {evt.lifecycle.status === "Ongoing"
                              ? "Ends in"
                              : "Starts in"}
                            : {formatCountdown(evt.lifecycle.remainingMs)}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-2">
                        {["Upcoming", "Ongoing"].includes(
                          evt.lifecycle.status,
                        ) &&
                          !attendanceForEvent(evt._id) && (
                            <button
                              type="button"
                              onClick={() => joinEvent(evt)}
                              disabled={joiningEventId === evt._id}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {joiningEventId === evt._id
                                ? "Joining..."
                                : "Join Now"}
                            </button>
                          )}
                        {evt.lifecycle.status === "Ongoing" &&
                          attendanceForEvent(evt._id) &&
                          getCreatedAttendanceCheckpoints(evt).length > 0 &&
                          getAttendanceScanCount(
                            attendanceForEvent(evt._id),
                            getCreatedAttendanceCheckpoints(evt),
                          ) < getCreatedAttendanceCheckpoints(evt).length && (
                            <button
                              type="button"
                              onClick={openScanner}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800"
                            >
                              <QrCode className="h-3.5 w-3.5" /> Scan checkpoint
                              QR
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => setSelectedEvent(evt)}
                          className="px-3 py-1.5 bg-[#4A0E17] text-white font-bold rounded-lg hover:bg-[#601520] transition-colors"
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB: ORGANIZATION MEETINGS */}
          {activeTab === "meetings" && (
            <MeetingList
              meetings={meetings}
              isLoading={isLoading}
              onMeetingViewed={handleMeetingViewed}
            />
          )}

          {/* TAB: ACCOUNT */}
          {activeTab === "account" && (
            <AccountPanel
              form={accountForm}
              setForm={setAccountForm}
              avatar={accountAvatar}
              setAvatar={setAccountAvatar}
              setFile={setAccountFile}
              file={accountFile}
              message={accountMessage}
              error={accountError}
              isSaving={isSavingAccount}
              sectionOptions={accountSectionOptions}
              programOptions={accountProgramOptions}
              organization={organization}
              academicLocked={Boolean(studentProfile?.academicEditLocked)}
              academicLockReason={studentProfile?.academicLockReason || ""}
              onSave={async (event) => {
                event.preventDefault();
                if (
                  accountForm.contactNumber &&
                  !isValidContactNumber(accountForm.contactNumber)
                ) {
                  setAccountError(CONTACT_NUMBER_ERROR);
                  return;
                }
                setIsSavingAccount(true);
                setAccountMessage("");
                setAccountError("");
                try {
                  const formData = new FormData();
                  Object.entries(accountForm).forEach(([key, value]) => {
                    const nextValue =
                      key === "section"
                        ? normalizeSection(
                            value,
                            accountForm.program,
                            accountForm.yearLevel,
                          )
                        : value;
                    formData.append(key, nextValue);
                  });
                  if (accountFile) formData.append("avatar", accountFile);
                  const result = await API.put(
                    "/auth/student-account",
                    formData,
                  );
                  const updated = result.user;
                  localStorage.setItem("user", JSON.stringify(updated));
                  setAccountAvatar(updated.avatar || null);
                  setAccountFile(null);
                  if (result.studentProfile) {
                    setStudentProfile(result.studentProfile);
                  }
                  setAccountMessage(
                    result.message || "Account updated successfully.",
                  );
                } catch (error) {
                  setAccountError(error.message || "Unable to update account.");
                } finally {
                  setIsSavingAccount(false);
                }
              }}
            />
          )}

          {/* TAB 5: DIGITAL CLEARANCE */}
          {activeTab === "clearance" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-2">
                <PeriodSelector
                  periods={academicPeriods}
                  value={historyPeriod}
                  onChange={loadHistoryPeriod}
                  className="w-full sm:w-80"
                />
                <ArchivedPeriodNote
                  visible={isHistoryReadOnly}
                  state={historyPeriodState}
                />
              </div>
              <DigitalClearance
                organization={organization}
                membership={membership}
                studentProfile={studentProfile}
                roster={roster}
                fees={clearanceFees}
                payments={payments}
                attendanceFines={attendanceFines}
                academicYear={historyPeriod.academicYear}
                isLoading={isLoading}
                feeError={[clearanceFeeError, attendanceFineError]
                  .filter(Boolean)
                  .join(" ")}
                paymentError={paymentLoadError}
                onReviewFees={() => setActiveTab("fees")}
              />
            </div>
          )}
        </main>

        {scannerOpen && (
          <div className="modal-backdrop">
            <div className="modal-panel max-w-md p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#7A610D]">
                    Event attendance
                  </p>
                  <h3 className="mt-1 text-base font-extrabold text-[#4A0E17]">
                    Scan checkpoint QR
                  </h3>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={closeScanner}
                  aria-label="Close scanner"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <div id="attendance-qr-reader" className="min-h-64 w-full" />
              </div>
              {scanError && (
                <p className="mt-3 rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                  {scanError}
                </p>
              )}
              {scanMessage && (
                <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-700">
                  {scanMessage}
                </p>
              )}
              {scanning && (
                <p className="mt-3 flex items-center justify-center gap-2 text-xs font-semibold text-slate-600">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Verifying checkpoint...
                </p>
              )}
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-[11px] font-semibold text-amber-800">
                Walang mobile data? Lumapit sa officer/secretary sa venue para
                i-manual ang attendance mo. Magpakita ng student ID.
              </p>
            </div>
          </div>
        )}

        {selectedAnnouncement && (
          <div className="modal-backdrop">
            <div
              className="modal-panel max-w-2xl"
              role="dialog"
              aria-modal="true"
              aria-labelledby="announcement-detail-title"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#7A610D]">
                      {selectedAnnouncement.category}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                        selectedAnnouncement.priority === "Urgent"
                          ? "border-rose-200 bg-rose-50 text-rose-700"
                          : selectedAnnouncement.priority === "Important"
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      {selectedAnnouncement.priority}
                    </span>
                  </div>
                  <h2
                    id="announcement-detail-title"
                    className="mt-2 text-lg font-extrabold text-[#4A0E17]"
                  >
                    {selectedAnnouncement.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAnnouncement(null)}
                  className="icon-button shrink-0"
                  aria-label="Close announcement details"
                  title="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-5 p-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Audience
                    </p>
                    <p className="mt-1 text-xs font-bold text-slate-700">
                      {selectedAnnouncement.audience}
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Published
                    </p>
                    <p className="mt-1 text-xs font-bold text-slate-700">
                      {formatDate(selectedAnnouncement.publishedAt)}
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Expires
                    </p>
                    <p className="mt-1 text-xs font-bold text-slate-700">
                      {selectedAnnouncement.expiresAt
                        ? formatDate(selectedAnnouncement.expiresAt)
                        : "No expiry"}
                    </p>
                  </div>
                  <div className="border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Published by
                    </p>
                    <p className="mt-1 truncate text-xs font-bold text-slate-700">
                      {selectedAnnouncement.createdBy?.name || "P.I.O."}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Announcement details
                  </h3>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">
                    {selectedAnnouncement.content}
                  </p>
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedAnnouncement(null)}
                    className="btn-secondary"
                  >
                    Close
                  </button>
                  {selectedAnnouncement.actionUrl && (
                    <a
                      href={selectedAnnouncement.actionUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary"
                    >
                      {selectedAnnouncement.actionLabel}
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {selectedEvent && (
          <div className="modal-backdrop">
            <div className="modal-panel max-w-lg p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#7A610D]">
                    {organization?.acronym ||
                      organization?.name ||
                      "Organization Event"}
                  </p>
                  <h3 className="mt-1 text-base font-extrabold text-[#4A0E17]">
                    {selectedEvent.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  className="grid h-8 w-8 place-items-center text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close event details"
                  title="Close"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {(() => {
                const lifecycle = getEventLifecycle(selectedEvent, now);
                return (
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
                    <span
                      className={`rounded-md border px-2.5 py-1 text-[10px] font-bold ${lifecycleStyles[lifecycle.status]}`}
                    >
                      {lifecycle.status}
                    </span>
                    {lifecycle.target && (
                      <span className="text-xs font-bold text-slate-600">
                        {lifecycle.status === "Ongoing"
                          ? "Ends in"
                          : "Starts in"}
                        : {formatCountdown(lifecycle.remainingMs)}
                      </span>
                    )}
                  </div>
                );
              })()}
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="font-bold text-slate-400">Schedule</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {formatEventSchedule(
                      selectedEvent.startDateTime,
                      selectedEvent.endDateTime,
                    )}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="font-bold text-slate-400">Venue</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {selectedEvent.venue}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="font-bold text-slate-400">Category</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {selectedEvent.category}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="font-bold text-slate-400">Target audience</p>
                  <p className="mt-1 font-semibold text-slate-800">
                    {selectedEvent.targetAudience}
                  </p>
                </div>
              </div>
              <div className="space-y-1 text-xs">
                <p className="font-bold text-slate-500">Description</p>
                <p className="leading-relaxed text-slate-700">
                  {selectedEvent.description}
                </p>
              </div>
              {(selectedEvent.lifecycle?.status === "Ended" ||
                attendanceForEvent(selectedEvent._id)) &&
                (() => {
                  const record = attendanceForEvent(selectedEvent._id);
                  const checkpoints =
                    getCreatedAttendanceCheckpoints(selectedEvent);
                  const attendedCount = getAttendanceScanCount(
                    record,
                    checkpoints,
                  );
                  const days = groupAttendanceCheckpointsByDay(checkpoints);
                  const attendanceLabel =
                    checkpoints.length === 0
                      ? "No checkpoints"
                      : attendedCount === checkpoints.length
                        ? "Present"
                        : attendedCount > 0
                          ? "Partial"
                          : "Absent";
                  return (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-black uppercase tracking-wider text-[#7A610D]">
                          My attendance
                        </p>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            attendanceLabel === "Present"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : attendanceLabel === "Absent"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-amber-200 bg-amber-50 text-amber-700"
                          }`}
                        >
                          {attendanceLabel}
                        </span>
                      </div>
                      {checkpoints.length > 0 && (
                        <p className="text-[11px] text-slate-500">
                          {attendedCount} of {checkpoints.length} checkpoints
                          present
                        </p>
                      )}
                      {days.length === 0 ? (
                        <p className="text-[11px] text-slate-400">
                          No attendance checkpoints were created for this event.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {days.map((day) => {
                            const dailyRecord = record?.days?.find(
                              (entry) => Number(entry.day) === day.day,
                            );
                            return (
                              <div
                                key={`attendance-day-${day.day}`}
                                className="rounded-lg border border-slate-200 bg-white p-2.5"
                              >
                                <p className="mb-2 text-[10px] font-black uppercase tracking-wider text-slate-500">
                                  Day {day.day} • {formatDate(day.date)}
                                </p>
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  {day.checkpoints.map((checkpoint) => {
                                    const scannedAt = dailyRecord
                                      ? dailyRecord[checkpoint.field]
                                      : day.day === 1
                                        ? record?.[checkpoint.field]
                                        : null;
                                    return (
                                      <div
                                        key={checkpoint.key}
                                        className={`rounded-md border px-2 py-1.5 ${
                                          scannedAt
                                            ? "border-emerald-200 bg-emerald-50"
                                            : "border-rose-200 bg-rose-50"
                                        }`}
                                      >
                                        <p className="text-[10px] font-bold text-slate-500">
                                          {checkpoint.label}
                                        </p>
                                        <p
                                          className={`mt-0.5 text-[11px] font-extrabold ${
                                            scannedAt
                                              ? "text-emerald-800"
                                              : "text-rose-700"
                                          }`}
                                        >
                                          {scannedAt
                                            ? `Present • ${new Date(scannedAt).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })}`
                                            : "Absent"}
                                        </p>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              <div className="flex justify-end border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  className="bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520]"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {selectedFee && (
          <div className="modal-backdrop">
            <div className="modal-panel max-w-md p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-[#4A0E17]">
                    Payment for {selectedFee.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Amount due: ₱{Number(selectedFee.amount || 0).toFixed(2)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetPaymentDialog}
                  className="grid h-8 w-8 place-items-center text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close payment dialog"
                  title="Close"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={submitPayment} className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {["GCASH", "CASH"].map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(method);
                        setPaymentError("");
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${paymentMethod === method ? "border-[#4A0E17] bg-rose-50 text-[#4A0E17]" : "border-slate-200 text-slate-500"}`}
                    >
                      {method === "GCASH" ? "Pay via GCash" : "Pay with Cash"}
                    </button>
                  ))}
                </div>
                {paymentMethod === "CASH" && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    Bring the exact amount to your organization treasurer. Your
                    payment will appear as paid after the treasurer records the
                    cash received.
                  </div>
                )}
                {paymentMethod === "GCASH" &&
                  (paymentOrganization?.gcashNumber ||
                    paymentOrganization?.paymayaNumber ||
                    paymentOrganization?.gcashQrImage) && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                      <p className="font-bold">Send your payment here:</p>
                      <div className="mt-2 flex items-center gap-3">
                        {paymentOrganization?.gcashQrImage && (
                          <img
                            src={paymentOrganization.gcashQrImage}
                            alt="GCash QR code"
                            className="h-24 w-24 shrink-0 rounded-lg border border-emerald-200 bg-white object-contain"
                          />
                        )}
                        <div className="space-y-1 font-semibold">
                          {paymentOrganization?.gcashNumber && (
                            <p>GCash: {paymentOrganization.gcashNumber}</p>
                          )}
                          {paymentOrganization?.paymayaNumber && (
                            <p>PayMaya: {paymentOrganization.paymayaNumber}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                {paymentError && (
                  <div
                    className="flex items-start gap-2 border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
                    role="alert"
                    aria-live="assertive"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{paymentError}</span>
                  </div>
                )}

                {paymentMethod === "GCASH" && (
                  <>
                    <div>
                      <label
                        htmlFor="gcash-receipt"
                        className="mb-1.5 block text-xs font-bold text-slate-700"
                      >
                        GCash receipt image
                      </label>
                      <label
                        htmlFor="gcash-receipt"
                        className="flex min-h-32 cursor-pointer flex-col items-center justify-center border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center hover:border-[#4A0E17] hover:bg-rose-50"
                      >
                        <UploadCloud
                          className="h-6 w-6 text-[#4A0E17]"
                          aria-hidden="true"
                        />
                        <span className="mt-2 text-xs font-bold text-slate-800">
                          {receiptFileName || "Choose GCash receipt image"}
                        </span>
                        <span className="mt-1 text-[11px] text-slate-500">
                          JPEG, PNG, or WebP up to 5 MB
                        </span>
                      </label>
                      <input
                        id="gcash-receipt"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(event) =>
                          parseReceipt(event.target.files?.[0])
                        }
                        disabled={isParsingReceipt || isSubmittingPayment}
                        className="sr-only"
                      />
                    </div>

                    {receiptPreview && (
                      <div className="flex items-center gap-3 border border-slate-200 bg-slate-50 p-2.5">
                        <img
                          src={receiptPreview}
                          alt="Selected GCash receipt preview"
                          className="h-20 w-16 shrink-0 border border-slate-200 bg-white object-contain"
                        />
                        <FileImage
                          className="h-4 w-4 shrink-0 text-slate-500"
                          aria-hidden="true"
                        />
                        <p className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700">
                          {receiptFileName}
                        </p>
                      </div>
                    )}

                    {isParsingReceipt && (
                      <div className="space-y-2" role="status">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                          <span className="flex items-center gap-2">
                            <LoaderCircle
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                            {receiptProgress === 100
                              ? "Reading receipt"
                              : "Uploading receipt"}
                          </span>
                          <span>{receiptProgress}%</span>
                        </div>
                        <div className="h-2 overflow-hidden bg-slate-200">
                          <div
                            className="h-full bg-[#4A0E17] transition-[width]"
                            style={{ width: `${receiptProgress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="gcash-reference"
                        className="mb-1 block text-xs font-bold text-slate-700"
                      >
                        13-digit GCash reference number
                      </label>
                      <div className="relative">
                        <input
                          id="gcash-reference"
                          type="text"
                          value={referenceNumber}
                          readOnly
                          placeholder="Upload receipt to extract reference"
                          className="w-full border border-slate-200 bg-slate-50 px-3 py-2.5 pr-10 font-mono text-sm font-bold text-slate-800 outline-none"
                        />
                        {referenceNumber && (
                          <CheckCircle2
                            className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-600"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>

                    {referenceNumber && (
                      <div className="border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                        Reference extracted successfully. Review it, then submit
                        the payment.
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={resetPaymentDialog}
                        className="border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          isSubmittingPayment ||
                          isParsingReceipt ||
                          (paymentMethod === "GCASH" &&
                            (!receiptMetadata ||
                              !/^\d{13}$/.test(referenceNumber)))
                        }
                        className="bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSubmittingPayment
                          ? "Submitting..."
                          : "Submit payment"}
                      </button>
                    </div>
                  </>
                )}
              </form>
            </div>
          </div>
        )}

        {bulkPaymentGroup && (
          <div className="modal-backdrop">
            <div className="modal-panel max-h-[92vh] max-w-lg overflow-y-auto p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-[#4A0E17]">
                    Pay Outstanding Dues
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {bulkPaymentGroup.org?.name || "Organization"} •{" "}
                    {bulkSelectedFeeIds.length} of{" "}
                    {bulkPaymentGroup.fees.length} selected
                  </p>
                  <p className="mt-1 text-sm font-black text-[#4A0E17]">
                    Total due: ₱
                    {bulkSelectedTotal.toLocaleString("en-PH", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetBulkPaymentDialog}
                  className="grid h-8 w-8 place-items-center text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close bulk payment dialog"
                  title="Close"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-xs font-bold text-slate-700">
                    Select dues to pay
                  </p>
                  <label className="flex items-center gap-2 text-[11px] font-bold text-[#4A0E17]">
                    <input
                      ref={bulkSelectAllRef}
                      type="checkbox"
                      checked={allBulkFeesSelected}
                      onChange={toggleAllBulkFees}
                      className="h-4 w-4 accent-[#4A0E17]"
                    />
                    {allBulkFeesSelected ? "Deselect all" : "Select all"}
                  </label>
                </div>

                <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
                  {bulkPaymentGroup.fees.map((fee) => {
                    const feeId = String(fee._id);
                    const selected = bulkSelectedFeeIds.includes(feeId);
                    return (
                      <label
                        key={fee._id}
                        className={`flex cursor-pointer items-center justify-between gap-3 border-b border-slate-100 px-3 py-2.5 last:border-b-0 ${
                          selected ? "bg-white" : "bg-slate-50/70"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleBulkFee(fee._id)}
                            className="h-4 w-4 shrink-0 accent-[#4A0E17]"
                          />
                          <div className="min-w-0">
                            <p
                              className={`truncate text-xs font-bold ${
                                selected ? "text-slate-800" : "text-slate-500"
                              }`}
                            >
                              {fee.title}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {[fee.academicYear, fee.semester]
                                .filter(Boolean)
                                .join(" • ")}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-xs font-black ${
                            selected ? "text-slate-800" : "text-slate-400"
                          }`}
                        >
                          ₱
                          {Number(fee.amount || 0).toLocaleString("en-PH", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {bulkSelectedFeeIds.length === 0 && (
                  <p className="mt-1 text-[11px] font-semibold text-amber-700">
                    Select at least one dues collection.
                  </p>
                )}
              </div>

              <form onSubmit={submitBulkPayment} className="space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  Cash payments are recorded per collection by the treasurer.
                  This option uses one GCash receipt for the selected dues.
                </div>

                {(bulkPaymentGroup.org?.gcashNumber ||
                  bulkPaymentGroup.org?.paymayaNumber ||
                  bulkPaymentGroup.org?.gcashQrImage) && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    <p className="font-bold">Send your payment here:</p>
                    <div className="mt-2 flex items-center gap-3">
                      {bulkPaymentGroup.org?.gcashQrImage && (
                        <img
                          src={bulkPaymentGroup.org.gcashQrImage}
                          alt="GCash QR code"
                          className="h-24 w-24 shrink-0 rounded-lg border border-emerald-200 bg-white object-contain"
                        />
                      )}
                      <div className="space-y-1 font-semibold">
                        {bulkPaymentGroup.org?.gcashNumber && (
                          <p>GCash: {bulkPaymentGroup.org.gcashNumber}</p>
                        )}
                        {bulkPaymentGroup.org?.paymayaNumber && (
                          <p>PayMaya: {bulkPaymentGroup.org.paymayaNumber}</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {bulkPaymentError && (
                  <div
                    className="flex items-start gap-2 border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
                    role="alert"
                    aria-live="assertive"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{bulkPaymentError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="bulk-gcash-receipt"
                    className="mb-1.5 block text-xs font-bold text-slate-700"
                  >
                    GCash receipt image
                  </label>
                  <label
                    htmlFor="bulk-gcash-receipt"
                    className={`flex min-h-32 cursor-pointer flex-col items-center justify-center border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center hover:border-[#4A0E17] hover:bg-rose-50 ${
                      bulkSelectedFeeIds.length === 0
                        ? "pointer-events-none opacity-50"
                        : ""
                    }`}
                  >
                    <UploadCloud
                      className="h-6 w-6 text-[#4A0E17]"
                      aria-hidden="true"
                    />
                    <span className="mt-2 text-xs font-bold text-slate-800">
                      {bulkReceiptFileName || "Choose GCash receipt image"}
                    </span>
                    <span className="mt-1 text-[11px] text-slate-500">
                      JPEG, PNG, or WebP up to 5 MB
                    </span>
                  </label>
                  <input
                    id="bulk-gcash-receipt"
                    ref={bulkReceiptInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) =>
                      parseBulkReceipt(event.target.files?.[0])
                    }
                    disabled={
                      bulkIsParsingReceipt ||
                      bulkIsSubmitting ||
                      bulkSelectedFeeIds.length === 0
                    }
                    className="sr-only"
                  />
                </div>

                {bulkReceiptPreview && (
                  <div className="flex items-center gap-3 border border-slate-200 bg-slate-50 p-2.5">
                    <img
                      src={bulkReceiptPreview}
                      alt="Selected GCash receipt preview"
                      className="h-20 w-16 shrink-0 border border-slate-200 bg-white object-contain"
                    />
                    <FileImage
                      className="h-4 w-4 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                    <p className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700">
                      {bulkReceiptFileName}
                    </p>
                  </div>
                )}

                {bulkIsParsingReceipt && (
                  <div className="space-y-2" role="status">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                      <span className="flex items-center gap-2">
                        <LoaderCircle
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        {bulkReceiptProgress === 100
                          ? "Reading receipt"
                          : "Uploading receipt"}
                      </span>
                      <span>{bulkReceiptProgress}%</span>
                    </div>
                    <div className="h-2 overflow-hidden bg-slate-200">
                      <div
                        className="h-full bg-[#4A0E17] transition-[width]"
                        style={{ width: `${bulkReceiptProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="bulk-gcash-reference"
                    className="mb-1 block text-xs font-bold text-slate-700"
                  >
                    13-digit GCash reference number
                  </label>
                  <div className="relative">
                    <input
                      id="bulk-gcash-reference"
                      type="text"
                      value={bulkReferenceNumber}
                      readOnly
                      placeholder="Upload receipt to extract reference"
                      className="w-full border border-slate-200 bg-slate-50 px-3 py-2.5 pr-10 font-mono text-sm font-bold text-slate-800 outline-none"
                    />
                    {bulkReferenceNumber && (
                      <CheckCircle2
                        className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-600"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>

                {bulkReferenceNumber && (
                  <div className="border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                    Reference extracted successfully. Review it, then submit
                    the bulk payment.
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={resetBulkPaymentDialog}
                    className="border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      bulkIsSubmitting ||
                      bulkIsParsingReceipt ||
                      bulkSelectedFeeIds.length === 0 ||
                      !bulkReceiptMetadata ||
                      !/^\d{13}$/.test(bulkReferenceNumber)
                    }
                    className="bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {bulkIsSubmitting
                      ? "Submitting..."
                      : "Submit bulk payment"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {isAttendanceFinesOpen && (
          <StudentAttendanceFinesModal
            isOpen={isAttendanceFinesOpen}
            initialFines={attendanceFines}
            attendanceRows={attendanceRows}
            pendingFineIds={[...pendingAttendanceFineIds]}
            organization={organization}
            onViewEvent={setAttendanceSummary}
            onPaid={refreshAttendanceFines}
            onClose={() => setIsAttendanceFinesOpen(false)}
          />
        )}

        {attendanceSummary && (
          <StudentEventAttendanceModal
            summary={attendanceSummary}
            onClose={() => setAttendanceSummary(null)}
          />
        )}
      </div>
    </div>
  );
}
