import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import WaterBodyChartsCtl from "./controller.js";

const router = express.Router();

router.post("/time_series", authMiddleware, WaterBodyChartsCtl.timeSeries);
router.post("/heatmap", authMiddleware, WaterBodyChartsCtl.heatmap);
router.post("/multi_time_series", authMiddleware, WaterBodyChartsCtl.multiTimeSeries);
router.post("/multi_heatmap", authMiddleware, WaterBodyChartsCtl.multiHeatmap);

export default router;
