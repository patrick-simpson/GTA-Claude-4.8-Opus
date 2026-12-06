# Audit lane: sim (Dec 6 2026)

Branch `worktree-agent-a9f76c7ec5cffb6dd`, cut from `main` at fda44de. Opus. SIM-BUG-01 was added to the lane by the lead
(owner decision: AI traffic over the bridge is wanted).

## Per ID

| ID | Verdict here | What |
|---|---|---|
| SIM-BUG-01 | FIXED | traffic.ts: with the bridge open and a player within 360 m of its line, up to 6 cars are seeded on the deck (both ways; ahead of the player only past 240 m), and a car on the deck is kept up to 720 m from its player instead of 185 m, so it drives off the far end instead of vanishing mid-span. Island cars already hand over to the mainland rail at the deck (fromBridge) and back (toIsland); nothing else changed. Host-side only, so a town's guests are shown the same cars. Check: `node tools/traffic/bridge.mjs` (3 x 180 s watches, island foot / mid-span / mainland foot): before 0 crossings, at most 0-2 cars on the deck; after 10 crossings (8 north, 2 south), 6-7 on the deck, 0 vanishing on the deck within 300 m. Two browsers: `tools/net/mainpeople.mjs` part 3. |
| SIM-BUG-09 | FIXED | peds.ts: each player group's share now counts the mainland street edges near it (edgesNear), and seating swaps nearEdges with nearBlocks. Check `node tools/net/mainpeople.mjs` (two browsers, local service, stage=4): before 0 walkers within 100 m of either player on the mainland; after 23-24 together, 20 and 4 apart. |
| SIM-BUG-22 | FIXED (in src/world/train.ts) | railDay() uses the UTC date. |
| SIM-BUG-13 | FIXED (in src/game/save.ts) | `heat` (0..5) saved, sanitised and restored onto player.heat; Police picks it up on its next step. Check: 3 stars, save, page reload: 3 stars, police level 3. |
| SIM-BUG-02 | FIXED | peds.ts seat/seatEdge test buildings at groundAt + 0.9, not y = 1. |
| SIM-BUG-14 | FIXED (the real part) | policeAir.ts: onStation hysteresis (on inside R+25, off past R+45); lamp length guarded. |
| SIM-BUG-16 | FIXED (part 1) | police.ts heatStep: the one-level cap is the level at the start of the frame, so crimes landing together raise one star. The decay pacing and the 40 s onScene wait are left (by design). |
| SIM-BUG-17 | FIXED | spawnPursuer: one-way streets face the traffic; ground hint for overpasses. |
| SIM-BUG-18 | FIXED | nodeAhead/routeG use open edges only; path edges must be open and leavable. |
| SIM-BUG-19 | FIXED | steer() skips cars more than 3 m above/below and steers round ghosts (buses, remote cars). |
| SIM-BUG-03 | FIXED (the real part) | onward() skips closed edges. The hairpin was not real. |
| SIM-BUG-04 | FIXED | streetTraffic.ts: the near list leaves out cars more than 4.5 m above/below (follow keeps its live 3 m test). |
| SIM-BUG-06 | FIXED (the real part) | traffic.ts: `pinned` read before d.stuck is cleared (1.3 s reverse). The dead-end U-turn is by design. |
| SIM-BUG-12 | FIXED | peds.ts: ghost movers still shoulder walkers aside (they knock nobody down). |
| SIM-BUG-21 | FIXED (the real part) | busRoutes.ts: poseAt chords wrap at the loop seam (pitch over its true 3 steps); sAt guarded and clamped. kap at the seam and sigs scaling left (sub-metre). |
| SIM-BUG-24 | FIXED | bus.ts: brake lights at > 1.2 m/s² of slowing, any frame rate. |
| SIM-BUG-27 | FIXED (hardening) | Peds.step returns on dt <= 0. |
| SIM-PERF-04 | FIXED | routeG's at() writes two locals instead of returning tuples. |
| SIM-BUG-23 | LEFT | Seat race needs a tie-break across three services plus net; P3 and rare. |
| SIM-BUG-10 | LEFT | Spawn/despawn half-plane is a documented tuning trade-off. |
| SIM-BUG-11 | LEFT | The frame-1 "jump" is what fills the street with walkers at boot (Peds seats none in its constructor); guest mover work is trivial. |
| SIM-PERF-02 | LEFT | Needs a profile first (verifier); most attempts reject before the vehicle scans. |
| SIM-PERF-05, -06, -07 | LEFT | Real but negligible (allocations only at a stop / per remote rider, ?streets=old only, a 70-entry loop). |
| SIM-ARCH-01, -02 | LEFT | Tick reorder / refactor: broad regression risk, no player benefit now. |
| SIM-BUG-05, -07, -08, -15, -20, -25, -26, -28, -29, SIM-PERF-01, -03 | NOT A BUG | As verified (see the audit's notes); nothing in the code says otherwise. |

## Files outside src/sim
- src/world/train.ts (railDay: 2 lines).
- src/game/save.ts (heat field: 6 lines).
- tools/net/mainpeople.mjs (new two-browser check, ports 8851-8853), tools/traffic/bridge.mjs (new solo bridge watch).

## Checks (all in this worktree)
- `npx tsc --noEmit` clean; `npm run build` OK; `node tools/shot.mjs ... --dist` at `q=high`, `--mobile`, and
  `bridge=8&stage=4&q=medium`: `"errors": []` each.
- `node tools/casino/sit.mjs`: errors []. `node tools/crash/passenger.mjs`: ALL PASS.
- `node tools/net/mainpeople.mjs` (local service, ports 8851-8853): ALL PASS (mainland walkers with two players; bridge
  cars the same on host and guest, 2 full crossings seen on the guest in 150 s). Against the old peds.ts: 0 walkers.
- `node tools/traffic/bridge.mjs --secs 180`: ALL PASS (numbers above).
- tools/net/traffic.mjs, run on shifted ports (8871-8873) so it could not meet another lane's run: ALL PASS on the
  last run. It is timing-flaky on this laptop either way: of 4 runs here 1 passed clean (3 failed one or two different
  timing checks: 'took the wheel ... still there' and 'guest's own car is stopped'); the old code, run twice, passed
  once and failed once ('the guest drives no traffic of its own'). None of the failing checks involve the bridge, which
  is shut in that test, and the changed island code is only the 1.3 s reverse.
- Police smoke (stepped, 4 stars, island and mainland): 3 cruisers close in to ~10 m, helicopter on station throughout,
  nothing airborne or NaN, no errors.
