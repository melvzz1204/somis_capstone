const mongoose = require("mongoose");
const { createWorker } = require("tesseract.js");
const { PDFParse, PasswordException } = require("pdf-parse");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const User = require("../models/User");
const Member = require("../models/MemberOrganization");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodFilter,
  SEMESTERS,
} = require("../util/academicPeriod");
const { getMemberOrganizationIds } = require("../util/memberOrganizations");
const {
  getOrganizationWithChildrenIds,
} = require("../util/memberOrganizations");
const {
  PAYMENT_STATUSES,
  normalizeReferenceNumber,
} = require("../models/Payment");
const { getPaymentFeeAllocations } = require("../util/paymentAllocations");
const {
  parseFineIds,
  getFineTotal,
  findPayableFines,
  markFineIdsPaid,
  markPaymentFinesPaid,
} = require("../util/attendanceFinePayments");

const PAYMENT_PUBLIC_FIELDS =
  "student member organization fee feeAllocations fineAllocations event claimedAmount extractedAmount paymentMethod referenceNumber cashReceiptNumber cashNotes recordedBy paidAt receiptImageUrl status failureReason verificationMethod verifiedAt remitted remittedAt createdAt updatedAt";

/**
 * @param {unknown} value
 * @returns {boolean}
 */
const isObjectId = (value) =>
  mongoose.Types.ObjectId.isValid(String(value ?? ""));

const normalizeEmail = (value) =>
  String(value || "").trim().toLowerCase();

/**
 * Submits a GCash reference against an organization fee.
 * Amount and organization are always derived from the server-side fee record.
 *
 * @route POST /api/v1/payments
 * @access Student
 */
const createPayment = async (req, res) => {
  const feeId = req.body?.feeId;
  const paymentMethod = String(
    req.body?.paymentMethod || "GCASH",
  ).toUpperCase();
  const referenceNumber = normalizeReferenceNumber(req.body?.referenceNumber);
  const receiptImageUrl = String(req.body?.receiptImageUrl || "").trim();
  const ocrRawText = String(req.body?.ocrRawText || "").trim();
  const extractedAmount = Number(req.body?.extractedAmount);
  const hasReceiptMetadata = Boolean(receiptImageUrl && ocrRawText);

  if (
    !isObjectId(feeId) ||
    paymentMethod !== "GCASH" ||
    !/^\d{13}$/.test(referenceNumber)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Provide a valid fee and the 13-digit GCash reference number extracted from the receipt.",
    });
  }

  try {
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const fee = await Fee.findOne({
      _id: feeId,
      org: { $in: scopedOrganizationIds },
      ...getAcademicPeriodFilter(await getCurrentAcademicPeriod()),
      status: "active",
      approvalStatus: { $in: ["approved", null] },
      $or: [
        { "targetMembers.student": req.user._id },
        { "targetMembers.email": normalizeEmail(req.user.email) },
        { targetMembers: { $size: 0 } },
      ],
    }).select("org amount title targetMembers");

    if (!fee) {
      return res.status(404).json({
        success: false,
        message: "The selected active fee was not found for your organization.",
      });
    }

    const targetMember = fee.targetMembers.find(
      (target) =>
        String(target.student || "") === String(req.user._id) ||
        normalizeEmail(target.email) === normalizeEmail(req.user.email),
    );
    const targetIdentityQuery = targetMember?.member
      ? { $or: [{ member: targetMember.member }, { student: req.user._id }] }
      : { student: req.user._id };
    const existingFeePayment = await Payment.findOne({
      status: { $in: ["PENDING_MANUAL_REVIEW", "VERIFIED"] },
      $and: [
        targetIdentityQuery,
        {
          $or: [
            { fee: fee._id },
            { "feeAllocations.fee": fee._id },
          ],
        },
      ],
    })
      .select(PAYMENT_PUBLIC_FIELDS)
      .populate("fee", "title dueDate academicYear semester")
      .populate("feeAllocations.fee", "title dueDate academicYear semester");

    if (existingFeePayment?.feeAllocations?.length) {
      return res.status(409).json({
        success: false,
        message: "You already have an active bulk payment covering this fee.",
        data: existingFeePayment,
      });
    }

    if (
      existingFeePayment?.status === "VERIFIED" ||
      (existingFeePayment && !hasReceiptMetadata)
    ) {
      return res.status(409).json({
        success: false,
        message:
          existingFeePayment.status === "VERIFIED"
            ? "This fee has already been paid and verified."
            : "You already have an active payment submission for this fee.",
        data: existingFeePayment,
      });
    }

    if (existingFeePayment) {
      existingFeePayment.set({
        paymentMethod: "GCASH",
        referenceNumber,
        claimedAmount: fee.amount,
        extractedAmount:
          Number.isFinite(extractedAmount) && extractedAmount >= 0
            ? extractedAmount
            : undefined,
        receiptImageUrl,
        ocrRawText,
        verificationMethod: "OCR",
        failureReason: undefined,
        verifiedAt: undefined,
      });
      await existingFeePayment.save();
      await existingFeePayment.populate(
        "fee",
        "title dueDate academicYear semester",
      );

      return res.status(200).json({
        success: true,
        message: "Pending payment updated with the uploaded GCash receipt.",
        data: existingFeePayment,
      });
    }

    const payment = await Payment.create({
      student: req.user._id,
      member: targetMember?.member || undefined,
      organization: fee.org,
      fee: fee._id,
      claimedAmount: fee.amount,
      paymentMethod: "GCASH",
      extractedAmount:
        Number.isFinite(extractedAmount) && extractedAmount >= 0
          ? extractedAmount
          : undefined,
      referenceNumber,
      receiptImageUrl: hasReceiptMetadata ? receiptImageUrl : undefined,
      ocrRawText: hasReceiptMetadata ? ocrRawText : undefined,
      status: "PENDING_MANUAL_REVIEW",
      verificationMethod: hasReceiptMetadata ? "OCR" : "MANUAL",
    });

    await payment.populate("fee", "title dueDate academicYear semester");

    return res.status(201).json({
      success: true,
      message: "Payment submitted and awaiting statement verification.",
      data: payment,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This GCash reference number has already been submitted.",
      });
    }

    console.error("Payment submission failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to submit the payment.",
    });
  }
};

