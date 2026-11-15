import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import RemoteSensingChartsCtl from "./controller.js";

const router = express.Router();

router.post("/by_sp_ids", authMiddleware, RemoteSensingChartsCtl.bySpIds);
router.post("/by_indices", authMiddleware, RemoteSensingChartsCtl.byIndices);

export default router;
