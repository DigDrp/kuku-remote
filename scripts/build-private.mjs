import { spawnSync } from "node:child_process";

const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const features = process.env.KUKU_PRIVATE_FEATURES || "flavor-full,private-edition";
const args = ["exec", "tauri", "build", "--no-default-features", "--features", features];
const result = spawnSync(command, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    KUKU_PRIVATE_EDITION: "1",
    KUKU_ENABLE_CLOUD: "0",
    VITE_KUKU_CLOUD: "0",
    KUKU_COMMUNITY_BUILD: "1",
    ...(privateMobileHost ? { KUKU_CUSTOM_MOBILE_APP_ID: customMobileAppId } : {}),
  },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
