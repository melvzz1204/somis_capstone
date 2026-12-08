require("dotenv").config();
const mongoose = require("mongoose");

const Member = require("../src/models/MemberOrganization");
const StudentProfile = require("../src/models/studentProfile");
const Organization = require("../src/models/OrganizationModels");
const Fee = require("../src/models/Fee");
const Meeting = require("../src/models/Meeting");
const { normalizeSection } = require("../src/util/academicSection");

const APPLY = process.argv.includes("--apply");
const SAMPLE_LIMIT = 8;

const report = (label, total, changes, samples) => {
  const changeCount = Array.isArray(changes)
    ? changes.length
    : Number(changes || 0);
  console.log(
    `\n${label}: ${changeCount} of ${total} records ${APPLY ? "updated" : "would change"}`,
  );
  samples.slice(0, SAMPLE_LIMIT).forEach((sample) => {
    console.log(`  ${sample.before} -> ${sample.after}`);
  });
};

const collect = async ({
  label,
  model,
  fields,
  resolve,
  apply,
}) => {
  const docs = await model
    .find({})
    .select(fields.join(" "))
    .lean();
  const changes = [];
  const samples = [];

  for (const doc of docs) {
    const nextSection = resolve(doc);
    if (nextSection === null || nextSection === undefined) continue;
    const before = String(doc.section || "").trim();
    if (!before || nextSection === before) continue;

    changes.push({ id: doc._id, nextSection });
    if (samples.length < SAMPLE_LIMIT) {
      samples.push({ before, after: nextSection });
    }
  }

  report(label, docs.length, changes, samples);

  if (APPLY && changes.length) {
    await Promise.all(
      changes.map((change) => apply(change)),
    );
  }
};

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);

  await collect({
    label: "Member.section",
    model: Member,
    fields: ["name", "section", "program", "year"],
    resolve: (member) =>
      normalizeSection(member.section, member.program, member.year),
    apply: (change) =>
      Member.updateOne(
        { _id: change.id },
        { $set: { section: change.nextSection } },
      ),
  });

  await collect({
    label: "StudentProfile.section",
    model: StudentProfile,
    fields: ["section", "program", "yearLevel"],
    resolve: (profile) =>
      normalizeSection(profile.section, profile.program, profile.yearLevel),
    apply: (change) =>
      StudentProfile.updateOne(
        { _id: change.id },
        { $set: { section: change.nextSection } },
      ),
  });

  await collect({
    label: "Organization.section",
    model: Organization,
    fields: ["name", "section", "program"],
    resolve: (org) =>
      org.section ? normalizeSection(org.section, org.program, "") : null,
    apply: (change) =>
      Organization.updateOne(
        { _id: change.id },
        { $set: { section: change.nextSection } },
      ),
  });

  // Fee snapshots carry their own program/year copy, so normalize each entry.
  {
    const fees = await Fee.find({ "targetMembers.0": { $exists: true } })
      .select("targetMembers")
      .lean();
    let changedFees = 0;
    const samples = [];

    for (const fee of fees) {
      let changed = false;
      const nextTargets = (fee.targetMembers || []).map((member) => {
        const before = String(member.section || "").trim();
        const after = before
          ? normalizeSection(before, member.program, member.yearLevel)
          : before;
        if (after && after !== before) {
          changed = true;
          if (samples.length < SAMPLE_LIMIT) {
            samples.push({ before, after });
          }
          return { ...member, section: after };
        }
        return member;
      });

      if (!changed) continue;
      changedFees += 1;
      if (APPLY) {
        await Fee.updateOne(
          { _id: fee._id },
          { $set: { targetMembers: nextTargets } },
        );
      }
    }

    report(
      "Fee.targetMembers[].section",
      fees.length,
      changedFees,
      samples,
    );
  }

  {
    const label = "Meeting.targetSection";
    const docs = await Meeting.find({ targetSection: { $ne: "" } })
      .select("targetSection")
      .lean();
    const changes = [];
    const samples = [];

    for (const doc of docs) {
      const before = String(doc.targetSection || "").trim();
      if (!before) continue;
      const after = normalizeSection(before, "", "");
      if (!after || after === before) continue;
      changes.push({ id: doc._id, after });
      if (samples.length < SAMPLE_LIMIT) {
        samples.push({ before, after });
      }
    }

    report(label, docs.length, changes, samples);
    if (APPLY && changes.length) {
      await Promise.all(
        changes.map((change) =>
          Meeting.updateOne(
            { _id: change.id },
            { $set: { targetSection: change.after } },
          ),
        ),
      );
    }
  }

  console.log(
    APPLY
      ? "\nSections normalized."
      : "\nDry run only. Re-run with --apply to write the changes.",
  );
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("Section normalization failed:", error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
