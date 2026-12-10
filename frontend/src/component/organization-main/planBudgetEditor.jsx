import { useRef, useState } from "react";
import { ClipboardPaste, Plus, Trash2 } from "lucide-react";
import { formatPeso } from "../../util/formatCurrency";
import {
  formatAmountInput,
  parseAmountInput,
  parseBudgetPaste,
} from "../../util/planText";

const MAX_BUDGET_ITEMS = 30;
const createEmptyItem = () => ({ description: "", amount: "" });

export default function PlanBudgetEditor({
  id,
  value,
  onChange,
  required = true,
  hint = "One row per item. Paste two columns from Excel or a line like Materials = PHP 9,000.",
  readOnly = false,
}) {
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteError, setPasteError] = useState("");
  const rowsRef = useRef(null);

  const items =
    Array.isArray(value) && value.length ? value : [createEmptyItem()];
  const total = items.reduce(
    (sum, item) => sum + parseAmountInput(item.amount),
    0,
  );
  const isFull = items.length >= MAX_BUDGET_ITEMS;

  const updateItem = (index, field, nextValue) => {
    onChange(
      items.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [field]: field === "amount" ? formatAmountInput(nextValue) : nextValue,
            }
          : item,
      ),
    );
  };

  const addRow = () => {
    if (isFull) return;
    onChange([...items, createEmptyItem()]);
    requestAnimationFrame(() => {
      const element = rowsRef.current;
      if (element) element.scrollTop = element.scrollHeight;
    });
  };

  const removeRow = (index) => {
    if (items.length <= 1) {
      onChange([createEmptyItem()]);
      return;
    }
    onChange(items.filter((_item, itemIndex) => itemIndex !== index));
  };

  const handlePasteAdd = () => {
    const parsed = parseBudgetPaste(pasteText);
    if (!parsed.length) {
      setPasteError("No budget rows were found in the pasted text.");
      return;
    }

    const kept = items.filter(
      (item) => String(item.description || "").trim() || item.amount,
    );
    const combined = [
      ...kept,
      ...parsed.map((item) => ({
        description: item.description,
        amount: formatAmountInput(item.amount),
      })),
    ];

    if (combined.length > MAX_BUDGET_ITEMS) {
      setPasteError(
        `A project can have at most ${MAX_BUDGET_ITEMS} budget items.`,
      );
      return;
    }

    onChange(combined);
    setPasteText("");
    setPasteError("");
    setShowPaste(false);
  };

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-xs font-bold text-slate-700">
          Budgetary requirement
          {required && <span className="text-rose-600"> *</span>}
        </label>
        <span className="flex shrink-0 items-baseline gap-3">
          <span className="text-[10px] font-bold text-slate-400">
            {items.length}/{MAX_BUDGET_ITEMS} rows
          </span>
          <span className="text-[11px] font-extrabold text-emerald-800">
            Total: ₱{formatPeso(total)}
          </span>
        </span>
      </div>

      <div
        ref={rowsRef}
        className="mt-1.5 max-h-72 space-y-2 overflow-y-auto overscroll-contain pr-1"
      >
        {items.map((item, index) => (
          <div key={`budget-row-${index}`} className="flex items-center gap-2">
            <input
              id={index === 0 ? id : undefined}
              value={item.description}
              onChange={
                readOnly
                  ? undefined
                  : (event) =>
                      updateItem(index, "description", event.target.value)
              }
              readOnly={readOnly}
              maxLength={200}
              placeholder="For example: Materials for the cart"
              className={`min-w-0 flex-1 rounded-md border px-3 py-2 text-sm outline-none transition ${
                readOnly
                  ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                  : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
              }`}
            />
            <div className="relative w-32 shrink-0">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                ₱
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={item.amount}
                onChange={
                  readOnly
                    ? undefined
                    : (event) =>
                        updateItem(index, "amount", event.target.value)
                }
                readOnly={readOnly}
                placeholder="0.00"
                aria-label={`Amount for budget item ${index + 1}`}
                className={`w-full rounded-md border py-2 pl-6 pr-3 text-right text-sm outline-none transition ${
                  readOnly
                    ? "cursor-default border-slate-200 bg-slate-100 text-slate-600"
                    : "border-slate-300 bg-white text-slate-900 focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
                }`}
              />
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => removeRow(index)}
                title="Remove budget item"
                aria-label={`Remove budget item ${index + 1}`}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
      </div>

      {!readOnly && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addRow}
            disabled={isFull}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#4A0E17]/25 bg-white px-2.5 py-1.5 text-[10px] font-extrabold text-[#4A0E17] hover:bg-[#4A0E17]/5 disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400 disabled:hover:bg-white"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add row
          </button>
          <button
            type="button"
            onClick={() => {
              setShowPaste((current) => !current);
              setPasteError("");
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[10px] font-extrabold text-slate-600 hover:bg-slate-50"
          >
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            {showPaste ? "Hide paste box" : "Paste rows"}
          </button>
        </div>
      )}

      {!readOnly && showPaste && (
        <div className="mt-2 rounded-md border border-dashed border-slate-300 bg-slate-50 p-2">
          <textarea
            value={pasteText}
            onChange={(event) => {
              setPasteText(event.target.value);
              setPasteError("");
            }}
            rows={4}
            placeholder={
              "Materials for the cart\t9,000.00\nPrizes\t6,000.00"
            }
            aria-label="Paste budget rows"
            className="block w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-xs leading-5 text-slate-900 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-[10px] text-slate-500">
              One item per line. Amounts can include peso signs and commas.
            </p>
            <button
              type="button"
              onClick={handlePasteAdd}
              disabled={!pasteText.trim()}
              className="shrink-0 rounded-md bg-[#4A0E17] px-3 py-1.5 text-[10px] font-extrabold text-white hover:bg-[#601520] disabled:opacity-50"
            >
              Add rows
            </button>
          </div>
          {pasteError && (
            <p className="mt-1 text-[10px] font-bold text-rose-600">
              {pasteError}
            </p>
          )}
        </div>
      )}

      <p className="mt-1 text-[10px] font-medium text-slate-400">{hint}</p>
    </div>
  );
}
