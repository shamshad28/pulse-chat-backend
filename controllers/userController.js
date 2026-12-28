const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");

// Helper to escape RegExp special characters to prevent ReDoS
const escapeRegExp = (string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

// Helper to validate safe avatar URLs
const isSafeAvatarUrl = (url) => {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (trimmed.startsWith("/uploads/")) return true;
  if (trimmed.startsWith("data:image/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

// Search users by name or username (excl. email to prevent PII harvesting)
const searchUsers = async (req, res) => {
  try {
    const { q } = req.query;
    const rawQuery = typeof q === "string" ? q.trim() : "";

    if (!rawQuery) {
      return res.status(200).json({
        success: true,
        users: [],
      });
    }

    // Limit search term length to prevent ReDoS
    const sanitizedQuery = escapeRegExp(rawQuery.slice(0, 40));

    const filter = {
      _id: { $ne: req.user._id },
      $or: [
        { name: { $regex: sanitizedQuery, $options: "i" } },
        { username: { $regex: sanitizedQuery, $options: "i" } },
      ],
    };

    // Note: 'email' is deliberately excluded to protect private user data
    const users = await User.find(filter)
      .select("name username avatar status lastSeen")
      .limit(20)
      .sort({ name: 1 });

    res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Search users error:", error);
    res.status(500).json({
      success: false,
      message: "Server error searching users",
    });
  }
};

// Get contacts (email is excluded to protect private user data)
const getUsers = async (req, res) => {
  try {
    const users = await User.find({ _id: { $ne: req.user._id } })
      .select("name username avatar status lastSeen")
      .limit(50)
      .sort({ status: -1, updatedAt: -1 });

    res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Get users error:", error);
    res.status(500).json({
      success: false,
      message: "Server error fetching users",
    });
  }
};

// Get current logged-in user profile (includes private data like email)
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select(
      "name username email avatar status lastSeen createdAt"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    console.error("GetMe error:", error);
    res.status(500).json({
      success: false,
      message: "Server error fetching profile",
    });
  }
};

// Update user profile
const updateProfile = async (req, res) => {
  try {
    const { name, avatar } = req.body;
    const updateData = {};

    if (typeof name === "string") {
      const trimmedName = name.trim();
      if (trimmedName.length < 2 || trimmedName.length > 50) {
        return res.status(400).json({
          success: false,
          message: "Name must be between 2 and 50 characters",
        });
      }
      updateData.name = trimmedName;
    }

    if (typeof avatar === "string") {
      const trimmedAvatar = avatar.trim();
      if (trimmedAvatar && !isSafeAvatarUrl(trimmedAvatar)) {
        return res.status(400).json({
          success: false,
          message: "Avatar must be a valid HTTP/HTTPS URL, uploaded file, or image data URL",
        });
      }
      if (trimmedAvatar.length > 2000) {
        return res.status(400).json({
          success: false,
          message: "Avatar URL is too long",
        });
      }
      updateData.avatar = trimmedAvatar;
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updateData },
      { new: true, runValidators: true }
    ).select("name username email avatar status lastSeen");

    res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    console.error("Update profile error:", error);
    res.status(500).json({
      success: false,
      message: "Server error updating profile",
    });
  }
};

// Get user by id (authorization: email only returned if self)
const getUserById = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID format",
      });
    }

    const isSelf = req.user._id.toString() === userId.toString();

    // Select email only if the user is fetching their own profile
    const selectFields = isSelf
      ? "name username email avatar status lastSeen"
      : "name username avatar status lastSeen";

    const user = await User.findById(userId).select(selectFields);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    console.error("Get user error:", error);
    res.status(500).json({
      success: false,
      message: "Server error fetching user",
    });
  }
};

// Get Account Security settings from DB
const getAccountSecurity = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select(
      "name username email createdAt securityNotifications twoStepEnabled status lastSeen"
    );
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    res.status(200).json({
      success: true,
      account: {
        name: user.name,
        username: user.username,
        email: user.email,
        createdAt: user.createdAt,
        securityNotifications: user.securityNotifications !== false,
        twoStepEnabled: Boolean(user.twoStepEnabled),
      },
    });
  } catch (error) {
    console.error("Get account security error:", error);
    res.status(500).json({ success: false, message: "Failed to load account settings" });
  }
};

