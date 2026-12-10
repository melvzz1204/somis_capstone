const { sendEmail } = require("../config/nodeMailer.js");
const { createSetupUrl } = require("../config/frontendUrl");
const crypto = require("crypto");
const Member = require("../models/MemberOrganization.js");
const User = require("../models/User");
const StudentProfile = require("../models/studentProfile");
const Organization = require("../models/OrganizationModels");
const Event = require("../models/Event");
const EventAttendance = require("../models/EventAttendance");
const Meeting = require("../models/Meeting");
const {
  getCurrentAcademicPeriod,
  getAcademicPeriodDateRange,
} = require("../util/academicPeriod");
const bcrypt = require("bcryptjs");
const { processAvatar } = require("../util/avatar");
const { buildStudentProfilePayload } = require("../util/academicInfoLock");
const {
  addMemberToActiveFeesSafe,
  removeMemberFromFeeTargetsSafe,
} = require("../util/feeTargetSync");
const { normalizeSection } = require("../util/academicSection");
const {
  resolveVerificationFilePath,
} = require("../middleware/studentVerificationUpload");

// Positions that only one officer can hold at a time. Business Manager, P.I.O,
// Sgt. & Arms, and Muse may have several holders.
const SINGLE_SLOT_OFFICER_ROLES = [
  "President",
  "Vice-President",
  "Secretary",
  "Treasurer",
  "Auditor",
  "P.I.O",
  "Muse",
  "Escort",
  "Faculty Adviser",
  "Department Dean",
];

// Account roles that open an officer dashboard. A member whose only account is
// a student account is not yet active as an officer until an invitation is sent.
const OFFICER_DASHBOARD_ROLES = [
  "org_admin",
  "secretary",
  "treasurer",
  "pio",
  "adviser",
  "dean",
  "director",
  "admin",
];

const cleanNamePart = (value = "") => String(value).trim().replace(/\s+/g, " ");

const normalizeMiddleInitial = (value = "") => {
  const initial = cleanNamePart(value)
    .replace(/\./g, "")
    .charAt(0)
    .toUpperCase();
  return initial ? `${initial}.` : "";
};

const formatMemberName = ({ surname, firstName, middleInitial, suffix }) => {
  const cleanSurname = cleanNamePart(surname);
  const cleanFirstName = cleanNamePart(firstName);
  const cleanMiddleInitial = normalizeMiddleInitial(middleInitial);
  const cleanSuffix = cleanNamePart(suffix);

  const givenName = [cleanFirstName, cleanMiddleInitial]
    .filter(Boolean)
    .join(" ");
  const baseName =
    cleanSurname && givenName ? `${cleanSurname}, ${givenName}` : "";

  return [baseName, cleanSuffix].filter(Boolean).join(", ");
};

// ---- Roster response cache -------------------------------------------------
// The members list is fetched on every mount by several dashboards and the GET
// handler also runs reconciliation writes. A short-lived per-organization cache
// removes the repeated round-trips while staying fresh enough for a roster that
// changes rarely. Mutations call invalidateRosterCache() to drop it eagerly.
const ROSTER_CACHE_TTL_MS = 30 * 1000;
const RECONCILE_INTERVAL_MS = 2 * 60 * 1000;
const rosterCache = new Map();
const rosterBuilds = new Map();
const lastReconciledAt = new Map();

const readRosterCache = (key) => {
  const entry = rosterCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    rosterCache.delete(key);
    return null;
  }
  return entry.data;
};

const writeRosterCache = (key, data) => {
  rosterCache.set(key, { data, expiresAt: Date.now() + ROSTER_CACHE_TTL_MS });
};

const invalidateRosterCache = (orgId) => {
  if (!orgId) return;
  const prefix = `${orgId}:`;
  for (const key of rosterCache.keys()) {
    if (key.startsWith(prefix)) rosterCache.delete(key);
  }
};

exports.invalidateRosterCache = invalidateRosterCache;

const shouldReconcileRoster = (orgId) => {
  const key = String(orgId);
  const last = lastReconciledAt.get(key) || 0;
  if (Date.now() - last < RECONCILE_INTERVAL_MS) return false;
  lastReconciledAt.set(key, Date.now());
  return true;
};

// Avatars are stored inline on the roster document but are never serialized in
// the roster JSON. The list only flags whether a photo exists plus a version,
// so the client can lazy-load the image from GET /orgmembers/:id/avatar and
// bust its own cache when the photo changes.
const shapeRosterMember = (member) => {
  const plain =
    member && typeof member.toObject === "function"
      ? member.toObject()
      : { ...member };
  const avatar = plain.avatar;
  delete plain.avatar;
  plain.hasAvatar = Boolean(avatar);
  plain.avatarVersion = plain.updatedAt
    ? new Date(plain.updatedAt).getTime()
    : 0;
  return plain;
};

// Attaches per-student academic-edit lock state so the roster UI can offer an
// unlock/lock action without a request per row. Only members with a linked
// student profile get the flag; others default to false.
const attachAcademicUnlockState = async (members) => {
  const emails = members
    .map((member) => String(member.email || "").toLowerCase().trim())
    .filter(Boolean);

  const users = emails.length
    ? await User.find({ email: { $in: emails } }).select("email role status")
    : [];
  const userByEmail = new Map(
    users.map((user) => [String(user.email || "").toLowerCase().trim(), user]),
  );
  const profiles = users.length
    ? await StudentProfile.find({
        user: { $in: users.map((user) => user._id) },
      }).select("user academicEditUnlocked")
    : [];
  const profileByUser = new Map(
    profiles.map((profile) => [String(profile.user), profile]),
  );

  return members.map((member) => {
    const user = userByEmail.get(
      String(member.email || "").toLowerCase().trim(),
    );
    const profile = user ? profileByUser.get(String(user._id)) : null;
    return {
      ...member,
      hasStudentProfile: Boolean(profile),
      academicEditUnlocked: Boolean(profile?.academicEditUnlocked),
      // Only an officer dashboard account (created through an invitation or a
      // direct officer account) earns the "Account Active" badge.
      hasOfficerAccount: Boolean(
        user && OFFICER_DASHBOARD_ROLES.includes(String(user.role || "")),
      ),
      accountRole: String(user?.role || ""),
    };
  });
};

const parseAvatarDataUri = (avatar) => {
  const match = /^data:([^;]+);base64,(.*)$/s.exec(String(avatar || ""));
  if (!match) return null;
  return { contentType: match[1], buffer: Buffer.from(match[2], "base64") };
};

// Backfill the avatar on roster (Member) records from the linked active
// student account. Students upload their avatar in Account settings, which is
// saved on the User record; keep the official roster in sync so organization
// leaders always see the student's avatar under "Organization Members" even
// for records created before avatar syncing existed.
const syncMemberAvatarsFromActiveAccounts = async (orgId) => {
  const accountsWithAvatar = await User.find({
    organization: orgId,
    status: "Active",
    avatar: { $ne: null },
  }).select("email avatar");

  if (accountsWithAvatar.length === 0) return;

  await Promise.all(
    accountsWithAvatar.map((account) =>
      Member.updateMany(
        {
          organization: orgId,
          email: String(account.email || "")
            .toLowerCase()
            .trim(),
          avatar: { $in: [null, ""] },
        },
        { $set: { avatar: account.avatar } },
      ),
    ),
  );
};

const syncOrganizationAdviser = async (organizationId) => {
  const adviser = await Member.findOne({
    organization: organizationId,
    role: "Faculty Adviser",
  }).sort({ createdAt: -1 });

  await Organization.findByIdAndUpdate(organizationId, {
    adviser: adviser?.name || "",
  });
};

