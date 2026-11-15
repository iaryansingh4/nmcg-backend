import gdal from "gdal-async";

// GDAL 3 uses the CRS authority's axis order (EPSG:4326 = lat, lon) by default.
// GeoJSON and rasterio both use x/y = lon/lat, so force traditional GIS order for
// every SpatialReference created in this process. Must run before any SRS exists.
gdal.config.set("OSR_DEFAULT_AXIS_MAPPING_STRATEGY", "TRADITIONAL_GIS_ORDER");
// Never let GDAL reach out to the network for grids/metadata while serving requests.
gdal.config.set("PROJ_NETWORK", "OFF");

export default gdal;
