import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { kukuLegacyCssCompatPlugin } from "./scripts/legacyCssCompat";

const host = process.env.TAURI_DEV_HOST;
const privateEdition = process.env.KUKU_PRIVATE_EDITION !== "0";
const rawCloudFlag = privateEdition ? "0" : (process.env.KUKU_ENABLE_CLOUD ?? process.env.VITE_KUKU_CLOUD ?? "1");
const cloudEnabled = rawCloudFlag !== "0" && rawCloudFlag.toLowerCase() !== "false";

function kukuUiEntryManifestPlugin(): Plugin {
  return {
    name: "kuku-ui-entry-manifest",
    generateBundle(_options, bundle) {
      let entryJs = "";
      const entryChunks = new Set<string>();
      const cssSet = new Set<string>();
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === "chunk") {
          if (item.isEntry) {
            entryChunks.add(fileName);
            continue;
          }
          const facade = (item.facadeModuleId || "").replace(/\\/g, "/");
          const modules = (item.moduleIds || []).map((m) => m.replace(/\\/g, "/"));
          if (
            !modules.some((m) => m.endsWith("/src/boot.ts")) &&
            (facade.endsWith("/src/main.tsx") || modules.some((m) => m.endsWith("/src/main.tsx")))
          ) {
            entryJs = fileName;
          }
        } else if (item.type === "asset" && fileName.endsWith(".css")) {
          cssSet.add(fileName);
        }
      }
      if (!entryJs || entryChunks.has(entryJs)) {
        this.error(
          `kuku-ui-entry-manifest: failed to locate non-entry /src/main.tsx chunk (resolved=${entryJs || "<empty>"})`
        );
      }
      this.emitFile({
        type: "asset",
        fileName: "kuku-ui-entry.json",
        source: JSON.stringify(
          {
            entryJs,
            cssFiles: Array.from(cssSet),
          },
          null,
          2
        ),
      });
    },
  };
}

export default defineConfig(async () => ({
  base: "./",
  define: {
    __KUKU_CLOUD_ENABLED__: JSON.stringify(cloudEnabled),
    __KUKU_PRIVATE_EDITION__: JSON.stringify(privateEdition),
  },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [react(), tailwindcss(), kukuLegacyCssCompatPlugin(), kukuUiEntryManifestPlugin()],
  clearScreen: false,
  build: {
    target: ["es2020", "safari14", "chrome87"],
    cssTarget: ["safari14", "chrome87"],
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react-dom") || id.includes("node_modules/react/")) {
            return "vendor-react";
          }
          if (id.includes("node_modules/@tauri-apps/")) {
            return "vendor-tauri";
          }
          // A shared control may be used by both a dialog and the workspace.
          // Avoid assigning UI primitives to the first feature that imports them.
          if (
            id.includes("/src/components/ui/") ||
            id.includes("/src/lib/utils") ||
            id.includes("/src/components/ErrorBoundary") ||
            id.includes("/src/components/stagePanelKeys") ||
            id.includes("/src/components/DecisionDialog") ||
            id.includes("/src/components/KrSelect") ||
            id.includes("/src/components/Icons") ||
            id.includes("/src/components/WirelessSecondDisplayModal") ||
            id.includes("node_modules/lucide-react/") ||
            id.includes("node_modules/radix-ui/") ||
            id.includes("node_modules/@radix-ui/") ||
            id.includes("node_modules/class-variance-authority/") ||
            id.includes("node_modules/cn/")
          ) {
            return "ui-primitives";
          }
          if (id.includes("/src/i18n/")) {
            return "i18n-catalog";
          }
          if (
            id.includes("/src/components/SettingsCenterView") ||
            id.includes("/src/components/AboutAndFeedbackModal") ||
            id.includes("/src/components/CrashReportDialog")
          ) {
            return "remote-modals";
          }
          if (
            id.includes("/src/components/ScreenWallGridView") ||
            id.includes("/src/components/RemoteTerminalView") ||
            id.includes("/src/components/TransferToolsView")
          ) {
            return "remote-workspace";
          }
          if (
            id.includes("/src/components/MobileControlCenter") ||
            id.includes("/src/components/MobileKeyboardDock") ||
            id.includes("/src/components/MobileGestureGuide") ||
            id.includes("/src/components/TouchVirtualMouseOverlay")
          ) {
            return "remote-mobile-hud";
          }
          if (id.includes("/src/utils/") || id.includes("/src/api/")) {
            return "remote-utils";
          }
        },
      },
    },
  },
  server: {
    port: 1422,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1423,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
