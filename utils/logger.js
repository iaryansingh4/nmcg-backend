/**
 * Tiny structured logger (one JSON line per entry, PM2 collects stdout/stderr).
 * Never pass request bodies or headers here: they carry passwords and bearer tokens.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.LOG_LEVEL] ?? LEVELS.info;

function write(level, msg, meta) {
  if (LEVELS[level] < threshold) return;
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...meta });
  if (level === "error" || level === "warn") process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

/** Error -> loggable object without request config, bodies or tokens. */
export function errorSummary(err) {
  if (!err) return undefined;
  return { name: err.name, message: err.message, code: err.code, stack: err.stack };
}

const logger = {
  debug: (msg, meta) => write("debug", msg, meta),
  info: (msg, meta) => write("info", msg, meta),
  warn: (msg, meta) => write("warn", msg, meta),
  error: (msg, meta) => write("error", msg, meta),
};

export default logger;
