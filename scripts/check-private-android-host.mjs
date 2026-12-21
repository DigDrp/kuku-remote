import { spawnSync } from "node:child_process";

const command = process.platform === "win32" ? "cargo.exe" : "cargo";
const target = process.env.KUKU_ANDROID_TARGET || "aarch64-linux-android";
const flavor = process.env.KUKU_ANDROID_FLAVOR || "flavor-agent";
const allowedFlavors = new Set(["flavor-agent", "flavor-full"]);
if (!allowedFlavors.has(flavor)) {
  throw new Error("KUKU_ANDROID_FLAVOR must be flavor-agent or flavor-full; controller-only cannot host.");
}

const appId = process.env.KUKU_CUSTOM_MOBILE_APP_ID || "com.digdrp.kukuremote";
if (!/^(?!com\.kukuvm)([a-z][a-z0-9_]*\.)+[a-z][a-z0-9_]*$/i.test(appId)) {
  throw new Error("KUKU_CUSTOM_MOBILE_APP_ID must be a valid non-official reverse-DNS identifier.");
}

const features = `${flavor},private-edition,private-mobile-host`;
const args = [
  "check",
  "-p", "kuku-remote-app",
  "--target", target,
  "--no-default-features",
  "--features", features,
  "--locked",
];
const result = spawnSync(command, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    KUKU_CUSTOM_MOBILE_APP_ID: appId,
    KUKU_COMMUNITY_BUILD: "1",
    KUKU_ENABLE_CLOUD: "0",
    VITE_KUKU_CLOUD: "0",
  },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
