import { spawnSync } from "node:child_process";

const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const result = spawnSync(command, ["exec", "vite", "build"], {
  stdio: "inherit",
  env: { ...process.env, KUKU_PRIVATE_EDITION: "1", KUKU_ENABLE_CLOUD: "0", VITE_KUKU_CLOUD: "0" },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