const createBulkPayment = async (req, res) => {
  const rawFeeIds = Array.isArray(req.body?.feeIds) ? req.body.feeIds : [];
  const feeIds = [
    ...new Set(
      rawFeeIds.map((feeId) => String(feeId || "").trim()).filter(Boolean),
    ),
  ];
  const paymentMethod = String(
    req.body?.paymentMethod || "GCASH",
  ).toUpperCase();
  const referenceNumber = normalizeReferenceNumber(req.body?.referenceNumber);
  const receiptImageUrl = String(req.body?.receiptImageUrl || "").trim();
  const ocrRawText = String(req.body?.ocrRawText || "").trim();
  const extractedAmount = Number(req.body?.extractedAmount);
  const hasReceiptMetadata = Boolean(receiptImageUrl && ocrRawText);

  if (
    !feeIds.length ||
    feeIds.length > 20 ||
    feeIds.some((feeId) => !isObjectId(feeId)) ||
    paymentMethod !== "GCASH" ||
    !/^\d{13}$/.test(referenceNumber)
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Provide valid dues collections and the 13-digit GCash reference number extracted from the receipt.",
    });
  }

  try {
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const period = await getCurrentAcademicPeriod();
    const fees = await Fee.find({
      _id: { $in: feeIds },
      org: { $in: scopedOrganizationIds },
      ...getAcademicPeriodFilter(period),
      status: "active",
      approvalStatus: { $in: ["approved", null] },
      $or: [
        { "targetMembers.student": req.user._id },
        { "targetMembers.email": normalizeEmail(req.user.email) },
        { targetMembers: { $size: 0 } },
      ],
    }).select("org amount title targetMembers");

    if (fees.length !== feeIds.length) {
      return res.status(404).json({
        success: false,
        message:
          "One or more selected dues collections were not found or are not payable.",
      });
    }

    const organizationIds = new Set(fees.map((fee) => String(fee.org)));
    if (organizationIds.size !== 1) {
      return res.status(400).json({
        success: false,
        message:
          "Pay all is only available for dues from one organization at a time.",
      });
    }

    const memberIds = [];
    fees.forEach((fee) => {
      const target = (fee.targetMembers || []).find(
        (member) =>
          String(member.student || "") === String(req.user._id) ||
          normalizeEmail(member.email) === normalizeEmail(req.user.email),
      );
      if (target?.member) memberIds.push(target.member);
    });

    const identityFilters = [{ student: req.user._id }];
    if (memberIds.length) {
      identityFilters.push({ member: { $in: memberIds } });
    }

    const existingPayments = await Payment.find({
      status: { $in: ["PENDING_MANUAL_REVIEW", "VERIFIED"] },
      $and: [
        { $or: identityFilters },
        {
          $or: [
            { fee: { $in: feeIds } },
            { "feeAllocations.fee": { $in: feeIds } },
          ],
        },
      ],
    })
      .select(PAYMENT_PUBLIC_FIELDS)
      .lean();

    const blockedFeeIds = new Set();
    existingPayments.forEach((payment) => {
      getPaymentFeeAllocations(payment).forEach((allocation) => {
        if (feeIds.includes(String(allocation.fee))) {
          blockedFeeIds.add(String(allocation.fee));
        }
      });
    });

    if (blockedFeeIds.size) {
      const blockedTitles = fees
        .filter((fee) => blockedFeeIds.has(String(fee._id)))
        .map((fee) => fee.title)
        .filter(Boolean);
      return res.status(409).json({
        success: false,
        message: `These dues already have an active payment: ${blockedTitles.join(
          ", ",
        )}.`,
      });
    }

    const duplicateReference = await Payment.exists({
      referenceNumber,
      status: "VERIFIED",
    });
    if (duplicateReference) {
      return res.status(409).json({
        success: false,
        message: "This GCash reference number has already been verified.",
      });
    }

    const feeAllocations = fees.map((fee) => ({
      fee: fee._id,
      amount: Number(fee.amount || 0),
    }));
    const total = feeAllocations.reduce(
      (sum, allocation) => sum + allocation.amount,
      0,
    );

    const payment = await Payment.create({
      student: req.user._id,
      member: memberIds[0] || undefined,
      organization: fees[0].org,
      feeAllocations,
      claimedAmount: total,
      paymentMethod: "GCASH",
      extractedAmount:
        Number.isFinite(extractedAmount) && extractedAmount >= 0
          ? extractedAmount
          : undefined,
      referenceNumber,
      receiptImageUrl: hasReceiptMetadata ? receiptImageUrl : undefined,
      ocrRawText: hasReceiptMetadata ? ocrRawText : undefined,
      status: "PENDING_MANUAL_REVIEW",
      verificationMethod: hasReceiptMetadata ? "OCR" : "MANUAL",
    });

    await payment.populate(
      "feeAllocations.fee",
      "title dueDate academicYear semester",
    );

    return res.status(201).json({
      success: true,
      message: `Payment for ${fees.length} dues collection${
        fees.length === 1 ? "" : "s"
      } submitted and awaiting statement verification.`,
      data: payment,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This GCash reference number has already been submitted.",
      });
    }

    console.error("Bulk payment submission failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to submit the bulk payment.",
    });
  }
};

