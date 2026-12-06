# Audit lane: net (src/net), Dec 6 2026

Brief: tools/briefs/audit-fixes-dec6.md. Findings: PORT_CALAMITY_AUDIT.md section 5.7 (NET-*), the verdicts in
verify/5.7-5.8.md, and the second opinion (gemini_response.md). Trust model unchanged (tools/briefs/multiplayer.md:
one browser hosts, every browser is the authority for its own character; clients are trusted). PROTOCOL_VERSION
unchanged; nothing on the wire changed; no server change needed.

## Fixed

- **NET-BUG-14** (P2, host tabs out): index.ts listens for `visibilitychange` and reports at once (perfAt = 0, pump,
  flush) whether this page can host, the same as pause already did. Hidden: PERF_CANNOT_HOST_MS goes out immediately,
  so the service moves the job without the up-to-5 s freeze of everybody's traffic; shown again: it says at once it can
  host. (The audit's reconnect-backoff half was judged unsupported by the verifier: timers fire on return. Agreed.)
- **NET-BUG-12** (P3, bailed-out car vanishes): remote.ts no longer drops the ghost the moment its driver is on foot.
  The car rolls on by itself (slowing at 4 m/s^2, on the ground) until a town car of its kind is within 6 m (the
  town's copy has arrived), the host stands it (cars.ts stand() ends it at once, so the two never overlap for a
  physics step), the driver gets back in (the same ghost is reused, no second car), or 7 s pass. Boats go at once as
  before. Remote.coasts counts begun/twinned.
- **NET-BUG-06** (P3, doubled car on host change): a car handed over with no number back (LEFT_MS timeout, or this
  guest becoming host before the answer) is now removed instead of kept private when one of the town's cars of the
  same kind stands within 3 m (|dx|+|dz|) of it: the old host had stood it and its answer was lost. Counted in
  cars.info().twins. The `strays` half is not real (verifier agreed: a player who drops at the wheel is not in
  WorldKind.Traffic).
- **NET-BUG-07** (P3, late joiner misses the crew): TownCrew.refresh() resends the starter's Team frame when somebody
  arrives (Net.add), so a newcomer knows who is busy and cannot draft them twice. Idempotent for those who knew.
  Not done: repeating `lentTo` (the Lend frame would be taken by a helper who is asking as the answer to that ask;
  needs a new frame kind). The adopt()/onDown() half is NOT A BUG (a change of room).
- **NET-SEC-03** (cheater only): the `!r.seen` exemption in TownFight.blasted is gone: a guest never seen anywhere
  sets off no blast here. The host exemption stays (documented: the host's cars burn anywhere); `m.by` blame stays
  (a feature); the rate limit already existed.
- **NET-SEC-01** (cheater only): decodePlayerState and decodeCrewBack reject positions further than WIRE_FAR (20 km,
  the bound convoy and snow already use) on any axis; NaN still rejected. Receiver side only.
- **Hardening, "no peer message can throw in a handler"** (NET-BUG-04's useful part): Net's onFrame and onMsg run their
  handler in try/catch; a message that throws is dropped on its own, counted in info().got.bad, and the first five are
  logged with console.warn. I read the decoders that feed array indices (weapons slot, kinds, wire types, police
  crimes, seats, finds) and found each already guarded; this is the backstop for the rest.
- **NET-BUG-05** (nit): TownSeason.toHost checks the length before reading byte 2.
- **NET-ARCH-01** (P3): Town.sky leads the sky for the host bot too (it never leaves the title card), so bot-hosted
  towns run on the town's hour and weather, which the traffic and crowd densities follow. The telemetry, keepBolt and
  follow() claims were judged speculative by the verifier; left.

## Left

- **NET-BUG-13** (P3, passenger exit slide): the verifier says "needs a playtest before any change"; the suggested
  reorder (ride.update before gather) would move code the hit-lag tuning depends on. Not changed.
- **NET-PERF-01 / 02 / 03**: the code is in src/ent/character.ts, src/world/streetSignals.ts and src/world/ground.ts
  (ent and world lanes). Not touched here.

## Not a bug / by design (agreeing with the verifier after reading the code)

NET-BUG-01 (launch() wraps palette nibbles), NET-BUG-02 (roster rejects site >= SITES.length), NET-BUG-03 (the service
validates fact values), NET-BUG-08 (the 1500 ms test only runs after the service names a new host), NET-BUG-09 (no
truck: normal placement), NET-BUG-15 (pagehide -> drop -> onDown; adopt is a change of room), NET-BUG-10 / 11
(chosen hit-lag trade-off, tuned with hitlag.mjs), NET-BUG-04 (Net dispatches by kind before decoding; backstop added
anyway), NET-SEC-02 / 04 / 05 / 06 (trusted clients by owner decision). NET-BUG-16 was fixed in 8d1b6f3.

## Files outside src/net

None. (tools/briefs/audit-lane-net.md is this report.)

## Checks (all against the LOCAL service; the laptop was shared with the other lanes' runs, so timings are noisy)

- npx tsc --noEmit clean; npm run build OK; tools/shot.mjs --dist q=high and --mobile: "errors": [];
  tools/casino/sit.mjs OK; tools/crash/passenger.mjs ALL PASS.
- tools/net/ragdoll.mjs: all 11 PASS (part 2, the shared pedestrian, included).
- tools/net/hitlag.mjs, all scenarios against scratch/hitlag/after3.json (Dec 4): fist, gun and traffic are unchanged
  within noise (no snaps). Car moved from the Dec 4 file, so it was A/B'd directly, 4 rounds each, with coasting
  switched off (COAST_MS = 0) and on: errC 2.87 -> 1.66 m, reactC -11 -> -7 ms, carGapC 2.59 -> 2.25, snapsC 1 -> 2,
  snapsA 2 -> 5. The off run had about as many snaps as the Dec 4 file, so the gap from that file is not from this
  lane. A's view of B (snapsA, errA) has no coasting car in it, and in the "on" run frame spikes were up on every page
  (B's own victimDelay 311 -> 466 ms too), so that run was under load from the other lanes.
- tools/net/cars.mjs: 48 PASS, 1 FAIL that was already failing: "nothing about cars is sent on the backup" sees a
  4.200 frame, which is the leaderboard's score offer (leaderboard.ts BOARD_TOHOST_KIND = 200, not touched here). The
  check counts every ToHost kind as car traffic; it should leave out 4.200 and 4.201 (build lane: tools/net). Every
  check on getting out stays green: "once on each screen, not twice" (1, 1, 1), the host getting out (1, 1, 1), the host
  leaving at the wheel.
- Not measured: tabbing out (NET-BUG-14) was not tried in a browser test. The existing tests pin document.hidden
  without firing the event, so they still go through the 5 s report and are unaffected.
