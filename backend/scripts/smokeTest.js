/* End-to-end smoke test for the SOMIS backend.
 *
 * Runs against a throwaway database so the real data is never touched:
 *   - derives a fresh database name from MONGO_URI (or SMOKE_MONGO_URI)
 *   - seeds a college, organization, academic period, and test users
 *   - exercises registration, adviser verification, plan approval,
 *     meetings, resolutions, events, attendance, and the accomplishment report
 *   - drops the database unless --keep is passed
 *
 * Usage:
 *   npm run smoke
 *   npm run smoke -- --keep
 *   SMOKE_MONGO_URI=... npm run smoke
 */

require("dotenv").config();

// Never send real emails from the smoke test.
process.env.RESEND_API_KEY = "";
process.env.RESEND_FROM_EMAIL = "";
process.env.EMAIL_USER = "";
process.env.EMAIL_PASS = "";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");

const app = require("../src/app");
const AcademicPeriodSettings = require("../src/models/AcademicPeriodSettings");
const College = require("../src/models/College");
const Member = require("../src/models/MemberOrganization");
const Organization = require("../src/models/OrganizationModels");
const StudentProfile = require("../src/models/studentProfile");
const User = require("../src/models/User");
const OrganizationDocument = require("../src/models/OrganizationDocument");
const Resolution = require("../src/models/Resolution");

const KEEP_DATABASE = process.argv.includes("--keep");
const PASSWORD = "SmokeTest123!";
const ISO = (daysFromNow) => {
  const date = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return date.toISOString();
};
const PNG_FIXTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const results = [];
let baseUrl = "";
let server = null;
let smokeDatabaseName = "";

const step = async (name, run) => {
  try {
    const detail = await run();
    results.push({ name, ok: true, detail: detail || "" });
    console.log(`PASS  ${name}${detail ? ` - ${detail}` : ""}`);
    return detail;
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.error(`FAIL  ${name} - ${error.message}`);
    throw error;
  }
};

const login = async (email) => {
  const response = await api("POST", "/auth/login", {
    body: { email, password: PASSWORD },
  });
  assert.ok(response?.token, `No token for ${email}`);
  return response.token;
};

const api = async (method, path, { token, body, form } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: payload,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    throw new Error(
      `${method} ${path} -> ${response.status} ${json?.message || text.slice(0, 240)}`,
    );
  }
  return json;
};

