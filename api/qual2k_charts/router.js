import express from "express";
import authMiddleware from "#middleware/auth-middleware.js";
import Qual2kChartsCtl from "./controller.js";

const router = express.Router();

router.post("/scatter_plot", authMiddleware, Qual2kChartsCtl.scatterPlot);

export default router;
