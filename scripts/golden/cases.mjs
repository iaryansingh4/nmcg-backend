// Requests replayed against both the legacy FastAPI service and this service.
// Edit the ids/layer names to match the target database before capturing.
//   kind: "json" (default) compares status + body; "binary" compares status + content-type.
//   auth: false sends no token.  knownDiff: documented intentional difference.

// GOLDEN_PROFILE=local uses scripts/dev/seed.sql + make-fixtures.mjs; "prod" uses production ids.
const PROD = process.env.GOLDEN_PROFILE === "prod";

const SP_IDS = ["SP1", "SP2", "SP10", "SP16"];
const SURVEYS = PROD
  ? ["access_sanitation_facilities", "access_water_facilities", "satisfaction_hygiene_levels", "satisfaction_sanitation", "satisfaction_water_facilities", "awareness_water_stress", "knowledge_wash_practices"]
  : ["access_sanitation_facilities", "access_water_facilities", "satisfaction_hygiene_levels", "satisfaction_sanitation", "satisfaction_water_facilities", "cleanliness_ghats"];
const PARAMS = PROD ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : [1, 2, 3];
const VECTOR = PROD ? "gtbl_population_density_16FEB2025" : "gtbl_GHATS_PR";
const RASTER = "COD_During";
const RASTER2 = PROD ? "BOD_During" : "NDWI_Masked_24Dec2023";
const POLY = {
  type: "Feature",
  properties: {},
  geometry: {
    type: "Polygon",
    coordinates: [[[81.835818, 25.462768], [81.932304, 25.46773], [81.932991, 25.379623], [81.836161, 25.389554], [81.835818, 25.462768]]],
  },
};
const POLY_SMALL = {
  type: "Feature",
  properties: {},
  geometry: { type: "Polygon", coordinates: [[[81.884717, 25.426598], [81.890898, 25.426055], [81.89167, 25.422332], [81.885576, 25.420548], [81.884717, 25.426598]]] },
};
const POLY_OUTSIDE = {
  type: "Feature",
  geometry: { type: "Polygon", coordinates: [[[70, 10], [70.1, 10], [70.1, 10.1], [70, 10.1], [70, 10]]] },
};
const point = (lon, lat) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } });

