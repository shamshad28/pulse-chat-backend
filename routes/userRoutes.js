const express = require("express");
const {
  searchUsers,
  getUsers,
  getMe,
  updateProfile,
  getUserById,
  getAccountSecurity,
  updateSecuritySettings,
  updateTwoStepVerification,
  exportAccountInfo,
  changePassword,
  deleteAccount,
  getPrivacySettings,
  updatePrivacySettings,
  blockUser,
  unblockUser,
} = require("../controllers/userController");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

// Account Settings & Security APIs (must stay above /:userId)
router.get("/account/security", getAccountSecurity);
router.put("/account/security", updateSecuritySettings);
router.post("/account/two-step", updateTwoStepVerification);
router.get("/account/export", exportAccountInfo);
router.put("/account/password", changePassword);
router.delete("/account", deleteAccount);

// Privacy Settings & Blocked Contacts APIs (must stay above /:userId)
router.get("/privacy", getPrivacySettings);
router.put("/privacy", updatePrivacySettings);
router.post("/privacy/block/:userId", blockUser);
router.delete("/privacy/block/:userId", unblockUser);

router.get("/me", getMe);
router.get("/search", searchUsers);
router.get("/", getUsers);
router.put("/profile", updateProfile);
router.get("/:userId", getUserById);

module.exports = router;
