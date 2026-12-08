import { useEffect, useRef, useState } from "react";
import {
  formatActivityCategory,
  formatTargetVenue,
  getFundSources,
  getStatusClass,
} from "../../util/resolutionStatus";
import { formatCollectionReason } from "../../util/collectionReasons";
import FundSourceBreakdown from "./fundSourceBreakdown";

const apiOrigin = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1"
).replace(/\/api\/v1\/?$/, "");

const formatDateTime = (value) =>
  value
    ? new Date(value).toLocaleString("en-PH", {
        dateStyle: "long",
        timeStyle: "short",
      })
    : "Not set";

const formatCurrency = (value) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(value || 0));

const firstLine = (value) =>
  String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)[0] || "";

const signatoryStages = [
  ["presidentReview", "Organization President", "Awaiting president approval"],
  ["adviserReview", "Faculty Adviser", "Awaiting adviser approval"],
  ["deanReview", "Department Dean", "Awaiting dean approval"],
  ["directorReview", "Director", "Awaiting director approval"],
  ["ovpsasReview", "OVPSAS", "Awaiting OVPSAS approval"],
];

function Detail({ label, children }) {
  return (
    <div>
      <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
        {label}
      </dt>
      <dd className="mt-1 whitespace-pre-line text-sm font-semibold leading-5 text-slate-800">
        {children || "Not provided"}
      </dd>
    </div>
  );
}

