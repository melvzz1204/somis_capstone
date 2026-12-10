const express = require("express");
const router = express.Router();
const crypto = require("crypto");

// Models & Utilities
const Organization = require("../models/OrganizationModels");
const AcademicPeriodSettings = require("../models/AcademicPeriodSettings");
const User = require("../models/User");
const Member = require("../models/MemberOrganization");
const StudentProfile = require("../models/studentProfile");
const Fee = require("../models/Fee");
const Payment = require("../models/Payment");
const Transaction = require("../models/Transaction");
const StudentFeeArchive = require("../models/StudentFeeArchive");
const Resolution = require("../models/Resolution");
const OrganizationDocument = require("../models/OrganizationDocument");
const {
  removeOrganizationDocumentFiles,
} = require("../controllers/organizationDocumentController");
const { protect, authorize } = require("../middleware/authMiddileware");
const sendOrgInviteEmail = require("../util/sendEmail");
const { normalizeSection } = require("../util/academicSection");
const upload = require("../middleware/upload");
const {
  getEffectiveClassRoster,
  ensureOfficerMemberRow,
  ensureOfficerStudentProfile,
} = require("../controllers/orgMemberController");
const { createSetupUrl } = require("../config/frontendUrl");
const {
  SEMESTERS,
  finalizeAcademicPeriodCatalog,
  getEffectiveAcademicPeriod,
  getCurrentAcademicPeriod,
  isValidAcademicYear,
} = require("../util/academicPeriod");

// =========================================================
// GET /v1/organizations - Fetch all registered organizations
// =========================================================
router.get("/", async (req, res) => {
  try {
    const filter = {};

    if (req.query.college) {
      filter.college = req.query.college;
    }

    if (req.query.status) {
      filter.status = req.query.status;
    }

    const organizations = await Organization.find(filter)
      .select(
        "name acronym college adviser president email status organizationType parentOrganization section program gcashNumber paymayaNumber gcashQrImage",
      )
      .populate("parentOrganization", "name acronym college organizationType")
      .sort({ college: 1, name: 1 });
    return res.status(200).json(organizations);
  } catch (error) {
    console.error("Error fetching organizations:", error);
    return res.status(500).json({ message: "Internal server error." });
  }
});

// =========================================================
// GET /v1/organizations/advisers - List all assigned faculty
// advisers across organizations (OVPSAS admin only)
// =========================================================
router.get("/advisers", protect, authorize("admin"), async (req, res) => {
  try {
    const advisers = await Member.find({ role: "Faculty Adviser" })
      .select(
        "name surname firstName middleInitial suffix email hasAccount organization createdAt",
      )
      .populate("organization", "name acronym college status")
      .sort({ name: 1 });

    return res.status(200).json(advisers);
  } catch (error) {
    console.error("Error fetching advisers:", error);
    return res.status(500).json({ message: "Failed to fetch advisers." });
  }
});

