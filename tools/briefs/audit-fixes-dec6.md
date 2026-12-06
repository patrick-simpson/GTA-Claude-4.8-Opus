# Brief: fix the verified audit findings (owner, Dec 6 2026)

Owner: "Go ahead and use opus as the orchestrator, and deploy parallel agents to fix this as cleanly as possible ...
I want to take as much advantage of the remaining weekly usage as possible to improve the project."

## Sources (outside the repo, on the laptop)
- C:/Users/User/Downloads/anti/PORT_CALAMITY_AUDIT.md — the outside audit, 219 findings; under each `##### [ID]`
  heading a "> Verified Dec 6" note: verdict, severity after checking, suggested model, player impact, reasoning.
- C:/Users/User/Downloads/anti/verify/5.*.md — the per-section verdict tables (file:line reasoning).
- C:/Users/User/Claude Work/Port Calamity/Audit/gemini_response.md — a second opinion. Where it disputes a verdict
  with code evidence, check the code yourself and side with whichever is right. Known: it is RIGHT about
  WLD1-BUG-01 (near-axis obbSlices AABB and dithersCampus q<0.1 shortcut leave invisible wedges of 2.5-5 m),
  GAME-SEC-02 (casino stakes on the table are lost on reload/app switch: only betting.ts and video poker hold),
  FX-BUG-03, AUD-PERF-01 (minor), severity being too low for ~17 items; it is WRONG about NET-BUG-16 (fixed in
  8d1b6f3).

## Lanes (one agent each, own git worktree and branch, merged by the lead)
| Lane | IDs | Dirs | Model |
|---|---|---|---|
| core | CORE-*, FX-* | src/core, src/fx, src/boot.ts | Sonnet |
| ent | ENT-* | src/ent | Opus |
| sim | SIM-* (not SIM-BUG-01: owner decision) | src/sim | Opus |
| world | WLD1-*, WLD2-* | src/world | Opus |
| game | GAME-* | src/game (incl. casino) | Sonnet |
| net | NET-* | src/net | Opus |
| server | SRV-* | server/ | Sonnet (Worker redeploy by the lead after merge) |
| audio-ui | AUD-*, UI-* | src/audio, src/ui | Sonnet |
| build | BLD-*, OPS-* (not owner decisions) | config, .github, tools | Haiku |

## Rules for every lane
- Fix the REAL and PARTLY items (the real parts only), most player-visible first. Skip NOT REAL / BY DESIGN unless
  the code shows the verifier was wrong. Owner decisions are NOT yours: SIM-BUG-01 (AI traffic on the bridge), the
  GitHub default branch, which branches deploy.
- Stay in your lane's directories. If a fix truly needs a file in another lane (src/core/game.ts, src/game/index.ts,
  src/ui/hud.ts are shared), keep that edit minimal and say so in the report.
- Keep PROTOCOL_VERSION unchanged. Tests never touch the live town (net=0 or the local service). No sound.
- Each fix: smallest clean change in the surrounding code's style; a test or measurement where one is practical.
- Before finishing: npx tsc --noEmit, npm run build, boots (node tools/shot.mjs <png> --dist --query "q=high" and
  --mobile) with "errors": [], node tools/casino/sit.mjs, node tools/crash/passenger.mjs.
- Commit on YOUR worktree branch (several small commits are fine; messages are player news where players would
  notice, plain otherwise). Do not push. Do not merge. Write tools/briefs/audit-lane-<lane>.md: per ID FIXED / LEFT
  (why) / NOT A BUG (why), and files touched outside your lane.

## After the lanes (owner, Dec 6)
"After this is done, run a clean up routine on the laptop to clear drive space." Plan: remove the lane worktrees
(.claude/worktrees: each has its own node_modules), the git-ignored scratch/ and shots/ folders' old runs, old
Blender trailer frames/exports in C:/Users/User/trailer that are already encoded, npm/vite caches, temp files; list
anything big that might be wanted and ask before deleting it (renders, videos, the owner's own files: never).
