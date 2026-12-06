const AttendanceFine = require("../models/AttendanceFine");

// Accepts either an array, a JSON array string, or a comma-separated list so
// multipart GCash uploads and JSON cash payloads share one parser.
const parseFineIds = (value) => {
  if (Array.isArray(value)) {
    return [...new Set(value.map((item) => String(item)).filter(Boolean))];
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parseFineIds(parsed);
      } catch {
        // Fall through to the comma-separated parser.
      }
    }
    return [
      ...new Set(
        trimmed
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ];
  }
  return [];
};

const getFineTotal = (fines = []) =>
  fines.reduce((sum, fine) => sum + Number(fine?.amount || 0), 0);

const findPayableFines = async ({
  fineIds,
  studentId,
  organizationIds,
  requireUnpaid = true,
}) => {
  const query = {
    _id: { $in: fineIds },
    org: { $in: organizationIds },
  };
  if (studentId) query.student = studentId;
  if (requireUnpaid) query.status = "UNPAID";
  return AttendanceFine.find(query).lean();
};

const markFineIdsPaid = async ({ fineIds, payment, paidBy }) => {
  const ids = (fineIds || []).map((item) => String(item)).filter(Boolean);
  if (!ids.length || !payment?._id) return 0;
  const result = await AttendanceFine.updateMany(
    { _id: { $in: ids }, status: { $ne: "WAIVED" } },
    {
      $set: {
        status: "PAID",
        paidAt: new Date(),
        paidBy: paidBy || null,
        payment: payment._id,
      },
    },
  );
  return result.modifiedCount ?? result.nModified ?? 0;
};

const markPaymentFinesPaid = async (payment, paidBy) => {
  const fineIds = (payment?.fineAllocations || []).map(
    (allocation) => allocation?.fine?._id || allocation?.fine,
  );
  return markFineIdsPaid({ fineIds, payment, paidBy });
};

module.exports = {
  parseFineIds,
  getFineTotal,
  findPayableFines,
  markFineIdsPaid,
  markPaymentFinesPaid,
};