// One place for every self-healing roster write (president row, account flags,
// adviser role, avatar backfill, organization adviser field). It used to run on
// every members GET; now it is throttled so reads are cheap.
const reconcileOrganizationRoster = async (orgId) => {
  try {
    const organization = await Organization.findById(orgId).select(
      "president email",
    );
    if (organization?.president && organization?.email) {
      const normalizedPresidentEmail = organization.email.toLowerCase().trim();
      const existingPresident = await Member.findOne({
        organization: organization._id,
        email: normalizedPresidentEmail,
      });

      if (!existingPresident) {
        const presidentSurname = cleanNamePart(organization.president);
        const createdPresident = await Member.create({
          name: presidentSurname,
          surname: presidentSurname,
          email: normalizedPresidentEmail,
          role: "President",
          organization: organization._id,
          hasAccount: true,
        });
        await addMemberToActiveFeesSafe(createdPresident);
      } else if (
        existingPresident.role !== "President" ||
        !existingPresident.hasAccount
      ) {
        existingPresident.role = "President";
        existingPresident.hasAccount = true;
        await existingPresident.save();
      }
    }

    // Reconcile legacy officer records with active login accounts so the
    // dashboard can reliably display their account status.
    const activeAccountEmails = await User.find({
      organization: orgId,
      status: "Active",
    }).distinct("email");

    if (activeAccountEmails.length > 0) {
      await Member.updateMany(
        {
          organization: orgId,
          email: { $in: activeAccountEmails },
          hasAccount: { $ne: true },
        },
        { $set: { hasAccount: true } },
      );
    }

    const adviserAccountEmails = await User.find({
      organization: orgId,
      role: "adviser",
      status: "Active",
    }).distinct("email");

    if (adviserAccountEmails.length > 0) {
      await Member.updateMany(
        {
          organization: orgId,
          email: { $in: adviserAccountEmails },
          role: { $ne: "Faculty Adviser" },
        },
        {
          $set: {
            role: "Faculty Adviser",
            idNumber: "",
            birthday: null,
            year: "",
            program: "",
            section: "",
          },
        },
      );
    }

    await syncMemberAvatarsFromActiveAccounts(orgId);
    await syncOrganizationAdviser(orgId);
  } catch (error) {
    console.error("Roster reconciliation failed:", error.message);
  }
};

// Roster managers: faculty advisers everywhere, plus the president of a
// class-type organization (scoped to their own class only).
const isClassRosterManager = async (req) => {
  if (req.user.role === "adviser") return true;
  if (req.user.role !== "org_admin" || !req.user.organization) return false;
  const orgId = req.user.organization?._id || req.user.organization;
  const org = await Organization.findById(orgId).select("organizationType");
  return org?.organizationType === "class";
};

const ownOrganizationId = (req) =>
  String(req.user.organization?._id || req.user.organization || "");

const isOwnOrganizationRecord = (req, member) => {
  const ownOrgId = ownOrganizationId(req);
  return Boolean(ownOrgId) && String(member.organization) === ownOrgId;
};

// Effective class roster: manually added class rows plus parent-organization
// members whose section matches the class section (onboarded students are
// counted automatically). Class rows win ties by email.
//
// One person can have more than one row in the class roster: student officers
// historically received an extra "Member" row on top of their President /
// Treasurer row. Keep a single row per email and prefer the officer row so the
// class is not double-counted and officers stay visible in the roster.
const CLASS_ROW_CARRY_OVER_FIELDS = [
  "idNumber",
  "birthday",
  "year",
  "program",
  "section",
  "surname",
  "firstName",
  "middleInitial",
  "suffix",
  "avatar",
];

const getEffectiveClassRoster = async (classOrgId) => {
  const classOrg = await Organization.findById(classOrgId).select(
    "organizationType parentOrganization section name",
  );
  if (!classOrg || classOrg.organizationType !== "class") return null;

  const classMembers = await Member.find({ organization: classOrg._id }).lean();
  const merged = [];
  const byEmail = new Map();

  classMembers.forEach((member) => {
    const key = String(member.email || "").trim().toLowerCase();
    if (!key) {
      merged.push({ ...member });
      return;
    }
    const existingIndex = byEmail.get(key);
    if (existingIndex === undefined) {
      byEmail.set(key, merged.length);
      merged.push({ ...member });
      return;
    }
    const existing = merged[existingIndex];
    if (existing.role === "Member" && member.role !== "Member") {
      const replacement = { ...member };
      CLASS_ROW_CARRY_OVER_FIELDS.forEach((field) => {
        if (!replacement[field] && existing[field]) {
          replacement[field] = existing[field];
        }
      });
      merged[existingIndex] = replacement;
    }
  });

  if (classOrg.parentOrganization && classOrg.section) {
    const sectionKey = String(classOrg.section).trim().toLowerCase();
    const parentMembers = await Member.find({
      organization: classOrg.parentOrganization,
      role: "Member",
    }).lean();
    parentMembers.forEach((member) => {
      if (String(member.section || "").trim().toLowerCase() !== sectionKey) {
        return;
      }
      const key = String(member.email || "").trim().toLowerCase();
      if (!key || byEmail.has(key)) return;
      byEmail.set(key, merged.length);
      merged.push({ ...member, autoListed: true });
    });
  }

  merged.sort((left, right) => {
    if (left.role !== right.role) return left.role < right.role ? -1 : 1;
    return (
      new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
    );
  });
  return { classOrg, members: merged };
};

// Exported for reuse by class-scoped routes.
exports.getEffectiveClassRoster = getEffectiveClassRoster;

// Student officer roles: registering one automatically lists them as a
// regular member too, so no separate student onboarding is needed.
const OFFICER_STUDENT_ROLES = ["org_admin", "secretary", "treasurer", "pio"];

const ensureOfficerMemberRow = async (user) => {
  try {
    if (
      !user ||
      !OFFICER_STUDENT_ROLES.includes(user.role) ||
      !user.organization
    ) {
      return null;
    }
    const email = String(user.email || "").toLowerCase().trim();
    if (!email) return null;
    const orgId = user.organization?._id || user.organization;

    // In a class organization the officer's own roster row already represents
    // the student. Adding a second "Member" row would list the same person
    // twice and inflate the class's student count.
    const org = await Organization.findById(orgId).select("organizationType");
    if (org?.organizationType === "class") {
      return await Member.findOne({ organization: orgId, email });
    }

    const existing = await Member.findOne({
      organization: orgId,
      email,
      role: "Member",
    });
    if (existing) return existing;
    const created = await Member.create({
      name: user.name,
      email,
      role: "Member",
      organization: orgId,
      hasAccount: true,
    });
    await addMemberToActiveFeesSafe(created);
    return created;
  } catch (_error) {
    return null;
  }
};

exports.ensureOfficerMemberRow = ensureOfficerMemberRow;

const PROFILE_YEAR_LEVELS = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];

const normalizeProfileYear = (value) => {
  const text = String(value || "").trim();
  if (PROFILE_YEAR_LEVELS.includes(text)) return text;
  if (/^5th/i.test(text)) return "5th Year+";
  return "";
};

