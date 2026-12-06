import { Fragment } from "react";

const STAGES = [
  { key: "president", label: "President" },
  { key: "adviser", label: "Adviser" },
  { key: "dean", label: "Dean" },
  { key: "director", label: "Director" },
  { key: "ovpsas", label: "OVPSAS" },
];

export function SignatoryStatusText({ currentStage = "", className = "" }) {
  const currentIndex = STAGES.findIndex((stage) => stage.key === currentStage);

  return (
    <p
      className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-bold leading-5 ${className}`}
    >
      {STAGES.map((stage, index) => {
        const isCurrent = stage.key === currentStage;
        const isCompleted = currentIndex >= 0 && index < currentIndex;
        return (
          <Fragment key={stage.key}>
            {index > 0 && <span className="text-slate-300">→</span>}
            <span
              className={
                isCurrent
                  ? "rounded-md bg-[#4A0E17] px-2 py-0.5 text-white ring-1 ring-[#D4AF37]/60"
                  : isCompleted
                    ? "text-emerald-700"
                    : "text-slate-400"
              }
            >
              {stage.label}
            </span>
          </Fragment>
        );
      })}
    </p>
  );
}

export default function SignatoryStatusCard({
  currentStage = "",
  className = "",
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-1.5 ${className}`}
    >
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
        Signatory Status
      </p>
      <SignatoryStatusText currentStage={currentStage} />
    </div>
  );
}