// Update Security Notifications toggle in DB
const updateSecuritySettings = async (req, res) => {
  try {
    const { securityNotifications } = req.body;
    if (typeof securityNotifications !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "securityNotifications must be a boolean",
      });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { securityNotifications } },
      { new: true }
    ).select("securityNotifications twoStepEnabled");

    res.status(200).json({
      success: true,
      securityNotifications: user.securityNotifications,
      twoStepEnabled: Boolean(user.twoStepEnabled),
    });
  } catch (error) {
    console.error("Update security settings error:", error);
    res.status(500).json({ success: false, message: "Failed to update security settings" });
  }
};

// Enable / Change / Disable Two-Step Verification 6-digit PIN
const updateTwoStepVerification = async (req, res) => {
  try {
    const { action, pin, currentPin } = req.body;
    if (!["enable", "change", "disable"].includes(action)) {
      return res.status(400).json({ success: false, message: "Invalid action" });
    }

    const user = await User.findById(req.user._id).select("+twoStepPinHash twoStepEnabled");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const pinRegex = /^\d{6}$/;

    if (action === "enable") {
      if (user.twoStepEnabled && user.twoStepPinHash) {
        return res.status(400).json({
          success: false,
          message: "Two-step verification is already enabled.",
        });
      }
      if (typeof pin !== "string" || !pinRegex.test(pin)) {
        return res.status(400).json({
          success: false,
          message: "PIN must be exactly 6 digits.",
        });
      }
      user.twoStepPinHash = await bcrypt.hash(pin, 10);
      user.twoStepEnabled = true;
      await user.save();
      return res.status(200).json({
        success: true,
        twoStepEnabled: true,
        message: "Two-step verification enabled.",
      });
    }

    // For change or disable, verify current PIN if one exists
    if (user.twoStepPinHash) {
      if (typeof currentPin !== "string" || !currentPin) {
        return res.status(400).json({
          success: false,
          message: "Please enter your current 6-digit PIN.",
        });
      }
      const match = await bcrypt.compare(currentPin, user.twoStepPinHash);
      if (!match) {
        return res.status(401).json({
          success: false,
          message: "Current PIN is incorrect.",
        });
      }
    }

    if (action === "change") {
      if (typeof pin !== "string" || !pinRegex.test(pin)) {
        return res.status(400).json({
          success: false,
          message: "New PIN must be exactly 6 digits.",
        });
      }
      user.twoStepPinHash = await bcrypt.hash(pin, 10);
      user.twoStepEnabled = true;
      await user.save();
      return res.status(200).json({
        success: true,
        twoStepEnabled: true,
        message: "Two-step verification PIN updated.",
      });
    }

    // action === "disable"
    user.twoStepPinHash = null;
    user.twoStepEnabled = false;
    await user.save();
    return res.status(200).json({
      success: true,
      twoStepEnabled: false,
      message: "Two-step verification disabled.",
    });
  } catch (error) {
    console.error("Two-step verification error:", error);
    res.status(500).json({ success: false, message: "Failed to update two-step verification" });
  }
};

// Export verified account information report (safe fields only — no password/PIN hashes)
const exportAccountInfo = async (req, res) => {
  try {
    const userId = req.user._id;
    const [user, totalConversations, groupConversations, messagesSent] = await Promise.all([
      User.findById(userId).select(
        "name username email avatar status lastSeen createdAt updatedAt securityNotifications twoStepEnabled"
      ),
      Conversation.countDocuments({ members: userId }),
      Conversation.countDocuments({ members: userId, type: "group" }),
      Message.countDocuments({ sender: userId }),
    ]);

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const report = {
      generatedAt: new Date().toISOString(),
      service: "PulseChat",
      profile: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        avatar: user.avatar || null,
        status: user.status,
        joinedAt: user.createdAt,
        lastUpdatedAt: user.updatedAt,
      },
      security: {
        securityNotifications: user.securityNotifications !== false,
        twoStepVerificationEnabled: Boolean(user.twoStepEnabled),
      },
      activitySummary: {
        totalConversations,
        groupConversations,
        directConversations: Math.max(0, totalConversations - groupConversations),
        messagesSent,
      },
    };

    res.status(200).json({
      success: true,
      report,
    });
  } catch (error) {
    console.error("Export account info error:", error);
    res.status(500).json({ success: false, message: "Failed to generate account report" });
  }
};

// Change Account Password
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      return res.status(400).json({
        success: false,
        message: "Current and new passwords are required.",
      });
    }

    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        message: "New password must be between 6 and 128 characters.",
      });
    }

    const user = await User.findById(req.user._id).select("+password");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    res.status(200).json({
      success: true,
      message: "Password updated successfully.",
    });
  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ success: false, message: "Failed to change password" });
  }
};

