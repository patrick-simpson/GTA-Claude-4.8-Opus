# Glitch audit, Dec 4 2026 (unit 4, read-only)

Method: scripted play in headless Chromium on the laptop, `?net=0` throughout, q=high (phone checks at q=medium). Scripts and
pictures are in `scratch/audit4/` (`a1_ss.mjs` lobby, `a2_lift.mjs` + `a3_zf.mjs` lifts, `a4_rooms.mjs` interiors, `a5_ped.mjs`
/ `a7_who.mjs` / `a18.mjs` people, `a8_ui.mjs` menus and phone, `a14.mjs` weather, `a15.mjs` water, `a17.mjs` frame times,
`a19.mjs` SpeedScan floors, `a20.mjs` death and photo, `a21.mjs` districts). Contact sheets: `sheet_*.png`.

Coverage and honest limits. DONE: SpeedScan HQ (lobby, all 8 lift stops, every floor), Pardon's, the 3 civic rooms, diner, pub,
casino floor, weather (clear/rain/fog, day/night), swimming and washing up, death/respawn, photo mode, pause/map at 1280x720,
360x640 and phone-touch (360x640 and 844x390), frame times in a 50 s drive, district views (bridge, landing, Tepid Falls,
campus, river). People motion was sampled in 9 outdoor spots plus every interior (about 270,000 person-frames). NOT DONE for
lack of budget: trains/ferries/taxi rides, races/derby, missions and jobs, shops/wardrobe panels, radio, police pursuit pictures,
fire, seasons other than the date's real winter (and `season=summer` for water). No console warnings and no console errors
appeared in any run.

Not re-measured but still broken per the lead (see `quality-dec4.md`): drivers never thrown in a crash; a ragdoll passes through
other cars; getting out with F slides on other screens; test weather "clear" still snows (it is the winter season, not a bug of
weather); casino leftovers (hard to spot by day, win badge covers the cards ~2 s, poker table decor only, boxy slot cabinets).

Size: S under an hour, M a few hours, L a day. "Blender" = needs the laptop's Blender.

---

## A. The owner's two examples

### 1. SpeedScan lift floor looks weird (z-fighting, and the floor changes at every stop)  [S to M; lobby/42/roof need Blender]
- **Status: FIXED (fix round 1): `speedscanInterior.ts` raises the car mesh 4 mm (14 mm on the code-built floors, whose floor plane sits at 10 mm); all lift stops now show the same brown car floor, steady at 0/4/30 mm camera offsets (`scratch/fix5/lift_sheet.png`, `zf_*.png`).**
- Sees: standing in a lift car at the lobby, the floor is a cow-hide of cream and dark-brown patches with saw-tooth edges that
  swim as the camera moves. At the other stops the car floor is a different thing each time: 12 grey-blue checker, 20 dark navy
  with diamonds, 28 tan with soft shadow bars, 34 pastel confetti, 42/70/roof dark brown. The same lift car should look the same.
- Repro: `node scratch/audit4/a2_lift.mjs` (eight pictures, sheet `scratch/audit4/lift_sheet.png`); z-fight proof
  `node scratch/audit4/a3_zf.mjs` gives `zf_0/1/2.png` with the camera moved 4 mm and 30 mm: the patches change shape completely
  (`zf_sheet.png`). Camera at car centre (27-4.125, 32-4.6), looking down at the floor.
