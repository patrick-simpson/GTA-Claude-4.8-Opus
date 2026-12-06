# Audit lane: ent (Dec 6 2026)

Findings ENT-* from C:/Users/User/Downloads/anti/PORT_CALAMITY_AUDIT.md, checked against verify/5.1-5.2.md and the
second opinion. Files touched: src/ent/{vehicle,boat,weapons,player,character,ragdoll,occupants,carDamage}.ts and this
note. Nothing outside src/ent.

| ID | Result | What |
|---|---|---|
| ENT-BUG-02 | FIXED | Cars read `waterLevelAt` (new `Car.wl`) for wading, ditching, sinking level, spray and the shadow; bullets meet the pond/river surface and call it water; boats float, moor, splash and land on `surfaceY` (pond/river level, else the swell), the dry-land stop uses the still level. Measured: a sedan dropped into the river above the dam now ditches and sinks (`wl` 0.4, sunk), as one in the sea does. |
| ENT-BUG-09 | FIXED | Each body reads its real ground velocity from frame-to-frame movement (no API change). Moving against its facing, the hips turn toward the travel (up to 60 degrees) and the spine turns back so the chest and an aimed arm still face the front; going backwards (a walk, >100 degrees off, hysteresis to 77) the stride cycle runs backwards. Measured (scratch/ent/moonwalk.mjs, a body facing north): stride vs velocity was 90 degrees strafing and 180 backing (the moonwalk); now 30 strafing, 0 backing and backing diagonally, 0 forward; phase runs backwards only when backing. The "over-advance from rest" part is NOT A BUG: cadence = speed / the stride gait() draws, which is what keeps the planted foot still. |
| ENT-BUG-01 | FIXED (real part) | Inside the 0.2 s window a hit at least HARD_HIT faster than the window's peak counts as a new crash, for the damage beyond what the first did; the event goes out, so a driver/passenger throw is no longer swallowed. tools/crash/passenger.mjs ALL PASS. |
| ENT-BUG-03 | FIXED | A swimmer pushed off a box (the floating dock, a quay) looks for a box top within arm's reach, up to 1.5 m above the water, as a ledge. Measured: swimming west into the dock's side at (13.4, 560), she hoists onto the deck (y -0.38) in about 1 s. |
| ENT-BUG-05 | FIXED | Ragdolls are kept out of other players' cars (ghostList) in both local and remote steps; the player's body stays visible while ragdolled (a too-close camera no longer drops the ragdoll mid-flight); a body re-hit on a bench or in a bin is taken back and shown. Boats not added (carTop is car-shaped). |
| ENT-BUG-06 | FIXED (damage) / LEFT (wall) | The blast of a burning car no longer hurts and knocks down the driver burnCars has already thrown out (80 once, not about 150). Windshield spot vs walls: the car spot is over the bonnet; only bus/van go past the nose, and the bus head-on into a wall case of passenger.mjs passes. |
| ENT-BUG-07 | FIXED (real part) | toDoor gives up on a car that burns out on the way; lungs() counts a sunk car she rides in. Timeout seat-teleport is by design (comment in toDoor). |
| ENT-BUG-10 | FIXED (boats, swimmers) / LEFT | Rounds stop on boats (as a wall: nothing counts a boat's health); a swimmer's hitbox is at the water's surface. Left: finer terrain marching (thin-ridge tunnelling) and reload while driving, both tiny; vertical shots and the aimRay cutoff are NOT A BUG (verifier). |
| ENT-BUG-11 | FIXED (woken car) / LEFT | A parked car knocked awake joins the awake list at once and moves from the next substep. Left: tunnelling (speeds are capped far lower) and the two-axis probe stop (wall() slides it): physics risk for no seen bug. |
| ENT-BUG-12 | FIXED | Bow or stern into a ramp's side or back now meets it as the middle did (it went half a hull through before); the dry-land revert is skipped for a hull jumping clear and never sends a boat back to a spot no deeper (the shallows lock). Boat-boat collision is a missing feature, not done. |
| ENT-BUG-13 | FIXED (real part) | Sunk cars that finish are marked `removed`; boat.ts clamp/clamp01 turn NaN into the low end. core/util clamp is the core lane's. settle() at frame dt is stable at the 0.05 cap (verifier): left. |
| ENT-BUG-14 | FIXED | Seated people are placed through the car's pitch, roll, lift and springs, so a sitter on a slope stays in the cabin; a hinged door/bonnet lets go when its car is removed or sunk. Outfit flash NOT A BUG (looks re-derive from the id). |
| ENT-BUG-15 | FIXED | With one axle on the ground, the pitch clamp moves only the one in the air. |
| ENT-PERF-02 | FIXED | Superseded far-file car geometry is disposed when a kind's own file arrives (kept if any other asset shares it); boat stand-ins are disposed when dressed or unghosted; a remote boat's paint material is disposed and dropped from loadedMats on unghost. The damage sheet's 1x1 blank is left (one tiny texture). |
| ENT-PERF-03 | FIXED | Boat.seatPos and the hull-end probe reuse scratch objects; Occupants.place no longer spreads the map or makes a closure; driverThrow keeps a Float64Array ring instead of push/shift tuples; the street-cube capture reuses its hidden list. |
| ENT-PERF-01 | LEFT | Needs a rafprobe measurement first (verifier); three 0.167 has no partial texture upload, and a texture cannot go through flip.ts. LOD2 PBR is a quality call. |
| ENT-BUG-04 | NOT A BUG | New attributes upload their whole array on first draw. |
| ENT-BUG-08 | NOT A BUG | Bail-out into the water is the design and self-heals onto ground next frame. |
| ENT-PERF-04 | NOT A BUG | By design (verifier). |

Checks: npx tsc --noEmit clean; npm run build ok; tools/shot.mjs --dist q=high and --mobile "errors": []; tools/casino/sit.mjs
no errors; tools/crash/passenger.mjs ALL PASS. Measurement scripts are in scratch/ent/ (git-ignored): moonwalk.mjs,
water.mjs. Not checked: flipcheck (no new per-frame buffers), a real screen, the moonwalk fix in multiplayer.
