# Audit lane report: game (GAME-*), Dec 6 2026

Branch: worktree-agent-ac2270aecd60d2162. Odds untouched (rtp.mjs, vt.mjs, sit.mjs, reload.mjs pass).

| ID | Result |
|---|---|
| GAME-SEC-02 (casino stakes) | FIXED. CasinoFloor settles the open game (leave()) on pagehide and on visibilitychange hidden (not for the telnet terminal), before ThingsToDo's own save handler runs, so the saved cash includes the returned stakes, once. Test: tools/casino/reload.mjs. A hard kill with no event is not covered. |
| GAME-SEC-02 (wanted heat on reload) | LEFT. Heat is owned by the sim lane's police, restoring it needs a sim hook; verifier calls it a single-player nicety. |
| GAME-SEC-02 (save.hold desync in project/stores/shops/nightlife) | LEFT. Verifier: only during a mission, rare; needs a shared money helper across several files. |
| GAME-SEC-01 | FIXED. vt.ts maps overlongs, surrogates and > U+10FFFF to U+FFFD (in byte() and again in put()). Cases in tools/casino/vt.mjs. |
| GAME-SEC-03 | FIXED (CSI params capped at 64 / private at 8, reset() clears pending UTF-8/CSI state and saved cursor, TelnetCodec.sent capped at 64). `ESC c` keeping CP437 is intended, left. |
| GAME-BUG-01 | FIXED. Craps keeps `staked = table.total()` after a round so surviving Place bets count in the next round's net. |
| GAME-BUG-06 | FIXED. `if (free) clearWins()`. |
| GAME-BUG-02 | FIXED. newGame() now stops racing, derby, pursuit, coop, events minis (new local abort() on each), casino/nightlife/civic leave(), fishing, autopilot, tutorial, convoy (+ its cooldown key), stores, betting. Cab/travel not touched (cannot be running from the pause menu). |
| GAME-BUG-03 | LEFT. Every one is time-bounded; booked handlers on the network activities would need protocol-aware "left" messages. |
| GAME-BUG-04 | PARTLY FIXED. Z (betting) and . (convoy) ignored while seated at a casino table; convoy press refused while busy. Cab busy flag, Fishing ordering, unstick left (by design / minor). |
| GAME-BUG-05 | NOT A BUG (callers guard cash; per verifier). |
| GAME-BUG-07 | FIXED. Board marks "me" by packName id. |
| GAME-BUG-08 | PARTLY FIXED. counts clamped to non-negative integers, ammo floored, taper() guards n. Silent write failure left (deliberate). |
| GAME-BUG-09 | FIXED. stats.earned counts only round profit (in report()); no celebrate during leave(). |
| GAME-BUG-10 | NOT A BUG (by design, under $1). |
| GAME-BUG-11 | FIXED. Pay table shows the two-of-a-kind column when a symbol pays for 2; dead `cols` removed. |
| GAME-BUG-12 | PARTLY FIXED. No second toast for the third Town Notice. Event re-announce on reload and Semester r.t reset left (deliberate). |
| GAME-BUG-13 | FIXED. ESC[3J ignored; hidden input waits for compositionend; history.back() only when history.state is this seat's. |
| GAME-BUG-14 | PARTLY FIXED. Convoy cooldown key cleared on new game. Stores refund: no desync (NOT A BUG). |
| GAME-PERF-01, PERF-02 | NOT A BUG (per verifier, trivial cost). |
| GAME-ARCH-01 | PARTLY FIXED. Dead ternaries in derby.ts and autopilot.ts removed. Nightlife persistence covered by autosave/pagehide. |

## Files touched outside src/game
- tools/casino/vt.mjs (new cases), tools/casino/reload.mjs (new test), this file.
- No shared-file edits beyond src/game/index.ts (newGame()), which is in the game lane.
