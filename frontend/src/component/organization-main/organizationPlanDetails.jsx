import { useState } from "react";
import { formatPeso } from "../../util/formatCurrency";

const fallback = "Not provided";

const Detail = ({ label, value, multiline = true }) => (
  <div>
    <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
      {label}
    </p>
    <p
      className={`mt-1 text-xs text-slate-700 ${
        multiline ? "whitespace-pre-wrap leading-5" : "font-semibold"
      }`}
    >
      {String(value || "").trim() || fallback}
    </p>
  </div>
);

const splitEntries = (value) =>
  String(value || "")
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean);

// The project description can span several lines. The first line works as the
// card heading while the full text stays in the expandable body.
const getProjectTitleLine = (project) =>
  String(project?.title || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || "";

const getProjectApprovalBadge = (project) => {
  if (project?.approvalStatus === "Rejected") {
    return {
      label: "New project rejected",
      className: "border-rose-200 bg-rose-50 text-rose-700",
    };
  }
  if (project?.approvalStatus === "Pending") {
    return {
      label: "New project - pending review",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  if (project?.addedAfterApproval) {
    return {
      label: "Added after approval",
      className: "border-sky-200 bg-sky-50 text-sky-800",
    };
  }
  return null;
};

const getTextEntries = (items, legacyValue) => {
  if (Array.isArray(items)) {
    const filtered = items
      .map((item) => String(item ?? "").trim())
      .filter(Boolean);
    if (filtered.length) return filtered;
  }
  return splitEntries(legacyValue);
};

const getBudgetItems = (project) => {
  const items = Array.isArray(project?.budgetItems) ? project.budgetItems : [];
  const filtered = items
    .filter(
      (item) =>
        item &&
        (String(item.description || "").trim() || Number(item.amount) > 0),
    )
    .map((item) => ({
      description: String(item.description || "").trim(),
      amount: Number(item.amount || 0),
    }));
  if (filtered.length) return filtered;

  const legacyBreakdown = String(project?.budgetBreakdown || "").trim();
  const legacyAmount = Number(project?.budgetAmount || 0);
  if (legacyBreakdown || legacyAmount > 0) {
    return [{ description: legacyBreakdown, amount: legacyAmount }];
  }
  return [];
};

const getProjectBudgetTotal = (project) => {
  const items = getBudgetItems(project);
  if (items.length) {
    return items.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  }
  return Number(project?.budgetAmount || 0);
};

const ListDetail = ({ label, items, ordered = false }) => (
  <div>
    <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
      {label}
    </p>
    {items.length === 0 ? (
      <p className="mt-1 text-xs text-slate-700">{fallback}</p>
    ) : ordered ? (
      <ol className="mt-1 list-decimal space-y-1 pl-4 text-xs leading-5 text-slate-700">
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ol>
    ) : (
      <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-700">
        {items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    )}
  </div>
);

const BudgetDetail = ({ project }) => {
  const items = getBudgetItems(project);
  return (
    <div>
      <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
        Budgetary requirement
      </p>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-slate-700">{fallback}</p>
      ) : (
        <div className="mt-1 overflow-hidden rounded-md border border-slate-200">
          <table className="w-full text-xs">
            <tbody>
              {items.map((item, index) => (
                <tr
                  key={`${item.description}-${index}`}
                  className="border-b border-slate-100 last:border-b-0"
                >
                  <td className="px-2.5 py-1.5 text-slate-700">
                    {item.description || "Unlabeled cost"}
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-semibold text-slate-700">
                    ₱{formatPeso(item.amount)}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50">
                <td className="px-2.5 py-1.5 font-extrabold text-slate-700">
                  Total
                </td>
                <td className="px-2.5 py-1.5 text-right font-extrabold text-[#4A0E17]">
                  ₱{formatPeso(getProjectBudgetTotal(project))}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default function OrganizationPlanDetails({
  plan,
  totalBudget = 0,
  showHeading = true,
}) {
  // Per-project expansion. Every card starts collapsed so long plans stay
  // scannable, and each project can be opened on demand.
  const [projectOverrides, setProjectOverrides] = useState({});

  if (!plan) return null;

  const projects = Array.isArray(plan.projects) ? plan.projects : [];
  const computedTotal = projects.reduce(
    (sum, project) => sum + getProjectBudgetTotal(project),
    0,
  );
  const budgetTotal = Number(totalBudget || 0) || computedTotal;
  const defaultExpanded = false;
  const isProjectExpanded = (key) =>
    projectOverrides[key] === undefined
      ? defaultExpanded
      : projectOverrides[key];
  const toggleProject = (key) =>
    setProjectOverrides((current) => ({
      ...current,
      [key]: !(current[key] === undefined ? defaultExpanded : current[key]),
    }));

  return (
    <div className="space-y-4">
      {showHeading && (
        <div className="grid gap-3 md:grid-cols-2">
          <Detail label="Vision" value={plan.vision} />
          <Detail label="Mission" value={plan.mission} />
        </div>
      )}

      {plan.backgrounder && (
        <Detail label="Backgrounder" value={plan.backgrounder} />
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
            Projects ({projects.length})
          </p>
          <p className="rounded-md border border-[#4A0E17]/15 bg-[#4A0E17]/5 px-2.5 py-1 text-[11px] font-extrabold text-[#4A0E17]">
            Total budget: ₱{formatPeso(budgetTotal)}
          </p>
        </div>

        {projects.length === 0 ? (
          <p className="mt-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-xs font-semibold text-slate-500">
            No structured projects were recorded for this plan.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {projects.map((project, index) => {
              const projectKey = project._id || `${project.title}-${index}`;
              const titleLine = getProjectTitleLine(project);
              const isExpanded = isProjectExpanded(projectKey);
              const approvalBadge = getProjectApprovalBadge(project);

              return (
                <div
                  key={projectKey}
                  className="rounded-md border border-slate-200 bg-white p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      {project.programService && (
                        <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                          {project.programService}
                        </p>
                      )}
                      <p className="text-xs font-extrabold text-[#4A0E17]">
                        {titleLine || `Project ${index + 1}`}
                      </p>
                      <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                        {project.timeFrame || "Time frame not provided"}
                      </p>
                      {approvalBadge && (
                        <span
                          className={`mt-1.5 inline-flex rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${approvalBadge.className}`}
                        >
                          {approvalBadge.label}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                        ₱{formatPeso(getProjectBudgetTotal(project))}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleProject(projectKey)}
                        aria-expanded={isExpanded}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-extrabold text-slate-700 hover:bg-slate-100"
                      >
                        {isExpanded ? "Hide full" : "Show full"}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <>
                      {String(project.title || "").trim() !== titleLine && (
                        <p className="mt-2 whitespace-pre-line text-xs leading-5 text-slate-700">
                          {project.title}
                        </p>
                      )}

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <ListDetail
                          label="Objectives"
                          items={getTextEntries(
                            project.objectiveItems,
                            project.objectives,
                          )}
                          ordered
                        />
                        <ListDetail
                          label="Target group"
                          items={getTextEntries(
                            project.targetGroups,
                            project.targetGroup,
                          )}
                        />
                        <ListDetail
                          label="Activities / strategies"
                          items={getTextEntries(
                            project.activityItems,
                            project.activities,
                          )}
                        />
                        <ListDetail
                          label="Responsible person"
                          items={getTextEntries(
                            project.responsiblePersons,
                            project.responsiblePerson,
                          )}
                        />
                        <ListDetail
                          label="Success indicator"
                          items={getTextEntries(
                            project.successIndicators,
                            project.successIndicator,
                          )}
                        />
                      </div>

                      <div className="mt-3">
                        <BudgetDetail project={project} />
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