function DocumentSection({ title, children }) {
  return (
    <section className="border-t border-slate-200 pt-5">
      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A0E17]">
        {title}
      </h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export default function ResolutionDocumentModal({ resolution, onClose }) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const paperRef = useRef(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  if (!resolution) return null;

  const proposal = resolution.activityProposal || {};
  const fundSources = getFundSources(resolution.activityProposal);
  const meeting =
    resolution.meeting && typeof resolution.meeting === "object"
      ? resolution.meeting
      : null;

  const handleDownloadPdf = async () => {
    const paper = paperRef.current;
    if (!paper || isDownloading) return;

    setIsDownloading(true);
    setDownloadError("");
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import("html2canvas-pro"),
        import("jspdf"),
      ]);
      const canvas = await html2canvas(paper, {
        backgroundColor: "#ffffff",
        scale: 2,
        useCORS: true,
        logging: false,
      });
      const imageData = canvas.toDataURL("image/jpeg", 0.95);
      const pageWidth = 210;
      const pageHeight = 297;
      const imageWidth = pageWidth;
      const imageHeight = (canvas.height * imageWidth) / canvas.width;
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      let heightLeft = imageHeight;
      let position = 0;
      pdf.addImage(imageData, "JPEG", 0, position, imageWidth, imageHeight);
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        position -= pageHeight;
        pdf.addPage();
        pdf.addImage(imageData, "JPEG", 0, position, imageWidth, imageHeight);
        heightLeft -= pageHeight;
      }

      const fileBase = [resolution.resolutionNumber, resolution.title]
        .filter(Boolean)
        .join("-")
        .replace(/[^a-z0-9-]+/gi, "-")
        .replace(/^-+|-+$/g, "");
      pdf.save(`${fileBase || "Resolution"}.pdf`);
    } catch (error) {
      console.error("Unable to generate resolution PDF:", error);
      setDownloadError("Unable to generate the PDF. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resolution-document-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[95vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-slate-100 shadow-2xl">
        <div className="flex shrink-0 items-start justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
          <div className="min-w-0 pr-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#B8860B]">
              Resolution Document
            </p>
            <h2
              id="resolution-document-title"
              className="mt-1 truncate text-lg font-extrabold text-[#4A0E17] sm:text-xl"
            >
              {resolution.title}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {resolution.resolutionNumber && (
                <span className="rounded-md border border-[#4A0E17]/20 bg-[#4A0E17]/5 px-2 py-1 text-[10px] font-bold text-[#4A0E17]">
                  {resolution.resolutionNumber}
                </span>
              )}
              {(resolution.resubmitCount || 0) > 0 && (
                <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-amber-800">
                  RE{resolution.resubmitCount}
                </span>
              )}
              <span
                className={`rounded-md border px-2 py-1 text-[10px] font-bold ${getStatusClass(
                  resolution.status,
                )}`}
              >
                {resolution.status}
              </span>
              {resolution.adoptedAt && (
                <span className="text-[11px] text-slate-400">
                  Adopted {formatDateTime(resolution.adoptedAt)}
                </span>
              )}
            </div>
            {resolution.resubmissionOf &&
              (resolution.resubmitCount || 0) > 0 && (
                <p className="mt-2 text-[11px] font-semibold text-amber-700">
                  Resubmission of{" "}
                  {resolution.baseResolutionNumber || "the original filing"} ·
                  Revision {resolution.resubmitCount}, revised after a
                  previous rejection
                </p>
              )}
            {downloadError && (
              <p className="mt-2 text-[11px] font-semibold text-rose-600">
                {downloadError}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDownloading ? "Generating..." : "Download PDF"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close resolution document"
            >
              x
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-8">
          <article
            ref={paperRef}
            className="mx-auto max-w-3xl space-y-6 bg-white px-5 py-7 shadow-sm sm:px-10 sm:py-10"
          >
            <header className="border-b-2 border-[#4A0E17] pb-5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                Marinduque State University
              </p>
              {resolution.org?.name && (
                <p className="mt-1 text-xs font-semibold text-slate-600">
                  {resolution.org.name}
                </p>
              )}
              <h1 className="mt-2 text-xl font-black uppercase text-[#4A0E17] sm:text-2xl">
                {resolution.resolutionNumber
                  ? `${resolution.resolutionNumber}: ${resolution.title}`
                  : resolution.title}
              </h1>
              {resolution.subject && (
                <p className="mt-2 text-xs italic text-slate-500">
                  {resolution.subject}
                </p>
              )}
            </header>

            <DocumentSection title="Resolution Details">
              <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <Detail label="Prepared by">
                  {resolution.createdBy?.name}
                </Detail>
                <Detail label="Date Prepared">
                  {formatDateTime(resolution.createdAt)}
                </Detail>
                <Detail label="Date Submitted">
                  {resolution.submittedAt
                    ? formatDateTime(resolution.submittedAt)
                    : "Not yet submitted"}
                </Detail>
                <Detail label="Academic Year">
                  {resolution.plan?.academicYear ||
                    resolution.plan?.document?.schoolYear ||
                    "Not linked to a plan"}
                </Detail>
                <Detail label="Program / Service">
                  {resolution.plan?.programService || "Not linked to a plan"}
                </Detail>
                <Detail label="Plan Project">
                  {firstLine(resolution.plan?.projectTitle) ||
                    "Not linked to a plan"}
                </Detail>
              </dl>
            </DocumentSection>

            {meeting && (
              <DocumentSection title="Basis Meeting">
                <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                  <Detail label="Meeting">{meeting.title}</Detail>
                  <Detail label="Held On">
                    {formatDateTime(meeting.startDateTime)}
                  </Detail>
                  {meeting.venue && (
                    <Detail label="Venue">{meeting.venue}</Detail>
                  )}
                  {meeting.audience && (
                    <Detail label="Audience">{meeting.audience}</Detail>
                  )}
                </dl>
              </DocumentSection>
            )}

            {resolution.whereasClauses?.length > 0 && (
              <DocumentSection title="Preamble">
                <div className="space-y-3">
                  {resolution.whereasClauses.map((clause, index) => (
                    <p
                      key={index}
                      className="text-sm leading-6 text-slate-700"
                    >
                      <span className="font-bold">WHEREAS,</span>{" "}
                      {clause.replace(/^WHEREAS,?\s*/i, "")}
                    </p>
                  ))}
                </div>
              </DocumentSection>
            )}

            {resolution.resolvedClauses?.length > 0 && (
              <DocumentSection title="Resolved">
                <div className="space-y-3">
                  {(resolution.resolvedClauses || []).map((clause, index) => (
                    <p key={index} className="text-sm leading-6 text-slate-800">
                      <span className="font-bold">
                        {index === 0 ? "NOW, THEREFORE, BE IT RESOLVED," : "RESOLVED,"}
                      </span>{" "}
                      {clause.replace(/^RESOLVED,?\s*(that)?\s*/i, "")}
                    </p>
                  ))}
                </div>
              </DocumentSection>
            )}

            <DocumentSection
              title={
                proposal.proposalType === "collection"
                  ? "Dues Collection Resolution"
                  : "Embedded Activity Proposal"
              }
            >
              {proposal.proposalType === "collection" ? (
                <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                  <Detail label="Collection Title">
                    {proposal.duesCollectionTitle || proposal.proposalTitle}
                  </Detail>
                  <Detail label="Fee Category">
                    {proposal.duesCollectionCategoryLabel ||
                      proposal.duesCollectionCategory}
                  </Detail>
                  <Detail label="Reason for Collection">
                    {formatCollectionReason(proposal) || "Not stated"}
                  </Detail>
                  <Detail label="Amount per Student">
                    {formatCurrency(proposal.duesCollectionAmount)}
                  </Detail>
                  <Detail label="Target Year Level">
                    {proposal.duesCollectionTargetYearLevel || "All"}
                  </Detail>
                  <Detail label="Expected Members">
                    {proposal.expectedAttendees}
                  </Detail>
                  <Detail label="Expected Collection">
                    {formatCurrency(proposal.totalBudgetAllocation)}
                  </Detail>
                  <div className="sm:col-span-2">
                    <Detail label="Fund Source">
                      {proposal.duesCollectionTitle || proposal.sourceOfFunds}
                    </Detail>
                  </div>
                  <Detail label="Project Lead">
                    {proposal.projectLeadPerson}
                  </Detail>
                  <Detail label="Project Lead Contact">
                    {proposal.projectLeadContact}
                  </Detail>
                </dl>
              ) : (
              <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <Detail label="Proposal Title">
                  <span className="capitalize">{proposal.proposalTitle}</span>
                </Detail>
                <Detail label="Activity Category">
                  {formatActivityCategory(proposal)}
                </Detail>
                <div className="sm:col-span-2">
                  <Detail label="Objectives">
                    <span className="whitespace-pre-wrap font-normal">
                      {proposal.projectObjectives}
                    </span>
                  </Detail>
                </div>
                <div className="sm:col-span-2">
                  <Detail label="Description">
                    <span className="whitespace-pre-wrap font-normal">
                      {proposal.projectDescription}
                    </span>
                  </Detail>
                </div>
                <Detail label="Requested Start">
                  {formatDateTime(proposal.requestedStartDateTime)}
                </Detail>
                <Detail label="Requested End">
                  {formatDateTime(proposal.requestedEndDateTime)}
                </Detail>
                <Detail label="Target Venue">
                  {formatTargetVenue(proposal)}
                </Detail>
                <Detail label="Target Audience">
                  {proposal.targetAudience}
                </Detail>
                <Detail label="Expected Attendees">
                  {proposal.expectedAttendees} attendees
                </Detail>
                <Detail label="Total Budget Allocation">
                  {formatCurrency(proposal.totalBudgetAllocation)}
                </Detail>
                {proposal.requiresFeeCollection &&
                  Number(proposal.duesCollectionAmount) > 0 && (
                    <Detail label="Dues Collection">
                      {formatCurrency(proposal.duesCollectionAmount)} per
                      student
                      {proposal.duesCollectionCategoryLabel
                        ? ` · ${proposal.duesCollectionCategoryLabel}`
                        : ""}
                      {proposal.duesCollectionTitle
                        ? ` · ${proposal.duesCollectionTitle}`
                        : ""}
                    </Detail>
                  )}
                <div className="sm:col-span-2">
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Source of Funds
                  </dt>
                  <dd className="mt-1">
                    {fundSources.length > 0 ? (
                      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                        {fundSources.map((source, index) => (
                          <div key={`${source.name}-${index}`}>
                            <FundSourceBreakdown source={source} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="whitespace-pre-line text-sm font-semibold leading-5 text-slate-800">
                        {proposal.sourceOfFunds}
                      </p>
                    )}
                  </dd>
                </div>
                <Detail label="Project Lead">
                  {proposal.projectLeadPerson}
                </Detail>
                <Detail label="Project Lead Contact">
                  {proposal.projectLeadContact}
                </Detail>
              </dl>
              )}
            </DocumentSection>

            {(resolution.attachments?.length > 0 ||
              proposal.attachments?.length > 0) && (
              <DocumentSection title="Supporting Documents">
                <div className="space-y-2">
                  {[
                    ...(resolution.attachments || []),
                    ...(proposal.attachments || []),
                  ].map((file) => (
                    <a
                      key={file._id || file.filename}
                      href={`${apiOrigin}${file.path}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between gap-3 border border-slate-200 px-3 py-2.5 text-xs font-semibold text-[#4A0E17] hover:border-[#4A0E17]/40 hover:bg-slate-50"
                    >
                      <span className="truncate">{file.originalName}</span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        Open file
                      </span>
                    </a>
                  ))}
                </div>
              </DocumentSection>
            )}

            <DocumentSection title="Adoption Signatories">
              <div className="border border-slate-200 bg-slate-50 px-4 py-4">
                <p className="text-xs font-extrabold text-slate-800">
                  {resolution.status === "Adopted"
                    ? "Resolution Adopted"
                    : resolution.status === "Rejected"
                      ? "Resolution Review: Rejected"
                      : "Review Chain in Progress"}
                </p>
                <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
                  {signatoryStages.map(([field, label, pendingLabel]) => {
                    const review = resolution[field];
                    return (
                      <div
                        key={field}
                        className="border-b border-slate-400 pb-2 text-center"
                      >
                        <p className="font-serif text-lg font-bold italic text-slate-800">
                          {review?.digitalSignature || pendingLabel}
                        </p>
                        <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          {label}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {review?.reviewedAt
                            ? `${review.decision} · E-signed ${formatDateTime(review.reviewedAt)}`
                            : "Signature pending"}
                        </p>
                      </div>
                    );
                  })}
                </div>
                {signatoryStages.some(
                  ([field]) => resolution[field]?.remarks,
                ) && (
                  <div className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-600">
                    {signatoryStages.map(([field, label]) =>
                      resolution[field]?.remarks ? (
                        <p key={field} className="mt-1 whitespace-pre-wrap">
                          {label}: {resolution[field].remarks}
                        </p>
                      ) : null,
                    )}
                  </div>
                )}
              </div>
            </DocumentSection>
          </article>
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-200 bg-white px-5 py-3 sm:px-8">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#4A0E17]/30 bg-white px-4 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
          >
            Close Document
          </button>
        </div>
      </div>
    </div>
  );
}
