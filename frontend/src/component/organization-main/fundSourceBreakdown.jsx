import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { getFundSourceBasisClass } from "../../util/resolutionStatus";

const formatCurrency = (value) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(value || 0));

const formatDate = (value) => {
  if (!value) return "Not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not set";
  return new Intl.DateTimeFormat("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
};

function Detail({ label, value }) {
  return (
    <div>
      <dt className="font-bold uppercase tracking-wide text-slate-400">
        {label}
      </dt>
      <dd className="mt-0.5 font-semibold text-slate-700">{value}</dd>
    </div>
  );
}

// One fund source row with a collapsed breakdown. Reviewers click the arrow to
// see how the amount was derived without leaving the resolution.
export default function FundSourceBreakdown({ source }) {
  const [isOpen, setIsOpen] = useState(false);

  const isDues = source.sourceType === "Dues";
  const isRate = source.sourceType === "Rate";
  const isBorrowed = source.sourceType === "Borrowed";
  const hasDetails =
    (isDues &&
      (source.studentCount > 0 ||
        source.collectedAmount > 0 ||
        source.expectedCollection > 0 ||
        source.ratePerStudent > 0)) ||
    (isRate && (source.studentCount > 0 || source.ratePerStudent > 0)) ||
    isBorrowed;

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold text-slate-700">
            {source.name}
          </span>
          <span
            className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${getFundSourceBasisClass(
              source.basis,
            )}`}
          >
            {source.basis}
          </span>
          {source.linkedToDuesPlan && (
            <span className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">
              Auto
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="font-bold text-slate-800">
            {formatCurrency(source.amount)}
          </span>
          {hasDetails && (
            <button
              type="button"
              onClick={() => setIsOpen((current) => !current)}
              aria-expanded={isOpen}
              aria-label={`Toggle funding details for ${source.name}`}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-[#4A0E17]"
            >
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          )}
        </span>
      </div>

      {hasDetails && isOpen && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 bg-slate-50/70 px-3 py-2 text-[10px]">
          {isBorrowed ? (
            <>
              <Detail
                label="Source type"
                value={
                  source.borrowedFromType === "External"
                    ? "Other"
                    : "Dues collection"
                }
              />
              <Detail
                label="Source / lender"
                value={
                  source.borrowedFromName ||
                  (source.borrowedFromType === "External"
                    ? "Not set"
                    : "Dues collection")
                }
              />
              <Detail
                label="Due date"
                value={formatDate(source.repaymentDueDate)}
              />
              {source.borrowedFromReference && (
                <Detail
                  label="Reference"
                  value={source.borrowedFromReference}
                />
              )}
              {source.borrowingNotes && (
                <div className="col-span-2">
                  <Detail label="Notes" value={source.borrowingNotes} />
                </div>
              )}
            </>
          ) : isDues ? (
            <>
              <Detail label="Students" value={source.studentCount} />
              <Detail
                label="Rate"
                value={`${formatCurrency(source.ratePerStudent)} per student`}
              />
              <Detail
                label="Collected"
                value={formatCurrency(source.collectedAmount)}
              />
              <Detail
                label="Expected"
                value={formatCurrency(source.expectedCollection)}
              />
            </>
          ) : (
            <>
              <Detail label="Attendees" value={source.studentCount} />
              <Detail
                label="Rate"
                value={`${formatCurrency(source.ratePerStudent)} per attendee`}
              />
              <Detail
                label="Expected"
                value={formatCurrency(source.expectedCollection)}
              />
            </>
          )}
        </dl>
      )}
    </div>
  );
}