// Adopts academic details for a student-officer's clearance profile from
// their roster row (regular member registration collects these; officer
// flows historically did not). Existing profile data is never overwritten,
// creation needs complete data, and failures never break the caller.
const ensureOfficerStudentProfile = async (user, memberRow = null, extra = {}) => {
  try {
    if (
      !user ||
      !OFFICER_STUDENT_ROLES.includes(user.role) ||
      !user.organization
    ) {
      return null;
    }
    const orgId = user.organization?._id || user.organization;
    const email = String(user.email || "").toLowerCase().trim();

    let row = memberRow;
    if (!row && email) {
      row =
        (await Member.findOne({
          organization: orgId,
          email,
          role: { $ne: "Member" },
        })) || (await Member.findOne({ organization: orgId, email }));
    }
    if (!row) return null;

    const splitName = (displayName = "") => {
      const text = String(displayName).trim();
      if (!text) return {};
      if (text.includes(",")) {
        const [surname, ...rest] = text.split(",");
        const parts = rest.join(",").trim().split(/\s+/).filter(Boolean);
        const mi = parts.find((part) => /^[A-Za-z]\.?$/.test(part)) || "";
        return {
          surname: surname.trim(),
          firstName: parts.filter((part) => part !== mi).join(" "),
          middleInitial: mi.replace(/\./g, "")
            ? `${mi.replace(/\./g, "").charAt(0).toUpperCase()}.`
            : "",
        };
      }
      const parts = text.split(/\s+/).filter(Boolean);
      return {
        surname: parts.at(-1) || "",
        firstName: parts.slice(0, -1).join(" "),
      };
    };
    const fallbackName = splitName(row.name);

    const organization =
      row.organization &&
      typeof row.organization === "object" &&
      row.organization.college
        ? row.organization
        : await Organization.findById(orgId).select("college");

    const candidate = {
      firstName: row.firstName || fallbackName.firstName || "",
      middleInitial: row.middleInitial || fallbackName.middleInitial || "",
      lastName: row.surname || fallbackName.surname || "",
      suffix: row.suffix || "",
      studentIdNumber: String(row.idNumber || "").trim(),
      contactNumber: String(
        extra.contactNumber || row.contactNumber || "",
      ).replace(/\D/g, ""),
      birthDate: row.birthday ? new Date(row.birthday) : null,
      college: String(organization?.college || "").trim(),
      program: String(row.program || extra.program || "").trim(),
      section: String(row.section || extra.section || "").trim(),
      yearLevel: normalizeProfileYear(row.year || extra.yearLevel),
    };
    if (
      candidate.contactNumber &&
      !/^\d{11}$/.test(candidate.contactNumber)
    ) {
      candidate.contactNumber = "";
    }
    if (candidate.birthDate && Number.isNaN(candidate.birthDate.getTime())) {
      candidate.birthDate = null;
    }

    let profile = await StudentProfile.findOne({ user: user._id });
    if (!profile && candidate.studentIdNumber) {
      // Reclaim a profile orphaned by class deletion: same student number,
      // but the linked login is gone (delete + re-register flow). Never
      // steal a profile still owned by a living account.
      const orphan = await StudentProfile.findOne({
        studentIdNumber: candidate.studentIdNumber,
      });
      if (orphan && !(await User.exists({ _id: orphan.user }))) {
        orphan.user = user._id;
        await orphan.save();
        profile = orphan;
      }
    }
    if (profile) {
      let touched = false;
      for (const [key, value] of Object.entries(candidate)) {
        if (value && !profile[key]) {
          profile[key] = value;
          touched = true;
        }
      }
      if (touched) await profile.save();
      return profile;
    }

    const complete = [
      candidate.firstName,
      candidate.lastName,
      candidate.studentIdNumber,
      candidate.birthDate,
      candidate.college,
      candidate.program,
      candidate.section,
      candidate.yearLevel,
    ].every(Boolean);
    if (!complete) return null;
    if (
      await StudentProfile.findOne({
        studentIdNumber: candidate.studentIdNumber,
      })
    ) {
      return null;
    }

    const doc = { user: user._id, organization: orgId };
    for (const [key, value] of Object.entries(candidate)) {
      if (value !== "" && value !== null && value !== undefined) {
        doc[key] = value;
      }
    }
    return await StudentProfile.create(doc);
  } catch (_error) {
    return null;
  }
};

exports.ensureOfficerStudentProfile = ensureOfficerStudentProfile;

// ==========================================
// 1. GET MEMBERS BY ORGANIZATION
// ==========================================
exports.getMembersByOrg = async (req, res) => {
  try {
    const orgId =
      req.user?.orgId ||
      req.user?.organization ||
      req.params.orgId ||
      req.user?._id;

    if (!orgId) {
      return res.status(400).json({ message: "Organization ID is required." });
    }

    // Class rosters are effective rosters (manual rows + onboarded parent
    // members matched by section), so every class role — not just the
    // president — must see the same student list. Cache it under its own key.
    const organization = await Organization.findById(orgId)
      .select("organizationType")
      .lean();
    const isClassView = organization?.organizationType === "class";
    const isParentView = organization?.organizationType === "parent";
    const cacheKey = `${orgId}:${isClassView ? "class" : isParentView ? "parent" : "org"}`;

    const cached = readRosterCache(cacheKey);
    if (cached) {
      return res.status(200).json(cached);
    }

    // Coalesce concurrent cold-cache requests into a single build.
    let build = rosterBuilds.get(cacheKey);
    if (!build) {
      build = (async () => {
        // Self-heal legacy rows at most once every few minutes instead of on
        // every request, so the common path is a pure read.
        if (shouldReconcileRoster(orgId)) {
          await reconcileOrganizationRoster(orgId);
        }

        if (isClassView) {
          const effective = await getEffectiveClassRoster(orgId);
          if (effective) {
            return attachAcademicUnlockState(
              effective.members.map(shapeRosterMember),
            );
          }
        }

        const scopeOrganizationIds = [orgId];
        if (isParentView) {
          const childClasses = await Organization.find({
            parentOrganization: orgId,
            organizationType: "class",
          })
            .select("_id")
            .lean();
          childClasses.forEach((child) => {
            scopeOrganizationIds.push(child._id);
          });
        }

        const members = await Member.find({
          organization: { $in: scopeOrganizationIds },
        }).sort({
          role: 1,
          createdAt: -1,
        });

        const mergedMembers = isParentView
          ? (() => {
              const merged = [];
              const indexByEmail = new Map();
              const plainMembers = members.map((member) =>
                member && typeof member.toObject === "function"
                  ? member.toObject()
                  : { ...member },
              );

              const emailKey = (member) =>
                String(member?.email || "").trim().toLowerCase();

              // A person can have both a regular Member row (created during
              // onboarding) and an officer row (assigned by the adviser). Keep
              // one entry and prefer the officer role so the roster does not
              // hide the president, secretary, treasurer, or PIO.
              const addMember = (member) => {
                const key = emailKey(member);
                if (!key) {
                  merged.push(member);
                  return;
                }

                const existingIndex = indexByEmail.get(key);
                if (existingIndex === undefined) {
                  indexByEmail.set(key, merged.length);
                  merged.push(member);
                  return;
                }

                const existing = merged[existingIndex];
                const officer =
                  existing.role === "Member" ? member : existing;
                const fallback =
                  existing.role === "Member" ? existing : member;
                const combined = { ...fallback };

                Object.entries(officer || {}).forEach(([field, value]) => {
                  if (value !== "" && value !== null && value !== undefined) {
                    combined[field] = value;
                  }
                });
                combined.role = officer.role;
                merged[existingIndex] = combined;
              };

              plainMembers
                .filter(
                  (member) =>
                    String(member.organization) === String(orgId),
                )
                .forEach(addMember);
              plainMembers
                .filter(
                  (member) =>
                    String(member.organization) !== String(orgId),
                )
                .forEach(addMember);
              return merged;
            })()
          : members;

        return attachAcademicUnlockState(
          mergedMembers.map(shapeRosterMember),
        );
      })();

      rosterBuilds.set(cacheKey, build);
      const cleanupBuild = () => {
        if (rosterBuilds.get(cacheKey) === build) {
          rosterBuilds.delete(cacheKey);
        }
      };
      build.then(cleanupBuild, cleanupBuild);
    }

    const members = await build;
    writeRosterCache(cacheKey, members);
    return res.status(200).json(members);
  } catch (error) {
    console.error("Error fetching members:", error);
    return res.status(500).json({ message: "Failed to retrieve roster." });
  }
};

