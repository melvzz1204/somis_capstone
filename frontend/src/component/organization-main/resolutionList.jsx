import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import API from "../../api/axios";
import { formatCollectionReason } from "../../util/collectionReasons";
import { useRealtimeRefresh } from "../../util/useRealtimeRefresh";
import { useAcademicPeriods } from "../../util/useAcademicPeriods";
import {
  getAcademicPeriodDateRange,
  getPeriodState,
  isPeriodReadOnly,
} from "../../util/academicPeriod";
import PeriodSelector, { ArchivedPeriodNote } from "./PeriodSelector";
import ResolutionDocumentModal from "./resolutionDocumentModal";
import ResolutionRejectionModal from "./resolutionRejectionModal";
import FundSourceBreakdown from "./fundSourceBreakdown";
import {
  PENDING_REVIEWER_BY_STATUS,
  formatActivityCategory,
  getFundingTotal,
  getFundSources,
  getRejectionReview,
  getStatusClass,
  isTerminal,
} from "../../util/resolutionStatus";

const apiOrigin = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1"
).replace(/\/api\/v1\/?$/, "");

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Not set";

const formatCurrency = (value) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(value || 0));

const pendingReviewerLabel = {
  president: "organization president",
  adviser: "faculty adviser",
  dean: "department dean",
};

const reviewHistory = [
  ["presidentReview", "Organization President"],
  ["adviserReview", "Faculty Adviser"],
  ["deanReview", "Department Dean"],
  ["directorReview", "Director"],
  ["ovpsasReview", "OVPSAS"],
];


