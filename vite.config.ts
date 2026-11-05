import { fileURLToPath } from "node:url";
import { cpSync, readFileSync } from "node:fs";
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
  const outDir = fileURLToPath(
    new URL(
      extensionDev ? "./dist/extension-dev" : "./dist/extension",
      import.meta.url,
    ),
  );
  const publicDir = fileURLToPath(
    new URL("./apps/extension/public", import.meta.url),
  );
  return {
    root,
    base: "./",
    plugins: [
      react(),
      ...(extensionDev
        ? [
            {
              // Chrome 以 unpacked 方式从磁盘加载 dist/extension-dev，manifest 里的
              // __MSG_*__ 占位符要求 _locales 必须真实存在于该目录。Vite 的 publicDir
              // 在 serve 模式下只在内存中提供文件，不会写入磁盘，这里在 buildStart
              // （服务启动与每次重启）时把 public/ 复制过去。
              name: "workspace:copy-public-dev",
              buildStart() {
                cpSync(publicDir, outDir, { recursive: true });
              },
            },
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
      host: extensionDev ? "127.0.0.1" : "localhost",
      port: extensionDev ? 5174 : 5173,
      strictPort: true,
      hmr: { host: extensionDev ? "localhost" : "127.0.0.1" },
    },
    build: {
      outDir,
      emptyOutDir: true,
      target: "chrome116",
    },
  };
});
