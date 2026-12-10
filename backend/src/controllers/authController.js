const User = require("../models/User");
const StudentProfile = require("../models/studentProfile");
const Organization = require("../models/OrganizationModels");
const College = require("../models/College");
const Member = require("../models/MemberOrganization");
const { normalizeSection } = require("../util/academicSection");
const {
  toVerificationDocument,
  removeVerificationFile,
} = require("../middleware/studentVerificationUpload");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { sendEmail } = require("../config/nodeMailer");
const {
  createSetupUrl,
  createResetPasswordUrl,
} = require("../config/frontendUrl");
const {
  ensureOfficerMemberRow,
  ensureOfficerStudentProfile,
  invalidateRosterCache,
} = require("./orgMemberController");
const { processAvatar } = require("../util/avatar");
const {
  getAcademicActivity,
  buildStudentProfilePayload,
} = require("../util/academicInfoLock");

// Officer roles that get their own portal workspace.
const OFFICER_PORTAL_ROLES = ["org_admin", "secretary", "treasurer", "pio"];

// Detects a dual account: registered as an org officer but also present as a
// regular member (student profile or "Member" roster entry). The frontend
// offers these accounts a portal choice on sign-in.
const checkDualMembership = async (user) => {
  try {
    if (!user || !OFFICER_PORTAL_ROLES.includes(user.role)) return false;
    const [profile, rosterEntry] = await Promise.all([
      StudentProfile.exists({ user: user._id }),
      Member.exists({ email: String(user.email || "").toLowerCase().trim(), role: "Member" }),
    ]);
    return Boolean(profile || rosterEntry);
  } catch (_error) {
    return false;
  }
};

