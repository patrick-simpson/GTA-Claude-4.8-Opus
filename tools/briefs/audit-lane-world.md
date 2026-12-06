# Audit lane: world (WLD1-*, WLD2-*), Dec 6 2026

Branch `worktree-agent-a5299aa9cf0888979` (based on fda44de). Source: C:/Users/User/Downloads/anti/PORT_CALAMITY_AUDIT.md,
verify/5.3-5.4.md and 5.5-5.6.md, and the second opinion (gemini_response.md), which was right about WLD1-BUG-01.

## Invisible walls (the owner's Dec 5 complaint)

tools/world/ghostwalls.mjs now also finds **overhangs**: a solid that is drawn on but stands out past what is drawn for a
stretch of its face (a bare face sample whose ray through the box meets something drawn more than 1 m in; 2+ such face
positions, 1.5 m+ deep). Counted and listed (`overhangs`, `overhangDepth`, `overhangBySource`); they fail only with
`--strict`, as a deep arcade or recessed doorway reads the same way. Both runs below use the new tool.

| Run | Boxes | Ghosts | Thin | Overhangs (total depth) | Ground walls |
|---|---|---|---|---|---|
| q=high before / after | 19199 / 19441 | 3 / 3 | 289 / 278 | 259 (1057 m) / 249 (983 m) | 79 / 79 |
| q=low before / after | 18796 / 19038 | 2 / 2 | 276 / 263 | 248 (982 m) / 238 (908 m) | 75 / 75 |
| mobile before / after | 19175 / 19417 | 3 / 3 | 296 / 283 | 258 (1034 m) / 248 (960 m) | 74 / 74 |

Gone: every dithersCampus `collide` bounding box (5, 4.8-12 m deep) and the worst mainland near-axis blocks (MainKit.solid,
an 11 m wedge at -662,-2113 among them; 28 to 24). The ghosts left are the ones from before: two library slices
(dithersCampus at -404,-2263: the library model, like the chapel, is not its massing's shape; next step: library collision
from campus.py library() as chapelSolids() does) and a bench at -555,-2529. An intermediate run had 12 ghosts: slicing
had split the chapel's old box into pieces the check could judge one by one, which showed the chapel problem fixed below.

What the overhangs left are: mostly island shacks and civic boxes in buildings.ts (Builder.box, 127, upper-storey samples
over pitched roofs), the arena (40) and train buffers: not turned-building wedges, not touched here.

## Per ID

