import type { BuildFlavorInfo } from "../types/remote";

declare const __KUKU_CLOUD_ENABLED__: boolean | undefined;
declare const __KUKU_PRIVATE_EDITION__: boolean | undefined;

/** This fork is private-only; treat missing build metadata as Private Edition too. */
export const PRIVATE_EDITION_BUILD: boolean =
  typeof __KUKU_PRIVATE_EDITION__ === "undefined" ? true : __KUKU_PRIVATE_EDITION__;

/**
 * Compile-time switch injected by Vite (`KUKU_ENABLE_CLOUD=0` / `VITE_KUKU_CLOUD=0` -> `false`).
 * When `false`, Rollup constant-folds `CLOUD_COMPILED_IN` to `false` and tree-shakes KuKu Cloud
 * UI, endpoints, and IPC wrappers out of the bundle.
 */
export const CLOUD_COMPILED_IN: boolean = PRIVATE_EDITION_BUILD
  ? false
  : typeof __KUKU_CLOUD_ENABLED__ !== "undefined"
    ? __KUKU_CLOUD_ENABLED__
    : false;

export const CLOUD_DISABLED_ERROR =
  "CLOUD_DISABLED: This build was compiled without KuKu Cloud support";

/**
 * Effective runtime check combining the frontend compile-time flag with the backend's
 * `BuildFlavorInfo.supports_cloud` flag (defaulting to `true` when older backends omit it).
 */
export function isCloudEnabled(flavor?: BuildFlavorInfo | null): boolean {
  if (!CLOUD_COMPILED_IN) {
    return false;
  }
  if (flavor && flavor.supports_cloud === false) {
    return false;
  }
  return true;
}

export function resolveCloudCompiledIn(compiledInOverride?: boolean): boolean {
  if (PRIVATE_EDITION_BUILD) {
    return false;
  }
  return compiledInOverride !== undefined ? compiledInOverride : CLOUD_COMPILED_IN;
}
