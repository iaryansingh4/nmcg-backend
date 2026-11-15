// Pin the process to UTC so every Date is constructed and formatted deterministically
// (DB `date`/`timestamp` columns are read as UTC). Must be the FIRST import of server.js.
process.env.TZ = "UTC";
