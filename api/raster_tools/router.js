import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import RasterToolsCtl from "./controller.js";

const router = express.Router();

// The legacy POST /reproject was not ported (no dashboard caller).
router.post("/zonal_stats", authMiddleware, RasterToolsCtl.zonalStats);
router.post("/time_series_zonal_mean", authMiddleware, RasterToolsCtl.timeSeriesZonalMean);
router.post("/identify_point", authMiddleware, RasterToolsCtl.identifyPoint);

export default router;
