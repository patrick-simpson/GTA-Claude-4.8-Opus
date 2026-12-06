# Audit lane: overhangs (invisible walls past the drawn surface), Dec 6 2026

Branch `worktree-agent-a9b9f004a6c974623`, from main at 57874be (the world lane merged). Owner, Dec 5: "I still run
into walls where there's nothing." tools/world/ghostwalls.mjs (world lane) counts overhangs: a solid that is drawn on but
stands out past the drawing for 2+ face positions, 1.5 m+ deep, measured more than 1 m in from the face. Nothing under
1 m can count, so float noise (under ~0.15 m) is already outside the check; no extra threshold was needed and the tool's
rule is unchanged. No allow-list entries were added (none of the fixes needed a deliberate barrier).

## Counts

| Run | Boxes | Ghosts | Thin | Overhangs (total depth) | Ground walls |
|---|---|---|---|---|---|
| q=high before / after | 19441 / 22031 | 3 / 3 | 278 / 264 | 249 (983 m) / 41 (134 m) | 79 / 79 |
| q=low before / after | 19038 / 21628 | 2 / 2 | 263 / 249 | 238 (908 m) / 36 (117 m) | 75 / 75 |
| mobile before / after | 19417 / 21628 | 3 / 2 | 283 / 249 | 248 (960 m) / 36 (117 m) | 74 / 75 |

High "before" was re-run here (identical to the world lane's "after"); low and mobile "before" are the world lane's
runs of the same code. The mobile run's Auto quality chose low this time (same boxes as q=low), so its after row equals
low's. Boxes rose by ~2600 (round things are now many small boxes: the arena ~350, sea rocks, lighthouse, towers, silos).

## Causes fixed (overhangs at q=high, before)

- **Boardwalk shacks** (buildings.ts shack, 69): one box to the top of the false-front sign over the whole roof. Now the
  body to its parapet plus a 0.3 m slab for the false front.
- **Gable roofs** (buildings.ts oldtown/suburb/sheds/warehouses/court annex, 56; mainlandBuildings.ts gable/garage/church,
  11): a flat box at 60% of the rise stood 1-2 m out past the slopes. Now roofBox()/roofSolid(): the roof's height 0.9 m
  in from the eaves. (A stepped version was tried first: its steps became floors the probe stood on and it made 244
  overhangs; dropped.)
- **Derby arena** (places.ts buildArena, 40): 24 straight slices stood up to 5.7 m past the oval and 1-3 m in front of
  the risers. Now two rings of boxes that follow the ellipses (obbSlices.ts ellipseRing()/strips(), new): the first riser's
  height from its wall, full height from the second riser.
- **Siding rail cars and buffer stops** (train.ts, 20): 4.2 m and 2.6 m squares round turned cars and beams; now their
  turned footprints (obbSlices).
- **Round towers and silos** (buildings.ts bollard tower, lot silos): a 1.8 R square; now ellipseRing discs.
- **Lighthouse** (landmarks.ts): a 9 m square round a tapering tower; now a disc per painted band, gallery floor, lantern.
- **Sea rocks** (places.ts buildRocks, 5): a 1.4 r square; now layered discs at each layer's girth.
- **Freighter bow** (places.ts buildHarbor): full beam 8 m past the bow's start; now strips that narrow to the stem.
- **Hauled-out boats** (places.ts, 8): 3.2 m squares; now the hull's turned footprint.
- **Vance office portico** (buildings.ts civic, 17 face positions): one block filled the colonnade; now steps, six
  column props and the entablature overhead.
- **Triple-decker and gable porches** (mainlandBuildings.ts): one block to the porch roof; now each deck with its rail.
- **Ferry wharves** (ferryBoat.ts, 2 with 22 face positions): the deck's solid reached under the planks with nothing drawn
  there; edge boards (fascia) now drawn down to the solid's bottom.

## What is left (q=high, 41)

- dithersCampus.ts library (7, 29 m) and its 2 ghosts: the library model is not its massing; needs library collision
  from campus.py library() as chapelSolids() did. Not done here.
- Arena ring edges (6, 11 m) and boat slices (5, 9 m): curve-fitting remainders, each about 1.5-2 m.
- Triple-decker porches (4, 2.5 m at upper decks), Ferris wheel base (4, 1.9 m), a mainland block at 122,-2213 at
  roof height (2, 9 m), launchers (3), Postponement Hall tower top (1, at 23 m), Pardon's roof (1, at 12 m), squares (2),
  truck-stop board, lump, ground finish: one each.
- Ghosts unchanged in kind: the two library slices and a bench at -555,-2529.

## Pictures

scratch/overhang/before-1..5.png and after-1..5.png (tools/world/overhangshots.mjs, new: the five worst spots of the
before list, every collision box within 25 m drawn in red over the frame): the Ledger tower's square corners (1), the
Tepid Falls wharf (2), the Vance portico (3), two boardwalk shacks' sign-high boxes (4, 5).

## Checks

- npx tsc --noEmit clean; npm run build built.
- node tools/shot.mjs --dist --query q=high and --mobile: "errors": [] both.
- node tools/casino/sit.mjs: all tables 100/foot, no errors. node tools/crash/passenger.mjs: ALL PASS.
- node tools/lead/flipcheck.mjs --q high: "bad":0 in every scene.
- Not checked: driving or walking into the new shapes by hand (the arena gate, the portico, porches), frame time with
  ~13% more boxes (collision is per 24 m cell, so only local).

## Files

src/world: buildings.ts, mainlandBuildings.ts, places.ts, landmarks.ts, train.ts, ferryBoat.ts, obbSlices.ts.
tools/world/overhangshots.mjs (new). Nothing outside src/world and tools/world (plus this brief).
