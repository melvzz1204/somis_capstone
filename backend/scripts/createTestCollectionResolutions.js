require("dotenv").config();

const mongoose = require("mongoose");
const Organization = require("../src/models/OrganizationModels");
const User = require("../src/models/User");
const Meeting = require("../src/models/Meeting");
const Resolution = require("../src/models/Resolution");
const Fee = require("../src/models/Fee");
const FundBorrowing = require("../src/models/FundBorrowing");
const Event = require("../src/models/Event");
const { resolveTargetMembers } = require("../src/controllers/feeController");
const { getCurrentAcademicPeriod } = require("../src/util/academicPeriod");

const ORG_ID = "6ab76d6b4749cf56183be802";
const YEAR_END_FEE_ID = "6b135be326f945c2aa97d5c7";
const BORROW_AMOUNT = 12000;
const COLLECTION_DUE_DATE = new Date("2026-12-31T00:00:00+08:00");
const REPAYMENT_DUE_DATE = new Date("2027-01-31T00:00:00+08:00");
const MEETING_START = new Date("2026-12-05T09:00:00+08:00");
const MEETING_END = new Date("2026-12-05T11:00:00+08:00");
const REVIEW_DATE = new Date("2026-12-05T14:00:00+08:00");
const ADOPTED_DATE = new Date("2026-12-05T15:00:00+08:00");

const dryRun = process.argv.includes("--dry-run");

const roundMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

const formatPeso = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const specs = [
  {
    key: "paf",
    title:
      "A RESOLUTION AUTHORIZING THE COLLECTION OF PAF FOR AY 2026-2027",
    collectionTitle: "PAF",
    category: "paf",
    categoryLabel: "CICSSO PAF",
    amount: 455,
    proposalType: "collection",
    borrowing: {
      sourceType: "Dues",
      sourceName: "Year End Contribution",
      sourceFee: YEAR_END_FEE_ID,
      borrowedFromType: "Dues",
      borrowedFromFee: YEAR_END_FEE_ID,
      sourceContact: "",
      sourceReference: "",
    },
  },
  {
    key: "study-center",
    title:
      "A RESOLUTION AUTHORIZING THE COLLECTION OF STUDY CENTER FEE FOR AY 2026-2027",
    collectionTitle: "Study Center",
    category: "study_center",
    categoryLabel: "Study Center",
    amount: 300,
    proposalType: "collection",
    borrowing: {
      sourceType: "External",
      sourceName: "SOMIS Test Lender",
      sourceFee: null,
      borrowedFromType: "External",
      borrowedFromFee: null,
      sourceContact: "SOMIS Test Lender",
      sourceReference: "TEST-LENDER-001",
    },
  },
  {
    key: "week-fee",
    title:
      "A RESOLUTION AUTHORIZING THE COLLECTION OF CICSSO WEEK FEE FOR AY 2026-2027",
    collectionTitle: "CICSSO Week Fee",
    category: "organization_week_fee",
    categoryLabel: "CICSSO Week Fee",
    amount: 550,
    proposalType: "activity",
    activity: {
      proposalTitle: "CICSSO Week 2027",
      activityCategory: "Sports & Recreation",
      projectObjectives: "Promote camaraderie and school spirit.",
      projectDescription:
        "A week-long CICSSO celebration with activities for all members.",
      requestedStartDateTime: new Date("2027-01-18T08:00:00+08:00"),
      requestedEndDateTime: new Date("2027-01-22T17:00:00+08:00"),
      targetVenue: "Outdoor Grounds",
    },
    borrowing: {
      sourceType: "Dues",
      sourceName: "Year End Contribution",
      sourceFee: YEAR_END_FEE_ID,
      borrowedFromType: "Dues",
      borrowedFromFee: YEAR_END_FEE_ID,
      sourceContact: "",
      sourceReference: "",
    },
  },
];

const findUser = async (query, label) => {
  const user = await User.findOne(query);
  if (!user) {
    throw new Error(`Missing ${label} user.`);
  }
  return user;
};

