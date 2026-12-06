const Organization = require("../models/OrganizationModels");

const getReferenceId = (value) => value?._id || value || null;

const findOrganization = (organizationId) =>
  Organization.findById(organizationId)
    .select("organizationType parentOrganization")
    .lean();

const findChildOrganizations = (parentOrganizationId) =>
  Organization.find({
    parentOrganization: parentOrganizationId,
    organizationType: "class",
  })
    .select("_id")
    .lean();

/**
 * Returns the organizations whose dues apply to a member portal account.
 * A class member belongs to the parent organization through their section, so
 * parent dues must remain visible even though the account is scoped to the
 * class organization.
 *
 * @param {unknown} organizationRef
 * @param {(organizationId: unknown) => Promise<{ _id: unknown, organizationType?: string, parentOrganization?: unknown } | null>} lookup
 * @returns {Promise<unknown[]>}
 */
const getMemberOrganizationIds = async (
  organizationRef,
  lookup = findOrganization,
) => {
  const ownOrganizationId = getReferenceId(organizationRef);
  if (!ownOrganizationId) return [];

  const organization = await lookup(ownOrganizationId);
  if (!organization) return [ownOrganizationId];

  const organizationIds = [organization._id || ownOrganizationId];
  const parentOrganizationId = getReferenceId(organization.parentOrganization);

  if (
    organization.organizationType === "class" &&
    parentOrganizationId &&
    String(parentOrganizationId) !== String(organizationIds[0])
  ) {
    organizationIds.push(parentOrganizationId);
  }

  return organizationIds;
};

/**
 * Returns the organization itself plus its child class organizations when the
 * organization is a parent. Parent-level rosters and dues need to include
 * students who are only registered under a class.
 *
 * @param {unknown} organizationRef
 * @param {(organizationId: unknown) => Promise<{ _id: unknown, organizationType?: string } | null>} lookup
 * @param {(parentOrganizationId: unknown) => Promise<Array<{ _id: unknown }>>} findChildren
 * @returns {Promise<unknown[]>}
 */
const getOrganizationWithChildrenIds = async (
  organizationRef,
  lookup = findOrganization,
  findChildren = findChildOrganizations,
) => {
  const ownOrganizationId = getReferenceId(organizationRef);
  if (!ownOrganizationId) return [];

  const organization = await lookup(ownOrganizationId);
  if (!organization) return [ownOrganizationId];

  const organizationIds = [organization._id || ownOrganizationId];
  if (organization.organizationType !== "parent") return organizationIds;

  const children = await findChildren(organizationIds[0]);
  children.forEach((child) => {
    const childId = getReferenceId(child);
    if (childId && !organizationIds.some((id) => String(id) === String(childId))) {
      organizationIds.push(childId);
    }
  });

  return organizationIds;
};

module.exports = {
  getMemberOrganizationIds,
  getOrganizationWithChildrenIds,
};
