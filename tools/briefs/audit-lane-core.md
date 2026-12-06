# Audit lane: core (CORE-*, FX-*), Dec 6 2026

Per ID: FIXED / LEFT (why) / NOT A BUG (why). Branch worktree-agent-a4633c2d84caf7894.

| ID | Result | Notes |
|---|---|---|
| CORE-SEC-02 | FIXED | `Cheats.claims(e)` says whether a key press is a letter of a cheat word being typed (works whether or not Input has recorded the key yet). Photo (O), Spectate (U), Fireworks (L) and Replay (J) ask it before reacting. A half-typed word is dropped after 4 s idle (`Input.typedAt`). `Game.cheats` is now public (was private). Fireworks also got the typing-in-a-text-box guard (FX-BUG-01 part). Multiplayer-abuse part: NOT A BUG (cheats are intentional, see verifier). |
| CORE-BUG-05 | FIXED | A real mouse event more than 1.5 s after the last touch gives the mouse back (`touch=false`, body class removed) unless the device has no fine pointer at all (phones). Gamepad look is scaled by dt (`poll(dt)`, 60 Hz baseline, dt capped 0.05). Blur/visibility "stuck" part: NOT A BUG per verifier. |
| CORE-BUG-01 | FIXED (isolation) / LEFT (off()) | `Game.emit` and `Gfx.set` wrap each listener in try/catch. No `off()`: subscribers are boot-time singletons. |
| CORE-BUG-02 | FIXED | fps readout smooths by time (1 - exp(-dt/0.35)) and ignores resume gaps (dt >= 0.25). |
| CORE-BUG-03 | FIXED (startup copy) / LEFT (twin VBO) | `flip.add` builds the twin over the same array instead of `clone()` (no big throwaway copy). Freeing the unused twin's VBO on `remove()` is not possible here: three r167 `BufferAttribute` has no dispose and the renderer frees buffers only through a geometry. Partial-range corruption: NOT A BUG per verifier. |
| CORE-BUG-04 | LEFT | Documented design; touches save-conflict semantics. Owner/Opus judgement, low priority. |
| CORE-BUG-06 | FIXED (stall) / NOT A BUG (rest) | Idle-based 30 s abort in the asset worker and in `direct()` (a slow big file keeps going; a dead connection frees its lane, the file reads as missing). KTX probe context asks for `high-performance`. One-shot `bytes()` is by design. Worker blob URL / loader dispose left (minor). |
| CORE-BUG-07 | NOT A BUG | By design, measured ladder. |
| CORE-BUG-08 | FIXED (bloom, LUT) / LEFT (rest) | Photo exposure now scales the bloom glow; `loadLut` resets its lock on failure (a later ask retries) and closes the ImageBitmap. AO vs height fog and the module-load 32^3 texture left (taste / negligible). |
| CORE-BUG-09 | FIXED | `resize()` clamps to >= 1 px. Update check: 10 s abort, and no polling while the tab is hidden. `run()` double call: not a real path. |
| CORE-BUG-10 | FIXED | Boarding the train no longer shows two toasts (`cycleView(..., quiet)`). Fall clamp is deliberate. |
| CORE-SEC-01 | NOT A BUG | `window.__game` kept by design (owner instruction). |
| CORE-PERF-01 | NOT A BUG | By design. |
| CORE-ARCH-01 | NOT A BUG | Refactor wish. |
| FX-BUG-03 | FIXED | Second opinion is right on the uniforms: pools A and B share `uni` but only A's `onBeforeRender` set `uLightV`, `tDepth`, `uSoft`, `uRes`, `uNearFar`; with A empty and hidden, B's sparks/flashes drew with stale values (possibly a disposed depth texture). Both pools now use the same callback. Drag is now `1 - exp(-drag*dt)` (same as fireworks). Exhaust burst probability left as is (0.45 s cosmetic). |
| FX-BUG-01 | FIXED (keydown guard) / LEFT (rest) | Typing guard added. `sky.rate === 0` keeps t=-1: dev-only state, left. BufferFlip claim and ring order: NOT A BUG. |
| FX-BUG-02 | FIXED | `Spectate.place` restores fov 60 / near 0.4 and hides the cab interior; Photo opened while spectating anchors its 45 m radius to where the lens was, not the local player. Not run in game (niche setup). |
| FX-BUG-04 | FIXED | Replay look smoothing and play rate use dt (0.18/frame at 60 Hz maps to 1 - exp(-11.9 dt)). Retention/teleport parts left (theoretical). |
| FX-BUG-05 | FIXED (helm wheel, loco shell) | Ferry helm wheel is now steered. The loco shell is hidden when the interior becomes visible (`setVisible`), not at `place()`. No dispose(): not a defect. Not run in game. |
| FX-BUG-06 | LEFT | `vehicles.ghostList` does not exist in this tree; remote players' cars are not `Vehicle`s, so skids for them would need a net-side feed (outside this lane). Upload-range cost: small, skids only, left. |
| FX-PERF-01 | NOT A BUG | Per verifier. |

## Files outside the lane
None. src/core/game.ts, camera.ts, input.ts are in src/core; all edits are small.

## Checks
npx tsc --noEmit clean; npm run build ok; shot --dist q=high and --mobile: "errors": []; tools/casino/sit.mjs ok (stakes 100 before and after); tools/crash/passenger.mjs ALL PASS; tools/lead/flipcheck.mjs --q high downtown,nightrain: bad 0 (59 checks); typing DOOFUS opens no Photo (O alone still does). Not run in game: FX-BUG-02, FX-BUG-05, gamepad dt, touch-laptop mouse.