// Permanently Delete Account (requires password confirmation)
const deleteAccount = async (req, res) => {
  try {
    const { password } = req.body;
    if (typeof password !== "string" || !password) {
      return res.status(400).json({
        success: false,
        message: "Please enter your password to confirm account deletion.",
      });
    }

    const user = await User.findById(req.user._id).select("+password");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Password is incorrect.",
      });
    }

    const userId = user._id;
    await Promise.all([
      Message.deleteMany({ sender: userId }),
      Conversation.updateMany(
        { members: userId },
        { $pull: { members: userId, admins: userId } }
      ),
    ]);
    // Remove any now-empty conversations
    await Conversation.deleteMany({ members: { $size: 0 } });
    await User.deleteOne({ _id: userId });

    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    });

    res.status(200).json({
      success: true,
      message: "Account permanently deleted.",
    });
  } catch (error) {
    console.error("Delete account error:", error);
    res.status(500).json({ success: false, message: "Failed to delete account" });
  }
};

const DEFAULT_PRIVACY = {
  readReceipts: true,
  lastSeen: "Everyone",
  profilePhoto: "Everyone",
  about: "Everyone",
  groups: "Everyone",
  defaultTimer: "Off",
  silenceUnknownCallers: false,
  appLockEnabled: false,
};

// Get Privacy settings + blocked contacts list from DB
const getPrivacySettings = async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select("privacy blockedUsers")
      .populate("blockedUsers", "name username avatar");

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({
      success: true,
      privacy: { ...DEFAULT_PRIVACY, ...(user.privacy?.toObject?.() || user.privacy || {}) },
      blockedUsers: user.blockedUsers || [],
    });
  } catch (error) {
    console.error("Get privacy settings error:", error);
    res.status(500).json({ success: false, message: "Failed to load privacy settings" });
  }
};

// Update Privacy settings in DB
const updatePrivacySettings = async (req, res) => {
  try {
    const body = req.body || {};
    const update = {};
    const visibilityOpts = ["Everyone", "My contacts", "Nobody"];
    const groupOpts = ["Everyone", "My contacts"];
    const timerOpts = ["Off", "24 hours", "7 days", "90 days"];

    if (typeof body.readReceipts === "boolean") update["privacy.readReceipts"] = body.readReceipts;
    if (visibilityOpts.includes(body.lastSeen)) update["privacy.lastSeen"] = body.lastSeen;
    if (visibilityOpts.includes(body.profilePhoto)) update["privacy.profilePhoto"] = body.profilePhoto;
    if (visibilityOpts.includes(body.about)) update["privacy.about"] = body.about;
    if (groupOpts.includes(body.groups)) update["privacy.groups"] = body.groups;
    if (timerOpts.includes(body.defaultTimer)) update["privacy.defaultTimer"] = body.defaultTimer;
    if (typeof body.silenceUnknownCallers === "boolean") {
      update["privacy.silenceUnknownCallers"] = body.silenceUnknownCallers;
    }
    if (typeof body.appLockEnabled === "boolean") {
      update["privacy.appLockEnabled"] = body.appLockEnabled;
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid privacy settings provided.",
      });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: update },
      { new: true }
    ).select("privacy");

    res.status(200).json({
      success: true,
      privacy: { ...DEFAULT_PRIVACY, ...(user.privacy?.toObject?.() || user.privacy || {}) },
    });
  } catch (error) {
    console.error("Update privacy settings error:", error);
    res.status(500).json({ success: false, message: "Failed to update privacy settings" });
  }
};

// Block a user
const blockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }
    if (userId.toString() === req.user._id.toString()) {
      return res.status(400).json({ success: false, message: "You cannot block yourself" });
    }

    const target = await User.findById(userId).select("_id name username avatar");
    if (!target) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { blockedUsers: target._id } },
      { new: true }
    )
      .select("blockedUsers")
      .populate("blockedUsers", "name username avatar");

    res.status(200).json({
      success: true,
      message: `${target.name} has been blocked.`,
      blockedUsers: user.blockedUsers || [],
    });
  } catch (error) {
    console.error("Block user error:", error);
    res.status(500).json({ success: false, message: "Failed to block user" });
  }
};

// Unblock a user
const unblockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: "Invalid user ID" });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $pull: { blockedUsers: userId } },
      { new: true }
    )
      .select("blockedUsers")
      .populate("blockedUsers", "name username avatar");

    res.status(200).json({
      success: true,
      message: "Contact unblocked.",
      blockedUsers: user.blockedUsers || [],
    });
  } catch (error) {
    console.error("Unblock user error:", error);
    res.status(500).json({ success: false, message: "Failed to unblock user" });
  }
};

module.exports = {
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
};