// ==========================================
// 1b. SERVE A SINGLE MEMBER AVATAR (lazy-loaded by the roster UI)
// ==========================================
exports.getMemberAvatar = async (req, res) => {
  try {
    const member = await Member.findById(req.params.id).select(
      "avatar updatedAt",
    );

    if (!member?.avatar) {
      return res.status(404).json({ message: "Avatar not found." });
    }

    const parsed = parseAvatarDataUri(member.avatar);
    if (!parsed) {
      // Stored as a URL/path rather than an inline data URI.
      return res.redirect(member.avatar);
    }

    res.set("Content-Type", parsed.contentType);
    res.set("Cache-Control", "private, max-age=86400");
    return res.send(parsed.buffer);
  } catch (_error) {
    return res.status(404).json({ message: "Avatar not found." });
  }
};

// ==========================================
// 1c. UNLOCK / LOCK A STUDENT ACCOUNT
// An officer (faculty adviser or organization president) can allow a student to
// update their section/year level/program again after attendance, dues
// payments, or an approved dues collection. The unlock is consumed on the
// student's next academic change.
// ==========================================
exports.setMemberAcademicUnlock = async (req, res) => {
  try {
    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ message: "Member not found." });
    }
    if (!isOwnOrganizationRecord(req, member)) {
      return res.status(403).json({
        message: "You can only manage members of your own organization.",
      });
    }

    const email = String(member.email || "").toLowerCase().trim();
    const linkedUser = await User.findOne({ email }).select("_id");
    if (!linkedUser) {
      return res.status(404).json({
        message: "This member has no linked student account to unlock.",
      });
    }
    const profile = await StudentProfile.findOne({ user: linkedUser._id });
    if (!profile) {
      return res.status(404).json({
        message: "No student profile was found for this member.",
      });
    }

    const requested = req.body?.unlocked;
    const unlocked =
      requested === undefined
        ? !profile.academicEditUnlocked
        : requested === true || requested === "true";

    profile.academicEditUnlocked = unlocked;
    profile.academicEditUnlockedBy = unlocked ? req.user._id : null;
    profile.academicEditUnlockedAt = unlocked ? new Date() : null;
    await profile.save();
    invalidateRosterCache(String(member.organization));

    return res.status(200).json({
      success: true,
      message: unlocked
        ? "Account unlocked for this student."
        : "Account locked for this student.",
      data: { academicEditUnlocked: unlocked },
    });
  } catch (error) {
    console.error("Error updating academic unlock:", error);
    return res
      .status(500)
      .json({ message: "Failed to update the account lock." });
  }
};

// ==========================================
// 2. GET THE LOGGED-IN STUDENT'S ORGANIZATION AND ROSTER
// ==========================================
exports.getMyOrganization = async (req, res) => {
  try {
    const normalizedEmail = req.user.email.toLowerCase().trim();
    let organization = req.user.organization
      ? await Organization.findById(req.user.organization)
      : null;
    let membership = null;

    if (organization) {
      membership = await Member.findOne({
        organization: organization._id,
        email: normalizedEmail,
      });
    } else {
      // Preserve access for legacy accounts created before organization
      // selection became part of student registration.
      membership = await Member.findOne({ email: normalizedEmail }).populate(
        "organization",
      );

      if (membership?.organization) {
        organization = membership.organization;
        await Promise.all([
          User.findByIdAndUpdate(req.user._id, {
            organization: organization._id,
          }),
          StudentProfile.findOneAndUpdate(
            { user: req.user._id },
            { organization: organization._id },
          ),
        ]);
      }
    }

    const studentProfile = await buildStudentProfilePayload(
      await StudentProfile.findOne({ user: req.user._id }),
    );

    if (!organization) {
      const user = await User.findById(req.user._id)
        .select("name email role status avatar")
        .lean();
      return res.status(200).json({
        user,
        organization: null,
        membership: null,
        roster: [],
        studentProfile,
      });
    }

    const roster = (
      await Member.find({
        organization: organization._id,
      }).sort({ role: 1, name: 1 })
    ).map(shapeRosterMember);

    const user = await User.findById(req.user._id)
      .select("name email role status avatar")
      .lean();

    const organizationPayload = organization.toObject
      ? organization.toObject()
      : { ...organization };
    // A class inherits the faculty adviser and affiliation of its parent
    // organization. Return the parent as an object so the member portal can
    // show both without a second request.
    if (
      organizationPayload.organizationType === "class" &&
      organizationPayload.parentOrganization
    ) {
      const parentOrganization = await Organization.findById(
        organizationPayload.parentOrganization,
      )
        .select(
          "name acronym college adviser president email status organizationType",
        )
        .lean();
      if (parentOrganization) {
        const parentDean = await Member.findOne({
          organization: parentOrganization._id,
          role: "Department Dean",
        })
          .select("name")
          .lean();
        parentOrganization.dean = parentDean?.name || "";
        organizationPayload.parentOrganization = parentOrganization;
        if (!organizationPayload.adviser) {
          organizationPayload.adviser = parentOrganization.adviser || "";
        }
      }
    }

    return res.status(200).json({
      user,
      organization: organizationPayload,
      membership,
      roster,
      studentProfile,
    });
  } catch (error) {
    console.error("Error fetching student organization:", error);
    return res.status(500).json({
      message: "Failed to retrieve your organization details.",
    });
  }
};

