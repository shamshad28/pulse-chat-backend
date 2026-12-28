const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const User = require("../models/User");
const Message = require("../models/Message");

// Create or find a direct conversation
const createDirectConversation = async (req, res) => {
  try {
    const { userId } = req.body;

    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Valid userId is required",
      });
    }

    if (req.user._id.toString() === userId.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot create a conversation with yourself",
      });
    }

    const otherUser = await User.findById(userId);
    if (!otherUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Check if conversation already exists
    const existingConversation = await Conversation.findOne({
      type: "direct",
      members: {
        $all: [req.user._id, userId],
        $size: 2,
      },
    })
      .populate("members", "name username avatar status lastSeen")
      .populate("lastMessage");

    if (existingConversation) {
      return res.status(200).json({
        success: true,
        message: "Conversation already exists",
        conversation: existingConversation,
      });
    }

    // Create new conversation
    const conversation = await Conversation.create({
      type: "direct",
      members: [req.user._id, userId],
      createdBy: req.user._id,
    });

    const populatedConversation = await Conversation.findById(conversation._id)
      .populate("members", "name username avatar status lastSeen")
      .populate("createdBy", "name username avatar");

    const io = req.app.get("io");
    if (io) {
      io.to(`user:${userId}`).emit("conversation:new", populatedConversation);
    }

    res.status(201).json({
      success: true,
      message: "Conversation created successfully",
      conversation: populatedConversation,
    });
  } catch (error) {
    console.error("Create conversation error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// Create a group conversation
const createGroupConversation = async (req, res) => {
  try {
    const { name, members = [], avatar = "" } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Group name is required",
      });
    }

    const trimmedName = name.trim().slice(0, 50);

    const validMembers = Array.isArray(members)
      ? members.filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [];

    const memberSet = new Set(validMembers.map((id) => id.toString()));
    memberSet.add(req.user._id.toString());

    if (memberSet.size < 2) {
      return res.status(400).json({
        success: false,
        message: "A group must have at least 2 members",
      });
    }

    const group = await Conversation.create({
      type: "group",
      name: trimmedName,
      avatar: typeof avatar === "string" ? avatar.trim().slice(0, 2000) : "",
      members: Array.from(memberSet),
      admins: [req.user._id],
      createdBy: req.user._id,
    });

    const populatedGroup = await Conversation.findById(group._id)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar");

    const io = req.app.get("io");
    if (io) {
      memberSet.forEach((memberId) => {
        io.to(`user:${memberId}`).emit("conversation:new", populatedGroup);
      });
    }

    res.status(201).json({
      success: true,
      message: "Group created successfully",
      conversation: populatedGroup,
    });
  } catch (error) {
    console.error("Create group error:", error);
    res.status(500).json({
      success: false,
      message: "Server error creating group",
    });
  }
};

