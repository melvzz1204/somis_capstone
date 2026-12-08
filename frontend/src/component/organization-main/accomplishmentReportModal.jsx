import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  ImagePlus,
  LoaderCircle,
  Printer,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { ACADEMIC_PERIOD_SEMESTERS } from "../../util/academicPeriod";
import { formatPeso } from "../../util/formatCurrency";
import { loadMemberAvatar } from "../../util/memberAvatar";
import {
  FOLIO_HEIGHT_PX,
  FOLIO_WIDTH_PX,
  RESOLUTION_IMAGE_ACCEPT,
  compressImage,
  downloadFolioPdf,
  printFolioReport,
  resolveDocumentUrl,
} from "../../util/accomplishmentPdf";

const MAX_PHOTOS_PER_ACTIVITY = 5;
const MAX_ROSTER_PHOTO_SIZE = 900;

const EMPTY_NARRATIVE = {
  introduction: "",
  highlights: "",
  challenges: "",
  recommendations: "",
  conclusion: "",
  activityNotes: [],
};

const formatLongDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const initialsOf = (name) =>
  String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

const rosterRoleRank = (role) => {
  const order = [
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
    "Member",
    "Faculty Adviser",
  ];
  const index = order.indexOf(String(role || "").trim());
  return index === -1 ? order.length : index;
};

const activityTitleFor = (key, draft) => {
  if (!key) return "Supporting photo";
  if (key.startsWith("event:")) {
    return (
      draft?.activities?.find((item) => item.key === key)?.title ||
      "Activity"
    );
  }
  if (key.startsWith("meeting:")) {
    return (
      draft?.meetings?.find((item) => item.key === key)?.title || "Meeting"
    );
  }
  if (key === "general") return "Other supporting photos";
  return "Supporting photo";
};

function PhotoSlot({ photo, onCaption, onRemove, disabled }) {
  return (
    <figure className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <img
        src={photo.preview}
        alt={photo.caption || "Proof photo"}
        className="h-32 w-full object-cover"
      />
      <figcaption className="space-y-1 p-2">
        <input
          type="text"
          value={photo.caption || ""}
          onChange={(event) => onCaption(event.target.value)}
          placeholder="Caption (optional)"
          disabled={disabled}
          className="w-full rounded-md border border-slate-200 px-3 py-2 text-[11.5px] font-medium text-slate-700 focus:border-[#4A0E17] focus:outline-none"
        />
        {!disabled && (
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1 text-[11.5px] font-bold text-rose-700 hover:underline"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            Remove
          </button>
        )}
      </figcaption>
    </figure>
  );
}

