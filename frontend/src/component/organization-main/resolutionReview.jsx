import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import API from "../../api/axios";
import ResolutionDocumentModal from "./resolutionDocumentModal";
import ResolutionRejectionModal from "./resolutionRejectionModal";
import FundSourceBreakdown from "./fundSourceBreakdown";
import { formatCollectionReason } from "../../util/collectionReasons";
import {
  formatActivityCategory,
  getFundingTotal,
  getFundSources,
  getRejectionReasonValue,
  getRejectionReview,
  getStatusClass,
  REJECTION_REASONS,
} from "../../util/resolutionStatus";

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

const reviewConfig = {
  president: {
    title: "Resolution Approval",
    description:
      "Review resolutions prepared by the organization secretary and forward approved resolutions to the faculty adviser.",
    expectedStatus: "Submitted",
    signatureEndpoint: "/resolutions/president-signature",
    signatureLabel: "Organization President E-Signature",
    reviewerName: "Organization president",
  },
  adviser: {
    title: "Faculty Adviser Approval",
    description:
      "Review resolutions approved by the organization president and forward approved resolutions to the dean.",
    expectedStatus: "Pending Adviser Review",
    signatureEndpoint: "/resolutions/adviser-signature",
    signatureLabel: "Faculty Adviser E-Signature",
    reviewerName: "Faculty adviser",
  },
  dean: {
    title: "Department Dean Review",
    description:
      "Validate resolutions approved by the president and adviser. Your approval forwards the resolution to the director.",
    expectedStatus: "Pending Dean Review",
    signatureEndpoint: "/resolutions/dean-signature",
    signatureLabel: "Department Dean E-Signature",
    reviewerName: "Department dean",
  },
  director: {
    title: "Director Review",
    description:
      "Review resolutions approved by the president, adviser, and dean. Your approval forwards the resolution to OVPSAS for final approval.",
    expectedStatus: "Pending Director Review",
    signatureEndpoint: "/resolutions/director-signature",
    signatureLabel: "Director E-Signature",
    reviewerName: "Director",
  },
  admin: {
    title: "OVPSAS Final Approval",
    description:
      "Give the final approval for resolutions cleared by the president, adviser, dean, and director. Your approval adopts the resolution.",
    expectedStatus: "Pending OVPSAS Approval",
    signatureEndpoint: "/resolutions/ovpsas-signature",
    signatureLabel: "OVPSAS E-Signature",
    reviewerName: "OVPSAS",
  },
  ovpsas: {
    title: "OVPSAS Final Approval",
    description:
      "Give the final approval for resolutions cleared by the president, adviser, dean, and director. Your approval adopts the resolution.",
    expectedStatus: "Pending OVPSAS Approval",
    signatureEndpoint: "/resolutions/ovpsas-signature",
    signatureLabel: "OVPSAS E-Signature",
    reviewerName: "OVPSAS",
  },
};

const reviewHistory = [
  ["presidentReview", "Organization President"],
  ["adviserReview", "Faculty Adviser"],
  ["deanReview", "Department Dean"],
  ["directorReview", "Director"],
  ["ovpsasReview", "OVPSAS"],
];