// ==========================================
// 3. ADD NEW MEMBER / OFFICER WITH AVATAR
// ==========================================
exports.addMember = async (req, res) => {
  try {
    console.log("ADD MEMBER REQ.BODY:", req.body);
    console.log("ADD MEMBER REQ.FILE:", req.file);
    const {
      idNumber,
      name,
      surname,
      firstName,
      middleInitial,
      suffix,
      email,
      birthday,
      year,
      program,
      section,
      role,
    } = req.body;

    // Class presidents manage only their own class roster.
    const orgId =
      req.user?.role === "org_admin"
        ? ownOrganizationId(req)
        : req.user?.orgId ||
          req.user?.organization ||
          req.body.organization ||
          req.user?._id;

    if (!orgId) {
      return res.status(400).json({
        message: "Organization context is required.",
      });
    }
    if (!(await isClassRosterManager(req))) {
      return res.status(403).json({
        message: "Only the faculty adviser or class president can manage the roster.",
      });
    }
    const normalizedRole = String(role || "").trim();
    const isFacultySignatory = ["Faculty Adviser", "Department Dean"].includes(
      normalizedRole,
    );

    const hasStructuredName = Boolean(
      cleanNamePart(surname) && cleanNamePart(firstName),
    );
    const displayName = hasStructuredName
      ? formatMemberName({ surname, firstName, middleInitial, suffix })
      : cleanNamePart(name);

    if (!displayName || !email || !normalizedRole) {
      return res.status(400).json({
        message: "Surname, first name, email, and position are required.",
      });
    }

    const normalizedIdNumber = String(idNumber || "").trim();
    if (
      !isFacultySignatory &&
      normalizedIdNumber &&
      normalizedIdNumber.length !== 7
    ) {
      return res.status(400).json({
        message: "ID number must be exactly 7 characters.",
      });
    }

    // Class rosters auto-include onboarded parent members by section, so
    // reject rows that would duplicate an existing listing.
    if (req.user?.role === "org_admin") {
      const normalizedEmail = String(email).toLowerCase().trim();
      const dupInClass = await Member.findOne({
        organization: orgId,
        email: normalizedEmail,
      });
      if (dupInClass) {
        return res.status(409).json({
          message: "This email is already listed in the class roster.",
        });
      }
      const classDoc = await Organization.findById(orgId).select(
        "organizationType parentOrganization section",
      );
      if (
        classDoc?.organizationType === "class" &&
        classDoc.parentOrganization &&
        classDoc.section
      ) {
        const sectionKey = String(classDoc.section).trim().toLowerCase();
        const parentMatch = await Member.findOne({
          organization: classDoc.parentOrganization,
          role: "Member",
          email: normalizedEmail,
        });
        if (
          parentMatch &&
          String(parentMatch.section || "").trim().toLowerCase() === sectionKey
        ) {
          return res.status(409).json({
            message:
              "This member is already listed in the class via their section.",
          });
        }
      }
    }

    const avatarPath = await processAvatar(req.file);

    const memberFields = {
      idNumber: isFacultySignatory ? "" : normalizedIdNumber,
      name: displayName,
      surname: hasStructuredName ? cleanNamePart(surname) : "",
      firstName: hasStructuredName ? cleanNamePart(firstName) : "",
      middleInitial: hasStructuredName
        ? normalizeMiddleInitial(middleInitial)
        : "",
      suffix: hasStructuredName ? cleanNamePart(suffix) : "",
      email,
      birthday: isFacultySignatory
        ? null
        : birthday
          ? new Date(birthday)
          : null,
      year: isFacultySignatory ? "" : year || "",
      program: isFacultySignatory ? "" : program || "",
      section: isFacultySignatory
        ? ""
        : normalizeSection(section, program, year),
      role: normalizedRole,
    };

    const normalizedEmail = String(email).toLowerCase().trim();
    const existingRow = await Member.findOne({
      organization: orgId,
      email: normalizedEmail,
    });

    // Positions that only one officer can hold at a time.
    if (SINGLE_SLOT_OFFICER_ROLES.includes(normalizedRole)) {
      const occupied = await Member.findOne({
        organization: orgId,
        role: normalizedRole,
        ...(existingRow ? { _id: { $ne: existingRow._id } } : {}),
      }).select("name");
      if (occupied) {
        return res.status(409).json({
          message: `${normalizedRole} is already assigned to ${occupied.name || "another officer"}.`,
        });
      }
    }

    if (existingRow) {
      // A student can already be a regular member when the adviser assigns a
      // position. Promote that row instead of creating a second record for the
      // same person.
      if (existingRow.role === "Member" && normalizedRole !== "Member") {
        Object.assign(existingRow, memberFields, {
          email: normalizedEmail,
          avatar: avatarPath || existingRow.avatar,
        });
        await existingRow.save();

        if (normalizedRole === "Faculty Adviser") {
          await syncOrganizationAdviser(orgId);
        }
        if (normalizedRole === "President") {
          await Organization.findByIdAndUpdate(orgId, {
            president: existingRow.name,
          });
        }

        invalidateRosterCache(orgId);
        await addMemberToActiveFeesSafe(existingRow);
        return res.status(200).json({
          message: `${existingRow.name} was promoted to ${normalizedRole}.`,
          member: shapeRosterMember(existingRow),
        });
      }

      return res.status(409).json({
        message: `This person is already listed as ${existingRow.role}. Edit that record instead.`,
      });
    }

    const newMember = await Member.create({
      ...memberFields,
      email: normalizedEmail,
      avatar: avatarPath,
      organization: orgId,
    });

    if (normalizedRole === "Faculty Adviser") {
      await syncOrganizationAdviser(orgId);
    }

    if (normalizedRole === "President") {
      await Organization.findByIdAndUpdate(orgId, {
        president: newMember.name,
      });
    }

    invalidateRosterCache(orgId);
    await addMemberToActiveFeesSafe(newMember);

    return res.status(201).json({
      message: "Officer/Member added successfully!",
      member: shapeRosterMember(newMember),
    });
  } catch (error) {
    console.error("Error adding member:", error);
    return res.status(500).json({ message: "Failed to save member." });
  }
};

// ==========================================
// 3. DELETE MEMBER
// ==========================================
exports.deleteMember = async (req, res) => {
  try {
    const { id } = req.params;
    const memberToDelete = await Member.findById(id);

    if (!memberToDelete) {
      return res.status(404).json({ message: "Member not found." });
    }

    if (!(await isClassRosterManager(req))) {
      return res.status(403).json({
        message: "Only the faculty adviser or class president can manage the roster.",
      });
    }
    if (!isOwnOrganizationRecord(req, memberToDelete)) {
      return res.status(403).json({
        message: "You can only manage members of your own class.",
      });
    }

    if (memberToDelete.role === "Faculty Adviser") {
      return res.status(403).json({
        message: "The faculty adviser account cannot be deleted.",
      });
    }

    const deletedMember = await Member.findByIdAndDelete(id);
    invalidateRosterCache(deletedMember.organization);

    // Remove the deleted student from open dues collections so the roster and
    // dues list stay in sync.
    await removeMemberFromFeeTargetsSafe({
      email: deletedMember.email,
      organization: deletedMember.organization,
    });

    if (deletedMember.role === "President") {
      const normalizedEmail = String(deletedMember.email || "")
        .toLowerCase()
        .trim();
      if (normalizedEmail) {
        await User.deleteOne({
          email: normalizedEmail,
          organization: deletedMember.organization,
          role: "org_admin",
        });
      }

      const remainingPresident = await Member.findOne({
        organization: deletedMember.organization,
        role: "President",
      }).sort({ createdAt: -1 });
      await Organization.findByIdAndUpdate(deletedMember.organization, {
        president: remainingPresident?.name || "",
      });
    }

    return res.status(200).json({
      message:
        deletedMember.role === "President"
          ? "President and linked account removed successfully."
          : "Member removed successfully.",
    });
  } catch (error) {
    console.error("Error deleting member:", error);
    return res.status(500).json({ message: "Failed to delete member." });
  }
};