const rawFetch = (path, token) =>
  fetch(`${baseUrl}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

const pngBlob = () => new Blob([PNG_FIXTURE], { type: "image/png" });

const seedUsers = async (organization) => {
  const definitions = [
    ["admin", "admin@marsu.edu.ph", "Admin Smoke", null],
    ["director", "director@marsu.edu.ph", "Director Smoke", null],
    ["dean", "dean@marsu.edu.ph", "Dean Smoke", organization._id],
    ["adviser", "adviser@marsu.edu.ph", "Adviser Smoke", organization._id],
    ["org_admin", "president@marsu.edu.ph", "President Smoke", organization._id],
    ["secretary", "secretary@marsu.edu.ph", "Secretary Smoke", organization._id],
    ["treasurer", "treasurer@marsu.edu.ph", "Treasurer Smoke", organization._id],
    ["pio", "pio@marsu.edu.ph", "Pio Smoke", organization._id],
  ];

  const users = {};
  for (const [role, email, name, orgId] of definitions) {
    users[role] = await User.create({
      name,
      email,
      password: PASSWORD,
      role,
      organization: orgId,
      status: "Active",
    });
  }

  await Member.create([
    {
      name: "Adviser, Smoke",
      role: "Faculty Adviser",
      email: "adviser@marsu.edu.ph",
      organization: organization._id,
      hasAccount: true,
    },
    {
      name: "President, Smoke",
      surname: "President",
      firstName: "Smoke",
      role: "President",
      email: "president@marsu.edu.ph",
      organization: organization._id,
      hasAccount: true,
    },
    {
      name: "Secretary, Smoke",
      role: "Secretary",
      email: "secretary@marsu.edu.ph",
      organization: organization._id,
      hasAccount: true,
    },
    {
      name: "Treasurer, Smoke",
      role: "Treasurer",
      email: "treasurer@marsu.edu.ph",
      organization: organization._id,
      hasAccount: true,
    },
    {
      name: "Pio, Smoke",
      role: "P.I.O",
      email: "pio@marsu.edu.ph",
      organization: organization._id,
      hasAccount: true,
    },
  ]);

  return users;
};

const registerStudent = async ({
  email,
  idNumber,
  firstName,
  lastName,
  withDocuments,
}) => {
  const common = {
    firstName,
    middleInitial: "",
    lastName,
    suffix: "",
    studentIdNumber: idNumber,
    contactNumber: "09170000001",
    birthDate: "2005-01-01",
    officialEmail: email,
    college: "College of Information and Computing Sciences",
    organizationId: String(global.smokeOrganizationId),
    program: "BS Information Technology",
    section: "BSIT-1A",
    yearLevel: "1st Year",
  };

  if (!withDocuments) {
    return api("POST", "/auth/register-student", { body: common });
  }

  const form = new FormData();
  Object.entries(common).forEach(([key, value]) => form.append(key, value));
  form.append("idDocument", pngBlob(), "id.png");
  form.append("corDocument", pngBlob(), "cor.png");
  return api("POST", "/auth/register-student", { form });
};

const activateStudent = async (email) => {
  const user = await User.findOne({ email });
  assert.ok(user?.setupToken, `No setup token for ${email}`);
  await api("POST", "/auth/setup-account", {
    body: { token: user.setupToken, password: PASSWORD },
  });
  return login(email);
};

const run = async () => {
  const baseUri = process.env.SMOKE_MONGO_URI || process.env.MONGO_URI;
  if (!baseUri) throw new Error("MONGO_URI is missing.");

  const databaseName = `somis_smoke_${Date.now()}`;
  smokeDatabaseName = databaseName;
  const parsed = new URL(baseUri);
  parsed.pathname = `/${databaseName}`;
  const testUri = parsed.toString();

  console.log(`Smoke test database: ${databaseName}\n`);
  await mongoose.connect(testUri);

  // ---------------------------------------------------------------- seed
  await AcademicPeriodSettings.create({
    key: "global",
    academicYear: "2026-2027",
    semester: "1st Semester",
    mode: "manual",
  });
  const college = await College.create({
    code: "CICS",
    name: "College of Information and Computing Sciences",
    programs: [
      { name: "BS Information Technology" },
      { name: "BS Information Systems" },
    ],
  });
  const organization = await Organization.create({
    name: "Smoke Test Student Organization",
    acronym: "STSO",
    college: college.name,
    organizationType: "parent",
    adviser: "Adviser Smoke",
    president: "President Smoke",
    email: "president@marsu.edu.ph",
    status: "Active",
    academicPeriod: {
      mode: "manual",
      academicYear: "2026-2027",
      semester: "1st Semester",
    },
  });
  global.smokeOrganizationId = organization._id;
  const users = await seedUsers(organization);

  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  console.log(`API: ${baseUrl}\n`);

  const tokens = {};
  for (const [role, user] of Object.entries(users)) {
    tokens[role] = await login(user.email);
  }

  // ------------------------------------------------- registration (institutional)
  await step("Register institutional student (no documents)", async () => {
    await registerStudent({
      email: "institutional.student@marsu.edu.ph",
      idNumber: "22A0001",
      firstName: "Inst",
      lastName: "Student",
      withDocuments: false,
    });
    const token = await activateStudent("institutional.student@marsu.edu.ph");
    const me = await api("GET", "/orgmembers/mine", { token });
    assert.equal(me.studentProfile.verification.status, "Verified");
    return "verified without review";
  });

  // ------------------------------------------------- registration (non-institutional)
  let pendingProfileId = "";
  await step("Register non-institutional student with ID and COR", async () => {
    await registerStudent({
      email: "gmail.student@gmail.com",
      idNumber: "22A0002",
      firstName: "Gmail",
      lastName: "Student",
      withDocuments: true,
    });
    const user = await User.findOne({ email: "gmail.student@gmail.com" });
    assert.ok(user, "registered user missing");
    const profile = await StudentProfile.findOne({ user: user._id });
    assert.equal(profile.verification.status, "Pending");
    pendingProfileId = String(profile._id);
    await activateStudent("gmail.student@gmail.com");
    return "pending with documents";
  });

  await step("Adviser lists and opens verification documents", async () => {
    const list = await api("GET", "/orgmembers/verifications?status=Pending", {
      token: tokens.adviser,
    });
    assert.ok(list.count >= 1, "pending verification missing");
    const record = list.data.find((item) => item._id === pendingProfileId);
    assert.ok(record, "pending profile not returned");

    const idResponse = await rawFetch(
      `/orgmembers/verifications/${pendingProfileId}/document/id`,
      tokens.adviser,
    );
    assert.equal(idResponse.status, 200, "ID document not served");
    const corResponse = await rawFetch(
      `/orgmembers/verifications/${pendingProfileId}/document/cor`,
      tokens.adviser,
    );
    assert.equal(corResponse.status, 200, "COR document not served");
    return "both documents readable";
  });

  await step("Adviser approves non-institutional student", async () => {
    await api("PATCH", `/orgmembers/verifications/${pendingProfileId}`, {
      token: tokens.adviser,
      body: { decision: "approve", remarks: "" },
    });
    const token = await login("gmail.student@gmail.com");
    const me = await api("GET", "/orgmembers/mine", { token });
    assert.equal(me.studentProfile.verification.status, "Verified");
    return "student verified";
  });

  // ------------------------------------------------- reject + resubmit
  await step("Reject then resubmit verification documents", async () => {
    await registerStudent({
      email: "resubmit.student@gmail.com",
      idNumber: "22A0003",
      firstName: "Resubmit",
      lastName: "Student",
      withDocuments: true,
    });
    const user = await User.findOne({ email: "resubmit.student@gmail.com" });
    const profile = await StudentProfile.findOne({ user: user._id });
    await activateStudent("resubmit.student@gmail.com");
    await api("PATCH", `/orgmembers/verifications/${profile._id}`, {
      token: tokens.adviser,
      body: { decision: "reject", remarks: "Unclear file" },
    });

    const studentToken = await login("resubmit.student@gmail.com");
    const form = new FormData();
    form.append("idDocument", pngBlob(), "id.png");
    form.append("corDocument", pngBlob(), "cor.png");
    const resubmitted = await api("POST", "/auth/student-verification", {
      token: studentToken,
      form,
    });
    assert.equal(resubmitted.verification.status, "Pending");

    await api("PATCH", `/orgmembers/verifications/${profile._id}`, {
      token: tokens.adviser,
      body: { decision: "approve", remarks: "" },
    });
    return "rejected, resubmitted, approved";
  });

  // ------------------------------------------------- organization plan
  let approvedPlan = null;
  let planProjectId = "";
  await step("Create Organization Plan and run the review chain", async () => {
    const planForm = new FormData();
    planForm.append("documentType", "Activity Plan");
    planForm.append("title", "Smoke Test Organization Plan");
    planForm.append(
      "plan",
      JSON.stringify({
        vision: "A smoke-tested student organization.",
        mission: "Deliver reliable organization services.",
        backgrounder: "Generated by the end-to-end smoke test.",
        projects: [
          {
            programService: "Community Extension",
            title: "Coastal Cleanup Drive",
            objectiveItems: ["Promote environmental awareness"],
            activityItems: ["Coastal cleanup"],
            targetGroups: ["CICS students"],
            timeFrameStart: "2026-09-01",
            timeFrameEnd: "2026-10-01",
            budgetItems: [{ description: "Supplies", amount: 1500 }],
            successIndicators: ["40 participants"],
            responsiblePersons: ["President Smoke"],
          },
        ],
      }),
    );
    planForm.append("attachments", pngBlob(), "plan.png");

    const created = await api("POST", "/organization-documents", {
      token: tokens.secretary,
      form: planForm,
    });
    approvedPlan = created.data;
    planProjectId = String(approvedPlan.plan.projects[0]._id);

    for (const role of ["org_admin", "adviser", "dean", "director", "admin"]) {
      await api("PATCH", `/organization-documents/${approvedPlan._id}/review`, {
        token: tokens[role],
        body: { decision: "Approved", remarks: "" },
      });
    }
    const refreshed = await api("GET", "/organization-documents?documentType=Activity Plan", {
      token: tokens.secretary,
    });
    const document = refreshed.data.find(
      (item) => item._id === approvedPlan._id,
    );
    assert.equal(document.status, "Approved");
    return "approved through adviser, dean, director, OVPSAS";
  });

  // ------------------------------------------------- meeting
  let meetingId = "";
  let studentToken = await login("gmail.student@gmail.com");
  await step("Create a meeting linked to the plan and record attendance", async () => {
    const meeting = await api("POST", "/meetings", {
      token: tokens.org_admin,
      body: {
        title: "Smoke Test Meeting",
        description: "Testing meeting attendance.",
        startDateTime: ISO(2),
        endDateTime: ISO(2 + 0.04),
        venue: "CICS AVR",
        audience: "All Members",
        plan: { document: approvedPlan._id, projectId: planProjectId },
      },
    });
    meetingId = meeting.data._id;

    await api("POST", `/meetings/${meetingId}/join`, { token: studentToken });
    const saved = await api("PUT", `/meetings/${meetingId}/attendance`, {
      token: tokens.org_admin,
      body: {
        records: [
          {
            email: "gmail.student@gmail.com",
            name: "Gmail Student",
            present: true,
          },
        ],
      },
    });
    assert.equal(saved.data.presentCount, 1);

    // Resolutions require a meeting that has already been held.
    await api("PATCH", `/meetings/${meetingId}/end`, {
      token: tokens.org_admin,
      body: {},
    });
    return "1 present, meeting ended";
  });

  // ------------------------------------------------- resolution
  let resolutionId = "";
  await step("Create resolution, submit, and run the adoption chain", async () => {
    const resolutionForm = new FormData();
    resolutionForm.append("meeting", meetingId);
    resolutionForm.append("title", "Smoke Test Resolution");
    resolutionForm.append("subject", "Approval of the smoke test activity");
    resolutionForm.append(
      "activityProposal",
      JSON.stringify({
        proposalTitle: "Smoke Test Activity",
        activityCategory: "Academic",
        projectObjectives: "Validate the end-to-end flow.",
        projectDescription: "Smoke test activity description.",
        requestedStartDateTime: ISO(3),
        requestedEndDateTime: ISO(3 + 0.04),
        targetVenue: "AVR",
        expectedAttendees: 50,
        targetAudience: "All Members",
        targetProgram: "BS Information Technology",
        targetYearLevel: "1st Year",
        targetSection: "BSIT-1A",
        totalBudgetAllocation: 1500,
        fundSources: [{ name: "Organization Fund", amount: 1500 }],
        projectLeadPerson: "President Smoke",
        projectLeadContact: "09170000002",
        proposalType: "activity",
      }),
    );
    resolutionForm.append("attachments", pngBlob(), "resolution.png");

    const created = await api("POST", "/resolutions", {
      token: tokens.secretary,
      form: resolutionForm,
    });
    resolutionId = created.data._id;

    await api("PATCH", `/resolutions/${resolutionId}/submit`, {
      token: tokens.secretary,
      body: {},
    });
    for (const role of ["org_admin", "adviser", "dean", "director", "admin"]) {
      await api("PATCH", `/resolutions/${resolutionId}/review`, {
        token: tokens[role],
        body: { decision: "Approved", remarks: "" },
      });
    }
    const adopted = await api("GET", `/resolutions/${resolutionId}`, {
      token: tokens.secretary,
    });
    assert.equal(adopted.data.status, "Adopted");
    return "adopted through the full chain";
  });

  // ------------------------------------------------- event + attendance
  await step("Create event from adopted resolution and mark attendance", async () => {
    const event = await api("POST", "/events", {
      token: tokens.secretary,
      body: { resolution: resolutionId },
    });
    const eventId = event.data._id;

    await api("POST", `/events/${eventId}/join`, { token: studentToken });
    const marked = await api(
      "POST",
      `/events/${eventId}/attendance/manual`,
      {
        token: tokens.secretary,
        body: {
          email: "gmail.student@gmail.com",
          day: 1,
          phase: "morning_in",
          reason: "Smoke test attendance",
        },
      },
    );
    assert.ok(marked.success, "attendance not saved");
    return "event created and attendance recorded";
  });

  // ------------------------------------------------- accomplishment report
  await step("Generate and approve the Accomplishment Report", async () => {
    const draft = await api(
      "GET",
      "/organization-documents/accomplishment-draft?academicYear=2026-2027&semester=1st Semester",
      { token: tokens.secretary },
    );
    assert.ok(draft.data?.stats, "draft stats missing");

    const created = await api("POST", "/organization-documents", {
      token: tokens.secretary,
      body: {
        documentType: "Annual Report",
        title: "Smoke Test Accomplishment Report",
        schoolYear: "2026-2027",
        semester: "1st Semester",
        accomplishment: JSON.stringify({
          narrative: {
            introduction: draft.data.narrative.introduction,
            highlights: draft.data.narrative.highlights,
            challenges: "Smoke test challenges.",
            recommendations: "Smoke test recommendations.",
            conclusion: draft.data.narrative.conclusion,
          },
          stats: draft.data.stats,
          period: draft.data.period,
          reportSnapshot: {
            projects: draft.data.projects,
            activities: draft.data.activities,
            meetings: draft.data.meetings,
            resolutions: draft.data.resolutions,
            financials: draft.data.financials,
          },
        }),
      },
    });

    for (const role of ["adviser", "director", "admin"]) {
      await api("PATCH", `/organization-documents/${created.data._id}/review`, {
        token: tokens[role],
        body: { decision: "Approved", remarks: "" },
      });
    }
    const refreshed = await api(
      "GET",
      "/organization-documents?documentType=Annual Report",
      { token: tokens.secretary },
    );
    const document = refreshed.data.find(
      (item) => item._id === created.data._id,
    );
    assert.equal(document.status, "Approved");
    return "generated, submitted, approved";
  });

  return { databaseName };
};

const removeUploadedFile = (relativePath) => {
  const clean = String(relativePath || "").trim();
  if (!clean) return;
  const uploadsRoot = path.join(process.cwd(), "uploads");
  const absolute = path.join(process.cwd(), clean);
  if (!absolute.startsWith(uploadsRoot)) return;
  if (!fs.existsSync(absolute)) return;
  try {
    fs.unlinkSync(absolute);
  } catch {
    // Best effort cleanup only.
  }
};

const cleanupUploads = async () => {
  if (!global.smokeOrganizationId) return;
  try {
    const orgId = global.smokeOrganizationId;
    const [profiles, documents, resolutions] = await Promise.all([
      StudentProfile.find({ organization: orgId })
        .select("idDocument corDocument")
        .lean(),
      OrganizationDocument.find({ org: orgId })
        .select("attachments")
        .lean(),
      Resolution.find({ org: orgId })
        .select("attachments proposalAttachments")
        .lean(),
    ]);

    profiles.forEach((profile) => {
      removeUploadedFile(profile.idDocument?.path);
      removeUploadedFile(profile.corDocument?.path);
    });
    documents.forEach((document) => {
      (document.attachments || []).forEach((attachment) => {
        removeUploadedFile(attachment.path);
      });
    });
    resolutions.forEach((resolution) => {
      [...(resolution.attachments || []), ...(resolution.proposalAttachments || [])]
        .forEach((attachment) => removeUploadedFile(attachment.path));
    });
  } catch {
    // Upload cleanup must never fail the smoke test.
  }
};

const cleanup = async (databaseName) => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await cleanupUploads();
  const targetName = databaseName || smokeDatabaseName;
  if (!KEEP_DATABASE && mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    console.log(`\nDropped smoke test database: ${targetName}`);
  }
  await mongoose.disconnect();
};

const main = async () => {
  let databaseName = "";
  try {
    const outcome = await run();
    databaseName = outcome.databaseName;
  } catch (error) {
    console.error(`\nSmoke test aborted: ${error.message}`);
    process.exitCode = 1;
  } finally {
    const passed = results.filter((result) => result.ok).length;
    const failed = results.length - passed;
    console.log(`\nSummary: ${passed} passed, ${failed} failed`);
    await cleanup(databaseName);
  }
};

main();