const REFERENCE_DIGIT_PATTERN = /(?<!\d)(\d(?:[\s-]?\d){9,12})(?!\d)/g;

/**
 * Extracts unique 10-to-13-digit references from statement text. Spaces and
 * hyphens inside a reference are normalized, while phone-number-like runs are
 * excluded when preceded by a common phone label.
 *
 * @param {string} text
 * @returns {string[]}
 */
const extractStatementReferences = (text) => {
  const references = new Set();
  const source = String(text || "");
  let match;

  while ((match = REFERENCE_DIGIT_PATTERN.exec(source)) !== null) {
    const reference = match[1].replace(/[\s-]/g, "");
    const precedingText = source.slice(
      Math.max(0, match.index - 24),
      match.index,
    );

    if (
      /^\d{10,13}$/.test(reference) &&
      !/(?:mobile|phone|contact(?:\s+number)?)\s*[:#-]?\s*$/i.test(
        precedingText,
      )
    ) {
      references.add(reference);
    }
  }

  return [...references];
};

const isPdfPasswordError = (error) =>
  error instanceof PasswordException ||
  /password|encrypted|decrypt/i.test(String(error?.message || error));

let statementOcrWorkerPromise;
let statementOcrQueue = Promise.resolve();

const getStatementOcrWorker = async () => {
  if (!statementOcrWorkerPromise) {
    statementOcrWorkerPromise = createWorker("eng").catch((error) => {
      statementOcrWorkerPromise = undefined;
      throw error;
    });
  }
  return statementOcrWorkerPromise;
};

const recognizeStatementPage = (imageBuffer) => {
  const recognition = statementOcrQueue.then(async () => {
    const worker = await getStatementOcrWorker();
    const result = await worker.recognize(imageBuffer);
    return String(result.data?.text || "");
  });
  statementOcrQueue = recognition.catch(() => undefined);
  return recognition;
};

/**
 * Uses OCR as a fallback for image-only/scanned statement pages.
 * The normal text layer is attempted first because it is faster and more
 * accurate for digitally generated GCash PDFs.
 */
const extractScannedStatementText = async (parser) => {
  const screenshots = await parser.getScreenshot({
    scale: 1.5,
    imageBuffer: true,
    imageDataUrl: false,
  });
  const pageTexts = [];
  for (const [index, page] of screenshots.pages.entries()) {
    console.info(
      `[statement-scan] OCR page ${index + 1}/${screenshots.pages.length}`,
    );
    pageTexts.push(await recognizeStatementPage(Buffer.from(page.data)));
  }
  return pageTexts.join("\n");
};

/**
 * Verifies pending student payments from a password-protected GCash statement.
 *
 * @route POST /api/payments/verify-batch-pdf
 * @access Treasurer
 */
const verifyBatchPdf = async (req, res) => {
  const pdfPassword =
    typeof req.body?.pdfPassword === "string" ? req.body.pdfPassword : "";

  if (!req.file?.buffer) {
    return res.status(400).json({
      success: false,
      message: "A PDF statement file is required.",
    });
  }

  if (!pdfPassword.trim()) {
    return res.status(400).json({
      success: false,
      message: "The PDF password is required.",
    });
  }

  let parser;
  try {
    console.info(
      `[statement-scan] started file=${req.file.originalname || "statement.pdf"} size=${req.file.size || req.file.buffer.length} bytes`,
    );
    parser = new PDFParse({ data: req.file.buffer, password: pdfPassword });
    const result = await parser.getText();
    let rawText = String(result?.text || "");
    let references = extractStatementReferences(rawText);
    let extractionMethod = "text";

    console.info(
      `[statement-scan] text extraction found ${references.length} reference(s)`,
    );

    if (references.length === 0) {
      console.info(
        "[statement-scan] no text references; starting OCR fallback",
      );
      rawText = await extractScannedStatementText(parser);
      references = extractStatementReferences(rawText);
      extractionMethod = "ocr";
    }

    if (references.length === 0) {
      return res.status(422).json({
        success: false,
        message: "No valid GCash reference numbers were found in the PDF.",
      });
    }

    const verifiedAt = new Date();
    const period = await getCurrentAcademicPeriod();
    const periodFees = await Fee.find({
      org: req.user.organization,
      ...getAcademicPeriodFilter(period),
    })
      .select("_id")
      .lean();
    const periodFeeIds = periodFees.map((fee) => fee._id);
    const updateResult = await Payment.updateMany(
      {
        organization: req.user.organization,
        $or: [
          { fee: { $in: periodFeeIds } },
          { "feeAllocations.fee": { $in: periodFeeIds } },
          { "fineAllocations.0": { $exists: true } },
        ],
        status: "PENDING_MANUAL_REVIEW",
        referenceNumber: { $in: references },
      },
      {
        $set: {
          status: "VERIFIED",
          verificationMethod: "BULK_STATEMENT",
          verifiedAt,
          failureReason: undefined,
        },
      },
      { runValidators: true },
    );

    const finePayments = await Payment.find({
      organization: req.user.organization,
      status: "VERIFIED",
      referenceNumber: { $in: references },
      "fineAllocations.0": { $exists: true },
    })
      .select("_id fineAllocations")
      .lean();
    for (const finePayment of finePayments) {
      await markPaymentFinesPaid(finePayment, req.user._id);
    }

    const matchedCount =
      updateResult.modifiedCount ?? updateResult.nModified ?? 0;
    const alreadyVerifiedCount = await Payment.countDocuments({
      organization: req.user.organization,
      $or: [
        { fee: { $in: periodFeeIds } },
        { "feeAllocations.fee": { $in: periodFeeIds } },
        { "fineAllocations.0": { $exists: true } },
      ],
      status: "VERIFIED",
      referenceNumber: { $in: references },
    });

    console.info(
      `[statement-scan] completed method=${extractionMethod} references=${references.length} verified=${matchedCount}`,
    );

    return res.status(200).json({
      success: true,
      message: "GCash statement processed successfully.",
      data: {
        totalReferencesScanned: references.length,
        paymentsMatched: matchedCount,
        paymentsVerified: matchedCount,
        alreadyVerified: Math.max(0, alreadyVerifiedCount - matchedCount),
        unmatchedReferences: Math.max(
          0,
          references.length - alreadyVerifiedCount,
        ),
        extractionMethod,
      },
    });
  } catch (error) {
    if (isPdfPasswordError(error)) {
      return res.status(401).json({
        success: false,
        message: "Incorrect PDF password",
      });
    }

    console.error("[statement-scan] failed:", error);
    return res.status(422).json({
      success: false,
      message: "The PDF could not be read. Confirm the file and password.",
    });
  } finally {
    if (parser) {
      try {
        await parser.destroy();
      } catch (destroyError) {
        console.error("Failed to release PDF parser resources:", destroyError);
      }
    }
  }
};