- Cause (lobby, confirmed by the 4 mm test): the lift car mesh `in_car` is placed at exactly `LEVELS[l].y`
  (`src/world/speedscanInterior.ts:161-166`, matrix at `L.y`), the same height as the baked floor of `in_lobby` (and `in_office`,
  `in_roof`) so two floors are coplanar (cream lobby tile vs the car's brown). Fix: raise the car floor 2-3 mm, or cut the car
  footprint out of the lobby/office floor in `tools/blender` (the cut is the clean one). For the five code-built floors
  (12/20/28/34/70) the car sits in the group from `speedscanFloors.ts`; the different colours there say the floor's own slab
  (`speedscanFloors.ts:244, 312, 390` start the room slab at y 0..0.001, 1 mm thick, so any overlap fights the car floor) covers
  the car footprint. I did not isolate which mesh it is; hiding the car mesh at stop 12 would show it in one run.

### 2. People walk backwards in SpeedScan HQ  [S, no Blender]
- **Status: FIXED: `speedscanInterior.ts` walkers `atan2(dx, dz)`; `a1_ss.mjs` now prints `lobby moon []`. Not checked: `heist.ts:689/898` (left as meant to face away).**
- Sees: the three lobby walkers and the office-floor walkers stride forward with their bodies turned the other way (feet move
  as if walking, the person travels back first).
- Evidence: 100% of walking frames moonwalk (velocity vs heading > 100 degrees): `a1_ss.mjs` printed n=438 bad=438, n=492
  bad=492, n=375 bad=375 for the three lobby walkers (v 1.25 m/s). Everywhere else people were clean: Pardon's 0, the three
  civic rooms and the casino 0 steady cases (at most 1-3% of frames at corners), diner and pub 0, nine outdoor spots 0.
- Cause: `src/world/speedscanInterior.ts:369` `p.h = Math.atan2(-dx, -dz)`. In this codebase heading is `atan2(dx, dz)`
  (nose = (sin h, cos h): `peds.ts:852`, `nightlife.ts:287`, `delivery.ts:457`). Pardon's can use the minus signs because its store
  frame is rotated 180 degrees (`pardonsStock.ts:876`); the SpeedScan model frame is only a translation, so the copy is wrong.
  Fix: remove the two minus signs. Also look at `heist.ts:689` (guard) and `heist.ts:898` (contact) which use the same
  minus form, to see that they are meant to face away.

---

## B. Things every player sees (ranked)

### 3. The objective marker is a huge flat teal wall  [S, no Blender]
- **Status: FIXED: `game/script.ts` slim (r 0.3-0.6 m) soft column, per-beam material fading with distance, fog on, dimmer at night (`scratch/fix5/beacon_sheet.png`).**
- Sees: from the start, a translucent teal slab about 8 m wide and tall as a building stands at the left of the street, with the
  buildings behind it ghosting through, and a teal ring on the ground. It reads as a glass wall, not a beam. It stays at full
  strength in rain, fog and at night (brighter and glowing at night).
- Repro: any start, `teleport(27,60,0)`; `scratch/audit4/w_day_clear.png`, `w_night_clear.png`, `w_fog.png`, `teal_a.png`.
- Cause: `src/game/script.ts:206-215`: a 24-sided open cylinder of radius `r` (default 4, so 8 m across), 30 m tall, with a
  fade map that is 0.8 white at the bottom and no outline. Make it a thin ring plus a narrow column (radius 0.6 to 1.2) and
  fade much sooner; keep the big ring on the ground only.

### 4. The same notice shows twice at once  [S]
- **Status: FIXED: `game/events.ts` announces an event once per 5 real minutes; `ui/hud.ts` `toast()` drops the same text within 20 s.**
- Sees: "Derby Night is on at Flounder Field" twice, stacked, with different NO. numbers.
- Repro: `g.setTime(22)` then `g.setTime(14)` then `g.setTime(22)` (see `a14.mjs`); `scratch/audit4/w_casino_far_night.png`
  shows both slips. Any time skip across an event window does it (sleeping, fast travel past a window, test clocks).
- Cause: `src/game/events.ts:188-190` toasts whenever `open` goes false to true; `this.was` flips each time the calendar
  window leaves and returns, and `Hud.toast` (`src/ui/hud.ts:1154`) has no de-duplication. Fix: remember the last announced
  window per event (id plus the window's start) in `events.ts`, and make `toast()` drop a text already showing or queued.

### 5. Map help line collides with the Race Builder and Places buttons; the map is crowded  [S]
- **Status: FIXED: `ui/menu.css` help line is a two-line strip at the bottom (full text in tooltip); `ui/menu.ts` canvas legend moved up clear of it. Places panel over the map's east third LEFT (design).**
- Sees: on the Map tab the long help line ("Drag to move, wheel or pinch to zoom, ...") is printed under the RACE BUILDER
  button at the top left and runs into the Places panel; two lines of it overlap each other and are cut at the card's edge.
  The Harbour Line legend sits on top of the south-west of the island map, and the Places panel covers the east third of it.
  "PLACES FOUND 1 / 32" and the chart caption overlap at phone size.
- Repro: `a8_ui.mjs` (desktop), pictures `ui_d_pause.png`, `ui_t360_pause.png`, `ui_t844_pause.png`.
- Cause: `src/ui/menu.css:90-99` `.mn-maphelp` is `position:absolute; top/left .6em` with no width cap, in the same corner as the
  Race Builder button; the markup is `src/ui/menu.ts:132`. Fix: a max-width and put the help line in a strip of its own below
  the map (or behind a "?" button); give the legend and Places panel their own space on narrow cards.

### 6. Pause card on a phone: tabs cut off, buttons crowded  [M]
- **Status: FIXED (tabs, footer): `ui/menu.css` under 560 px the tab row scrolls sideways with smaller tabs and the footer buttons stay on one line (`scratch/fix5/ui_t360_after.png`). LEFT: Places as a drawer on phones.**
- Sees: at 360x640 the dossier shows only Map, Progress, Stats and half of Settings; Controls, Wardrobe and Unlocks (tabs 5-7) are
  off the right edge. The Places panel covers most of the map and the Resume / New Game / Watch the Trailer row is cramped
  (Watch the Trailer wraps to three lines). Same at 844x390 (landscape): the card fits but the text is tiny.
- Repro: `MOB=2 W=360 H=640 node scratch/audit4/a8_ui.mjs` (touch context) and `MOB=1 ...` (narrow desktop); sheet `sheet_touch.png`.
- Cause: tab row has no wrap or scroll cue (`src/ui/menu.ts` tabs, `menu.css`); the `mn-tab` right edges measured at 447, 550,
  642 px on a 360 px screen. Fix: scroll cue or a two-row tab bar under 480 px; Places as a drawer.

### 7. First-run Quick Reference card covers the radar and the toast  [S]
- **Status: FIXED: `ui/hud.css` card is capped above the radar and shrinks under 900 px (`scratch/fix5/pole_after.png` shows it).**
- Sees: at 1280x720 the "Quick Reference" card (before you press K) runs down over the top of the radar ring and overlaps the
  "Place found" notice's left side at 844 wide; on the narrow (non-touch) window it covers half the screen and the player.
- Repro: `ui_d_play.png`, `ui_p_play.png`. Cause: `.hud-keys` (src/ui/hud.ts and hud.css) fixed height with no avoiding of the
  radar. Fix: shrink the card under 800 px and keep it above the radar. (hud.ts is off limits to this audit, so only noted.)

### 8. After a respawn the camera sits inside the player's head (headless figure)  [S]
- **Status: LEFT: not reproduced as a camera fault: in `h_after.png` the head is under the CLOCKED OUT stamp, the camera is at the normal boom. If real it is in `ent/player.ts` (off limits).**
- Sees: after "CLOCKED OUT" the new body is seen from behind with no head, the camera at neck height right behind the shoulders,
  for about a second or more.
- Repro: `a20.mjs`: `player.health = 0`, 5 steps, then 60 steps; `scratch/audit4/h_after.png`.
- Cause (suspected, not isolated): respawn teleports the player but the camera eases from its old spot or `cam.snap()` runs
  before the player's final position; see the respawn path in `src/ent/player.ts` / `src/core/camera.ts` (player.ts is being
  changed by another worker, so check after that lands).

### 9. Camera is blocked by a thin pole in the middle of the screen  [S]
- **Status: FIXED: it was a Christmas street tree 1.2 m in front of the lens. `core/camera.ts` now walks the view around a blocking prop when she stands still on foot (`scratch/fix5/pole_before.png` vs `pole_after.png`).**
- Sees: at the east edge of the casino approach the whole screen is one dark blue vertical pole with a green arrow and orange,
  pink and blue diamonds hung on it; the player is hidden behind it.
- Repro: `teleport(27, 90, 0)`, 40 steps; `scratch/audit4/teal_b.png`. Cause: the third-person camera does not pull in for a
  thin sign or lamp pole in front of it (`src/core/camera.ts` collision probe seems to test only buildings and solids). Which
  object this is I did not identify; it is at x 27, z 86 to 90.

### 10. Long frames the first time something is built  [M]
- **Status: LEFT: needs per-store/car-kind idle pre-warm work (M); not attempted this round.**
- Sees: a hitch of about half a second the first time you walk up to Pardon's, enter the library, or drive each car kind.
- Evidence (tick only, frozen clock, so a real run is worse): Pardon's first approach 463 ms; library first entry 530 ms; first
  drive of a sedan 810 ms, a sports car 646 ms (and 104 ms the second kind), Bolt 844 ms, coupe 272 ms; SpeedScan floor 12 first
  entry 76 ms; during a 50 s drive 15 frames over 50 ms with three at 121, 128 and 228 ms (`a17.mjs`, positions printed).
- Cause: the build happens on the frame the player arrives (store, room and car-kind caches). Fix: build in idle slices a few
  seconds before the door or when a kind is first seen on the street, as `assets.ts` does for downloads.

### 11. Player stands 4 cm into the lobby floor  [S]
- **Status: FIXED: `world/plan.ts` `setGroundExtra2` + `speedscanInterior.ts`: lobby footprint ground is 0.2; player y 0.2 in `a1_ss.mjs`. Roof deck (322.0 vs 322.1) LEFT.**
- Evidence: player `y` = 0.16 inside the lobby while the lobby floor and its walkers are at 0.2 (`LEVELS[0].y`,
  `speedscanInterior.ts:31`); on the roof deck the player is at 322.0 while the deck is 322.1. Feet clip the floor and the shadow
  line looks off. Cause: the player's ground height comes from the street (0.16) and is not lifted for the interior. Fix: use the
  level height as the ground while the camera is in the lobby, as the lifts already do for `person.y`.

### 12. "(Pending)" and friends in made-up names  [S]
- **Status: FIXED: `net/names.ts` `nameText` skips bracketed words; indexes untouched, nothing renumbered.**
- Sees: names like "Overdue Wrench (Pending)" on boards and panels.
- Cause: not a bug. `src/net/names.ts:29-33` has a list of joke suffixes: "(Allegedly)", "(Pending)", "(Appealing)", "(Form 55)",
  "(Unverified)". They read as debug state. Decide: keep only the ones that read as part of a name (Jr., Esq., the Damp), drop
  the bracketed ones; or tell players once (a tooltip on the first board) that they are jokes. (names.ts is in the net area being
  changed now, so wait.)

### 13. Lift prompt is hard to read  [S]
- **Status: FIXED: `speedscanInterior.ts` prompt reads "1 = Lobby · 2 = Floor 12 · ...".**
- Sees: "Next floor · or press 1-8: 1 L 2 12 3 20 4 28 5 34 6 42 7 70 8 R" runs digits together ("2 12 3 20"). Cause:
  `speedscanInterior.ts:294`. Fix: "1 Lobby · 2 Floor 12 · ..." or a small floor list.

---

## C. SpeedScan HQ, the rest

### 14. Floors 12, 20, 28, 34, 70 are near-empty rooms  [M to L]
- **Status: LEFT: more props/walls need Blender or a larger build.**
- Sees: standing in the landing of each floor, a long blank wall, one big dark box (20), a plain floor and four to five people
  standing still. Floor 34 ("under renovation") has a floor of random pastel specks that reads as noise, not as dust sheets
  or tiles. Floor 28's break room has a tan floor and a blank wall.
- Repro: `a19.mjs` pictures `f_12.png` to `f_34.png`, sheet `sheet_f1.png`.
- Cause: the floors are built in code from a few boxes (`speedscanFloors.ts`); no wall art, windows are glare only. Fix: more
  props and wall surfaces, a real renovation floor texture; Blender only if baked.

### 15. Landings share one grey wall and the car doors open onto bare floors  [S, low]
- **Status: LEFT: not isolated.**
- Sees: at 42, 70 and the roof the first thing in sight is the lift door and a 20-cm-wide open strip at the left of the frame
  that shows the other room (`f_42.png`, `f_R.png`); looks like a seam in the picture rather than a gap. Not isolated; check from
  the landing in person.

### 16. SpeedScan crowd is small and still  [S]
- **Status: LEFT: depends on item 14; walkers on the code-built floors not added.**
- Sees: 36 seated people on 42 (all `sit`), five standing on each code-built floor; three lobby walkers and a few on 42 are the
  only movers. Everyone is a statue except the three moonwalkers. Fix after item 2: add short walks to the floors.

---

## D. Look and consistency out in the streets

### 17. Opaque flat aqua water under the bridge  [S]
- **Status: LEFT: tint lives in the `ground.ts` water shader; needs a look with the bridge pictures.**
- Sees: at the Perpetual Bridge the sea is a bright opaque turquoise (cartoon pool), unlike the dark teal of the Sound a block
  away, with the swimmer visible as a pale ghost through it. Repro: `teleport(0,-560,0)`; `scratch/audit4/v_bridge.png`.
  Cause: probably the shallow-water tint in `src/world/sea.ts` (depth blend too strong near the bridge).

### 18. Potted plaza trees are green faceted blobs in a snowy winter  [S]
- **Status: LEFT: the plaza tree source was not found in budget.**
- Sees: the SpeedScan plaza and casino approach have lumpy dark-green boulder trees in black cubes; the rest of town has detailed
  pines and bare trees, snow-dusted. Repro: `teleport(17,30,0)`; `v_casino_day.png`. Cause: plaza trees from the building
  kit (not the flora kit). Fix: swap to the flora kit trees.

### 19. Plain white snow plazas  [S, low]
- **Status: LEFT (low): art.**
- Sees: the big plaza at (27,60) is one flat white-grey with a blue-tinted shadow and no footprints, paving or kerb line; looks
  like an empty void next to the textured road at the top of the screen. `w_day_clear.png`.

### 20. Lou's offer card stays up everywhere  [S, low]
- **Status: LEFT: auto-folding the offer changes the tutorial's yes/no state; a design call for the lead.**
- Sees: the tutorial card ("Lou: New in town? ...") and the "Current business" bar are in every picture I took, over the top of
  the screen for the whole visit unless the buttons are pressed, including inside a lift, the library, the depot and the pub.
  Repro: any of the `r_*.png` pictures. Fix: auto-fold it when the player does anything else for 20 s, or fold it in interiors.

---

## E. To check by hand (my test could not tell)

- Boats: `drive('speedboat')` and `drive('jetski')` from a swimming start left the boat 1.4 to 2.8 m under the water with the
  Breath and Stamina bars up and 0 mph; the boat was never visible above the surface (`s_speedboat.png`). Probably my spawn
  path (the rental dock is the real way to get a boat) but worth one real run from the rental dock.
- Driving an unsteered car straight from (27,-300) +z stops after 27 m at about (30,-273) in 13 s; frames spike there
  (121 to 228 ms). Something is blocking or spawning there (`a17.mjs`). Not known whether it is real.
- The glass facades: a downtown tower west of the casino approach showed the street reflected in it as a teal ghost city
  (`teal_a.png`); I first took it for part of item 3, so check whether the building is fine on its own.
- `scratch/audit4/veh.txt`: 11 car kinds driven 6 s each; no jitter over 0.08 m, no tipping; pitch up to 0.19 rad on the boats
  only. The earlier crash of the page on the 12th kind was memory after eleven models in one tab, not reproduced alone.

## F. Checked and fine (so nobody re-checks)

- Outdoor people and Pardon's, civic rooms, diner, pub, casino hall: no moonwalk, no treadmill feet (under 0.2% of frames),
  no gliding on `stand` (a handful of frames).
- Swimming far out, washing up at the pier after a minute (cash -12), the death card and photo mode panel.
- Weather (rain, fog) and night: roads wet, drops visible; lights fine.
- Console: 0 errors, 0 warnings in all runs.