router.get("/academic-periods", protect, async (req, res) => {
  try {
    const organizationId = req.user?.organization;
    const isGlobalPeriodViewer = ["admin", "director"].includes(
      String(req.user?.role || ""),
    );
    if (!organizationId && !isGlobalPeriodViewer) {
      return res
        .status(400)
        .json({ message: "Organization context is required." });
    }

    const activePeriod = await getCurrentAcademicPeriod();
    const feeMatch = organizationId ? { org: organizationId } : {};
    const transactionMatch = organizationId
      ? { organization: organizationId }
      : {};
    const documentMatch = organizationId ? { org: organizationId } : {};
    const groupByPeriod = (collection, match) =>
      collection.aggregate([
        { $match: match },
        {
          $group: {
            _id: {
              academicYear: "$academicYear",
              semester: "$semester",
            },
            count: { $sum: 1 },
          },
        },
      ]);

    const [feeGroups, transactionGroups, documentGroups] = await Promise.all([
      groupByPeriod(Fee, feeMatch),
      groupByPeriod(Transaction, transactionMatch),
      OrganizationDocument.aggregate([
        { $match: documentMatch },
        {
          $group: {
            _id: {
              academicYear: "$schoolYear",
              semester: "$semester",
            },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const periods = new Map();
    // The system baseline starts at AY 2026-2027; earlier years are not shown
    // in the history selector.
    const baselineStartYear = 2026;
    const addGroup = (groups, bucket) => {
      groups.forEach((group) => {
        const academicYear = String(group._id?.academicYear || "").trim();
        if (!academicYear) return;
        if (Number(academicYear.slice(0, 4)) < baselineStartYear) return;
        const semester = String(group._id?.semester || "").trim();
        const key = `${academicYear}|${semester}`;
        if (!periods.has(key)) {
          periods.set(key, {
            academicYear,
            semester,
            counts: { fees: 0, transactions: 0, documents: 0 },
          });
        }
        periods.get(key).counts[bucket] += group.count || 0;
      });
    };
    addGroup(feeGroups, "fees");
    addGroup(transactionGroups, "transactions");
    addGroup(documentGroups, "documents");

    const activeKey = `${activePeriod.academicYear}|${activePeriod.semester}`;
    if (!periods.has(activeKey)) {
      periods.set(activeKey, {
        academicYear: activePeriod.academicYear,
        semester: activePeriod.semester,
        counts: { fees: 0, transactions: 0, documents: 0 },
      });
    }

    const data = finalizeAcademicPeriodCatalog([...periods.values()])
      .map((period) => ({
        ...period,
        isActive:
          period.academicYear === activePeriod.academicYear &&
          period.semester === activePeriod.semester,
      }))
      .sort(
        (left, right) =>
          right.academicYear.localeCompare(left.academicYear) ||
          right.semester.localeCompare(left.semester),
      );

    return res.json({
      success: true,
      data: { active: activePeriod, periods: data },
    });
  } catch (error) {
    console.error("Error fetching academic periods:", error);
    return res
      .status(500)
      .json({ message: "Could not load academic periods." });
  }
});

router.get("/academic-period", protect, async (req, res) => {
  try {
    const settings = await AcademicPeriodSettings.findOneAndUpdate(
      { key: "global" },
      { $setOnInsert: { key: "global", mode: "automatic" } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    return res.status(200).json({
      ...getEffectiveAcademicPeriod({ academicPeriod: settings }),
      configured: settings.mode === "manual",
    });
  } catch (error) {
    console.error("Error fetching academic period:", error);
    return res
      .status(500)
      .json({ message: "Failed to fetch academic period." });
  }
});

router.patch(
  "/academic-period",
  protect,
  authorize("admin"),
  async (req, res) => {
    try {
      const mode = String(req.body.mode || "")
        .trim()
        .toLowerCase();
      if (!["automatic", "manual"].includes(mode)) {
        return res.status(400).json({
          message: "Academic period mode must be automatic or manual.",
        });
      }

      const updatedAt = new Date();
      const update = {
        key: "global",
        mode,
        updatedBy: req.user._id,
        updatedAt,
      };

      if (mode === "manual") {
        const academicYear = String(req.body.academicYear || "").trim();
        const semester = String(req.body.semester || "").trim();
        if (!isValidAcademicYear(academicYear)) {
          return res.status(400).json({
            message: "Academic year must use consecutive years (YYYY-YYYY).",
          });
        }
        if (!SEMESTERS.includes(semester)) {
          return res.status(400).json({ message: "Select a valid semester." });
        }
        update.academicYear = academicYear;
        update.semester = semester;
      }

      const settings = await AcademicPeriodSettings.findOneAndUpdate(
        { key: "global" },
        { $set: update },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      );
      const effectivePeriod = getEffectiveAcademicPeriod({
        academicPeriod: settings,
      });

      await Organization.updateMany(
        {},
        {
          $set: {
            academicPeriod: {
              academicYear: effectivePeriod.academicYear,
              semester: effectivePeriod.semester,
              mode,
              updatedBy: req.user._id,
              updatedAt,
            },
          },
        },
      );

      return res.status(200).json({
        ...effectivePeriod,
        configured: mode === "manual",
      });
    } catch (error) {
      console.error("Error updating academic period:", error);
      return res
        .status(500)
        .json({ message: "Failed to update academic period." });
    }
  },
);

// =========================================================
// POST /v1/organizations - Register organization & send invite
// =========================================================
router.post("/", protect, authorize("admin"), async (req, res) => {
  try {
    const { name, acronym, adviser, email } = req.body;
    const organizationType = String(req.body.organizationType || "parent")
      .trim()
      .toLowerCase();
    const college = String(req.body.college || "").trim();
    const adviserSurname = String(adviser || "")
      .trim()
      .replace(/\s+/g, " ");

    // Child organizations are registered by their parent organization leader.
    if (organizationType === "suborganization") {
      return res.status(403).json({
        message:
          "Suborganizations must be registered by an organization leader.",
      });
    }

    if (organizationType !== "parent") {
      return res.status(400).json({
        message: "Only parent organizations may be registered by OVPSAS.",
      });
    }

    // 1. Basic validation
    if (!name || !acronym || !college || !adviserSurname || !email) {
      return res.status(400).json({
        message:
          "Organization name, acronym, college, faculty adviser surname, and email are required.",
      });
    }

    // 2. Check for duplicate acronym or name
    const existingOrg = await Organization.findOne({
      $or: [{ acronym: acronym.toUpperCase() }, { name }],
    });
    if (existingOrg) {
      return res.status(409).json({
        message: "An organization with this name or acronym already exists.",
      });
    }

    // 3. Save Organization record with its seeded faculty adviser. The
    // adviser manages organization officers from the adviser dashboard.
    const organization = new Organization({
      name,
      acronym,
      college,
      organizationType: "parent",
      parentOrganization: null,
      adviser: adviserSurname,
      president: "",
      email,
    });
    const savedOrg = await organization.save();

    // 4. Generate registration setup token (expires in 24h)
    const setupToken = crypto.randomBytes(32).toString("hex");
    const tokenExpires = Date.now() + 24 * 60 * 60 * 1000;

    // 5. Save pending User account with setupToken
    const newUser = new User({
      name: adviserSurname,
      email: email.toLowerCase(),
      role: "adviser",
      organization: savedOrg._id,
      setupToken,
      setupTokenExpires: tokenExpires,
    });
    await newUser.save(); // 👈 Password is no longer required when setupToken is present

    // The adviser is also part of the official roster. Their surname and
    // email come from OVPSAS, while the adviser manages the remaining officer
    // records from the adviser dashboard.
    await Member.create({
      name: adviserSurname,
      surname: adviserSurname,
      email: email.toLowerCase().trim(),
      role: "Faculty Adviser",
      organization: savedOrg._id,
      hasAccount: true,
    });

    // 6. Attempt delivery with bounded SMTP timeouts. Awaiting this prevents
    // serverless runtimes from terminating the request before the email sends.
    const setupUrl = createSetupUrl(setupToken);
    let emailStatus = "sent";
    try {
      await sendOrgInviteEmail(email, name, setupToken);
      console.log(`Invite email sent successfully to ${email}`);
    } catch (emailErr) {
      emailStatus = "failed";
      console.error(`Invite email failed for ${email}:`, emailErr.message);
    }

    // 7. Return the recovery link even when SMTP credentials/provider fail.
    return res.status(201).json({
      ...savedOrg.toObject(),
      demoSetupLink: setupUrl,
      emailStatus,
    });
  } catch (error) {
    console.error("Error creating organization:", error);
    return res.status(500).json({ message: "Internal server error." });
  }
});

// =========================================================
// POST /v1/organizations/suborganizations - Org leader registration
// =========================================================
router.post(
  "/suborganizations",
  protect,
  authorize("org_admin"),
  async (req, res) => {
    try {
      const { name, acronym, president, email } = req.body;
      const parentOrganizationId =
        req.user.organization?._id || req.user.organization;
      const parentOrganization =
        await Organization.findById(parentOrganizationId);

      if (!parentOrganization || parentOrganization.status !== "Active") {
        return res.status(403).json({
          message:
            "Only an active organization can register a suborganization.",
        });
      }

      const normalizedName = String(name || "").trim();
      const normalizedAcronym = String(acronym || "")
        .trim()
        .toUpperCase();
      const normalizedPresident = String(president || "")
        .trim()
        .replace(/\s+/g, " ");
      const normalizedEmail = String(email || "")
        .trim()
        .toLowerCase();

      if (
        !normalizedName ||
        !normalizedAcronym ||
        !normalizedPresident ||
        !normalizedEmail
      ) {
        return res.status(400).json({
          message:
            "Suborganization name, acronym, leader surname, and email are required.",
        });
      }

      const escapeRegex = (value) =>
        value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const duplicate = await Organization.findOne({
        $or: [
          { name: new RegExp(`^${escapeRegex(normalizedName)}$`, "i") },
          { acronym: new RegExp(`^${escapeRegex(normalizedAcronym)}$`, "i") },
        ],
      });
      if (duplicate) {
        return res.status(409).json({
          message: "An organization with this name or acronym already exists.",
        });
      }

      const emailOwner = await User.findOne({ email: normalizedEmail });
      if (emailOwner) {
        return res.status(409).json({
          message: "That email address is already assigned to another account.",
        });
      }

      // Mongoose's default collation is not available on every local MongoDB
      // setup, so validate the parent relationship explicitly before writing.
      if (parentOrganization.organizationType !== "parent") {
        return res.status(403).json({
          message:
            "Only a parent organization can register a suborganization.",
        });
      }

      const organization = await Organization.create({
        name: normalizedName,
        acronym: normalizedAcronym,
        college: parentOrganization.college,
        organizationType: "suborganization",
        parentOrganization: parentOrganization._id,
        president: normalizedPresident,
        email: normalizedEmail,
        status: "Active",
      });

      const setupToken = crypto.randomBytes(32).toString("hex");
      const newUser = await User.create({
        name: normalizedPresident,
        email: normalizedEmail,
        role: "org_admin",
        organization: organization._id,
        setupToken,
        setupTokenExpires: Date.now() + 24 * 60 * 60 * 1000,
      });

      const presidentMember = await Member.create({
        name: normalizedPresident,
        surname: normalizedPresident,
        email: normalizedPresidentEmail,
        role: "President",
        organization: organization._id,
        hasAccount: true,
      });

      // The new leader is automatically a regular member as well, with
      // clearance details adopted once the roster is completed.
      await ensureOfficerMemberRow(newUser);
      await ensureOfficerStudentProfile(newUser, presidentMember);

      // The new leader is automatically a regular member as well.
      await ensureOfficerMemberRow(newUser);

      const setupUrl = createSetupUrl(setupToken);
      let emailStatus = "sent";
      try {
        await sendOrgInviteEmail(normalizedEmail, normalizedName, setupToken, {
          registeredBy: parentOrganization.name,
          organizationType: "suborganization",
        });
      } catch (emailErr) {
        emailStatus = "failed";
        console.error(
          `Suborganization invite failed for ${normalizedEmail}:`,
          emailErr.message,
        );
      }

      return res.status(201).json({
        ...organization.toObject(),
        demoSetupLink: setupUrl,
        emailStatus,
        userId: newUser._id,
      });
    } catch (error) {
      console.error("Error creating suborganization:", error);
      if (error.code === 11000) {
        return res.status(409).json({
          message: "That email address is already assigned to another account.",
        });
      }
      return res.status(500).json({
        message:
          process.env.NODE_ENV === "development"
            ? `Failed to create suborganization: ${error.message}`
            : "Failed to create suborganization.",
      });
    }
  },
);

// =========================================================
// POST /v1/organizations/classes - Org leader class registration
// Registers a class (e.g. BSIT 3B) under the leader's parent organization
// together with its class president and class treasurer accounts.
// Officer names follow the roster format: Surname, First Name, M.I., Suffix.
// =========================================================
router.post(
  "/classes",
  protect,
  authorize("org_admin"),
  async (req, res) => {
    try {
      const parentOrganizationId =
        req.user.organization?._id || req.user.organization;
      const parentOrganization =
        await Organization.findById(parentOrganizationId);

      if (
        !parentOrganization ||
        parentOrganization.status !== "Active" ||
        parentOrganization.organizationType !== "parent"
      ) {
        return res.status(403).json({
          message: "Only an active parent organization can register a class.",
        });
      }

      const cleanPart = (value = "") =>
        String(value).trim().replace(/\s+/g, " ");
      const middleInitial = (value = "") => {
        const initial = cleanPart(value).replace(/\./g, "").charAt(0).toUpperCase();
        return initial ? `${initial}.` : "";
      };
      const formatOfficerName = ({ surname, firstName, middleInitial: mi, suffix }) => {
        const cleanSurname = cleanPart(surname);
        const cleanFirstName = cleanPart(firstName);
        const cleanMi = middleInitial(mi);
        const cleanSuffix = cleanPart(suffix);
        const givenName = [cleanFirstName, cleanMi].filter(Boolean).join(" ");
        const baseName =
          cleanSurname && givenName ? `${cleanSurname}, ${givenName}` : "";
        return [baseName, cleanSuffix].filter(Boolean).join(", ");
      };
      const parseBirthday = (value) => {
        if (!value) return null;
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? null : date;
      };
      const parseContact = (value) => String(value || "").replace(/\D/g, "");
      const parseAcademics = (prefix) => ({
        idNumber: cleanPart(req.body[`${prefix}IdNumber`]),
        yearLevel: cleanPart(req.body[`${prefix}YearLevel`]),
        contactNumber: parseContact(req.body[`${prefix}ContactNumber`]),
        birthDate: parseBirthday(req.body[`${prefix}Birthday`]),
      });

      const normalizedSection = normalizeSection(
        req.body.section,
        String(req.body.program || "").trim(),
        cleanPart(req.body.presidentYearLevel),
      );
      const normalizedProgram = String(req.body.program || "").trim();
      // Class codes use the program acronym ("BS Information Technology" +
      // "BSIT 1C" → "BSIT1C"), never the full program name glued together
      // ("BSINFORMATIONTECHNOLOGYBSIT1C").
      const programKey =
        (String(normalizedProgram).match(/[A-Z0-9]/g) || [])
          .join("")
          .toUpperCase() ||
        String(normalizedProgram || "")
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
      const compactSection = String(normalizedSection || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
      const sectionCore =
        programKey &&
        compactSection.startsWith(programKey) &&
        compactSection.length > programKey.length
          ? compactSection.slice(programKey.length)
          : compactSection;
      const sectionHasProgram = sectionCore !== compactSection;
      const normalizedName =
        String(req.body.name || "").trim() ||
        (sectionHasProgram
          ? normalizedSection
          : [normalizedProgram, normalizedSection].filter(Boolean).join(" ")) ||
        normalizedSection;
      const normalizedAcronym =
        String(req.body.acronym || "").trim().toUpperCase() ||
        `${programKey}${sectionCore}` ||
        compactSection;
      const president = {
        surname: cleanPart(req.body.presidentSurname || req.body.president),
        firstName: cleanPart(req.body.presidentFirstName),
        middleInitial: middleInitial(req.body.presidentMiddleInitial),
        suffix: cleanPart(req.body.presidentSuffix),
        email: String(req.body.presidentEmail || "").trim().toLowerCase(),
        ...parseAcademics("president"),
      };
      const treasurer = {
        surname: cleanPart(req.body.treasurerSurname || req.body.treasurer),
        firstName: cleanPart(req.body.treasurerFirstName),
        middleInitial: middleInitial(req.body.treasurerMiddleInitial),
        suffix: cleanPart(req.body.treasurerSuffix),
        email: String(req.body.treasurerEmail || "").trim().toLowerCase(),
        ...parseAcademics("treasurer"),
      };
      const presidentName = formatOfficerName(president);
      const treasurerName = formatOfficerName(treasurer);

      const academicError =
        "Each officer also needs a 7-character ID number, year level, an 11-digit contact number, and a birthdate (same details as regular member registration).";
      for (const officer of [president, treasurer]) {
        if (
          !officer.idNumber ||
          officer.idNumber.length !== 7 ||
          !officer.yearLevel ||
          !/^\d{11}$/.test(officer.contactNumber) ||
          !officer.birthDate
        ) {
          return res.status(400).json({
            message: academicError,
          });
        }
      }

      if (
        !normalizedProgram ||
        !normalizedSection ||
        !normalizedName ||
        !normalizedAcronym ||
        !president.surname ||
        !president.firstName ||
        !president.email ||
        !treasurer.surname ||
        !treasurer.firstName ||
        !treasurer.email
      ) {
        return res.status(400).json({
          message:
            "Program, section, and each officer's surname, first name, and email are required.",
        });
      }

      if (president.email === treasurer.email) {
        return res.status(400).json({
          message:
            "The president and treasurer must use different email addresses.",
        });
      }

      const escapeRegex = (value) =>
        value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const duplicate = await Organization.findOne({
        $or: [
          { name: new RegExp(`^${escapeRegex(normalizedName)}$`, "i") },
          { acronym: new RegExp(`^${escapeRegex(normalizedAcronym)}$`, "i") },
        ],
      });
      if (duplicate) {
        return res.status(409).json({
          message: "An organization with this name or code already exists.",
        });
      }

      // Accounts that never finished setup are simply re-invited into the
      // class role. Active *student* accounts from this same parent
      // organization are promoted in place: the same login becomes the class
      // officer login (role + organization switch with a fresh setup invite)
      // while their regular-member row and student profile stay intact, so
      // they keep clearance monitoring through the portal chooser — the same
      // dual-portal pattern used when registering organization officers.
      // Any other active account (officer, adviser, admin, or a student from
      // another organization) still blocks registration.
      const findReusableAccount = async (email, label) => {
        const owner = await User.findOne({ email });
        if (!owner || owner.status === "Pending")
          return { reusable: true, user: owner, label };
        const isOwnStudent =
          owner.status === "Active" &&
          owner.role === "student" &&
          String(owner.organization || "") ===
            String(parentOrganization._id || "");
        if (isOwnStudent)
          return { reusable: true, user: owner, label, promoted: true };
        return { reusable: false, user: owner, label };
      };
      const [presidentSlot, treasurerSlot] = await Promise.all([
        findReusableAccount(president.email, "president"),
        findReusableAccount(treasurer.email, "treasurer"),
      ]);
      const blockingSlot = [presidentSlot, treasurerSlot].find(
        (slot) => !slot.reusable,
      );
      if (blockingSlot) {
        return res.status(409).json({
          code: "EMAIL_HAS_ACCOUNT",
          message: `${blockingSlot.user.email} already has an active ${blockingSlot.user.role} account and cannot be assigned as class ${blockingSlot.label}. Pick someone without an officer account.`,
        });
      }

      const organization = await Organization.create({
        name: normalizedName,
        acronym: normalizedAcronym,
        college: parentOrganization.college,
        organizationType: "class",
        parentOrganization: parentOrganization._id,
        section: normalizedSection,
        program: normalizedProgram,
        president: presidentName,
        email: president.email,
        status: "Active",
      });

      const tokenExpires = Date.now() + 24 * 60 * 60 * 1000;
      const presidentToken = crypto.randomBytes(32).toString("hex");
      const treasurerToken = crypto.randomBytes(32).toString("hex");

      // Adopt the account when one is already pending for the email (e.g. a
      // roster member invited before); otherwise create it fresh. Either way
      // the officer gets a new setup invite for the class role. Promoted
      // students keep their regular-member row and student profile, so only
      // the login's role/organization changes.
      const adoptOfficerAccount = async (slot, displayName, email, role, token) => {
        if (slot.user) {
          slot.user.name = displayName;
          slot.user.role = role;
          slot.user.organization = organization._id;
          slot.user.status = "Pending";
          slot.user.setupToken = token;
          slot.user.setupTokenExpires = tokenExpires;
          await slot.user.save();
          return slot.user;
        }
        return User.create({
          name: displayName,
          email,
          role,
          organization: organization._id,
          setupToken: token,
          setupTokenExpires: tokenExpires,
        });
      };

      const [presidentUser, treasurerUser] = await Promise.all([
        adoptOfficerAccount(presidentSlot, presidentName, president.email, "org_admin", presidentToken),
        adoptOfficerAccount(treasurerSlot, treasurerName, treasurer.email, "treasurer", treasurerToken),
      ]);

      const [presidentMember, treasurerMember] = await Member.create([
        {
          name: presidentName,
          surname: president.surname,
          firstName: president.firstName,
          middleInitial: president.middleInitial,
          suffix: president.suffix,
          email: president.email,
          idNumber: president.idNumber,
          birthday: president.birthDate,
          year: president.yearLevel,
          program: normalizedProgram,
          section: normalizedSection,
          role: "President",
          organization: organization._id,
          hasAccount: true,
        },
        {
          name: treasurerName,
          surname: treasurer.surname,
          firstName: treasurer.firstName,
          middleInitial: treasurer.middleInitial,
          suffix: treasurer.suffix,
          email: treasurer.email,
          idNumber: treasurer.idNumber,
          birthday: treasurer.birthDate,
          year: treasurer.yearLevel,
          program: normalizedProgram,
          section: normalizedSection,
          role: "Treasurer",
          organization: organization._id,
          hasAccount: true,
        },
      ]);

      // The new class officers are automatically regular members as well,
      // with clearance details adopted from registration.
      await Promise.all([
        ensureOfficerMemberRow(presidentUser),
        ensureOfficerMemberRow(treasurerUser),
        ensureOfficerStudentProfile(presidentUser, presidentMember, {
          contactNumber: president.contactNumber,
        }),
        ensureOfficerStudentProfile(treasurerUser, treasurerMember, {
          contactNumber: treasurer.contactNumber,
        }),
      ]);

      // Invite delivery is best-effort; the setup links are always returned
      // so the org leader can share them manually when email fails.
      const invites = [
        { email: president.email, token: presidentToken, label: "president" },
        { email: treasurer.email, token: treasurerToken, label: "treasurer" },
      ];
      let emailStatus = "sent";
      const setupLinks = {};
      for (const invite of invites) {
        setupLinks[invite.label] = createSetupUrl(invite.token);
        try {
          await sendOrgInviteEmail(invite.email, normalizedName, invite.token, {
            registeredBy: parentOrganization.name,
            organizationType: "class",
          });
        } catch (emailErr) {
          emailStatus = "failed";
          console.error(
            `Class invite failed for ${invite.email}:`,
            emailErr.message,
          );
        }
      }

      return res.status(201).json({
        ...organization.toObject(),
        demoSetupLinks: setupLinks,
        emailStatus,
        presidentUserId: presidentUser._id,
        treasurerUserId: treasurerUser._id,
        promoted: {
          president: Boolean(presidentSlot.promoted),
          treasurer: Boolean(treasurerSlot.promoted),
        },
      });
    } catch (error) {
      console.error("Error creating class:", error);
      if (error.code === 11000) {
        return res.status(409).json({
          message: "That email address is already assigned to another account.",
        });
      }
      return res.status(500).json({
        message:
          process.env.NODE_ENV === "development"
            ? `Failed to create class: ${error.message}`
            : "Failed to create class.",
      });
    }
  },
);

// =========================================================
// PUT /v1/organizations/:organizationId - Edit organization
// =========================================================
// PATCH /v1/organizations/e-wallet - Treasurer e-wallet settings
// Sets the GCash / PayMaya numbers (and optional GCash QR image) members
// send dues payments to. Declared before "/:organizationId" so the path is
// not mistaken for an organization id.
// =========================================================
router.patch(
  "/e-wallet",
  protect,
  authorize("treasurer", "org_admin"),
  upload.single("gcashQr"),
  async (req, res) => {
    try {
      const orgId = req.user.organization?._id || req.user.organization;
      if (!orgId) {
        return res.status(400).json({
          message: "Organization context is required.",
        });
      }

      const normalizeNumber = (value) => {
        const digits = String(value || "").replace(/\D/g, "");
        if (!digits) return "";
        if (!/^09\d{9}$/.test(digits)) return null;
        return digits;
      };

      const gcashNumber = normalizeNumber(req.body.gcashNumber);
      const paymayaNumber = normalizeNumber(req.body.paymayaNumber);
      if (gcashNumber === null || paymayaNumber === null) {
        return res.status(400).json({
          message:
            "E-wallet numbers must be valid 11-digit mobile numbers starting with 09 (e.g. 09171234567).",
        });
      }

      const organization = await Organization.findById(orgId);
      if (!organization) {
        return res.status(404).json({ message: "Organization not found." });
      }

      organization.gcashNumber = gcashNumber;
      organization.paymayaNumber = paymayaNumber;
      if (req.file?.buffer && req.file?.mimetype) {
        organization.gcashQrImage = `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`;
      } else if (String(req.body.removeQr || "") === "true") {
        organization.gcashQrImage = null;
      }
      await organization.save();

      return res.status(200).json({
        gcashNumber: organization.gcashNumber,
        paymayaNumber: organization.paymayaNumber,
        gcashQrImage: organization.gcashQrImage,
      });
    } catch (error) {
      console.error("Error updating e-wallet details:", error);
      return res
        .status(500)
        .json({ message: "Failed to update e-wallet details." });
    }
  },
);

// =========================================================
// PUT /v1/organizations/:organizationId - Edit organization
// =========================================================
router.put(
  "/:organizationId",
  protect,
  authorize("admin"),
  async (req, res) => {
    try {
      const organization = await Organization.findById(
        req.params.organizationId,
      );
      if (!organization) {
        return res.status(404).json({ message: "Organization not found." });
      }

      const name = String(req.body.name || "").trim();
      const acronym = String(req.body.acronym || "")
        .trim()
        .toUpperCase();
      let college = String(req.body.college || "").trim();
      const program = String(req.body.program ?? organization.program ?? "").trim();
      const section = normalizeSection(
        req.body.section ?? organization.section ?? "",
        program,
        req.body.yearLevel ?? organization.yearLevel ?? "",
      );
      const organizationType = String(
        req.body.organizationType || organization.organizationType || "parent",
      )
        .trim()
        .toLowerCase();
      const president = String(req.body.president || "")
        .trim()
        .replace(/\s+/g, " ");
      const email = String(req.body.email || "")
        .trim()
        .toLowerCase();

      if (!["parent", "suborganization", "class"].includes(organizationType)) {
        return res.status(400).json({
          message: "Organization type must be parent, suborganization, or class.",
        });
      }

      let parentOrganization = null;
      if (["suborganization", "class"].includes(organizationType)) {
        const parentId =
          req.body.parentOrganization || organization.parentOrganization;
        if (!parentId) {
          return res.status(400).json({
            message:
              organizationType === "class"
                ? "A parent organization is required for a class."
                : "A parent organization is required for a suborganization.",
          });
        }
        parentOrganization = await Organization.findById(parentId);
        if (
          !parentOrganization ||
          String(parentOrganization._id) === String(organization._id)
        ) {
          return res
            .status(400)
            .json({ message: "Select a valid parent organization." });
        }
        if (parentOrganization.status !== "Active") {
          return res
            .status(400)
            .json({ message: "The parent organization must be active." });
        }
        college = parentOrganization.college;
      }

      const childCount = await Organization.countDocuments({
        parentOrganization: organization._id,
      });
      if (childCount > 0 && college !== organization.college) {
        return res.status(400).json({
          message:
            "A parent organization with suborganizations cannot change colleges.",
        });
      }

      if (!name || !acronym || !college || !president || !email) {
        return res.status(400).json({
          message:
            "Organization name, acronym, college, student leader/president surname, and email are required.",
        });
      }

      const duplicate = await Organization.findOne({
        _id: { $ne: organization._id },
        $or: [{ name }, { acronym }],
      }).collation({ locale: "en", strength: 2 });
      if (duplicate) {
        return res.status(409).json({
          message: "An organization with this name or acronym already exists.",
        });
      }

      const emailOwner = await User.findOne({
        _id: {
          $nin: await User.find({ organization: organization._id }).distinct(
            "_id",
          ),
        },
        email,
      });
      if (emailOwner) {
        return res.status(409).json({
          message: "That email address is already assigned to another account.",
        });
      }

      const previousEmail = organization.email;
      Object.assign(organization, {
        name,
        acronym,
        college,
        section,
        program,
        organizationType,
        parentOrganization: parentOrganization?._id || null,
        president,
        email,
      });
      await organization.save();

      // Keep the leader account and official president roster entry synchronized.
      const leaderUser = await User.findOne({
        organization: organization._id,
        role: "org_admin",
      });
      if (leaderUser) {
        leaderUser.name = president;
        leaderUser.email = email;
        await leaderUser.save();
      }
      await Member.findOneAndUpdate(
        {
          organization: organization._id,
          $or: [{ role: "President" }, { email: previousEmail }],
        },
        { name: president, surname: president, email },
      );

      return res.status(200).json(organization);
    } catch (error) {
      console.error("Error updating organization:", error);
      if (error.code === 11000) {
        return res.status(409).json({
          message: "That email address is already assigned to another account.",
        });
      }
      return res
        .status(500)
        .json({ message: "Failed to update organization." });
    }
  },
);

// =========================================================
// PATCH /v1/organizations/:organizationId/status - Activate/deactivate
// =========================================================
router.patch(
  "/:organizationId/status",
  protect,
  authorize("admin"),
  async (req, res) => {
    try {
      const status = req.body.status;
      if (!["Active", "Inactive"].includes(status)) {
        return res.status(400).json({
          message: "Organization status must be Active or Inactive.",
        });
      }

      const organization = await Organization.findById(
        req.params.organizationId,
      );
      if (!organization) {
        return res.status(404).json({ message: "Organization not found." });
      }
      organization.status = status;
      await organization.save();

      // A parent organization controls the availability of its child organizations.
      const childOrganizations = await Organization.find({
        parentOrganization: organization._id,
      }).select("_id");
      const organizationIds = [
        organization._id,
        ...childOrganizations.map((child) => child._id),
      ];
      await Organization.updateMany(
        { _id: { $in: organizationIds } },
        { $set: { status } },
      );

      // Deactivation immediately blocks every non-admin account under the org.
      await User.updateMany(
        { organization: { $in: organizationIds } },
        { status },
      );

      return res.status(200).json(organization);
    } catch (error) {
      console.error("Error changing organization status:", error);
      return res
        .status(500)
        .json({ message: "Failed to change organization status." });
    }
  },
);

// =========================================================
// GET /v1/organizations/classes - Leader's classes with roster counts
// =========================================================
router.get("/classes", protect, authorize("org_admin"), async (req, res) => {
  try {
    const parentId = req.user.organization?._id || req.user.organization;
    if (!parentId) {
      return res.status(400).json({ message: "Organization context is required." });
    }

    const classes = await Organization.find({
      organizationType: "class",
      parentOrganization: parentId,
    })
      .select("_id name acronym section program college status president email createdAt")
      .sort({ name: 1 })
      .lean();

    // Effective rosters: manual class rows plus onboarded parent members
    // auto-matched by section, deduped by getEffectiveClassRoster.
    const counted = await Promise.all(
      classes.map(async (item) => {
        const effective = await getEffectiveClassRoster(item._id);
        const roster = effective ? effective.members : [];
        const members = roster.filter((member) => member.role === "Member").length;
        const officers = roster.length - members;
        return { ...item, total: roster.length, members, officers };
      }),
    );

    return res.status(200).json(counted);
  } catch (error) {
    console.error("Error fetching classes:", error);
    return res.status(500).json({ message: "Failed to fetch classes." });
  }
});

// =========================================================
// GET /v1/organizations/classes/:classId - Class detail with roster
// =========================================================
router.get(
  "/classes/:classId",
  protect,
  authorize("org_admin"),
  async (req, res) => {
    try {
      const parentId = req.user.organization?._id || req.user.organization;
      const classOrg = await Organization.findOne({
        _id: req.params.classId,
        organizationType: "class",
        parentOrganization: parentId,
      })
        .populate("parentOrganization", "name acronym college")
        .lean();
      if (!classOrg) {
        return res.status(404).json({
          message: "Class not found under your organization.",
        });
      }

      const effective = await getEffectiveClassRoster(classOrg._id);
      const roster = effective ? effective.members : [];
      const officers = roster.filter((member) => member.role !== "Member");
      const members = roster.filter((member) => member.role === "Member");

      return res.status(200).json({
        ...classOrg,
        officers,
        members,
        totalCount: roster.length,
        memberCount: members.length,
        officerCount: officers.length,
      });
    } catch (error) {
      console.error("Error fetching class detail:", error);
      return res.status(500).json({ message: "Failed to fetch class detail." });
    }
  },
);

// =========================================================
// DELETE /v1/organizations/classes/:classId - Org leader class removal
// =========================================================
router.delete(
  "/classes/:classId",
  protect,
  authorize("org_admin"),
  async (req, res) => {
    try {
      const parentOrganizationId =
        req.user.organization?._id || req.user.organization;
      const classOrg = await Organization.findOne({
        _id: req.params.classId,
        organizationType: "class",
        parentOrganization: parentOrganizationId,
      });
      if (!classOrg) {
        return res.status(404).json({
          message: "Class not found under your organization.",
        });
      }

      await removeOrganizationDocumentFiles(classOrg._id);
      // Officers promoted from active parent-org students keep their login:
      // demote them back to regular students (role + organization switch)
      // instead of deleting the account. Fresh officer accounts with no
      // parent membership are deleted as before.
      const classUsers = await User.find({ organization: classOrg._id }).select(
        "_id email",
      );
      const restoreIds = [];
      for (const classUser of classUsers) {
        const parentMembership = await Member.findOne({
          organization: parentOrganizationId,
          email: String(classUser.email || "").toLowerCase().trim(),
          role: "Member",
        });
        if (parentMembership) restoreIds.push(classUser._id);
      }
      if (restoreIds.length > 0) {
        await User.updateMany(
          { _id: { $in: restoreIds } },
          {
            $set: { role: "student", organization: parentOrganizationId },
            $unset: { setupToken: "", setupTokenExpires: "" },
          },
        );
      }
      await Promise.all([
        User.deleteMany({
          organization: classOrg._id,
          _id: { $nin: restoreIds },
        }),
        Member.deleteMany({ organization: classOrg._id }),
        StudentProfile.deleteMany({ organization: classOrg._id }),
        Fee.deleteMany({ org: classOrg._id }),
        Payment.deleteMany({ organization: classOrg._id }),
        StudentFeeArchive.deleteMany({ organization: classOrg._id }),
        Resolution.deleteMany({ org: classOrg._id }),
        OrganizationDocument.deleteMany({ org: classOrg._id }),
      ]);
      await classOrg.deleteOne();

      return res.status(200).json({
        message: "Class and its related records were deleted successfully.",
      });
    } catch (error) {
      console.error("Error deleting class:", error);
      return res.status(500).json({ message: "Failed to delete class." });
    }
  },
);

// =========================================================
// DELETE /v1/organizations/:organizationId - Delete org and related records
// =========================================================
router.delete(
  "/:organizationId",
  protect,
  authorize("admin"),
  async (req, res) => {
    try {
      const organization = await Organization.findById(
        req.params.organizationId,
      );
      if (!organization) {
        return res.status(404).json({ message: "Organization not found." });
      }

      const childCount = await Organization.countDocuments({
        parentOrganization: organization._id,
      });
      if (childCount > 0) {
        return res.status(409).json({
          message:
            "Delete all suborganizations before deleting their parent organization.",
        });
      }

      await removeOrganizationDocumentFiles(organization._id);
      await Promise.all([
        User.deleteMany({ organization: organization._id }),
        Member.deleteMany({ organization: organization._id }),
        StudentProfile.deleteMany({ organization: organization._id }),
        Fee.deleteMany({ org: organization._id }),
        Payment.deleteMany({ organization: organization._id }),
        StudentFeeArchive.deleteMany({ organization: organization._id }),
        Resolution.deleteMany({ org: organization._id }),
        OrganizationDocument.deleteMany({ org: organization._id }),
      ]);
      await organization.deleteOne();

      return res.status(200).json({
        message:
          "Organization and its related records were deleted successfully.",
      });
    } catch (error) {
      console.error("Error deleting organization:", error);
      return res
        .status(500)
        .json({ message: "Failed to delete organization." });
    }
  },
);

// =========================================================
// GET /v1/organizations/directors - List director accounts (OVPSAS admin only)
// =========================================================
router.get("/directors", protect, authorize("admin"), async (req, res) => {
  try {
    const directors = await User.find({ role: "director" })
      .select("name email status organization createdAt")
      .populate("organization", "name acronym college status")
      .sort({ createdAt: -1 });
    return res.status(200).json(directors);
  } catch (error) {
    console.error("Error fetching directors:", error);
    return res.status(500).json({ message: "Failed to fetch directors." });
  }
});

// =========================================================
// POST /v1/organizations/directors - Register a global director (OVPSAS only)
// =========================================================
router.post("/directors", protect, authorize("admin"), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();

    if (!name || !email) {
      return res.status(400).json({
        message: "Director name and email are required.",
      });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }

    const setupToken = crypto.randomBytes(32).toString("hex");
    const newUser = new User({
      name,
      email,
      role: "director",
      status: "Pending",
      setupToken,
      setupTokenExpires: Date.now() + 24 * 60 * 60 * 1000,
    });
    await newUser.save();

    const setupUrl = createSetupUrl(setupToken);
    let emailStatus = "sent";
    try {
      await sendOrgInviteEmail(email, "SOMIS Director Office", setupToken, {
        registeredBy: "OVPSAS",
        organizationType: "director",
      });
    } catch (emailErr) {
      emailStatus = "failed";
      console.error(`Director invite failed for ${email}:`, emailErr.message);
    }

    return res.status(201).json({
      _id: newUser._id,
      name: newUser.name,
      email: newUser.email,
      role: newUser.role,
      status: newUser.status,
      demoSetupLink: setupUrl,
      emailStatus,
    });
  } catch (error) {
    console.error("Error creating director:", error);
    return res.status(500).json({ message: "Failed to register director." });
  }
});

// =========================================================
// DELETE /v1/organizations/directors/:directorId - Remove director (OVPSAS only)
// =========================================================
router.delete(
  "/directors/:directorId",
  protect,
  authorize("admin"),
  async (req, res) => {
    try {
      const director = await User.findOne({
        _id: req.params.directorId,
        role: "director",
      });
      if (!director) {
        return res.status(404).json({ message: "Director not found." });
      }
      await director.deleteOne();
      return res.status(200).json({
        message: "Director account removed successfully.",
      });
    } catch (error) {
      console.error("Error deleting director:", error);
      return res.status(500).json({ message: "Failed to delete director." });
    }
  },
);

module.exports = router;
