import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { controllerPath } from "@mercuryworkshop/scramjet-controller/path";
import { scramjetPath } from "@mercuryworkshop/scramjet/path";

const epoxyPath = dirname(fileURLToPath(import.meta.resolve("@mercuryworkshop/epoxy-tls")));

export default {
  base: "/main/scramjet-assets/",
  plugins: [
    viteStaticCopy({
      structured: false,
      targets: [
        { src: `${scramjetPath}/scramjet.js`, dest: "scramjet" },
        { src: `${scramjetPath}/scramjet.wasm`, dest: "scramjet" },
        { src: `${controllerPath}/controller.api.js`, dest: "controller" },
        { src: `${controllerPath}/controller.inject.js`, dest: "controller" },
        { src: `${controllerPath}/controller.sw.js`, dest: "controller" },
        { src: `${epoxyPath}/epoxy.wasm`, dest: "." },
        { src: "LICENSES/SCRAMJET-AGPL-3.0.txt", dest: ".", rename: "AGPL-3.0.txt" },
        { src: "LICENSES/SCRAMJET-NOTICE.txt", dest: ".", rename: "NOTICE.txt" },
      ],
    }),
  ],
  build: {
    outDir: "main/scramjet-assets",
    emptyOutDir: true,
    rollupOptions: {
      input: "browser-scramjet.js",
      output: {
        entryFileNames: "scramjet.js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
};