// ==========================================
// 1. REGISTER STUDENT FUNCTION
// ==========================================
exports.registerStudent = async (req, res) => {
  const idVerificationFile = req.files?.idDocument?.[0] || null;
  const corVerificationFile = req.files?.corDocument?.[0] || null;
  const verificationFiles = [idVerificationFile, corVerificationFile].filter(
    Boolean,
  );
  let keepVerificationFiles = false;

  try {
    const {
      firstName,
      middleInitial,
      lastName,
      suffix,
      studentIdNumber,
      contactNumber,
      birthDate,
      officialEmail,
      college,
      organizationId,
      program,
      section,
      yearLevel,
    } = req.body;

    // 1. Normalize and validate the email address.
    // Strip artefacts introduced by copy/paste (Excel's leading "'" text
    // prefix, surrounding quotes, stray whitespace) BEFORE validating.
    // Otherwise malformed values such as "'26b1210@marsu.edu.ph" pass the
    // suffix check and silently break the account setup email.
    const normalizedEmail = String(officialEmail || "")
      .trim()
      .replace(/^['"`\s]+|['"`\s]+$/g, "")
      .toLowerCase();

    const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const isApprovedEmail = [
      "@marsu.edu.ph",
      "@marstateu.edu.ph",
      "@gmail.com",
    ].some((domain) => normalizedEmail.endsWith(domain));

    if (!EMAIL_PATTERN.test(normalizedEmail) || !isApprovedEmail) {
      return res.status(400).json({
        message:
          "Use your MarSU email (@marsu.edu.ph or @marstateu.edu.ph), or an approved Gmail address.",
      });
    }

    // Institutional accounts are trusted. Other accounts must upload an ID and
    // COR for adviser verification before they join dues and events.
    const isInstitutionalEmail =
      normalizedEmail.endsWith("@marsu.edu.ph") ||
      normalizedEmail.endsWith("@marstateu.edu.ph");

    if (!isInstitutionalEmail && verificationFiles.length < 2) {
      return res.status(400).json({
        message:
          "Upload your valid ID and Certificate of Registration (COR) to register with a non-institutional email.",
      });
    }

    // 2. Verify the selected organization belongs to the selected college.
    if (!organizationId) {
      return res.status(400).json({
        message: "Select the organization you belong to.",
      });
    }

    const selectedOrganization = await Organization.findOne({
      _id: organizationId,
      college,
      status: "Active",
    });

    if (!selectedOrganization) {
      return res.status(400).json({
        message:
          "The selected organization is unavailable or does not belong to your college.",
      });
    }

    const normalizedProgram = String(program || "").trim();
    const normalizedSection = normalizeSection(
      section,
      normalizedProgram,
      yearLevel,
    );
    const selectedCollege = await College.findOne({ name: college });
    const isRegisteredProgram = selectedCollege?.programs.some(
      (registeredProgram) =>
        registeredProgram.name.toLowerCase() ===
        normalizedProgram.toLowerCase(),
    );

    if (!selectedCollege || !isRegisteredProgram) {
      return res.status(400).json({
        message: "Select a college and program registered by OVPSAS.",
      });
    }

    if (!normalizedSection) {
      return res.status(400).json({
        message: "Student section is required (for example, BSIT-3B).",
      });
    }

    const normalizedIdNumber = String(studentIdNumber || "").trim();
    if (normalizedIdNumber.length !== 7) {
      return res.status(400).json({
        message: "Student ID number must be exactly 7 characters.",
      });
    }

    const normalizedContactNumber = String(contactNumber || "").trim();
    if (!/^\d{11}$/.test(normalizedContactNumber)) {
      return res.status(400).json({
        message:
          "Contact number must be exactly 11 digits (numbers only).",
      });
    }

    // 3. Check for duplicate email or Student ID
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "An account with this email already exists." });
    }

    const existingID = await StudentProfile.findOne({
      studentIdNumber: normalizedIdNumber,
    });
    if (existingID) {
      return res
        .status(400)
        .json({ message: "This Student ID number is already registered." });
    }

    // 4. Format full name
    const formattedName = `${firstName.trim()} ${
      middleInitial ? middleInitial.trim() + " " : ""
    }${lastName.trim()}${suffix ? " " + suffix.trim() : ""}`.trim();

    // Normalize the structured name parts so the official roster keeps the
    // same Surname / First Name / M.I. / Suffix breakdown as officer rows.
    // Without these, autofill pickers (e.g. Register Class) cannot populate
    // the name fields from a self-registered member.
    const rosterMiddleInitial = (() => {
      const initial = String(middleInitial || "")
        .trim()
        .replace(/\./g, "")
        .charAt(0)
        .toUpperCase();
      return initial ? `${initial}.` : "";
    })();

    // 5. Generate setup token and expiration (24 Hours)
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    // 6. Create an unverified student account linked to the organization.
    const newUser = await User.create({
      name: formattedName,
      email: normalizedEmail,
      role: "student",
      status: "Pending",
      organization: selectedOrganization._id,
      setupToken: rawToken,
      setupTokenExpires: tokenExpires,
    });

    // 7. Store the academic profile with the same organization relationship.
    await StudentProfile.create({
      user: newUser._id,
      firstName,
      middleInitial,
      lastName,
      suffix,
      studentIdNumber: normalizedIdNumber,
      contactNumber: normalizedContactNumber,
      birthDate,
      college,
      organization: selectedOrganization._id,
      program: normalizedProgram,
      section: normalizedSection,
      yearLevel,
      verification: isInstitutionalEmail
        ? { status: "Verified", source: "institutional" }
        : {
            status: "Pending",
            source: "documents",
            submittedAt: new Date(),
          },
      idDocument: isInstitutionalEmail
        ? undefined
        : toVerificationDocument(idVerificationFile),
      corDocument: isInstitutionalEmail
        ? undefined
        : toVerificationDocument(corVerificationFile),
    });

    // The profile now references these files. Keep them even if a later step
    // (roster sync, email, etc.) fails, otherwise the saved paths point to
    // deleted files and the adviser cannot open the documents.
    keepVerificationFiles = true;

    // 8. Add or synchronize the student in the organization's official roster.
    await Member.findOneAndUpdate(
      {
        organization: selectedOrganization._id,
        email: normalizedEmail,
      },
      {
        $set: {
          idNumber: normalizedIdNumber,
          name: formattedName,
          surname: String(lastName || "").trim(),
          firstName: String(firstName || "").trim(),
          middleInitial: rosterMiddleInitial,
          suffix: String(suffix || "").trim(),
          birthday: birthDate,
          year: yearLevel,
          program: normalizedProgram,
          section: normalizedSection,
          hasAccount: true,
          verificationStatus: isInstitutionalEmail ? "Verified" : "Pending",
        },
        $setOnInsert: {
          role: "Member",
        },
      },
      { new: true, upsert: true, runValidators: true },
    );

    // A new roster row exists now; drop any cached roster for this organization.
    invalidateRosterCache(selectedOrganization._id);

    // 9. Send setup email using the configured production frontend URL.
    // The account, profile and roster row are already persisted at this point,
    // so a mail failure must NOT fail the whole request. Otherwise the student
    // sees "failed", retries, and is then permanently blocked by the duplicate
    // email / student-ID guards even though their account already exists.
    const setupLink = createSetupUrl(rawToken);
    let emailSent = true;
    const verificationNote = isInstitutionalEmail
      ? ""
      : `
          <div style="margin: 18px 0; border-left: 3px solid #D4AF37; background: #FFF8E1; padding: 12px 16px;">
            <p style="margin: 0; font-weight: bold; color: #7A610D;">Membership pending adviser verification</p>
            <p style="margin: 6px 0 0; font-size: 13px;">
              We received your valid ID and Certificate of Registration (COR).
              Your membership will stay pending until your faculty adviser
              verifies them. You can sign in to check your status.
            </p>
          </div>
        `;

    try {
      await sendEmail({
        to: normalizedEmail,
        subject: isInstitutionalEmail
          ? "MarSU SOMIS - Account Setup Link"
          : "MarSU SOMIS - Registration received (pending verification)",
        html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
          <h2 style="color: #4A0E17;">Welcome to MarSU SOMIS Portal</h2>
          <p>Your student registration request has been received.</p>
          ${verificationNote}
          <p>Please click the button below to configure your account password and sign in:</p>
          <p style="margin: 25px 0;">
            <a href="${setupLink}" style="background-color: #4A0E17; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">
              Set Up Account Password
            </a>
          </p>
          <p style="font-size: 12px; color: #777;">This link will expire in 24 hours.</p>
        </div>
      `,
      });
    } catch (emailError) {
      emailSent = false;
      console.error(
        `Registration saved but the setup email failed for ${normalizedEmail}: ${emailError.message}`,
      );
      // Log the link so an administrator can still deliver it manually.
      console.error(`Manual setup link for ${normalizedEmail}: ${setupLink}`);
    }

    // Let the adviser know a non-institutional registration is waiting.
    if (!isInstitutionalEmail) {
      try {
        const adviser = await User.findOne({
          organization: selectedOrganization._id,
          role: "adviser",
          status: "Active",
        })
          .select("email name")
          .lean();

        if (adviser?.email) {
          await sendEmail({
            to: adviser.email,
            subject: `New student registration awaiting verification - ${selectedOrganization.acronym || "Organization"}`,
            html: `
              <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
                <h2 style="color: #4A0E17;">New student registration</h2>
                <p><strong>${formattedName}</strong> (${normalizedIdNumber}) registered for
                ${selectedOrganization.name} using a non-institutional email.</p>
                <p>Their valid ID and Certificate of Registration are waiting for
                your review in the Student Verification tab of your dashboard.</p>
              </div>
            `,
          });
        }
      } catch (adviserEmailError) {
        console.error(
          `Adviser notification failed for ${selectedOrganization._id}: ${adviserEmailError.message}`,
        );
      }
    }

    return res.status(201).json({
      success: true,
      emailSent,
      verificationStatus: isInstitutionalEmail ? "Verified" : "Pending",
      message: emailSent
        ? "Registration successful. Setup link sent to email."
        : "Registration successful, but the setup email could not be sent. Please contact the administrator to receive your setup link.",
      organization: {
        _id: selectedOrganization._id,
        name: selectedOrganization.name,
        acronym: selectedOrganization.acronym,
      },
    });
  } catch (error) {
    console.error("Register Student Error:", error);
    return res
      .status(500)
      .json({ message: "Internal server error during registration." });
  } finally {
    if (!keepVerificationFiles) {
      verificationFiles.forEach(removeVerificationFile);
    }
  }
};

// ==========================================
// 2. LOGIN FUNCTION
// ==========================================
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Email and password are required." });
    }

    const user = await User.findOne({ email: email.toLowerCase() })
      .select("+password")
      .populate("organization");

    if (!user) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    if (!user.password) {
      return res.status(400).json({
        message:
          "Account setup is incomplete. Please check your email for the setup link.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const token = jwt.sign(
      { id: user._id, role: user.role, orgId: user.organization?._id },
      process.env.JWT_SECRET || "capstone_secret_key_123",
      { expiresIn: "1d" },
    );

    const isAlsoMember = await checkDualMembership(user);

    return res.status(200).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
        isAlsoMember,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Internal server error." });
  }
};

// ==========================================
// 3. SETUP ACCOUNT FUNCTION
// ==========================================
exports.setupAccount = async (req, res) => {
  try {
    const { token, password } = req.body;

    const user = await User.findOne({
      setupToken: token,
      setupTokenExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res
        .status(400)
        .json({ message: "Invalid or expired setup token." });
    }

    // Hash password and clear tokens
    user.password = password; // Pre-save hook in User model handles hashing
    user.setupToken = undefined;
    user.setupTokenExpires = undefined;
    user.status = "Active";

    await user.save();
    invalidateRosterCache(user.organization);

    // Student officers are automatically regular members as well.
    await ensureOfficerMemberRow(user);
    await ensureOfficerStudentProfile(user);

    // Keep the organization roster synchronized so active officers receive
    // the account badge as soon as setup succeeds.
    if (user.organization) {
      await Member.findOneAndUpdate(
        {
          organization: user.organization,
          email: user.email.toLowerCase().trim(),
        },
        { $set: { hasAccount: true } },
      );
    }

    // Generate JWT token for auto-login
    const authToken = jwt.sign(
      { id: user._id, role: user.role, orgId: user.organization?._id },
      process.env.JWT_SECRET || "capstone_secret_key_123",
      { expiresIn: "1d" },
    );

    const isAlsoMember = await checkDualMembership(user);

    return res.status(200).json({
      message: "Account setup successful!",
      token: authToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
        isAlsoMember,
      },
    });
  } catch (error) {
    console.error("Setup account error:", error);
    const exposeDetails =
      (process.env.NODE_ENV || "development") !== "production";
    return res.status(500).json({
      message:
        exposeDetails && error?.message
          ? `Failed to setup account: ${error.message}`
          : "Failed to setup account.",
    });
  }
};

// ==========================================
// 4. UPDATE STUDENT ACCOUNT
// ==========================================
exports.updateStudentAccount = async (req, res) => {
  try {
    if (req.user.role !== "student") {
      return res
        .status(403)
        .json({ message: "Only students can update this account." });
    }

    const { name, email, contactNumber, program, section, yearLevel } =
      req.body;
    const user = await User.findById(req.user._id);
    const originalEmail = user?.email;
    const profile = await StudentProfile.findOne({ user: req.user._id });
    if (!user || !profile) {
      return res
        .status(404)
        .json({ message: "Student account profile not found." });
    }

    if (email !== undefined) {
      const normalizedEmail = String(email).toLowerCase().trim();
      if (!normalizedEmail)
        return res.status(400).json({ message: "Email is required." });
      const duplicate = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: user._id },
      });
      if (duplicate)
        return res
          .status(409)
          .json({ message: "That email is already in use." });
      user.email = normalizedEmail;
    }
    if (name !== undefined && String(name).trim())
      user.name = String(name).trim();
    if (req.file) user.avatar = await processAvatar(req.file);
    if (contactNumber !== undefined) {
      const normalizedContact = String(contactNumber).trim();
      if (normalizedContact && !/^\d{11}$/.test(normalizedContact)) {
        return res.status(400).json({
          message:
            "Contact number must be exactly 11 digits (numbers only).",
        });
      }
      profile.contactNumber = normalizedContact;
    }
    const normalizedProgram =
      program !== undefined ? String(program).trim() : undefined;
    if (normalizedProgram === "") {
      return res.status(400).json({ message: "Program/Course is required." });
    }
    const normalizedSection =
      section !== undefined
        ? normalizeSection(
            section,
            normalizedProgram ?? profile.program,
            yearLevel !== undefined ? yearLevel : profile.yearLevel,
          )
        : undefined;
    if (normalizedSection === "") {
      return res.status(400).json({ message: "Section is required." });
    }
    const normalizedYearLevel =
      yearLevel !== undefined ? String(yearLevel).trim() : undefined;
    if (normalizedYearLevel !== undefined) {
      const allowedYearLevels =
        StudentProfile.schema.path("yearLevel").enumValues;
      if (!allowedYearLevels.includes(normalizedYearLevel)) {
        return res.status(400).json({ message: "Invalid year level." });
      }
    }

    // Academic details are protected once the student has attendance, dues
    // payments, or an approved dues collection targeting them. An adviser must
    // unlock editing first (per student).
    const academicFieldsChanging =
      (normalizedProgram !== undefined &&
        normalizedProgram !== profile.program) ||
      (normalizedSection !== undefined &&
        normalizedSection !== profile.section) ||
      (normalizedYearLevel !== undefined &&
        normalizedYearLevel !== profile.yearLevel);

    if (academicFieldsChanging && !profile.academicEditUnlocked) {
      const activity = await getAcademicActivity(profile.user);
      if (activity.hasActivity) {
        return res.status(409).json({
          code: "ACADEMIC_INFO_LOCKED",
          message: activity.approvedDues
            ? "Your section, year level, and program are locked because your organization already has an approved dues collection. Ask your adviser to unlock them first."
            : "Your section, year level, and program are locked because you already have attendance or dues payment records. Ask your adviser to unlock them first.",
        });
      }
    }

    if (normalizedProgram !== undefined) profile.program = normalizedProgram;
    if (normalizedProgram) {
      // Keep the profile's college aligned with the catalog program the
      // student selected. Custom program names keep the current college.
      const college = await College.findOne({
        "programs.name": normalizedProgram,
      })
        .select("name")
        .lean();
      if (college?.name) profile.college = college.name;
    }
    if (normalizedSection !== undefined) profile.section = normalizedSection;
    if (normalizedYearLevel !== undefined)
      profile.yearLevel = normalizedYearLevel;

    // A successful academic change consumes the officer's one-time unlock.
    if (academicFieldsChanging && profile.academicEditUnlocked) {
      profile.academicEditUnlocked = false;
      profile.academicEditUnlockedBy = null;
      profile.academicEditUnlockedAt = null;
      invalidateRosterCache(String(profile.organization));
    }

    await Promise.all([user.save(), profile.save()]);

    // Synchronize the official roster record so organization leaders see the
    // student's latest name, email, avatar, and academic details.
    const memberUpdate = { email: user.email, name: user.name };
    if (req.file) memberUpdate.avatar = user.avatar;
    if (program !== undefined) memberUpdate.program = profile.program;
    if (section !== undefined) memberUpdate.section = profile.section;
    if (yearLevel !== undefined) memberUpdate.year = profile.yearLevel;
    await Member.findOneAndUpdate(
      {
        organization: profile.organization,
        email: { $in: [originalEmail, user.email] },
      },
      { $set: memberUpdate },
      { new: true },
    );

    const updatedUser = await User.findById(user._id)
      .select("-password")
      .populate("organization");
    return res.status(200).json({
      message: "Account updated successfully.",
      user: updatedUser,
      studentProfile: await buildStudentProfilePayload(profile),
    });
  } catch (error) {
    console.error("Update student account error:", error);
    return res.status(500).json({ message: "Failed to update account." });
  }
};

// ==========================================
// 5. GET ME FUNCTION
// ==========================================
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select("-password")
      .populate("organization");
    return res.status(200).json(user);
  } catch (error) {
    return res.status(500).json({ message: "Server error." });
  }
};

// ==========================================
// 5. FORGOT PASSWORD FUNCTION
// ==========================================
exports.forgotPassword = async (req, res) => {
  try {
    const normalizedEmail = String(req.body?.email || "")
      .toLowerCase()
      .trim();

    if (!normalizedEmail) {
      return res
        .status(400)
        .json({ message: "Email is required to reset your password." });
    }

    // Do not reveal whether the account exists. Always respond the same way
    // so attackers cannot enumerate registered emails through this endpoint.
    const genericResponse = {
      success: true,
      message:
        "If an account exists for this email, a password reset link has been sent. Please check your inbox.",
    };

    const user = await User.findOne({ email: normalizedEmail });

    if (!user || !user.password) {
      // Account is missing or was never activated (no password set yet), so
      // there is nothing to reset. Silently return the generic message.
      return res.status(200).json(genericResponse);
    }

    // Generate a single-use reset token valid for 1 hour.
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenExpires = new Date(Date.now() + 60 * 60 * 1000);

    user.resetToken = rawToken;
    user.resetTokenExpires = tokenExpires;
    await user.save({ validateBeforeSave: false });

    const resetLink = createResetPasswordUrl(rawToken);

    await sendEmail({
      to: normalizedEmail,
      subject: "MarSU SOMIS - Password Reset Link",
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
          <h2 style="color: #4A0E17;">MarSU SOMIS Portal - Password Reset</h2>
          <p>We received a request to reset the password for your SOMIS account.</p>
          <p style="margin: 25px 0;">
            <a href="${resetLink}" style="background-color: #4A0E17; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">
              Reset My Password
            </a>
          </p>
          <p style="font-size: 12px; color: #777;">This link will expire in 1 hour. If you did not request a password reset, you can safely ignore this email.</p>
          <p style="font-size: 12px; color: #777;">If the button doesn't work, copy and paste this link:<br>${resetLink}</p>
        </div>
      `,
    });

    return res.status(200).json(genericResponse);
  } catch (error) {
    console.error("Forgot password error:", error);
    return res
      .status(500)
      .json({ message: "Failed to send password reset email." });
  }
};

