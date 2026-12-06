# Audit lane: build (BLD-*, OPS-*), Dec 6

Branch: worktree-agent-a4228f46a381fc702 (based on main fda44de). Not pushed, not merged.

## FIXED

- **BLD-BUG-02** (declare build tools): `sharp@^0.35.5` and `esbuild@^0.21.5` added to devDependencies at the
  versions already installed. package-lock.json gains only the two root specifiers; resolved versions unchanged.
- **OPS-SEC-02** (KTX install fails silently): the `|| echo` fallback in `.github/workflows/deploy.yml` now emits a
  `::warning` annotation, so a missing toktx shows on the run summary. The deploy still succeeds on purpose (a
  Khronos download hiccup must not block deploys). A hard failure is an owner decision, see OWNER.
- **OPS-ARCH-02** (committed bytecode): the six tracked `.pyc` files under `tools/trailer/blender/__pycache__/`
  are untracked (`git rm --cached`); `.gitignore` gains `__pycache__/` and `*.pyc`.
- **OPS-ARCH-03** (two tiny items only): dead `const boot = null;` removed from `tools/assets/rafprobe.mjs`; `.ktx2`
  added to the MIME table in `tools/assets/netload.mjs`. The rest of the 73 hardcoded paths is LEFT (see below).

## NOT A BUG / NO CHANGE

- **BLD-BUG-01** (transcoder copy on import): verifier found it NOT REAL. The copy is also needed by `npm run dev`
  (the game loads `public/basis` at runtime), and `public/basis` is git-tracked, so the copy is a no-op today.
  Moving it to build-only would break dev. No change.
- **BLD-BUG-03** (`sizesOf` / `boot` chunk matching): NOT REAL per verifier (no subdirectories in `public/models`;
  the `boot` preload is present in `dist`). No change.
- **OPS-BUG-02** (`sleep 25` and repo name): the sleep is a deliberate, commented workaround; the stale repo name is
  in a draft workflow for another repo that redirects. No change.

## LEFT

- **BLD-PERF-01** (code splitting): not done, needs bundle measurement and touches src (main.ts, fishing.ts, and
  the shared boot graph). Suggested first step: a `three` vendor chunk (cache hits across deploys).
- **BLD-PERF-02** (57 MB `public/promo`): hosting is an owner decision (cost, external base URL).
- **BLD-BUG-04** (`sourcemap: false`): owner decision (publishes maps in dist; no error reporter to use them).
- **BLD-ARCH-01** (strict flags): `noUnusedLocals` / `noUnusedParameters` produce 68 errors in src
  (semester.ts x4, train.ts x3, textures.ts x3, pursuit.ts x3, derby.ts x3, autopilot.ts x3, trouble.ts x3,
  seasonFx.ts x2, and others). Turning them on now would fail `npm run build`. Needs the game, world and audio
  lanes to clear them first. `noUncheckedIndexedAccess` not attempted (about 9,000 errors per the verifier).
- **OPS-ARCH-03** (remaining path cleanup across `tools/`): these are the owner's laptop tools, never run in CI.
  Portability work is low value; not attempted.
- **OPS-ARCH-04** (orphaned `next/`): cosmetic. Deleting it also means editing the PLAN.md:37 line, which is outside
  this lane. Left for a docs pass.
- **OPS-BUG-01** (CI test gate): a gate would change the "push often, every push deploys" model. Owner decision.
  If the owner wants one cheap gate, a `server/` typecheck step is the candidate; not added here.

## OWNER

- **OPS-SEC-01** / **OPS-ARCH-01**: which branches deploy, the `github-pages` environment policy, and the GitHub
  default branch. Not touched.
- **OPS-SEC-02** hard fail: should a failed toktx install stop the deploy? Currently it warns only.
- **OPS-BUG-01**: whether to add any CI test or typecheck gate.
- **BLD-PERF-02**, **BLD-BUG-04**, **BLD-PERF-01** (vendor-chunk and promo hosting decisions above).

## Checks

- `npm ci`: passes (audit warnings are pre-existing, not from this change).
- `npx tsc --noEmit`: exit 0.
- `npm run build`: see the report that accompanies this file.

## Files touched

- `package.json`, `package-lock.json` (devDependencies)
- `.github/workflows/deploy.yml` (warning annotation)
- `.gitignore` (pycache)
- `tools/trailer/blender/__pycache__/*.pyc` (untracked, files kept on disk)
- `tools/assets/rafprobe.mjs`, `tools/assets/netload.mjs`
- `tools/briefs/audit-lane-build.md` (this file)

Nothing under `src/` changed. `PROTOCOL_VERSION` untouched.
