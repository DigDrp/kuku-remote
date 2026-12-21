const testModule: string = "node:test";
const assertModule: string = "node:assert/strict";
const { default: test } = (await import(testModule)) as {
  default(name: string, fn: () => Promise<void> | void): Promise<void>;
};
const assert = (await import(assertModule)).default as {
  equal(actual: unknown, expected: unknown, message?: string): void;
  ok(value: unknown, message?: string): void;
  match(value: string, regexp: RegExp, message?: string): void;
};
import type { BuildFlavorInfo } from "../types/remote.ts";
import {
  CLOUD_COMPILED_IN,
  CLOUD_DISABLED_ERROR,
  PRIVATE_EDITION_BUILD,
  isCloudEnabled,
  resolveCloudCompiledIn,
} from "./cloudFeature.ts";

function makeFlavor(overrides: Partial<BuildFlavorInfo> = {}): BuildFlavorInfo {
  return {
    flavor: "full",
    application_id: "com.kukuvm.remote",
    supports_controller_ui: true,
    supports_agent_target: true,
    os_platform: "macos",
    policy: {
      plan_id: "pioneer_free",
      badge_label: "Pioneer Free",
      max_bound_nodes: 20,
      max_concurrent_streams: 4,
      max_lan_fps: 144,
      max_wan_height_px: 2160,
      max_wan_fps: 120,
      max_stream_bitrate_kbps: 100_000,
      relay_rate_limit_kbps: 50_000,
      max_desktop_shortcuts: 32,
      max_apk_upload_mb: 2048,
      allow_cross_device_sync: true,
      allow_self_hosted_relay: true,
    },
    ...overrides,
  };
}

test("Private Edition defaults Cloud off and refuses runtime re-enablement", () => {
  assert.equal(PRIVATE_EDITION_BUILD, true);
  assert.equal(CLOUD_COMPILED_IN, false);
  assert.equal(resolveCloudCompiledIn(false), false);
  assert.equal(resolveCloudCompiledIn(true), false);
  assert.match(CLOUD_DISABLED_ERROR, /^CLOUD_DISABLED:/);
});

test("isCloudEnabled remains false regardless of backend flavor metadata", () => {
  assert.equal(isCloudEnabled(null), false);
  assert.equal(isCloudEnabled(undefined), false);
  assert.equal(isCloudEnabled(makeFlavor({ supports_cloud: true })), false);
  assert.equal(isCloudEnabled(makeFlavor({ supports_cloud: undefined })), false);
  assert.equal(isCloudEnabled(makeFlavor({ supports_cloud: false })), false);
});
