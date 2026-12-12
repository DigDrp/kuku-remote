interface NodeTestApi {
  describe(name: string, fn: () => void | Promise<void>): Promise<void>;
  it(name: string, fn: () => void | Promise<void>): Promise<void>;
}

interface NodeAssertStrict {
  equal<T>(actual: T, expected: T, message?: string): void;
  deepEqual<T>(actual: T, expected: T, message?: string): void;
  ok(value: unknown, message?: string): asserts value;
}

const NODE_TEST_SPEC: string = "node:test";
const NODE_ASSERT_SPEC: string = "node:assert/strict";

const { describe, it }: NodeTestApi = (await import(NODE_TEST_SPEC)) as NodeTestApi;
const assert: NodeAssertStrict = (
  (await import(NODE_ASSERT_SPEC)) as { default: NodeAssertStrict }
).default;

import type { LocalClipboardBundle, RemoteClipboardBundle } from "../types/remote.ts";
import {
  evaluateSmartClipboardEntrySync,
  formatClipboardRelativeAge,
  normalizeSmartClipboardWindowMinutes,
  resolveClipboardAgeMs,
} from "./smartClipboard.ts";
import {
  loadStageShortcutPreferences,
  saveStageShortcutPreferences,
} from "./stageViewportPreferences.ts";

function installMockStorage(): Map<string, string> {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      localStorage: {
        getItem: (k: string) => (store.has(k) ? (store.get(k) ?? null) : null),
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      dispatchEvent: () => true,
    },
  });
  Object.defineProperty(globalThis, "CustomEvent", {
    configurable: true,
    writable: true,
    value: class MockCustomEvent {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
  });
  return store;
}

function makeLocalText(
  text: string,
  opts?: { seq?: number; updatedAtMs?: number; ageMs?: number | null }
): LocalClipboardBundle {
  return {
    kind: text ? "text" : "empty",
    text,
    files: [],
    seq: opts?.seq ?? 1,
    updatedAtMs: opts?.updatedAtMs ?? 0,
    ageMs: opts?.ageMs ?? null,
  };
}

function makeRemoteText(
  text: string,
  opts?: { seq?: number; updatedAtMs?: number; ageMs?: number | null }
): RemoteClipboardBundle {
  return {
    kind: text ? "text" : "empty",
    text,
    files: [],
    seq: opts?.seq ?? 1,
    updatedAtMs: opts?.updatedAtMs ?? 0,
    ageMs: opts?.ageMs ?? null,
  };
}

