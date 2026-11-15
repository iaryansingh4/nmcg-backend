import express from "express";
import authRoute from "./auth/router.js";
import usersRoute from "./users/router.js";
import waterBodyChartsRoute from "./water_body_charts/router.js";
import surveyResponsesRoute from "./survey_responses/router.js";
import populationRoute from "./population/router.js";
import qual2kChartsRoute from "./qual2k_charts/router.js";
import remoteSensingChartsRoute from "./remote_sensing_charts/router.js";
import downloadRoute from "./download/router.js";
import rasterToolsRoute from "./raster_tools/router.js";
import dataLayersRoute from "./data_layers/router.js";

const router = express.Router();

// Paths are identical to the FastAPI service (all mounted under /v1).
const routes = [
  { path: "/auth", route: authRoute },
  { path: "/users", route: usersRoute },
  { path: "/water_body_charts", route: waterBodyChartsRoute },
  { path: "/survey_responses", route: surveyResponsesRoute },
  { path: "/population", route: populationRoute },
  { path: "/qual2k_charts", route: qual2kChartsRoute },
  { path: "/remote_sensing_charts", route: remoteSensingChartsRoute },
  { path: "/download", route: downloadRoute },
  { path: "/raster_tools", route: rasterToolsRoute },
  { path: "/data_layers", route: dataLayersRoute },
];

routes.forEach(({ path, route }) => router.use(path, route));

export default router;
