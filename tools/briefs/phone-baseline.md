# Phone graphics baseline (quality-dec4 unit 7)

**No phone was attached** (`adb devices` listed none), so every number below is **EMULATED**, not measured on a phone.
Re-run for the after-numbers of units 8-10: `node tools/phone/baseline.mjs` (writes tools/phone/baseline.json; `--only inventory|load|scenes`,
`--q auto,low,medium,high`, `--secs 8`, `--out file.json`). With a phone plugged in and authorised, `node tools/phone/baseline.mjs --phone`
runs the same scenes in the phone's own Chrome over adb/CDP (`--url` to override https://gta.doofus.live; always `?net=0`; tab closed at the end).
The `--phone` path is written but UNTESTED (no device).

## Method and hardware
- Hardware: the owner's Surface laptop, Intel Iris Xe (integrated) through ANGLE/D3D11, **headed** Chromium (real GPU, not software), `--mute-audio`.
- Phone emulation: Pixel 7-class landscape, 915x412 css px, device scale 2.625 (the game then sets its own pixel ratio: 1.5 at low/medium, 2 at high; canvas 1372x618 / 1830x824), touch, CPU throttled **4x** (`Emulation.setCPUThrottlingRate`).
- Load run: the production build in `dist/` (built 2026-12-05 06:17 UTC) served gzipped like the live site, cold cache, "Fast 4G" (9 Mbit/s down, 165 ms), CPU 4x. Bytes are what the server sent (the model worker's requests included).
- Scene runs: the source through Vite, `?net=0&save=0`, 13:00, downtown at (-30, 0) heading north. **stand** = on foot, still. **drive** = a sedan with throttle held, x and heading pinned on the street, turned round at the ends (about 28 m/s). 8 s of the real loop, rAF deltas (first 1.5 s dropped), no forced GPU sync. Same place, hour and seconds every run (the game has no random-seed switch; the scenes do not depend on one).
- Auto = no `q=` (the governor picks). Under the 4x throttle its first-visit benchmark chose **low**, so Auto equals low here.
- Memory: `texMB` = every texture reachable from scene materials, width*height*4 (x4/3 with mips); `geoMB` = geometry buffer bytes; `heapMB` = `performance.memory` JS heap. These are estimates, not a GPU readout.

## Caveats (read before quoting)
- **GPU-bound costs are understated for a phone**: an integrated laptop GPU is still faster than most phone GPUs, and the CPU throttle only approximates a phone CPU. Use for before/after on this machine, not as phone fps.
- The display runs at 120 Hz here, so frame times land on multiples of 8.3 ms (25, 41.7, 50 ...). Medians of 25 / 41.6 mean 3 / 5 refreshes.
- Frame times at low are CPU-bound under the throttle; at medium/high the GPU+CPU both grow. Worst-frame values include a few first-seconds streaming hitches.
- Draw-call categories are by ownership (vehicles/people systems; world group children by name). `props/other` is a catch-all (many unnamed instanced groups: lamps, trees, signs, rental docks, fishing, christmas...) and `streets+ground` includes the ground system's own instanced props. Splitting these further is a job for unit 10.
- Shadow-pass draws are counted separately (`[shadow]`); low draws no shadows.

## Frame times (emulated, downtown, ms per frame)
| q | mode | fps | median | p95 | p99 | worst | frames >33 ms | draw calls | triangles (k) |
|---|---|---|---|---|---|---|---|---|---|
| auto (=low) | stand | 36.3 | 25 | 41.6 | 58.3 | 116.5 | 15% | 454 | 682 |
| auto (=low) | drive | 35.0 | 25 | 41.7 | 75.1 | 83.3 | 17% | 454 | 682 |
| low | stand | 38.3 | 25 | 33.5 | 58.3 | 108.3 | 9% | 452 | 679 |
| low | drive | 35.2 | 25 | 41.7 | 66.9 | 91.8 | 16% | 452 | 679 |
| medium | stand | 24.0 | 41.6 | 58.4 | 91.7 | 100.0 | 73% | 549 | 1363 |
| medium | drive | 21.2 | 41.8 | 66.7 | 83.4 | 108.3 | 95% | 549 | 1363 |
| high | stand | 20.7 | 41.8 | 66.7 | 83.5 | 100.1 | 96% | 625 | 2131 |
| high | drive | 17.6 | 50.1 | 83.5 | 108.4 | 125.1 | 100% | 625 | 2131 |

(Draw calls and triangles: one frame including shadow passes, counted through `renderBufferDirect`; the game's own `renderer.info` after a frame says the same.)

## Memory (emulated run, downtown after the opening downloads settled)
| q | scene textures | texture est. | geometry buffers | JS heap | GL textures / geometries / programs |
|---|---|---|---|---|---|
| auto/low | 120 | 183 MB | 86 MB | 194-243 MB | 103 / 524 / 126 |
| medium | 144 | 346 MB | 142 MB | 350 MB | 136 / 597 / 152 |
| high | 170 | 617 MB | 161 MB | 395 MB | 172 / 700 / 156 |

## Load to playable (emulated: dist, Fast 4G, CPU 4x, cold cache)
| q | title card | world ready | playable | bytes on the wire | files |
|---|---|---|---|---|---|
| auto (chose low) | 0.45 s | 16.6 s | 16.8 s | 3946 KB | 25 |
| low | 0.47 s | 16.6 s | 16.8 s | 3946 KB | 25 |

Wire by type: js 1331 KB, glb 1673 KB, webp (textures) 795 KB, fonts 124 KB, css 24 KB (raw before gzip: 8323 KB). This is only what the opening view needs; more models and textures stream later, up to the full 14.3 MB of texture files below. Medium/high were not load-timed (the phone's Auto lands on the low end first).

## Texture inventory (laptop, files in public/, GPU = w*h*4*4/3 RGBA8 + mips)
53 image files, **14.3 MB on disk (WebP), 565 MB in GPU memory if everything is resident** (hosts that cap it do not load the lot at once: the scene run at high holds 617 MB, low 183 MB). No textures are embedded in GLBs; all are separate .webp.
If every texture became GPU-compressed (KTX2 -> BC7/ASTC 8 bpp) the GPU total drops about 4x to ~141 MB (~71 MB at 4 bpp); on-disk size would change little (ETC1S/UASTC are about the same as WebP or a bit larger; the win is memory and decode time, not download).

| Group | files | disk | GPU (RGBA8+mips) |
|---|---|---|---|
| cars (sheets + wheels, 4096 and 1024 sizes, per-model 1024 maps) | cars_sheet_n/o 4096x4096 x2 + wheels etc. | 4158 KB | 173 MB |
| flora (atlas, far, masks) | 5 | 1557 KB | 79 MB |
| casino | 3 | 1376 KB | 43 MB |
| art posters/boards etc (textures/) | 6 | 943 KB | 53 MB |
| mainst + riverfront + civic | 5 | 2444 KB | 65 MB |
| everything else in models/ | 29 | 3418 KB | 141 MB |

Largest single textures: `cars_sheet_o.webp` 4096x4096 (2676 KB disk, 85 MB GPU), `cars_sheet_n.webp` 4096x4096 (1406 KB, 85 MB), then thirteen 2048x2048 files at 21 MB each (casino_o, casino_kit_l, civic_o, flora_far, flora_far_mask, mainst_o, riverfront_o, art/boards, art/posters ...). Full per-file list with width, height, disk and GPU bytes: `tools/phone/baseline.json` -> `inventory.all` (`[file, w, h, diskBytes, gpuBytes]`).

## Draw calls by category, downtown (one frame; main pass, then shadow pass)
| category | low calls / tris(k) | medium main + shadow | high main + shadow |
|---|---|---|---|
| buildings | 81 / 173 | 79 + 20 (199k + 53k) | 80 + 22 (210k + 87k) |
| streets + ground (incl. instanced props) | 68 / 279 | 63 + 16 (359k + 100k) | 108 + 15 (753k + 90k) |
| props / other (catch-all) | 292 / 194 | 316 + 35 (391k + 75k) | 329 + 51 (609k + 123k) |
| cars | 15 / 19 | 20 + 18 (61k + 38k) | 20 + 18 (88k + 65k) |
| people | 2 / 3 | 4 + 4 (20k + 20k) | 4 + 4 (20k + 20k) |
| total | 452 / 679 | 549 / 1363 | 625 / 2131 |

Impostor view for unit 10: buildings are only about 80 calls but ~200k triangles; the call count is dominated by `props/other` (~300 calls at every level), so impostors for far buildings help triangles more than calls, and merging/instancing the prop groups helps calls most.

## Top costs, in order
1. **Medium and high roughly halve the frame rate vs low** under the same emulation (25 -> 42-50 ms medians); high drives 100% of frames over 33 ms. Extra triangles (680k -> 2.1M), shadow passes and the higher pixel ratio are the visible differences.
2. **Texture memory**: 183 MB at low, 346 at medium, 617 at high, of which the two 4096x4096 car sheets alone are 170 MB. Most of this disappears with KTX2 (unit 8).
3. **Triangles at high**: ground+instanced props 753k and props/other 609k of 2.1M; buildings are only 210k.
4. **Draw calls**: 450-625 per frame, ~300 of them `props/other` (many small unnamed instanced groups); shadow passes add ~100.
5. **Load**: 16.8 s to playable at Fast 4G + 4x CPU, 3.9 MB on the wire (js 1.3 MB, models 1.7 MB, textures 0.8 MB); plus a JS heap of 195-395 MB.
6. Also seen: 126-156 shader programs compiled; the governor puts a throttled device on low at first visit.

## Not measured
- Real phone (none attached): GPU memory from the device, thermal throttling, true fps, Chrome's own GPU memory. performance.memory exists in Chromium so `heapMB` is filled; on the phone `--phone` fills the same fields.
- Medium/high load times; audio (muted everywhere); multiplayer (`?net=0` throughout).
