import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import requireAdmin from "#middleware/require-admin.js";
import DataLayersCtl from "./controller.js";

const router = express.Router();

// Admin-only. The FastAPI service exposed these without authentication and outside /v1.
router.post("/sync", authMiddleware, requireAdmin, DataLayersCtl.sync);
router.get("/files", authMiddleware, requireAdmin, DataLayersCtl.listFiles);
router.delete("/purge", authMiddleware, requireAdmin, DataLayersCtl.purge);
router.get("/rasters", authMiddleware, requireAdmin, DataLayersCtl.listRasters);

export default router;
