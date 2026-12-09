const DuesCollectionType = require("../models/DuesCollectionType");
const Fee = require("../models/Fee");
const { getCurrentAcademicPeriod } = require("../util/academicPeriod");

const TARGET_LEVELS = [
  "All",
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year+",
];
const CATEGORIES = ["General", "Activity", "Clearance", "Others"];

const escapeRegex = (value) =>
  String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const organizationIdOf = (user) =>
  user?.organization?._id || user?.organization || null;

const normalizeTypeFields = (body = {}) => {
  const name = String(body.name || "").trim();
  const description = String(body.description || "").trim();
  const category = String(body.category || "General").trim() || "General";
  const defaultAmount = Number(body.defaultAmount);
  const defaultTargetAudience = String(
    body.defaultTargetAudience || "All org members",
  ).trim();
  const defaultTargetYearLevel = String(
    body.defaultTargetYearLevel || "All",
  ).trim();
  const defaultRequiresClearance =
    body.defaultRequiresClearance === true ||
    body.defaultRequiresClearance === "true";

  if (!name) return { error: "Dues type name is required." };
  if (name.length > 100) {
    return { error: "Dues type name cannot exceed 100 characters." };
  }
  if (description.length > 500) {
    return { error: "Description cannot exceed 500 characters." };
  }
  if (!Number.isFinite(defaultAmount) || defaultAmount < 0) {
    return { error: "Default amount must be zero or more." };
  }
  if (!TARGET_LEVELS.includes(defaultTargetYearLevel)) {
    return { error: "Select a valid default target year level." };
  }

  return {
    data: {
      name,
      description,
      category,
      defaultAmount,
      defaultTargetAudience,
      defaultTargetYearLevel,
      defaultRequiresClearance,
    },
  };
};

const findDuplicateName = (orgId, name, excludeId = null) => {
  const query = {
    org: orgId,
    status: "active",
    name: new RegExp(`^${escapeRegex(name)}$`, "i"),
  };
  if (excludeId) query._id = { $ne: excludeId };
  return DuesCollectionType.findOne(query);
};

const listDuesTypes = async (req, res) => {
  try {
    const orgId = organizationIdOf(req.user);
    if (!orgId) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const includeArchived = String(req.query.includeArchived || "") === "true";
    const query = { org: orgId };
    if (!includeArchived) query.status = "active";

    const types = await DuesCollectionType.find(query)
      .sort({ status: 1, name: 1 })
      .lean();
    const ids = types.map((type) => type._id);
    const usageRows = ids.length
      ? await Fee.aggregate([
          { $match: { org: orgId, duesType: { $in: ids } } },
          { $group: { _id: "$duesType", count: { $sum: 1 } } },
        ])
      : [];
    const usageByType = new Map(
      usageRows.map((row) => [String(row._id), row.count || 0]),
    );

    // A dues type can fund one direct collection per academic year. Flag the
    // types already used this year so the collection form can disable them.
    const activePeriod = await getCurrentAcademicPeriod();
    const activeAcademicYear = activePeriod?.academicYear || "";
    const yearUsageRows =
      activeAcademicYear && ids.length
        ? await Fee.aggregate([
            {
              $match: {
                org: orgId,
                duesType: { $in: ids },
                academicYear: activeAcademicYear,
                status: { $ne: "archived" },
                approvalStatus: { $ne: "rejected" },
              },
            },
            { $group: { _id: "$duesType", count: { $sum: 1 } } },
          ])
        : [];
    const yearUsageByType = new Map(
      yearUsageRows.map((row) => [String(row._id), row.count || 0]),
    );

    return res.json({
      success: true,
      data: types.map((type) => ({
        ...type,
        usageCount: usageByType.get(String(type._id)) || 0,
        usedThisYear: (yearUsageByType.get(String(type._id)) || 0) > 0,
      })),
    });
  } catch (error) {
    console.error("Error fetching dues types:", error);
    return res.status(500).json({
      success: false,
      message: "Could not fetch dues types.",
    });
  }
};