export default function ResolutionList({
  resolutions,
  isLoading,
  deletingId,
  submittingId,
  resubmittingId,
  onCreate,
  onEdit,
  onSubmit,
  onResubmit,
  onDelete,
  onRefresh,
}) {
  const [view, setView] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedResolution, setSelectedResolution] = useState(null);
  const [rejectionResolution, setRejectionResolution] = useState(null);
  const [expandedResolutions, setExpandedResolutions] = useState(
    () => new Set(),
  );
  const [planStatus, setPlanStatus] = useState({
    approved: null,
    academicYear: "",
  });

  const loadPlanStatus = useCallback(async () => {
    try {
      const response = await API.get("/organization-documents/plan-status");
      setPlanStatus({
        approved: Boolean(response?.data?.approved),
        academicYear: response?.data?.academicYear || "",
      });
    } catch {
      // The backend still enforces the gate; leave the list usable when the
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

  const toggleResolutionExpanded = (resolutionId) => {
    setExpandedResolutions((current) => {
      const next = new Set(current);
      if (next.has(resolutionId)) next.delete(resolutionId);
      else next.add(resolutionId);
      return next;
    });
  };

  const views = useMemo(
    () => [
      { key: "all", label: "All", count: resolutions.length },
      {
        key: "Draft",
        label: "Draft",
        count: resolutions.filter((item) => item.status === "Draft").length,
      },
      {
        key: "Submitted",
        label: "In Review",
        count: resolutions.filter((item) =>
          [
            "Submitted",
            "Pending Adviser Review",
            "Pending Dean Review",
            "Pending Director Review",
            "Pending OVPSAS Approval",
          ].includes(item.status),
        ).length,
      },
      {
        key: "Adopted",
        label: "Adopted",
        count: resolutions.filter((item) => item.status === "Adopted").length,
      },
      {
        key: "Rejected",
        label: "Rejected",
        count: resolutions.filter((item) => item.status === "Rejected").length,
      },
    ],
    [resolutions],
  );

  const { periods: academicPeriods, active: catalogActivePeriod } =
    useAcademicPeriods();
  const [selectedPeriod, setSelectedPeriod] = useState(null);
  const effectivePeriod = selectedPeriod || catalogActivePeriod;
  const periodState = getPeriodState(effectivePeriod, catalogActivePeriod);
  const isReadOnlyPeriod = isPeriodReadOnly(
    effectivePeriod,
    catalogActivePeriod,
  );
  const periodRange = getAcademicPeriodDateRange(effectivePeriod);

  const visibleResolutions = useMemo(() => {
    let filtered = resolutions;
    if (periodRange) {
      filtered = filtered.filter((item) => {
        const time = new Date(item.createdAt).getTime();
        return (
          time >= periodRange.start.getTime() && time < periodRange.end.getTime()
        );
      });
    }
    if (view === "Submitted") {
      filtered = filtered.filter((item) =>
        [
          "Submitted",
          "Pending Adviser Review",
          "Pending Dean Review",
          "Pending Director Review",
          "Pending OVPSAS Approval",
        ].includes(item.status),
      );
    } else if (view !== "all") {
      filtered = filtered.filter((item) => item.status === view);
    }

    const query = searchQuery.trim().toLowerCase();
    if (!query) return filtered;

    return filtered.filter((item) => {
      const proposal = item.activityProposal || {};
      const haystack = [
        item.title,
        item.subject,
        item.resolutionNumber,
        item.baseResolutionNumber,
        item.status,
        proposal.proposalTitle,
        proposal.activityCategory,
        proposal.activityCategoryOther,
        item.meeting?.title,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [view, resolutions, searchQuery, periodRange]);

  if (isLoading) {
    return (
      <div className="border border-slate-200 bg-white px-6 py-12 text-center text-xs font-semibold text-slate-500">
        Loading resolutions...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {academicPeriods.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <PeriodSelector
            periods={academicPeriods}
            value={effectivePeriod || { academicYear: "", semester: "" }}
            onChange={setSelectedPeriod}
            className="w-full sm:w-80"
          />
          <ArchivedPeriodNote
            visible={isReadOnlyPeriod}
            state={periodState}
          />
        </div>
      )}
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
          <svg
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M21 21l-4.35-4.35M10 18a8 8 0 110-16 8 8 0 010 16z"
            />
          </svg>
        </span>
        <input
          type="text"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search title, number, subject..."
          aria-label="Search resolutions"
          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-9 text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:border-[#4A0E17]/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4A0E17]/10"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-sm font-bold leading-none text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            ×
          </button>
        )}
      </div>
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-base font-bold text-[#4A0E17]">Resolutions</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Draft resolutions from held meetings and route them through
            president, adviser, dean, director, and OVPSAS approval.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-[#4A0E17]"
            >
              Refresh
            </button>
          )}
          <button
            type="button"
            onClick={onCreate}
            disabled={planRequired || isReadOnlyPeriod}
            title={
              planRequired
                ? "Approve the Organization Plan before creating resolutions"
                : isReadOnlyPeriod
                  ? periodState === "closed"
                    ? "Closed semester is read-only. Switch to the current semester to create a resolution."
                    : "Archived academic year is read-only. Switch to the current academic year to create a resolution."
                  : undefined
            }
            className="rounded-lg bg-[#4A0E17] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
          >
            + Create Resolution
          </button>
        </div>
      </div>

      {planRequired && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-xs font-extrabold text-amber-900">
            Organization Plan required
          </p>
          <p className="mt-1 text-[11px] leading-5 text-amber-800">
            The Organization Plan for AY {planStatus.academicYear} must be
            approved before creating resolutions. Open the Organization Plan tab
            to submit or review it.
          </p>
        </div>
      )}

      <div
        className="inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-1"
        role="tablist"
        aria-label="Resolution views"
      >
        {views.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={view === item.key}
            onClick={() => setView(item.key)}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
              view === item.key
                ? "bg-[#4A0E17] text-white shadow-sm"
                : "text-slate-600 hover:bg-white"
            }`}
          >
            {item.label} ({item.count})
          </button>
        ))}
      </div>

      {visibleResolutions.length === 0 ? (
        <div className="border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <p className="text-sm font-bold text-slate-700">
            {searchQuery.trim()
              ? `No resolutions found for "${searchQuery.trim()}"`
              : "No resolutions in this view"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {searchQuery.trim()
              ? "Try a different keyword or clear the search to see all resolutions in this view."
              : "Create a resolution from a concluded meeting to begin the approval chain."}
          </p>
          {searchQuery.trim() && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 rounded-lg border border-[#4A0E17]/30 px-4 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
            >
              Clear search
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6 rounded-2xl border border-slate-200/70 bg-slate-100/70 p-4 sm:p-5">
          {visibleResolutions.map((resolution) => {
            const proposal = resolution.activityProposal || {};
            const editable =
              !isReadOnlyPeriod &&
              ["Draft", "Submitted"].includes(resolution.status);
            const isDraft = resolution.status === "Draft";
            const isRejected = resolution.status === "Rejected";
            const pendingReviewer =
              PENDING_REVIEWER_BY_STATUS[resolution.status];
            const fundSources = getFundSources(resolution.activityProposal);
            const fundingTotal = getFundingTotal(resolution.activityProposal);
            const basisTotals = fundSources.reduce((totals, source) => {
              totals[source.basis] =
                (totals[source.basis] || 0) + source.amount;
              return totals;
            }, {});
            const isExpanded = expandedResolutions.has(resolution._id);

            return (
              <article
                key={resolution._id}
                className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-extrabold text-[#4A0E17]">
                        {resolution.title}
                      </h4>
                      {resolution.resolutionNumber && (
                        <span className="rounded-md border border-[#4A0E17]/20 bg-[#4A0E17]/5 px-2 py-0.5 text-[10px] font-bold text-[#4A0E17]">
                          {resolution.resolutionNumber}
                        </span>
                      )}
                      {(resolution.resubmitCount || 0) > 0 && (
                        <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-800">
                          RE{resolution.resubmitCount}
                        </span>
                      )}
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${getStatusClass(
                          resolution.status,
                        )}`}
                      >
                        {resolution.status}
                      </span>
                      {(resolution.plan?.programService ||
                        resolution.plan?.projectTitle) && (
                        <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          {resolution.plan.programService
                            ? `Program / Service: ${resolution.plan.programService}`
                            : `Plan: ${String(
                                resolution.plan.projectTitle,
                              ).split("\n")[0]}`}
                        </span>
                      )}
                    </div>
                    {resolution.subject && (
                      <p className="mt-1 text-xs italic text-slate-500">
                        {resolution.subject}
                      </p>
                    )}
                    {resolution.resubmissionOf &&
                      (resolution.resubmitCount || 0) > 0 && (
                        <p className="mt-1 text-[11px] font-semibold text-amber-700">
                          Resubmission of{" "}
                          {resolution.baseResolutionNumber ||
                            "the original filing"}{" "}
                          · Revision {resolution.resubmitCount}
                        </p>
                      )}
                    <p className="mt-2 text-xs leading-5 text-slate-600">
                      {proposal.proposalType === "collection" ? (
                        <>
                          Collection:{" "}
                          <span className="font-semibold text-slate-700 capitalize">
                            {proposal.duesCollectionTitle ||
                              proposal.proposalTitle}
                          </span>{" "}
                          ·{" "}
                          {proposal.duesCollectionCategoryLabel ||
                            proposal.duesCollectionCategory}
                          {formatCollectionReason(proposal)
                            ? ` · ${formatCollectionReason(proposal)}`
                            : ""}
                        </>
                      ) : (
                        <>
                          Embeds:{" "}
                          <span className="font-semibold text-slate-700 capitalize">
                            {proposal.proposalTitle}
                          </span>{" "}
                          · {formatActivityCategory(proposal)}
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        toggleResolutionExpanded(resolution._id)
                      }
                      aria-expanded={isExpanded}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:border-[#4A0E17] hover:text-[#4A0E17]"
                    >
                      {isExpanded ? "Hide full" : "Show full"}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedResolution(resolution)}
                      className="rounded-lg border border-[#4A0E17] bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17] hover:text-white"
                    >
                      View Resolution
                    </button>
                    {editable && (
                      <button
                        type="button"
                        onClick={() => onEdit(resolution)}
                        className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
                      >
                        Edit
                      </button>
                    )}
                    {isDraft && !isReadOnlyPeriod && (
                      <>
                        <button
                          type="button"
                          onClick={() => onSubmit(resolution)}
                          disabled={submittingId === resolution._id}
                          className="rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {submittingId === resolution._id
                            ? "Submitting..."
                            : "Submit"}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(resolution)}
                          disabled={deletingId === resolution._id}
                          className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {deletingId === resolution._id
                            ? "Deleting..."
                            : "Delete"}
                        </button>
                      </>
                    )}
                    {isRejected && (
                      <>
                        {getRejectionReview(resolution) && (
                          <button
                            type="button"
                            onClick={() => setRejectionResolution(resolution)}
                            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            View comment
                          </button>
                        )}
                        {!isReadOnlyPeriod && (
                          <button
                            type="button"
                            onClick={() => onResubmit(resolution)}
                            disabled={resubmittingId === resolution._id}
                            className="rounded-lg border border-amber-600 bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            {resubmittingId === resolution._id
                              ? "Reopening..."
                              : "Revise & Resubmit"}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 border-y border-slate-100 py-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="font-semibold text-slate-400">Basis Meeting</dt>
                    <dd className="mt-0.5 font-bold text-slate-700">
                      {resolution.meeting?.title || "Linked meeting"}
                    </dd>
                    <dd className="text-slate-500">
                      {formatDateTime(resolution.meeting?.startDateTime)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-400">
                      {proposal.proposalType === "collection"
                        ? "Target Year Level"
                        : "Schedule"}
                    </dt>
                    <dd className="mt-0.5 font-bold text-slate-700">
                      {proposal.proposalType === "collection"
                        ? proposal.duesCollectionTargetYearLevel || "All"
                        : formatDateTime(proposal.requestedStartDateTime)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-slate-400">
                      {proposal.proposalType === "collection"
                        ? "Expected Collection"
                        : "Budget"}
                    </dt>
                    <dd className="mt-0.5 font-bold text-slate-700">
                      {formatCurrency(proposal.totalBudgetAllocation)}
                    </dd>
                  </div>
                </dl>

                {isExpanded && (
                  <>
                    {fundSources.length > 0 && (
                      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] font-black uppercase tracking-[0.15em] text-slate-500">
                            {resolution.status === "Adopted"
                              ? "Approved Source of Funds"
                              : "Proposed Source of Funds"}
                          </p>
                          <p className="text-xs font-extrabold text-[#4A0E17]">
                            {formatCurrency(fundingTotal)}
                          </p>
                        </div>
                        <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                          {fundSources.map((source, index) => (
                            <li key={`${source.name}-${index}`}>
                              <FundSourceBreakdown source={source} />
                            </li>
                          ))}
                        </ul>
                        {Object.keys(basisTotals).length > 1 && (
                          <p className="mt-2 text-[10px] font-semibold text-slate-500">
                            {["Collected", "Expected", "Manual"]
                              .filter((basis) => basisTotals[basis] != null)
                              .map(
                                (basis) =>
                                  `${formatCurrency(basisTotals[basis])} ${basis.toLowerCase()}`,
                              )
                              .join(", ")}
                          </p>
                        )}
                      </div>
                    )}

                    {reviewHistory.some(
                      ([field]) => resolution[field]?.reviewedAt,
                    ) && (
                      <div className="mt-4 grid gap-2 sm:grid-cols-3">
                        {reviewHistory.map(([field, label]) => {
                          const review = resolution[field];
                          if (!review?.reviewedAt) return null;
                          return (
                            <div
                              key={field}
                              className={`border px-3 py-3 text-[11px] ${
                                review.decision === "Rejected"
                                  ? "border-rose-200 bg-rose-50"
                                  : "border-emerald-200 bg-emerald-50"
                              }`}
                            >
                              <p className="font-extrabold text-slate-800">
                                {label}: {review.decision}
                              </p>
                              <p className="mt-1 font-bold italic text-slate-700">
                                {review.digitalSignature ||
                                  "Signature unavailable"}
                              </p>
                              <p className="mt-1 text-slate-500">
                                {formatDateTime(review.reviewedAt)}
                              </p>
                              {review.remarks && (
                                <p className="mt-2 whitespace-pre-wrap text-slate-600">
                                  {review.remarks}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {!isTerminal(resolution.status) &&
                      resolution.status !== "Draft" &&
                      pendingReviewer && (
                        <div className="mt-5 border border-blue-200 bg-blue-50 px-4 py-3 text-xs">
                          <p className="font-extrabold text-slate-800">
                            Awaiting {pendingReviewerLabel[pendingReviewer]}{" "}
                            review
                          </p>
                        </div>
                      )}

                {resolution.attachments?.length > 0 && (
                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-5">
                    <span className="text-[11px] font-bold text-slate-500">
                      Attachments:
                    </span>
                    {resolution.attachments.map((file) => (
                      <a
                        key={file._id}
                        href={`${apiOrigin}${file.path}`}
                        target="_blank"
                        rel="noreferrer"
                        className="max-w-52 truncate rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#4A0E17] hover:border-[#4A0E17]/40"
                      >
                        {file.originalName}
                      </a>
                    ))}
                  </div>
                )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {selectedResolution && (
        <ResolutionDocumentModal
          resolution={selectedResolution}
          onClose={() => setSelectedResolution(null)}
        />
      )}

      {rejectionResolution && (
        <ResolutionRejectionModal
          resolution={rejectionResolution}
          isOpen={Boolean(rejectionResolution)}
          onClose={() => setRejectionResolution(null)}
        />
      )}
    </div>
  );
}
