const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getCloudinary, isCloudinaryConfigured } = require("../config/cloudinary");

const uploadsDir = process.env.VERCEL
  ? "/tmp/uploads"
  : path.join(__dirname, "../uploads");

try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch (err) {
  console.warn("Notice: Local uploads folder creation:", err.message);
}

const getFileType = (mimeType = "") => {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "document";
};

const uploadFile = async (file, req) => {
  const mimeType = (file.mimetype || "").toLowerCase();
  const fileType = getFileType(mimeType);

  // Sanitize original filename to prevent path traversal
  const rawOriginal = path.basename(file.originalname || "attachment");
  const ext = path.extname(rawOriginal).toLowerCase();
  const rawBase = path.basename(rawOriginal, ext);
  const sanitizedBase = rawBase.replace(/[^a-zA-Z0-9_\-\.]/g, "_").slice(0, 80) || "file";
  const sanitizedOriginalName = `${sanitizedBase}${ext}`;

  const cloudinary = getCloudinary();
  if (cloudinary) {
    try {
      // Cloudinary supports images as "image", videos & audio as "video" (streaming),
      // and PDFs/docs/text as "raw" (preserving extension in public_id so downloads keep type).
      const resourceType =
        fileType === "image"
          ? "image"
          : fileType === "video" || fileType === "audio"
          ? "video"
          : "raw";

      const uniqueId = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}-${sanitizedBase}`;
      const publicId = resourceType === "raw" ? `${uniqueId}${ext}` : uniqueId;

      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: resourceType,
            folder: "pulsechat_media",
            public_id: publicId,
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(file.buffer);
      });

      return {
        url: uploadResult.secure_url,
        publicId: uploadResult.public_id,
        fileName: sanitizedOriginalName,
        mimeType: file.mimetype,
        size: file.size,
        type: fileType,
        storage: "cloudinary",
      };
    } catch (err) {
      console.warn("Cloudinary upload failed, falling back to local storage:", err.message);
    }
  }

  // Local storage fallback with cryptographically secure random name and path containment
  const uniqueName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
  const filePath = path.join(uploadsDir, uniqueName);

  // Path containment verification
  const resolvedPath = path.resolve(filePath);
  const resolvedUploadsDir = path.resolve(uploadsDir);
  if (!resolvedPath.startsWith(resolvedUploadsDir)) {
    throw new Error("Invalid file destination path");
  }

  fs.writeFileSync(filePath, file.buffer);

  const backendBase =
    process.env.BACKEND_URL ||
    `${req.protocol || "http"}://${req.get("host") || "localhost:5000"}`;
  const fileUrl = `${backendBase}/uploads/${uniqueName}`;

  return {
    url: fileUrl,
    publicId: uniqueName,
    fileName: sanitizedOriginalName,
    mimeType: file.mimetype,
    size: file.size,
    type: fileType,
    storage: "local",
  };
};

module.exports = {
  uploadFile,
  getFileType,
  isCloudinaryConfigured,
  uploadsDir,
};