/**
 * Lists payment submissions owned by the authenticated student.
 *
 * @route GET /api/v1/payments/mine
 * @access Student
 */
const listMyPayments = async (req, res) => {
  try {
    const period = await getCurrentAcademicPeriod();
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const periodFees = await Fee.find({
      org: { $in: scopedOrganizationIds },
      ...getAcademicPeriodFilter(period),
    })
      .select("_id")
      .lean();
    const periodFeeIds = periodFees.map((fee) => fee._id);
    const payments = await Payment.find({
      student: req.user._id,
      $or: [
        { fee: { $in: periodFeeIds } },
        { "feeAllocations.fee": { $in: periodFeeIds } },
        { "fineAllocations.0": { $exists: true } },
      ],
    })
      .select(PAYMENT_PUBLIC_FIELDS)
      .populate("fee", "title dueDate academicYear semester")
      .populate("feeAllocations.fee", "title dueDate academicYear semester")
      .populate({
        path: "fineAllocations.fine",
        select: "amount status reason event",
        populate: { path: "event", select: "title" },
      })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: payments.length,
      data: payments,
    });
  } catch (error) {
    console.error("Student payment retrieval failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve your payments.",
    });
  }
};

/**
 * Returns one payment only when it belongs to the authenticated student.
 * Used by the pending-status poller.
 *
 * @route GET /api/v1/payments/:paymentId
 * @access Student
 */
const getMyPayment = async (req, res) => {
  if (!isObjectId(req.params.paymentId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment identifier.",
    });
  }

  try {
    const payment = await Payment.findOne({
      _id: req.params.paymentId,
      student: req.user._id,
    })
      .select(PAYMENT_PUBLIC_FIELDS)
      .populate("fee", "title dueDate academicYear semester")
      .populate("feeAllocations.fee", "title dueDate academicYear semester")
      .populate({
        path: "fineAllocations.fine",
        select: "amount status reason event",
        populate: { path: "event", select: "title" },
      })
      .lean();

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    return res.status(200).json({ success: true, data: payment });
  } catch (error) {
    console.error("Payment status retrieval failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve payment status.",
    });
  }
};

/**
 * Records cash payments for several members of one dues collection in a
 * single request. Each member still gets their own Payment record so the
 * collection ledger and per-student balances stay accurate.
 *
 * @route POST /api/v1/payments/cash/bulk
 * @access Treasurer
 */
