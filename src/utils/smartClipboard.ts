import type {
  LocalClipboardBundle,
  LocalClipboardFileItem,
  RemoteClipboardBundle,
  RemoteClipboardFileItem,
} from "../types/remote";

/**
 * Freshness window (in minutes) for Smart Clipboard auto-sync when entering or re-focusing
 * a remote control session (`0` = unlimited / no expiration window).
 */
export type SmartClipboardWindowMinutes = 1 | 5 | 15 | 0;

export const SMART_CLIPBOARD_WINDOW_OPTIONS: readonly SmartClipboardWindowMinutes[] = [
  1, 5, 15, 0,
];

export function normalizeSmartClipboardWindowMinutes(
  val: unknown,
  fallback: SmartClipboardWindowMinutes = 5
): SmartClipboardWindowMinutes {
  const num = Number(val);
  if (num === 0 || num === 1 || num === 5 || num === 15) {
    return num;
  }
  return fallback;
}

export function computeFileSetSignature(
  files: ReadonlyArray<{ name: string; sizeBytes: number; isDir: boolean }>
): string {
  if (files.length === 0) return "";
  return files
    .map(
      (f) =>
        `${f.name.trim()}|${Math.max(0, Math.trunc(f.sizeBytes || 0))}|${f.isDir ? 1 : 0}`
    )
    .sort()
    .join(";;");
}

function fastStringDigest(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `${input.length}:${(h1 >>> 0).toString(16)}`;
}

export function computeClipboardContentSignature(bundle: {
  kind: string;
  text: string;
  files: ReadonlyArray<{ name: string; sizeBytes: number; isDir: boolean }>;
}): string {
  if (bundle.files.length > 0 || bundle.kind === "files") {
    const sig = computeFileSetSignature(bundle.files);
    return sig ? `files:${sig}` : "empty";
  }
  if (bundle.text.length > 0) {
    return `text:${fastStringDigest(bundle.text)}`;
  }
  return "empty";
}

/**
 * Resolves monotonic elapsed age (`ms`) since the clipboard item was copied on its source OS.
 * Prefers source-computed `ageMs` so comparison between two machines is 100% immune to NTP / clock skew.
 */
export function resolveClipboardAgeMs(
  bundle: { updatedAtMs?: number; ageMs?: number | null },
  nowMs: number,
  fallbackAgeMs?: number | null
): number | null {
  if (
    typeof bundle.ageMs === "number" &&
    Number.isFinite(bundle.ageMs) &&
    bundle.ageMs >= 0
  ) {
    return Math.round(bundle.ageMs);
  }
  if (
    typeof bundle.updatedAtMs === "number" &&
    Number.isFinite(bundle.updatedAtMs) &&
    bundle.updatedAtMs > 0
  ) {
    return Math.max(0, Math.round(nowMs - bundle.updatedAtMs));
  }
  if (
    typeof fallbackAgeMs === "number" &&
    Number.isFinite(fallbackAgeMs) &&
    fallbackAgeMs >= 0
  ) {
    return Math.round(fallbackAgeMs);
  }
  return null;
}

export function isAgeWithinFreshnessWindow(
  ageMs: number | null,
  windowMinutes: SmartClipboardWindowMinutes
): boolean {
  if (ageMs === null || !Number.isFinite(ageMs) || ageMs < 0) {
    return false;
  }
  if (windowMinutes <= 0) {
    return true;
  }
  return ageMs <= windowMinutes * 60_000;
}

export function formatClipboardRelativeAge(
  ageMs: number | null | undefined,
  t: (key: string, params?: Record<string, string | number>) => string
): string {
  if (ageMs == null || !Number.isFinite(ageMs) || ageMs < 0) {
    return "";
  }
  const sec = Math.max(0, Math.round(ageMs / 1000));
  if (sec < 3) {
    return t("stage.clipAgeJustNow");
  }
  if (sec < 60) {
    return t("stage.clipAgeSeconds", { count: sec });
  }
  const min = Math.floor(sec / 60);
  if (min < 60) {
    return t("stage.clipAgeMinutes", { count: min });
  }
  const hr = Math.floor(min / 60);
  return t("stage.clipAgeHours", { count: hr });
}

export type SmartClipboardEntryDecision =
  | {
      action: "none";
      reason:
        | "disabled"
        | "both_empty"
        | "already_equal"
        | "already_synced_signature"
        | "outside_freshness_window";
      signature?: string;
    }
  | {
      action: "push_local_text";
      text: string;
      ageMs: number | null;
      signature: string;
    }
  | {
      action: "pull_remote_text";
      text: string;
      ageMs: number | null;
      signature: string;
    }
  | {
      action: "prompt_local_files";
      files: LocalClipboardFileItem[];
      totalBytes: number;
      ageMs: number | null;
      signature: string;
    }
  | {
      action: "prompt_remote_files";
      files: RemoteClipboardFileItem[];
      totalBytes: number;
      ageMs: number | null;
      signature: string;
    };

export interface EvaluateSmartClipboardParams {
  enabled: boolean;
  windowMinutes: SmartClipboardWindowMinutes;
  viewOnly: boolean;
  supportsFileClipboard: boolean;
  local: LocalClipboardBundle;
  remote: RemoteClipboardBundle;
  nowMs: number;
  /** Inferred recency (`nowMs - blurAtMs`) when local clipboard changed while remote window was unfocused. */
  inferredLocalAgeMs?: number | null;
  /** Last reconciled content signature for this host session to suppress duplicate focus sync/banners. */
  lastReconciledSignature?: string | null;
}

