const express = require("express");
const {
  createOrganizationDocument,
  getOrganizationDocuments,
  getOrganizationPlanStatus,
  getOrganizationPlanProfile,
  getAccomplishmentDraft,
  updateOrganizationDocument,
  reviewOrganizationDocument,
  deleteOrganizationDocument,
  removeFiles,
} = require("../controllers/organizationDocumentController");
const { protect, authorize } = require("../middleware/authMiddileware");
const organizationDocumentUpload = require("../middleware/organizationDocumentUpload");

const router = express.Router();

const flattenUploadedFiles = (files) => {
  if (!files) return [];
  if (Array.isArray(files)) return files;
  return Object.values(files).flat();
};

const uploadAttachments = (req, res, next) => {
  organizationDocumentUpload.fields([
    { name: "attachments", maxCount: 10 },
    { name: "accomplishmentPhotos", maxCount: 40 },
    { name: "rosterPhotos", maxCount: 30 },
  ])(req, res, (error) => {
    if (!error) return next();

    removeFiles(
      flattenUploadedFiles(req.files).map((file) => ({
        filename: file.filename,
      })),
    );
    return next(error);
  });
};

router.get(
  "/plan-status",
  protect,
  authorize("secretary", "org_admin", "treasurer", "adviser", "dean"),
  getOrganizationPlanStatus,
);

router.get(
  "/plan-profile",
  protect,
  authorize("secretary", "org_admin"),
  getOrganizationPlanProfile,
);

router.get(
  "/accomplishment-draft",
  protect,
  authorize("secretary", "org_admin"),
  getAccomplishmentDraft,
);

router
  .route("/")
  .get(
    protect,
    authorize(
      "secretary",
      "org_admin",
      "treasurer",
      "adviser",
      "dean",
      "director",
      "admin",
    ),
    getOrganizationDocuments,
  )
  .post(
    protect,
    authorize("secretary", "org_admin", "treasurer"),
    uploadAttachments,
    createOrganizationDocument,
  );

router.patch(
  "/:id/review",
  protect,
  authorize("org_admin", "adviser", "dean", "director", "admin"),
  reviewOrganizationDocument,
);

router
  .route("/:id")
  .put(
    protect,
    authorize("secretary", "org_admin", "treasurer"),
    uploadAttachments,
    updateOrganizationDocument,
  )
  .delete(
    protect,
    authorize("secretary", "org_admin", "treasurer"),
    deleteOrganizationDocument,
  );

module.exports = router;