// Get all conversations of logged-in user
const getMyConversations = async (req, res) => {
  try {
    const conversations = await Conversation.find({
      members: req.user._id,
    })
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar")
      .populate({
        path: "lastMessage",
        populate: {
          path: "sender",
          select: "name username avatar",
        },
      })
      .sort({ updatedAt: -1 });

    const conversationIds = conversations.map((c) => c._id);

    // Calculate actual unread message count for current user
    const unreadAgg = await Message.aggregate([
      {
        $match: {
          conversation: { $in: conversationIds },
          sender: { $ne: req.user._id },
          readBy: { $ne: req.user._id },
        },
      },
      {
        $group: {
          _id: "$conversation",
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadMap = {};
    unreadAgg.forEach((item) => {
      unreadMap[item._id.toString()] = item.count;
    });

    const currentUserId = req.user._id.toString();
    const conversationsWithUnread = conversations.map((c) => {
      const obj = c.toObject();
      obj.unreadCount = unreadMap[c._id.toString()] || 0;
      obj.isArchived = (obj.archivedBy || []).some(
        (id) => id?.toString() === currentUserId
      );
      return obj;
    });

    res.status(200).json({
      success: true,
      count: conversationsWithUnread.length,
      conversations: conversationsWithUnread,
    });
  } catch (error) {
    console.error("Get conversations error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// Get one conversation (Authorization: member only)
const getConversationById = async (req, res) => {
  try {
    const { conversationId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID format",
      });
    }

    const conversation = await Conversation.findById(conversationId)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar")
      .populate({
        path: "lastMessage",
        populate: {
          path: "sender",
          select: "name username avatar",
        },
      });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    const isMember = conversation.members.some(
      (member) => member._id.toString() === req.user._id.toString()
    );

    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: "You are not a member of this conversation",
      });
    }

    res.status(200).json({
      success: true,
      conversation,
    });
  } catch (error) {
    console.error("Get conversation error:", error);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// Add members to group (Admin only)
const addGroupMembers = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { members = [] } = req.body;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.type !== "group") {
      return res.status(404).json({
        success: false,
        message: "Group conversation not found",
      });
    }

    const isAdmin = conversation.admins.some(
      (adminId) => adminId.toString() === req.user._id.toString()
    );

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only group admins can add members",
      });
    }

    const validNewMembers = Array.isArray(members)
      ? members.filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [];

    const currentMemberIds = new Set(
      conversation.members.map((m) => m.toString())
    );
    const newMembers = validNewMembers.filter(
      (id) => !currentMemberIds.has(id.toString())
    );

    if (newMembers.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Selected users are already members of this group or invalid",
      });
    }

    conversation.members.push(...newMembers);
    await conversation.save();

    const updatedGroup = await Conversation.findById(conversationId)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar")
      .populate({
        path: "lastMessage",
        populate: { path: "sender", select: "name username avatar" },
      });

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversationId}`).emit("group:updated", updatedGroup);
      newMembers.forEach((memberId) => {
        io.to(`user:${memberId}`).emit("conversation:new", updatedGroup);
      });
    }

    res.status(200).json({
      success: true,
      message: "Members added successfully",
      conversation: updatedGroup,
    });
  } catch (error) {
    console.error("Add group members error:", error);
    res.status(500).json({
      success: false,
      message: "Server error adding members",
    });
  }
};

// Remove member from group (Admin can remove anyone, or user can leave)
const removeGroupMember = async (req, res) => {
  try {
    const { conversationId, userId } = req.params;

    if (
      !mongoose.Types.ObjectId.isValid(conversationId) ||
      !mongoose.Types.ObjectId.isValid(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid ID format",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.type !== "group") {
      return res.status(404).json({
        success: false,
        message: "Group conversation not found",
      });
    }

    const isSelf = req.user._id.toString() === userId.toString();
    const isAdmin = conversation.admins.some(
      (adminId) => adminId.toString() === req.user._id.toString()
    );

    if (!isSelf && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only group admins can remove other members",
      });
    }

    // Filter out member
    conversation.members = conversation.members.filter(
      (m) => m.toString() !== userId.toString()
    );
    conversation.admins = conversation.admins.filter(
      (a) => a.toString() !== userId.toString()
    );

    // If no admins remain and there are still members, make the first member admin
    if (conversation.admins.length === 0 && conversation.members.length > 0) {
      conversation.admins.push(conversation.members[0]);
    }

    await conversation.save();

    const updatedGroup = await Conversation.findById(conversationId)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar")
      .populate({
        path: "lastMessage",
        populate: { path: "sender", select: "name username avatar" },
      });

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversationId}`).emit("group:updated", updatedGroup);
      io.to(`user:${userId}`).emit("group:removed", { conversationId });
    }

    res.status(200).json({
      success: true,
      message: isSelf ? "Left group successfully" : "Member removed successfully",
      conversation: updatedGroup,
    });
  } catch (error) {
    console.error("Remove group member error:", error);
    res.status(500).json({
      success: false,
      message: "Server error removing member",
    });
  }
};

