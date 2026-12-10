import { useCallback, useEffect, useMemo, useState } from "react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { capitalizeTitle } from "../../util/textFormat";
import { confirmDialog } from "../confirmModal";
import {
  AUDIENCE_ORG_OFFICERS,
  buildAudienceGroups,
} from "../../util/audienceOptions";
import {
  PAST,
  UPCOMING,
  partitionMeetingsByStatus,
} from "../../util/meetingStatus";

const emptyForm = {
  planProjectId: "",
  title: "",
  description: "",
  startDateTime: "",
  endDateTime: "",
  venue: "",
  audience: "All Members",
  targetProgram: "",
  targetYear: "",
  targetSection: "",
};

const getProjectTitleLine = (project) =>
  String(project?.title || "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean) || "";

const getProjectLabel = (project) =>
  project?.programService || getProjectTitleLine(project) || "Untitled project";

// Standard meeting venues. "Others" reveals a free-text field for custom
// locations chosen by the organization leader.
const MEETING_VENUES = [
  "AVR",
  "Gymnasium",
  "Student Center",
  "Classroom",
  "Outdoor Grounds",
  "Off-Campus / Virtual",
];

const formatDateTime = (value) =>
  new Date(value).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });

const toDateTimeLocal = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  // Render the stored UTC instant as Asia/Manila wall time for the
  // datetime-local input, regardless of the browser's local timezone.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(date)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
};

// datetime-local gives Manila wall time without an offset. Convert to an
// explicit UTC ISO string so a UTC-hosted server doesn't misinterpret it
// (which caused the ~8-hour shift).
const toApiDateTime = (value) => {
  if (!value) return value;
  const str = String(value).trim();
  // Already carries timezone info — parse directly.
  if (/[Zz]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const direct = new Date(str);
    return Number.isNaN(direct.getTime()) ? value : direct.toISOString();
  }
  // Assume Asia/Manila wall time (datetime-local has no offset).
  const withOffset = /T\d{2}:\d{2}:\d{2}$/.test(str)
    ? `${str}+08:00`
    : `${str}:00+08:00`;
  const parsed = new Date(withOffset);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
};