| ID | Verdict | What |
|---|---|---|
| WLD1-BUG-01 | FIXED | obbSlices.ts: one box only when the rectangle is square within 5 cm (was ~2.4 deg: up to 11 m of wedge on a long mainland block); slices begin at the corners' positions so end triangles are sliced, not dropped; slice width shrinks for thin steep shapes; neighbouring slices merge while that costs under 10 cm (a building turned 1 deg is a few boxes, not one per metre). Never outside the footprint (scratch test over 0-90 deg and 7 shapes: worst overshoot 0.000 m). dithersCampus.ts lost its own 5.7 deg bounding-box shortcut; civicAssets.ts and houseAssets.ts sent any non-square angle under 0.01 through a two-corner box, now obbSlices. |
| (found by the new check) | FIXED | The Dithers chapel's collision came from the code-built massing, but the Blender model replaces it and differs: the 1 m fieldstone base was walk-through and the vestry rectangle stood 2-3 m off the drawn vestry. Its collision now comes from the model's plan (campus.py chapel()): chapelSolids(). Before the model loads, the stand-in massing is drawn over the model's collision (a few seconds). |
| WLD1-BUG-02 | FIXED | collide.ts addProp files a prop in every 24 m cell it reaches; forProps/resolveCircle skip repeats by q. Checked: a tree 0.7 m over a cell line now pushes a person 1.09 m from the far side (it was missed). |
| WLD1-BUG-03 | FIXED (inside-box part) | raycast(..., solidStart) hits at 0 from inside a box; weapons.ts trace() passes it, so a muzzle pushed through a wall no longer shoots through it. Default unchanged (camera pivot under an awning). Props still not in raycast: by design. |
| WLD1-BUG-04 | LEFT | Duplicate of SIM-BUG-02 (sim lane: peds.ts y=1 callers). pointBlocked ignoring props and the one-pass push are by design. |
| WLD1-BUG-05 | NOT A BUG | As the verifier: fence runs are axis edges, rail pad deliberate, Toggle parks boxes underground on purpose. |
| WLD1-BUG-06 | FIXED | snowCover.ts program key carries noSnow / disabled (`|noSnow`). Also covers WLD2-BUG-04 (moose coat). |
| WLD1-BUG-07 | FIXED | flood.ts closes the street graph's mainland edges (sampled along their polylines every 20 m), the old grid only when it is a separate list; re-closes every pass so a progress stage opening mid-flood does not reopen a wet street. |
| WLD1-BUG-08 | NOT A BUG (tint) | The present's wrap is green vertex colour; an instance colour multiplies it, so tints only darken (red gave black): the 0.0 lerp was deliberate. Dead tint code removed, comment says why. Deer flip and roofs(): not real (verifier). |
| WLD1-BUG-09 | NOT A BUG | carryMesh empties itself when the carried props land (count 0); prop removal is the event. |
| WLD1-BUG-10 | FIXED (winding) | mergeStatic re-winds non-indexed mirrored geometry (non-interleaved attributes). The "leak" is nil (originals never uploaded). |
| WLD1-PERF-01 | LEFT | 464 draw calls downtown: needs a measured merge plan (rafprobe), not a quick fix. |
| WLD1-PERF-02 | LEFT | Unmeasured one-time env flip; ShaderWarmup already scans. |
| WLD1-PERF-03/04/05 | NOT A BUG | By design (throttled; fallback only; deliberate hash gate). |
| WLD1-PERF-06 | LEFT | Small allocations only during the sleigh or a storm. |
| WLD1-ARCH-01 | LEFT | Chunk split: risk for ~3%. |
| WLD1-ARCH-02 | NOT A BUG | No world teardown path. |
| WLD2-BUG-01 | FIXED | train.ts: velocity from the simulated time (n x STEP), kept as it was on frames with no step; it read 0 every other frame at 120/144 Hz. |
| WLD2-BUG-02 | FIXED (stands) / LEFT (order) | SpeedScan staff standing at posts turned half round like the seats (same head() form). The one-frame update order is invisible and lives in core/game.ts. |
| WLD2-BUG-03 | NOT A BUG | As the verifier. |
| WLD2-BUG-04 | FIXED | By WLD1-BUG-06. |
| WLD2-BUG-05 | FIXED | Switch plate turns from the track's heading (+0/90 deg) instead of world 0/90; stand-in box geometry/material disposed when the model arrives. |
| WLD2-BUG-06 | FIXED (heading) | stuntRide.ts: leaving the loop on the floor, the car heads straight down the exit lane (along x), not 7.8 deg off. Container/ground snag unverified, banner subjective: left. |
| WLD2-BUG-07 | FIXED | ferryBoat.ts: the wharf rail has collision. |
| WLD2-BUG-08 | FIXED (casters) | civicAssets.ts pushes the shadow caster before the angled branch. Zero-thickness boxes harmless: left. |
| WLD2-BUG-09 | FIXED | launchers.ts distance toast on the game clock (update(dt)), not setTimeout. |
| WLD2-PERF-01 | LEFT | Not reproduced; Pardon's already primes. |
| WLD2-PERF-02 | FIXED (partly) | speedscanFloors.ts builds a floor while the lift is within 20 m of it, hidden, one a frame, and primes it. Not measured. |
| WLD2-PERF-03 | FIXED | casinoInterior.ts primes its group when built (90 m out). carpetTex's loop left (tens of ms, on approach). |
| WLD2-PERF-04 | LEFT | Small rare first-draw spikes; would need stage() per site. |
| WLD2-PERF-05/06/07 | NOT A BUG | As the verifier. |
| WLD2-PERF-08 | FIXED (fit2) | leaderBillboard.ts: fit2 was identical to fit; one function. |
| WLD2-PERF-09 | FIXED | dithersProps.ts dead quaternion removed; casino patrons settle() into their pose. |
| WLD2-PERF-10 | LEFT | The missing prime is in game/nightlife.ts (game lane). |
| WLD2-ARCH-01 | LEFT | Recommended skip. |
| WLD2-ARCH-02 | NOT A BUG | By design. |

## Files outside src/world

- src/ent/weapons.ts (ent lane): one line, trace() passes `solidStart` to col.raycast (WLD1-BUG-03).
- tools/world/ghostwalls.mjs, tools/world/ghostprobe.js: the overhang check.

## Checks

- npx tsc --noEmit: clean. npm run build: built.
- node tools/shot.mjs --dist --query q=high and --mobile: "errors": [] both.
- node tools/casino/sit.mjs: all tables 100/foot, no errors. node tools/crash/passenger.mjs: ALL PASS.
- node tools/lead/flipcheck.mjs --q high: 106 checks, "bad": 0 in all four scenes.
- Unit checks (scratch, not committed): obbSlices over 0-90 deg x 7 shapes never outside the footprint; a prop on a cell
  line stops a person from the far side; raycast solidStart hits at 0 from inside, default unchanged.
- Not run: no frame-time measurement of the casino prime or the SpeedScan floor pre-build; the SpeedScan staff facing
  and the stunt-loop exit were not looked at in the game.