// Promote / Demote admin (Admin only)
const toggleAdminRole = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { userId, role } = req.body;

    if (
      !mongoose.Types.ObjectId.isValid(conversationId) ||
      !mongoose.Types.ObjectId.isValid(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid ID format",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.type !== "group") {
      return res.status(404).json({
        success: false,
        message: "Group conversation not found",
      });
    }

    const isRequesterAdmin = conversation.admins.some(
      (adminId) => adminId.toString() === req.user._id.toString()
    );

    if (!isRequesterAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only group admins can assign admin permissions",
      });
    }

    const isTargetMember = conversation.members.some(
      (m) => m.toString() === userId.toString()
    );

    if (!isTargetMember) {
      return res.status(400).json({
        success: false,
        message: "User is not a member of this group",
      });
    }

    if (role === "admin") {
      if (!conversation.admins.some((a) => a.toString() === userId.toString())) {
        conversation.admins.push(userId);
      }
    } else {
      if (
        conversation.admins.length === 1 &&
        conversation.admins[0].toString() === userId.toString()
      ) {
        return res.status(400).json({
          success: false,
          message: "Group must have at least one admin",
        });
      }
      conversation.admins = conversation.admins.filter(
        (a) => a.toString() !== userId.toString()
      );
    }

    await conversation.save();

    const updatedGroup = await Conversation.findById(conversationId)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar");

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversationId}`).emit("group:updated", updatedGroup);
    }

    res.status(200).json({
      success: true,
      message: "Admin role updated successfully",
      conversation: updatedGroup,
    });
  } catch (error) {
    console.error("Toggle admin role error:", error);
    res.status(500).json({
      success: false,
      message: "Server error updating admin role",
    });
  }
};

// Update group settings (Admin only)
const updateGroupSettings = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { name, avatar } = req.body;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation || conversation.type !== "group") {
      return res.status(404).json({
        success: false,
        message: "Group conversation not found",
      });
    }

    const isAdmin = conversation.admins.some(
      (adminId) => adminId.toString() === req.user._id.toString()
    );

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only group admins can update group settings",
      });
    }

    if (typeof name === "string" && name.trim()) {
      conversation.name = name.trim().slice(0, 50);
    }
    if (typeof avatar === "string") {
      conversation.avatar = avatar.trim().slice(0, 2000);
    }

    await conversation.save();

    const updatedGroup = await Conversation.findById(conversationId)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar");

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversationId}`).emit("group:updated", updatedGroup);
    }

    res.status(200).json({
      success: true,
      message: "Group updated successfully",
      conversation: updatedGroup,
    });
  } catch (error) {
    console.error("Update group settings error:", error);
    res.status(500).json({
      success: false,
      message: "Server error updating group settings",
    });
  }
};

