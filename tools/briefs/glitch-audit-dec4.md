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

Round 2 (unit 6, Dec 5): drivers are now thrown above the passengers' 22 m/s (`ent/player.ts` driverThrow, by Player.eject; not in a
race, the derby, a job or kid mode; `tools/crash/passenger.mjs` has two new driver cases, both PASS); a ragdoll is kept out of every
car near it (`ent/ragdoll.ts`, a cheap distance check); getting out with F no longer blends the car's middle into the on-foot frame
on other screens (`net/remote.ts`, as passengers already were; NOT re-measured with two browsers); test weather "clear" does stop
the falling snow (`scratch/fix6/clear.mjs`): the white town is the season's, now said on `setWeather` in `src/boot.ts`. Still open: casino leftovers (hard to spot by day, win badge covers the cards ~2 s, poker table decor only, boxy slot cabinets).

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
- **Status: FIXED (tabs, footer): `ui/menu.css` under 560 px the tab row scrolls sideways with smaller tabs and the footer buttons stay on one line (`scratch/fix5/ui_t360_after.png`). Places: FIXED (round 2): the panel already folded to a tab on touch screens; `ui/places.ts` now also starts it folded in any window under 700 px (`scratch/fix6/ui_p_pause.png`).**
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
- **Status: FIXED (round 2): reproduced (`scratch/fix6/respawn.mjs`): after the hospital the boom was 1.86 m at head height and stayed there (foot and car deaths). Cause: `core/camera.ts` openYaw took straight-behind at 38% of the boom before looking to the sides. Now a full boom anywhere wins; after: 4.31 m, a three-quarter view (`scratch/fix6/rs_after_foot_30.png`). Drowning at sea was already fine (4.51 m).**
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
- **Status: PART FIXED (round 2). The audit's numbers were taken with the test clock frozen, which starves the shader warm-up (it runs on real time); in the real loop (`scratch/fix6/real.mjs`) a first drive is no hitch (max 43 ms). Walk-ups (`scratch/fix6/approach.mjs`, real loop, 8 m/s): library entry 169-189 ms -> gone (worst 15 ms at the door), by `core/warmup.ts` prime(): a room built near its door is drawn out of sight one material a frame and scanned at once. Also stopped the warm-up re-sending ~17 materials every second (845 objects in 30 s -> 35): three's two-pass draw of see-through double-sided materials bumps their version every frame; glows now draw in one pass. LEFT: Pardon's 240-263 ms at 35 m as the glass view opens (prime() on the interior did not move it); a 180-230 ms frame now and then in the cars' reflection cube (`ent/vehicle.ts` reflect) on the walk.**
- Sees: a hitch of about half a second the first time you walk up to Pardon's, enter the library, or drive each car kind.
- Evidence (tick only, frozen clock, so a real run is worse): Pardon's first approach 463 ms; library first entry 530 ms; first
  drive of a sedan 810 ms, a sports car 646 ms (and 104 ms the second kind), Bolt 844 ms, coupe 272 ms; SpeedScan floor 12 first
  entry 76 ms; during a 50 s drive 15 frames over 50 ms with three at 121, 128 and 228 ms (`a17.mjs`, positions printed).
- Cause: the build happens on the frame the player arrives (store, room and car-kind caches). Fix: build in idle slices a few
  seconds before the door or when a kind is first seen on the street, as `assets.ts` does for downloads.

### 11. Player stands 4 cm into the lobby floor  [S]
- **Status: FIXED: `world/plan.ts` `setGroundExtra2` + `speedscanInterior.ts`: lobby footprint ground is 0.2; player y 0.2 in `a1_ss.mjs`. Roof deck: FIXED (round 2): `speedscanFloors.ts` tower top 322.1, player at 322.1 at four deck spots (`scratch/fix6/roof.mjs`).**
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
- **Status: FIXED (round 2): `world/ground.ts` sea shallows a colder, darker green (0x2f8c86 for 0x43b5a4) reaching the Sound's teal within ~130 m of the sand (was 190): `scratch/fix6/water_bridge_before.png` / `_after.png` (open sea `water_sea_before.png` unchanged).**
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

