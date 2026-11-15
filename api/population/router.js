import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import PopulationCtl from "./controller.js";

const router = express.Router();

router.post("/sector_wise_line_chart", authMiddleware, PopulationCtl.sectorWise);
router.get("/overall_distribution", authMiddleware, PopulationCtl.overallDistribution);
router.get("/population_sum_trend", authMiddleware, PopulationCtl.populationSumTrend);

export default router;
