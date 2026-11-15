// PM2 process file.  Start:  pm2 start ecosystem.config.cjs --env production
// Config comes from .env next to this file (loaded by the app via dotenv).
module.exports = {
  apps: [
    {
      name: "nmcg-api",
      script: "server.js",
      cwd: __dirname,
      // Single fork-mode instance: the rate limiter keeps its counters in memory.
      exec_mode: "fork",
      instances: 1,
      node_args: "--enable-source-maps",
      max_memory_restart: "1G",
      wait_ready: true, // server.js calls process.send("ready") once listening
      listen_timeout: 15000,
      kill_timeout: 12000, // > the 10 s graceful-shutdown window in server.js
      autorestart: true,
      exp_backoff_restart_delay: 200,
      time: true,
      merge_logs: true,
      out_file: "./logs/out.log",
      error_file: "./logs/error.log",
      env: {
        NODE_ENV: "development",
      },
      env_production: {
        NODE_ENV: "production",
      },
    },
  ],
};