- **Checked (round 2): from the real dock (13, 560) the speedboat floats (y -0.8, hull above the water, `scratch/fix6/boat_dock.png`) and drives; the sunk boats were the test's spawn path. It stops dead when steered under the pier's deck (pilings), as it should.**
- Boats: `drive('speedboat')` and `drive('jetski')` from a swimming start left the boat 1.4 to 2.8 m under the water with the
  Breath and Stamina bars up and 0 mph; the boat was never visible above the surface (`s_speedboat.png`). Probably my spawn
  path (the rental dock is the real way to get a boat) but worth one real run from the rental dock.
- **Checked (round 2): not a bug. (27..30, -270) is the hedge of the Gull Heights allotments, off the road (`scratch/fix6/stop273.png`); the test drove across a lawn into it.**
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

---

## G. Round 2 (unit 6, Dec 5), new items

- **Warm-up re-compiling every second: FIXED** (see item 10). `scratch/fix6/mat.mjs` counts it; `who.mjs` names the setter.
- NEW, LEFT: a car's reflection cube (`ent/vehicle.ts` reflect) costs 180-230 ms on some frames during a fast walk-up (the first
  view of something behind the camera); seen in most `approach.mjs` runs, not isolated.
- NEW, LEFT: washed up at the bridge's foot (a drowning test at (0,-560)) the camera sat 0.36 m from her for about 1.5 s while she
  lay on the deck; the wash-up from the open sea is fine.
- NOT DONE this round (budget): trains, buses, taxis/fast travel pictures, races/derby, shops/wardrobe, radio, police chases and the
  helicopter, fire and explosions; Blender items 14, 18 and the confetti floor on 34.

---

## H. Round 3 audit (Dec 5), the never-audited systems (unit 2, read-only)

Method: scripted play, `?net=0&stage=4`, q=high, Chromium with `--mute-audio` (no sound), desktop 1280x720 and phone 360x640 / 844x390,
day and night. Scripts `scratch/audit5/t1_train.mjs` (+`t1c`, `t1d`), `t2_bus.mjs`, `t3_police.mjs`, `t3b.mjs`, `t4_race.mjs`, `t5_derby.mjs`,
`t6_radio.mjs`, `t7_ward.mjs`, `t8_fire.mjs`, `t9_chase.mjs`, `t10_phone.mjs`, `t11_overlap.mjs`; pictures `scratch/audit5/*.png` (about 45).
Also run: `tools/travel/solo.mjs`, `tools/taxi/solo.mjs`, `tools/shops/solo.mjs` (+`--shots`), `tools/betting/solo.mjs` (all ALL PASS; text in
`scratch/audit5/*_solo.txt`) and `tools/travel/shots.mjs`. Console: 0 errors in every run; the only warnings were the YouTube origin
message from Claude FM and Chromium's powerPreference note (not the game's). No frame over 50 ms in a 10-minute train ride, a bus ride,
a derby (max 14-16 ms) or a race; the hitches are listed below. Size: S under an hour, M a few hours, L a day. "Blender" = needs the laptop's Blender.
Items are ranked, most visible to a player first. "Confidence" is said where my test could be the cause.

1. **Riding the train, the camera is over the roof, not at a window.**  [M; Blender only if a real coach interior is wanted]
   - **Round 3 fix status: FIXED (src/core/camera.ts: a train rider now starts in the window-seat view; src/fx/cabView.ts rig unchanged; a real coach interior still needs no Blender, the coach model has one)**
   - Sees: after paying $3 and boarding, the picture is the outside of the coach from above and behind: a snowy roof filling the screen, the
     rider herself only a head in one window at the bottom. Pressing V (the "window seat" view, `cab.stages` = 2) shows a flat roof strip and
     the ground, still no windows, no seat back, no coach interior.
   - Repro: `node scratch/audit5/t1_train.mjs` (boards the Depot, rides to Budget Gap), `t1d.mjs` presses V four times. Pictures
     `tr_seat.png`, `tr_ride2.png`, `tr_seatview.png`, `tr_v1.png`.
   - Cause: the seat is a 3 m "vehicle" (`sim/rail.ts:48`, `spec.length 3`) so the chase camera sits behind it but outside the shell, and the
     `seat` rig in `fx/cabView.ts` (`RAIL_SEAT` 9700, `core/camera.ts:357` `cab.place`) does not move the eye inside the coach. Fix: put the
     eye at the seat (`COACH_SEATS`, `world/coach.ts`) looking sideways out of the window, hide the roof when inside.

