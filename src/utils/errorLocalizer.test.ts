interface NodeTestApi {
  describe(name: string, fn: () => void | Promise<void>): Promise<void>;
  it(name: string, fn: () => void | Promise<void>): Promise<void>;
}

interface NodeAssertStrict {
  equal<T>(actual: T, expected: T, message?: string): void;
}

const NODE_TEST_SPEC: string = "node:test";
const NODE_ASSERT_SPEC: string = "node:assert/strict";

const { describe, it }: NodeTestApi = (await import(NODE_TEST_SPEC)) as NodeTestApi;
const assert: NodeAssertStrict = (
  (await import(NODE_ASSERT_SPEC)) as { default: NodeAssertStrict }
).default;

import { localizeRemoteError } from "./errorLocalizer.ts";

const mockT = (key: string, params?: Record<string, string | number>): string =>
  params ? `${key}:${JSON.stringify(params)}` : key;

describe("errorLocalizer HiDPI & display topology codes", () => {
  it("maps HIDPI_UNSUPPORTED_RDP ahead of generic HIDPI_UNSUPPORTED", () => {
    assert.equal(
      localizeRemoteError(
        "HIDPI_UNSUPPORTED_RDP: dynamic DPI scaling is blocked inside an active RDP session",
        mockT
      ),
      "stage.errHiDpiUnsupportedRdp"
    );
  });

  it("maps HIDPI_UNSUPPORTED and HIDPI_MODE_UNSUPPORTED to stage.errHiDpiUnsupported", () => {
    assert.equal(
      localizeRemoteError(
        "HIDPI_UNSUPPORTED: display has no native 2x HiDPI mode",
        mockT
      ),
      "stage.errHiDpiUnsupported"
    );
    assert.equal(
      localizeRemoteError("HIDPI_MODE_UNSUPPORTED: no 2x mode", mockT),
      "stage.errHiDpiUnsupported"
    );
  });

  it("maps HIDPI_MODE_UNAVAILABLE and COMBINED_DESKTOP_FIXED_TOPOLOGY cleanly", () => {
    assert.equal(
      localizeRemoteError(
        "HIDPI_MODE_UNAVAILABLE: HiDPI mode unavailable at 1920x1080",
        mockT
      ),
      "stage.errHiDpiModeUnavailable"
    );
    assert.equal(
      localizeRemoteError(
        "COMBINED_DESKTOP_FIXED_TOPOLOGY: display resolution cannot be changed on combined All Displays view",
        mockT
      ),
      "stage.errCombinedDesktopFixedTopology"
    );
  });
});
