import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileKey2,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import API from "../../api/axios";

const MAX_FILE_SIZE = 15 * 1024 * 1024;

// Translate raw API failures into short, actionable messages for the treasurer.
const friendlyStatementError = (requestError) => {
  const status = requestError?.status;
  const message = String(requestError?.message || "");

  if (status === 401) {
    return {
      title: "The PDF password didn't work.",
      hint: "Check the password used to protect the file on your phone, then try again.",
    };
  }
  if (status === 422 && /reference number/i.test(message)) {
    return {
      title: "No GCash reference numbers were found in that PDF.",
      hint: "Upload the Transaction History PDF downloaded from GCash.",
    };
  }
  if (status === 422) {
    return {
      title: "We couldn't read that PDF.",
      hint: "Confirm it's a valid GCash Transaction History PDF and that the password is correct, then try again.",
    };
  }
  if (status === 400) {
    return {
      title: "The statement and its password are required.",
      hint: "Choose the PDF file and enter the password used to protect it.",
    };
  }
  return {
    title: "We couldn't verify the statement right now.",
    hint: "Check your connection and try again. If it keeps failing, ask the system administrator for help.",
  };
};

export default function StatementUploadModal({ isOpen, onClose, onComplete }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const [showPdfPassword, setShowPdfPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [scanStage, setScanStage] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState("");
  const [errorHint, setErrorHint] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!isSubmitting) return undefined;

    const startedAt = Date.now();
    const elapsedTimer = window.setInterval(
      () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      1000,
    );
    const readingTimer = window.setTimeout(
      () => setScanStage("Opening and reading the PDF..."),
      700,
    );
    const scanningTimer = window.setTimeout(
      () => setScanStage("Scanning transactions for GCash references..."),
      1800,
    );

    return () => {
      window.clearInterval(elapsedTimer);
      window.clearTimeout(readingTimer);
      window.clearTimeout(scanningTimer);
    };
  }, [isSubmitting]);

  if (!isOpen) return null;

  const chooseFile = (nextFile) => {
    setError("");
    setErrorHint("");
    setResult(null);

    if (!nextFile) return;
    if (
      nextFile.type !== "application/pdf" &&
      !nextFile.name.toLowerCase().endsWith(".pdf")
    ) {
      setFile(null);
      setError("Choose a PDF GCash transaction statement.");
      return;
    }
    if (nextFile.size > MAX_FILE_SIZE) {
      setFile(null);
      setError("The statement PDF must not exceed 15 MB.");
      return;
    }
    setFile(nextFile);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setErrorHint("");
    setResult(null);
    setElapsedSeconds(0);

    if (!file) {
      setError("Select a PDF statement first.");
      return;
    }
    if (!pdfPassword.trim()) {
      setError("Enter the PDF password.");
      return;
    }

    const formData = new FormData();
    formData.append("statement", file);
    formData.append("pdfPassword", pdfPassword);
    setScanStage("Uploading the statement...");
    setElapsedSeconds(0);
    setIsSubmitting(true);

    try {
      const response = await API.post("/payments/verify-batch-pdf", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      // The shared API interceptor already unwraps Axios response.data. Keep the
      // full payload here; selecting response.data again discards the summary
      // wrapper and makes every displayed counter fall back to zero.
      const summary = response;
      setResult(summary);
      setScanStage("Statement scan completed.");
      onComplete?.(summary);
    } catch (requestError) {
      const friendly = friendlyStatementError(requestError);
      setError(friendly.title);
      setErrorHint(friendly.hint);
      setScanStage("Statement scan stopped.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 p-4"
      role="presentation"
    >
      <div
        className="mx-auto my-4 w-full max-w-lg rounded-2xl bg-white shadow-2xl sm:my-8"
        role="dialog"
        aria-modal="true"
        aria-labelledby="statement-upload-title"
      >
        <div className="flex items-start justify-between border-b border-slate-100 p-5">
          <div>
            <h2
              id="statement-upload-title"
              className="text-lg font-extrabold text-[#4A0E17]"
            >
              Verify GCash statement
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Upload the password-protected Transaction History PDF downloaded
              from GCash.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 p-5">
          {error && (
            <div
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
              role="alert"
              aria-live="assertive"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p className="font-bold">{error}</p>
                {errorHint && (
                  <p className="mt-1 text-[11px] font-normal leading-relaxed text-rose-700">
                    {errorHint}
                  </p>
                )}
              </div>
            </div>
          )}
          {isSubmitting && (
            <div
              className="flex items-center gap-3 rounded-xl border border-[#D4AF37]/60 bg-amber-50 p-4 text-sm font-bold text-[#4A0E17]"
              role="status"
              aria-live="polite"
            >
              <Loader2
                className="h-6 w-6 shrink-0 animate-spin text-[#7A610D]"
                aria-hidden="true"
              />
              <div>
                <p>{scanStage || "Preparing statement verification..."}</p>
                <p className="mt-1 text-xs font-normal text-slate-600">
                  Elapsed: {elapsedSeconds}s. Keep this window open while the
                  server reads and scans each PDF page.
                </p>
              </div>
            </div>
          )}

          {result && !isSubmitting && (
            <div
              className="flex items-start gap-2 border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800"
              role="status"
              aria-live="polite"
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p>{result.message || "Statement processed successfully."}</p>
                <p className="mt-1 text-[11px] font-normal">
                  Completed in {elapsedSeconds}s using{" "}
                  {result.data?.extractionMethod || "text"} extraction.
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2 font-normal sm:grid-cols-4">
                  <span>
                    Scanned:{" "}
                    <strong>{result.data?.totalReferencesScanned ?? 0}</strong>
                  </span>
                  <span>
                    Verified:{" "}
                    <strong>{result.data?.paymentsVerified ?? 0}</strong>
                  </span>
                  <span>
                    Already verified:{" "}
                    <strong>{result.data?.alreadyVerified ?? 0}</strong>
                  </span>
                  <span>
                    Unmatched:{" "}
                    <strong>{result.data?.unmatchedReferences ?? 0}</strong>
                  </span>
                </div>
              </div>
            </div>
          )}

          <div>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="sr-only"
              onChange={(event) => chooseFile(event.target.files?.[0])}
              disabled={isSubmitting}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isSubmitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-4 py-8 text-sm font-bold text-slate-600 hover:border-[#D4AF37] hover:bg-amber-50/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {file ? (
                <FileKey2
                  className="h-5 w-5 text-[#7A610D]"
                  aria-hidden="true"
                />
              ) : (
                <Upload className="h-5 w-5 text-[#7A610D]" aria-hidden="true" />
              )}
              <span>
                {file ? file.name : "Choose transaction statement PDF"}
              </span>
            </button>
          </div>

          <label className="block text-xs font-bold text-slate-700">
            PDF password
            <div className="relative mt-1.5">
              <input
                type={showPdfPassword ? "text" : "password"}
                value={pdfPassword}
                onChange={(event) => setPdfPassword(event.target.value)}
                placeholder="Enter your lastname and last 4 GCash account digits"
                autoComplete="off"
                disabled={isSubmitting}
                className="w-full rounded-xl border border-slate-300 py-2.5 pl-3 pr-11 text-sm font-normal text-slate-800 outline-none focus:border-[#7A610D] focus:ring-2 focus:ring-[#D4AF37]/30"
              />
              <button
                type="button"
                onClick={() => setShowPdfPassword((visible) => !visible)}
                disabled={isSubmitting}
                aria-label={
                  showPdfPassword ? "Hide PDF password" : "Show PDF password"
                }
                title={showPdfPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-xl text-slate-400 hover:text-[#7A610D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {showPdfPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-[#4A0E17]/30 bg-white px-4 py-2.5 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !file}
              className="inline-flex items-center gap-2 rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {isSubmitting ? "Scanning statement..." : "Verify statement"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