// ==========================================
// 6. RESET PASSWORD FUNCTION
// ==========================================
exports.resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({
        message: "Reset token and new password are required.",
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        message: "Password must be at least 6 characters long.",
      });
    }

    const user = await User.findOne({
      resetToken: token,
      resetTokenExpires: { $gt: Date.now() },
    }).select("+password +resetToken +resetTokenExpires");

    if (!user) {
      return res
        .status(400)
        .json({ message: "Invalid or expired reset token." });
    }

    // Assign the new password; the pre-save hook hashes it automatically.
    user.password = password;
    user.resetToken = undefined;
    user.resetTokenExpires = undefined;

    // Ensure the account stays fully usable after the reset.
    if (!user.status || user.status === "Pending") {
      user.status = "Active";
    }

    await user.save();
    invalidateRosterCache(user.organization);

    const authToken = jwt.sign(
      { id: user._id, role: user.role, orgId: user.organization },
      process.env.JWT_SECRET || "capstone_secret_key_123",
      { expiresIn: "1d" },
    );

    const isAlsoMember = await checkDualMembership(user);

    return res.status(200).json({
      message: "Password reset successful!",
      token: authToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
        isAlsoMember,
      },
    });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ message: "Failed to reset password." });
  }
};

// ==========================================
// RESUBMIT STUDENT VERIFICATION DOCUMENTS
// ==========================================
exports.resubmitStudentVerification = async (req, res) => {
  const idFile = req.files?.idDocument?.[0] || null;
  const corFile = req.files?.corDocument?.[0] || null;
  let saved = false;

  try {
    const profile = await StudentProfile.findOne({ user: req.user._id });
    if (!profile) {
      return res
        .status(404)
        .json({ message: "Student profile not found." });
    }

    if (profile.verification?.status === "Verified") {
      return res.status(400).json({
        message: "Your membership is already verified.",
      });
    }

    if (!idFile || !corFile) {
      return res.status(400).json({
        message: "Upload both your valid ID and Certificate of Registration.",
      });
    }

    // Replace the previous documents instead of keeping stale copies. Keep
    // the old files until the new profile save succeeds so a failed save does
    // not delete documents the profile still references.
    const previousIdDocument = profile.idDocument;
    const previousCorDocument = profile.corDocument;

    profile.idDocument = toVerificationDocument(idFile);
    profile.corDocument = toVerificationDocument(corFile);
    profile.verification = {
      status: "Pending",
      source: "documents",
      remarks: "",
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedBy: null,
    };
    await profile.save();

    removeVerificationFile(previousIdDocument);
    removeVerificationFile(previousCorDocument);

    await Member.updateOne(
      {
        organization: profile.organization,
        email: String(req.user.email || "").toLowerCase().trim(),
      },
      { $set: { verificationStatus: "Pending" } },
    );

    saved = true;
    return res.json({
      success: true,
      message:
        "Documents resubmitted. Your membership is pending adviser verification again.",
      verification: profile.verification,
    });
  } catch (error) {
    console.error("Resubmit student verification error:", error);
    return res
      .status(500)
      .json({ message: "Could not resubmit your documents." });
  } finally {
    if (!saved) {
      [idFile, corFile].filter(Boolean).forEach(removeVerificationFile);
    }
  }
};

// Exported for unit tests and reuse.
exports.OFFICER_PORTAL_ROLES = OFFICER_PORTAL_ROLES;
exports.checkDualMembership = checkDualMembership;
