const express = require("express");
const {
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
} = require("../controllers/conversationController");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.post("/direct", createDirectConversation);
router.post("/group", createGroupConversation);
router.post("/community", getOrCreateCommunity);
router.get("/", getMyConversations);
router.get("/:conversationId", getConversationById);
router.put("/:conversationId/archive", toggleArchiveConversation);
router.put("/:conversationId", updateGroupSettings);
router.delete("/:conversationId", deleteConversation);
router.delete("/:conversationId/messages", clearConversationMessages);
router.post("/:conversationId/clear", clearConversationMessages);
router.post("/:conversationId/members", addGroupMembers);
router.delete("/:conversationId/members/:userId", removeGroupMember);
router.put("/:conversationId/admins", toggleAdminRole);

module.exports = router;