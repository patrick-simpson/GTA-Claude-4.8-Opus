# Audit lane: server (SRV-*), Dec 6 2026

Branch `worktree-agent-a638a8b6ba1293adb`. PROTOCOL_VERSION unchanged (6); older pages keep working (no wire change
except that an over-budget bundle is now refused whole with the existing close code 4002 "too fast").
Nothing deployed, nothing pushed.

## Per ID
- SRV-BUG-01 FIXED: `Room.closeAll` now also clears `bot` and `wakeAsked` (room.ts). Latent today (the Worker has no bot path).
- SRV-BUG-02 NOT A BUG (verifier: `wake()` clears `wakeAsked`; every player sends within 2 s and `leave()` flushes).
- SRV-BUG-03 PARTLY FIXED: `Limiter.sweep` no longer uses the caller's window (the hourly "new" bucket survived only 10 min
  above 6000 keys); and the "new saves an hour" count is now persisted (see SEC-01). LEFT: the claim consuming the code before
  the self-claim/full checks and the async TOCTOU (outcomes harmless per verifier).
- SRV-BUG-04 FIXED: a `Frame.Bundle` is walked and priced first (parts x BUNDLE_PART_COST, charged), a negative balance kicks
  (4002) before any part is relayed, then the parts are relayed. Test in test/local.mjs (1200 tiny parts: refused, none relayed).
- SRV-BUG-05 PARTLY FIXED: home/telnet.ts cuts a session whose pending TCP writes pass 64 KB (backpressure bound); home/main.ts
  no longer counts a verified host bot against MAX_SOCKETS (the verifier misread the order: the pass check was already first).
  NOT A BUG: ws destroys refused sockets after 30 s; send-after-close does not throw.
- SRV-BUG-06 FIXED: Worker telnet `ws.send(open)` is guarded, and queued-but-unwritten browser bytes are capped at 64 KB (cut with Bad).
- SRV-BUG-07 FIXED: test/local.mjs runs on Windows (wrangler.cmd with shell, taskkill instead of `kill(-pid)`, cmd quoting of
  `--var` JSON, 180 s start allowance, rmSync retries). Skipped on win32 with a printed note: the /bin/sh stand-in cloudflared
  supervisor check (the address is registered directly so later checks still run) and the SIGTERM 1001-close/flush check.
- SRV-BUG-08 PARTLY FIXED: hostbot `restart()` has an in-flight guard. LEFT: update.sh spare-port blacklisting (needs a Linux
  box to test; rare), hung-candidate rollback (speculative).
- SRV-BUG-09 PARTLY FIXED: replacing a bot no longer flaps the host to a player and back (one `host` broadcast); the seat saved
  for a bot carries `bot: true` (room.ts, and city.ts restores it). NOT A BUG: unchecked `join()` returns.
- SRV-BUG-10 PARTLY FIXED: city.ts no longer adds a previous UTC day's unstored message count to today's; tunnel.ts writes
  main.pub via tmp + rename. LEFT: install.sh journalctl match, noUncheckedIndexedAccess warnings (cosmetic).
- SRV-SEC-01 FIXED (best effort within the free tier): the Saves DO keeps its rate limits and daily counts in a new SQLite table
  `counters (k, n, exp)`. Persisted: per-device put, link, claim and wrong-code counts, the service-wide "new saves an hour"
  and claim rate, and the day's ops/puts (written once per 4 operations; a fresh start assumes up to 3 unstored ones, so the
  allowance is never undercounted). Cost: about 1 extra row written per put/link/claim/failed claim, ops/4 per day; expired rows
  are deleted. NOT persisted: the per-device `get` limit (read-only, bounded by the daily allowance; a row per read would spend
  the budget). The Node home keeps these counters in memory as before (it restarts rarely).
- SRV-SEC-02 FIXED: the wrong-code lockout is per device (3 wrong codes in 10 min locks that device out of claiming for the
  window; `claimFails` now means per device, default 3) and persisted. The service-wide 12-failure pause is gone. The service-wide
  claim rate (200 per 10 min) stays as the ceiling on guessing, so a determined attacker minting device keys can still stall
  linking (not get/put) for a window: no IP is read by design, so this is the remaining trade-off. Pre-validation `ops++` kept
  (bad requests are already refused before it).
- SRV-SEC-03 FIXED: `Object.hasOwn` instead of `in` for the key cap (the `constructor` key). LEFT: trusted-host policy.
- SRV-SEC-04 LEFT: pass is loopback-only in practice (rejected when Cloudflare headers are present); hygiene nit.
- SRV-SEC-05 NOT A BUG (by design).
- SRV-SEC-06 PARTLY FIXED: POST /main now reads at most MAIN_BODY_MAX bytes of the stream whatever the headers say. Localhost
  origins are by design.
- SRV-SEC-07 LEFT: pinning actions/install.sh and adding tests to the deploy workflow is .github/OPS territory (build lane).
- SRV-PERF-01 LEFT: far from current volume; write failures are logged.
- SRV-PERF-02 NOT A BUG.
- SRV-ARCH-01 LEFT: small count inaccuracies, within the 50 % rule.

## What the Worker redeploy changes (lead: `cd server && npx wrangler deploy`, after merge)
- Saves Durable Object: creates table `counters` on first wake (`CREATE TABLE IF NOT EXISTS`, no wrangler.toml migration).
  Cloud-save rate limits, the claim lockout and the daily allowance now survive hibernation. The claim pause is per device.
- City: bundle charging before relay, bot-replacement flap, closeAll reset, `hasOwn` key cap, cross-day count fix.
- Worker: /telnet guards, POST /main body cap.
- The mini PC takes home/*.ts (telnet backpressure, bot exempt from MAX_SOCKETS, hostbot restart guard, main.pub atomic write,
  in-memory counters) from main by itself. Old pages need nothing.

## Tests (Windows laptop, Node 24)
Before: saves (home, worker) pass, telnet (home, worker) pass, local --home 1 FAIL (SIGTERM on Windows), local (worker) did not run.
After: saves home + worker PASS (new per-device lockout checks, and the Worker restart keeps the lockout and put limit),
telnet home + worker PASS, local --home PASS, local (worker) PASS, `npm run typecheck` clean.

## Outside the lane
None (all edits under server/ plus this file).