export default function AccomplishmentReportModal({
  mode = "create",
  document: sourceDocument = null,
  activePeriod = null,
  organization = null,
  currentUser = null,
  onClose,
  onSaved,
}) {
  const { showToast } = useToast();
  const previewRef = useRef(null);
  const isViewMode = mode === "view";
  const storedAccomplishment = sourceDocument?.accomplishment || null;
  const storedPeriod = storedAccomplishment?.period || {};

  const orgId =
    sourceDocument?.org?._id ||
    sourceDocument?.org ||
    organization?._id ||
    currentUser?.organization?._id ||
    currentUser?.organization ||
    "";

  const initialOrgInfo = sourceDocument?.org || organization || {};
  const [orgInfo, setOrgInfo] = useState(initialOrgInfo);
  const orgName = orgInfo?.name || "Student Organization";
  const orgAcronym = orgInfo?.acronym || "";
  const orgCollege = orgInfo?.college || "";
  const preparedByName =
    sourceDocument?.createdBy?.name || currentUser?.name || "";

  const academicYear =
    storedPeriod.academicYear ||
    sourceDocument?.schoolYear ||
    activePeriod?.academicYear ||
    "";
  const [semester, setSemester] = useState(
    storedPeriod.semester ||
      sourceDocument?.semester ||
      activePeriod?.semester ||
      "1st Semester",
  );
  const [title, setTitle] = useState(
    sourceDocument?.title ||
      `${orgAcronym || "Organization"} Accomplishment Report`,
  );
  const [draft, setDraft] = useState(() => {
    if (!storedAccomplishment) return null;
    const snapshot = storedAccomplishment.reportSnapshot || {};
    return {
      stats: storedAccomplishment.stats || {},
      projects: snapshot.projects || [],
      activities: snapshot.activities || [],
      meetings: snapshot.meetings || [],
      resolutions: snapshot.resolutions || [],
      financials: snapshot.financials || null,
      narrative: {
        programs: storedAccomplishment.narrative?.programs || [],
        activities: storedAccomplishment.narrative?.activities || [],
        meetings: storedAccomplishment.narrative?.meetings || [],
        resolutions: storedAccomplishment.narrative?.resolutions || [],
      },
      period: storedAccomplishment.period || {},
    };
  });
  const [narrative, setNarrative] = useState(() => ({
    ...EMPTY_NARRATIVE,
    ...(storedAccomplishment?.narrative || {}),
  }));
  const [roster, setRoster] = useState([]);
  const [avatarMap, setAvatarMap] = useState({});
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [photosByActivity, setPhotosByActivity] = useState(() => {
    const groups = {};
    (storedAccomplishment?.photos || []).forEach((photo) => {
      const key = photo.activityKey || "general";
      if (!groups[key]) groups[key] = [];
      groups[key].push({
        id: String(photo._id || Math.random()),
        preview: resolveDocumentUrl(photo.path),
        caption: photo.caption || "",
        existing: true,
        activityTitle: photo.activityTitle || "",
      });
    });
    return groups;
  });
  const [rosterOverrides, setRosterOverrides] = useState(() => {
    const map = {};
    (storedAccomplishment?.rosterPhotos || []).forEach((photo) => {
      map[String(photo.memberId || photo._id)] = {
        id: String(photo._id || ""),
        preview: resolveDocumentUrl(photo.path),
        file: null,
        existing: true,
      };
    });
    return map;
  });

  const organizationId = orgId;

  const loadRoster = useCallback(async () => {
    if (!organizationId) return;
    setIsLoadingRoster(true);
    try {
      const response = await API.get(`/orgmembers/${organizationId}`);
      const list = Array.isArray(response) ? response : response?.data || [];
      const visible = list
        .filter((member) => {
          const role = String(member?.role || "").trim().toLowerCase();
          // Only officers appear on the report roster; regular members and the
          // dean are excluded.
          return role && role !== "member" && role !== "department dean";
        })
        .sort(
          (left, right) =>
            rosterRoleRank(left.role) - rosterRoleRank(right.role) ||
            String(left.name || "").localeCompare(String(right.name || "")),
        );
      setRoster(visible);
    } catch {
      setRoster([]);
    } finally {
      setIsLoadingRoster(false);
    }
  }, [organizationId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadRoster();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRoster]);

  useEffect(() => {
    if (roster.length === 0) return undefined;
    let cancelled = false;
    roster.forEach((member) => {
      const memberId = String(member._id || "");
      if (!memberId || !member.hasAvatar) return;
      loadMemberAvatar(memberId, member.avatarVersion).then((url) => {
        if (cancelled || !url) return;
        setAvatarMap((current) =>
          current[memberId] === url ? current : { ...current, [memberId]: url },
        );
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isViewMode, roster]);

  const stats = draft?.stats || storedAccomplishment?.stats || {};
  const financials = draft?.financials || null;
  const activities = draft?.activities || [];
  const meetings = draft?.meetings || [];
  const resolutions = draft?.resolutions || [];
  const narrativePrograms = draft?.narrative?.programs || [];

  const reportTitle =
    title.trim() ||
    `${orgAcronym || "Organization"} Accomplishment Report`;

  const totalPhotos = useMemo(
    () =>
      Object.values(photosByActivity).reduce(
        (sum, photos) => sum + photos.length,
        0,
      ),
    [photosByActivity],
  );

  const handleGenerate = async () => {
    if (!academicYear) {
      showToast("Select an academic year first.", "error");
      return;
    }
    setIsGenerating(true);
    try {
      const response = await API.get(
        "/organization-documents/accomplishment-draft",
        { params: { academicYear, semester } },
      );
      const data = response.data || response;
      setDraft(data);
      if (data.organization) setOrgInfo(data.organization);
      setNarrative((current) => ({
        ...EMPTY_NARRATIVE,
        ...(data.narrative || {}),
        challenges: current.challenges,
        recommendations: current.recommendations,
      }));
      if (!title.trim() && data.organization) {
        setTitle(
          `${data.organization.acronym || data.organization.name} Accomplishment Report`,
        );
      }
      showToast("Accomplishment report draft generated.", "success");
    } catch (error) {
      showToast(
        error.message || "Unable to generate the accomplishment report.",
        "error",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPhotos = async (activityKey, files) => {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    const existing = photosByActivity[activityKey]?.length || 0;
    if (existing + selected.length > MAX_PHOTOS_PER_ACTIVITY) {
      showToast(
        `Up to ${MAX_PHOTOS_PER_ACTIVITY} photos per activity or project.`,
        "error",
      );
      return;
    }

    const compressed = await Promise.all(
      selected.map((file) => compressImage(file)),
    );
    setPhotosByActivity((current) => {
      const next = { ...current };
      const list = [...(next[activityKey] || [])];
      compressed.forEach((file) => {
        list.push({
          id: `${Date.now()}-${Math.random()}`,
          file,
          preview: URL.createObjectURL(file),
          caption: "",
          existing: false,
          activityTitle: activityTitleFor(activityKey, draft),
        });
      });
      next[activityKey] = list;
      return next;
    });
  };

  const handlePhotoCaption = (activityKey, photoId, caption) => {
    setPhotosByActivity((current) => ({
      ...current,
      [activityKey]: (current[activityKey] || []).map((photo) =>
        photo.id === photoId ? { ...photo, caption } : photo,
      ),
    }));
  };

  const handleRemovePhoto = (activityKey, photoId) => {
    setPhotosByActivity((current) => ({
      ...current,
      [activityKey]: (current[activityKey] || []).filter(
        (photo) => photo.id !== photoId,
      ),
    }));
  };

  const handleRosterPhoto = async (member, file) => {
    if (!file) return;
    const compressed = await compressImage(file, {
      maxSize: MAX_ROSTER_PHOTO_SIZE,
      quality: 0.85,
    });
    setRosterOverrides((current) => ({
      ...current,
      [String(member._id)]: {
        id: current[String(member._id)]?.id || "",
        preview: URL.createObjectURL(compressed),
        file: compressed,
        existing: false,
      },
    }));
  };

  const handleResetRosterPhoto = (memberId) => {
    setRosterOverrides((current) => {
      const next = { ...current };
      delete next[memberId];
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!draft) {
      showToast("Generate the report before submitting.", "error");
      return;
    }
    setIsSubmitting(true);
    try {
      const form = new FormData();
      form.append("documentType", "Annual Report");
      form.append("title", reportTitle);
      form.append("schoolYear", academicYear);
      form.append("semester", semester);
      form.append(
        "accomplishment",
        JSON.stringify({
          generatedAt: draft.generatedAt || new Date().toISOString(),
          period: { academicYear, semester },
          narrative,
          stats: draft.stats || stats,
          reportSnapshot: {
            projects: draft.projects || [],
            activities: draft.activities || [],
            meetings: draft.meetings || [],
            resolutions: draft.resolutions || [],
            financials: draft.financials || null,
          },
        }),
      );

      const retainedPhotoIds = [];
      const photoMeta = [];
      Object.entries(photosByActivity).forEach(([activityKey, photos]) => {
        photos.forEach((photo, index) => {
          if (photo.existing) {
            retainedPhotoIds.push(photo.id);
            return;
          }
          if (!photo.file) return;
          form.append("accomplishmentPhotos", photo.file);
          photoMeta.push({
            activityKey,
            activityTitle: photo.activityTitle || activityTitleFor(activityKey, draft),
            caption: photo.caption || "",
            order: index,
          });
        });
      });
      form.append("photoMeta", JSON.stringify(photoMeta));
      form.append("retainedPhotoIds", JSON.stringify(retainedPhotoIds));

      const retainedRosterIds = [];
      const rosterMeta = [];
      roster.forEach((member) => {
        const override = rosterOverrides[String(member._id)];
        if (!override) return;
        if (override.existing) {
          retainedRosterIds.push(override.id);
          return;
        }
        if (!override.file) return;
        form.append("rosterPhotos", override.file);
        rosterMeta.push({
          memberId: String(member._id),
          name: member.name || "",
          role: member.role || "",
        });
      });
      form.append("rosterMeta", JSON.stringify(rosterMeta));
      form.append("retainedRosterPhotoIds", JSON.stringify(retainedRosterIds));

      const response =
        mode === "edit" && sourceDocument?._id
          ? await API.put(`/organization-documents/${sourceDocument._id}`, form)
          : await API.post("/organization-documents", form);

      showToast(
        mode === "edit"
          ? "Accomplishment report updated."
          : "Accomplishment report submitted for review.",
        "success",
      );
      onSaved?.(response.data || null);
      onClose?.();
    } catch (error) {
      showToast(
        error.message || "Unable to save the accomplishment report.",
        "error",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!previewRef.current || isDownloading) return;
    setIsDownloading(true);
    try {
      const safeYear = (academicYear || "AY").replace(/\s+/g, "");
      const safeSemester = (semester || "Semester").replace(/\s+/g, "");
      await downloadFolioPdf(
        previewRef.current,
        `${orgAcronym || "Organization"}-Accomplishment-Report-AY${safeYear}-${safeSemester}.pdf`,
        {
          title: `${orgAcronym || "Organization"} Accomplishment Report`,
          periodLabel: `AY ${academicYear || "-"} | ${semester || "-"}`,
          orgLabel: orgAcronym || orgName,
        },
      );
      showToast("Accomplishment report downloaded.", "success");
    } catch (error) {
      console.error("Unable to download the accomplishment report:", error);
      showToast("Unable to generate the PDF. Please try again.", "error");
    } finally {
      setIsDownloading(false);
    }
  };

  const updateNarrative = (field, value) => {
    setNarrative((current) => ({ ...current, [field]: value }));
  };

  const activityOptions = useMemo(() => {
    const options = (draft?.activities || []).map((activity) => ({
      key: activity.key,
      title: activity.title,
      dateLabel: activity.dateLabel,
    }));
    (draft?.meetings || []).forEach((meeting) => {
      options.push({
        key: meeting.key,
        title: meeting.title,
        dateLabel: meeting.dateLabel,
      });
    });
    options.push({ key: "general", title: "Other supporting photos" });
    return options;
  }, [draft]);

  const inputClass =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-[#4A0E17] focus:outline-none focus:ring-2 focus:ring-[#4A0E17]/10";
  const labelClass =
    "text-[11.5px] font-extrabold uppercase tracking-wide text-slate-400";
  const textareaClass =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-[1.65] text-slate-700 focus:border-[#4A0E17] focus:outline-none focus:ring-2 focus:ring-[#4A0E17]/10";

  return (
    <div className="accomplishment-print-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6">
      <div className="w-full max-w-6xl rounded-2xl bg-white shadow-2xl">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <p className="text-[11.5px] font-black uppercase tracking-[0.18em] text-[#9A6F16]">
              Accomplishment Report
            </p>
            <h2 className="text-base font-extrabold text-[#4A0E17]">
              {isViewMode
                ? sourceDocument?.title || "Generated report"
                : mode === "edit"
                  ? "Edit generated report"
                  : "Generate accomplishment report"}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloading || (!draft && !storedAccomplishment)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-black text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDownloading ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              PDF
            </button>
            <button
              type="button"
              onClick={() => printFolioReport()}
              disabled={!draft && !storedAccomplishment}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-black text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
              aria-label="Close accomplishment report"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="space-y-5 p-5">
          {!isViewMode && (
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="block">
                  <span className={labelClass}>Academic Year</span>
                  <div className="mt-1 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">
                    AY {academicYear || "-"}
                  </div>
                </div>
                <label className="block">
                  <span className={labelClass}>Semester</span>
                  <select
                    value={semester}
                    onChange={(event) => setSemester(event.target.value)}
                    className={`mt-1 ${inputClass}`}
                  >
                    {ACADEMIC_PERIOD_SEMESTERS.map((term) => (
                      <option key={term} value={term}>
                        {term}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block lg:col-span-2">
                  <span className={labelClass}>Report title</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    className={`mt-1 ${inputClass}`}
                    placeholder="Accomplishment Report"
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4A0E17] px-3.5 py-2 text-[11px] font-black text-white hover:bg-[#601520] disabled:opacity-60"
                >
                  {isGenerating ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {draft ? "Regenerate draft" : "Generate draft"}
                </button>
                <p className="text-[11.5px] font-semibold text-slate-500">
                  Auto-generated from the approved plan, activities, meetings,
                  resolutions, and financial records. Edit any paragraph before
                  submitting.
                </p>
              </div>
            </section>
          )}

          {!draft && !storedAccomplishment ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center text-xs font-semibold text-slate-500">
              Select the academic period, then generate the draft to preview the
              report.
            </div>
          ) : (
            <>
              <section className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#4A0E17]">
                    Narrative sections
                  </h3>
                  <div className="mt-3 space-y-3">
                    {[
                      ["introduction", "Introduction"],
                      ["highlights", "Highlights and outcomes"],
                      ["challenges", "Challenges encountered"],
                      ["recommendations", "Recommendations"],
                      ["conclusion", "Conclusion"],
                    ].map(([field, label]) => (
                      <label key={field} className="block">
                        <span className={labelClass}>{label}</span>
                        <textarea
                          rows={field === "challenges" || field === "recommendations" ? 3 : 4}
                          value={narrative[field] || ""}
                          onChange={(event) =>
                            updateNarrative(field, event.target.value)
                          }
                          disabled={isViewMode}
                          className={`mt-1 ${textareaClass}`}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#4A0E17]">
                    Proof photos
                  </h3>
                  <p className="mt-1 text-[11.5px] font-semibold text-slate-500">
                    Up to {MAX_PHOTOS_PER_ACTIVITY} photos per activity or
                    project. Captions appear under each photo.
                  </p>
                  <div className="mt-3 max-h-96 space-y-3 overflow-y-auto pr-1">
                    {activityOptions.map((option) => {
                      const photos = photosByActivity[option.key] || [];
                      return (
                        <div
                          key={option.key}
                          className="rounded-lg border border-slate-200 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[11px] font-extrabold text-slate-700">
                                {option.title}
                              </p>
                              {option.dateLabel && (
                                <p className="text-[11.5px] text-slate-400">
                                  {option.dateLabel}
                                </p>
                              )}
                            </div>
                            {!isViewMode && (
                              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11.5px] font-bold text-slate-600 hover:border-[#4A0E17] hover:text-[#4A0E17]">
                                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                                Add photos ({photos.length}/{MAX_PHOTOS_PER_ACTIVITY})
                                <input
                                  type="file"
                                  accept={RESOLUTION_IMAGE_ACCEPT}
                                  multiple
                                  className="hidden"
                                  onChange={(event) => {
                                    handleAddPhotos(option.key, event.target.files);
                                    event.target.value = "";
                                  }}
                                />
                              </label>
                            )}
                          </div>
                          {photos.length > 0 && (
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              {photos.map((photo) => (
                                <PhotoSlot
                                  key={photo.id}
                                  photo={photo}
                                  disabled={isViewMode}
                                  onCaption={(value) =>
                                    handlePhotoCaption(option.key, photo.id, value)
                                  }
                                  onRemove={() =>
                                    handleRemovePhoto(option.key, photo.id)
                                  }
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-[11.5px] font-semibold text-slate-400">
                    {totalPhotos} photo{totalPhotos === 1 ? "" : "s"} attached
                  </p>
                </div>
              </section>

              {!isViewMode && roster.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#4A0E17]">
                    Officer roster photos
                  </h3>
                  <p className="mt-1 text-[11.5px] font-semibold text-slate-500">
                    Photos come from the member profiles. Replace a photo for
                    this report only when needed.
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {roster.map((member) => {
                      const memberId = String(member._id || "");
                      const override = rosterOverrides[memberId];
                      const preview =
                        override?.preview || avatarMap[memberId] || "";
                      return (
                        <div
                          key={memberId}
                          className="flex items-center gap-2 rounded-lg border border-slate-200 p-2"
                        >
                          {preview ? (
                            <img
                              src={preview}
                              alt={member.name}
                              className="h-10 w-10 rounded-full object-cover"
                            />
                          ) : (
                            <span className="grid h-10 w-10 place-items-center rounded-full bg-[#4A0E17]/10 text-[11px] font-black text-[#4A0E17]">
                              {initialsOf(member.name)}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[11px] font-bold text-slate-700">
                              {member.name}
                            </p>
                            <p className="truncate text-[11.5px] text-slate-400">
                              {member.role}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <label className="cursor-pointer text-[11.5px] font-bold text-[#4A0E17] hover:underline">
                              Replace
                              <input
                                type="file"
                                accept={RESOLUTION_IMAGE_ACCEPT}
                                className="hidden"
                                onChange={(event) => {
                                  handleRosterPhoto(
                                    member,
                                    event.target.files?.[0],
                                  );
                                  event.target.value = "";
                                }}
                              />
                            </label>
                            {override && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleResetRosterPhoto(memberId)
                                }
                                className="text-[11.5px] font-bold text-rose-700 hover:underline"
                              >
                                Use system photo
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {isLoadingRoster && (
                    <p className="mt-2 text-[11.5px] font-semibold text-slate-400">
                      Loading roster...
                    </p>
                  )}
                </section>
              )}

              <section className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-4">
                <div
                  ref={previewRef}
                  className="accomplishment-print-root mx-auto bg-white shadow-md"
                  style={{
                    width: `${FOLIO_WIDTH_PX}px`,
                    letterSpacing: "normal",
                    wordSpacing: "normal",
                  }}
                >
                  <div
                    className="flex flex-col justify-between overflow-hidden border-b-2 border-[#4A0E17] p-[14mm]"
                    style={{ height: `${FOLIO_HEIGHT_PX}px` }}
                  >
                    <div>
                      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
                        <div className="flex shrink-0 items-center gap-1.5">
                          <img
                            src="/marsu.png"
                            alt="Marinduque State University seal"
                            className="h-[16mm] w-[16mm] object-contain"
                          />
                          <img
                            src="/cics.png"
                            alt="College of Information and Computing Sciences seal"
                            className="h-[16mm] w-[16mm] object-contain"
                          />
                        </div>
                        <div className="text-center font-sans leading-tight text-slate-950">
                          <p className="text-[11px] font-black uppercase tracking-tight">
                            Republic of the Philippines
                          </p>
                          <p className="text-[13px] font-black uppercase tracking-tight">
                            Marinduque State University
                          </p>
                          <p className="text-[11.5px] font-bold uppercase tracking-tight">
                            {orgCollege ||
                              "College of Information and Computing Sciences"}
                          </p>
                          <p className="mt-0.5 text-[9px] font-semibold text-slate-600">
                            Panfilo M. Manguerra Sr. Rd., Tanza, Boac, Marinduque
                          </p>
                          <p className="mt-0.5 text-[11px] font-black uppercase text-[#4A0E17]">
                            {orgName}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center justify-end">
                          <img
                            src="/logo.png"
                            alt="SOMIS logo"
                            className="h-[16mm] w-[16mm] object-contain"
                          />
                        </div>
                      </div>

                      <div className="mt-[52mm] text-center font-sans">
                        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500">
                          {orgAcronym || "Student Organization"}
                        </p>
                        <h1 className="mt-2 text-[30px] font-black uppercase tracking-[0.08em] text-[#4A0E17]">
                          Accomplishment Report
                        </h1>
                        <p className="mt-1 text-[15px] font-bold text-slate-700">
                          AY {academicYear || "-"} | {semester || "-"}
                        </p>
                      </div>
                    </div>

                    <div className="mx-auto w-full max-w-[120mm] space-y-8 text-center font-sans">
                      <div>
                        <p className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">
                          Submitted under the administration of
                        </p>
                        <p className="mt-3 text-[13px] font-black uppercase text-slate-900">
                          {roster.find(
                            (member) =>
                              String(member.role || "").toLowerCase() ===
                              "president",
                          )?.name ||
                            sourceDocument?.createdBy?.name ||
                            currentUser?.name ||
                            orgAcronym}
                        </p>
                        <p className="text-[11.5px] font-semibold text-slate-500">
                          Organization President
                        </p>
                      </div>
                      <div>
                        <p className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">
                          Submitted to
                        </p>
                        <p className="mt-3 text-[13px] font-black uppercase text-slate-900">
                          Office of the Vice President
                        </p>
                        <p className="text-[13px] font-black uppercase text-slate-900">
                          Student Affairs and Services
                        </p>
                      </div>
                      <p
                        className="text-center font-sans text-[10px] font-medium text-slate-400"
                        style={{ letterSpacing: "normal", wordSpacing: "normal" }}
                      >
                        Generated from SOMIS records on{" "}
                        {formatLongDate(draft?.generatedAt || new Date())}
                      </p>
                    </div>
                  </div>

                  <div
                    className="break-before-page overflow-hidden p-[14mm] font-sans text-slate-900"
                    style={{ minHeight: `${FOLIO_HEIGHT_PX - 140}px` }}
                  >
                    <h2 className="border-b-2 border-[#4A0E17] pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                      Officer Roster
                    </h2>
                    <p className="mt-1 text-[11px] font-semibold text-slate-500">
                      {orgName} | AY {academicYear || "-"} |{" "}
                      {semester || "-"}
                    </p>
                    {roster.length === 0 ? (
                      <p className="mt-6 text-[11.5px] text-slate-500">
                        The officer roster is not available for this report.
                      </p>
                    ) : (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {roster.map((member) => {
                          const memberId = String(member._id || "");
                          const override = rosterOverrides[memberId];
                          const preview =
                            override?.preview || avatarMap[memberId] || "";
                          return (
                            <div
                              key={memberId}
                              className="flex items-center gap-2 border border-slate-200 p-2"
                            >
                              {preview ? (
                                <img
                                  src={preview}
                                  alt={member.name}
                                  className="h-[18mm] w-[18mm] rounded object-cover"
                                />
                              ) : (
                                <span className="grid h-[18mm] w-[18mm] place-items-center rounded bg-[#4A0E17]/10 text-[11px] font-black text-[#4A0E17]">
                                  {initialsOf(member.name)}
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="truncate text-[10.5px] font-black uppercase text-slate-900">
                                  {member.name}
                                </p>
                                <p className="text-[10px] font-semibold text-[#4A0E17]">
                                  {member.role}
                                </p>
                                <p className="text-[9.5px] text-slate-500">
                                  {[member.program, member.year, member.section]
                                    .filter(Boolean)
                                    .join(" | ") || "Member"}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-8 p-[14mm] font-sans text-slate-900">
                    <div className="border-b-2 border-[#4A0E17] pb-2 text-center">
                      <p className="text-[11.5px] font-black uppercase tracking-[0.18em]">
                        {orgAcronym || orgName}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-600">
                        AY {academicYear || "-"} | {semester || "-"} |{" "}
                        {reportTitle}
                      </p>
                    </div>

                    <section>
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        I. Introduction
                      </h2>
                      <p className="mt-2 whitespace-pre-line text-[13.5px] leading-[1.65]">
                        {narrative.introduction || "No introduction yet."}
                      </p>
                      {narrative.highlights && (
                        <>
                          <p className="mt-3 text-[11px] font-black uppercase tracking-wide text-slate-600">
                            Highlights and outcomes
                          </p>
                          <p className="mt-1 whitespace-pre-line text-[13.5px] leading-[1.65]">
                            {narrative.highlights}
                          </p>
                        </>
                      )}
                    </section>

                    {stats && Object.keys(stats).length > 0 && (
                      <section className="grid grid-cols-3 gap-2 text-center">
                        {[
                          ["Programs and services", stats.programs],
                          ["Projects", stats.projects],
                          ["Activities", stats.activities],
                          ["Meetings", stats.meetings],
                          ["Resolutions", stats.resolutions],
                          ["Participants", stats.participants],
                        ].map(([label, value]) => (
                          <div
                            key={label}
                            className="border border-[#4A0E17]/15 border-t-2 border-t-[#D4AF37] bg-[#4A0E17]/[0.03] px-2.5 py-2.5"
                          >
                            <p className="text-[18px] font-black text-[#4A0E17]">
                              {Number(value || 0).toLocaleString("en-PH")}
                            </p>
                            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                              {label}
                            </p>
                          </div>
                        ))}
                      </section>
                    )}

                    <section>
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        II. Programs and Services Implemented
                      </h2>
                      {narrativePrograms.length === 0 ? (
                        <p className="mt-2 text-[13.5px] leading-[1.65]">
                          No approved Organization Plan projects were recorded
                          for this period.
                        </p>
                      ) : (
                        <div className="mt-2 space-y-3">
                          {narrativePrograms.map((program) => (
                            <div
                              key={program.key}
                              className="break-inside-avoid rounded border border-slate-200 p-3"
                            >
                              <p className="text-[13.5px] font-black uppercase text-slate-800">
                                {program.heading}
                              </p>
                              <p className="mt-1 text-[11.5px] leading-[1.65]">
                                {program.paragraph}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <section>
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        III. Activities Conducted
                      </h2>
                      {activities.length === 0 ? (
                        <p className="mt-2 text-[13.5px] leading-[1.65]">
                          No activities were recorded for this period.
                        </p>
                      ) : (
                        <table className="mt-2 w-full table-fixed border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-[#4A0E17]/10 text-[#4A0E17]">
                              <th className="w-[24%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Activity
                              </th>
                              <th className="w-[14%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Date
                              </th>
                              <th className="w-[16%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Venue
                              </th>
                              <th className="w-[46%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Highlights
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {activities.map((activity, index) => (
                              <tr
                                key={activity.key}
                                className={`align-top ${index % 2 === 1 ? "bg-slate-50/70" : ""}`}
                              >
                                <td className="border border-slate-300 px-3 py-2 font-bold">
                                  {activity.title}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {activity.dateLabel}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {activity.venue || "-"}
                                </td>
                                <td className="border border-slate-300 px-3 py-2 leading-[1.65]">
                                  {activity.description ||
                                    draft?.narrative?.activities?.find(
                                      (entry) => entry.key === activity.key,
                                    )?.sentence ||
                                    "-"}
                                  {activity.presentCount > 0
                                    ? ` ${activity.presentCount} verified participants attended.`
                                    : ""}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </section>

                    <section>
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        IV. Photo Documentation
                      </h2>
                      {totalPhotos === 0 ? (
                        <p className="mt-2 text-[13.5px] leading-[1.65]">
                          No proof photos were attached to this report.
                        </p>
                      ) : (
                        <div className="mt-2 space-y-4">
                          {Object.entries(photosByActivity).map(
                            ([activityKey, photos]) =>
                              photos.length > 0 && (
                                <div
                                  key={activityKey}
                                  className="break-inside-avoid"
                                >
                                  <p className="text-[11.5px] font-black uppercase text-slate-700">
                                    {activityTitleFor(activityKey, draft)}
                                  </p>
                                  <div className="mt-1 grid grid-cols-3 gap-2">
                                    {photos.map((photo) => (
                                      <figure key={photo.id}>
                                        <img
                                          src={photo.preview}
                                          alt={photo.caption || "Proof photo"}
                                          className="h-[42mm] w-full rounded border border-[#4A0E17]/25 object-cover"
                                        />
                                        {photo.caption && (
                                          <figcaption className="mt-0.5 text-center text-[9.5px] italic text-[#4A0E17]">
                                            {photo.caption}
                                          </figcaption>
                                        )}
                                      </figure>
                                    ))}
                                  </div>
                                </div>
                              ),
                          )}
                        </div>
                      )}
                    </section>

                    <section>
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        V. Meetings Conducted
                      </h2>
                      {meetings.length === 0 ? (
                        <p className="mt-2 text-[13.5px] leading-[1.65]">
                          No meetings were recorded for this period.
                        </p>
                      ) : (
                        <table className="mt-2 w-full table-fixed border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-[#4A0E17]/10 text-[#4A0E17]">
                              <th className="w-[38%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Meeting
                              </th>
                              <th className="w-[16%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Date
                              </th>
                              <th className="w-[24%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Venue
                              </th>
                              <th className="w-[22%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Attendance
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {meetings.map((meeting, index) => (
                              <tr
                                key={meeting.key}
                                className={`align-top ${index % 2 === 1 ? "bg-slate-50/70" : ""}`}
                              >
                                <td className="border border-slate-300 px-3 py-2 font-bold">
                                  {meeting.title}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {meeting.dateLabel}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {meeting.venue || "-"}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {meeting.presentCount} present
                                  {meeting.invitedCount > 0
                                    ? ` of ${meeting.invitedCount}`
                                    : ""}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </section>

                    <section>
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        VI. Resolutions Passed
                      </h2>
                      {resolutions.length === 0 ? (
                        <p className="mt-2 text-[13.5px] leading-[1.65]">
                          No adopted resolutions were recorded for this period.
                        </p>
                      ) : (
                        <table className="mt-2 w-full table-fixed border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-[#4A0E17]/10 text-[#4A0E17]">
                              <th className="w-[18%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Number
                              </th>
                              <th className="w-[52%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Title
                              </th>
                              <th className="w-[30%] border border-slate-300 px-3 py-2 text-left font-black uppercase">
                                Adopted
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {resolutions.map((resolution, index) => (
                              <tr
                                key={resolution.key}
                                className={`align-top ${index % 2 === 1 ? "bg-slate-50/70" : ""}`}
                              >
                                <td className="border border-slate-300 px-3 py-2 font-bold">
                                  {resolution.number || "-"}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {resolution.title}
                                </td>
                                <td className="border border-slate-300 px-3 py-2">
                                  {resolution.dateLabel || "-"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </section>

                    {financials && (
                      <section>
                        <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                          VII. Financial Highlights
                        </h2>
                        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {[
                            ["Total budget", financials.totalBudget],
                            ["Collected", financials.totalCollected],
                            ["Disbursed", financials.totalDisbursed],
                            ["Available", financials.available],
                          ].map(([label, value]) => (
                            <div
                              key={label}
                              className="border border-slate-200 px-3 py-2.5"
                            >
                              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                                {label}
                              </p>
                              <p className="text-[11.5px] font-black text-slate-800">
                                PHP {formatPeso(value)}
                              </p>
                            </div>
                          ))}
                        </div>
                        <p className="mt-1 text-[9px] font-semibold text-slate-500">
                          Budget utilization: {financials.utilization || 0}% of
                          the approved plan budget.
                        </p>
                      </section>
                    )}

                    <section className="break-inside-avoid">
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        VIII. Challenges and Recommendations
                      </h2>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <div className="border-l-2 border-amber-400 bg-amber-50/60 p-2">
                          <p className="text-[10px] font-black uppercase tracking-wide text-amber-800">
                            Challenges encountered
                          </p>
                          <p className="mt-1 whitespace-pre-line text-[11.5px] leading-[1.65] text-slate-800">
                            {narrative.challenges ||
                              "No challenges were recorded for this period."}
                          </p>
                        </div>
                        <div className="border-l-2 border-emerald-400 bg-emerald-50/60 p-2">
                          <p className="text-[10px] font-black uppercase tracking-wide text-emerald-800">
                            Recommendations
                          </p>
                          <p className="mt-1 whitespace-pre-line text-[11.5px] leading-[1.65] text-slate-800">
                            {narrative.recommendations ||
                              "No recommendations were recorded for this period."}
                          </p>
                        </div>
                      </div>
                    </section>

                    <section className="break-inside-avoid">
                      <h2 className="border-b-2 border-[#4A0E17]/15 pb-1 text-[15px] font-black uppercase tracking-wide text-[#4A0E17]">
                        IX. Conclusion
                      </h2>
                      <p className="mt-2 whitespace-pre-line text-[13.5px] leading-[1.65]">
                        {narrative.conclusion || "No conclusion yet."}
                      </p>
                    </section>

                    <section className="break-inside-avoid mt-10 grid grid-cols-3 gap-6 text-center text-[11px]">
                      <div>
                        <p className="font-black uppercase tracking-wide text-slate-500">
                          Prepared by
                        </p>
                        <p className="mt-8 border-t border-slate-400 pt-1 font-bold text-slate-800">
                          {preparedByName || "______________________"}
                        </p>
                        <p className="text-[9.5px] text-slate-500">
                          Organization Secretary
                        </p>
                      </div>
                      <div>
                        <p className="font-black uppercase tracking-wide text-slate-500">
                          Noted by
                        </p>
                        <p className="mt-8 border-t border-slate-400 pt-1 font-bold text-slate-800">
                          {roster.find(
                            (member) =>
                              String(member.role || "").toLowerCase() ===
                              "president",
                          )?.name || "______________________"}
                        </p>
                        <p className="text-[9.5px] text-slate-500">
                          Organization President
                        </p>
                      </div>
                      <div>
                        <p className="font-black uppercase tracking-wide text-slate-500">
                          Reviewed by
                        </p>
                        <p className="mt-8 border-t border-slate-400 pt-1 font-bold text-slate-800">
                          {roster.find((member) =>
                            String(member.role || "")
                              .toLowerCase()
                              .includes("adviser"),
                          )?.name || "______________________"}
                        </p>
                        <p className="text-[9.5px] text-slate-500">
                          Faculty Adviser
                        </p>
                      </div>
                    </section>

                    <p className="border-t border-[#4A0E17]/15 pt-2 text-center text-[9.5px] text-slate-400">
                      Generated from SOMIS records. Page breaks are applied when
                      the report is exported to PDF.
                    </p>
                  </div>
                </div>
              </section>

              {!isViewMode && (
                <div className="flex flex-col items-stretch justify-end gap-2 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={isSubmitting || !draft}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-black text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {mode === "edit"
                      ? "Save changes"
                      : "Submit for review"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