const nextResolutionSequence = async () => {
  const rows = await Resolution.find({ org: ORG_ID })
    .select("resolutionNumber")
    .lean();
  return rows.reduce((max, row) => {
    const match = String(row.resolutionNumber || "").match(
      /^RES-2026-(\d+)$/,
    );
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
};

const buildActivityProposal = ({
  spec,
  targetMemberCount,
  meeting,
  secretary,
}) => {
  const expectedCollection = roundMoney(targetMemberCount * spec.amount);
  const totalBudgetAllocation = roundMoney(
    expectedCollection + BORROW_AMOUNT,
  );
  const duesSource = {
    name: spec.collectionTitle,
    amount: expectedCollection,
    basis: "Expected",
    sourceType: "Rate",
    studentCount: targetMemberCount,
    collectedAmount: 0,
    expectedCollection,
    ratePerStudent: spec.amount,
    linkedToDuesPlan: true,
  };
  const borrowedSource = {
    name: `Borrowed from ${spec.borrowing.sourceName}`,
    amount: BORROW_AMOUNT,
    basis: "Borrowed",
    sourceType: "Borrowed",
    borrowedFromType: spec.borrowing.borrowedFromType,
    borrowedFromFee: spec.borrowing.borrowedFromFee,
    borrowedFromName:
      spec.borrowing.borrowedFromType === "External"
        ? spec.borrowing.sourceName
        : "",
    borrowedFromContact: spec.borrowing.sourceContact,
    borrowedFromReference: spec.borrowing.sourceReference,
    repaymentDueDate: REPAYMENT_DUE_DATE,
    borrowingNotes: "Test borrowing for collection verification.",
  };
  const fundSources = [duesSource, borrowedSource];

  const base = {
    proposalType: spec.proposalType,
    requiresFeeCollection: true,
    duesCollectionTitle: spec.collectionTitle,
    duesCollectionCategory: spec.category,
    duesCollectionCategoryLabel: spec.categoryLabel,
    duesCollectionAmount: spec.amount,
    duesCollectionTargetYearLevel: "All",
    expectedAttendees: targetMemberCount,
    targetAudience: "All org members",
    targetProgram: "",
    targetYearLevel: "",
    targetSection: "",
    totalBudgetAllocation,
    fundSources,
    sourceOfFunds: fundSources.map((row) => row.name).join("\n"),
    projectLeadPerson: secretary.name,
    projectLeadContact: secretary.email,
    attachments: [],
  };

  if (spec.proposalType === "collection") {
    return {
      ...base,
      proposalTitle: spec.collectionTitle,
      activityCategory: "Others",
      activityCategoryOther: "Collection",
      projectObjectives: `Authorize the collection of ${spec.collectionTitle}.`,
      projectDescription: `Collection of ${spec.collectionTitle} at ${formatPeso(
        spec.amount,
      )} per student.`,
      requestedStartDateTime: meeting.startDateTime,
      requestedEndDateTime: meeting.endDateTime,
      targetVenue: "AVR",
      targetVenueOther: "",
    };
  }

  const activity = spec.activity;
  return {
    ...base,
    proposalTitle: activity.proposalTitle,
    activityCategory: activity.activityCategory,
    activityCategoryOther: "",
    projectObjectives: activity.projectObjectives,
    projectDescription: activity.projectDescription,
    requestedStartDateTime: activity.requestedStartDateTime,
    requestedEndDateTime: activity.requestedEndDateTime,
    targetVenue: activity.targetVenue,
    targetVenueOther: "",
  };
};

const reviewPayload = (user) => ({
  decision: "Approved",
  digitalSignature: user.name,
  remarks: "",
  reviewedBy: user._id,
  reviewedAt: REVIEW_DATE,
});

const DEFAULT_SCHEDULE = {
  morningIn: "08:00",
  morningOut: "12:00",
  afternoonIn: "13:00",
  afternoonOut: "17:00",
};

const buildAttendanceDays = (start, end) => {
  const cursor = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
  );
  const last = Date.UTC(
    end.getUTCFullYear(),
    end.getUTCMonth(),
    end.getUTCDate(),
  );
  const days = [];
  while (cursor.getTime() <= last) {
    days.push({
      day: days.length + 1,
      date: new Date(cursor),
      schedule: { ...DEFAULT_SCHEDULE },
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
};

(async () => {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("MONGO_URI is required.");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(mongoUri);

  const org = await Organization.findById(ORG_ID).lean();
  if (!org) {
    throw new Error("CICSSO organization not found.");
  }

  const president = await findUser(
    { email: "dummy.president@marsu.edu.ph" },
    "president",
  );
  const secretary = await findUser(
    { email: "dummy.secretary@marsu.edu.ph" },
    "secretary",
  );
  const adviser = await findUser(
    { email: "dummy.adviser@marsu.edu.ph" },
    "adviser",
  );
  const dean = await findUser(
    { email: "dummy.dean@marsu.edu.ph" },
    "dean",
  );
  const director = await findUser({ role: "director" }, "director");
  const admin = await findUser({ role: "admin" }, "admin");

  const period = await getCurrentAcademicPeriod();
  const { targetMembers } = await resolveTargetMembers(ORG_ID, "All");
  if (targetMembers.length === 0) {
    throw new Error("No eligible CICSSO members found.");
  }

  let meeting = await Meeting.findOne({
    organization: ORG_ID,
    title: "CICSSO Special Meeting - Collection Resolutions (Test)",
  });
  if (!meeting) {
    meeting = await Meeting.create({
      organization: ORG_ID,
      title: "CICSSO Special Meeting - Collection Resolutions (Test)",
      description:
        "Test meeting used to adopt the PAF, Study Center, and CICSSO Week Fee resolutions.",
      startDateTime: MEETING_START,
      endDateTime: MEETING_END,
      venue: "AVR",
      audience: "All Members",
      createdBy: president._id,
      endedAt: MEETING_END,
      viewedBy: [president._id],
      joins: [],
      attendance: [],
    });
    console.log(
      `${dryRun ? "[dry-run] " : ""}Created meeting: ${meeting.title}`,
    );
  } else {
    console.log(`Using existing meeting: ${meeting.title}`);
  }

  let sequence = await nextResolutionSequence();
  const summary = [];

  for (const spec of specs) {
    const expectedCollection = roundMoney(
      targetMembers.length * spec.amount,
    );
    const activityProposal = buildActivityProposal({
      spec,
      targetMemberCount: targetMembers.length,
      meeting,
      secretary,
    });

    let resolution = await Resolution.findOne({
      org: ORG_ID,
      title: spec.title,
    });
    if (!resolution) {
      sequence += 1;
      resolution = new Resolution({
        org: ORG_ID,
        meeting: meeting._id,
        resolutionNumber: `RES-2026-${String(sequence).padStart(3, "0")}`,
        seriesYear: 2026,
        title: spec.title,
        activityProposal,
        createdBy: secretary._id,
        status: "Adopted",
        submittedAt: new Date("2026-12-05T12:00:00+08:00"),
        adoptedAt: ADOPTED_DATE,
        adoptedBy: admin._id,
        presidentReview: reviewPayload(president),
        adviserReview: reviewPayload(adviser),
        deanReview: reviewPayload(dean),
        directorReview: reviewPayload(director),
        ovpsasReview: reviewPayload(admin),
      });
    } else {
      resolution.meeting = meeting._id;
      resolution.activityProposal = activityProposal;
      resolution.status = "Adopted";
      resolution.submittedAt = new Date("2026-12-05T12:00:00+08:00");
      resolution.adoptedAt = ADOPTED_DATE;
      resolution.adoptedBy = admin._id;
      resolution.presidentReview = reviewPayload(president);
      resolution.adviserReview = reviewPayload(adviser);
      resolution.deanReview = reviewPayload(dean);
      resolution.directorReview = reviewPayload(director);
      resolution.ovpsasReview = reviewPayload(admin);
    }

    if (!dryRun) await resolution.save();
    console.log(
      `${dryRun ? "[dry-run] " : ""}Resolution: ${resolution.resolutionNumber} | ${spec.collectionTitle} | ${formatPeso(
        expectedCollection,
      )}`,
    );

    let fee = await Fee.findOne({
      org: ORG_ID,
      resolution: resolution._id,
      title: spec.collectionTitle,
    });
    const feeFields = {
      org: ORG_ID,
      title: spec.collectionTitle,
      category: spec.category,
      amount: spec.amount,
      academicYear: period.academicYear,
      semester: period.semester,
      targetYearLevel: "All",
      targetMembers,
      targetMemberCount: targetMembers.length,
      expectedCollection,
      dueDate: COLLECTION_DUE_DATE,
      description: `Test collection for ${spec.collectionTitle}.`,
      createdBy: president._id,
      status: "active",
      approvalStatus: "approved",
      adviserReview: {
        decision: "Approved",
        remarks: "",
        reviewedBy: adviser._id,
        reviewedAt: REVIEW_DATE,
      },
      resolution: resolution._id,
      treasurerArchived: false,
    };
    if (!fee) {
      fee = new Fee(feeFields);
    } else {
      Object.assign(fee, feeFields);
    }
    if (!dryRun) await fee.save();
    console.log(
      `${dryRun ? "[dry-run] " : ""}Fee: ${fee.title} | ${targetMembers.length} members | ${formatPeso(
        expectedCollection,
      )}`,
    );

    if (spec.proposalType === "activity") {
      const activity = activityProposal;
      let event = await Event.findOne({
        org: ORG_ID,
        resolution: resolution._id,
      });
      if (!event) {
        const start = new Date(activity.requestedStartDateTime);
        const end = new Date(activity.requestedEndDateTime);
        event = new Event({
          org: ORG_ID,
          resolution: resolution._id,
          title: activity.proposalTitle,
          category: activity.activityCategory,
          description: activity.projectDescription,
          startDateTime: start,
          endDateTime: end,
          venue: activity.targetVenue,
          targetAudience: activity.targetAudience,
          expectedAttendees: activity.expectedAttendees,
          projectLeadPerson: activity.projectLeadPerson,
          projectLeadContact: activity.projectLeadContact,
          createdBy: president._id,
          attendanceSchedule: {
            ...DEFAULT_SCHEDULE,
            configuredAt: REVIEW_DATE,
            configuredBy: president._id,
          },
          attendanceDays: buildAttendanceDays(start, end),
        });
        if (!dryRun) await event.save();
        console.log(
          `${dryRun ? "[dry-run] " : ""}Event: ${event.title} | ${event.attendanceDays.length} day(s)`,
        );
      } else {
        console.log(`Using existing event: ${event.title}`);
      }
    }

    let borrowing = await FundBorrowing.findOne({
      organization: ORG_ID,
      resolution: resolution._id,
      sourceType: spec.borrowing.sourceType,
      sourceName: spec.borrowing.sourceName,
    });
    const borrowingFields = {
      organization: ORG_ID,
      resolution: resolution._id,
      sourceType: spec.borrowing.sourceType,
      sourceFee: spec.borrowing.sourceFee,
      sourceName: spec.borrowing.sourceName,
      sourceContact: spec.borrowing.sourceContact,
      sourceReference: spec.borrowing.sourceReference,
      principal: BORROW_AMOUNT,
      amountRepaid: 0,
      dueDate: REPAYMENT_DUE_DATE,
      status:
        spec.borrowing.sourceType === "Dues" ? "Active" : "Pending receipt",
      receivedAt: spec.borrowing.sourceType === "Dues" ? new Date() : null,
      notes: `Test borrowing for ${spec.collectionTitle}.`,
      academicYear: period.academicYear,
      semester: period.semester,
      createdBy: admin._id,
      approvedBy: admin._id,
    };
    if (!borrowing) {
      borrowing = new FundBorrowing(borrowingFields);
    } else {
      Object.assign(borrowing, borrowingFields);
    }
    if (!dryRun) await borrowing.save();
    console.log(
      `${dryRun ? "[dry-run] " : ""}Borrowing: ${borrowing.sourceName} | ${formatPeso(
        BORROW_AMOUNT,
      )} | ${borrowing.status}`,
    );

    summary.push({
      resolution: resolution.resolutionNumber,
      collection: spec.collectionTitle,
      perStudent: spec.amount,
      targetMembers: targetMembers.length,
      expectedCollection,
      borrowing: {
        source: spec.borrowing.sourceName,
        amount: BORROW_AMOUNT,
        status: borrowing.status,
      },
    });
  }

  console.log(`\n${dryRun ? "Dry run only. " : ""}Test data summary:`);
  summary.forEach((item) => {
    console.log(
      `- ${item.collection}: ${item.resolution} | ${item.targetMembers} members x ${formatPeso(
        item.perStudent,
      )} = ${formatPeso(item.expectedCollection)} | borrow ${formatPeso(
        item.borrowing.amount,
      )} from ${item.borrowing.source} (${item.borrowing.status})`,
    );
  });

  await mongoose.disconnect();
})().catch(async (error) => {
  console.error("Failed to create test collection data:", error);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
