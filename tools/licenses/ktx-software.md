# KTX-Software (build-time texture encoder)

- What: `toktx` (and `ktx`, `ktxinfo`) from the Khronos Group's KTX-Software, **v4.4.2**, the official Windows x64
  release. Used only at build time by `tools/assets/optimize.mjs` / `tools/phone/ktx.mjs` to write the `.ktx2` pictures
  (Basis Universal ETC1S and UASTC). Nothing from it ships in the game.
- Where: installed outside the repo at `C:/Users/User/KTX-Software/bin` on the laptop (found automatically; or set
  `KTX_BIN`). The deploy workflow installs the same release from Khronos' `.deb`.
- Source and releases: https://github.com/KhronosGroup/KTX-Software/releases
- Licence: Apache License 2.0 (KTX-Software, including the bundled Basis Universal encoder by Binomial LLC, also
  Apache 2.0). Its outputs (our .ktx2 files) carry no licence terms from the tool.

The runtime decoder is three.js's own `KTX2Loader` with the Basis Universal transcoder (`basis_transcoder.js/.wasm`,
Apache 2.0, Binomial LLC) copied from `node_modules/three/examples/jsm/libs/basis/` into `public/basis` by
`vite.config.ts`; no new runtime dependency.
