import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

// 画面の版。番号は package.json の version、commit はビルド時点の短いコミットハッシュ（gitが無い環境では空）
const version = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;
function readCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

// Service Worker（sw.js）に、キャッシュするファイルの一覧と版を埋め込んで出力する
function serviceWorker() {
  return {
    name: "service-worker",
    apply: "build",
    generateBundle(_, bundle) {
      const publicFiles = ["manifest.webmanifest", "otter.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
      const files = ["index.html", ...Object.keys(bundle).filter((name) => name !== "index.html"), ...publicFiles];
      const template = readFileSync(new URL("./sw.template.js", import.meta.url), "utf8");
      const source = template
        .replace("__VERSION__", JSON.stringify(`${version}-${readCommit() || Date.now()}`))
        .replace("__FILES__", JSON.stringify([...new Set(files)]));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  root: ".",
  // GitHub Pages（https://<owner>.github.io/<repo>/）で配信する場合は VITE_BASE_PATH=/<repo>/ でビルドする
  base: process.env.VITE_BASE_PATH || "/",
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(readCommit()),
  },
  server: {
    port: 5173,
    proxy: {
      "/api": process.env.VITE_BACKEND_TARGET || "http://localhost:8080",
    },
  },
});
