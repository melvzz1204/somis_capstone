import { useEffect, useRef } from "react";
import { normalizePlanPaste, splitPlanLines } from "../../util/planText";

const joinEntries = (value) =>
  Array.isArray(value) && value.length ? value.join("\n") : "";

// One textarea replaces the old add and remove row editors. Every line is one
// entry, so an officer can paste a whole column straight from the plan file.
export default function PlanListField({
  id,
  label,
  required = false,
  hint,
  placeholder,
  value,
  onChange,
  maxEntries,
  rows = 3,
  maxRows = 8,
  readOnly = false,
}) {
  const textareaRef = useRef(null);
  const text = joinEntries(value);
  const filledCount = (Array.isArray(value) ? value : []).filter((entry) =>
    String(entry ?? "").trim(),
  ).length;
  const overLimit = filledCount > maxEntries;

  useEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    const previousScrollTop = element.scrollTop;
    const wasAtBottom =
      previousScrollTop + element.clientHeight >= element.scrollHeight - 8;
    const minimum = rows * 24 + 18;
    const maximum = Math.max(maxRows, rows) * 24 + 18;

    element.style.height = "auto";
    const contentHeight = element.scrollHeight;
    element.style.height = `${Math.min(
      Math.max(contentHeight, minimum),
      maximum,
    )}px`;
    element.style.overflowY = contentHeight > maximum ? "auto" : "hidden";
    element.scrollTop = wasAtBottom ? element.scrollHeight : previousScrollTop;
  }, [text, rows, maxRows]);

  const handleChange = (event) => {
    onChange(splitPlanLines(event.currentTarget.value));
  };

  const handlePaste = (event) => {
    const pasted = normalizePlanPaste(event.clipboardData.getData("text"));
    if (!pasted) return;
    event.preventDefault();

    const element = event.currentTarget;
    const start = element.selectionStart ?? 0;
    const end = element.selectionEnd ?? 0;
    const next = `${element.value.slice(0, start)}${pasted}${element.value.slice(end)}`;
    onChange(splitPlanLines(next));

    const caret = start + pasted.length;
    requestAnimationFrame(() => {
      element.selectionStart = caret;
      element.selectionEnd = caret;
    });
  };

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-xs font-bold text-slate-700">
          {label}
          {required && <span className="text-rose-600"> *</span>}
        </label>
        <span
          className={`shrink-0 text-[10px] font-bold ${
            overLimit ? "text-rose-600" : "text-slate-400"
          }`}
        >
          {filledCount}/{maxEntries}
        </span>
      </div>
      <textarea
        id={id}
        ref={textareaRef}
        value={text}
        onChange={readOnly ? undefined : handleChange}
        onPaste={readOnly ? undefined : handlePaste}
        readOnly={readOnly}
        rows={rows}
        placeholder={placeholder}
        className={`mt-1.5 block w-full resize-none overscroll-contain rounded-md border px-3 py-2 text-sm leading-6 outline-none transition ${
          readOnly
            ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
            : `bg-white text-slate-900 focus:ring-2 ${
                overLimit
                  ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15"
                  : "border-slate-300 focus:border-[#4A0E17] focus:ring-[#4A0E17]/10"
              }`
        }`}
      />
      <p
        className={`mt-1 text-[10px] font-medium ${
          overLimit ? "text-rose-600" : "text-slate-400"
        }`}
      >
        {readOnly
          ? ""
          : overLimit
            ? `Remove ${filledCount - maxEntries} entr${
                filledCount - maxEntries === 1 ? "y" : "ies"
              } to reach the ${maxEntries} entry limit.`
            : hint}
      </p>
    </div>
  );
}