const recordBulkCashPayments = async (req, res) => {
  const feeId = req.body?.feeId;
  const rawMemberIds = Array.isArray(req.body?.memberIds)
    ? req.body.memberIds
    : [];
  const memberIds = [
    ...new Set(
      rawMemberIds.map((memberId) => String(memberId || "").trim()).filter(Boolean),
    ),
  ];
  const cashNotes = String(req.body?.cashNotes || "").trim();

  if (
    !isObjectId(feeId) ||
    memberIds.length === 0 ||
    memberIds.length > 200 ||
    memberIds.some((memberId) => !isObjectId(memberId))
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Select a valid dues collection and at least one eligible member.",
    });
  }

  try {
    const memberOrganizationIds = await getOrganizationWithChildrenIds(
      req.user.organization,
    );
    const period = await getCurrentAcademicPeriod();
    const fee = await Fee.findOne({
      _id: feeId,
      org: req.user.organization,
      ...getAcademicPeriodFilter(period),
      status: "active",
      approvalStatus: { $in: ["approved", null] },
    }).select("org amount title targetMembers");

    if (!fee) {
      return res.status(404).json({
        success: false,
        message: "The selected active dues collection was not found.",
      });
    }

    const members = await Member.find({
      _id: { $in: memberIds },
      organization: { $in: memberOrganizationIds },
      role: { $nin: ["Faculty Adviser", "Department Dean"] },
    }).select("name email idNumber role");

    if (members.length !== memberIds.length) {
      return res.status(404).json({
        success: false,
        message:
          "One or more selected members are not eligible organization members.",
      });
    }

    const targetMembers = fee.targetMembers || [];
    const targetMemberIds = new Set(
      targetMembers.map((member) => String(member.member || "")).filter(Boolean),
    );
    const targetStudentIds = new Set(
      targetMembers.map((member) => String(member.student || "")).filter(Boolean),
    );
    const targetEmails = new Set(
      targetMembers
        .map((member) => String(member.email || "").toLowerCase().trim())
        .filter(Boolean),
    );

    const emails = members
      .map((member) => String(member.email || "").toLowerCase().trim())
      .filter(Boolean);
    const students = emails.length
      ? await User.find({
          organization: { $in: memberOrganizationIds },
          email: { $in: emails },
          status: "Active",
        }).select("name email")
      : [];
    const studentByEmail = new Map(
      students.map((student) => [
        String(student.email || "").toLowerCase().trim(),
        student,
      ]),
    );

    const prepared = [];
    const ineligible = [];
    members.forEach((member) => {
      const memberEmail = String(member.email || "").toLowerCase().trim();
      const student = studentByEmail.get(memberEmail);
      const isTargeted =
        targetMembers.length === 0 ||
        targetMemberIds.has(String(member._id)) ||
        (student && targetStudentIds.has(String(student._id))) ||
        (memberEmail && targetEmails.has(memberEmail));

      if (!isTargeted) {
        ineligible.push(member.name);
        return;
      }
      prepared.push({ member, student });
    });

    if (ineligible.length) {
      return res.status(400).json({
        success: false,
        message: `These members are not covered by the selected collection: ${ineligible.join(
          ", ",
        )}.`,
      });
    }

    const identityQueries = [];
    prepared.forEach(({ member, student }) => {
      identityQueries.push({ member: member._id });
      if (student) identityQueries.push({ student: student._id });
    });

    const existingPayments = await Payment.find({
      fee: fee._id,
      status: { $in: ["PENDING_MANUAL_REVIEW", "VERIFIED"] },
      $or: identityQueries,
    })
      .select("member student status")
      .lean();

    if (existingPayments.length) {
      const blockedMemberIds = new Set();
      const blockedStudentIds = new Set();
      existingPayments.forEach((payment) => {
        if (payment.member) blockedMemberIds.add(String(payment.member));
        if (payment.student) blockedStudentIds.add(String(payment.student));
      });
      const conflicts = prepared
        .filter(
          ({ member, student }) =>
            blockedMemberIds.has(String(member._id)) ||
            (student && blockedStudentIds.has(String(student._id))),
        )
        .map(({ member }) => member.name);

      return res.status(409).json({
        success: false,
        message: `Cash payment already exists for: ${conflicts.join(", ")}.`,
      });
    }

    const now = new Date();
    const payments = await Payment.insertMany(
      prepared.map(({ member, student }) => ({
        student: student?._id || undefined,
        member: member._id,
        organization: fee.org,
        fee: fee._id,
        claimedAmount: fee.amount,
        paymentMethod: "CASH",
        cashNotes: cashNotes || undefined,
        recordedBy: req.user._id,
        paidAt: now,
        status: "VERIFIED",
        verificationMethod: "CASH_MANUAL",
        verifiedAt: now,
      })),
    );

    const populatedPayments = await Payment.find({
      _id: { $in: payments.map((payment) => payment._id) },
    })
      .populate("student", "name email")
      .populate("member", "name email idNumber role")
      .populate("fee", "title dueDate academicYear semester");

    return res.status(201).json({
      success: true,
      message: `${payments.length} cash payment${
        payments.length === 1 ? "" : "s"
      } recorded and verified.`,
      count: payments.length,
      data: populatedPayments,
    });
  } catch (error) {
    console.error("Bulk cash payment recording failed:", error);
    if (error?.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)
          .map((validationError) => validationError.message)
          .join(" "),
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to record the cash payments.",
    });
  }
};

/**
 * Records cash payments for several dues collections paid by one member in a
 * single request. Each collection still gets its own Payment record so the
 * per-collection ledger stays accurate.
 *
 * @route POST /api/v1/payments/cash/bulk-student
 * @access Treasurer
 */
const recordStudentBulkCashPayments = async (req, res) => {
  const memberId = req.body?.memberId;
  const rawFeeIds = Array.isArray(req.body?.feeIds) ? req.body.feeIds : [];
  const feeIds = [
    ...new Set(
      rawFeeIds.map((feeId) => String(feeId || "").trim()).filter(Boolean),
    ),
  ];
  const cashNotes = String(req.body?.cashNotes || "").trim();

  if (
    !isObjectId(memberId) ||
    feeIds.length === 0 ||
    feeIds.length > 20 ||
    feeIds.some((feeId) => !isObjectId(feeId))
  ) {
    return res.status(400).json({
      success: false,
      message:
        "Select a valid member and at least one eligible dues collection.",
    });
  }

  try {
    const memberOrganizationIds = await getOrganizationWithChildrenIds(
      req.user.organization,
    );
    const member = await Member.findOne({
      _id: memberId,
      organization: { $in: memberOrganizationIds },
      role: { $nin: ["Faculty Adviser", "Department Dean"] },
    }).select("name email idNumber role");

    if (!member) {
      return res.status(404).json({
        success: false,
        message: "The selected member is not an eligible organization member.",
      });
    }

    const memberEmail = String(member.email || "").toLowerCase().trim();
    const student = memberEmail
      ? await User.findOne({
          organization: { $in: memberOrganizationIds },
          email: memberEmail,
          status: "Active",
        }).select("name email")
      : null;

    const period = await getCurrentAcademicPeriod();
    const fees = await Fee.find({
      _id: { $in: feeIds },
      org: req.user.organization,
      ...getAcademicPeriodFilter(period),
      status: "active",
      approvalStatus: { $in: ["approved", null] },
    }).select("org amount title targetMembers");

    if (fees.length !== feeIds.length) {
      return res.status(404).json({
        success: false,
        message:
          "One or more selected dues collections were not found or are not payable.",
      });
    }

    const notApplicable = fees.filter((fee) => {
      const targets = fee.targetMembers || [];
      if (targets.length === 0) return false;
      return !targets.some(
        (target) =>
          String(target.member || "") === String(member._id) ||
          (student && String(target.student || "") === String(student._id)) ||
          (memberEmail &&
            String(target.email || "").toLowerCase().trim() === memberEmail),
      );
    });

    if (notApplicable.length) {
      return res.status(400).json({
        success: false,
        message: `These dues do not apply to ${member.name}: ${notApplicable
          .map((fee) => fee.title)
          .join(", ")}.`,
      });
    }

    const identityQueries = [{ member: member._id }];
    if (student) identityQueries.push({ student: student._id });

    const existingPayments = await Payment.find({
      fee: { $in: feeIds },
      status: { $in: ["PENDING_MANUAL_REVIEW", "VERIFIED"] },
      $or: identityQueries,
    })
      .select("fee status")
      .populate("fee", "title")
      .lean();

    if (existingPayments.length) {
      const blockedTitles = existingPayments
        .map((payment) => payment.fee?.title)
        .filter(Boolean);
      return res.status(409).json({
        success: false,
        message: `Cash payment already exists for: ${blockedTitles.join(
          ", ",
        )}.`,
      });
    }

    const now = new Date();
    const createdPayments = await Payment.insertMany(
      fees.map((fee) => ({
        student: student?._id || undefined,
        member: member._id,
        organization: fee.org,
        fee: fee._id,
        claimedAmount: fee.amount,
        paymentMethod: "CASH",
        cashNotes: cashNotes || undefined,
        recordedBy: req.user._id,
        paidAt: now,
        status: "VERIFIED",
        verificationMethod: "CASH_MANUAL",
        verifiedAt: now,
      })),
    );

    const populatedPayments = await Payment.find({
      _id: { $in: createdPayments.map((payment) => payment._id) },
    })
      .populate("student", "name email")
      .populate("member", "name email idNumber role")
      .populate("fee", "title dueDate academicYear semester");

    return res.status(201).json({
      success: true,
      message: `${createdPayments.length} cash payment${
        createdPayments.length === 1 ? "" : "s"
      } recorded and verified for ${member.name}.`,
      count: createdPayments.length,
      data: populatedPayments,
    });
  } catch (error) {
    console.error("Student bulk cash payment recording failed:", error);
    if (error?.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)
          .map((validationError) => validationError.message)
          .join(" "),
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to record the cash payments.",
    });
  }
};