await describe("Smart Clipboard Timestamp & Entry Reconciliation", async () => {
  await it("defaults smartClipboardEnabled=true and smartClipboardWindowMinutes=5 in stage preferences", () => {
    installMockStorage();
    const defaults = loadStageShortcutPreferences();
    assert.equal(defaults.smartClipboardEnabled, true);
    assert.equal(defaults.smartClipboardWindowMinutes, 5);

    const updated = saveStageShortcutPreferences({
      smartClipboardEnabled: false,
      smartClipboardWindowMinutes: 15,
    });
    assert.equal(updated.smartClipboardEnabled, false);
    assert.equal(updated.smartClipboardWindowMinutes, 15);
    assert.equal(normalizeSmartClipboardWindowMinutes(999, 5), 5);
    assert.equal(normalizeSmartClipboardWindowMinutes(0, 5), 0);
  });

  await it("pushes newer local clipboard text on entry when within 5-minute freshness window", () => {
    const nowMs = 1_800_000_000_000;
    const res = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: false,
      supportsFileClipboard: true,
      local: makeLocalText("local-fresh-url", { ageMs: 4_000, updatedAtMs: nowMs - 4_000 }),
      remote: makeRemoteText("remote-older-text", { ageMs: 42_000, updatedAtMs: nowMs - 42_000 }),
      nowMs,
    });
    assert.equal(res.action, "push_local_text");
    if (res.action === "push_local_text") {
      assert.equal(res.text, "local-fresh-url");
      assert.equal(res.ageMs, 4_000);
    }
  });

  await it("pulls newer remote clipboard text on entry and remains immune to host clock skew", () => {
    const nowMs = 1_800_000_000_000;
    // Simulate remote system clock skewed 10 minutes BEHIND local wall clock,
    // while source-measured `ageMs` accurately proves remote was copied 3s ago vs local 50s ago!
    const res = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: false,
      supportsFileClipboard: true,
      local: makeLocalText("local-50s-ago", {
        updatedAtMs: nowMs - 50_000,
        ageMs: 50_000,
      }),
      remote: makeRemoteText("remote-3s-ago", {
        updatedAtMs: nowMs - 603_000,
        ageMs: 3_000,
      }),
      nowMs,
    });
    assert.equal(res.action, "pull_remote_text");
    if (res.action === "pull_remote_text") {
      assert.equal(res.text, "remote-3s-ago");
      assert.equal(res.ageMs, 3_000);
    }
  });

  await it("skips stale clipboards outside freshness window unless windowMinutes === 0 (unlimited)", () => {
    const nowMs = 1_800_000_000_000;
    const staleLocal = makeLocalText("copied-20m-ago", { ageMs: 20 * 60_000 });
    const emptyRemote = makeRemoteText("", { seq: 0 });

    const blocked5m = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: false,
      supportsFileClipboard: true,
      local: staleLocal,
      remote: emptyRemote,
      nowMs,
    });
    assert.equal(blocked5m.action, "none");
    if (blocked5m.action === "none") {
      assert.equal(blocked5m.reason, "outside_freshness_window");
    }

    const allowedUnlimited = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 0,
      viewOnly: false,
      supportsFileClipboard: true,
      local: staleLocal,
      remote: emptyRemote,
      nowMs,
    });
    assert.equal(allowedUnlimited.action, "push_local_text");
  });

  await it("suppresses echo when both sides already match or signature was already reconciled", () => {
    const nowMs = 1_800_000_000_000;
    const equalRes = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: false,
      supportsFileClipboard: true,
      local: makeLocalText("identical-code", { ageMs: 10_000 }),
      remote: makeRemoteText("identical-code", { ageMs: 2_000 }),
      nowMs,
    });
    assert.equal(equalRes.action, "none");
    if (equalRes.action === "none") {
      assert.equal(equalRes.reason, "already_equal");
    }

    const firstPush = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: false,
      supportsFileClipboard: true,
      local: makeLocalText("copy-once", { ageMs: 3_000 }),
      remote: makeRemoteText("old", { ageMs: 120_000 }),
      nowMs,
    });
    assert.equal(firstPush.action, "push_local_text");
    if (firstPush.action === "push_local_text") {
      const secondFocus = evaluateSmartClipboardEntrySync({
        enabled: true,
        windowMinutes: 5,
        viewOnly: false,
        supportsFileClipboard: true,
        local: makeLocalText("copy-once", { ageMs: 8_000 }),
        remote: makeRemoteText("old", { ageMs: 125_000 }),
        nowMs: nowMs + 5_000,
        lastReconciledSignature: firstPush.signature,
      });
      assert.equal(secondFocus.action, "none");
      if (secondFocus.action === "none") {
        assert.equal(secondFocus.reason, "already_synced_signature");
      }
    }
  });

  await it("prompts lightweight confirmation banner for file clipboards on entry instead of silent background transfer", () => {
    const nowMs = 1_800_000_000_000;
    const localFiles: LocalClipboardBundle = {
      kind: "files",
      text: "",
      files: [
        {
          localPath: "/Users/demo/video.mp4",
          name: "video.mp4",
          sizeBytes: 42 * 1024 * 1024,
          isDir: false,
        },
      ],
      seq: 9,
      ageMs: 6_000,
    };
    const res = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: false,
      supportsFileClipboard: true,
      local: localFiles,
      remote: makeRemoteText("older-text", { ageMs: 40_000 }),
      nowMs,
    });
    assert.equal(res.action, "prompt_local_files");
    if (res.action === "prompt_local_files") {
      assert.equal(res.files.length, 1);
      assert.equal(res.totalBytes, 42 * 1024 * 1024);
    }
  });

  await it("never mutates remote clipboard in viewOnly mode while still allowing newer remote pull", () => {
    const nowMs = 1_800_000_000_000;
    const blockedPush = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: true,
      supportsFileClipboard: true,
      local: makeLocalText("local-only", { ageMs: 2_000 }),
      remote: makeRemoteText("", { seq: 0 }),
      nowMs,
    });
    assert.equal(blockedPush.action, "none");

    const allowedPull = evaluateSmartClipboardEntrySync({
      enabled: true,
      windowMinutes: 5,
      viewOnly: true,
      supportsFileClipboard: true,
      local: makeLocalText("local-newer-but-viewonly", { ageMs: 2_000 }),
      remote: makeRemoteText("remote-allowed", { ageMs: 15_000 }),
      nowMs,
    });
    assert.equal(allowedPull.action, "pull_remote_text");
  });

  await it("uses inferredLocalAgeMs fallback and formats localized relative ages cleanly", () => {
    const nowMs = 1_800_000_000_000;
    const mockT = (key: string, params?: Record<string, string | number>) =>
      params && "count" in params ? `${key}:${params.count}` : key;
    assert.equal(resolveClipboardAgeMs({ updatedAtMs: 0, ageMs: null }, nowMs, 3_500), 3_500);
    assert.equal(formatClipboardRelativeAge(1_200, mockT), "stage.clipAgeJustNow");
    assert.equal(formatClipboardRelativeAge(15_000, mockT), "stage.clipAgeSeconds:15");
    assert.equal(formatClipboardRelativeAge(180_000, mockT), "stage.clipAgeMinutes:3");
  });
});
