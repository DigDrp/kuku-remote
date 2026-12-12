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

import {
  isRemoteAudioPacket,
  isWebKitAudioEngine,
  RemoteAudioStreamPlayer,
} from "./remoteAudioPlayer.ts";

function makeTestPcmPacket(seq: number, sampleVal = 8000): ArrayBuffer {
  const samplesPerCh = 4;
  const channels = 2;
  const payloadLen = samplesPerCh * channels * 2;
  const buf = new ArrayBuffer(16 + payloadLen);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x13); // OP_AUDIO_FRAME
  dv.setUint8(1, 0); // CODEC_PCM16_LE
  dv.setUint8(2, channels);
  dv.setUint8(3, 0);
  dv.setUint32(4, 24000, true);
  dv.setUint32(8, seq, true);
  dv.setUint16(12, samplesPerCh, true);
  dv.setUint16(14, payloadLen, true);
  let off = 16;
  for (let i = 0; i < samplesPerCh * channels; i++) {
    dv.setInt16(off, sampleVal, true);
    off += 2;
  }
  return buf;
}

class FakeWebKitAudioContext {
  public static inUserGesture = false;
  public static instances: FakeWebKitAudioContext[] = [];

  public state: "suspended" | "running" | "closed" = "suspended";
  public currentTime = 1.0;
  public destination = {};
  public onstatechange: (() => void) | null = null;
  public unlockedByGesture = false;
  public startedBuffers: Array<{ frames: number; firstSample: number }> = [];
  public suspendCount = 0;
  public resumeCalls = 0;
  public gainValue = 1.0;

  constructor() {
    if (FakeWebKitAudioContext.inUserGesture) {
      this.unlockedByGesture = true;
      this.state = "running";
    }
    FakeWebKitAudioContext.instances.push(this);
  }

  public createGain() {
    const getGain = () => this.gainValue;
    const setGain = (v: number) => {
      this.gainValue = v;
    };
    return {
      gain: {
        get value() {
          return getGain();
        },
        set value(v: number) {
          setGain(v);
        },
        setValueAtTime(v: number) {
          setGain(v);
        },
      },
      connect() {},
    };
  }

  public createBuffer(channels: number, length: number, sampleRate: number) {
    const chans = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      duration: length / sampleRate,
      length,
      getChannelData(c: number) {
        return chans[c];
      },
    };
  }

  public createBufferSource() {
    const recordStart = (frames: number, firstSample: number) => {
      this.startedBuffers.push({ frames, firstSample });
    };
    let assignedBuf: { length: number; getChannelData(c: number): Float32Array } | null = null;
    return {
      set buffer(b: { length: number; getChannelData(c: number): Float32Array } | null) {
        assignedBuf = b;
      },
      get buffer() {
        return assignedBuf;
      },
      onended: null as (() => void) | null,
      connect() {},
      disconnect() {},
      start() {
        if (assignedBuf) {
          recordStart(assignedBuf.length, assignedBuf.getChannelData(0)[0] ?? 0);
        }
      },
    };
  }

  public resume(): Promise<void> {
    this.resumeCalls += 1;
    // Simulate Safari / WKWebView policy: `resume()` unlocks when called during a user gesture
    // OR if previously unlocked (for Windows WebView2 resume test).
    if (FakeWebKitAudioContext.inUserGesture || this.unlockedByGesture) {
      this.unlockedByGesture = true;
      this.state = "running";
      this.onstatechange?.();
      return Promise.resolve();
    }
    // Hang / stay suspended just like WKWebView when called from async WebSocket.onmessage without gesture!
    return new Promise<void>(() => {});
  }

  public suspend(): Promise<void> {
    this.suspendCount += 1;
    this.state = "suspended";
    this.onstatechange?.();
    return Promise.resolve();
  }

  public close(): Promise<void> {
    this.state = "closed";
    return Promise.resolve();
  }
}

interface MockAudioEnv {
  advanceMs: (ms: number) => void;
  dispatchGesture: (eventName: string, childCallsStopPropagation?: boolean) => void;
  restore: () => void;
}

