import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import requireAdmin from "#middleware/require-admin.js";
import UsersCtl from "./controller.js";

const router = express.Router();

// Static paths first so "/me" is not captured by "/:user_id".
router.get("/me", authMiddleware, UsersCtl.getMe);
router.put("/change-password", authMiddleware, UsersCtl.changePassword);

router.post("/", authMiddleware, requireAdmin, UsersCtl.create);
router.get("/", authMiddleware, requireAdmin, UsersCtl.getAll);
router.get("/:user_id", authMiddleware, requireAdmin, UsersCtl.getById);
router.put("/:user_id", authMiddleware, requireAdmin, UsersCtl.update);
router.delete("/:user_id", authMiddleware, requireAdmin, UsersCtl.delete);

export default router;
