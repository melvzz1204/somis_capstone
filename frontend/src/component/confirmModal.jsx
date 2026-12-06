import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AlertTriangle, Info } from "lucide-react";

const ConfirmContext = createContext(null);

// Module-level handler so non-component helpers can open the same dialog.
let confirmHandler = null;

// eslint-disable-next-line react-refresh/only-export-components
export const confirmDialog = (options = {}) => {
  if (confirmHandler) return confirmHandler(options);
  if (typeof window === "undefined") return Promise.resolve(false);
  if (options?.prompt) {
    const answer = window.prompt(
      options.prompt.label || options?.message || "",
      options.prompt.defaultValue || "",
    );
    return Promise.resolve(answer);
  }
  return Promise.resolve(window.confirm(options?.message || ""));
};

const toneStyles = {
  danger: {
    Icon: AlertTriangle,
    iconWrap: "bg-rose-50 text-rose-600",
    confirm: "bg-rose-600 hover:bg-rose-700",
  },
  warning: {
    Icon: AlertTriangle,
    iconWrap: "bg-amber-50 text-amber-600",
    confirm: "bg-amber-600 hover:bg-amber-700",
  },
  info: {
    Icon: Info,
    iconWrap: "bg-[#4A0E17]/5 text-[#4A0E17]",
    confirm: "bg-[#4A0E17] hover:bg-[#601520]",
  },
};

const fieldClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-[#4A0E17] focus:ring-2 focus:ring-[#4A0E17]/10";

export function ConfirmProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const [value, setValue] = useState("");
  const [preset, setPreset] = useState("");
  const [fieldError, setFieldError] = useState("");
  const resolverRef = useRef(null);
  const inputRef = useRef(null);

  const show = useCallback((options = {}) => {
    const prompt = options.prompt || null;
    setValue(
      prompt?.defaultValue ??
        (Array.isArray(prompt?.presets) ? "" : prompt?.value) ??
        "",
    );
    setPreset(prompt?.presets?.length ? prompt.defaultValue || "" : "");
    setFieldError("");
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setDialog({
        title: options.title || "Please confirm",
        message: options.message || "",
        confirmLabel: options.confirmLabel || "Confirm",
        cancelLabel: options.cancelLabel || "Cancel",
        tone: options.tone || "info",
        prompt,
      });
    });
  }, []);

  useEffect(() => {
    confirmHandler = show;
    return () => {
      if (confirmHandler === show) confirmHandler = null;
    };
  }, [show]);

  const close = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setDialog(null);
    setFieldError("");
    resolve?.(result);
  }, []);

  const handleCancel = useCallback(() => {
    close(dialog?.prompt ? null : false);
  }, [close, dialog]);

  const handleConfirm = useCallback(() => {
    if (dialog?.prompt) {
      const usesPresets = Array.isArray(dialog.prompt.presets);
      const finalValue =
        usesPresets && preset && preset !== "Others" ? preset : value.trim();
      if (dialog.prompt.required && !finalValue) {
        setFieldError(
          dialog.prompt.requiredMessage ||
            dialog.prompt.error ||
            "This field is required.",
        );
        return;
      }
      close(finalValue);
      return;
    }
    close(true);
  }, [close, dialog, preset, value]);

  useEffect(() => {
    if (!dialog) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") handleCancel();
      if (
        event.key === "Enter" &&
        dialog.prompt &&
        event.target.id === "confirm-dialog-input" &&
        event.target.tagName !== "TEXTAREA"
      ) {
        event.preventDefault();
        handleConfirm();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [dialog, handleCancel, handleConfirm]);

  useEffect(() => {
    if (dialog?.prompt && inputRef.current) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [dialog]);

  const tone = toneStyles[dialog?.tone] || toneStyles.info;
  const Icon = tone.Icon;
  const usesPresets = Array.isArray(dialog?.prompt?.presets);
  const showCustomInput =
    dialog?.prompt && (!usesPresets || preset === "Others");

  return (
    <ConfirmContext.Provider value={show}>
      {children}
      {dialog && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={handleCancel}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3 px-5 py-4">
              <span
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${tone.iconWrap}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3
                  id="confirm-dialog-title"
                  className="text-sm font-extrabold text-slate-900"
                >
                  {dialog.title}
                </h3>
                {dialog.message && (
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                    {dialog.message}
                  </p>
                )}
                {dialog.prompt && (
                  <div className="mt-3">
                    <label
                      htmlFor={
                        usesPresets && preset !== "Others"
                          ? "confirm-dialog-preset"
                          : "confirm-dialog-input"
                      }
                      className="text-[11px] font-bold text-slate-700"
                    >
                      {dialog.prompt.label || "Details"}
                    </label>
                    {usesPresets && (
                      <select
                        id="confirm-dialog-preset"
                        aria-label={dialog.prompt.label || "Reason"}
                        value={preset}
                        onChange={(event) => {
                          setPreset(event.target.value);
                          setFieldError("");
                          if (event.target.value !== "Others") {
                            setValue("");
                          }
                        }}
                        className={fieldClass}
                      >
                        <option value="">Select a reason</option>
                        {dialog.prompt.presets.map((reason) => (
                          <option key={reason} value={reason}>
                            {reason}
                          </option>
                        ))}
                        <option value="Others">Others</option>
                      </select>
                    )}
                    {showCustomInput &&
                      (dialog.prompt.multiline === false ? (
                        <input
                          id="confirm-dialog-input"
                          ref={inputRef}
                          type="text"
                          value={value}
                          onChange={(event) => {
                            setValue(event.target.value);
                            setFieldError("");
                          }}
                          maxLength={dialog.prompt.maxLength || 200}
                          placeholder={dialog.prompt.placeholder || ""}
                          className={fieldClass}
                        />
                      ) : (
                        <textarea
                          id="confirm-dialog-input"
                          ref={inputRef}
                          value={value}
                          onChange={(event) => {
                            setValue(event.target.value);
                            setFieldError("");
                          }}
                          rows={dialog.prompt.rows || 3}
                          maxLength={dialog.prompt.maxLength || 500}
                          placeholder={dialog.prompt.placeholder || ""}
                          className={`${fieldClass} resize-none`}
                        />
                      ))}
                    {fieldError && (
                      <p className="mt-1 text-[11px] font-semibold text-rose-600">
                        {fieldError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                {dialog.cancelLabel}
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className={`rounded-lg px-4 py-2 text-xs font-bold text-white ${tone.confirm}`}
              >
                {dialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useConfirm() {
  return useContext(ConfirmContext) || confirmDialog;
}

export default ConfirmProvider;