function installMockAudioWindow(): MockAudioEnv {
  let nowMs = 1000;
  let nextTimerId = 1;
  const timers = new Map<number, { dueAt: number; fn: () => void }>();
  const listeners = new Map<string, Array<{ fn: () => void; capture: boolean }>>();

  FakeWebKitAudioContext.inUserGesture = false;
  FakeWebKitAudioContext.instances = [];

  const origWindow = (globalThis as unknown as { window?: unknown }).window;
  const origPerf = (globalThis as unknown as { performance?: unknown }).performance;

  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    writable: true,
    value: {
      now: () => nowMs,
    },
  });

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      AudioContext: FakeWebKitAudioContext,
      addEventListener(
        type: string,
        fn: () => void,
        opts?: boolean | { capture?: boolean }
      ) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture);
        const arr = listeners.get(type) ?? [];
        arr.push({ fn, capture });
        listeners.set(type, arr);
      },
      removeEventListener(
        type: string,
        fn: () => void,
        opts?: boolean | { capture?: boolean }
      ) {
        const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture);
        const arr = listeners.get(type);
        if (!arr) return;
        listeners.set(
          type,
          arr.filter((item) => !(item.fn === fn && item.capture === capture))
        );
      },
      setTimeout(fn: () => void, delayMs = 0): number {
        const id = nextTimerId++;
        timers.set(id, { dueAt: nowMs + Math.max(0, delayMs), fn });
        return id;
      },
      clearTimeout(id: number) {
        timers.delete(id);
      },
    },
  });

  return {
    advanceMs(ms: number) {
      const target = nowMs + ms;
      while (true) {
        let earliestId: number | null = null;
        let earliestDue = Infinity;
        for (const [id, entry] of timers.entries()) {
          if (entry.dueAt <= target && entry.dueAt < earliestDue) {
            earliestDue = entry.dueAt;
            earliestId = id;
          }
        }
        if (earliestId === null) break;
        const entry = timers.get(earliestId)!;
        timers.delete(earliestId);
        nowMs = entry.dueAt;
        entry.fn();
      }
      nowMs = target;
    },
    dispatchGesture(eventName: string, childCallsStopPropagation = false) {
      const arr = listeners.get(eventName) ?? [];
      FakeWebKitAudioContext.inUserGesture = true;
      try {
        const snapshot = arr.slice();
        // Capture phase runs BEFORE any child overlay/button `stopPropagation()`!
        for (const item of snapshot) {
          if (item.capture) {
            item.fn();
          }
        }
        if (!childCallsStopPropagation) {
          for (const item of snapshot) {
            if (!item.capture) {
              item.fn();
            }
          }
        }
      } finally {
        FakeWebKitAudioContext.inUserGesture = false;
      }
    },
    restore() {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        writable: true,
        value: origWindow,
      });
      Object.defineProperty(globalThis, "performance", {
        configurable: true,
        writable: true,
        value: origPerf,
      });
    },
  };
}

await describe("RemoteAudioStreamPlayer", async () => {
  await it("detects Apple WebKit vs Chromium/WebView2 user agents accurately", () => {
    assert.equal(
      isWebKitAudioEngine(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)"
      ),
      true
    );
    assert.equal(
      isWebKitAudioEngine(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
      ),
      true
    );
    assert.equal(
      isWebKitAudioEngine(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
      ),
      false
    );
  });

  await it("validates OP_AUDIO_FRAME binary packet headers", () => {
    const pkt = makeTestPcmPacket(1);
    assert.equal(isRemoteAudioPacket(pkt), true);
    assert.equal(isRemoteAudioPacket(new ArrayBuffer(10)), false);
  });

  await it("creates & primes AudioContext synchronously on click BEFORE any packets arrive, and never auto-suspends on WebKit", () => {
    const env = installMockAudioWindow();
    try {
      // Connect to silent macOS host (volume 0, 0 initial packets), WebKit controller (`allowIdleSuspend = false`)
      const player = new RemoteAudioStreamPlayer(true, false);
      assert.equal(FakeWebKitAudioContext.instances.length, 0);

      // User clicks inside stage (even when a child stage toolbar calls `stopPropagation()`!)
      env.dispatchGesture("click", true);

      assert.equal(FakeWebKitAudioContext.instances.length, 1);
      const ctx = FakeWebKitAudioContext.instances[0]!;
      assert.equal(ctx.state, "running");

      // 10 seconds pass while Music app launches (0 audio packets); WebKit context must stay running!
      env.advanceMs(10_000);
      assert.equal(ctx.suspendCount, 0);
      assert.equal(ctx.state, "running");

      // Music starts streaming asynchronously via WebSocket (no user gesture!) -> plays immediately!
      player.enqueuePacket(makeTestPcmPacket(1, 16384));
      const realPayloads = ctx.startedBuffers.filter((b) => b.frames === 4);
      assert.equal(realPayloads.length, 1);
      assert.ok(Math.abs(realPayloads[0]!.firstSample - 0.5) < 0.001);

      player.dispose();
    } finally {
      env.restore();
    }
  });

  await it("resumes cleanly from 3s Windows idle suspend and flushes buffered attack packets without dropping audio", async () => {
    const env = installMockAudioWindow();
    try {
      // Windows WebView2 mode (`allowIdleSuspend = true`)
      const player = new RemoteAudioStreamPlayer(true, true);

      // Initial user gesture unlocks context
      env.dispatchGesture("pointerdown", false);

      const ctx = FakeWebKitAudioContext.instances[0]!;
      assert.equal(ctx.state, "running");

      // After 3.5s of silence, Windows idle timer suspends WASAPI context
      env.advanceMs(3_500);
      assert.equal(ctx.state, "suspended");

      // Remote music packet arrives over WebSocket -> triggers async resume AND buffers the packet
      player.enqueuePacket(makeTestPcmPacket(7, 8192));
      await Promise.resolve();

      assert.equal(ctx.state, "running");
      const realPayloads = ctx.startedBuffers.filter((b) => b.frames === 4);
      assert.equal(realPayloads.length, 1);
      assert.ok(Math.abs(realPayloads[0]!.firstSample - 0.25) < 0.001);

      player.dispose();
    } finally {
      env.restore();
    }
  });
});
