const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },

    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 30,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },

    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false,
    },

    avatar: {
      type: String,
      default: "",
    },

    status: {
      type: String,
      enum: ["online", "offline"],
      default: "offline",
    },

    lastSeen: {
      type: Date,
      default: null,
    },

    securityNotifications: {
      type: Boolean,
      default: true,
    },

    twoStepEnabled: {
      type: Boolean,
      default: false,
    },

    twoStepPinHash: {
      type: String,
      default: null,
      select: false,
    },

    privacy: {
      readReceipts: { type: Boolean, default: true },
      lastSeen: {
        type: String,
        enum: ["Everyone", "My contacts", "Nobody"],
        default: "Everyone",
      },
      profilePhoto: {
        type: String,
        enum: ["Everyone", "My contacts", "Nobody"],
        default: "Everyone",
      },
      about: {
        type: String,
        enum: ["Everyone", "My contacts", "Nobody"],
        default: "Everyone",
      },
      groups: {
        type: String,
        enum: ["Everyone", "My contacts"],
        default: "Everyone",
      },
      defaultTimer: {
        type: String,
        enum: ["Off", "24 hours", "7 days", "90 days"],
        default: "Off",
      },
      silenceUnknownCallers: { type: Boolean, default: false },
      appLockEnabled: { type: Boolean, default: false },
    },

    blockedUsers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("User", userSchema);