// ==========================================
// 4. UPDATE MEMBER / OFFICER DETAILS
// ==========================================
exports.updateMember = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      idNumber,
      name,
      surname,
      firstName,
      middleInitial,
      suffix,
      email,
      birthday,
      year,
      program,
      section,
      role,
    } = req.body;

    const member = await Member.findById(id);
    if (!member) {
      return res.status(404).json({ message: "Member not found." });
    }

    if (!(await isClassRosterManager(req))) {
      return res.status(403).json({
        message: "Only the faculty adviser or class president can manage the roster.",
      });
    }
    if (!isOwnOrganizationRecord(req, member)) {
      return res.status(403).json({
        message: "You can only manage members of your own class.",
      });
    }

    if (idNumber !== undefined) {
      const normalizedIdNumber = String(idNumber || "").trim();
      if (
        normalizedIdNumber &&
        !["Faculty Adviser", "Department Dean"].includes(member.role) &&
        normalizedIdNumber.length !== 7
      ) {
        return res.status(400).json({
          message: "ID number must be exactly 7 characters.",
        });
      }
      member.idNumber = normalizedIdNumber;
    }

    const previousRole = member.role;
    const isPresident = previousRole === "President";
    const preservedPresidentSurname = isPresident
      ? member.surname || cleanNamePart(String(member.name || "").split(",")[0])
      : "";
    const structuredNameWasSubmitted =
      surname !== undefined ||
      firstName !== undefined ||
      middleInitial !== undefined ||
      suffix !== undefined;

    if (structuredNameWasSubmitted) {
      const nextName = {
        surname: isPresident
          ? preservedPresidentSurname
          : surname !== undefined
            ? cleanNamePart(surname)
            : member.surname,
        firstName:
          firstName !== undefined ? cleanNamePart(firstName) : member.firstName,
        middleInitial:
          middleInitial !== undefined
            ? normalizeMiddleInitial(middleInitial)
            : member.middleInitial,
        suffix: suffix !== undefined ? cleanNamePart(suffix) : member.suffix,
      };

      if (!nextName.surname || !nextName.firstName) {
        return res
          .status(400)
          .json({ message: "Surname and first name are required." });
      }

      member.surname = nextName.surname;
      member.firstName = nextName.firstName;
      member.middleInitial = nextName.middleInitial;
      member.suffix = nextName.suffix;
      member.name = formatMemberName(nextName);
    } else if (name && !isPresident) {
      member.name = cleanNamePart(name);
    }

    if (email && !isPresident) member.email = email;
    if (birthday !== undefined)
      member.birthday = birthday ? new Date(birthday) : null;
    if (year !== undefined) member.year = year;
    if (program !== undefined) member.program = program;
    if (section !== undefined) {
      member.section = normalizeSection(
        section,
        program !== undefined ? program : member.program,
        year !== undefined ? year : member.year,
      );
    }
    if (role && !isPresident) {
      const normalizedRole = String(role).trim();
      if (
        previousRole === "Faculty Adviser" &&
        normalizedRole !== "Faculty Adviser"
      ) {
        return res.status(403).json({
          message: "The faculty adviser roster role cannot be changed.",
        });
      }
      if (
        ["Department Dean", "President"].includes(normalizedRole) &&
        member.role !== normalizedRole
      ) {
        const existingLeader = await Member.findOne({
          organization: member.organization,
          role: normalizedRole,
          _id: { $ne: member._id },
        });
        if (existingLeader) {
          return res.status(409).json({
            message:
              normalizedRole === "Department Dean"
                ? "A department dean is already registered for this organization."
                : "A president is already registered for this organization.",
          });
        }
      }

      member.role = normalizedRole;
      if (["Faculty Adviser", "Department Dean"].includes(normalizedRole)) {
        member.idNumber = "";
        member.birthday = null;
        member.year = "";
        member.program = "";
        member.section = "";
      }
    }

    const avatarDataUri = await processAvatar(req.file);
    if (avatarDataUri) {
      member.avatar = avatarDataUri;
    }

    await member.save();

    // Keep a linked student-officer clearance profile in sync with roster edits.
    const linkedOfficer = await User.findOne({
      organization: member.organization,
      email: String(member.email || "").toLowerCase().trim(),
    });
    if (linkedOfficer) {
      await ensureOfficerStudentProfile(linkedOfficer, member);
    }

    if (
      isPresident ||
      previousRole === "Faculty Adviser" ||
      member.role === "Faculty Adviser"
    ) {
      await syncOrganizationAdviser(member.organization);
    }

    if (isPresident) {
      await Promise.all([
        Organization.findByIdAndUpdate(member.organization, {
          president: member.name,
        }),
        User.findOneAndUpdate(
          {
            organization: member.organization,
            email: member.email.toLowerCase().trim(),
          },
          { name: member.name },
        ),
      ]);
    }

    invalidateRosterCache(member.organization);

    return res.status(200).json({
      message: "Member updated successfully!",
      member: shapeRosterMember(member),
    });
  } catch (error) {
    console.error("Error updating member:", error);
    return res.status(500).json({ message: "Failed to update member." });
  }
};

// ==========================================
// HELPER: Map Member positions to User enums
// ==========================================
const mapMemberRoleToUserRole = (memberRole) => {
  if (!memberRole) return "student";

  const roleLower = memberRole.toLowerCase().trim();

  if (roleLower.includes("secretary")) return "secretary";
  if (roleLower.includes("treasurer")) return "treasurer";
  if (roleLower === "p.i.o" || roleLower.includes("information officer"))
    return "pio";
  if (roleLower.includes("dean")) return "dean";
  if (roleLower.includes("director")) return "director";
  if (roleLower.includes("adviser") || roleLower.includes("advisor"))
    return "adviser";
  if (roleLower.includes("president")) return "org_admin";

  return "student";
};

// ==========================================
// 5. CREATE LOGIN USER ACCOUNT FOR AN OFFICER
// ==========================================
exports.createOfficerAccount = async (req, res) => {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters long." });
    }

    const member = await Member.findById(id);
    if (!member) {
      return res.status(404).json({ message: "Member record not found." });
    }

    const cleanEmail = member.email.toLowerCase().trim();

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "A user account with this email already exists." });
    }

    const assignedUserRole = mapMemberRoleToUserRole(member.role);

    const newUser = await User.create({
      name: member.name,
      email: cleanEmail,
      password: password,
      role: assignedUserRole,
      organization: member.organization,
      status: "Active",
    });

    member.hasAccount = true;
    await member.save();

    // Student officers are automatically regular members as well.
    await ensureOfficerMemberRow(newUser);
    await ensureOfficerStudentProfile(newUser, member);

    invalidateRosterCache(member.organization);

    return res.status(201).json({
      message: `User account created successfully for ${member.name}!`,
      user: {
        id: newUser._id,
        email: newUser.email,
        role: newUser.role,
      },
    });
  } catch (error) {
    console.error("❌ Error creating officer account:", error);
    return res.status(500).json({
      message: error.message || "Failed to create user account.",
    });
  }
};

// ==========================================
// 6. SEND ACCOUNT INVITATION EMAIL
// ==========================================
exports.sendMemberInvite = async (req, res) => {
  try {
    const { id } = req.params;
    console.log("📩 Processing sendMemberInvite for ID:", id);

    const member = await Member.findById(id);
    if (!member) {
      console.warn(`⚠️ Member with ID ${id} was not found in the database.`);
      return res
        .status(404)
        .json({ message: `Member with ID ${id} was not found.` });
    }

    if (!(await isClassRosterManager(req))) {
      return res.status(403).json({
        message: "Only the faculty adviser or class president can send invitations.",
      });
    }
    if (!isOwnOrganizationRecord(req, member)) {
      return res.status(403).json({
        message: "You can only manage members of your own class.",
      });
    }

    if (member.role === "Member") {
      return res.status(400).json({
        message:
          "Regular members already create their own student accounts and do not need an officer invitation.",
      });
    }

    // 1. Generate random setup token (24h expiry)
    const setupToken = crypto.randomBytes(32).toString("hex");
    const setupTokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const cleanEmail = member.email.toLowerCase().trim();

    // 2. Map role using helper function
    const assignedRole = mapMemberRoleToUserRole(member.role); // 👈 FIX 2: Used role mapping helper

    // 3. Create or find User record
    let user = await User.findOne({ email: cleanEmail });

    if (!user) {
      user = new User({
        name: member.name,
        email: cleanEmail,
        role: assignedRole,
        organization: member.organization,
        setupToken,
        setupTokenExpires,
      });
    } else {
      user.setupToken = setupToken;
      user.setupTokenExpires = setupTokenExpires;
      // A student who is appointed as an officer keeps their student account
      // until the invitation upgrades it to the officer dashboard role.
      if (String(user.role || "").trim() === "student") {
        user.role = assignedRole;
      }
      if (!user.organization) {
        user.organization = member.organization;
      }
    }

    await user.save();

    member.hasAccount = true;
    await member.save();

    // 4. Construct activation link using the configured production frontend URL.
    const setupUrl = createSetupUrl(setupToken);

    await sendEmail({
      to: member.email,
      subject: "Action Required: Set Up Your Account Credentials",
      html: `
    <h2>Welcome to MarSU SOMIS</h2>
    <p>Hello ${member.name},</p>
    <p>An account setup request has been created for your role as <strong>${member.role}</strong>.</p>
    <p>Please click the button below to set up your password and activate your account:</p>
    <a href="${setupUrl}" style="display:inline-block; padding:10px 20px; background-color:#4A0E17; color:#fff; text-decoration:none; border-radius:8px;">Set Up Password</a>
    <p>This link will expire in 24 hours.</p>
  `,
    });

    invalidateRosterCache(member.organization);

    return res.status(200).json({
      message: `Setup invitation email sent to ${member.email}!`,
    });
  } catch (error) {
    console.error("❌ Invite error:", error);
    return res
      .status(500)
      .json({ message: error.message || "Failed to send invitation email." });
  }
};