/**
 * Records cash received by the treasurer for one or more attendance fines.
 * Fines are not dues collections, so this endpoint creates a Payment with
 * fineAllocations and immediately marks the fines as paid.
 *
 * @route POST /api/v1/payments/attendance-fines/cash
 * @access Treasurer
 */
const recordAttendanceFineCashPayments = async (req, res) => {
  const fineIds = parseFineIds(req.body?.fineIds);
  const cashNotes = String(req.body?.cashNotes || "").trim();
  const cashReceiptNumber = String(req.body?.cashReceiptNumber || "").trim();

  if (fineIds.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Select at least one attendance fine.",
    });
  }

  try {
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const fines = await findPayableFines({
      fineIds,
      organizationIds: scopedOrganizationIds,
    });
    if (fines.length !== fineIds.length) {
      return res.status(409).json({
        success: false,
        message:
          "One or more selected fines are already settled or do not belong to your organization.",
      });
    }

    const studentIds = new Set(fines.map((fine) => String(fine.student)));
    if (studentIds.size !== 1) {
      return res.status(400).json({
        success: false,
        message: "Record cash payments one student at a time.",
      });
    }

    const organizationIds = new Set(fines.map((fine) => String(fine.org)));
    if (organizationIds.size !== 1) {
      return res.status(400).json({
        success: false,
        message: "Select fines from one organization at a time.",
      });
    }

    const total = getFineTotal(fines);
    if (!(total > 0)) {
      return res.status(400).json({
        success: false,
        message: "The selected fines have no payable amount.",
      });
    }

    const now = new Date();
    const payment = await Payment.create({
      student: fines[0].student,
      member: fines[0].member || null,
      organization: fines[0].org || req.user.organization,
      claimedAmount: total,
      paymentMethod: "CASH",
      cashReceiptNumber: cashReceiptNumber || undefined,
      cashNotes,
      recordedBy: req.user._id,
      status: "VERIFIED",
      verificationMethod: "CASH_MANUAL",
      paidAt: now,
      verifiedAt: now,
      fineAllocations: fines.map((fine) => ({
        fine: fine._id,
        amount: Number(fine.amount || 0),
      })),
    });

    await markFineIdsPaid({
      fineIds: fines.map((fine) => fine._id),
      payment,
      paidBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      count: fines.length,
      total,
      message: `Recorded ${fines.length} attendance fine cash payment${
        fines.length === 1 ? "" : "s"
      }.`,
      data: payment,
    });
  } catch (error) {
    console.error("Attendance fine cash recording failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to record the attendance fine cash payment.",
    });
  }
};

/**
 * Creates a GCash payment for one or more attendance fines after the student
 * has parsed the receipt. The client sends the OCR metadata so the receipt is
 * not uploaded twice.
 *
 * @route POST /api/v1/payments/attendance-fines
 * @access Student
 */