2. **"Gull Heights Hairpins" can never be raced: it shares its start with "The Grand Tour".**  [S, no Blender]
   - **Round 3 fix status: FIXED (src/game/activities.ts: The Grand Tour now starts at block [5,0]; t11_overlap shows Hairpins offered)**
   - Sees: at the marker at (-600,-430) the prompt always offers "The Grand Tour" (par 5:00). The shorter race on the same spot never appears.
   - Repro: `node scratch/audit5/t11_overlap.mjs` prints `[["Gull Heights Hairpins","The Grand Tour",0]]` (distance 0 m) and the prompt
     `[G] Race: "The Grand Tour"` when standing on the Hairpins start.
   - Cause: both `via` lists start at blocks that resolve to one point (`game/activities.ts:55,57`), and `race.ts:160-166`
     keeps the last race in the list within `AT_M` (10 m). Fix: give the Tour a different start block, or offer a choice when two races overlap.

3. **At the Depot platform the "Board the Budget Line" prompt is replaced by "Go in: Tepid Falls Depot".**  [S]
   - **Round 3 fix status: FIXED (src/sim/rail.ts: the board line is shown beside the hall's Go in)**
   - Sees: standing at the middle of the platform (within about 6 m of the hall door) with the train in, the only prompt is `[G] Go in`. F
     still boards, but nobody is told. Away from the door (12 m either side) the board prompt shows correctly.
   - Repro: `scratch/audit5/t1c.mjs` prints for `u` = -24, -12, 0, 12, 24: prompt present, present, **empty (civic = "[G] Go in")**, present, present.
     Picture `tr_platform.png` (train body and "Go in" only).
   - Cause: `sim/rail.ts:216` blanks its own prompt whenever `todo.civic.prompt` is set. Fix: stack the two prompts, or show the board line when a train stands in.

4. **Police respond very slowly and crawl.**  [M; confidence medium: my player stood still downtown, traffic was on]
   - **Round 3 fix status: FIXED (src/sim/police.ts: routeG followed the nearest corner, not the nearest point of the road, so a cruiser on a long straight circled at 5 m/s; steer no longer drops to 4 m/s behind every parked car. First cruiser within 40 m: 87 s to 16 s at heat 3)**
   - Sees: at heat 3 standing on Calamity Ave, the cruisers spawn 110-225 m away and, for 30 s, move at 3-7 m/s (the cap is 42); the first car
     within 40 m of the player arrived after 87 s (`police.stats.arrivals = [[3, 87.2]]`). At heat 5, 30 s in, nearest cruiser 67 m and moving 0-13 m/s,
     others 130-250 m. Nothing reaches a player who just waits in the snow. Unit counts (3 at level 3, 5 at level 5) and the helicopter at 5 are right.
   - Repro: `node scratch/audit5/t3b.mjs` and `t3_police.mjs` (numbers per 5-15 s).
   - Cause to check: unit `jam`/`stuck` counters (`police.ts` ~100-140 `Unit`), path following in `deploy()` (~975) and the traffic it queues behind;
     the `PURSUERS`/`SPEED_CAP` tables at `police.ts:33-36` are fine, so the cars are being held up, not capped.

5. **A cruiser stays out after the heat is gone.**  [S]
   - **Round 3 fix status: FIXED (src/sim/police.ts: idle cruisers at level 0 are taken away after 30 s once past 140 m and out of sight, or past 260 m)**
   - Sees: after losing the police (level 0 within 60 s of a long jump: a chase can be lost, fine) one cruiser kept `units: 1`
     at 281-293 m from the standing player, speed 3-6 m/s, for the 2 more minutes I watched (`t3b.mjs`, "flee 60" to "flee 180").
   - Cause: the "taken away only when far off or out of sight" rule (`police.ts` header) never fires for a car that circles at a constant 285 m
     (probably returning to the station on a long path). Fix: despawn at level 0 once unseen for N s.

6. **Explosions at night read as orange smoke, not fire; the first fire costs a 215 ms hitch.**  [M; no Blender]
   - **Round 3 fix status: FIXED for the light (src/fx/particles.ts + fireworks.addFlash: a blast flashes the street warm, no new light so no recompile). LEFT: the 215 ms first-fire hitch did not repeat in four runs; no new shader program appears; the pools are already warmed at boot**
   - Sees: a car at health 12 burns for 4.5 s then goes off: a ring of orange fuzzy puffs, no flash of light on the buildings, no scorch,
     and 9 s later only a trickle of smoke. Frame times as the fire is lit: 62 ms then **215 ms** (first use of the fire emitter); later max 8-23 ms.
   - Repro: `node scratch/audit5/t8_fire.mjs`; pictures `fire_5.png`, `fire_8.png`, `fire_27.png`.
   - Cause: `fx/particles.ts:805` `fire()` (first draw compiles a material); `ent/weapons.ts:909` `explode()` adds particles but no light. Fix: warm the fire material at boot
     (`core/warmup.ts`), add a short point light and a ground scorch decal.

7. **Nothing responds to fire: no spread, no fire trucks, wrecks stay for good.**  [M-L; a wreck/char model would need Blender]
   - **Round 3 fix status: FIXED for wrecks (src/ent/weapons.ts: a wreck is tidied 90 s after it goes up, once out of her sight). LEFT: fire spread and fire trucks (feature)**
   - Sees: the sedan burns and explodes; the pickup 3.5 m away drops to 22 health (just above the 20 burn line) and the hatch to 54, neither
     catches fire; no fire truck or crowd comes; the burnt shell (health 0, `wreck: true`) sits in the lane. People nearby stand or walk past.
   - Cause: `ent/weapons.ts:75` `BURN_AT = 20` is a hard line and `burnCars` (`:847-913`) only lights cars already under it; wrecks are removed only when
     the player is more than `WRECK_FAR` = 150 m away (`:78, :855-857`), so a wreck in a street she keeps using is a permanent roadblock.
   - Fix ideas: a chance for a car within 4 m of a blast to catch; remove an unseen wreck after ~3 min or tow it; optional fire truck from the station.

8. **Fast-travel arrivals can hitch 150-270 ms after the fade.**  [M]
   - **Round 3 fix status: FIXED in part (src/game/travel.ts: the hold waits for 18 frames and 14 calm frames instead of 10 and 8). LEFT: not re-measured on the real GPU, only the solo test**
   - Sees: black card (Form FT-1 "Transfer authorised", $30, fine on desktop and phone: `ft_desk-cab-card.png`, `phone-cab-card.png`), then in the 2.5 s after the fade-in a frame of
     194 ms (on foot to Quorum Square) and 149 ms (car to Dithers), and 268 ms while still under black for Pardon's. Median 14-18 ms.
   - Evidence: `scratch/audit5/travel_solo.txt` ("arrival spike" lines). Cause: `game/travel.ts:44-47` ends the hold on a calm streak; the compile or upload lands after it.
     Same family as the open reflection-cube note in section G.

9. **Radio label is drawn on top of the player's own car, and hidden under the touch buttons on a phone.**  [S]
   - **Round 3 fix status: FIXED (src/ui/hud.ts: label moved to the right edge, off the car and the touch buttons; src/audio/radio.ts: no tag when only riding a train, ferry or bus)**
   - Sees: every dial click shows "♪ LOW TIDE FM / 88.1, more or less" at screen bottom-centre, exactly over the rear of the car (`radio_1.png`). On a phone it sits under
     HORN/BRAKE (`ph_heat_radio.png`, "WDOOF 99.9" half hidden).
   - Cause: `hud.radio()` anchor, `ui/hud.css` radio slip. Also a plain "♪ CLAUDE FM" tag shows while riding the train and bus (`tr_seat.png`, `bus_in.png`), where no car radio is heard.
   - Checked fine: dial order WDOOF 99.9, Low Tide FM, Ledger 1040, The Cannery 88, Radio Fishbone, WTPD 610 AM, WJNGL 122.5, Radio off, Claude FM, repeat; no console output. Offline, Claude FM falls over to WDOOF with a toast, as coded.

10. **Lou's card shows blank key names: ", yes · hold , no".**  [S]
   - **Round 3 fix status: FIXED (src/ui/tutorialCard.ts: key caps)**
    - Sees: bottom-right of the card on desktop (`desk-arrived.png`, `race_podium.png`, nearly every picture): the small hint reads `, yes · hold , no`.
    - Cause: `ui/tutorialCard.ts:58` builds `', yes · hold , no'` when no pad button is set; the comma key is meant to be a key cap. Fix: `[,] yes · hold [,] no` with key caps.

11. **UI covers UI during a race and a derby (desktop).**  [S]
   - **Round 3 fix status: FIXED (src/game/tutorial.ts hides the keys card and folds Lou's offer while a race or derby runs; src/game/derby.ts PA line moved to the lower third)**
    - Sees: the race timer pill ("CP 0/6") is half under the Quick Reference card (`race_grid.png`); in the derby the PA line "Number 3 is out. Number 3 is now a planter." lands
      on Lou's two buttons (`derby_mid.png`); the "YOU ARE OUT" stamp runs across both. The Quick Reference card re-opens for 12 s each time (`hud.ts:1456`).
    - Cause: fixed positions with no stacking order (`ui/hud.css:926` `.hud-timer`, PA in `game/derby.ts:1059`, `tutorialCard.css`). Fix: fold Lou's card and the keys card while a race or derby is on, or move the timer.

12. **After a derby a second car overlaps the player's car at the gate.**  [S-M; confidence low, not isolated]
   - **Round 3 fix status: LEFT (confidence low, not isolated; needs the derby with several browsers)**
    - Sees: `derby_end.png`: the player's car back at the gate with a pale car's roof filling the bottom of the picture, inside the player's car's footprint, plus the teal gate beam and ring
      still drawn after the end. Check `leave()` (`game/derby.ts:777-806`): where the player's car is put back and whether a derby car still stands there.

13. **Train HUD says "The train is standing. Press F to get off." as the train pulls out.**  [S]
   - **Round 3 fix status: FIXED (src/sim/rail.ts canAlight also reads leg.moving)**
    - Sees: for the first moments of a departure the line reads standing while `leg.moving` is true; F then gets her off a train that has begun to roll (speed under 1 m/s).
    - Evidence: `t1_train.mjs` t=768: hud "standing", `leg:{moving:true,left:69}`. Cause: `sim/rail.ts` `canAlight()` and the `moving` test in `rideFrame` use speed < 1 only; also check `leg.moving`.

14. **Phone landscape (844x390): the map's Lou card hides the menu tabs, the Harbor Line legend hides the map, labels collide.**  [M]
   - **Round 3 fix status: FIXED in part (Lou's card hides while the pause menu is up, src/ui/tutorialCard.css). LEFT: map label collisions and the legend (a larger menu.ts change)**
    - Sees: `phone-map-travel.png`: "LOU New in town?" sits over PROGRESS / STATS / SETTINGS / CONTROLS; the places panel's filter chips are cut ("Even"); map labels overprint each other
      ("Crullers & Regrets" over "Whistle... Sq"); the bus legend overlaps "Mostly Trustworthy Wealth Management".
    - Cause: `ui/menu.ts` map layers and `tutorialCard.css` z-order; labels have no collision pass (`menu.ts` drawMap).

15. **Phone landscape Wardrobe shows almost nothing.**  [M]
   - **Round 3 fix status: FIXED (src/ui/wardrobe.css: compact layout under 460 px of height)**
    - Sees: `ward_ph1.png`: the tab bar wraps to three rows, then the page has Body, Height, Build and half of Skin; the swatch row is cut by the bottom buttons (RESUME, NEW GAME, WATCH THE TRAILER, which take as much room as the content). 13 more rows need scrolling in a ~120 px window.
    - Cause: `ui/wardrobe.css` has no compact layout for height under 400 px and the menu card keeps full padding. Fix: one-row tab strip, shorter footer, taller scroll area.

16. **Races have no opponents when run alone.**  [L; design]
   - **Round 3 fix status: LEFT (design: AI racers need driver code and a fair grid; the race stays a time trial against par)**
    - Sees: the grid (`race_grid.png`) is a gantry and the player's car, no other cars; the race is a time trial against par ("par 1:18.0") and a record. A player expecting racers sees an empty road. The
      derby does have 7 AI drivers; races never do.
    - Cause: `game/race.ts` has racers only from other players (`this.racers`, `grid([this.me], ...)` at `:197`). Ghost or AI racers following `path()` would fill the grid.

17. **Race records accept any time: 0:00.8 became the town record and paid $450.**  [S]
   - **Round 3 fix status: FIXED (src/game/race.ts: a finish under 40% of par is refused as a DNF with a steward's toast)**
    - Evidence: `t4_race.mjs` (teleports through the six rings in 0.8 s): "New town race record: 0:00.8" and $450 for 1st (`race_podium.png`). A real player cannot teleport, but a time shorter than the route
      allows (say under 40% of par) should be refused. Cause: `race.ts:370-420` `tickRace/finish` has no minimum.

18. **Portrait phone (360x640): the game keeps running under the "Turn the phone sideways" card, and the HUD stacks on itself.**  [S; the owner is not worried about phones]
   - **Round 3 fix status: LEFT (the owner is not worried about phones)**
    - Sees: `ph_race_go.png`: objective box over the speedometer over the money slip, timer pill over the map ring; the race can start while the card covers the middle. Lou's card is a one-word-wide column (`ph_heat_radio.png`).
    - Cause: `ui/touch.ts:262` `t-rotate` is an overlay, not a pause.

19. **Waits are long for buses and trains.**  [S; design]
   - **Round 3 fix status: LEFT (design: schedule constants)**
    - Evidence: Route 3 laps in 1118 s with two buses (a rider can wait up to ~9 min), Route 2 832 s (`bus.info().routes[].period`); a train: the first passenger run 5-8 min after the platform prompt (`eta: "north in 5:59"`). The prompt says how long (checked correct: "Route 1: Downtown Circulator in 1:07", then "leaves in 9 s").
    - Cause: schedule constants in `sim/busRoutes.ts` (`LINES`), `world/train.ts` timetable. Consider more buses or a "wait for next" skip.

20. **A blast does not hurt or scare people near it.**  [S-M; confidence medium]
   - **Round 3 fix status: LEFT (works as coded: the blast radius is 9 m, the people in the test stood 25 m off)**
    - Evidence: `t8_fire.mjs` people column: at 5 s, among those within 25 m of a pickup that fell to health 22, one `stand` and one `run`, all at 100 hp, no injuries or deaths. The player 6 m away: 100 hp.
      (At 117 s her health read 83.8 with nothing near: a passing car, not traced.) `explode()` (`weapons.ts:773`) damages cars; check the person radius.

21. **Stale "Rent this storefront" prompt under an open shop panel.**  [S]
   - **Round 3 fix status: FIXED (src/ui/storePanel.ts and betPanel.ts clear the prompt when a panel opens)**
    - Sees: `scratch/q2-25/shots/panel-shop.png`: the panel for "Gerald and Co" is open while `[G] Rent this storefront on Applejack St: $100 a day` is still at the bottom. Cause: `game/stores.ts` prompt not cleared
      when the panel opens (`ui/storePanel.ts`). The three rent notices stack on the right for 6 s each.

22. **Fast-travel arrival faces a blank wall.**  [S]
   - **Round 3 fix status: FIXED (src/game/travel.ts: a shop door arrival looks out along the front; hub stops unchanged)**
    - Sees: after the cab to Crullers & Regrets the player stands 1 m from a dark shop front (`desk-arrived.png`); the camera is behind her, so the picture is a black band. The hub stops do not do this.
    - Cause: `game/travel.ts` arrival puts the foot point at the door; the heading should face away from the building.

23. **A thrown driver is shot while still down: hp 87 to 0 in 48 s at level 4.**  [S; confidence medium: W was held throughout my run]
   - **Round 3 fix status: LEFT (by design: armed levels shoot; confidence medium)**
    - Evidence: `t9_chase.mjs`: heat 4, 80 mph into a roadblock at z about 190: thrown (hp 100 to 87), then 82, 71, 24, 0 on foot at 10 mph; death stamp "CLOCKED OUT", respawn beside a tow truck with
      "Mercy General billed you $40" and the free-cab notice (`chase_stop.png`). The heli spotlight lit her white (`chase_a.png`), correct. Level-4 police never book (`booked: 0`), by design: armed levels shoot (`police.ts:1140-1150`).

24. **Blue arcs at the screen corners at heat 5 (night).**  [S-M; confidence low]
   - **Round 3 fix status: LEFT (confidence low, not reproduced)**
    - Sees: `pol_lvl5.png`, `pol_lvl5b.png`: hard-edged dark-blue ring segments at the left, top and bottom-right corners, not a soft vignette. Probably a police light-bar glow sprite right beside the camera
      (`sim/policeAir.ts:29-55`). Check by hiding `Beacons`.

25. **The bus stop's flag sign and a snow-wrapped vine pole overlap at the Calamity Ave stop (`bus_in.png`).**  [S, low]
   - **Round 3 fix status: LEFT (cosmetic; world/busStops.ts placement, shared with the collision worker's files)**
    - The sign reads "BUS STOP" with the pole across it. Cosmetic: `world/busStops.ts` pole placement vs the city's ivy lamp poles.

## H2. Checked and fine in this round (so nobody re-checks)

- Train: ride Depot to Budget Gap and on, 10 min, fare $3 taken ($100 to $97) and shown, boarding and getting off at stations, "doors open at stations only" toast, no frame over 10 ms, no popping, rider height steady (6.98 seated), HUD text counts down correctly ("Next station: Budget Gap Station in 0:45"). Freight and passenger runs alternate.
- Bus: 13 stops, three routes `ok`; prompt "Board Route 1: Downtown Circulator, $2 (leaves in 9 s)", fare $2 taken ($50 to $48), ride 123 s to The Landing, getting off lands her on the pavement at y 0, no stuck bus, no frame over 13 ms.
- Fast travel: card text and fare agree with the Places button ($30 = card = charge; `travel_solo.txt` ALL PASS, 37 checks incl. refusals); taxi job (50 checks), shops (43) and betting (37, "Reverend Skip won. You are paid $680") all pass.
- Race: grid, three red lights, countdown, checkpoints, finish and podium ("TIME TRIAL, 1st, $450, G to close") run end to end alone with no console output.
- Derby: 8 cars, health falling from hits, 5 cars OUT in 45 s, winner called at about 105 s ("Number 8 wins. The car is a total loss, which is the point."), cars smoke where they die; no frames over 16 ms.
- Chase: heat 3 to 5 gives 2/3/5 cars, a roadblock at level 4, the helicopter at 5 (altitude 46 m, spotlight), the player can be lost (level 3 to 0 in 60 s after a long jump); death respawns her at 100 hp with the hospital bill and the free-cab notice.
- Wardrobe (desktop): all controls on screen, saved at once, no price (free by design), no overflow past the window.
- Radio: nothing played (muted); the dial and the on-screen name are right; no console warnings from the game.

## H3. Not covered (budget)

The ferry, taxi-mission pictures (the solo test passes), tow and courier jobs, riding as a passenger in someone else's car, a multi-browser race or derby call, train crossings with a car on the track, a bus stuck behind a crash, the fare line of a free post-death cab card (the notice says free; I did not read the card's FARE), and night pictures of the bus.
