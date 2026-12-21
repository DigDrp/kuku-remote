import { spawnSync } from "node:child_process";

const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const privateMobileHost = process.env.KUKU_PRIVATE_MOBILE_HOST === "1";
const featureSet = new Set(
  (process.env.KUKU_PRIVATE_FEATURES || "flavor-full,private-edition")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
);
featureSet.add("private-edition");
if (privateMobileHost) {
  featureSet.add("private-mobile-host");
}
const features = [...featureSet].join(",");
const customMobileAppId = process.env.KUKU_CUSTOM_MOBILE_APP_ID || "com.digdrp.kukuremote";
if (privateMobileHost && !/^(?!com\\.kukuvm)([a-z][a-z0-9_]*\\.)+[a-z][a-z0-9_]*$/i.test(customMobileAppId)) {
  throw new Error("KUKU_CUSTOM_MOBILE_APP_ID must be a valid non-official reverse-DNS identifier.");
}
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