const createAttendanceFinePayment = async (req, res) => {
  const fineIds = parseFineIds(req.body?.fineIds);
  const referenceNumber = normalizeReferenceNumber(req.body?.referenceNumber);
  const receiptImageUrl = String(req.body?.receiptImageUrl || "").trim();
  const ocrRawText = String(req.body?.ocrRawText || "").trim();
  const parsedExtractedAmount = Number(req.body?.extractedAmount);
  const extractedAmount =
    Number.isFinite(parsedExtractedAmount) && parsedExtractedAmount > 0
      ? parsedExtractedAmount
      : undefined;
  const claimedAmount = Number(req.body?.claimedAmount);

  if (fineIds.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Select at least one attendance fine.",
    });
  }

  if (fineIds.some((fineId) => !isObjectId(fineId))) {
    return res.status(400).json({
      success: false,
      message: "One or more attendance fine identifiers are invalid.",
    });
  }

  if (!/^\d{13}$/.test(referenceNumber)) {
    return res.status(400).json({
      success: false,
      message:
        "Provide the 13-digit GCash reference number extracted from the receipt.",
    });
  }

  if (!receiptImageUrl || !ocrRawText) {
    return res.status(400).json({
      success: false,
      message: "Upload and parse a GCash receipt before submitting.",
    });
  }

  try {
    const scopedOrganizationIds = await getMemberOrganizationIds(
      req.user.organization,
    );
    const fines = await findPayableFines({
      fineIds,
      studentId: req.user._id,
      organizationIds: scopedOrganizationIds,
    });
    if (fines.length !== fineIds.length) {
      return res.status(409).json({
        success: false,
        message:
          "One or more selected fines are already settled or do not belong to your membership.",
      });
    }

    const fineOrgIds = new Set(fines.map((fine) => String(fine.org)));
    if (fineOrgIds.size !== 1) {
      return res.status(400).json({
        success: false,
        message: "Select attendance fines from one organization at a time.",
      });
    }

    const total = getFineTotal(fines);
    if (!(total > 0)) {
      return res.status(400).json({
        success: false,
        message: "The selected attendance fines have no payable amount.",
      });
    }

    if (Number.isFinite(claimedAmount) && Math.abs(claimedAmount - total) >= 0.01) {
      return res.status(422).json({
        success: false,
        message: `The payment amount must match the selected fines total of PHP ${total.toFixed(2)}.`,
      });
    }

    const duplicate = await Payment.exists({ referenceNumber });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "This GCash reference number has already been submitted.",
      });
    }

    const amountMatched =
      Number.isFinite(extractedAmount) &&
      Math.abs(extractedAmount - total) < 0.01;
    if (Number.isFinite(extractedAmount) && !amountMatched) {
      return res.status(422).json({
        success: false,
        message: `Receipt amount PHP ${extractedAmount.toFixed(2)} does not match the total due PHP ${total.toFixed(2)}. Attendance fines must be paid in full.`,
      });
    }

    const payment = await Payment.create({
      student: req.user._id,
      organization: fines[0].org,
      claimedAmount: total,
      extractedAmount: Number.isFinite(extractedAmount)
        ? extractedAmount
        : undefined,
      referenceNumber,
      receiptImageUrl,
      ocrRawText,
      status: "PENDING_MANUAL_REVIEW",
      verificationMethod: "OCR",
      verifiedAt: undefined,
      failureReason: amountMatched
        ? undefined
        : "We could not read the receipt amount. The Treasurer will review it manually.",
      fineAllocations: fines.map((fine) => ({
        fine: fine._id,
        amount: Number(fine.amount || 0),
      })),
    });

    return res.status(201).json({
      success: true,
      message:
        "Payment submitted for Treasurer verification. The fines will be marked as paid after the GCash statement or manual review.",
      status: payment.status,
      referenceNumber,
      data: payment,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This GCash reference number has already been submitted.",
      });
    }
    console.error("Attendance fine payment submission failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to submit the attendance fine payment.",
    });
  }
};

/**
 * Lists organization-scoped payments for a treasurer audit view.
 *
 * @route GET /api/v1/payments/audit?status=VERIFIED
 * @access Treasurer
 */
const listPaymentAudit = async (req, res) => {
  const requestedStatus = String(req.query.status || "ALL").toUpperCase();

  if (
    requestedStatus !== "ALL" &&
    !PAYMENT_STATUSES.includes(requestedStatus)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment status filter.",
    });
  }

  try {
    const requestedYear = String(req.query.academicYear || "").trim();
    const requestedSemester = String(req.query.semester || "").trim();
    const period =
      requestedYear && SEMESTERS.includes(requestedSemester)
        ? { academicYear: requestedYear, semester: requestedSemester }
        : await getCurrentAcademicPeriod();
    const periodFees = await Fee.find({
      org: req.user.organization,
      ...getAcademicPeriodFilter(period),
    })
      .select("_id")
      .lean();
    const query = {
      organization: req.user.organization,
      $or: [
        { fee: { $in: periodFees.map((fee) => fee._id) } },
        {
          "feeAllocations.fee": {
            $in: periodFees.map((fee) => fee._id),
          },
        },
        { "fineAllocations.0": { $exists: true } },
      ],
    };
    if (requestedStatus !== "ALL") query.status = requestedStatus;

    const payments = await Payment.find(query)
      .select(`${PAYMENT_PUBLIC_FIELDS} rawSmsMessage`)
      .populate("student", "name email")
      .populate("member", "name email idNumber role")
      .populate("fee", "title")
      .populate("feeAllocations.fee", "title")
      .populate({
        path: "fineAllocations.fine",
        select: "amount status reason event",
        populate: { path: "event", select: "title" },
      })
      .sort({ verifiedAt: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: payments.length,
      data: payments,
    });
  } catch (error) {
    console.error("Treasurer payment audit retrieval failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve the payment audit.",
    });
  }
};

/**
 * Records an over-the-counter cash payment after the treasurer physically
 * receives the money. This is deliberately treasurer-only and immediately
 * verified because the treasurer is the source of confirmation.
 *
 * @route POST /api/v1/payments/cash
 * @access Treasurer
 */
