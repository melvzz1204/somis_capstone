// routes/authRoutes.js
const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const { protect } = require("../middleware/authMiddileware");
const upload = require("../middleware/upload");
const {
  verificationFields,
  removeVerificationFile,
} = require("../middleware/studentVerificationUpload");
const studentVerificationUpload = require("../middleware/studentVerificationUpload");

const { login, setupAccount, getMe } = authController;

// Clean up both uploaded verification files when the request body fails
// validation after multer already wrote them to disk.
const studentDocumentsUpload = (req, res, next) => {
  studentVerificationUpload.fields(verificationFields)(req, res, (error) => {
    if (!error) return next();
    Object.values(req.files || {})
      .flat()
      .forEach(removeVerificationFile);
    return next(error);
  });
};

router.post("/login", login);
router.post("/setup-account", setupAccount);
router.post("/forgot-password", authController.forgotPassword);
router.post("/reset-password", authController.resetPassword);
router.get("/me", protect, getMe);
router.put(
  "/student-account",
  protect,
  upload.single("avatar"),
  authController.updateStudentAccount,
);
router.post(
  "/register-student",
  studentDocumentsUpload,
  authController.registerStudent,
);
router.post(
  "/student-verification",
  protect,
  studentDocumentsUpload,
  authController.resubmitStudentVerification,
);

module.exports = router;
