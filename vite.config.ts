import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { defineConfig, normalizePath, type HmrContext } from "vite";
import react from "@vitejs/plugin-react";
import { crx, defineManifest } from "@crxjs/vite-plugin";

const root = fileURLToPath(new URL("./apps/extension", import.meta.url));
const manifestPath = fileURLToPath(
  new URL("./apps/extension/manifest.json", import.meta.url),
);

export default defineConfig(({ command, mode }) => {
  const manifest = JSON.parse(
    readFileSync(manifestPath, "utf8"),
  ) as typeof import("./apps/extension/manifest.json");
  const extensionDev = command === "serve" && mode === "extension";
  const extensionBuild = command === "build" || extensionDev;
  return {
    root,
    base: "./",
    plugins: [
      react(),
      ...(extensionDev
        ? [
            {
              name: "workspace:manifest-reload",
              handleHotUpdate(context: HmrContext) {
                if (
                  normalizePath(context.file) === normalizePath(manifestPath)
                ) {
                  void context.server.restart();
                  return [];
                }
              },
            },
          ]
        : []),
      ...(extensionBuild
        ? [
            crx({
              manifest: defineManifest({
                ...manifest,
                manifest_version: 3,
                background: {
                  service_worker: "src/background/index.ts",
                  type: "module",
                },
                ...(extensionDev
                  ? {
                      host_permissions: ["http://localhost/*"],
                      content_security_policy: {
                        extension_pages:
                          "script-src 'self' http://localhost:5174; object-src 'self'",
                      },
                    }
                  : {}),
              }),
            }),
          ]
        : []),
    ],
    // manifest 由 CRXJS 转换后输出，不能放入原样复制的 public 目录。
    publicDir: "public",
    server: {
      host: "localhost",
      port: extensionDev ? 5174 : 5173,
      strictPort: true,
      hmr: { host: extensionDev ? "localhost" : "127.0.0.1" },
    },
    build: {
      outDir: fileURLToPath(
        new URL(
          extensionDev ? "./dist/extension-dev" : "./dist/extension",
          import.meta.url,
        ),
      ),
      emptyOutDir: true,
      target: "chrome116",
    },
  };
});
