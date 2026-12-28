const cloudinary = require("cloudinary").v2;

let configuredKey = "";

const isCloudinaryConfigured = () => {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
      process.env.CLOUDINARY_API_KEY?.trim() &&
      process.env.CLOUDINARY_API_SECRET?.trim()
  );
};

const getCloudinary = () => {
  if (!isCloudinaryConfigured()) {
    return null;
  }

  const currentKey = `${process.env.CLOUDINARY_CLOUD_NAME}:${process.env.CLOUDINARY_API_KEY}`;
  if (configuredKey !== currentKey) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
      api_key: process.env.CLOUDINARY_API_KEY.trim(),
      api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
      secure: true,
    });
    configuredKey = currentKey;
  }

  return cloudinary;
};

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  getCloudinary,
};
