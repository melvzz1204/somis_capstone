const fs = require("fs");
const multer = require("multer");
const path = require("path");
const { randomUUID } = require("crypto");

const MAX_VERIFICATION_FILES = 2;
const MAX_VERIFICATION_FILE_SIZE = 5 * 1024 * 1024;
const uploadDir = path.join(process.cwd(), "uploads", "student-verification");

const allowedFileTypes = new Map([
  [".png", new Set(["image/png"])],
  [".jpg", new Set(["image/jpeg"])],
  [".jpeg", new Set(["image/jpeg"])],
  [".webp", new Set(["image/webp"])],
  [".pdf", new Set(["application/pdf"])],
]);

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDir),
  filename: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, `student-verification-${randomUUID()}${extension}`);
  },
});

const studentVerificationUpload = multer({
  storage,
  limits: {
    fileSize: MAX_VERIFICATION_FILE_SIZE,
    files: MAX_VERIFICATION_FILES,
  },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const acceptedMimeTypes = allowedFileTypes.get(extension);

    if (!acceptedMimeTypes || !acceptedMimeTypes.has(file.mimetype)) {
      callback(
        new Error("Upload a PNG, JPG, WEBP, or PDF file for the ID and COR."),
      );
      return;
    }

    callback(null, true);
  },
});

const verificationFields = [
  { name: "idDocument", maxCount: 1 },
  { name: "corDocument", maxCount: 1 },
];

const toVerificationDocument = (file) =>
  file
    ? {
        originalName: file.originalname,
        filename: file.filename,
        path: `/uploads/student-verification/${file.filename}`,
        mimetype: file.mimetype,
        size: file.size,
      }
    : null;

const removeVerificationFile = (fileOrDocument) => {
  const filename = path.basename(
    String(fileOrDocument?.filename || "").trim(),
  );
  if (!filename) return;
  const filePath = path.join(uploadDir, filename);
  if (!fs.existsSync(filePath)) return;
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    console.error(`Could not remove verification file ${filePath}:`, error);
  }
};

// Resolve a stored verification document to an existing file. The upload
// middlewares have historically run with different working directories, so
// fall back to the backend uploads folder and the current working directory.
const resolveVerificationFilePath = (fileOrDocument) => {
  const storedPath = String(fileOrDocument?.path || "").trim();
  const filename = path.basename(
    String(fileOrDocument?.filename || storedPath).trim(),
  );
  if (!filename) return "";

  const candidates = [
    storedPath ? path.join(process.cwd(), storedPath) : "",
    path.join(process.cwd(), "uploads", "student-verification", filename),
    path.join(
      __dirname,
      "..",
      "..",
      "uploads",
      "student-verification",
      filename,
    ),
  ].filter(Boolean);

  return candidates.find((candidate) => fs.existsSync(candidate)) || "";
};

module.exports = studentVerificationUpload;
module.exports.verificationFields = verificationFields;
module.exports.toVerificationDocument = toVerificationDocument;
module.exports.removeVerificationFile = removeVerificationFile;
module.exports.resolveVerificationFilePath = resolveVerificationFilePath;
module.exports.MAX_VERIFICATION_FILES = MAX_VERIFICATION_FILES;
module.exports.MAX_VERIFICATION_FILE_SIZE = MAX_VERIFICATION_FILE_SIZE;
module.exports.allowedFileTypes = allowedFileTypes;