export default function MeetingManager() {
  const { showToast } = useToast();
  const [meetings, setMeetings] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [endingId, setEndingId] = useState("");
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState(UPCOMING);
  const [now, setNow] = useState(() => new Date().getTime());
  const [planStatus, setPlanStatus] = useState({
    approved: null,
    academicYear: "",
    plan: null,
  });

  // Attendance marking (president): roster + RSVPs + saved present/absent.
  const [attendanceMeeting, setAttendanceMeeting] = useState(null);
  const [attendanceRoster, setAttendanceRoster] = useState([]);
  const [attendanceJoins, setAttendanceJoins] = useState([]);
  const [attendanceChecks, setAttendanceChecks] = useState({});
  const [attendanceSearch, setAttendanceSearch] = useState("");
  const [attendanceFilter, setAttendanceFilter] = useState("All");
  const [isAttendanceLoading, setIsAttendanceLoading] = useState(false);
  const [isAttendanceSaving, setIsAttendanceSaving] = useState(false);
  // Audience options come from the organization roster, like the resolution
  // audience selector (All members, BSIS, BSIT, Org Officers).
  const [rosterMembers, setRosterMembers] = useState([]);
  const [audienceLoaded, setAudienceLoaded] = useState(false);

  const ensureAudienceOptions = async () => {
    if (audienceLoaded) return;
    try {
      const roster = await API.get("/orgmembers");
      setRosterMembers(Array.isArray(roster) ? roster : []);
    } catch {
      // Suggestions are optional; the saved values still render.
    } finally {
      setAudienceLoaded(true);
    }
  };

  const loadMeetings = async () => {
    try {
      const response = await API.get("/meetings", {
        params: { view: "manage" },
      });
      setMeetings(response?.data || []);
    } catch (requestError) {
      setError(requestError.message || "Unable to load meetings.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const request = window.setTimeout(() => {
      loadMeetings();
    }, 0);
    return () => window.clearTimeout(request);
  }, []);

  useRealtimeRefresh(["meetings"], loadMeetings);

  const loadPlanStatus = useCallback(async () => {
    try {
      const response = await API.get("/organization-documents/plan-status");
      setPlanStatus({
        approved: Boolean(response?.data?.approved),
        academicYear: response?.data?.academicYear || "",
        plan: response?.data?.plan || null,
      });
    } catch {
      // The backend still enforces the gate; leave the form usable when the
      // status check itself fails.
    }
  }, []);

  useEffect(() => {
    const request = window.setTimeout(() => {
      loadPlanStatus();
    }, 0);
    return () => window.clearTimeout(request);
  }, [loadPlanStatus]);

  useRealtimeRefresh(["organization-documents"], loadPlanStatus);

  const planRequired = planStatus.approved === false;
  const planProjects = useMemo(
    () => planStatus.plan?.plan?.projects || [],
    [planStatus.plan],
  );

  const audienceProgram =
    form.targetProgram === AUDIENCE_ORG_OFFICERS ? "" : form.targetProgram;
  const audienceGroups = useMemo(
    () =>
      buildAudienceGroups(rosterMembers, {
        program: audienceProgram,
        year: form.targetYear,
      }),
    [rosterMembers, audienceProgram, form.targetYear],
  );
  const programOptions = useMemo(() => {
    if (
      !form.targetProgram ||
      form.targetProgram === AUDIENCE_ORG_OFFICERS ||
      audienceGroups.programs.includes(form.targetProgram)
    ) {
      return audienceGroups.programs;
    }
    return [form.targetProgram, ...audienceGroups.programs];
  }, [audienceGroups.programs, form.targetProgram]);
  const yearOptions = useMemo(() => {
    if (
      !form.targetYear ||
      audienceGroups.years.includes(form.targetYear)
    ) {
      return audienceGroups.years;
    }
    return [form.targetYear, ...audienceGroups.years];
  }, [audienceGroups.years, form.targetYear]);
  const sectionOptions = useMemo(() => {
    if (
      !form.targetSection ||
      audienceGroups.sections.includes(form.targetSection)
    ) {
      return audienceGroups.sections;
    }
    return [form.targetSection, ...audienceGroups.sections];
  }, [audienceGroups.sections, form.targetSection]);

  // Keep the Upcoming/Past tabs in sync as meetings end over time.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date().getTime()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const updateField = (event) =>
    setForm((current) => ({
      ...current,
      [event.target.name]:
        event.target.name === "title"
          ? capitalizeTitle(event.target.value)
          : event.target.value,
    }));

  const venueIsKnown = MEETING_VENUES.includes(form.venue);
  const venueSelection = form.venue
    ? venueIsKnown
      ? form.venue
      : "Others"
    : "";

  const handleVenueSelect = (value) => {
    setForm((current) => ({
      ...current,
      venue: value === "Others" ? "" : value,
    }));
  };

  // The audience dropdown mirrors the resolution form: All members, the
  // organization's programs, and Org Officers. Changing the program clears the
  // year and section filters so the meeting never keeps a group that no longer
  // matches.
  const handleTargetProgramChange = (event) => {
    const value = event.target.value;
    setForm((current) => ({
      ...current,
      targetProgram: value,
      targetYear: "",
      targetSection: "",
    }));
  };

  const handleTargetYearChange = (event) => {
    const value = event.target.value;
    setForm((current) => ({
      ...current,
      targetYear: value,
      targetSection: "",
    }));
  };

  // Choosing a Program / Service seeds the meeting with that plan project's
  // details. Both fields stay editable afterwards.
  const handlePlanProjectChange = (event) => {
    const projectId = event.target.value;
    const project = planProjects.find(
      (item) => String(item._id) === projectId,
    );
    setForm((current) => ({
      ...current,
      planProjectId: projectId,
      title: project ? getProjectLabel(project) : current.title,
      description: project ? String(project.title || "") : current.description,
    }));
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingMeeting(null);
  };

  const openCreate = () => {
    if (planRequired) return;
    resetForm();
    setIsFormOpen(true);
    ensureAudienceOptions();
  };

  const openEdit = (meeting) => {
    setEditingMeeting(meeting);
    setForm({
      planProjectId: meeting.plan?.projectId
        ? String(meeting.plan.projectId)
        : "",
      title: meeting.title || "",
      description: meeting.description || "",
      startDateTime: toDateTimeLocal(meeting.startDateTime),
      endDateTime: toDateTimeLocal(meeting.endDateTime),
      venue: meeting.venue || "",
      audience: meeting.audience || "All Members",
      targetProgram:
        meeting.targetProgram ||
        (meeting.audience === "Officers" ? AUDIENCE_ORG_OFFICERS : ""),
      targetYear: meeting.targetYear || "",
      targetSection: meeting.targetSection || "",
    });
    setIsFormOpen(true);
    ensureAudienceOptions();
  };

  const closeForm = () => {
    setIsFormOpen(false);
    resetForm();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setIsSaving(true);
    const { planProjectId } = form;
    const isOrgOfficers = form.targetProgram === AUDIENCE_ORG_OFFICERS;
    const payload = {
      ...form,
      audience: isOrgOfficers ? "Officers" : "All Members",
      targetProgram: isOrgOfficers ? "" : form.targetProgram,
      targetYear: isOrgOfficers ? "" : form.targetYear,
      targetSection: isOrgOfficers ? "" : form.targetSection,
      startDateTime: toApiDateTime(form.startDateTime),
      endDateTime: toApiDateTime(form.endDateTime),
      // The meeting is grounded on one Program / Service from the approved
      // Organization Plan. The resolution it produces inherits this snapshot.
      plan: planProjectId
        ? {
            document: planStatus.plan?._id || null,
            projectId: planProjectId,
          }
        : null,
    };
    delete payload.planProjectId;
    try {
      if (editingMeeting) {
        const response = await API.patch(
          `/meetings/${editingMeeting._id}`,
          payload,
        );
        setMeetings((current) =>
          current.map((item) =>
            item._id === editingMeeting._id ? response.data : item,
          ),
        );
        showToast("Meeting updated successfully.", "success");
      } else {
        const response = await API.post("/meetings", payload);
        setMeetings((current) => [response.data, ...current]);
        showToast("Meeting created successfully.", "success");
      }
      closeForm();
    } catch (requestError) {
      setError(requestError.message || "Unable to save meeting.");
    } finally {
      setIsSaving(false);
    }
  };

  const deleteMeeting = async (meeting) => {
    const confirmed = await confirmDialog({
      title: "Delete meeting?",
      message: `Delete the meeting “${meeting.title}”?`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!confirmed) return;
    setDeletingId(meeting._id);
    try {
      await API.delete(`/meetings/${meeting._id}`);
      setMeetings((current) =>
        current.filter((item) => item._id !== meeting._id),
      );
      showToast("Meeting deleted successfully.", "success");
    } catch (requestError) {
      setError(requestError.message || "Unable to delete meeting.");
    } finally {
      setDeletingId("");
    }
  };

  // Ends the meeting early: members can no longer join, and the meeting moves
  // to the Past tab immediately instead of waiting for its scheduled end.
  const endMeeting = async (meeting) => {
    if (meeting.endedAt) return;
    const confirmed = await confirmDialog({
      title: "End meeting now?",
      message: `End “${meeting.title}” now? Members can no longer join, and the meeting will move to Past.`,
      confirmLabel: "End meeting",
      tone: "warning",
    });
    if (!confirmed) return;
    setEndingId(meeting._id);
    setError("");
    try {
      const response = await API.patch(`/meetings/${meeting._id}/end`);
      const updated = response.data || response;
      setMeetings((current) =>
        current.map((item) => (item._id === meeting._id ? updated : item)),
      );
      showToast("Meeting ended successfully.", "success");
    } catch (requestError) {
      setError(requestError.message || "Unable to end the meeting.");
    } finally {
      setEndingId("");
    }
  };

  const { upcoming: upcomingMeetings = [], past: pastMeetings = [] } = useMemo(
    () => partitionMeetingsByStatus(meetings, now),
    [meetings, now],
  );

  const openAttendance = async (meeting) => {
    setAttendanceMeeting(meeting);
    setAttendanceRoster([]);
    setAttendanceJoins([]);
    setAttendanceChecks({});
    setAttendanceSearch("");
    setAttendanceFilter("All");
    setIsAttendanceLoading(true);
    try {
      const [rosterResponse, attendanceResponse] = await Promise.all([
        API.get("/orgmembers"),
        API.get(`/meetings/${meeting._id}/attendance`),
      ]);
      const roster = Array.isArray(rosterResponse) ? rosterResponse : [];
      const eligible = roster
        .filter(
          (member) =>
            !["Faculty Adviser", "Department Dean"].includes(member.role),
        )
        .sort((left, right) =>
          String(left.name || "").localeCompare(
            String(right.name || ""),
            "en",
            { sensitivity: "base" },
          ),
        );
      const joins = attendanceResponse?.data?.joins || [];
      const saved = attendanceResponse?.data?.attendance || [];
      const joinedEmails = new Set(
        joins.map((join) => String(join.email || "").toLowerCase()),
      );
      const savedByEmail = {};
      saved.forEach((record) => {
        savedByEmail[String(record.email || "").toLowerCase()] = record;
      });
      const initialChecks = {};
      eligible.forEach((member) => {
        const key = String(member.email || "").toLowerCase();
        if (!key) return;
        initialChecks[key] = savedByEmail[key]
          ? Boolean(savedByEmail[key].present)
          : joinedEmails.has(key);
      });
      setAttendanceRoster(eligible);
      setAttendanceJoins(joins);
      setAttendanceChecks(initialChecks);
    } catch (requestError) {
      setError(requestError.message || "Unable to load attendance.");
      setAttendanceMeeting(null);
    } finally {
      setIsAttendanceLoading(false);
    }
  };

  const closeAttendance = () => {
    setAttendanceMeeting(null);
    setAttendanceRoster([]);
    setAttendanceJoins([]);
    setAttendanceChecks({});
    setAttendanceSearch("");
    setAttendanceFilter("All");
  };

  const saveAttendance = async () => {
    if (!attendanceMeeting || isAttendanceSaving) return;
    setIsAttendanceSaving(true);
    setError("");
    try {
      const joinUserByEmail = {};
      attendanceJoins.forEach((join) => {
        joinUserByEmail[String(join.email || "").toLowerCase()] = join.user;
      });
      const records = attendanceRoster
        .map((member) => {
          const email = String(member.email || "").toLowerCase();
          if (!email) return null;
          return {
            email,
            name: member.name || "",
            user: joinUserByEmail[email] || null,
            present: Boolean(attendanceChecks[email]),
          };
        })
        .filter(Boolean);
      const response = await API.put(
        `/meetings/${attendanceMeeting._id}/attendance`,
        { records },
      );
      const saved = response?.data || {};
      setMeetings((current) =>
        current.map((item) =>
          item._id === attendanceMeeting._id
            ? {
                ...item,
                attendance: saved.attendance || [],
                presentCount: saved.presentCount ?? 0,
              }
            : item,
        ),
      );
      showToast("Attendance saved successfully.", "success");
      closeAttendance();
    } catch (requestError) {
      setError(requestError.message || "Unable to save attendance.");
    } finally {
      setIsAttendanceSaving(false);
    }
  };

  const filteredAttendanceRoster = attendanceRoster.filter((member) => {
    const key = String(member.email || "").toLowerCase();
    const checked = Boolean(attendanceChecks[key]);
    if (attendanceFilter === "Present" && !checked) return false;
    if (attendanceFilter === "Absent" && checked) return false;

    const query = attendanceSearch.trim().toLowerCase();
    if (!query) return true;
    return (
      member.name?.toLowerCase().includes(query) ||
      member.email?.toLowerCase().includes(query) ||
      member.section?.toLowerCase().includes(query)
    );
  });
  const joinedEmailSet = useMemo(
    () =>
      new Set(
        attendanceJoins.map((join) => String(join.email || "").toLowerCase()),
      ),
    [attendanceJoins],
  );
  const markedPresentCount =
    Object.values(attendanceChecks).filter(Boolean).length;
  const attendanceAbsentCount = Math.max(
    0,
    attendanceRoster.length - markedPresentCount,
  );

  // Generate an offline copy of the meeting attendance from the roster and the
  // current Present/Absent marks. Works even before saving so the president
  // can download the sheet they are about to submit.
  const downloadAttendance = () => {
    if (!attendanceMeeting || attendanceRoster.length === 0) return;
    const escapeCell = (value) =>
      `"${String(value ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Meeting", attendanceMeeting.title || "Untitled meeting"],
      [
        "Schedule",
        `${formatDateTime(attendanceMeeting.startDateTime)} - ${formatDateTime(attendanceMeeting.endDateTime)}`,
      ],
      ["Venue", attendanceMeeting.venue || ""],
      ["Generated", formatDateTime(new Date())],
      [],
      [
        "Name",
        "Email",
        "Role",
        "Section",
        "Year Level",
        "Status",
        "Joined via RSVP",
      ],
      ...attendanceRoster.map((member) => {
        const key = String(member.email || "").toLowerCase();
        return [
          member.name || "",
          member.email || "",
          member.role || "",
          member.section || "",
          member.year || "",
          attendanceChecks[key] ? "Present" : "Absent",
          joinedEmailSet.has(key) ? "Yes" : "No",
        ];
      }),
    ];
    const csv = lines
      .map((line) => line.map(escapeCell).join(","))
      .join("\r\n");
    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeTitle = String(attendanceMeeting.title || "meeting")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, " ")
      .trim();
    const start = new Date(attendanceMeeting.startDateTime);
    const dateKey = Number.isNaN(start.getTime())
      ? new Date().toISOString().slice(0, 10)
      : start.toISOString().slice(0, 10);
    link.href = url;
    link.download = `${safeTitle || "meeting"}-attendance-${dateKey}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Attendance downloaded.", "success");
  };

  const activeMeetings =
    activeTab === UPCOMING ? upcomingMeetings : pastMeetings;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-base font-bold text-[#4A0E17]">
            Organization Meetings
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Create meetings and notify only the members included in the selected
            audience.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (isFormOpen ? closeForm() : openCreate())}
          disabled={planRequired}
          title={
            planRequired
              ? "Approve the Organization Plan before creating meetings"
              : undefined
          }
          className="self-start rounded-lg bg-[#4A0E17] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
        >
          {isFormOpen ? "Close Form" : "+ Add Meeting"}
        </button>
      </div>

      {planRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-xs font-extrabold text-amber-900">
            Organization Plan required
          </p>
          <p className="mt-1 text-[11px] leading-5 text-amber-800">
            The Organization Plan for AY {planStatus.academicYear} must be
            approved before scheduling meetings. Open the Organization Plan tab
            to submit or review it.
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab(UPCOMING)}
          aria-pressed={activeTab === UPCOMING}
          className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold transition ${
            activeTab === UPCOMING
              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
              : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
          }`}
        >
          Upcoming ({upcomingMeetings.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab(PAST)}
          aria-pressed={activeTab === PAST}
          className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold transition ${
            activeTab === PAST
              ? "border-[#D4AF37]/60 bg-[#D4AF37]/10 text-[#7A610D]"
              : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
          }`}
        >
          Past ({pastMeetings.length})
        </button>
      </div>

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-5 md:grid-cols-2"
        >
          <div className="flex items-center justify-between md:col-span-2">
            <h4 className="text-sm font-extrabold text-[#4A0E17]">
              {editingMeeting ? "Edit Meeting" : "Create a Meeting"}
            </h4>
            {editingMeeting && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-slate-500 hover:text-[#4A0E17]"
              >
                Switch to new meeting
              </button>
            )}
          </div>
          <label className="text-xs font-bold text-slate-700 md:col-span-2">
            Program / Service *
            <select
              required
              name="planProjectId"
              value={form.planProjectId}
              onChange={handlePlanProjectChange}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
            >
              <option value="">Choose a Program / Service</option>
              {planProjects.map((project) => (
                <option key={project._id} value={project._id}>
                  {getProjectLabel(project)}
                </option>
              ))}
              {form.planProjectId &&
                !planProjects.some(
                  (project) =>
                    String(project._id) === String(form.planProjectId),
                ) && (
                  <option value={form.planProjectId}>
                    {editingMeeting?.plan?.programService ||
                      getProjectTitleLine({
                        title: editingMeeting?.plan?.projectTitle,
                      }) ||
                      "Current Program / Service"}
                  </option>
                )}
            </select>
            <span className="mt-1 block text-[10px] font-normal text-slate-400">
              {planStatus.approved
                ? `From the approved AY ${planStatus.academicYear} Organization Plan. The resolution for this meeting will use the same project.`
                : "An approved Organization Plan is required before scheduling a meeting."}
            </span>
          </label>
          <label className="text-xs font-bold text-slate-700 md:col-span-2">
            Meeting title *
            <input
              required
              name="title"
              value={form.title}
              onChange={updateField}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
              placeholder="General Membership Meeting"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            Start date and time *
            <input
              required
              type="datetime-local"
              name="startDateTime"
              value={form.startDateTime}
              onChange={updateField}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            End date and time *
            <input
              required
              type="datetime-local"
              name="endDateTime"
              value={form.endDateTime}
              onChange={updateField}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            Venue *
            <select
              required
              name="venue"
              value={venueSelection}
              onChange={(event) => handleVenueSelect(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
            >
              <option value="" disabled>
                Select venue
              </option>
              {MEETING_VENUES.map((venue) => (
                <option key={venue} value={venue}>
                  {venue}
                </option>
              ))}
              <option value="Others">Others</option>
            </select>
            {venueSelection === "Others" && (
              <input
                required
                name="venue"
                value={form.venue}
                onChange={updateField}
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
                placeholder="Enter the meeting venue"
              />
            )}
          </label>
          <label className="text-xs font-bold text-slate-700">
            Audience *
            <select
              name="targetProgram"
              value={form.targetProgram}
              onChange={handleTargetProgramChange}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
            >
              <option value="">All members</option>
              {programOptions.map((program) => (
                <option key={program} value={program}>
                  {program}
                </option>
              ))}
              <option value={AUDIENCE_ORG_OFFICERS}>Org Officers</option>
            </select>
          </label>
          {form.targetProgram !== AUDIENCE_ORG_OFFICERS && (
            <label className="text-xs font-bold text-slate-700">
              Year level
              <select
                name="targetYear"
                value={form.targetYear}
                onChange={handleTargetYearChange}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
              >
                <option value="">All year levels</option>
                {yearOptions.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
          )}
          {form.targetProgram !== AUDIENCE_ORG_OFFICERS && (
            <label className="text-xs font-bold text-slate-700">
              Section target{" "}
              <span className="font-normal text-slate-400">(optional)</span>
              <input
                name="targetSection"
                value={form.targetSection}
                onChange={updateField}
                list="meeting-section-options"
                maxLength={60}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
                placeholder="BSIS - 2 A"
              />
              <datalist id="meeting-section-options">
                {sectionOptions.map((section) => (
                  <option key={section} value={section} />
                ))}
              </datalist>
            </label>
          )}
          <label className="text-xs font-bold text-slate-700 md:col-span-2">
            Details
            <textarea
              name="description"
              value={form.description}
              onChange={updateField}
              rows="3"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-[#4A0E17]"
              placeholder="Add an agenda or other meeting details."
            />
          </label>
          <div className="flex justify-end md:col-span-2">
            <button
              disabled={isSaving}
              className="rounded-lg bg-[#4A0E17] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#601520] disabled:opacity-50"
            >
              {isSaving
                ? "Saving..."
                : editingMeeting
                  ? "Save Changes"
                  : "Create Meeting"}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <p className="text-xs text-slate-500">Loading meetings...</p>
      ) : meetings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center text-xs text-slate-500">
          No meetings created yet.
        </div>
      ) : activeMeetings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
          {activeTab === UPCOMING
            ? "No upcoming meetings. Create one with the button above."
            : "No past meetings yet."}
        </div>
      ) : (
        <div className="space-y-3">
          {activeMeetings.map((meeting) => (
            <article
              key={meeting._id}
              className={
                activeTab === PAST
                  ? "rounded-xl border border-slate-200 bg-slate-50 p-4 opacity-80"
                  : "rounded-xl border border-slate-200 bg-white p-4"
              }
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-extrabold text-[#4A0E17]">
                      {meeting.title}
                    </h4>
                    <span className="rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2 py-0.5 text-[10px] font-bold text-[#7A610D]">
                      {meeting.audience}
                    </span>
                    {(meeting.plan?.programService ||
                      meeting.plan?.projectTitle) && (
                      <span className="rounded-md border border-[#4A0E17]/20 bg-[#4A0E17]/5 px-2 py-0.5 text-[10px] font-bold text-[#4A0E17]">
                        {meeting.plan.programService ||
                          getProjectTitleLine({
                            title: meeting.plan.projectTitle,
                          })}
                      </span>
                    )}
                    {(meeting.joinCount ?? 0) > 0 && (
                      <span className="rounded-md border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                        👥 {meeting.joinCount} joining
                      </span>
                    )}
                    {(meeting.presentCount ?? 0) > 0 && (
                      <span className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        ✓ {meeting.presentCount} attended
                      </span>
                    )}
                    {meeting.targetProgram && (
                      <span className="rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                        {meeting.targetProgram}
                      </span>
                    )}
                    {meeting.targetYear && (
                      <span className="rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                        {meeting.targetYear}
                      </span>
                    )}
                    {meeting.targetSection && (
                      <span className="rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                        {meeting.targetSection}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs font-semibold text-slate-600">
                    📅 {formatDateTime(meeting.startDateTime)} -{" "}
                    {formatDateTime(meeting.endDateTime)}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    📍 {meeting.venue}
                  </p>
                  {meeting.description && (
                    <p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">
                      {meeting.description}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openAttendance(meeting)}
                    className="rounded-lg bg-[#4A0E17] px-3 py-2 text-xs font-bold text-white hover:bg-[#601520]"
                  >
                    Attendance
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(meeting)}
                    className="rounded-lg border border-[#D4AF37]/40 bg-white px-3 py-2 text-xs font-bold text-[#7A610D] hover:bg-[#D4AF37]/10"
                  >
                    Edit
                  </button>
                  {!meeting.endedAt && activeTab !== PAST && (
                    <button
                      type="button"
                      onClick={() => endMeeting(meeting)}
                      disabled={endingId === meeting._id}
                      className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      {endingId === meeting._id ? "Ending..." : "End Meeting"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteMeeting(meeting)}
                    disabled={deletingId === meeting._id}
                    className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    {deletingId === meeting._id ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* ATTENDANCE MODAL (president): RSVP list + manual present/absent */}
      {attendanceMeeting && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Attendance for ${attendanceMeeting.title}`}
        >
          <div className="modal-panel max-w-2xl space-y-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#7A610D]">
                  Meeting Attendance
                </p>
                <h3 className="mt-1 text-sm font-extrabold text-[#4A0E17]">
                  {attendanceMeeting.title}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {markedPresentCount} of {attendanceRoster.length} marked
                  present
                </p>
              </div>
              <button
                type="button"
                onClick={closeAttendance}
                aria-label="Close attendance"
                className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            {isAttendanceLoading ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Loading roster...
              </p>
            ) : (
              <>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={attendanceSearch}
                    onChange={(event) => setAttendanceSearch(event.target.value)}
                    placeholder="Search roster by name, email, or section..."
                    className="w-full flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:border-[#4A0E17] focus:outline-none"
                  />
                  <div className="flex shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-1">
                    {[
                      {
                        key: "All",
                        label: "All",
                        count: attendanceRoster.length,
                      },
                      {
                        key: "Present",
                        label: "Present",
                        count: markedPresentCount,
                      },
                      {
                        key: "Absent",
                        label: "Absent",
                        count: attendanceAbsentCount,
                      },
                    ].map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => setAttendanceFilter(option.key)}
                        aria-pressed={attendanceFilter === option.key}
                        className={`rounded-lg px-2.5 py-1.5 text-[10px] font-bold transition ${
                          attendanceFilter === option.key
                            ? "bg-[#4A0E17] text-white shadow-sm"
                            : "text-slate-600 hover:bg-white"
                        }`}
                      >
                        {option.label} ({option.count})
                      </button>
                    ))}
                  </div>
                </div>
                <div className="max-h-[46vh] divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200">
                  {filteredAttendanceRoster.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">
                      No roster members match this filter.
                    </p>
                  ) : (
                    filteredAttendanceRoster.map((member) => {
                      const key = String(member.email || "").toLowerCase();
                      const checked = Boolean(attendanceChecks[key]);
                      return (
                        <label
                          key={member._id || key}
                          className={`flex cursor-pointer items-center justify-between gap-3 p-3 transition-colors hover:bg-slate-50 ${
                            checked ? "bg-emerald-50/50" : ""
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setAttendanceChecks((current) => ({
                                  ...current,
                                  [key]: !current[key],
                                }))
                              }
                              className="h-4 w-4 shrink-0 accent-emerald-600"
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-bold text-slate-800">
                                {member.name}
                              </span>
                              <span className="block truncate text-[11px] text-slate-500">
                                {member.role}
                                {member.section ? ` • ${member.section}` : ""}
                              </span>
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {joinedEmailSet.has(key) && (
                              <span className="rounded-md border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                                Joined
                              </span>
                            )}
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                checked
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                  : "border-slate-200 bg-white text-slate-400"
                              }`}
                            >
                              {checked ? "Present" : "Absent"}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={downloadAttendance}
                disabled={isAttendanceLoading || attendanceRoster.length === 0}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Download Attendance
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeAttendance}
                  className="rounded-xl border border-[#4A0E17]/30 bg-white px-4 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveAttendance}
                  disabled={isAttendanceLoading || isAttendanceSaving}
                  className="rounded-xl bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520] disabled:opacity-50"
                >
                  {isAttendanceSaving ? "Saving..." : "Save Attendance"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
