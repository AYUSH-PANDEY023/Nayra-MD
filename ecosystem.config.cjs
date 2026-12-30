const { resolve } = require("node:path");
const { loadEnvFile } = require("node:process");
try {
  loadEnvFile(resolve(__dirname, ".env"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const sessions = (process.env.SESSIONS || "main")
  .split(",")
  .map((value) => value.trim());
const port = Number(process.env.WEB_PORT || 3210);
if (
  sessions.length > 32 ||
  new Set(sessions).size !== sessions.length ||
  sessions.some((value) => !/^[a-z0-9][a-z0-9-]{0,31}$/.test(value)) ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
)
  throw new Error("Invalid SESSIONS or WEB_PORT");
if (!/^\d+[MG]$/.test(process.env.MAX_MEMORY_RESTART || "350M"))
  throw new Error("MAX_MEMORY_RESTART must be an integer followed by M or G");
module.exports = {
  apps: [
    {
      name: "project-nayra",
      script: "./src/main.js",
      cwd: __dirname,
      exec_mode: "fork",
      instances: 1,
      watch: false,
      autorestart: true,
      exp_backoff_restart_delay: 1000,
      min_uptime: 10_000,
      max_restarts: 10,
      max_memory_restart: process.env.MAX_MEMORY_RESTART || "350M",
      kill_timeout: 18_000,
      shutdown_with_message: true,
      wait_ready: true,
      listen_timeout: 30_000,
      merge_logs: true,
      env: {
        NODE_ENV: "production",
        WEB_PORT: String(port),
        WEB_HOST: process.env.WEB_HOST || "127.0.0.1",
        FORCE_COLOR: Object.hasOwn(process.env, "NO_COLOR")
          ? "0"
          : (process.env.FORCE_COLOR ?? "1"),
      },
    },
  ],
};