/**
 * Evaluates bidirectional Smart Clipboard reconciliation when entering or re-focusing a remote session:
 * 1. Compares clock-skew-immune copy recency (`ageMs`) on local controller vs. remote controlled host.
 * 2. Enforces the user's configured freshness window (`1m` / `5m` / `15m` / `0 = unlimited`).
 * 3. Silently syncs plain-text winners immediately, while prompting a 1-click confirmation banner
 *    for file clipboards on entry/focus to prevent unexpected background large-file transfers.
 */
export function evaluateSmartClipboardEntrySync(
  params: EvaluateSmartClipboardParams
): SmartClipboardEntryDecision {
  if (!params.enabled) {
    return { action: "none", reason: "disabled" };
  }

  const localHasFiles =
    params.supportsFileClipboard &&
    (params.local.kind === "files" || params.local.files.length > 0) &&
    params.local.files.length > 0;
  const localHasText = !localHasFiles && params.local.text.length > 0;
  const localHasPayload = localHasFiles || localHasText;

  const remoteHasFiles =
    params.supportsFileClipboard &&
    (params.remote.kind === "files" || params.remote.files.length > 0) &&
    params.remote.files.length > 0;
  const remoteHasText = !remoteHasFiles && params.remote.text.length > 0;
  const remoteHasPayload = remoteHasFiles || remoteHasText;

  if (!localHasPayload && !remoteHasPayload) {
    return { action: "none", reason: "both_empty" };
  }

  const localSig = localHasPayload
    ? computeClipboardContentSignature({
        kind: localHasFiles ? "files" : "text",
        text: localHasText ? params.local.text : "",
        files: localHasFiles ? params.local.files : [],
      })
    : "empty";
  const remoteSig = remoteHasPayload
    ? computeClipboardContentSignature({
        kind: remoteHasFiles ? "files" : "text",
        text: remoteHasText ? params.remote.text : "",
        files: remoteHasFiles ? params.remote.files : [],
      })
    : "empty";

  if (localHasPayload && remoteHasPayload && localSig === remoteSig) {
    if (
      !localHasText ||
      !remoteHasText ||
      params.local.text === params.remote.text
    ) {
      return { action: "none", reason: "already_equal", signature: localSig };
    }
  }

  const localAgeMs = resolveClipboardAgeMs(
    params.local,
    params.nowMs,
    params.inferredLocalAgeMs
  );
  const remoteAgeMs = resolveClipboardAgeMs(params.remote, params.nowMs, null);

  const unlimited = params.windowMinutes <= 0;
  const localFresh =
    localHasPayload &&
    !params.viewOnly &&
    (isAgeWithinFreshnessWindow(localAgeMs, params.windowMinutes) ||
      (unlimited && localAgeMs === null && !remoteHasPayload));
  const remoteFresh =
    remoteHasPayload &&
    (isAgeWithinFreshnessWindow(remoteAgeMs, params.windowMinutes) ||
      (unlimited && remoteAgeMs === null && !localHasPayload));

  let winner: "local" | "remote" | "none" = "none";
  if (localFresh && remoteFresh) {
    const effLocalAge = localAgeMs ?? Number.POSITIVE_INFINITY;
    const effRemoteAge = remoteAgeMs ?? Number.POSITIVE_INFINITY;
    winner = effLocalAge <= effRemoteAge ? "local" : "remote";
  } else if (localFresh) {
    winner = "local";
  } else if (remoteFresh) {
    winner = "remote";
  }

  if (winner === "none") {
    return { action: "none", reason: "outside_freshness_window" };
  }

  if (winner === "local") {
    const decisionSig = `L>${localSig}`;
    if (params.lastReconciledSignature && params.lastReconciledSignature === decisionSig) {
      return {
        action: "none",
        reason: "already_synced_signature",
        signature: decisionSig,
      };
    }
    if (localHasFiles) {
      const totalBytes = params.local.files.reduce(
        (acc, f) => acc + Math.max(0, f.sizeBytes || 0),
        0
      );
      return {
        action: "prompt_local_files",
        files: params.local.files,
        totalBytes,
        ageMs: localAgeMs,
        signature: decisionSig,
      };
    }
    return {
      action: "push_local_text",
      text: params.local.text,
      ageMs: localAgeMs,
      signature: decisionSig,
    };
  }

  const decisionSig = `R>${remoteSig}`;
  if (params.lastReconciledSignature && params.lastReconciledSignature === decisionSig) {
    return {
      action: "none",
      reason: "already_synced_signature",
      signature: decisionSig,
    };
  }
  if (remoteHasFiles) {
    const totalBytes = params.remote.files.reduce(
      (acc, f) => acc + Math.max(0, f.sizeBytes || 0),
      0
    );
    return {
      action: "prompt_remote_files",
      files: params.remote.files,
      totalBytes,
      ageMs: remoteAgeMs,
      signature: decisionSig,
    };
  }
  return {
    action: "pull_remote_text",
    text: params.remote.text,
    ageMs: remoteAgeMs,
    signature: decisionSig,
  };
}