export const cases = [
  { name: "root", method: "GET", path: "/", auth: false },
  { name: "unauthenticated", method: "GET", path: "/v1/population/overall_distribution", auth: false },
  { name: "bad_token", method: "GET", path: "/v1/population/overall_distribution", token: "not-a-jwt" },
  { name: "users_me", method: "GET", path: "/v1/users/me", knownDiff: "password_hash no longer returned; ms timestamp precision" },

  // water quality
  { name: "wq_time_series_overall", method: "POST", path: "/v1/water_body_charts/time_series", body: { sp_id: "SP1", parameter_id: 1, phase: "overall" } },
  { name: "wq_time_series_pre", method: "POST", path: "/v1/water_body_charts/time_series", body: { sp_id: "SP2", parameter_id: 2, phase: "pre" } },
  { name: "wq_time_series_none", method: "POST", path: "/v1/water_body_charts/time_series", body: { sp_id: "SP999", parameter_id: 1 } },
  { name: "wq_time_series_422", method: "POST", path: "/v1/water_body_charts/time_series", body: { parameter_id: 1 }, compare: "status" },
  { name: "wq_heatmap", method: "POST", path: "/v1/water_body_charts/heatmap", body: { parameter_id: 2 }, knownDiff: "legacy returned the whole body as a Python-repr string when a cell was NaN; now JSON with null" },
  { name: "wq_heatmap_sp", method: "POST", path: "/v1/water_body_charts/heatmap", body: { parameter_id: 1, sp_id: "SP1" } },
  { name: "wq_multi_ts", method: "POST", path: "/v1/water_body_charts/multi_time_series", body: { sp_ids: SP_IDS, parameter_ids: PARAMS, phase: "during" } },
  { name: "wq_multi_ts_all", method: "POST", path: "/v1/water_body_charts/multi_time_series", body: {} },
  { name: "wq_multi_heatmap", method: "POST", path: "/v1/water_body_charts/multi_heatmap", body: { parameter_ids: PARAMS }, knownDiff: "legacy returned the whole body as a Python-repr string when a cell was NaN; now JSON with null" },

  // survey
  ...["overall", "pre", "during", "post"].map((phase) => ({
    name: `survey_sector_${phase}`, method: "POST", path: "/v1/survey_responses/sector_wise_distribution", body: { survey_names: SURVEYS, phase },
  })),
  { name: "survey_average", method: "POST", path: "/v1/survey_responses/average_responses", body: { survey_names: SURVEYS } },
  { name: "survey_trend", method: "POST", path: "/v1/survey_responses/trend_over_time", body: { survey_names: SURVEYS } },
  { name: "survey_socio", method: "POST", path: "/v1/survey_responses/by_socioeconomic_status", body: { survey_names: SURVEYS } },
  { name: "survey_gender", method: "POST", path: "/v1/survey_responses/by_gender", body: { survey_names: SURVEYS } },
  { name: "survey_age", method: "POST", path: "/v1/survey_responses/by_age_group", body: { survey_names: SURVEYS } },
  { name: "survey_age_all", method: "POST", path: "/v1/survey_responses/by_age_group", body: {} },

  // population
  { name: "pop_sector_all", method: "POST", path: "/v1/population/sector_wise_line_chart", body: { sector_nos: [0] } },
  { name: "pop_sector_some", method: "POST", path: "/v1/population/sector_wise_line_chart", body: { sector_nos: [1, 25] } },
  { name: "pop_sector_none", method: "POST", path: "/v1/population/sector_wise_line_chart", body: { sector_nos: [999] } },
  { name: "pop_overall", method: "GET", path: "/v1/population/overall_distribution" },
  { name: "pop_sum", method: "GET", path: "/v1/population/population_sum_trend" },

  // qual2k + remote sensing
  { name: "qual2k", method: "POST", path: "/v1/qual2k_charts/scatter_plot", body: { parameters: ["BOD", "DO", "pH"] } },
  { name: "rs_by_sp_ids_empty", method: "POST", path: "/v1/remote_sensing_charts/by_sp_ids", body: { sp_ids: [] } },
  { name: "rs_by_sp_ids", method: "POST", path: "/v1/remote_sensing_charts/by_sp_ids", body: { sp_ids: SP_IDS } },
  { name: "rs_by_indices", method: "POST", path: "/v1/remote_sensing_charts/by_indices", body: { index_names: ["NDCI", "NDWI", "NDTI"], sp_ids: [] } },
  { name: "rs_by_indices_ndwi", method: "POST", path: "/v1/remote_sensing_charts/by_indices", body: { index_names: ["NDWI"], sp_ids: ["SP1", "SP16"] } },

  // raster tools
  { name: "identify_inside", method: "POST", path: "/v1/raster_tools/identify_point", body: { layer_name: RASTER, point_geojson: point(81.8895, 25.4237) } },
  { name: "identify_nodata", method: "POST", path: "/v1/raster_tools/identify_point", body: { layer_name: RASTER, point_geojson: point(81.8640, 25.4300) } },
  { name: "identify_outside", method: "POST", path: "/v1/raster_tools/identify_point", body: { layer_name: RASTER, point_geojson: point(80, 20) } },
  { name: "identify_utm", method: "POST", path: "/v1/raster_tools/identify_point", body: { layer_name: RASTER2, point_geojson: point(81.8895, 25.4237) } },
  { name: "identify_missing", method: "POST", path: "/v1/raster_tools/identify_point", body: { layer_name: "NOPE", point_geojson: point(81.8, 25.4) } },
  { name: "zonal_cod", method: "POST", path: "/v1/raster_tools/zonal_stats", body: { layer_name: RASTER, poly_geojson: POLY } },
  { name: "zonal_cod_small", method: "POST", path: "/v1/raster_tools/zonal_stats", body: { layer_name: RASTER, poly_geojson: POLY_SMALL } },
  { name: "zonal_utm", method: "POST", path: "/v1/raster_tools/zonal_stats", body: { layer_name: RASTER2, poly_geojson: POLY_SMALL } },
  { name: "zonal_outside", method: "POST", path: "/v1/raster_tools/zonal_stats", body: { layer_name: RASTER, poly_geojson: POLY_OUTSIDE } },
  { name: "ts_mean", method: "POST", path: "/v1/raster_tools/time_series_zonal_mean", body: { layer_folder: "BOD_time_series", poly_geojson: POLY_SMALL }, knownDiff: "legacy time-series mask was offset by a fractional pixel; now matches legacy zonal_stats" },
  { name: "ts_missing", method: "POST", path: "/v1/raster_tools/time_series_zonal_mean", body: { layer_folder: "NOPE_series", poly_geojson: POLY_SMALL }, knownDiff: "legacy wrapped this 404 in a 500" },

  // downloads
  { name: "dl_vector_geojson", method: "POST", path: "/v1/download/vector", body: { layer_names: [VECTOR], format: "GeoJSON" }, kind: "binary" },
  { name: "dl_vector_shp", method: "POST", path: "/v1/download/vector", body: { layer_names: [VECTOR], format: "Shapefile" }, kind: "binary", knownDiff: "GDAL also writes the .cpg (UTF-8) sidecar" },
  { name: "dl_vector_csv", method: "POST", path: "/v1/download/vector", body: { layer_names: [VECTOR], format: "CSV" }, kind: "binary" },
  { name: "dl_vector_bad_format", method: "POST", path: "/v1/download/vector", body: { layer_names: [VECTOR], format: "DWG" } },
  ...(PROD ? [
    { name: "dl_raster_tiff", method: "POST", path: "/v1/download/raster", body: { layer_names: ["COD_During"], format: "tiff" }, kind: "binary" },
    { name: "dl_vector_gpkg", method: "POST", path: "/v1/download/vector", body: { layer_names: [VECTOR], format: "GPKG" }, kind: "binary" },
  ] : []),
  { name: "dl_vector_missing", method: "POST", path: "/v1/download/vector", body: { layer_names: ["nope_layer"], format: "GeoJSON" } },
];
