import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  UploadCloud,
  X,
} from "lucide-react";
import API from "../../api/axios";

const formatAmount = (value) =>
  `₱${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function AttendanceFinePaymentModal({
  isOpen,
  fines = [],
  organization = null,
  onClose,
  onSubmitted,
}) {
  const [method, setMethod] = useState("GCASH");
  const [receiptPreview, setReceiptPreview] = useState("");
  const [receiptFileName, setReceiptFileName] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [receiptMetadata, setReceiptMetadata] = useState(null);
  const [receiptProgress, setReceiptProgress] = useState(0);
  const [isParsingReceipt, setIsParsingReceipt] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const payableFines = useMemo(
    () => fines.filter((fine) => fine.status === "UNPAID"),
    [fines],
  );
  const total = payableFines.reduce(
    (sum, fine) => sum + Number(fine.amount || 0),
    0,
  );

  if (!isOpen) return null;

  const resetAndClose = () => {
    setMethod("GCASH");
    setReceiptPreview("");
    setReceiptFileName("");
    setReferenceNumber("");
    setReceiptMetadata(null);
    setReceiptProgress(0);
    setIsParsingReceipt(false);
    setIsSubmitting(false);
    setError("");
    setResult(null);
    onClose?.();
  };

  const setPaymentErrorReset = () => {
    setError("");
    setReferenceNumber("");
    setReceiptMetadata(null);
    setReceiptProgress(0);
  };

  const parseFineReceipt = async (file) => {
    setPaymentErrorReset();
    setReceiptPreview("");
    setReceiptFileName("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP GCash receipt image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("The receipt image must not exceed 5 MB.");
      return;
    }

    setReceiptFileName(file.name);
    setReceiptProgress(0);
    setReferenceNumber("");
    setReceiptMetadata(null);
    setError("");

    const reader = new FileReader();
    reader.onload = () => setReceiptPreview(String(reader.result || ""));
    reader.readAsDataURL(file);

    const formData = new FormData();
    formData.append("receipt", file);
    formData.append("claimedAmount", String(total));
    formData.append(
      "fineIds",
      JSON.stringify(payableFines.map((fine) => fine._id)),
    );
    formData.append("parseOnly", "true");

    setIsParsingReceipt(true);
    try {
      const response = await API.post("/payments/upload-receipt", formData, {
        onUploadProgress: ({ loaded, total: uploadTotal }) => {
          if (uploadTotal) {
            setReceiptProgress(Math.round((loaded / uploadTotal) * 100));
          }
        },
      });
      const extractedReference = String(response.referenceNumber || "");
      if (!/^\d{13}$/.test(extractedReference)) {
        throw new Error("A 13-digit reference number was not found.");
      }
      setReferenceNumber(extractedReference);
      setReceiptMetadata(response.data);
      setReceiptProgress(100);
    } catch (requestError) {
      setError(
        requestError.message ||
          "Unable to read a 13-digit reference from this receipt.",
      );
    } finally {
      setIsParsingReceipt(false);
    }
  };

  const submitGcash = async (event) => {
    event.preventDefault();
    if (method !== "GCASH") return;
    if (payableFines.length === 0) {
      setError("There are no unpaid attendance fines to settle.");
      return;
    }
    if (
      !receiptMetadata ||
      !/^\d{13}$/.test(referenceNumber.replace(/\D/g, ""))
    ) {
      setError(
        "Upload and parse a receipt with a readable 13-digit GCash reference number.",
      );
      return;
    }

    setIsSubmitting(true);
    setError("");
    try {
      const response = await API.post("/payments/attendance-fines", {
        fineIds: payableFines.map((fine) => fine._id),
        claimedAmount: total,
        referenceNumber: referenceNumber.replace(/\D/g, ""),
        receiptImageUrl: receiptMetadata.receiptImageUrl,
        ocrRawText: receiptMetadata.ocrRawText,
        extractedAmount: receiptMetadata.extractedAmount,
      });
      setResult(response);
      onSubmitted?.(response.data);
    } catch (requestError) {
      setError(
        requestError.message || "Unable to submit the attendance fine payment.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) resetAndClose();
      }}
    >
      <div className="modal-panel max-w-md p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#4A0E17]">
              Pay attendance fines
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {payableFines.length} unpaid fine
              {payableFines.length === 1 ? "" : "s"} selected
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="grid h-8 w-8 place-items-center text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close attendance fine payment"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
          <p className="text-[10px] font-black uppercase tracking-wide text-rose-600">
            Total due
          </p>
          <p className="mt-0.5 text-xl font-black text-rose-800">
            {formatAmount(total)}
          </p>
          <p className="mt-1 text-[10px] font-semibold text-rose-600">
            Attendance fines must be paid in full.
          </p>
        </div>

        {result ? (
          <div className="space-y-4">
            <div
              className={`flex items-start gap-3 rounded-xl border p-4 text-xs ${
                result.status === "REJECTED"
                  ? "border-rose-200 bg-rose-50 text-rose-900"
                  : result.status === "VERIFIED"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              {result.status === "REJECTED" ? (
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              ) : result.status === "VERIFIED" ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              ) : (
                <Clock3 className="mt-0.5 h-5 w-5 shrink-0" />
              )}
              <div>
                <p className="font-bold">
                  {result.status === "REJECTED"
                    ? "Receipt rejected"
                    : result.status === "VERIFIED"
                      ? "Receipt verified"
                      : "Submitted for review"}
                </p>
                <p className="mt-1">
                  {result.message ||
                    (result.status === "VERIFIED"
                      ? "Attendance fines marked as paid."
                      : result.status === "REJECTED"
                        ? "The receipt was rejected."
                        : "The treasurer will verify the GCash statement or review the receipt before the fines are marked as paid.")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              className="w-full rounded-xl bg-[#4A0E17] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#601520]"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submitGcash} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {["GCASH", "CASH"].map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setMethod(option);
                    setError("");
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${
                    method === option
                      ? "border-[#4A0E17] bg-rose-50 text-[#4A0E17]"
                      : "border-slate-200 text-slate-500"
                  }`}
                >
                  {option === "GCASH" ? "Pay via GCash" : "Pay with cash"}
                </button>
              ))}
            </div>

            {error && (
              <div
                className="flex items-start gap-2 border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
                role="alert"
                aria-live="assertive"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}

            {method === "CASH" ? (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <p className="font-bold">Bring the exact amount to your treasurer.</p>
                <p>
                  Your attendance fines will be marked as paid after the
                  treasurer records the cash received.
                </p>
                <p className="text-sm font-black">{formatAmount(total)}</p>
              </div>
            ) : (
              <>
                {(organization?.gcashNumber ||
                  organization?.paymayaNumber ||
                  organization?.gcashQrImage) && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    <p className="font-bold">Send your payment here:</p>
                    <div className="mt-2 flex items-center gap-3">
                      {organization?.gcashQrImage && (
                        <img
                          src={organization.gcashQrImage}
                          alt="GCash QR code"
                          className="h-24 w-24 shrink-0 rounded-lg border border-emerald-200 bg-white object-contain"
                        />
                      )}
                      <div className="space-y-1 font-semibold">
                        {organization?.gcashNumber && (
                          <p>GCash: {organization.gcashNumber}</p>
                        )}
                        {organization?.paymayaNumber && (
                          <p>PayMaya: {organization.paymayaNumber}</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="attendance-fine-receipt"
                    className="mb-1.5 block text-xs font-bold text-slate-700"
                  >
                    GCash receipt image
                  </label>
                  <label
                    htmlFor="attendance-fine-receipt"
                    className="flex min-h-28 cursor-pointer flex-col items-center justify-center border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center hover:border-[#4A0E17] hover:bg-rose-50"
                  >
                    <UploadCloud
                      className="h-6 w-6 text-[#4A0E17]"
                      aria-hidden="true"
                    />
                    <span className="mt-2 text-xs font-bold text-slate-800">
                      {receiptFileName || "Choose GCash receipt image"}
                    </span>
                    <span className="mt-1 text-[11px] text-slate-500">
                      JPEG, PNG, or WebP up to 5 MB
                    </span>
                  </label>
                  <input
                    id="attendance-fine-receipt"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) =>
                      parseFineReceipt(event.target.files?.[0] || null)
                    }
                    disabled={isParsingReceipt || isSubmitting}
                    className="sr-only"
                  />
                </div>

                {receiptPreview && (
                  <div className="flex items-center gap-3 border border-slate-200 bg-slate-50 p-2.5">
                    <img
                      src={receiptPreview}
                      alt="Selected GCash receipt preview"
                      className="h-20 w-16 shrink-0 border border-slate-200 bg-white object-contain"
                    />
                    <p className="min-w-0 flex-1 truncate text-xs font-bold text-slate-700">
                      {receiptFileName}
                    </p>
                  </div>
                )}

                {isParsingReceipt && (
                  <div className="space-y-2" role="status">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                      <span className="flex items-center gap-2">
                        <LoaderCircle
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        {receiptProgress === 100
                          ? "Reading receipt"
                          : "Uploading receipt"}
                      </span>
                      <span>{receiptProgress}%</span>
                    </div>
                    <div className="h-2 overflow-hidden bg-slate-200">
                      <div
                        className="h-full bg-[#4A0E17] transition-[width]"
                        style={{ width: `${receiptProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="attendance-fine-reference"
                    className="mb-1 block text-xs font-bold text-slate-700"
                  >
                    13-digit GCash reference number
                  </label>
                  <div className="relative">
                    <input
                      id="attendance-fine-reference"
                      type="text"
                      value={referenceNumber}
                      readOnly
                      placeholder="Upload receipt to extract reference"
                      className="w-full border border-slate-200 bg-slate-50 px-3 py-2.5 pr-10 font-mono text-sm font-bold text-slate-800 outline-none"
                    />
                    {referenceNumber && (
                      <CheckCircle2
                        className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-600"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>

                {referenceNumber && (
                  <div className="border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                    Reference extracted successfully. Review it, then submit the
                    payment.
                  </div>
                )}
              </>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={resetAndClose}
                disabled={isSubmitting}
                className="border border-[#4A0E17]/30 bg-white px-3 py-2 text-xs font-bold text-[#4A0E17] hover:bg-[#4A0E17]/5"
              >
                Cancel
              </button>
              {method === "CASH" ? (
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520]"
                >
                  Done
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={
                    isSubmitting ||
                    isParsingReceipt ||
                    !receiptMetadata ||
                    !/^\d{13}$/.test(referenceNumber)
                  }
                  className="bg-[#4A0E17] px-4 py-2 text-xs font-bold text-white hover:bg-[#601520] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? "Submitting..." : "Submit for verification"}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