// ==========================================
// 7. LOOK UP A REGISTERED STUDENT (officer / class roster prefill)
// Finds a student member onboarded through landing registration by email,
// student ID, or name search — scoped to the requester's own organization
// so an adviser only sees their own student members. Faculty Adviser and
// Department Dean roles are exempt (no student profile needed).
// ==========================================
exports.lookupStudent = async (req, res) => {
  try {
    // Read-only, org-scoped search: advisers, organization presidents, and
    // class presidents (e.g. class registration officer pickers).
    const isRosterManager = await isClassRosterManager(req);
    if (!isRosterManager && req.user?.role !== "org_admin") {
      return res.status(403).json({
        message: "Only the faculty adviser or organization presidents can search students.",
      });
    }

    const orgId = ownOrganizationId(req);
    if (!orgId) {
      return res.status(400).json({
        success: false,
        found: false,
        message: "Organization context is required.",
      });
    }

    const email = String(req.query.email || "").toLowerCase().trim();
    const idNumber = String(
      req.query.idNumber || req.query.studentIdNumber || "",
    ).trim();
    const q = String(req.query.q || req.query.query || "").trim();

    const toClient = (profile, fallbackEmail = "") => ({
      firstName: profile.firstName || "",
      middleInitial: profile.middleInitial || "",
      lastName: profile.lastName || "",
      suffix: profile.suffix || "",
      studentIdNumber: profile.studentIdNumber || "",
      contactNumber: profile.contactNumber || "",
      birthDate: profile.birthDate || null,
      college: profile.college || "",
      program: profile.program || "",
      section: profile.section || "",
      yearLevel: profile.yearLevel || "",
      email: profile.user?.email || fallbackEmail,
      name: profile.user?.name || "",
      hasAccount: Boolean(profile.user),
      // Lets class/officer pickers tell a promotable active student apart
      // from an account that will block registration.
      accountStatus: profile.user?.status || "",
      accountRole: profile.user?.role || "",
      organization: profile.organization,
    });

    // Live search: name / ID / email partial, org-scoped.
    if (q && !email && !idNumber) {
      const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(safe, "i");
      // Email lives on User, so match it separately then include those users.
      const emailMatchedUsers = await User.find({
        organization: orgId,
        email: rx,
      })
        .select("_id")
        .limit(10)
        .lean();
      const emailMatchedIds = emailMatchedUsers.map((u) => u._id);
      const orClauses = [
        { firstName: rx },
        { lastName: rx },
        { studentIdNumber: rx },
      ];
      if (emailMatchedIds.length) orClauses.push({ user: { $in: emailMatchedIds } });
      const profiles = await StudentProfile.find({
        organization: orgId,
        $or: orClauses,
      })
        .populate("user", "name email avatar status role")
        .limit(10)
        .lean();

      if (!profiles.length) {
        return res.status(404).json({
          success: false,
          found: false,
          message:
            "No registered student member found in your organization. Fill the details manually below.",
        });
      }

      return res.status(200).json({
        success: true,
        found: true,
        results: profiles.map((p) => toClient(p, p.user?.email || "")),
        data: toClient(profiles[0], profiles[0].user?.email || ""),
      });
    }

    if (!email && !idNumber) {
      return res.status(400).json({
        success: false,
        found: false,
        message: "Provide an email address, student ID, or name to search.",
      });
    }

    let profile = null;
    if (idNumber) {
      profile = await StudentProfile.findOne({
        organization: orgId,
        studentIdNumber: idNumber,
      }).populate("user", "name email avatar status role");
    }
    if (!profile && email) {
      const user = await User.findOne({ email }).select("_id name email");
      if (user) {
        profile = await StudentProfile.findOne({
          user: user._id,
          organization: orgId,
        }).populate("user", "name email avatar status role");
      }
    }

    if (!profile) {
      return res.status(404).json({
        success: false,
        found: false,
        message:
          "No registered student member found in your organization. Fill the details manually below.",
      });
    }

    return res.status(200).json({
      success: true,
      found: true,
      data: toClient(profile, email),
    });
  } catch (error) {
    console.error("Error looking up student:", error);
    return res.status(500).json({
      success: false,
      found: false,
      message: "Failed to search for the student.",
    });
  }
};

exports.setupAccount = async (req, res) => {  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res
        .status(400)
        .json({ message: "Token and password are required." });
    }

    if (password.length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters." });
    }

    // 1. Find user by valid, non-expired setup token
    const user = await User.findOne({
      setupToken: token,
      setupTokenExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res
        .status(400)
        .json({ message: "Invalid or expired setup token." });
    }

    // 2. Set password (pre-save hook in User schema will hash it) and clear setup token
    user.password = password;
    user.setupToken = undefined;
    user.setupTokenExpires = undefined;
    user.status = "Active";

    await user.save();

    // Student officers are automatically regular members as well.
    await ensureOfficerMemberRow(user);
    await ensureOfficerStudentProfile(user);

    return res.status(200).json({
      message: "Account activated successfully!",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
      },
    });
  } catch (error) {
    console.error("❌ Setup account error:", error);
    return res.status(500).json({
      message: error.message || "Failed to setup account.",
    });
  }
};

// ==========================================
// ORGANIZATION ATTENDANCE STATS (DASHBOARD)
// ==========================================
exports.getAttendanceStats = async (req, res) => {
  try {
    const organizationId = req.user?.organization;
    if (!organizationId) {
      return res
        .status(400)
        .json({ message: "Organization context is required." });
    }

    const period = await getCurrentAcademicPeriod();
    const range = getAcademicPeriodDateRange(period);
    const eventQuery = {
      org: organizationId,
      status: { $ne: "Cancelled" },
    };
    const meetingQuery = { organization: organizationId };
    if (range) {
      eventQuery.startDateTime = { $gte: range.start, $lt: range.end };
      meetingQuery.startDateTime = { $gte: range.start, $lt: range.end };
    }

    const [events, meetings] = await Promise.all([
      Event.find(eventQuery).select("expectedAttendees").lean(),
      Meeting.find(meetingQuery).select("attendance joins").lean(),
    ]);

    const presentRows = events.length
      ? await EventAttendance.aggregate([
          {
            $match: {
              event: { $in: events.map((event) => event._id) },
              status: "Present",
            },
          },
          { $group: { _id: "$event", present: { $sum: 1 } } },
        ])
      : [];
    const presentByEvent = new Map(
      presentRows.map((row) => [String(row._id), row.present || 0]),
    );

    const rates = [];
    events.forEach((event) => {
      const expected = Number(event.expectedAttendees || 0);
      if (expected <= 0) return;
      const present = presentByEvent.get(String(event._id)) || 0;
      rates.push(Math.min(100, (present / expected) * 100));
    });
    meetings.forEach((meeting) => {
      const attended = Array.isArray(meeting.attendance)
        ? meeting.attendance
        : [];
      const joined = Array.isArray(meeting.joins) ? meeting.joins : [];
      const invited = Math.max(attended.length, joined.length);
      if (invited <= 0) return;
      const present = attended.filter((entry) => entry.present).length;
      rates.push(Math.min(100, (present / invited) * 100));
    });

    const hasAttendanceData = rates.length > 0;
    const attendanceRate = hasAttendanceData
      ? Math.round(rates.reduce((sum, rate) => sum + rate, 0) / rates.length)
      : 0;

    return res.json({
      success: true,
      data: {
        attendanceRate,
        hasAttendanceData,
        events: events.length,
        meetings: meetings.length,
      },
    });
  } catch (error) {
    console.error("Error computing attendance stats:", error);
    return res
      .status(500)
      .json({ message: "Could not compute attendance statistics." });
  }
};

