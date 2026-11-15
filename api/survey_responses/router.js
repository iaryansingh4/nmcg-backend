import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import SurveyResponsesCtl from "./controller.js";

const router = express.Router();

router.post("/sector_wise_distribution", authMiddleware, SurveyResponsesCtl.sectorWiseDistribution);
router.post("/average_responses", authMiddleware, SurveyResponsesCtl.averageResponses);
router.post("/trend_over_time", authMiddleware, SurveyResponsesCtl.trendOverTime);
router.post("/by_socioeconomic_status", authMiddleware, SurveyResponsesCtl.bySocioeconomicStatus);
router.post("/by_gender", authMiddleware, SurveyResponsesCtl.byGender);
router.post("/by_age_group", authMiddleware, SurveyResponsesCtl.byAgeGroup);

export default router;
