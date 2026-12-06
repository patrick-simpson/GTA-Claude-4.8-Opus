var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// tools/assets/optimize.mjs
var optimize_exports = {};
__export(optimize_exports, {
  ROOT: () => ROOT,
  copyTranscoder: () => copyTranscoder,
  findToktx: () => findToktx,
  optimizeAssets: () => optimizeAssets,
  overlay: () => overlay,
  textureMode: () => textureMode
});
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NodeIO, PropertyType, Logger } from "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/node_modules/@gltf-transform/core/dist/index.js";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu } from "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/node_modules/@gltf-transform/extensions/dist/index.js";
import { dedup, prune, reorder, quantize, getTextureColorSpace, listTextureSlots } from "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/node_modules/@gltf-transform/functions/dist/index.js";
import { MeshoptDecoder, MeshoptEncoder } from "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/node_modules/meshoptimizer/index.js";
import sharp from "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/node_modules/sharp/dist/index.mjs";
function findToktx() {
  const exe = process.platform === "win32" ? "toktx.exe" : "toktx";
  const dirs = [
    process.env.KTX_BIN,
    ...String(process.env.PATH || "").split(path.delimiter),
    "C:/Users/User/KTX-Software/bin",
    "C:/Program Files/KTX-Software/bin",
    "/usr/local/bin",
    "/usr/bin"
  ].filter(Boolean);
  for (const d of dirs) {
    const f = path.join(d, exe);
    if (fs.existsSync(f)) return f;
  }
  return null;
}
function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    p.stderr.on("data", (d) => {
      err += d;
    });
    p.on("error", reject);
    p.on("close", (c) => c === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exit ${c}: ${err.slice(0, 400)}`)));
  });
}
function pool(n) {
  let active = 0;
  const waiting = [];
  const next = () => {
    while (active < n && waiting.length) {
      active++;
      waiting.shift()();
    }
  };
  return (fn) => new Promise((resolve, reject) => {
    waiting.push(() => fn().then(resolve, reject).finally(() => {
      active--;
      next();
    }));
    next();
  });
}
function etc1sLevels(name) {
  for (const [re, q, c] of CONFIG.etc1sLevels ?? []) if (new RegExp(re, "i").test(name)) return [q, c];
  return [255, 4];
}
function textureMode(name, slot) {
  const n = name.replace(/\.[^.]+$/, "");
  const normal = slot === "normalTexture" || /(_n|_bn|_nrm|normal)$/i.test(n);
  const uastc = !ETC1S_NAMES.test(n) && (normal || UASTC_NAMES.test(n));
  const srgb = slot ? slot === "baseColorTexture" || slot === "emissiveTexture" : SRGB_NAMES.test(n);
  return { mode: uastc ? "uastc" : "etc1s", srgb: normal ? false : srgb };
}
async function toKtx2(toktx, pngBytes, mode, srgb, tmp, ql = [255, 4]) {
  const id = sha(pngBytes, mode, String(srgb), ql.join());
  const inp = path.join(tmp, id + ".png"), outp = path.join(tmp, id + ".ktx2");
  fs.writeFileSync(inp, pngBytes);
  const common = ["--t2", "--genmipmap", "--assign_oetf", srgb ? "srgb" : "linear", "--assign_primaries", "none", "--threads", "2"];
  const enc = mode === "uastc" ? ["--encode", "uastc", "--uastc_quality", "2", ...UASTC_RDO > 0 ? ["--uastc_rdo_l", String(UASTC_RDO)] : [], "--zcmp", "18"] : ["--encode", "etc1s", "--clevel", String(ql[1]), "--qlevel", String(ql[0])];
  try {
    await run(toktx, [...common, ...enc, outp, inp]);
    return fs.readFileSync(outp);
  } finally {
    fs.rmSync(inp, { force: true });
    fs.rmSync(outp, { force: true });
  }
}
async function toPng(bytes, flip = false, alphaFrom = null) {
  let img = sharp(bytes, { failOn: "none" });
  if (alphaFrom) {
    const m = await sharp(alphaFrom, { failOn: "none" }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    const rgb = await sharp(bytes, { failOn: "none" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    img = sharp(rgb.data, { raw: { width: rgb.info.width, height: rgb.info.height, channels: rgb.info.channels } }).joinChannel(m.data, { raw: { width: m.info.width, height: m.info.height, channels: 1 } });
    return (flip ? img.flip() : img).png().toBuffer();
  }
  const meta = await img.metadata();
  if (meta.hasAlpha) {
    const st = await sharp(bytes, { failOn: "none" }).stats();
    if (st.channels[st.channels.length - 1].min === 255) img = img.removeAlpha();
  }
  return (flip ? img.flip() : img).png().toBuffer();
}
function getIO() {
  ioPromise ??= (async () => {
    await MeshoptDecoder.ready;
    await MeshoptEncoder.ready;
    return new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
  })();
  return ioPromise;
}
function uvsInRange(doc) {
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    for (const sem of p.listSemantics()) {
      if (!sem.startsWith("TEXCOORD_")) continue;
      const a = p.getAttribute(sem), mn = a.getMin([]), mx = a.getMax([]);
      if (mn.some((v) => v < 0) || mx.some((v) => v > 1)) return false;
    }
  }
  return true;
}
async function optimizeGlb(bytes, name, toktx, tmp, pend) {
  const io = await getIO();
  const doc = await io.readBinary(new Uint8Array(bytes));
  const info = { textures: 0 };
  await doc.transform(
    dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }),
    prune({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE], keepAttributes: true, keepLeaves: true }),
    reorder({ encoder: MeshoptEncoder })
  );
  const pattern = uvsInRange(doc) ? /^(NORMAL|COLOR_\d|TEXCOORD_\d)$/ : /^(NORMAL|COLOR_\d)$/;
  await doc.transform(quantize({ pattern, quantizeNormal: 10, quantizeColor: 12, quantizeTexcoord: 16 }));
  const textures = doc.getRoot().listTextures();
  if (textures.length && toktx) {
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    for (const tex of textures) {
      const img = tex.getImage();
      if (!img || tex.getMimeType() === "image/ktx2") continue;
      const slotName = listTextureSlots(tex)[0] ?? "";
      const m = textureMode(tex.getName() || name, slotName);
      const srgb = slotName ? m.srgb : getTextureColorSpace(tex) === "srgb";
      pend.push(toPng(Buffer.from(img)).then((png) => toKtx2(toktx, png, m.mode, srgb, tmp)).then((k) => {
        tex.setImage(new Uint8Array(k)).setMimeType("image/ktx2");
        info.textures++;
      }));
    }
    await Promise.all(pend.splice(0));
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { out: Buffer.from(await io.writeBinary(doc)), info };
}
async function optimizeAssets(o = {}) {
  const src = o.src ?? path.join(ROOT, "public", "models");
  const out = o.out ?? path.join(ROOT, "node_modules", ".cache", "pc-assets", "models");
  const cache = o.cache ?? path.join(ROOT, "node_modules", ".cache", "pc-assets", "store");
  const log = o.log ?? ((s) => console.log(s));
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(cache, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pc-ktx-"));
  const toktx = findToktx();
  if (!toktx) log("assets: toktx not found (set KTX_BIN or install KTX-Software): pictures stay as they are, models are still compressed");
  const files = fs.readdirSync(src).filter((f) => fs.statSync(path.join(src, f)).isFile()).filter((f) => !o.only || f.includes(o.only));
  for (const f of fs.readdirSync(out)) if (/\.(glb|ktx2)$/.test(f) && !files.some((s) => s === f || s.replace(/\.[^.]+$/, ".ktx2") === f || s.replace(/\.[^.]+$/, "_lo.ktx2") === f) && !o.only) fs.rmSync(path.join(out, f), { force: true });
  const limit = pool(Math.max(2, Math.floor(os.cpus().length / 2)));
  const manifest = { version: 1, files: {} };
  const tot = { glbIn: 0, glbOut: 0, texIn: 0, texOut: 0, cached: 0, made: 0 };
  const t0 = Date.now();
  await Promise.all(files.map((f) => limit(async () => {
    const full = path.join(src, f), ext = path.extname(f).toLowerCase();
    const bytes = fs.readFileSync(full);
    if (ext === ".glb") {
      const key = sha(bytes, VERSION, toktx ? "k" : "n", JSON.stringify(CONFIG)), cf = path.join(cache, `${f}.${key}`);
      let buf;
      if (!o.force && fs.existsSync(cf)) {
        buf = fs.readFileSync(cf);
        tot.cached++;
      } else {
        const r = await optimizeGlb(bytes, f, toktx, tmp, []);
        buf = r.out;
        fs.writeFileSync(cf, buf);
        tot.made++;
        for (const old of fs.readdirSync(cache)) if (old.startsWith(f + ".") && old !== path.basename(cf)) fs.rmSync(path.join(cache, old), { force: true });
      }
      fs.writeFileSync(path.join(out, f), buf);
      tot.glbIn += bytes.length;
      tot.glbOut += buf.length;
    } else if (toktx && /\.(webp|png|jpe?g)$/.test(ext) && !RAW.some((r) => r.test(f))) {
      const { mode, srgb } = textureMode(f);
      const am = ALPHA[f.replace(/\.[^.]+$/, "")], alphaFile = am && fs.readdirSync(src).find((x) => x.replace(/\.[^.]+$/, "") === am);
      const alphaBytes = alphaFile ? fs.readFileSync(path.join(src, alphaFile)) : null;
      const key = sha(bytes, VERSION, mode, String(srgb), etc1sLevels(f).join(), String(UASTC_RDO), alphaBytes ?? ""), cf = path.join(cache, `${f}.${key}.ktx2`);
      let buf;
      if (!o.force && fs.existsSync(cf)) {
        buf = fs.readFileSync(cf);
        tot.cached++;
      } else {
        buf = await toKtx2(toktx, await toPng(bytes, FLIP.test(f), alphaBytes), mode, srgb, tmp, etc1sLevels(f));
        fs.writeFileSync(cf, buf);
        tot.made++;
        for (const old of fs.readdirSync(cache)) if (old.startsWith(f + ".") && !old.startsWith(f + ".lo.") && old !== path.basename(cf)) fs.rmSync(path.join(cache, old), { force: true });
      }
      const kf = f.replace(/\.[^.]+$/, ".ktx2");
      fs.writeFileSync(path.join(out, kf), buf);
      manifest.files[f] = { ktx2: kf, mode, srgb, flipped: FLIP.test(f), bytes: buf.length, ...alphaFile ? { alphaFrom: alphaFile } : {} };
      if (mode === "uastc" && LOW_ETC1S && LOW_ETC1S.test(f.replace(/\.[^.]+$/, ""))) {
        const lk = sha(bytes, VERSION, "lo", String(srgb), alphaBytes ?? ""), lf = path.join(cache, `${f}.lo.${lk}.ktx2`);
        let lb;
        if (!o.force && fs.existsSync(lf)) lb = fs.readFileSync(lf);
        else {
          lb = await toKtx2(toktx, await toPng(bytes, FLIP.test(f), alphaBytes), "etc1s", srgb, tmp, [255, 5]);
          fs.writeFileSync(lf, lb);
          for (const old of fs.readdirSync(cache)) if (old.startsWith(f + ".lo.") && old !== path.basename(lf)) fs.rmSync(path.join(cache, old), { force: true });
        }
        const lo = f.replace(/\.[^.]+$/, "_lo.ktx2");
        fs.writeFileSync(path.join(out, lo), lb);
        Object.assign(manifest.files[f], { lo, loBytes: lb.length });
      }
      tot.texIn += bytes.length;
      tot.texOut += buf.length;
    }
  })));
  fs.writeFileSync(path.join(out, "ktx.json"), JSON.stringify(manifest));
  fs.rmSync(tmp, { recursive: true, force: true });
  log(`assets: ${files.length} files in ${((Date.now() - t0) / 1e3).toFixed(1)}s (${tot.made} made, ${tot.cached} cached); glb ${(tot.glbIn / 1e6).toFixed(1)} -> ${(tot.glbOut / 1e6).toFixed(1)} MB; pictures with a .ktx2 ${(tot.texIn / 1e6).toFixed(1)} -> ${(tot.texOut / 1e6).toFixed(1)} MB`);
  return { manifest, out, ...tot };
}
function overlay(out, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(out)) fs.copyFileSync(path.join(out, f), path.join(dest, f));
}
function copyTranscoder(root = ROOT) {
  const from = path.join(root, "node_modules", "three", "examples", "jsm", "libs", "basis"), to = path.join(root, "public", "basis");
  fs.mkdirSync(to, { recursive: true });
  for (const f of ["basis_transcoder.js", "basis_transcoder.wasm"]) {
    const a = path.join(from, f), b = path.join(to, f);
    if (!fs.existsSync(b) || fs.statSync(a).size !== fs.statSync(b).size) fs.copyFileSync(a, b);
  }
}
var __vite_injected_original_import_meta_url, HERE, ROOT, VERSION, CONFIG, RAW, FLIP, ETC1S_NAMES, UASTC_NAMES, SRGB_NAMES, ALPHA, UASTC_RDO, LOW_ETC1S, sha, ioPromise;
var init_optimize = __esm({
  async "tools/assets/optimize.mjs"() {
    "use strict";
    __vite_injected_original_import_meta_url = "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/tools/assets/optimize.mjs";
    HERE = path.dirname(fileURLToPath(__vite_injected_original_import_meta_url));
    ROOT = path.resolve(HERE, "..", "..");
    VERSION = "v3";
    CONFIG = JSON.parse(fs.readFileSync(path.join(HERE, "config.json"), "utf8"));
    RAW = CONFIG.raw.map((s) => new RegExp(s, "i"));
    FLIP = new RegExp(CONFIG.flip, "i");
    ETC1S_NAMES = new RegExp(CONFIG.etc1s, "i");
    UASTC_NAMES = new RegExp(CONFIG.uastc, "i");
    SRGB_NAMES = new RegExp(CONFIG.srgb, "i");
    ALPHA = CONFIG.alpha ?? {};
    UASTC_RDO = Number(CONFIG.uastcRdo ?? 0);
    LOW_ETC1S = CONFIG.lowEtc1s ? new RegExp(CONFIG.lowEtc1s, "i") : null;
    sha = (...parts) => {
      const h = crypto.createHash("sha1");
      for (const p of parts) h.update(p);
      return h.digest("hex").slice(0, 20);
    };
    if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(__vite_injected_original_import_meta_url)) {
      const a = process.argv.slice(2), opt = {};
      for (let i = 0; i < a.length; i++) {
        const k = a[i].replace(/^--/, "");
        opt[k] = a[i + 1] !== void 0 && !a[i + 1].startsWith("--") ? a[++i] : true;
      }
      copyTranscoder();
      const r = await optimizeAssets({ out: typeof opt.out === "string" ? path.resolve(opt.out) : void 0, only: typeof opt.only === "string" ? opt.only : void 0, force: !!opt.force });
      if (opt.verify) {
        const io = await getIO();
        for (const f of fs.readdirSync(r.out).filter((x) => x.endsWith(".glb"))) {
          const a2 = await io.read(path.join(r.out, f)), b2 = await io.read(path.join(ROOT, "public", "models", f));
          const names = (d) => [d.getRoot().listNodes().map((n) => n.getName()).sort().join("|"), d.getRoot().listMaterials().map((n) => n.getName()).sort().join("|"), d.getRoot().listMeshes().length, d.getRoot().listSkins().length].join("#");
          if (names(a2) !== names(b2)) {
            console.log("MISMATCH", f);
            process.exitCode = 1;
          }
        }
        console.log("verify done");
      }
    }
  }
});

// vite.config.ts
import { defineConfig } from "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/node_modules/vite/dist/node/index.js";
import fs2 from "node:fs";
import { fileURLToPath as fileURLToPath2 } from "node:url";
import { execSync } from "node:child_process";
var __vite_injected_original_import_meta_url2 = "file:///C:/Users/User/Documents/GitHub/GTA-Claude-4.8-Opus/.claude/worktrees/agent-ac2270aecd60d2162/vite.config.ts";
var models = fileURLToPath2(new URL("./public/models", __vite_injected_original_import_meta_url2));
var sizesOf = (dir) => Object.fromEntries(fs2.readdirSync(dir).map((f) => [f, fs2.statSync(`${dir}/${f}`).size]));
var pipeline = await init_optimize().then(() => optimize_exports);
pipeline.copyTranscoder();
var optimized = process.argv.includes("build") && process.env.ASSETS_OPT !== "0" ? await pipeline.optimizeAssets() : null;
var art = fileURLToPath2(new URL("./public/textures/art", __vite_injected_original_import_meta_url2));
var optimizedArt = optimized ? await pipeline.optimizeAssets({ src: art, out: fileURLToPath2(new URL("./node_modules/.cache/pc-assets/art", __vite_injected_original_import_meta_url2)) }) : null;
var modelBytes = { ...sizesOf(models), ...optimized ? sizesOf(optimized.out) : {}, ...optimizedArt ? sizesOf(optimizedArt.out) : {} };
var ktxFiles = Object.fromEntries([optimized, optimizedArt].flatMap((r) => r ? Object.entries(r.manifest.files).flatMap(([k, v]) => [[k, v.ktx2], ...v.lo ? [[`${k}@lo`, v.lo]] : []]) : []));
var buildId = process.env.GITHUB_SHA || process.env.BUILD_ID || String(Date.now());
function buildNews() {
  let msg = "";
  if (process.env.BUILD_TITLE !== void 0) msg = `${process.env.BUILD_TITLE}

${process.env.BUILD_NOTES ?? ""}`;
  else {
    try {
      msg = execSync("git log -1 --format=%B", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5e3 });
    } catch {
      return { title: "", notes: "" };
    }
  }
  const lines = msg.replace(/\r/g, "").split("\n").filter((l) => !/^[A-Za-z][A-Za-z-]*-by:\s/i.test(l.trim()) && !/^Change-Id:/i.test(l.trim()));
  const title = (lines.shift() ?? "").trim().slice(0, 140);
  const notes = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1600);
  return { title, notes };
}
var news = buildNews();
var paintHash = (await import("node:crypto")).createHash("sha1").update(["src/world/textures.ts", "src/world/plan.ts", "src/world/shopSigns.ts"].map((f) => fs2.readFileSync(fileURLToPath2(new URL("./" + f, __vite_injected_original_import_meta_url2)), "utf8").replace(/\r/g, "")).join("\n")).digest("hex").slice(0, 16);
var vite_config_default = defineConfig({
  base: "./",
  define: { __MODEL_BYTES__: JSON.stringify(modelBytes), __KTX__: JSON.stringify(ktxFiles), __BUILD_ID__: JSON.stringify(buildId), __BUILD_NEWS__: JSON.stringify(news), __PAINT_HASH__: JSON.stringify(paintHash) },
  plugins: [{
    name: "asset-pipeline",
    closeBundle() {
      if (optimized) pipeline.overlay(optimized.out, fileURLToPath2(new URL("./dist/models", __vite_injected_original_import_meta_url2)));
      if (optimizedArt) pipeline.overlay(optimizedArt.out, fileURLToPath2(new URL("./dist/textures/art", __vite_injected_original_import_meta_url2)));
    }
  }, {
    name: "version-stamp",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ id: buildId, title: news.title, notes: news.notes }) });
    }
  }, {
    // The game's script is a dynamic import of the small entry script (src/main.ts), so the page would only learn
    // its address after running that one. Name it in the page itself and the two are fetched side by side.
    name: "preload-game",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const game = Object.values(ctx.bundle ?? {}).find((c) => c.type === "chunk" && c.isDynamicEntry && c.name === "boot");
        return game ? html.replace("</head>", `  <link rel="modulepreload" crossorigin href="./${game.fileName}">
</head>`) : html;
      }
    }
  }],
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
    minify: true,
    target: "es2020",
    chunkSizeWarningLimit: 1500
  },
  server: { port: 5173, host: true }
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidG9vbHMvYXNzZXRzL29wdGltaXplLm1qcyIsICJ2aXRlLmNvbmZpZy50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXFVzZXJcXFxcRG9jdW1lbnRzXFxcXEdpdEh1YlxcXFxHVEEtQ2xhdWRlLTQuOC1PcHVzXFxcXC5jbGF1ZGVcXFxcd29ya3RyZWVzXFxcXGFnZW50LWFjMjI3MGFlY2Q2MGQyMTYyXFxcXHRvb2xzXFxcXGFzc2V0c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcVXNlclxcXFxEb2N1bWVudHNcXFxcR2l0SHViXFxcXEdUQS1DbGF1ZGUtNC44LU9wdXNcXFxcLmNsYXVkZVxcXFx3b3JrdHJlZXNcXFxcYWdlbnQtYWMyMjcwYWVjZDYwZDIxNjJcXFxcdG9vbHNcXFxcYXNzZXRzXFxcXG9wdGltaXplLm1qc1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvVXNlci9Eb2N1bWVudHMvR2l0SHViL0dUQS1DbGF1ZGUtNC44LU9wdXMvLmNsYXVkZS93b3JrdHJlZXMvYWdlbnQtYWMyMjcwYWVjZDYwZDIxNjIvdG9vbHMvYXNzZXRzL29wdGltaXplLm1qc1wiOy8vIFRoZSBhc3NldCBwaXBlbGluZSAoc2VlIHRvb2xzL2Fzc2V0cy9SRUFETUUubWQpLiBTb3VyY2VzIHN0YXkgaW4gcHVibGljL21vZGVsczsgdGhpcyBtYWtlcyB0aGUgc21hbGxlciBjb3BpZXMgdGhlXHJcbi8vIHByb2R1Y3Rpb24gYnVpbGQgc2hpcHM6XHJcbi8vICAgZXZlcnkgLmdsYiAgICAgIC0+IG1lc2hvcHQgY29tcHJlc3NlZCwgbm9ybWFscyAvIGNvbG91cnMgLyB0ZXh0dXJlIGNvb3JkaW5hdGVzIHF1YW50aXplZCwgZHVwbGljYXRlIGJ1ZmZlcnMgbWVyZ2VkXHJcbi8vICAgICAgICAgICAgICAgICAgICAgIChwb3NpdGlvbnMgc3RheSBmbG9hdDMyIGFuZCBubyBub2RlIGlzIHRvdWNoZWQ6IHRoZSBnYW1lIHJlYWRzIGdlb21ldHJ5IGlnbm9yaW5nIG5vZGUgdHJhbnNmb3JtcylcclxuLy8gICAgICAgICAgICAgICAgICAgICAgZW1iZWRkZWQgdGV4dHVyZXMgKG5vbmUgdG9kYXkpIC0+IEtUWDIgKEtIUl90ZXh0dXJlX2Jhc2lzdSlcclxuLy8gICBldmVyeSBwaWN0dXJlICAgLT4gYSAua3R4MiBiZXNpZGUgaXQgKG1pcG1hcHM7IFVBU1RDIGZvciBub3JtYWxzLCBtYXNrcywgbG9nb3MgYW5kIHNpZ25zLCBFVEMxUyBmb3IgY29sb3VyIGFuZFxyXG4vLyAgICAgICAgICAgICAgICAgICAgICBvY2NsdXNpb24pLCB1bmxlc3MgaXQgaXMgb24gdGhlIGByYXdgIGxpc3Qgb2YgdG9vbHMvYXNzZXRzL2NvbmZpZy5qc29uIChyZWFkIHBpeGVsIGJ5IHBpeGVsKVxyXG4vLyAgIGt0eC5qc29uICAgICAgICAtPiB3aGF0IGdvdCBhIC5rdHgyLCBmb3IgdGhlIGxvYWRlciAoc3JjL2NvcmUva3R4LnRzKVxyXG4vLyBSZXN1bHRzIGFyZSBjYWNoZWQgYnkgY29udGVudCBoYXNoIGluIG5vZGVfbW9kdWxlcy8uY2FjaGUvcGMtYXNzZXRzLCBzbyBhIGJ1aWxkIG9ubHkgcGF5cyBmb3Igd2hhdCBjaGFuZ2VkLlxyXG4vL1xyXG4vLyAgIG5vZGUgdG9vbHMvYXNzZXRzL29wdGltaXplLm1qcyAgICAgICAgICAgICAgICAgICAgICAgICBldmVyeXRoaW5nIC0+IG5vZGVfbW9kdWxlcy8uY2FjaGUvcGMtYXNzZXRzL21vZGVsc1xyXG4vLyAgIG5vZGUgdG9vbHMvYXNzZXRzL29wdGltaXplLm1qcyAtLW91dCBzb21lL2RpciAtLW9ubHkgY2l2aWMgLS1mb3JjZVxyXG4vLyB2aXRlLmNvbmZpZy50cyBjYWxscyBvcHRpbWl6ZUFzc2V0cygpIGZvciBgdml0ZSBidWlsZGAgYW5kIGNvcGllcyB0aGUgcmVzdWx0IG92ZXIgZGlzdC9tb2RlbHMgKGNsb3NlQnVuZGxlKS5cclxuLy8gQVNTRVRTX09QVD0wIHNraXBzIGFsbCBvZiBpdCAodGhlIGJ1aWxkIHRoZW4gc2hpcHMgdGhlIG9yaWdpbmFscykuXHJcblxyXG5pbXBvcnQgZnMgZnJvbSAnbm9kZTpmcyc7XHJcbmltcG9ydCBvcyBmcm9tICdub2RlOm9zJztcclxuaW1wb3J0IHBhdGggZnJvbSAnbm9kZTpwYXRoJztcclxuaW1wb3J0IGNyeXB0byBmcm9tICdub2RlOmNyeXB0byc7XHJcbmltcG9ydCB7IHNwYXduIH0gZnJvbSAnbm9kZTpjaGlsZF9wcm9jZXNzJztcclxuaW1wb3J0IHsgZmlsZVVSTFRvUGF0aCB9IGZyb20gJ25vZGU6dXJsJztcclxuaW1wb3J0IHsgTm9kZUlPLCBQcm9wZXJ0eVR5cGUsIExvZ2dlciB9IGZyb20gJ0BnbHRmLXRyYW5zZm9ybS9jb3JlJztcclxuaW1wb3J0IHsgQUxMX0VYVEVOU0lPTlMsIEVYVE1lc2hvcHRDb21wcmVzc2lvbiwgS0hSVGV4dHVyZUJhc2lzdSB9IGZyb20gJ0BnbHRmLXRyYW5zZm9ybS9leHRlbnNpb25zJztcclxuaW1wb3J0IHsgZGVkdXAsIHBydW5lLCByZW9yZGVyLCBxdWFudGl6ZSwgZ2V0VGV4dHVyZUNvbG9yU3BhY2UsIGxpc3RUZXh0dXJlU2xvdHMgfSBmcm9tICdAZ2x0Zi10cmFuc2Zvcm0vZnVuY3Rpb25zJztcclxuaW1wb3J0IHsgTWVzaG9wdERlY29kZXIsIE1lc2hvcHRFbmNvZGVyIH0gZnJvbSAnbWVzaG9wdGltaXplcic7XHJcbmltcG9ydCBzaGFycCBmcm9tICdzaGFycCc7XHJcblxyXG5jb25zdCBIRVJFID0gcGF0aC5kaXJuYW1lKGZpbGVVUkxUb1BhdGgoaW1wb3J0Lm1ldGEudXJsKSk7XHJcbmV4cG9ydCBjb25zdCBST09UID0gcGF0aC5yZXNvbHZlKEhFUkUsICcuLicsICcuLicpO1xyXG4vKiogQnVtcCB0byB0aHJvdyB0aGUgY2FjaGUgYXdheSB3aGVuIHRoZSBzZXR0aW5ncyBiZWxvdyBjaGFuZ2UuICovXHJcbmNvbnN0IFZFUlNJT04gPSAndjMnO1xyXG5jb25zdCBDT05GSUcgPSBKU09OLnBhcnNlKGZzLnJlYWRGaWxlU3luYyhwYXRoLmpvaW4oSEVSRSwgJ2NvbmZpZy5qc29uJyksICd1dGY4JykpO1xyXG5jb25zdCBSQVcgPSBDT05GSUcucmF3Lm1hcCgocykgPT4gbmV3IFJlZ0V4cChzLCAnaScpKTtcclxuY29uc3QgRkxJUCA9IG5ldyBSZWdFeHAoQ09ORklHLmZsaXAsICdpJyk7XHJcbmNvbnN0IEVUQzFTX05BTUVTID0gbmV3IFJlZ0V4cChDT05GSUcuZXRjMXMsICdpJyksIFVBU1RDX05BTUVTID0gbmV3IFJlZ0V4cChDT05GSUcudWFzdGMsICdpJyksIFNSR0JfTkFNRVMgPSBuZXcgUmVnRXhwKENPTkZJRy5zcmdiLCAnaScpO1xyXG4vKiogYGFscGhhYCBpbiBjb25maWcuanNvbjogcGljdHVyZSBuYW1lIC0+IHRoZSBtYXNrIHdob3NlIHJlZCBjaGFubmVsIGJlY29tZXMgaXRzIGFscGhhIGluIHRoZSAua3R4MiAod2hhdCB0aGUgZ2FtZSBkaWQgaW4gSlMpLiAqL1xyXG5jb25zdCBBTFBIQSA9IENPTkZJRy5hbHBoYSA/PyB7fTtcclxuLyoqIFVBU1RDIHJhdGUtZGlzdG9ydGlvbiBsYW1iZGEgKHNtYWxsZXIgenN0ZCBmaWxlcyBmb3IgYSBsaXR0bGUgZXJyb3I7IDAgPSBvZmYpLiAqL1xyXG5jb25zdCBVQVNUQ19SRE8gPSBOdW1iZXIoQ09ORklHLnVhc3RjUmRvID8/IDApO1xyXG4vKiogYGxvd0V0YzFzYCBpbiBjb25maWcuanNvbjogVUFTVEMgcGljdHVyZXMgdGhhdCBhbHNvIGdldCBhIHNtYWxsIEVUQzFTIGNvcHksIDxuYW1lPl9sby5rdHgyLCBmb3IgdGhlIGxvdyBwcmVzZXQgKHBob25lcyBvbiBhIGRhdGEgcGxhbikuICovXHJcbmNvbnN0IExPV19FVEMxUyA9IENPTkZJRy5sb3dFdGMxcyA/IG5ldyBSZWdFeHAoQ09ORklHLmxvd0V0YzFzLCAnaScpIDogbnVsbDtcclxuXHJcbi8qKiB0b2t0eDogS1RYX0JJTiwgdGhlIFBBVEgsIG9yIHdoZXJlIHRoZSBpbnN0YWxsZXJzIHB1dCBpdC4gKi9cclxuZXhwb3J0IGZ1bmN0aW9uIGZpbmRUb2t0eCgpIHtcclxuICBjb25zdCBleGUgPSBwcm9jZXNzLnBsYXRmb3JtID09PSAnd2luMzInID8gJ3Rva3R4LmV4ZScgOiAndG9rdHgnO1xyXG4gIGNvbnN0IGRpcnMgPSBbcHJvY2Vzcy5lbnYuS1RYX0JJTiwgLi4uU3RyaW5nKHByb2Nlc3MuZW52LlBBVEggfHwgJycpLnNwbGl0KHBhdGguZGVsaW1pdGVyKSxcclxuICAgICdDOi9Vc2Vycy9Vc2VyL0tUWC1Tb2Z0d2FyZS9iaW4nLCAnQzovUHJvZ3JhbSBGaWxlcy9LVFgtU29mdHdhcmUvYmluJywgJy91c3IvbG9jYWwvYmluJywgJy91c3IvYmluJ10uZmlsdGVyKEJvb2xlYW4pO1xyXG4gIGZvciAoY29uc3QgZCBvZiBkaXJzKSB7IGNvbnN0IGYgPSBwYXRoLmpvaW4oZCwgZXhlKTsgaWYgKGZzLmV4aXN0c1N5bmMoZikpIHJldHVybiBmOyB9XHJcbiAgcmV0dXJuIG51bGw7XHJcbn1cclxuXHJcbmNvbnN0IHNoYSA9ICguLi5wYXJ0cykgPT4geyBjb25zdCBoID0gY3J5cHRvLmNyZWF0ZUhhc2goJ3NoYTEnKTsgZm9yIChjb25zdCBwIG9mIHBhcnRzKSBoLnVwZGF0ZShwKTsgcmV0dXJuIGguZGlnZXN0KCdoZXgnKS5zbGljZSgwLCAyMCk7IH07XHJcblxyXG5mdW5jdGlvbiBydW4oY21kLCBhcmdzKSB7XHJcbiAgcmV0dXJuIG5ldyBQcm9taXNlKChyZXNvbHZlLCByZWplY3QpID0+IHtcclxuICAgIGNvbnN0IHAgPSBzcGF3bihjbWQsIGFyZ3MsIHsgc3RkaW86IFsnaWdub3JlJywgJ2lnbm9yZScsICdwaXBlJ10sIHdpbmRvd3NIaWRlOiB0cnVlIH0pO1xyXG4gICAgbGV0IGVyciA9ICcnO1xyXG4gICAgcC5zdGRlcnIub24oJ2RhdGEnLCAoZCkgPT4geyBlcnIgKz0gZDsgfSk7XHJcbiAgICBwLm9uKCdlcnJvcicsIHJlamVjdCk7XHJcbiAgICBwLm9uKCdjbG9zZScsIChjKSA9PiAoYyA9PT0gMCA/IHJlc29sdmUoKSA6IHJlamVjdChuZXcgRXJyb3IoYCR7cGF0aC5iYXNlbmFtZShjbWQpfSBleGl0ICR7Y306ICR7ZXJyLnNsaWNlKDAsIDQwMCl9YCkpKSk7XHJcbiAgfSk7XHJcbn1cclxuXHJcbi8qKiBQb29sIG9mIGBuYCBhdCBhIHRpbWUuICovXHJcbmZ1bmN0aW9uIHBvb2wobikge1xyXG4gIGxldCBhY3RpdmUgPSAwOyBjb25zdCB3YWl0aW5nID0gW107XHJcbiAgY29uc3QgbmV4dCA9ICgpID0+IHsgd2hpbGUgKGFjdGl2ZSA8IG4gJiYgd2FpdGluZy5sZW5ndGgpIHsgYWN0aXZlKys7IHdhaXRpbmcuc2hpZnQoKSgpOyB9IH07XHJcbiAgcmV0dXJuIChmbikgPT4gbmV3IFByb21pc2UoKHJlc29sdmUsIHJlamVjdCkgPT4ge1xyXG4gICAgd2FpdGluZy5wdXNoKCgpID0+IGZuKCkudGhlbihyZXNvbHZlLCByZWplY3QpLmZpbmFsbHkoKCkgPT4geyBhY3RpdmUtLTsgbmV4dCgpOyB9KSk7XHJcbiAgICBuZXh0KCk7XHJcbiAgfSk7XHJcbn1cclxuXHJcbi8qKiBFVEMxUyBbcWxldmVsLCBjbGV2ZWxdIGZvciBhIHN0YW5kYWxvbmUgcGljdHVyZTogYGV0YzFzTGV2ZWxzYCBpbiBjb25maWcuanNvbiBtYXBzIGEgbmFtZSByZWdleCB0byB0aGVtIChkZWZhdWx0IDI1NSwgNCkuICovXHJcbmZ1bmN0aW9uIGV0YzFzTGV2ZWxzKG5hbWUpIHtcclxuICBmb3IgKGNvbnN0IFtyZSwgcSwgY10gb2YgQ09ORklHLmV0YzFzTGV2ZWxzID8/IFtdKSBpZiAobmV3IFJlZ0V4cChyZSwgJ2knKS50ZXN0KG5hbWUpKSByZXR1cm4gW3EsIGNdO1xyXG4gIHJldHVybiBbMjU1LCA0XTtcclxufVxyXG5cclxuLyoqIFdoaWNoIGJhc2lzIG1vZGUgYW5kIGNvbG91ciBzcGFjZSBhIHBpY3R1cmUgZ2V0cywgZnJvbSBpdHMgbmFtZSAoc3RhbmRhbG9uZSBmaWxlcykgb3IgdGhlIHNsb3QgaXQgZmlsbHMgKGdsVEYpLiAqL1xyXG5leHBvcnQgZnVuY3Rpb24gdGV4dHVyZU1vZGUobmFtZSwgc2xvdCkge1xyXG4gIGNvbnN0IG4gPSBuYW1lLnJlcGxhY2UoL1xcLlteLl0rJC8sICcnKTtcclxuICBjb25zdCBub3JtYWwgPSBzbG90ID09PSAnbm9ybWFsVGV4dHVyZScgfHwgLyhfbnxfYm58X25ybXxub3JtYWwpJC9pLnRlc3Qobik7XHJcbiAgY29uc3QgdWFzdGMgPSAhRVRDMVNfTkFNRVMudGVzdChuKSAmJiAobm9ybWFsIHx8IFVBU1RDX05BTUVTLnRlc3QobikpO1xyXG4gIGNvbnN0IHNyZ2IgPSBzbG90ID8gKHNsb3QgPT09ICdiYXNlQ29sb3JUZXh0dXJlJyB8fCBzbG90ID09PSAnZW1pc3NpdmVUZXh0dXJlJykgOiBTUkdCX05BTUVTLnRlc3Qobik7XHJcbiAgcmV0dXJuIHsgbW9kZTogdWFzdGMgPyAndWFzdGMnIDogJ2V0YzFzJywgc3JnYjogbm9ybWFsID8gZmFsc2UgOiBzcmdiIH07XHJcbn1cclxuXHJcbi8qKiBBIHBpY3R1cmUncyBieXRlcyBhcyBLVFgyIHdpdGggbWlwbWFwcy4gYHBuZ2AgaXMgd2hhdCB0b2t0eCByZWFkcy4gKi9cclxuYXN5bmMgZnVuY3Rpb24gdG9LdHgyKHRva3R4LCBwbmdCeXRlcywgbW9kZSwgc3JnYiwgdG1wLCBxbCA9IFsyNTUsIDRdKSB7XHJcbiAgY29uc3QgaWQgPSBzaGEocG5nQnl0ZXMsIG1vZGUsIFN0cmluZyhzcmdiKSwgcWwuam9pbigpKTtcclxuICBjb25zdCBpbnAgPSBwYXRoLmpvaW4odG1wLCBpZCArICcucG5nJyksIG91dHAgPSBwYXRoLmpvaW4odG1wLCBpZCArICcua3R4MicpO1xyXG4gIGZzLndyaXRlRmlsZVN5bmMoaW5wLCBwbmdCeXRlcyk7XHJcbiAgY29uc3QgY29tbW9uID0gWyctLXQyJywgJy0tZ2VubWlwbWFwJywgJy0tYXNzaWduX29ldGYnLCBzcmdiID8gJ3NyZ2InIDogJ2xpbmVhcicsICctLWFzc2lnbl9wcmltYXJpZXMnLCAnbm9uZScsICctLXRocmVhZHMnLCAnMiddO1xyXG4gIGNvbnN0IGVuYyA9IG1vZGUgPT09ICd1YXN0YycgPyBbJy0tZW5jb2RlJywgJ3Vhc3RjJywgJy0tdWFzdGNfcXVhbGl0eScsICcyJywgLi4uKFVBU1RDX1JETyA+IDAgPyBbJy0tdWFzdGNfcmRvX2wnLCBTdHJpbmcoVUFTVENfUkRPKV0gOiBbXSksICctLXpjbXAnLCAnMTgnXSA6IFsnLS1lbmNvZGUnLCAnZXRjMXMnLCAnLS1jbGV2ZWwnLCBTdHJpbmcocWxbMV0pLCAnLS1xbGV2ZWwnLCBTdHJpbmcocWxbMF0pXTtcclxuICB0cnkgeyBhd2FpdCBydW4odG9rdHgsIFsuLi5jb21tb24sIC4uLmVuYywgb3V0cCwgaW5wXSk7IHJldHVybiBmcy5yZWFkRmlsZVN5bmMob3V0cCk7IH0gZmluYWxseSB7IGZzLnJtU3luYyhpbnAsIHsgZm9yY2U6IHRydWUgfSk7IGZzLnJtU3luYyhvdXRwLCB7IGZvcmNlOiB0cnVlIH0pOyB9XHJcbn1cclxuXHJcbi8qKiBBbnkgcGljdHVyZSAod2VicCwgcG5nLCBqcGcpIGFzIDgtYml0IFBORyBmb3IgdG9rdHg7IGFscGhhIGRyb3BwZWQgd2hlbiBpdCBpcyBmdWxseSBvcGFxdWUuICovXHJcbmFzeW5jIGZ1bmN0aW9uIHRvUG5nKGJ5dGVzLCBmbGlwID0gZmFsc2UsIGFscGhhRnJvbSA9IG51bGwpIHtcclxuICBsZXQgaW1nID0gc2hhcnAoYnl0ZXMsIHsgZmFpbE9uOiAnbm9uZScgfSk7XHJcbiAgaWYgKGFscGhhRnJvbSkge1xyXG4gICAgY29uc3QgbSA9IGF3YWl0IHNoYXJwKGFscGhhRnJvbSwgeyBmYWlsT246ICdub25lJyB9KS5leHRyYWN0Q2hhbm5lbCgwKS5yYXcoKS50b0J1ZmZlcih7IHJlc29sdmVXaXRoT2JqZWN0OiB0cnVlIH0pO1xyXG4gICAgLy8gVHdvIHBhc3Nlczogc2hhcnAgcnVucyByZW1vdmVBbHBoYSBhZnRlciBqb2luQ2hhbm5lbCB3aXRoaW4gb25lIHBpcGVsaW5lLCB3aGljaCB3b3VsZCBkcm9wIHRoZSBuZXcgYWxwaGEgYWdhaW4uXHJcbiAgICBjb25zdCByZ2IgPSBhd2FpdCBzaGFycChieXRlcywgeyBmYWlsT246ICdub25lJyB9KS5yZW1vdmVBbHBoYSgpLnJhdygpLnRvQnVmZmVyKHsgcmVzb2x2ZVdpdGhPYmplY3Q6IHRydWUgfSk7XHJcbiAgICBpbWcgPSBzaGFycChyZ2IuZGF0YSwgeyByYXc6IHsgd2lkdGg6IHJnYi5pbmZvLndpZHRoLCBoZWlnaHQ6IHJnYi5pbmZvLmhlaWdodCwgY2hhbm5lbHM6IHJnYi5pbmZvLmNoYW5uZWxzIH0gfSlcclxuICAgICAgLmpvaW5DaGFubmVsKG0uZGF0YSwgeyByYXc6IHsgd2lkdGg6IG0uaW5mby53aWR0aCwgaGVpZ2h0OiBtLmluZm8uaGVpZ2h0LCBjaGFubmVsczogMSB9IH0pO1xyXG4gICAgcmV0dXJuIChmbGlwID8gaW1nLmZsaXAoKSA6IGltZykucG5nKCkudG9CdWZmZXIoKTtcclxuICB9XHJcbiAgY29uc3QgbWV0YSA9IGF3YWl0IGltZy5tZXRhZGF0YSgpO1xyXG4gIGlmIChtZXRhLmhhc0FscGhhKSB7XHJcbiAgICBjb25zdCBzdCA9IGF3YWl0IHNoYXJwKGJ5dGVzLCB7IGZhaWxPbjogJ25vbmUnIH0pLnN0YXRzKCk7XHJcbiAgICBpZiAoc3QuY2hhbm5lbHNbc3QuY2hhbm5lbHMubGVuZ3RoIC0gMV0ubWluID09PSAyNTUpIGltZyA9IGltZy5yZW1vdmVBbHBoYSgpO1xyXG4gIH1cclxuICByZXR1cm4gKGZsaXAgPyBpbWcuZmxpcCgpIDogaW1nKS5wbmcoKS50b0J1ZmZlcigpO1xyXG59XHJcblxyXG5sZXQgaW9Qcm9taXNlO1xyXG5mdW5jdGlvbiBnZXRJTygpIHtcclxuICBpb1Byb21pc2UgPz89IChhc3luYyAoKSA9PiB7XHJcbiAgICBhd2FpdCBNZXNob3B0RGVjb2Rlci5yZWFkeTsgYXdhaXQgTWVzaG9wdEVuY29kZXIucmVhZHk7XHJcbiAgICByZXR1cm4gbmV3IE5vZGVJTygpLnNldExvZ2dlcihuZXcgTG9nZ2VyKExvZ2dlci5WZXJib3NpdHkuV0FSTikpLnJlZ2lzdGVyRXh0ZW5zaW9ucyhBTExfRVhURU5TSU9OUykucmVnaXN0ZXJEZXBlbmRlbmNpZXMoeyAnbWVzaG9wdC5kZWNvZGVyJzogTWVzaG9wdERlY29kZXIsICdtZXNob3B0LmVuY29kZXInOiBNZXNob3B0RW5jb2RlciB9KTtcclxuICB9KSgpO1xyXG4gIHJldHVybiBpb1Byb21pc2U7XHJcbn1cclxuXHJcbi8qKiBBcmUgYWxsIG9mIHRoaXMgZG9jdW1lbnQncyB0ZXh0dXJlIGNvb3JkaW5hdGVzIGluc2lkZSBbMCwxXT8gKE1peGVkIHR5cGVzIHdvdWxkIGJyZWFrIGEgbWVyZ2Ugb2YgaXRzIGdlb21ldHJpZXMuKSAqL1xyXG5mdW5jdGlvbiB1dnNJblJhbmdlKGRvYykge1xyXG4gIGZvciAoY29uc3QgbWVzaCBvZiBkb2MuZ2V0Um9vdCgpLmxpc3RNZXNoZXMoKSkgZm9yIChjb25zdCBwIG9mIG1lc2gubGlzdFByaW1pdGl2ZXMoKSkge1xyXG4gICAgZm9yIChjb25zdCBzZW0gb2YgcC5saXN0U2VtYW50aWNzKCkpIHtcclxuICAgICAgaWYgKCFzZW0uc3RhcnRzV2l0aCgnVEVYQ09PUkRfJykpIGNvbnRpbnVlO1xyXG4gICAgICBjb25zdCBhID0gcC5nZXRBdHRyaWJ1dGUoc2VtKSwgbW4gPSBhLmdldE1pbihbXSksIG14ID0gYS5nZXRNYXgoW10pO1xyXG4gICAgICBpZiAobW4uc29tZSgodikgPT4gdiA8IDApIHx8IG14LnNvbWUoKHYpID0+IHYgPiAxKSkgcmV0dXJuIGZhbHNlO1xyXG4gICAgfVxyXG4gIH1cclxuICByZXR1cm4gdHJ1ZTtcclxufVxyXG5cclxuYXN5bmMgZnVuY3Rpb24gb3B0aW1pemVHbGIoYnl0ZXMsIG5hbWUsIHRva3R4LCB0bXAsIHBlbmQpIHtcclxuICBjb25zdCBpbyA9IGF3YWl0IGdldElPKCk7XHJcbiAgY29uc3QgZG9jID0gYXdhaXQgaW8ucmVhZEJpbmFyeShuZXcgVWludDhBcnJheShieXRlcykpO1xyXG4gIGNvbnN0IGluZm8gPSB7IHRleHR1cmVzOiAwIH07XHJcbiAgLy8gT25seSBhY2Nlc3NvcnMgYW5kIHRleHR1cmVzIGFyZSBtZXJnZWQgb3IgZHJvcHBlZDogdGhlIGdhbWUgZmluZHMgbWF0ZXJpYWxzLCBtZXNoZXMgYW5kIGVtcHRpZXMgYnkgbmFtZS5cclxuICBhd2FpdCBkb2MudHJhbnNmb3JtKFxyXG4gICAgZGVkdXAoeyBwcm9wZXJ0eVR5cGVzOiBbUHJvcGVydHlUeXBlLkFDQ0VTU09SLCBQcm9wZXJ0eVR5cGUuVEVYVFVSRV0gfSksXHJcbiAgICBwcnVuZSh7IHByb3BlcnR5VHlwZXM6IFtQcm9wZXJ0eVR5cGUuQUNDRVNTT1IsIFByb3BlcnR5VHlwZS5URVhUVVJFXSwga2VlcEF0dHJpYnV0ZXM6IHRydWUsIGtlZXBMZWF2ZXM6IHRydWUgfSksXHJcbiAgICByZW9yZGVyKHsgZW5jb2RlcjogTWVzaG9wdEVuY29kZXIgfSksXHJcbiAgKTtcclxuICBjb25zdCBwYXR0ZXJuID0gdXZzSW5SYW5nZShkb2MpID8gL14oTk9STUFMfENPTE9SX1xcZHxURVhDT09SRF9cXGQpJC8gOiAvXihOT1JNQUx8Q09MT1JfXFxkKSQvO1xyXG4gIC8vIFBvc2l0aW9ucyBhcmUgbGVmdCBhbG9uZSAobm8gJ1BPU0lUSU9OJyBpbiB0aGUgcGF0dGVybik6IHF1YW50aXppbmcgdGhlbSBtb3ZlcyB0aGUgc2NhbGUgb250byB0aGUgbm9kZXMuXHJcbiAgYXdhaXQgZG9jLnRyYW5zZm9ybShxdWFudGl6ZSh7IHBhdHRlcm4sIHF1YW50aXplTm9ybWFsOiAxMCwgcXVhbnRpemVDb2xvcjogMTIsIHF1YW50aXplVGV4Y29vcmQ6IDE2IH0pKTtcclxuICAvLyBFbWJlZGRlZCBwaWN0dXJlczogS1RYMiBieSBzbG90LlxyXG4gIGNvbnN0IHRleHR1cmVzID0gZG9jLmdldFJvb3QoKS5saXN0VGV4dHVyZXMoKTtcclxuICBpZiAodGV4dHVyZXMubGVuZ3RoICYmIHRva3R4KSB7XHJcbiAgICBkb2MuY3JlYXRlRXh0ZW5zaW9uKEtIUlRleHR1cmVCYXNpc3UpLnNldFJlcXVpcmVkKHRydWUpO1xyXG4gICAgZm9yIChjb25zdCB0ZXggb2YgdGV4dHVyZXMpIHtcclxuICAgICAgY29uc3QgaW1nID0gdGV4LmdldEltYWdlKCk7XHJcbiAgICAgIGlmICghaW1nIHx8IHRleC5nZXRNaW1lVHlwZSgpID09PSAnaW1hZ2Uva3R4MicpIGNvbnRpbnVlO1xyXG4gICAgICBjb25zdCBzbG90TmFtZSA9IGxpc3RUZXh0dXJlU2xvdHModGV4KVswXSA/PyAnJztcclxuICAgICAgY29uc3QgbSA9IHRleHR1cmVNb2RlKHRleC5nZXROYW1lKCkgfHwgbmFtZSwgc2xvdE5hbWUpO1xyXG4gICAgICBjb25zdCBzcmdiID0gc2xvdE5hbWUgPyBtLnNyZ2IgOiBnZXRUZXh0dXJlQ29sb3JTcGFjZSh0ZXgpID09PSAnc3JnYic7XHJcbiAgICAgIHBlbmQucHVzaCh0b1BuZyhCdWZmZXIuZnJvbShpbWcpKS50aGVuKChwbmcpID0+IHRvS3R4Mih0b2t0eCwgcG5nLCBtLm1vZGUsIHNyZ2IsIHRtcCkpLnRoZW4oKGspID0+IHsgdGV4LnNldEltYWdlKG5ldyBVaW50OEFycmF5KGspKS5zZXRNaW1lVHlwZSgnaW1hZ2Uva3R4MicpOyBpbmZvLnRleHR1cmVzKys7IH0pKTtcclxuICAgIH1cclxuICAgIGF3YWl0IFByb21pc2UuYWxsKHBlbmQuc3BsaWNlKDApKTtcclxuICB9XHJcbiAgZG9jLmNyZWF0ZUV4dGVuc2lvbihFWFRNZXNob3B0Q29tcHJlc3Npb24pLnNldFJlcXVpcmVkKHRydWUpLnNldEVuY29kZXJPcHRpb25zKHsgbWV0aG9kOiBFWFRNZXNob3B0Q29tcHJlc3Npb24uRW5jb2Rlck1ldGhvZC5RVUFOVElaRSB9KTtcclxuICByZXR1cm4geyBvdXQ6IEJ1ZmZlci5mcm9tKGF3YWl0IGlvLndyaXRlQmluYXJ5KGRvYykpLCBpbmZvIH07XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBAcGFyYW0ge3sgc3JjPzogc3RyaW5nLCBvdXQ/OiBzdHJpbmcsIGNhY2hlPzogc3RyaW5nLCBvbmx5Pzogc3RyaW5nLCBmb3JjZT86IGJvb2xlYW4sIGxvZz86IChzOiBzdHJpbmcpID0+IHZvaWQgfX0gb1xyXG4gKiBAcmV0dXJucyB0aGUgbWFuaWZlc3Qgd3JpdHRlbiB0byA8b3V0Pi9rdHguanNvbiBwbHVzIHRvdGFscy5cclxuICovXHJcbmV4cG9ydCBhc3luYyBmdW5jdGlvbiBvcHRpbWl6ZUFzc2V0cyhvID0ge30pIHtcclxuICBjb25zdCBzcmMgPSBvLnNyYyA/PyBwYXRoLmpvaW4oUk9PVCwgJ3B1YmxpYycsICdtb2RlbHMnKTtcclxuICBjb25zdCBvdXQgPSBvLm91dCA/PyBwYXRoLmpvaW4oUk9PVCwgJ25vZGVfbW9kdWxlcycsICcuY2FjaGUnLCAncGMtYXNzZXRzJywgJ21vZGVscycpO1xyXG4gIGNvbnN0IGNhY2hlID0gby5jYWNoZSA/PyBwYXRoLmpvaW4oUk9PVCwgJ25vZGVfbW9kdWxlcycsICcuY2FjaGUnLCAncGMtYXNzZXRzJywgJ3N0b3JlJyk7XHJcbiAgY29uc3QgbG9nID0gby5sb2cgPz8gKChzKSA9PiBjb25zb2xlLmxvZyhzKSk7XHJcbiAgZnMubWtkaXJTeW5jKG91dCwgeyByZWN1cnNpdmU6IHRydWUgfSk7IGZzLm1rZGlyU3luYyhjYWNoZSwgeyByZWN1cnNpdmU6IHRydWUgfSk7XHJcbiAgY29uc3QgdG1wID0gZnMubWtkdGVtcFN5bmMocGF0aC5qb2luKG9zLnRtcGRpcigpLCAncGMta3R4LScpKTtcclxuICBjb25zdCB0b2t0eCA9IGZpbmRUb2t0eCgpO1xyXG4gIGlmICghdG9rdHgpIGxvZygnYXNzZXRzOiB0b2t0eCBub3QgZm91bmQgKHNldCBLVFhfQklOIG9yIGluc3RhbGwgS1RYLVNvZnR3YXJlKTogcGljdHVyZXMgc3RheSBhcyB0aGV5IGFyZSwgbW9kZWxzIGFyZSBzdGlsbCBjb21wcmVzc2VkJyk7XHJcbiAgY29uc3QgZmlsZXMgPSBmcy5yZWFkZGlyU3luYyhzcmMpLmZpbHRlcigoZikgPT4gZnMuc3RhdFN5bmMocGF0aC5qb2luKHNyYywgZikpLmlzRmlsZSgpKS5maWx0ZXIoKGYpID0+ICFvLm9ubHkgfHwgZi5pbmNsdWRlcyhvLm9ubHkpKTtcclxuICAvLyBBbnl0aGluZyBhbiBlYXJsaWVyIHJ1biBsZWZ0IGluIHRoZSBvdXRwdXQgdGhhdCBubyBsb25nZXIgaGFzIGEgc291cmNlLlxyXG4gIGZvciAoY29uc3QgZiBvZiBmcy5yZWFkZGlyU3luYyhvdXQpKSBpZiAoL1xcLihnbGJ8a3R4MikkLy50ZXN0KGYpICYmICFmaWxlcy5zb21lKChzKSA9PiBzID09PSBmIHx8IHMucmVwbGFjZSgvXFwuW14uXSskLywgJy5rdHgyJykgPT09IGYgfHwgcy5yZXBsYWNlKC9cXC5bXi5dKyQvLCAnX2xvLmt0eDInKSA9PT0gZikgJiYgIW8ub25seSkgZnMucm1TeW5jKHBhdGguam9pbihvdXQsIGYpLCB7IGZvcmNlOiB0cnVlIH0pO1xyXG4gIGNvbnN0IGxpbWl0ID0gcG9vbChNYXRoLm1heCgyLCBNYXRoLmZsb29yKG9zLmNwdXMoKS5sZW5ndGggLyAyKSkpO1xyXG4gIGNvbnN0IG1hbmlmZXN0ID0geyB2ZXJzaW9uOiAxLCBmaWxlczoge30gfTtcclxuICBjb25zdCB0b3QgPSB7IGdsYkluOiAwLCBnbGJPdXQ6IDAsIHRleEluOiAwLCB0ZXhPdXQ6IDAsIGNhY2hlZDogMCwgbWFkZTogMCB9O1xyXG4gIGNvbnN0IHQwID0gRGF0ZS5ub3coKTtcclxuICBhd2FpdCBQcm9taXNlLmFsbChmaWxlcy5tYXAoKGYpID0+IGxpbWl0KGFzeW5jICgpID0+IHtcclxuICAgIGNvbnN0IGZ1bGwgPSBwYXRoLmpvaW4oc3JjLCBmKSwgZXh0ID0gcGF0aC5leHRuYW1lKGYpLnRvTG93ZXJDYXNlKCk7XHJcbiAgICBjb25zdCBieXRlcyA9IGZzLnJlYWRGaWxlU3luYyhmdWxsKTtcclxuICAgIGlmIChleHQgPT09ICcuZ2xiJykge1xyXG4gICAgICBjb25zdCBrZXkgPSBzaGEoYnl0ZXMsIFZFUlNJT04sIHRva3R4ID8gJ2snIDogJ24nLCBKU09OLnN0cmluZ2lmeShDT05GSUcpKSwgY2YgPSBwYXRoLmpvaW4oY2FjaGUsIGAke2Z9LiR7a2V5fWApO1xyXG4gICAgICBsZXQgYnVmO1xyXG4gICAgICBpZiAoIW8uZm9yY2UgJiYgZnMuZXhpc3RzU3luYyhjZikpIHsgYnVmID0gZnMucmVhZEZpbGVTeW5jKGNmKTsgdG90LmNhY2hlZCsrOyB9XHJcbiAgICAgIGVsc2Uge1xyXG4gICAgICAgIGNvbnN0IHIgPSBhd2FpdCBvcHRpbWl6ZUdsYihieXRlcywgZiwgdG9rdHgsIHRtcCwgW10pO1xyXG4gICAgICAgIGJ1ZiA9IHIub3V0OyBmcy53cml0ZUZpbGVTeW5jKGNmLCBidWYpOyB0b3QubWFkZSsrO1xyXG4gICAgICAgIGZvciAoY29uc3Qgb2xkIG9mIGZzLnJlYWRkaXJTeW5jKGNhY2hlKSkgaWYgKG9sZC5zdGFydHNXaXRoKGYgKyAnLicpICYmIG9sZCAhPT0gcGF0aC5iYXNlbmFtZShjZikpIGZzLnJtU3luYyhwYXRoLmpvaW4oY2FjaGUsIG9sZCksIHsgZm9yY2U6IHRydWUgfSk7XHJcbiAgICAgIH1cclxuICAgICAgZnMud3JpdGVGaWxlU3luYyhwYXRoLmpvaW4ob3V0LCBmKSwgYnVmKTtcclxuICAgICAgdG90LmdsYkluICs9IGJ5dGVzLmxlbmd0aDsgdG90LmdsYk91dCArPSBidWYubGVuZ3RoO1xyXG4gICAgfSBlbHNlIGlmICh0b2t0eCAmJiAvXFwuKHdlYnB8cG5nfGpwZT9nKSQvLnRlc3QoZXh0KSAmJiAhUkFXLnNvbWUoKHIpID0+IHIudGVzdChmKSkpIHtcclxuICAgICAgY29uc3QgeyBtb2RlLCBzcmdiIH0gPSB0ZXh0dXJlTW9kZShmKTtcclxuICAgICAgY29uc3QgYW0gPSBBTFBIQVtmLnJlcGxhY2UoL1xcLlteLl0rJC8sICcnKV0sIGFscGhhRmlsZSA9IGFtICYmIGZzLnJlYWRkaXJTeW5jKHNyYykuZmluZCgoeCkgPT4geC5yZXBsYWNlKC9cXC5bXi5dKyQvLCAnJykgPT09IGFtKTtcclxuICAgICAgY29uc3QgYWxwaGFCeXRlcyA9IGFscGhhRmlsZSA/IGZzLnJlYWRGaWxlU3luYyhwYXRoLmpvaW4oc3JjLCBhbHBoYUZpbGUpKSA6IG51bGw7XHJcbiAgICAgIGNvbnN0IGtleSA9IHNoYShieXRlcywgVkVSU0lPTiwgbW9kZSwgU3RyaW5nKHNyZ2IpLCBldGMxc0xldmVscyhmKS5qb2luKCksIFN0cmluZyhVQVNUQ19SRE8pLCBhbHBoYUJ5dGVzID8/ICcnKSwgY2YgPSBwYXRoLmpvaW4oY2FjaGUsIGAke2Z9LiR7a2V5fS5rdHgyYCk7XHJcbiAgICAgIGxldCBidWY7XHJcbiAgICAgIGlmICghby5mb3JjZSAmJiBmcy5leGlzdHNTeW5jKGNmKSkgeyBidWYgPSBmcy5yZWFkRmlsZVN5bmMoY2YpOyB0b3QuY2FjaGVkKys7IH1cclxuICAgICAgZWxzZSB7XHJcbiAgICAgICAgYnVmID0gYXdhaXQgdG9LdHgyKHRva3R4LCBhd2FpdCB0b1BuZyhieXRlcywgRkxJUC50ZXN0KGYpLCBhbHBoYUJ5dGVzKSwgbW9kZSwgc3JnYiwgdG1wLCBldGMxc0xldmVscyhmKSk7IGZzLndyaXRlRmlsZVN5bmMoY2YsIGJ1Zik7IHRvdC5tYWRlKys7XHJcbiAgICAgICAgZm9yIChjb25zdCBvbGQgb2YgZnMucmVhZGRpclN5bmMoY2FjaGUpKSBpZiAob2xkLnN0YXJ0c1dpdGgoZiArICcuJykgJiYgIW9sZC5zdGFydHNXaXRoKGYgKyAnLmxvLicpICYmIG9sZCAhPT0gcGF0aC5iYXNlbmFtZShjZikpIGZzLnJtU3luYyhwYXRoLmpvaW4oY2FjaGUsIG9sZCksIHsgZm9yY2U6IHRydWUgfSk7XHJcbiAgICAgIH1cclxuICAgICAgY29uc3Qga2YgPSBmLnJlcGxhY2UoL1xcLlteLl0rJC8sICcua3R4MicpO1xyXG4gICAgICBmcy53cml0ZUZpbGVTeW5jKHBhdGguam9pbihvdXQsIGtmKSwgYnVmKTtcclxuICAgICAgbWFuaWZlc3QuZmlsZXNbZl0gPSB7IGt0eDI6IGtmLCBtb2RlLCBzcmdiLCBmbGlwcGVkOiBGTElQLnRlc3QoZiksIGJ5dGVzOiBidWYubGVuZ3RoLCAuLi4oYWxwaGFGaWxlID8geyBhbHBoYUZyb206IGFscGhhRmlsZSB9IDoge30pIH07XHJcbiAgICAgIGlmIChtb2RlID09PSAndWFzdGMnICYmIExPV19FVEMxUyAmJiBMT1dfRVRDMVMudGVzdChmLnJlcGxhY2UoL1xcLlteLl0rJC8sICcnKSkpIHtcclxuICAgICAgICBjb25zdCBsayA9IHNoYShieXRlcywgVkVSU0lPTiwgJ2xvJywgU3RyaW5nKHNyZ2IpLCBhbHBoYUJ5dGVzID8/ICcnKSwgbGYgPSBwYXRoLmpvaW4oY2FjaGUsIGAke2Z9LmxvLiR7bGt9Lmt0eDJgKTtcclxuICAgICAgICBsZXQgbGI7XHJcbiAgICAgICAgaWYgKCFvLmZvcmNlICYmIGZzLmV4aXN0c1N5bmMobGYpKSBsYiA9IGZzLnJlYWRGaWxlU3luYyhsZik7XHJcbiAgICAgICAgZWxzZSB7XHJcbiAgICAgICAgICBsYiA9IGF3YWl0IHRvS3R4Mih0b2t0eCwgYXdhaXQgdG9QbmcoYnl0ZXMsIEZMSVAudGVzdChmKSwgYWxwaGFCeXRlcyksICdldGMxcycsIHNyZ2IsIHRtcCwgWzI1NSwgNV0pOyBmcy53cml0ZUZpbGVTeW5jKGxmLCBsYik7XHJcbiAgICAgICAgICBmb3IgKGNvbnN0IG9sZCBvZiBmcy5yZWFkZGlyU3luYyhjYWNoZSkpIGlmIChvbGQuc3RhcnRzV2l0aChmICsgJy5sby4nKSAmJiBvbGQgIT09IHBhdGguYmFzZW5hbWUobGYpKSBmcy5ybVN5bmMocGF0aC5qb2luKGNhY2hlLCBvbGQpLCB7IGZvcmNlOiB0cnVlIH0pO1xyXG4gICAgICAgIH1cclxuICAgICAgICBjb25zdCBsbyA9IGYucmVwbGFjZSgvXFwuW14uXSskLywgJ19sby5rdHgyJyk7XHJcbiAgICAgICAgZnMud3JpdGVGaWxlU3luYyhwYXRoLmpvaW4ob3V0LCBsbyksIGxiKTtcclxuICAgICAgICBPYmplY3QuYXNzaWduKG1hbmlmZXN0LmZpbGVzW2ZdLCB7IGxvLCBsb0J5dGVzOiBsYi5sZW5ndGggfSk7XHJcbiAgICAgIH1cclxuICAgICAgdG90LnRleEluICs9IGJ5dGVzLmxlbmd0aDsgdG90LnRleE91dCArPSBidWYubGVuZ3RoO1xyXG4gICAgfVxyXG4gIH0pKSk7XHJcbiAgZnMud3JpdGVGaWxlU3luYyhwYXRoLmpvaW4ob3V0LCAna3R4Lmpzb24nKSwgSlNPTi5zdHJpbmdpZnkobWFuaWZlc3QpKTtcclxuICBmcy5ybVN5bmModG1wLCB7IHJlY3Vyc2l2ZTogdHJ1ZSwgZm9yY2U6IHRydWUgfSk7XHJcbiAgbG9nKGBhc3NldHM6ICR7ZmlsZXMubGVuZ3RofSBmaWxlcyBpbiAkeygoRGF0ZS5ub3coKSAtIHQwKSAvIDEwMDApLnRvRml4ZWQoMSl9cyAoJHt0b3QubWFkZX0gbWFkZSwgJHt0b3QuY2FjaGVkfSBjYWNoZWQpOyBnbGIgJHsodG90LmdsYkluIC8gMWU2KS50b0ZpeGVkKDEpfSAtPiAkeyh0b3QuZ2xiT3V0IC8gMWU2KS50b0ZpeGVkKDEpfSBNQjsgcGljdHVyZXMgd2l0aCBhIC5rdHgyICR7KHRvdC50ZXhJbiAvIDFlNikudG9GaXhlZCgxKX0gLT4gJHsodG90LnRleE91dCAvIDFlNikudG9GaXhlZCgxKX0gTUJgKTtcclxuICByZXR1cm4geyBtYW5pZmVzdCwgb3V0LCAuLi50b3QgfTtcclxufVxyXG5cclxuLyoqIENvcHkgYW4gb3B0aW1pemUgcmVzdWx0IG92ZXIgYSBidWlsdCBtb2RlbHMgZm9sZGVyIChkaXN0L21vZGVscyk6IGdsYnMgcmVwbGFjZWQsIC5rdHgyIGFuZCBrdHguanNvbiBhZGRlZC4gKi9cclxuZXhwb3J0IGZ1bmN0aW9uIG92ZXJsYXkob3V0LCBkZXN0KSB7XHJcbiAgZnMubWtkaXJTeW5jKGRlc3QsIHsgcmVjdXJzaXZlOiB0cnVlIH0pO1xyXG4gIGZvciAoY29uc3QgZiBvZiBmcy5yZWFkZGlyU3luYyhvdXQpKSBmcy5jb3B5RmlsZVN5bmMocGF0aC5qb2luKG91dCwgZiksIHBhdGguam9pbihkZXN0LCBmKSk7XHJcbn1cclxuXHJcbi8qKiBDb3B5IHRocmVlJ3MgQmFzaXMgdHJhbnNjb2RlciB0byBwdWJsaWMvYmFzaXMgKHRoZSBnYW1lJ3MgS1RYMiBsb2FkZXIgcmVhZHMgaXQgZnJvbSB0aGVyZSkuICovXHJcbmV4cG9ydCBmdW5jdGlvbiBjb3B5VHJhbnNjb2Rlcihyb290ID0gUk9PVCkge1xyXG4gIGNvbnN0IGZyb20gPSBwYXRoLmpvaW4ocm9vdCwgJ25vZGVfbW9kdWxlcycsICd0aHJlZScsICdleGFtcGxlcycsICdqc20nLCAnbGlicycsICdiYXNpcycpLCB0byA9IHBhdGguam9pbihyb290LCAncHVibGljJywgJ2Jhc2lzJyk7XHJcbiAgZnMubWtkaXJTeW5jKHRvLCB7IHJlY3Vyc2l2ZTogdHJ1ZSB9KTtcclxuICBmb3IgKGNvbnN0IGYgb2YgWydiYXNpc190cmFuc2NvZGVyLmpzJywgJ2Jhc2lzX3RyYW5zY29kZXIud2FzbSddKSB7XHJcbiAgICBjb25zdCBhID0gcGF0aC5qb2luKGZyb20sIGYpLCBiID0gcGF0aC5qb2luKHRvLCBmKTtcclxuICAgIGlmICghZnMuZXhpc3RzU3luYyhiKSB8fCBmcy5zdGF0U3luYyhhKS5zaXplICE9PSBmcy5zdGF0U3luYyhiKS5zaXplKSBmcy5jb3B5RmlsZVN5bmMoYSwgYik7XHJcbiAgfVxyXG59XHJcblxyXG5pZiAocHJvY2Vzcy5hcmd2WzFdICYmIHBhdGgucmVzb2x2ZShwcm9jZXNzLmFyZ3ZbMV0pID09PSBmaWxlVVJMVG9QYXRoKGltcG9ydC5tZXRhLnVybCkpIHtcclxuICBjb25zdCBhID0gcHJvY2Vzcy5hcmd2LnNsaWNlKDIpLCBvcHQgPSB7fTtcclxuICBmb3IgKGxldCBpID0gMDsgaSA8IGEubGVuZ3RoOyBpKyspIHsgY29uc3QgayA9IGFbaV0ucmVwbGFjZSgvXi0tLywgJycpOyBvcHRba10gPSBhW2kgKyAxXSAhPT0gdW5kZWZpbmVkICYmICFhW2kgKyAxXS5zdGFydHNXaXRoKCctLScpID8gYVsrK2ldIDogdHJ1ZTsgfVxyXG4gIGNvcHlUcmFuc2NvZGVyKCk7XHJcbiAgY29uc3QgciA9IGF3YWl0IG9wdGltaXplQXNzZXRzKHsgb3V0OiB0eXBlb2Ygb3B0Lm91dCA9PT0gJ3N0cmluZycgPyBwYXRoLnJlc29sdmUob3B0Lm91dCkgOiB1bmRlZmluZWQsIG9ubHk6IHR5cGVvZiBvcHQub25seSA9PT0gJ3N0cmluZycgPyBvcHQub25seSA6IHVuZGVmaW5lZCwgZm9yY2U6ICEhb3B0LmZvcmNlIH0pO1xyXG4gIGlmIChvcHQudmVyaWZ5KSB7XHJcbiAgICAvLyBSZWFkIGV2ZXJ5IHJlc3VsdCBiYWNrOiBpdCBtdXN0IGRlY29kZSwgYW5kIGtlZXAgZXZlcnkgbm9kZSBhbmQgbWF0ZXJpYWwgbmFtZSBvZiBpdHMgc291cmNlLlxyXG4gICAgY29uc3QgaW8gPSBhd2FpdCBnZXRJTygpO1xyXG4gICAgZm9yIChjb25zdCBmIG9mIGZzLnJlYWRkaXJTeW5jKHIub3V0KS5maWx0ZXIoKHgpID0+IHguZW5kc1dpdGgoJy5nbGInKSkpIHtcclxuICAgICAgY29uc3QgYTIgPSBhd2FpdCBpby5yZWFkKHBhdGguam9pbihyLm91dCwgZikpLCBiMiA9IGF3YWl0IGlvLnJlYWQocGF0aC5qb2luKFJPT1QsICdwdWJsaWMnLCAnbW9kZWxzJywgZikpO1xyXG4gICAgICBjb25zdCBuYW1lcyA9IChkKSA9PiBbZC5nZXRSb290KCkubGlzdE5vZGVzKCkubWFwKChuKSA9PiBuLmdldE5hbWUoKSkuc29ydCgpLmpvaW4oJ3wnKSwgZC5nZXRSb290KCkubGlzdE1hdGVyaWFscygpLm1hcCgobikgPT4gbi5nZXROYW1lKCkpLnNvcnQoKS5qb2luKCd8JyksIGQuZ2V0Um9vdCgpLmxpc3RNZXNoZXMoKS5sZW5ndGgsIGQuZ2V0Um9vdCgpLmxpc3RTa2lucygpLmxlbmd0aF0uam9pbignIycpO1xyXG4gICAgICBpZiAobmFtZXMoYTIpICE9PSBuYW1lcyhiMikpIHsgY29uc29sZS5sb2coJ01JU01BVENIJywgZik7IHByb2Nlc3MuZXhpdENvZGUgPSAxOyB9XHJcbiAgICB9XHJcbiAgICBjb25zb2xlLmxvZygndmVyaWZ5IGRvbmUnKTtcclxuICB9XHJcbn1cclxuIiwgImNvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9kaXJuYW1lID0gXCJDOlxcXFxVc2Vyc1xcXFxVc2VyXFxcXERvY3VtZW50c1xcXFxHaXRIdWJcXFxcR1RBLUNsYXVkZS00LjgtT3B1c1xcXFwuY2xhdWRlXFxcXHdvcmt0cmVlc1xcXFxhZ2VudC1hYzIyNzBhZWNkNjBkMjE2MlwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiQzpcXFxcVXNlcnNcXFxcVXNlclxcXFxEb2N1bWVudHNcXFxcR2l0SHViXFxcXEdUQS1DbGF1ZGUtNC44LU9wdXNcXFxcLmNsYXVkZVxcXFx3b3JrdHJlZXNcXFxcYWdlbnQtYWMyMjcwYWVjZDYwZDIxNjJcXFxcdml0ZS5jb25maWcudHNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL0M6L1VzZXJzL1VzZXIvRG9jdW1lbnRzL0dpdEh1Yi9HVEEtQ2xhdWRlLTQuOC1PcHVzLy5jbGF1ZGUvd29ya3RyZWVzL2FnZW50LWFjMjI3MGFlY2Q2MGQyMTYyL3ZpdGUuY29uZmlnLnRzXCI7aW1wb3J0IHsgZGVmaW5lQ29uZmlnIH0gZnJvbSAndml0ZSc7XHJcbmltcG9ydCBmcyBmcm9tICdub2RlOmZzJztcclxuaW1wb3J0IHsgZmlsZVVSTFRvUGF0aCB9IGZyb20gJ25vZGU6dXJsJztcclxuaW1wb3J0IHsgZXhlY1N5bmMgfSBmcm9tICdub2RlOmNoaWxkX3Byb2Nlc3MnO1xyXG5cclxuLy8gVGhlIHNpemUgb2YgZXZlcnkgbW9kZWwgZmlsZSwgd3JpdHRlbiBpbnRvIHRoZSBjb2RlIGFzIF9fTU9ERUxfQllURVNfXyBzbyB0aGUgdGl0bGUgY2FyZCBrbm93cyB0aGUgdG90YWwgb2Ygd2hhdFxyXG4vLyBpdCBpcyB3YWl0aW5nIGZvciBiZWZvcmUgdGhlIGZpcnN0IHJlc3BvbnNlIGFycml2ZXMgKHNyYy9jb3JlL2Fzc2V0cy50cykuXHJcbmNvbnN0IG1vZGVscyA9IGZpbGVVUkxUb1BhdGgobmV3IFVSTCgnLi9wdWJsaWMvbW9kZWxzJywgaW1wb3J0Lm1ldGEudXJsKSk7XHJcbmNvbnN0IHNpemVzT2YgPSAoZGlyOiBzdHJpbmcpOiBSZWNvcmQ8c3RyaW5nLCBudW1iZXI+ID0+IE9iamVjdC5mcm9tRW50cmllcyhmcy5yZWFkZGlyU3luYyhkaXIpLm1hcCgoZikgPT4gW2YsIGZzLnN0YXRTeW5jKGAke2Rpcn0vJHtmfWApLnNpemVdKSk7XHJcblxyXG4vLyBUaGUgYXNzZXQgcGlwZWxpbmUgKHRvb2xzL2Fzc2V0cy9SRUFETUUubWQpOiBmb3IgYHZpdGUgYnVpbGRgLCB0aGUgc21hbGxlciBtb2RlbHMgYW5kIHRoZSAua3R4MiBwaWN0dXJlcyBhcmUgbWFkZSAob3JcclxuLy8gdGFrZW4gZnJvbSB0aGUgY2FjaGUpIGJlZm9yZSBhbnl0aGluZyBlbHNlLCB3cml0dGVuIG92ZXIgZGlzdC9tb2RlbHMgd2hlbiB0aGUgYnVuZGxlIGlzIGRvbmUsIGFuZCB0aGUgc2l6ZXMgYW5kIHRoZVxyXG4vLyBwaWN0dXJlIGxpc3QgYmVsb3cgYXJlIHRoZWlycy4gQVNTRVRTX09QVD0wIGJ1aWxkcyB3aXRoIHRoZSBvcmlnaW5hbHMgKGZvciBjb21wYXJpbmcpLiBUaGUgQmFzaXMgdHJhbnNjb2RlciB0aGVcclxuLy8gZ2FtZSdzIEtUWDIgbG9hZGVyIHJlYWRzIGlzIGNvcGllZCBpbnRvIHB1YmxpYy9iYXNpcyBpbiBldmVyeSBtb2RlLlxyXG5jb25zdCBwaXBlbGluZSA9IGF3YWl0IGltcG9ydCgnLi90b29scy9hc3NldHMvb3B0aW1pemUubWpzJyk7XHJcbnBpcGVsaW5lLmNvcHlUcmFuc2NvZGVyKCk7XHJcbmNvbnN0IG9wdGltaXplZCA9IHByb2Nlc3MuYXJndi5pbmNsdWRlcygnYnVpbGQnKSAmJiBwcm9jZXNzLmVudi5BU1NFVFNfT1BUICE9PSAnMCcgPyBhd2FpdCBwaXBlbGluZS5vcHRpbWl6ZUFzc2V0cygpIDogbnVsbDtcclxuLy8gVGhlIHBhaW50ZWQgYm9hcmRzIGFuZCBwb3N0ZXJzIChwdWJsaWMvdGV4dHVyZXMvYXJ0KSBnZXQgdGhlaXIgLmt0eDIgdGhlIHNhbWUgd2F5OyBub3RoaW5nIGVsc2UgaW4gdGhhdCBmb2xkZXIgaXMgYSB0ZXh0dXJlLlxyXG5jb25zdCBhcnQgPSBmaWxlVVJMVG9QYXRoKG5ldyBVUkwoJy4vcHVibGljL3RleHR1cmVzL2FydCcsIGltcG9ydC5tZXRhLnVybCkpO1xyXG5jb25zdCBvcHRpbWl6ZWRBcnQgPSBvcHRpbWl6ZWQgPyBhd2FpdCBwaXBlbGluZS5vcHRpbWl6ZUFzc2V0cyh7IHNyYzogYXJ0LCBvdXQ6IGZpbGVVUkxUb1BhdGgobmV3IFVSTCgnLi9ub2RlX21vZHVsZXMvLmNhY2hlL3BjLWFzc2V0cy9hcnQnLCBpbXBvcnQubWV0YS51cmwpKSB9KSA6IG51bGw7XHJcbmNvbnN0IG1vZGVsQnl0ZXMgPSB7IC4uLnNpemVzT2YobW9kZWxzKSwgLi4uKG9wdGltaXplZCA/IHNpemVzT2Yob3B0aW1pemVkLm91dCkgOiB7fSksIC4uLihvcHRpbWl6ZWRBcnQgPyBzaXplc09mKG9wdGltaXplZEFydC5vdXQpIDoge30pIH07XHJcbmNvbnN0IGt0eEZpbGVzID0gT2JqZWN0LmZyb21FbnRyaWVzKFtvcHRpbWl6ZWQsIG9wdGltaXplZEFydF0uZmxhdE1hcCgocikgPT4gciA/IE9iamVjdC5lbnRyaWVzKHIubWFuaWZlc3QuZmlsZXMgYXMgUmVjb3JkPHN0cmluZywgeyBrdHgyOiBzdHJpbmc7IGxvPzogc3RyaW5nIH0+KS5mbGF0TWFwKChbaywgdl0pID0+IFtbaywgdi5rdHgyXSwgLi4uKHYubG8gPyBbW2Ake2t9QGxvYCwgdi5sb11dIDogW10pXSkgOiBbXSkpO1xyXG5cclxuLy8gVGhpcyBidWlsZCdzIGlkOiB0aGUgY29tbWl0IG9uIEdpdEh1YiwgQlVJTERfSUQgd2hlbiBhIHRlc3Qgc2V0cyBvbmUsIGVsc2UgdGhlIHRpbWUuIEl0IGlzIGJha2VkIGludG8gdGhlIGJ1bmRsZSBhc1xyXG4vLyBfX0JVSUxEX0lEX18gYW5kIHdyaXR0ZW4gdG8gZGlzdC92ZXJzaW9uLmpzb24sIHdoaWNoIHRoZSBydW5uaW5nIGdhbWUgcG9sbHMgKHNyYy9jb3JlL3VwZGF0ZS50cykuXHJcbmNvbnN0IGJ1aWxkSWQgPSBwcm9jZXNzLmVudi5HSVRIVUJfU0hBIHx8IHByb2Nlc3MuZW52LkJVSUxEX0lEIHx8IFN0cmluZyhEYXRlLm5vdygpKTtcclxuXHJcbi8vIFdoYXQncyBuZXcgaW4gdGhpcyBidWlsZCwgZm9yIHRoZSBjYXJkIHBsYXllcnMgc2VlIGFmdGVyIGFuIHVwZGF0ZSAoc3JjL2NvcmUvdXBkYXRlLnRzKTogdGhlIEhFQUQgY29tbWl0J3MgbWVzc2FnZVxyXG4vLyAodGhlIGRlcGxveSdzIGNoZWNrb3V0IGlzIHNoYWxsb3csIHNvIG9ubHkgSEVBRCBpcyByZWFkKS4gRmlyc3QgbGluZSA9IHRpdGxlLCB0aGUgcGFyYWdyYXBocyBhZnRlciBpdCA9IG5vdGVzLCB3aXRoXHJcbi8vIHRyYWlsZXIgbGluZXMgKENvLUF1dGhvcmVkLUJ5OiBhbmQgdGhlIGxpa2UpIGRyb3BwZWQuIEJVSUxEX1RJVExFIC8gQlVJTERfTk9URVMgb3ZlcnJpZGUgaXQgKHRlc3RzKTsgbm8gZ2l0LCBubyBub3Rlcy5cclxuZnVuY3Rpb24gYnVpbGROZXdzKCk6IHsgdGl0bGU6IHN0cmluZzsgbm90ZXM6IHN0cmluZyB9IHtcclxuICBsZXQgbXNnID0gJyc7XHJcbiAgaWYgKHByb2Nlc3MuZW52LkJVSUxEX1RJVExFICE9PSB1bmRlZmluZWQpIG1zZyA9IGAke3Byb2Nlc3MuZW52LkJVSUxEX1RJVExFfVxcblxcbiR7cHJvY2Vzcy5lbnYuQlVJTERfTk9URVMgPz8gJyd9YDtcclxuICBlbHNlIHtcclxuICAgIHRyeSB7IG1zZyA9IGV4ZWNTeW5jKCdnaXQgbG9nIC0xIC0tZm9ybWF0PSVCJywgeyBlbmNvZGluZzogJ3V0ZjgnLCBzdGRpbzogWydpZ25vcmUnLCAncGlwZScsICdpZ25vcmUnXSwgdGltZW91dDogNTAwMCB9KTsgfSBjYXRjaCB7IHJldHVybiB7IHRpdGxlOiAnJywgbm90ZXM6ICcnIH07IH1cclxuICB9XHJcbiAgY29uc3QgbGluZXMgPSBtc2cucmVwbGFjZSgvXFxyL2csICcnKS5zcGxpdCgnXFxuJykuZmlsdGVyKChsKSA9PiAhL15bQS1aYS16XVtBLVphLXotXSotYnk6XFxzL2kudGVzdChsLnRyaW0oKSkgJiYgIS9eQ2hhbmdlLUlkOi9pLnRlc3QobC50cmltKCkpKTtcclxuICBjb25zdCB0aXRsZSA9IChsaW5lcy5zaGlmdCgpID8/ICcnKS50cmltKCkuc2xpY2UoMCwgMTQwKTtcclxuICBjb25zdCBub3RlcyA9IGxpbmVzLmpvaW4oJ1xcbicpLnJlcGxhY2UoL1xcbnszLH0vZywgJ1xcblxcbicpLnRyaW0oKS5zbGljZSgwLCAxNjAwKTtcclxuICByZXR1cm4geyB0aXRsZSwgbm90ZXMgfTtcclxufVxyXG5jb25zdCBuZXdzID0gYnVpbGROZXdzKCk7XHJcblxyXG4vLyBUaGUgY2l0eSdzIHBhaW50IGlzIHByZS1wYWludGVkIGludG8gcHVibGljL3RleHR1cmVzL3BhaW50ICh0b29scy9waG9uZS9wYWludGJha2UubWpzKS4gVGhlIGdhbWUgdXNlcyB0aG9zZSBmaWxlcyBvbmx5XHJcbi8vIHdoaWxlIHRoZSBwYWludGVyJ3Mgc291cmNlIGlzIHRoZSBvbmUgdGhleSB3ZXJlIG1hZGUgZnJvbTogdGhpcyBoYXNoIChsaW5lIGVuZGluZ3MgaWdub3JlZCkgbXVzdCBtYXRjaCB0aGVpcnMuXHJcbmNvbnN0IHBhaW50SGFzaCA9IChhd2FpdCBpbXBvcnQoJ25vZGU6Y3J5cHRvJykpLmNyZWF0ZUhhc2goJ3NoYTEnKVxyXG4gIC51cGRhdGUoWydzcmMvd29ybGQvdGV4dHVyZXMudHMnLCAnc3JjL3dvcmxkL3BsYW4udHMnLCAnc3JjL3dvcmxkL3Nob3BTaWducy50cyddLm1hcCgoZikgPT4gZnMucmVhZEZpbGVTeW5jKGZpbGVVUkxUb1BhdGgobmV3IFVSTCgnLi8nICsgZiwgaW1wb3J0Lm1ldGEudXJsKSksICd1dGY4JykucmVwbGFjZSgvXFxyL2csICcnKSkuam9pbignXFxuJykpXHJcbiAgLmRpZ2VzdCgnaGV4Jykuc2xpY2UoMCwgMTYpO1xyXG5cclxuLy8gUmVsYXRpdmUgYmFzZSBzbyB0aGUgYnVpbGQgd29ya3Mgb24gdGhlIGN1c3RvbSBkb21haW4gYW5kIG9uIGEgL3JlcG8vIHN1Yi1wYXRoIGFsaWtlLlxyXG5leHBvcnQgZGVmYXVsdCBkZWZpbmVDb25maWcoe1xyXG4gIGJhc2U6ICcuLycsXHJcbiAgZGVmaW5lOiB7IF9fTU9ERUxfQllURVNfXzogSlNPTi5zdHJpbmdpZnkobW9kZWxCeXRlcyksIF9fS1RYX186IEpTT04uc3RyaW5naWZ5KGt0eEZpbGVzKSwgX19CVUlMRF9JRF9fOiBKU09OLnN0cmluZ2lmeShidWlsZElkKSwgX19CVUlMRF9ORVdTX186IEpTT04uc3RyaW5naWZ5KG5ld3MpLCBfX1BBSU5UX0hBU0hfXzogSlNPTi5zdHJpbmdpZnkocGFpbnRIYXNoKSB9LFxyXG4gIHBsdWdpbnM6IFt7XHJcbiAgICBuYW1lOiAnYXNzZXQtcGlwZWxpbmUnLFxyXG4gICAgY2xvc2VCdW5kbGUoKSB7XHJcbiAgICAgIGlmIChvcHRpbWl6ZWQpIHBpcGVsaW5lLm92ZXJsYXkob3B0aW1pemVkLm91dCwgZmlsZVVSTFRvUGF0aChuZXcgVVJMKCcuL2Rpc3QvbW9kZWxzJywgaW1wb3J0Lm1ldGEudXJsKSkpO1xyXG4gICAgICBpZiAob3B0aW1pemVkQXJ0KSBwaXBlbGluZS5vdmVybGF5KG9wdGltaXplZEFydC5vdXQsIGZpbGVVUkxUb1BhdGgobmV3IFVSTCgnLi9kaXN0L3RleHR1cmVzL2FydCcsIGltcG9ydC5tZXRhLnVybCkpKTtcclxuICAgIH0sXHJcbiAgfSwge1xyXG4gICAgbmFtZTogJ3ZlcnNpb24tc3RhbXAnLFxyXG4gICAgZ2VuZXJhdGVCdW5kbGUoKSB7XHJcbiAgICAgIHRoaXMuZW1pdEZpbGUoeyB0eXBlOiAnYXNzZXQnLCBmaWxlTmFtZTogJ3ZlcnNpb24uanNvbicsIHNvdXJjZTogSlNPTi5zdHJpbmdpZnkoeyBpZDogYnVpbGRJZCwgdGl0bGU6IG5ld3MudGl0bGUsIG5vdGVzOiBuZXdzLm5vdGVzIH0pIH0pO1xyXG4gICAgfSxcclxuICB9LCB7XHJcbiAgICAvLyBUaGUgZ2FtZSdzIHNjcmlwdCBpcyBhIGR5bmFtaWMgaW1wb3J0IG9mIHRoZSBzbWFsbCBlbnRyeSBzY3JpcHQgKHNyYy9tYWluLnRzKSwgc28gdGhlIHBhZ2Ugd291bGQgb25seSBsZWFyblxyXG4gICAgLy8gaXRzIGFkZHJlc3MgYWZ0ZXIgcnVubmluZyB0aGF0IG9uZS4gTmFtZSBpdCBpbiB0aGUgcGFnZSBpdHNlbGYgYW5kIHRoZSB0d28gYXJlIGZldGNoZWQgc2lkZSBieSBzaWRlLlxyXG4gICAgbmFtZTogJ3ByZWxvYWQtZ2FtZScsXHJcbiAgICB0cmFuc2Zvcm1JbmRleEh0bWw6IHtcclxuICAgICAgb3JkZXI6ICdwb3N0JyxcclxuICAgICAgaGFuZGxlcihodG1sLCBjdHgpIHtcclxuICAgICAgICBjb25zdCBnYW1lID0gT2JqZWN0LnZhbHVlcyhjdHguYnVuZGxlID8/IHt9KS5maW5kKChjKSA9PiBjLnR5cGUgPT09ICdjaHVuaycgJiYgYy5pc0R5bmFtaWNFbnRyeSAmJiBjLm5hbWUgPT09ICdib290Jyk7XHJcbiAgICAgICAgcmV0dXJuIGdhbWUgPyBodG1sLnJlcGxhY2UoJzwvaGVhZD4nLCBgICA8bGluayByZWw9XCJtb2R1bGVwcmVsb2FkXCIgY3Jvc3NvcmlnaW4gaHJlZj1cIi4vJHtnYW1lLmZpbGVOYW1lfVwiPlxyXG48L2hlYWQ+YCkgOiBodG1sO1xyXG4gICAgICB9LFxyXG4gICAgfSxcclxuICB9XSxcclxuICBidWlsZDoge1xyXG4gICAgb3V0RGlyOiAnZGlzdCcsXHJcbiAgICBhc3NldHNEaXI6ICdhc3NldHMnLFxyXG4gICAgc291cmNlbWFwOiBmYWxzZSxcclxuICAgIG1pbmlmeTogdHJ1ZSxcclxuICAgIHRhcmdldDogJ2VzMjAyMCcsXHJcbiAgICBjaHVua1NpemVXYXJuaW5nTGltaXQ6IDE1MDAsXHJcbiAgfSxcclxuICBzZXJ2ZXI6IHsgcG9ydDogNTE3MywgaG9zdDogdHJ1ZSB9LFxyXG59KTtcclxuIl0sCiAgIm1hcHBpbmdzIjogIjs7Ozs7Ozs7Ozs7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBO0FBQUE7QUFlQSxPQUFPLFFBQVE7QUFDZixPQUFPLFFBQVE7QUFDZixPQUFPLFVBQVU7QUFDakIsT0FBTyxZQUFZO0FBQ25CLFNBQVMsYUFBYTtBQUN0QixTQUFTLHFCQUFxQjtBQUM5QixTQUFTLFFBQVEsY0FBYyxjQUFjO0FBQzdDLFNBQVMsZ0JBQWdCLHVCQUF1Qix3QkFBd0I7QUFDeEUsU0FBUyxPQUFPLE9BQU8sU0FBUyxVQUFVLHNCQUFzQix3QkFBd0I7QUFDeEYsU0FBUyxnQkFBZ0Isc0JBQXNCO0FBQy9DLE9BQU8sV0FBVztBQWtCWCxTQUFTLFlBQVk7QUFDMUIsUUFBTSxNQUFNLFFBQVEsYUFBYSxVQUFVLGNBQWM7QUFDekQsUUFBTSxPQUFPO0FBQUEsSUFBQyxRQUFRLElBQUk7QUFBQSxJQUFTLEdBQUcsT0FBTyxRQUFRLElBQUksUUFBUSxFQUFFLEVBQUUsTUFBTSxLQUFLLFNBQVM7QUFBQSxJQUN2RjtBQUFBLElBQWtDO0FBQUEsSUFBcUM7QUFBQSxJQUFrQjtBQUFBLEVBQVUsRUFBRSxPQUFPLE9BQU87QUFDckgsYUFBVyxLQUFLLE1BQU07QUFBRSxVQUFNLElBQUksS0FBSyxLQUFLLEdBQUcsR0FBRztBQUFHLFFBQUksR0FBRyxXQUFXLENBQUMsRUFBRyxRQUFPO0FBQUEsRUFBRztBQUNyRixTQUFPO0FBQ1Q7QUFJQSxTQUFTLElBQUksS0FBSyxNQUFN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TTtBQUFBLElBQ04saUJBQWlCO0FBQ2YsV0FBSyxTQUFTLEVBQUUsTUFBTSxTQUFTLFVBQVUsZ0JBQWdCLFFBQVEsS0FBSyxVQUFVLEVBQUUsSUFBSSxTQUFTLE9BQU8sS0FBSyxPQUFPLE9BQU8sS0FBSyxNQUFNLENBQUMsRUFBRSxDQUFDO0FBQUEsSUFDMUk7QUFBQSxFQUNGLEdBQUc7QUFBQTtBQUFBO0FBQUEsSUFHRCxNQUFNO0FBQUEsSUFDTixvQkFBb0I7QUFBQSxNQUNsQixPQUFPO0FBQUEsTUFDUCxRQUFRLE1BQU0sS0FBSztBQUNqQixjQUFNLE9BQU8sT0FBTyxPQUFPLElBQUksVUFBVSxDQUFDLENBQUMsRUFBRSxLQUFLLENBQUMsTUFBTSxFQUFFLFNBQVMsV0FBVyxFQUFFLGtCQUFrQixFQUFFLFNBQVMsTUFBTTtBQUNwSCxlQUFPLE9BQU8sS0FBSyxRQUFRLFdBQVcsbURBQW1ELEtBQUssUUFBUTtBQUFBLFFBQ3RHLElBQUk7QUFBQSxNQUNOO0FBQUEsSUFDRjtBQUFBLEVBQ0YsQ0FBQztBQUFBLEVBQ0QsT0FBTztBQUFBLElBQ0wsUUFBUTtBQUFBLElBQ1IsV0FBVztBQUFBLElBQ1gsV0FBVztBQUFBLElBQ1gsUUFBUTtBQUFBLElBQ1IsUUFBUTtBQUFBLElBQ1IsdUJBQXVCO0FBQUEsRUFDekI7QUFBQSxFQUNBLFFBQVEsRUFBRSxNQUFNLE1BQU0sTUFBTSxLQUFLO0FBQ25DLENBQUM7IiwKICAibmFtZXMiOiBbImZzIiwgImZpbGVVUkxUb1BhdGgiLCAiX192aXRlX2luamVjdGVkX29yaWdpbmFsX2ltcG9ydF9tZXRhX3VybCIsICJmaWxlVVJMVG9QYXRoIiwgImZzIl0KfQo=