const createDuesType = async (req, res) => {
  try {
    const orgId = organizationIdOf(req.user);
    if (!orgId) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const validation = normalizeTypeFields(req.body);
    if (validation.error) {
      return res
        .status(400)
        .json({ success: false, message: validation.error });
    }

    const duplicate = await findDuplicateName(orgId, validation.data.name);
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "An active dues type with this name already exists.",
      });
    }

    const type = await DuesCollectionType.create({
      ...validation.data,
      org: orgId,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: "Dues type created.",
      data: { ...type.toObject(), usageCount: 0 },
    });
  } catch (error) {
    console.error("Error creating dues type:", error);
    return res.status(500).json({
      success: false,
      message: "Could not create the dues type.",
    });
  }
};

const updateDuesType = async (req, res) => {
  try {
    const orgId = organizationIdOf(req.user);
    if (!orgId) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const type = await DuesCollectionType.findOne({
      _id: req.params.id,
      org: orgId,
    });
    if (!type) {
      return res
        .status(404)
        .json({ success: false, message: "Dues type not found." });
    }

    const validation = normalizeTypeFields(req.body);
    if (validation.error) {
      return res
        .status(400)
        .json({ success: false, message: validation.error });
    }

    const duplicate = await findDuplicateName(
      orgId,
      validation.data.name,
      type._id,
    );
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "An active dues type with this name already exists.",
      });
    }

    Object.assign(type, validation.data, { updatedBy: req.user._id });
    await type.save();

    const usageCount = await Fee.countDocuments({
      org: orgId,
      duesType: type._id,
    });

    return res.json({
      success: true,
      message: "Dues type updated.",
      data: { ...type.toObject(), usageCount },
    });
  } catch (error) {
    console.error("Error updating dues type:", error);
    return res.status(500).json({
      success: false,
      message: "Could not update the dues type.",
    });
  }
};

const archiveDuesType = async (req, res) => {
  try {
    const orgId = organizationIdOf(req.user);
    if (!orgId) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const type = await DuesCollectionType.findOneAndUpdate(
      { _id: req.params.id, org: orgId },
      { $set: { status: "archived", updatedBy: req.user._id } },
      { new: true },
    );
    if (!type) {
      return res
        .status(404)
        .json({ success: false, message: "Dues type not found." });
    }

    return res.json({
      success: true,
      message: "Dues type archived.",
      data: type,
    });
  } catch (error) {
    console.error("Error archiving dues type:", error);
    return res.status(500).json({
      success: false,
      message: "Could not archive the dues type.",
    });
  }
};

const restoreDuesType = async (req, res) => {
  try {
    const orgId = organizationIdOf(req.user);
    if (!orgId) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const type = await DuesCollectionType.findOne({
      _id: req.params.id,
      org: orgId,
    });
    if (!type) {
      return res
        .status(404)
        .json({ success: false, message: "Dues type not found." });
    }

    const duplicate = await findDuplicateName(orgId, type.name, type._id);
    if (duplicate) {
      return res.status(409).json({
        success: false,
        message:
          "An active dues type with this name already exists. Rename it first.",
      });
    }

    type.status = "active";
    type.updatedBy = req.user._id;
    await type.save();

    return res.json({
      success: true,
      message: "Dues type restored.",
      data: type,
    });
  } catch (error) {
    console.error("Error restoring dues type:", error);
    return res.status(500).json({
      success: false,
      message: "Could not restore the dues type.",
    });
  }
};

const deleteDuesType = async (req, res) => {
  try {
    const orgId = organizationIdOf(req.user);
    if (!orgId) {
      return res
        .status(400)
        .json({ success: false, message: "Organization context is required." });
    }

    const type = await DuesCollectionType.findOne({
      _id: req.params.id,
      org: orgId,
    });
    if (!type) {
      return res
        .status(404)
        .json({ success: false, message: "Dues type not found." });
    }

    const usageCount = await Fee.countDocuments({
      org: orgId,
      duesType: type._id,
    });
    if (usageCount > 0) {
      return res.status(409).json({
        success: false,
        message:
          "This dues type is already used by a collection. Archive it instead.",
      });
    }

    await type.deleteOne();
    return res.json({
      success: true,
      message: "Dues type deleted.",
    });
  } catch (error) {
    console.error("Error deleting dues type:", error);
    return res.status(500).json({
      success: false,
      message: "Could not delete the dues type.",
    });
  }
};

module.exports = {
  CATEGORIES,
  TARGET_LEVELS,
  listDuesTypes,
  createDuesType,
  updateDuesType,
  archiveDuesType,
  restoreDuesType,
  deleteDuesType,
};