const VERIFICATION_STATUSES = ["Pending", "Rejected", "Verified"];

exports.listStudentVerifications = async (req, res) => {
  try {
    const organizationId = req.user?.organization;
    if (!organizationId) {
      return res
        .status(400)
        .json({ message: "Organization context is required." });
    }

    const requestedStatus = String(req.query.status || "Pending").trim();
    const status = VERIFICATION_STATUSES.includes(requestedStatus)
      ? requestedStatus
      : "Pending";

    const profiles = await StudentProfile.find({
      organization: organizationId,
      "verification.source": "documents",
      "verification.status": status,
    })
      .populate("user", "name email status")
      .sort({ "verification.submittedAt": 1, createdAt: 1 })
      .lean();

    const statusCounts = await StudentProfile.aggregate([
      {
        $match: {
          organization: organizationId,
          "verification.source": "documents",
        },
      },
      { $group: { _id: "$verification.status", count: { $sum: 1 } } },
    ]);
    const counts = { Pending: 0, Rejected: 0, Verified: 0 };
    statusCounts.forEach((row) => {
      if (row._id && Object.hasOwn(counts, row._id)) {
        counts[row._id] = row.count;
      }
    });

    const emails = profiles
      .map((profile) => String(profile.user?.email || "").toLowerCase().trim())
      .filter(Boolean);
    const members = await Member.find({
      organization: organizationId,
      email: { $in: emails },
    })
      .select("email idNumber section program year role")
      .lean();
    const memberByEmail = new Map(
      members.map((member) => [
        String(member.email || "").toLowerCase().trim(),
        member,
      ]),
    );

    const data = profiles.map((profile) => {
      const email = String(profile.user?.email || "").toLowerCase().trim();
      const member = memberByEmail.get(email) || null;
      const hasIdDocument = Boolean(profile.idDocument?.filename);
      const hasCorDocument = Boolean(profile.corDocument?.filename);
      return {
        _id: profile._id,
        name: profile.user?.name || "",
        email: profile.user?.email || "",
        studentIdNumber: profile.studentIdNumber || member?.idNumber || "",
        program: profile.program || member?.program || "",
        section: profile.section || member?.section || "",
        yearLevel: profile.yearLevel || member?.year || "",
        status: profile.verification?.status || "Pending",
        remarks: profile.verification?.remarks || "",
        submittedAt:
          profile.verification?.submittedAt || profile.createdAt || null,
        hasIdDocument,
        hasCorDocument,
        idDocumentMissing:
          hasIdDocument && !resolveVerificationFilePath(profile.idDocument),
        corDocumentMissing:
          hasCorDocument && !resolveVerificationFilePath(profile.corDocument),
        memberId: member?._id || null,
      };
    });

    return res.json({ success: true, count: data.length, counts, data });
  } catch (error) {
    console.error("Error listing student verifications:", error);
    return res
      .status(500)
      .json({ message: "Could not load student verifications." });
  }
};

exports.reviewStudentVerification = async (req, res) => {
  try {
    const organizationId = req.user?.organization;
    if (!organizationId) {
      return res
        .status(400)
        .json({ message: "Organization context is required." });
    }

    const decision = String(req.body?.decision || "").trim().toLowerCase();
    if (!["approve", "reject"].includes(decision)) {
      return res
        .status(400)
        .json({ message: "Choose whether to approve or reject." });
    }
    const remarks = String(req.body?.remarks || "").trim();
    if (decision === "reject" && !remarks) {
      return res
        .status(400)
        .json({ message: "Add remarks so the student knows what to fix." });
    }

    const profile = await StudentProfile.findOne({
      _id: req.params.id,
      organization: organizationId,
    }).populate("user", "name email");
    if (!profile) {
      return res
        .status(404)
        .json({ message: "Student verification not found." });
    }
    if (profile.verification?.status === "Verified") {
      return res
        .status(409)
        .json({ message: "This student is already verified." });
    }

    const approved = decision === "approve";
    profile.verification.status = approved ? "Verified" : "Rejected";
    profile.verification.remarks = approved ? "" : remarks;
    profile.verification.reviewedAt = new Date();
    profile.verification.reviewedBy = req.user._id;
    await profile.save();

    const email = String(profile.user?.email || "").toLowerCase().trim();
    const member = await Member.findOne({
      organization: organizationId,
      email,
    });
    if (member) {
      member.verificationStatus = approved ? "Verified" : "Rejected";
      await member.save();
      if (approved) {
        await addMemberToActiveFeesSafe(member);
      }
    }
    invalidateRosterCache(organizationId);

    if (email) {
      try {
        await sendEmail({
          to: email,
          subject: approved
            ? "MarSU SOMIS - Membership verified"
            : "MarSU SOMIS - Membership verification needs attention",
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
              <h2 style="color: #4A0E17;">${
                approved
                  ? "Membership verified"
                  : "Verification needs attention"
              }</h2>
              ${
                approved
                  ? "<p>Your student membership has been verified. You can now take part in dues, events, and other organization activities.</p>"
                  : `<p>Your adviser reviewed your submitted ID and COR and asked for changes:</p>
                     <blockquote style="border-left: 3px solid #4A0E17; margin: 12px 0; padding: 8px 12px; background: #faf7f7;">${remarks}</blockquote>
                     <p>Open your dashboard to resubmit your valid ID and Certificate of Registration.</p>`
              }
            </div>
          `,
        });
      } catch (emailError) {
        console.error(
          `Verification email failed for ${email}: ${emailError.message}`,
        );
      }
    }

    return res.json({
      success: true,
      message: approved
        ? "Student membership verified."
        : "Student verification rejected. The student can resubmit.",
      data: {
        _id: profile._id,
        status: profile.verification.status,
        remarks: profile.verification.remarks,
      },
    });
  } catch (error) {
    console.error("Error reviewing student verification:", error);
    return res
      .status(500)
      .json({ message: "Could not save the verification decision." });
  }
};

exports.getStudentVerificationDocument = async (req, res) => {
  try {
    const organizationId = req.user?.organization;
    const documentType =
      req.params.type === "id"
        ? "idDocument"
        : req.params.type === "cor"
          ? "corDocument"
          : "";

    if (!organizationId || !documentType) {
      return res.status(400).json({ message: "Invalid document request." });
    }

    const profile = await StudentProfile.findOne({
      _id: req.params.id,
      organization: organizationId,
    }).lean();
    const document = profile?.[documentType];
    if (!document?.filename) {
      return res.status(404).json({ message: "Document not found." });
    }

    const filePath = resolveVerificationFilePath(document);
    if (!filePath) {
      return res.status(404).json({
        message:
          "The uploaded file is no longer available on the server. Ask the student to resubmit the document.",
      });
    }

    res.setHeader(
      "Content-Type",
      document.mimetype || "application/octet-stream",
    );
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(
        document.originalName || document.filename,
      )}"`,
    );
    return res.sendFile(filePath);
  } catch (error) {
    console.error("Error serving a verification document:", error);
    return res
      .status(500)
      .json({ message: "Could not load the verification document." });
  }
};
