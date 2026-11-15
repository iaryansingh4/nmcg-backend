import prisma from "#config/db.config.js";

class RasterToolsModel {
  /** Latest live GeoTIFF registered under this layer name (see /v1/data_layers/sync). */
  static async findRaster(fileName) {
    return await prisma.tbl_file_metadata.findFirst({
      where: { file_name: fileName, is_deleted: false, file_type: { in: ["tif", "tiff"] } },
      orderBy: { created_date: "desc" },
    });
  }
}

export default RasterToolsModel;