const recordCashPayment = async (req, res) => {
  const feeId = req.body?.feeId;
  const memberId = req.body?.memberId;
  const studentIdentifier = String(req.body?.studentIdentifier || "").trim();
  const cashReceiptNumber = String(req.body?.cashReceiptNumber || "").trim();
  const cashNotes = String(req.body?.cashNotes || "").trim();

  if (!isObjectId(feeId) || (!isObjectId(memberId) && !studentIdentifier)) {
    return res.status(400).json({
      success: false,
      message: "A valid roster member and fee are required.",
    });
  }

  try {
    const memberOrganizationIds = await getOrganizationWithChildrenIds(
      req.user.organization,
    );
    const memberLookup = isObjectId(memberId)
      ? { _id: memberId }
      : {
          $or: [
            { idNumber: studentIdentifier },
            { email: studentIdentifier.toLowerCase() },
          ],
        };
    const member = await Member.findOne({
      ...memberLookup,
      organization: { $in: memberOrganizationIds },
      role: { $nin: ["Faculty Adviser", "Department Dean"] },
    }).select("name email idNumber role");
    if (!member) {
      return res.status(404).json({
        success: false,
        message: "The selected member is not an eligible organization member.",
      });
    }

    const student = await User.findOne({
      organization: { $in: memberOrganizationIds },
      email: member.email.toLowerCase().trim(),
      status: "Active",
    }).select("name email");
    const targetQueries = [
      { "targetMembers.member": member._id },
      { "targetMembers.email": normalizeEmail(member.email) },
      { targetMembers: { $size: 0 } },
    ];
    if (student) {
      targetQueries.push({ "targetMembers.student": student._id });
    }
    const period = await getCurrentAcademicPeriod();
    const fee = await Fee.findOne({
      _id: feeId,
      org: req.user.organization,
      ...getAcademicPeriodFilter(period),
      status: "active",
      approvalStatus: { $in: ["approved", null] },
      $or: targetQueries,
    }).select("org amount title targetMembers");
    if (!fee)
      return res.status(404).json({
        success: false,
        message:
          "The selected active fee was not found or does not apply to this member.",
      });

    const identityQueries = [{ member: member._id }];
    if (student) identityQueries.push({ student: student._id });
    const existing = await Payment.findOne({
      $or: identityQueries,
      fee: fee._id,
      status: { $in: ["PENDING_MANUAL_REVIEW", "VERIFIED"] },
    }).select(PAYMENT_PUBLIC_FIELDS);
    if (existing)
      return res.status(409).json({
        success: false,
        message:
          existing.status === "VERIFIED"
            ? "This fee is already paid."
            : "This member already has an active payment for this fee.",
        data: existing,
      });

    const payment = await Payment.create({
      student: student?._id || undefined,
      member: member._id,
      organization: fee.org,
      fee: fee._id,
      claimedAmount: fee.amount,
      paymentMethod: "CASH",
      cashReceiptNumber: cashReceiptNumber || undefined,
      cashNotes: cashNotes || undefined,
      recordedBy: req.user._id,
      paidAt: new Date(),
      status: "VERIFIED",
      verificationMethod: "CASH_MANUAL",
      verifiedAt: new Date(),
    });
    await payment.populate("student", "name email");
    await payment.populate("member", "name email idNumber role");
    await payment.populate("fee", "title dueDate academicYear semester");

    return res.status(201).json({
      success: true,
      message: "Cash payment recorded and verified.",
      data: payment,
    });
  } catch (error) {
    console.error("Cash payment recording failed:", error);
    if (error?.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: Object.values(error.errors)
          .map((validationError) => validationError.message)
          .join(" "),
      });
    }
    return res
      .status(500)
      .json({ success: false, message: "Unable to record the cash payment." });
  }
};

module.exports = {
  createPayment,
  createBulkPayment,
  recordCashPayment,
  recordBulkCashPayments,
  recordStudentBulkCashPayments,
  recordAttendanceFineCashPayments,
  createAttendanceFinePayment,
  verifyBatchPdf,
  extractStatementReferences,
  getMyPayment,
  listMyPayments,
  listPaymentAudit,
  verifyPayment,
};

/**
 * Verifies or rejects a single pending payment. Scoped to the treasurer's
 * own organization, so class-collected payments can only be decided by the
 * organization treasurer they were remitted to.
 *
 * @route PATCH /api/v1/payments/:id/verify
 * @access Treasurer
 */
async function verifyPayment(req, res) {
  const decision = String(req.body?.decision || "");
  const remarks = String(req.body?.remarks || "").trim();

  if (!isObjectId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid payment identifier.",
    });
  }
  if (!["Approved", "Rejected"].includes(decision)) {
    return res.status(400).json({
      success: false,
      message: "A valid approval decision is required.",
    });
  }
  if (decision === "Rejected" && !remarks) {
    return res.status(400).json({
      success: false,
      message: "A rejection reason is required.",
    });
  }

  try {
    const payment = await Payment.findOne({
      _id: req.params.id,
      organization: req.user.organization,
    });
    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found for your organization.",
      });
    }
    if (payment.status !== "PENDING_MANUAL_REVIEW") {
      return res.status(409).json({
        success: false,
        message: "This payment has already received a final decision.",
      });
    }

    if (decision === "Approved") {
      payment.status = "VERIFIED";
      payment.verifiedAt = new Date();
      payment.failureReason = undefined;
    } else {
      payment.status = "REJECTED";
      payment.failureReason = remarks;
    }
    await payment.save();

    if (decision === "Approved" && payment.fineAllocations?.length) {
      await markPaymentFinesPaid(payment, req.user._id);
    }

    await payment.populate("member", "name email idNumber role");
    await payment.populate("fee", "title dueDate academicYear semester");
    await payment.populate(
      "feeAllocations.fee",
      "title dueDate academicYear semester",
    );
    await payment.populate({
      path: "fineAllocations.fine",
      select: "amount status reason event",
      populate: { path: "event", select: "title" },
    });

    return res.status(200).json({
      success: true,
      message:
        decision === "Approved"
          ? "Payment verified successfully."
          : "Payment rejected.",
      data: payment,
    });
  } catch (error) {
    console.error("Payment verification failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to save the payment decision.",
    });
  }
}
