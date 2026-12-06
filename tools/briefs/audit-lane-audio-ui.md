# Audit lane audio-ui (Dec 6): AUD-* and UI-*

Branch worktree-agent-a0106daaa5a0b9791 (fast-forwarded to main fda44de first; the worktree had been cut from a stale commit).

## FIXED
- UI-BUG-03: betPanel.ts rebuilds the card only when its markup changed; the countdown is a span updated in place. places.ts: list and
  selection `innerHTML` writes of identical markup are skipped (the Events tab ticks once a second but its text is minute-granular);
  the Events footer is rewritten only on change. Clicks and focus survive the tick.
- AUD-BUG-02: `clamp` (audio.ts, vehicles.ts) and `clamp01` (vehicles.ts) are NaN-safe; `GameAudio.update` skips a frame with a non-finite
  camera; `AudioCore.place` refuses a NaN gain.
- AUD-BUG-04: the unlock listeners are re-armed when the context goes `interrupted` or `suspended` without us asking (statechange);
  `pageshow` and `visibilitychange` re-sync. Unverified on a real iOS device.
- AUD-PERF-01 (minor): `AudioCore.place` chains (pan and reverb send) are disconnected 60 s after creation; `HornVoice` disconnects itself
  when its oscillators end; `StationPlayer.stop` also disconnects `duck` and the reverb send.
- AUD-BUG-03: voices fall back to the mp3 when the webm will not decode (the OfflineAudioContext decode is deliberate, not a leak).
- AUD-BUG-05 (horn part): `HornVoice.release` falls from the current gain (`cancelAndHoldAtTime`, live-value fallback for Firefox/Safari).
- AUD-BUG-09 (part): bark and megaphone check audibility before claiming a voice slot.
- UI-BUG-01 (part): `lostpointercapture` on the map canvas in menu.ts. TouchUI already had it.
- UI-PERF-02: the stick width is read once (reset on resize) instead of `offsetWidth` per frame while tilt-steering; the edit-bar label is
  written only on change.
- UI-BUG-07 (part): number keys 1-7 reach all seven menu tabs.
- UI-BUG-08 (part): `aria-live="polite"` on `.hud-cc` and `.hud-sub`; a visible focus ring on `.pl-row`.

## LEFT
- UI-BUG-04 (safe-area, 100vh): low priority, owner is not worried about phones.
- UI-BUG-05 (map label collisions): needs visual judgement; already a known HANDOFF item.
- UI-BUG-07 rest: `user-scalable=no` is in index.html (outside the lane, and pinch-zoom on a game page is an owner call); tablist roles.
- UI-BUG-09: duplicate touch badge "12" is cosmetic and was left; the Places interval is one cheap check a second.
- AUD-BUG-08: needs an owner listening pass.
- AUD-BUG-09 rest, AUD-ARCH-11, UI-ARCH-10 (shared `esc`/`clamp` refactors): cosmetic.
- AUD-BUG-05 rest: clack/hoof onsets are intentionally percussive.

## NOT A BUG
AUD-BUG-06 (tunes top out at +12 semitones), AUD-BUG-07 (only in the context's first 2.6 s; part-way start is intended), AUD-BUG-10
(`alert` always gets secs >= 1), UI-SEC-06 (no CSP; strings are escaped or static).

## Outside the lane
src/ui/hud.ts (two `aria-live` attributes). `core/util` `clamp` is NaN-unsafe too (core lane; the audio files no longer use it).
