import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  LoaderCircle,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import API from "../../api/axios";
import { useToast } from "../../util/toastContext";
import { confirmDialog } from "../confirmModal";

const AUDIENCE_OPTIONS = [
  { value: "All org members", label: "All members" },
  { value: "BSIT", label: "BSIT" },
  { value: "BSIS", label: "BSIS" },
  { value: "All Org Officers", label: "All Org Officers" },
];
const CATEGORIES = ["General", "Activity", "Clearance", "Others"];

const emptyForm = {
  name: "",
  description: "",
  category: "General",
  categoryOther: "",
  defaultAmount: "",
  defaultTargetAudience: "All org members",
  defaultRequiresClearance: false,
};

const inputClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none transition focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10";

const labelClass = "block text-[11px] font-bold text-slate-700";

const formatPeso = (value) =>
  `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

// Keep the amount readable while typing: digits, one decimal point, up to two
// decimal places, and comma separators on the whole part.
const formatAmountInput = (value) => {
  const raw = String(value ?? "")
    .replace(/,/g, "")
    .replace(/[^\d.]/g, "");
  if (!raw) return "";
  const [whole, ...rest] = raw.split(".");
  const decimals = rest.join("").slice(0, 2);
  const normalizedWhole = whole.replace(/^0+(?=\d)/, "");
  const grouped = normalizedWhole
    ? Number(normalizedWhole).toLocaleString("en-US")
    : "0";
  return raw.includes(".") ? `${grouped}.${decimals}` : grouped;
};

const audienceLabel = (value) =>
  AUDIENCE_OPTIONS.find((option) => option.value === value)?.label ||
  value ||
  "All members";

export default function DuesTypeManager({ isOpen, onClose, onChanged }) {
  const { showToast } = useToast();
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const loadTypes = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await API.get("/dues-types", {
        params: { includeArchived: "true" },
      });
      const data = response?.data || response;
      setTypes(Array.isArray(data) ? data : []);
    } catch (requestError) {
      setError(requestError.message || "Could not load dues types.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = window.setTimeout(() => {
      loadTypes();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, loadTypes]);

  if (!isOpen) return null;

  const openNew = () => {
    setForm(emptyForm);
    setError("");
    setIsFormOpen(true);
  };

  const updateForm = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({
      ...current,
      [name]:
        type === "checkbox"
          ? checked
          : name === "name"
            ? String(value || "").toUpperCase()
            : name === "defaultAmount"
              ? formatAmountInput(value)
              : value,
    }));
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!String(form.name || "").trim()) {
      setError("Dues type name is required.");
      return;
    }
    if (form.category === "Others" && !String(form.categoryOther || "").trim()) {
      setError("Specify the category when Others is selected.");
      return;
    }
    const confirmed = await confirmDialog({
      title: "Save this dues type?",
      message:
        "A dues type cannot be edited once it is created. Its amount and details are copied into each collection, and a collection can no longer be edited once the adviser approves it. Archive the dues type instead if it is no longer needed.",
      confirmLabel: "Save dues type",
      tone: "warning",
    });
    if (!confirmed) return;
    setSaving(true);
    setError("");
    try {
      const payload = {
        name: String(form.name || "").trim().toUpperCase(),
        description: String(form.description || "").trim(),
        category:
          form.category === "Others"
            ? String(form.categoryOther || "").trim()
            : form.category || "General",
        defaultAmount:
          Number(String(form.defaultAmount || "").replace(/,/g, "")) || 0,
        defaultTargetAudience:
          form.defaultTargetAudience || "All org members",
        defaultRequiresClearance: Boolean(form.defaultRequiresClearance),
      };
      const response = await API.post("/dues-types", payload);
      showToast(response.message || "Dues type saved.", "success");
      setIsFormOpen(false);
      setForm(emptyForm);
      await loadTypes();
      onChanged?.();
    } catch (requestError) {
      const message = requestError.message || "Could not save the dues type.";
      setError(message);
      showToast(message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async (type) => {
    const confirmed = await confirmDialog({
      title: "Archive dues type?",
      message: `Archive "${type.name}"? It will be hidden from new collections but existing collections keep their record.`,
      confirmLabel: "Archive",
      tone: "warning",
    });
    if (!confirmed) return;
    try {
      const response = await API.patch(`/dues-types/${type._id}/archive`);
      showToast(response.message || "Dues type archived.", "success");
      await loadTypes();
      onChanged?.();
    } catch (requestError) {
      showToast(requestError.message || "Could not archive.", "error");
    }
  };

  const handleRestore = async (type) => {
    try {
      const response = await API.patch(`/dues-types/${type._id}/restore`);
      showToast(response.message || "Dues type restored.", "success");
      await loadTypes();
      onChanged?.();
    } catch (requestError) {
      showToast(requestError.message || "Could not restore.", "error");
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4">
      <section className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#9A6F16]">
              Dues setup
            </p>
            <h2 className="text-base font-extrabold text-[#4A0E17]">
              Manage Dues Types
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Reusable collection definitions for the whole organization. No
              semester needed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4A0E17] px-3 py-2 text-xs font-bold text-white hover:bg-[#601520]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Dues Type
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {isFormOpen && (
            <form
              onSubmit={handleSave}
              className="mb-5 rounded-xl border border-[#D4AF37]/40 bg-[#FFF8E1] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold text-[#4A0E17]">
                  New dues type
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                  }}
                  className="text-[10px] font-bold text-slate-500 underline"
                >
                  Cancel
                </button>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className={labelClass}>
                  Name <span className="text-rose-600">*</span>
                  <input
                    className={`${inputClass} mt-1`}
                    name="name"
                    value={form.name}
                    onChange={updateForm}
                    maxLength={100}
                    placeholder="Membership Fee"
                    required
                  />
                </label>
                <label className={labelClass}>
                  Category
                  <select
                    className={`${inputClass} mt-1`}
                    name="category"
                    value={form.category}
                    onChange={updateForm}
                  >
                    {CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>
                {form.category === "Others" && (
                  <label className={`${labelClass} sm:col-span-2`}>
                    Specify category
                    <input
                      className={`${inputClass} mt-1`}
                      name="categoryOther"
                      value={form.categoryOther}
                      onChange={updateForm}
                      maxLength={100}
                      placeholder="e.g. Sports Fee"
                    />
                  </label>
                )}
                <label className={`${labelClass} sm:col-span-2`}>
                  Description
                  <textarea
                    className={`${inputClass} mt-1`}
                    name="description"
                    value={form.description}
                    onChange={updateForm}
                    rows={2}
                    maxLength={500}
                    placeholder="Purpose of this collection"
                  />
                </label>
                <label className={labelClass}>
                  Default amount per student
                  <input
                    type="text"
                    inputMode="decimal"
                    className={`${inputClass} mt-1`}
                    name="defaultAmount"
                    value={form.defaultAmount}
                    onChange={updateForm}
                    placeholder="0.00"
                  />
                </label>
                <label className={labelClass}>
                  Target audience
                  <select
                    className={`${inputClass} mt-1`}
                    name="defaultTargetAudience"
                    value={form.defaultTargetAudience}
                    onChange={updateForm}
                  >
                    {AUDIENCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 sm:col-span-2">
                  <input
                    type="checkbox"
                    name="defaultRequiresClearance"
                    checked={Boolean(form.defaultRequiresClearance)}
                    onChange={updateForm}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 accent-[#4A0E17]"
                  />
                  <span>Default to requiring clearance</span>
                </label>
              </div>
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">
                Dues types cannot be edited once created. A collection also
                cannot be edited after the adviser approves it. Archive the
                dues type instead of changing it.
              </p>
              {error && (
                <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700">
                  {error}
                </p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4A0E17] px-3 py-2 text-xs font-bold text-white hover:bg-[#601520] disabled:opacity-50"
                >
                  {saving && (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {saving ? "Saving..." : "Save Dues Type"}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs font-semibold text-slate-500">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Loading dues types...
            </div>
          ) : types.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-xs text-slate-500">
              No dues types yet. Add one so the direct collection form has a
              dropdown.
            </div>
          ) : (
            <div className="space-y-2">
              {types.map((type) => (
                <article
                  key={type._id}
                  className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-800">
                        {type.name}
                      </p>
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        {type.category}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          type.status === "archived"
                            ? "border-slate-200 bg-slate-100 text-slate-500"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {type.status === "archived" ? "Archived" : "Active"}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {formatPeso(type.defaultAmount)} default |{" "}
                      {audienceLabel(type.defaultTargetAudience)}
                      {type.defaultRequiresClearance
                        ? " | Requires clearance"
                        : ""}
                    </p>
                    {type.description && (
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                        {type.description}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {type.status === "archived" ? (
                      <button
                        type="button"
                        onClick={() => handleRestore(type)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-2.5 py-1.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleArchive(type)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-2.5 py-1.5 text-[10px] font-bold text-amber-800 hover:bg-amber-50"
                      >
                        <Archive className="h-3 w-3" />
                        Archive
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
