import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import DownloadCtl from "./controller.js";

const router = express.Router();

router.post("/vector", authMiddleware, DownloadCtl.vector);
router.post("/raster", authMiddleware, DownloadCtl.raster);

export default router;