export default function ResolutionReview({
  resolutions,
  isLoading,
  actionId,
  onReview,
  reviewRole = "president",
}) {
  const config = reviewConfig[reviewRole] || reviewConfig.president;
  const [reviewForms, setReviewForms] = useState({});
  const [selectedResolution, setSelectedResolution] = useState(null);
  const [rejectionResolution, setRejectionResolution] = useState(null);
  // Cards start collapsed so the review queue is easy to scan; the arrow
  // expands the funding, review history, and decision form.
  const [expandedResolutions, setExpandedResolutions] = useState(
    () => new Set(),
  );
  const [statusFilter, setStatusFilter] = useState("All");
  const [digitalSignature, setDigitalSignature] = useState("");
  const [isLoadingSignature, setIsLoadingSignature] = useState(true);
  const [signatureError, setSignatureError] = useState("");

  useEffect(() => {
    let isMounted = true;

    const loadDigitalSignature = async () => {
      setIsLoadingSignature(true);
      setSignatureError("");
      try {
        const response = await API.get(config.signatureEndpoint);
        if (isMounted) {
          setDigitalSignature(
            response.data?.digitalSignature || response.digitalSignature || "",
          );
        }
      } catch (error) {
        if (isMounted) {
          setDigitalSignature("");
          setSignatureError(
            error.message || `Unable to load the ${config.reviewerName} name.`,
          );
        }
      } finally {
        if (isMounted) setIsLoadingSignature(false);
      }
    };

    loadDigitalSignature();
    return () => {
      isMounted = false;
    };
  }, [config.reviewerName, config.signatureEndpoint]);

  const updateReviewField = (resolutionId, value) => {
    setReviewForms((current) => ({
      ...current,
      [resolutionId]: { remarks: value },
    }));
  };

  const handleReasonChange = (resolutionId, value) => {
    if (value === "Others") {
      updateReviewField(resolutionId, "");
      window.requestAnimationFrame(() => {
        document.getElementById(`reject-remarks-${resolutionId}`)?.focus();
      });
      return;
    }
    updateReviewField(resolutionId, value);
  };

  const toggleResolutionExpanded = (resolutionId) => {
    setExpandedResolutions((current) => {
      const next = new Set(current);
      if (next.has(resolutionId)) next.delete(resolutionId);
      else next.add(resolutionId);
      return next;
    });
  };

  const submitDecision = async (resolution, decision) => {
    const completed = await onReview(resolution, {
      decision,
      remarks: reviewForms[resolution._id]?.remarks || "",
    });

    if (completed) {
      setReviewForms((current) => {
        const next = { ...current };
        delete next[resolution._id];
        return next;
      });
    }
  };

  const filteredResolutions = useMemo(
    () =>
      statusFilter === "All"
        ? resolutions
        : resolutions.filter((item) => item.status === statusFilter),
    [resolutions, statusFilter],
  );

  const filterOptions = ["All", config.expectedStatus, "Adopted", "Rejected"];

  if (isLoading) {
    return (
      <div className="border border-slate-200 bg-white px-6 py-12 text-center text-xs font-semibold text-slate-500">
        Loading resolutions for review...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border-b border-slate-200 pb-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h3 className="text-base font-bold text-[#4A0E17]">
              {config.title}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">{config.description}</p>
          </div>
          <div
            className="flex w-full rounded-lg border border-slate-200 bg-slate-50 p-1 sm:w-auto"
            role="group"
            aria-label="Filter resolutions by status"
          >
            {filterOptions.map((option) => {
              const count =
                option === "All"
                  ? resolutions.length
                  : resolutions.filter((item) => item.status === option).length;

              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setStatusFilter(option)}
                  aria-pressed={statusFilter === option}
                  className={`flex-1 rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors sm:flex-none ${
                    statusFilter === option
                      ? "bg-[#4A0E17] text-white shadow-sm"
                      : "text-slate-600 hover:bg-white hover:text-[#4A0E17]"
                  }`}
                >
                  {option} <span className="ml-0.5 opacity-70">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {filteredResolutions.length === 0 ? (
        <div className="border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <p className="text-sm font-bold text-slate-700">
            No resolutions available for {config.reviewerName.toLowerCase()}{" "}
            review
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Resolutions appear here when they reach this approval stage.
          </p>
        </div>
      ) : (
        <div className="space-y-6 rounded-2xl border border-slate-200/70 bg-slate-100/70 p-4 sm:p-5">
          {filteredResolutions.map((resolution) => {
            const proposal = resolution.activityProposal || {};
            const fundSources = getFundSources(resolution.activityProposal);
            const fundingTotal = getFundingTotal(resolution.activityProposal);
            const basisTotals = fundSources.reduce((totals, source) => {
              totals[source.basis] =
                (totals[source.basis] || 0) + source.amount;
              return totals;
            }, {});
            const isActionable = resolution.status === config.expectedStatus;
            const isFinal = ["Adopted", "Rejected"].includes(resolution.status);
            const isActing = actionId === resolution._id;
            const isExpanded = expandedResolutions.has(resolution._id);

            return (
              <article
                key={resolution._id}
                className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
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
                      {resolution.org && (
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          {resolution.org.acronym || resolution.org.name}
                        </span>
                      )}
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${getStatusClass(
                          resolution.status,
                        )}`}
                      >
                        {resolution.status}
                      </span>
                      {resolution.status === "Rejected" &&
                        getRejectionReview(resolution) && (
                          <button
                            type="button"
                            onClick={() => setRejectionResolution(resolution)}
                            className="rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                          >
                            View comment
                          </button>
                        )}
                    </div>
                    {resolution.resubmissionOf &&
                      (resolution.resubmitCount || 0) > 0 && (
                        <p className="mt-1 text-[11px] font-semibold text-amber-700">
                          Resubmission of{" "}
                          {resolution.baseResolutionNumber ||
                            "the original filing"}{" "}
                          · Revision {resolution.resubmitCount}, revised after
                          a previous rejection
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
                  <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                    <span className="text-[11px] font-semibold text-slate-400">
                      {resolution.submittedAt
                        ? `Submitted ${formatDateTime(resolution.submittedAt)}`
                        : "Not submitted"}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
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
                    </div>
                  </div>
                </div>

                <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 border-y border-slate-100 py-5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="font-semibold text-slate-400">
                      Basis Meeting
                    </dt>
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
                  {proposal.proposalType === "collection" &&
                    formatCollectionReason(proposal) && (
                      <div>
                        <dt className="font-semibold text-slate-400">
                          Reason for Collection
                        </dt>
                        <dd className="mt-0.5 font-bold text-slate-700">
                          {formatCollectionReason(proposal)}
                        </dd>
                      </div>
                    )}
                </dl>

                {proposal.requiresFeeCollection &&
                  Number(proposal.duesCollectionAmount) > 0 && (
                    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs">
                      <p className="font-extrabold text-amber-900">
                        Dues Collection:{" "}
                        {formatCurrency(proposal.duesCollectionAmount)} per
                        student
                      </p>
                      <p className="mt-1 text-amber-800">
                        {proposal.duesCollectionCategoryLabel ||
                          "Fee category not set"}
                        {proposal.duesCollectionTitle
                          ? ` · ${proposal.duesCollectionTitle}`
                          : ""}
                      </p>
                      {proposal.proposalType === "collection" && (
                        <p className="mt-1 text-amber-800">
                          {proposal.duesCollectionTargetYearLevel || "All"} ·{" "}
                          {proposal.expectedAttendees} expected members
                        </p>
                      )}
                    </div>
                  )}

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
                            {review.digitalSignature || "Signature unavailable"}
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

                {isActionable ? (
                  <div className="mt-4 border-t border-slate-200 pt-4">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="text-[11px] font-bold text-slate-700">
                        {config.signatureLabel}
                        <div className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold italic uppercase text-slate-800">
                          {isLoadingSignature
                            ? `Loading ${config.reviewerName.toLowerCase()} name...`
                            : digitalSignature ||
                              `${config.reviewerName} name unavailable`}
                        </div>
                        {signatureError && (
                          <p className="mt-1 font-medium text-rose-600">
                            {signatureError}
                          </p>
                        )}
                      </div>
                      <div className="text-[11px] font-bold text-slate-700">
                        <label htmlFor={`reject-reason-${resolution._id}`}>
                          Reason
                        </label>
                        <select
                          id={`reject-reason-${resolution._id}`}
                          value={getRejectionReasonValue(
                            reviewForms[resolution._id]?.remarks,
                          )}
                          onChange={(event) =>
                            handleReasonChange(
                              resolution._id,
                              event.target.value,
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                        >
                          <option value="">Select a reason</option>
                          {REJECTION_REASONS.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                          <option value="Others">Others</option>
                        </select>
                        <label
                          htmlFor={`reject-remarks-${resolution._id}`}
                          className="mt-3 block"
                        >
                          Remarks (required to reject)
                        </label>
                        <textarea
                          id={`reject-remarks-${resolution._id}`}
                          value={reviewForms[resolution._id]?.remarks || ""}
                          onChange={(event) =>
                            updateReviewField(resolution._id, event.target.value)
                          }
                          maxLength={500}
                          rows={2}
                          className="mt-1 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => submitDecision(resolution, "Rejected")}
                        disabled={
                          isActing ||
                          isLoadingSignature ||
                          !digitalSignature ||
                          !String(
                            reviewForms[resolution._id]?.remarks || "",
                          ).trim()
                        }
                        className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => submitDecision(resolution, "Approved")}
                        disabled={
                          isActing || isLoadingSignature || !digitalSignature
                        }
                        className="rounded-lg border border-emerald-700 bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isActing
                          ? "Saving Decision..."
                          : reviewRole === "admin" || reviewRole === "ovpsas"
                            ? "Approve and Adopt"
                            : "Approve and Forward"}
                      </button>
                    </div>
                  </div>
                ) : !isFinal ? (
                  <div className="mt-4 border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                    <p className="font-extrabold text-slate-800">
                      {resolution.status}
                    </p>
                    <p className="mt-1 text-slate-600">
                      {resolution.status === "Draft"
                        ? "This resolution is still a draft and has not been submitted for review."
                        : "This resolution has completed your review stage and is waiting for the next authorized reviewer."}
                    </p>
                  </div>
                ) : null}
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