// Delete conversation (Enforces admin authorization for groups)
const deleteConversation = async (req, res) => {
  try {
    const { conversationId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    const isMember = conversation.members.some(
      (m) => m.toString() === req.user._id.toString()
    );
    const isPlatformAdmin = req.user.role === "admin";

    if (!isMember && !isPlatformAdmin) {
      return res.status(403).json({
        success: false,
        message: "You are not a member of this conversation",
      });
    }

    // For groups: only group admins or platform admin can delete the entire group
    if (conversation.type === "group") {
      const isGroupAdmin = conversation.admins.some(
        (a) => a.toString() === req.user._id.toString()
      );
      if (!isGroupAdmin && !isPlatformAdmin) {
        return res.status(403).json({
          success: false,
          message: "Only group admins can delete a group conversation",
        });
      }
    }

    const memberIds = [...conversation.members];

    // Delete all messages in the conversation
    await Message.deleteMany({ conversation: conversationId });

    // Delete the conversation document
    await Conversation.findByIdAndDelete(conversationId);

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversationId}`).emit("conversation:deleted", {
        conversationId,
      });
      memberIds.forEach((mId) => {
        io.to(`user:${mId.toString()}`).emit("conversation:deleted", {
          conversationId,
        });
      });
    }

    res.status(200).json({
      success: true,
      message: "Conversation and all messages deleted successfully",
      conversationId,
    });
  } catch (error) {
    console.error("Delete conversation error:", error);
    res.status(500).json({
      success: false,
      message: "Server error deleting conversation",
    });
  }
};

// Clear all messages in conversation
const clearConversationMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    const isMember = conversation.members.some(
      (m) => m.toString() === req.user._id.toString()
    );
    const isPlatformAdmin = req.user.role === "admin";

    if (!isMember && !isPlatformAdmin) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to clear this conversation",
      });
    }

    // In groups, only admins can clear conversation for all
    if (conversation.type === "group") {
      const isGroupAdmin = conversation.admins.some(
        (a) => a.toString() === req.user._id.toString()
      );
      if (!isGroupAdmin && !isPlatformAdmin) {
        return res.status(403).json({
          success: false,
          message: "Only group admins can clear group messages",
        });
      }
    }

    await Message.deleteMany({ conversation: conversationId });
    conversation.lastMessage = null;
    await conversation.save();

    const io = req.app.get("io");
    if (io) {
      io.to(`conversation:${conversationId}`).emit("conversation:cleared", {
        conversationId,
      });
    }

    res.status(200).json({
      success: true,
      message: "Chat messages cleared successfully",
      conversationId,
    });
  } catch (error) {
    console.error("Clear chat error:", error);
    res.status(500).json({
      success: false,
      message: "Server error clearing chat",
    });
  }
};

// Get or create a community conversation (e.g. Nexcore Tech Community)
const getOrCreateCommunity = async (req, res) => {
  try {
    const { name = "Nexcore Tech Community", subgroup = "" } = req.body;
    const targetName = subgroup ? `${name} - ${subgroup}` : name;

    // 1. Look for existing conversation by exact target name that current user is already in
    let conversation = await Conversation.findOne({
      name: { $regex: new RegExp(`^${targetName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
      members: req.user._id,
    })
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar")
      .populate({
        path: "lastMessage",
        populate: { path: "sender", select: "name username avatar" },
      });

    if (conversation) {
      return res.status(200).json({
        success: true,
        conversation,
      });
    }

    // 2. Also check if any Nexcore group exists where user is already a member
    if (!subgroup) {
      const anyNexcore = await Conversation.findOne({
        name: { $regex: /nexcore/i },
        members: req.user._id,
      })
        .populate("members", "name username avatar status lastSeen")
        .populate("admins", "name username avatar")
        .populate("createdBy", "name username avatar")
        .populate({
          path: "lastMessage",
          populate: { path: "sender", select: "name username avatar" },
        });

      if (anyNexcore) {
        return res.status(200).json({
          success: true,
          conversation: anyNexcore,
        });
      }
    }

    // 3. Look for existing group conversation with that target name created by anyone
    conversation = await Conversation.findOne({
      name: { $regex: new RegExp(`^${targetName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
      type: "group",
    });

    if (conversation) {
      const isMember = conversation.members.some(
        (m) => m.toString() === req.user._id.toString()
      );
      if (!isMember) {
        conversation.members.push(req.user._id);
        await conversation.save();
      }

      const populated = await Conversation.findById(conversation._id)
        .populate("members", "name username avatar status lastSeen")
        .populate("admins", "name username avatar")
        .populate("createdBy", "name username avatar")
        .populate({
          path: "lastMessage",
          populate: { path: "sender", select: "name username avatar" },
        });

      return res.status(200).json({
        success: true,
        conversation: populated,
      });
    }

    // 4. Create new community group with current user and other available users
    const otherUsers = await User.find({ _id: { $ne: req.user._id } }).limit(5);
    const memberIds = [req.user._id, ...otherUsers.map((u) => u._id)];

    const newGroup = await Conversation.create({
      type: "group",
      name: targetName,
      members: memberIds,
      admins: [req.user._id],
      createdBy: req.user._id,
    });

    const welcomeMsg = await Message.create({
      conversation: newGroup._id,
      sender: req.user._id,
      content: `👋 Welcome to ${targetName}! This is the official community space for announcements and discussions.`,
      type: "text",
    });

    newGroup.lastMessage = welcomeMsg._id;
    await newGroup.save();

    const populatedGroup = await Conversation.findById(newGroup._id)
      .populate("members", "name username avatar status lastSeen")
      .populate("admins", "name username avatar")
      .populate("createdBy", "name username avatar")
      .populate({
        path: "lastMessage",
        populate: { path: "sender", select: "name username avatar" },
      });

    const io = req.app.get("io");
    if (io) {
      memberIds.forEach((mId) => {
        io.to(`user:${mId}`).emit("conversation:new", populatedGroup);
      });
    }

    return res.status(201).json({
      success: true,
      message: "Community conversation created",
      conversation: populatedGroup,
    });
  } catch (error) {
    console.error("Get or create community error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// Archive / Unarchive a conversation for the logged-in user
const toggleArchiveConversation = async (req, res) => {
  try {
    const { conversationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid conversation ID format",
      });
    }

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
    }

    const userId = req.user._id;
    const isMember = conversation.members.some(
      (m) => m.toString() === userId.toString()
    );
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to archive this conversation",
      });
    }

    const currentlyArchived = (conversation.archivedBy || []).some(
      (id) => id.toString() === userId.toString()
    );

    const updated = await Conversation.findByIdAndUpdate(
      conversationId,
      currentlyArchived
        ? { $pull: { archivedBy: userId } }
        : { $addToSet: { archivedBy: userId } },
      { new: true }
    ).select("_id archivedBy");

    const isArchived = (updated.archivedBy || []).some(
      (id) => id.toString() === userId.toString()
    );

    return res.status(200).json({
      success: true,
      conversationId: updated._id,
      isArchived,
      message: isArchived ? "Chat archived" : "Chat unarchived",
    });
  } catch (error) {
    console.error("Toggle archive error:", error);
    return res.status(500).json({
      success: false,
      message: "Server error updating archive state",
    });
  }
};

module.exports = {
  createDirectConversation,
  createGroupConversation,
  getMyConversations,
  getConversationById,
  addGroupMembers,
  removeGroupMember,
  toggleAdminRole,
  updateGroupSettings,
  deleteConversation,
  clearConversationMessages,
  getOrCreateCommunity,
  toggleArchiveConversation,
};