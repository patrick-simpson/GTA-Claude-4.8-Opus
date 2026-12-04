# Brief: a casino next to SpeedScan HQ, photoreal from Blender, with real playable games (owner, Dec 4 2026)

Owner: "In the GTA game, add the oxford casino next to speed scan. It should be photorealistic from blender and have
lots of real playable games. Keep a log of who plays."

## Owner decisions (asked Dec 4, one at a time)

1. NAME: a made-up name, not "Oxford Casino" (the Nov 25 rule stands: no real names, sound-alikes, shared distinctive
   words or initials). Same look and feel as the real Oxford Casino Hotel in Oxford, Maine (a big low lodge-style
   building, stone and timber, gabled entrance with a porte-cochere, a hotel wing, a large lit roadside sign, a big
   parking lot). The name should be funny and read as a casino at a glance.
   CHOSEN (unit 1): **LOOSE CHANGE LODGE** (signs: "LOOSE CHANGE" / "CASINO · HOTEL"; under the porte-cochere
   "LOOSE CHANGE / LODGE / CASINO" with a gold cent coin; reader board "LOOSEST SLOTS ON THE ISLAND"). Shares no
   word, sound or initial with the real one. Site: block 45 (Calamity Ave to Gannet St, Bollard St to Tinplate St),
   straight across Bollard St from SpeedScan HQ's plaza; numbers in src/world/casinoSite.ts.
2. THE LOG: a PUBLIC board inside the casino only. Nothing kept privately, nothing new on the service. It shows who
   has played (the game's made-up names only), which game, and how they did; plus the biggest wins. No IP addresses,
   no real names, no typing.

## What to build

- SITE: next to SpeedScan HQ (block 44, src/world/speedscanHQ.ts), on a neighbouring block in the Ledger District so
  the two read together from the plaza. buildings.ts must hand that block to the casino (as it does block 44 and
  Pardon's cells), with collision, a map label and a directory entry (src/world/directory.ts).
- EXTERIOR, photoreal: built in Blender by script (tools/blender/casino.py, window showing, never -b; battery rule),
  PBR materials, baked lighting where it helps (as Pardon's), LODs, a far file for phones, the sign lit at night
  (marquee chaser lights read as lights). Loaded through src/core/assets.ts. Reference: web pictures of the real
  building (kept under scratch/ only, never in the repo).
- INTERIOR, walk-in: working entrance doors, carpet with a loud casino pattern, low ceiling with coffers and lights,
  banks of slot machines with lit toppers, table pits (blackjack, roulette, craps, baccarat, poker), a cashier cage,
  a bar, the public board on a wall, and the Telnet Game Room back room (section below). Collision, camera works inside, culled when outside, a few patrons.
- GAMES, real and playable with in-game cash ($ from save.ts, as betting.ts uses): walk up, press the game's key to
  sit, a full-screen-ish panel that works on phone (touch) and desktop. Real rules and real odds:
  slots (several machines, real reels and paylines, pay table shown), blackjack (6 decks, dealer stands on soft 17,
  double, split, insurance, 3:2), video poker (Jacks or Better 9/6 pay table), American roulette (full layout:
  straight, split, street, corner, line, dozens, columns, red/black, odd/even, high/low), craps (pass, don't pass,
  come, field, place, odds), baccarat (player, banker 5% commission, tie), keno, and a big wheel. Limits $1 to $500
  per bet so nobody empties their savings in one go. No real money anywhere, ever.
- PUBLIC BOARD: host-written durable town facts like the town leaderboard (src/net/leaderboard.ts): recent players
  (made-up name, game, net result) and the top wins. Count the fact keys in use first (FACT_MAX_KEYS = 32 in
  src/net/protocol.ts) and use as few as possible (one or two). Single player: the board shows the local player's
  own plays.

## Units (each one pushes; percentage = units pushed of 7)

1. Site + exterior (Blender, top model).
2. Interior + the sit-down game framework (Blender interior kit, top model).
3. Games pack 1: slots, blackjack, video poker (Sonnet).
4. Games pack 2: roulette, craps, baccarat, keno, big wheel (Sonnet).
5. The public board (Sonnet).
5b. Telnet Game Room live terminals: the relay on the service + the in-game ANSI terminal (top model; needs a
    Worker redeploy by the owner). Total is now 7 units.
6. Check pass: every game played by script, odds checked by simulation, phone layout, night (Sonnet).

## The Telnet Game Room (owner, Dec 4: "somehow find a way to incorporate the telnet casino brosil.io")

brosil.io port 24816 is a telnet BBS, "Telnet Game Room" (TGR-BIOS boot screen, green-on-black ANSI; games:
Battleship, Connect Four, Artillery, Liar's Dice, Doodle, Typing Race, Light Cycles, plus a slots jackpot). It has a
browser version at https://brosil.io:24816, but that page refuses to be framed (X-Frame-Options DENY,
frame-ancestors 'none'), so it cannot be drawn inside the game. The way in (part of unit 2, the interior):
- A back room of the casino done as a 1990s BBS den: a row of beige 486 towers with green CRTs showing the
  TGR-BIOS boot text (a baked texture of the look, typed by us, not a copy of their code), a neon "TELNET GAME
  ROOM" sign, a modem stack with blinking lights.
- OWNER (Dec 4): "Can you fake it somehow so that it still works in the game." So the terminals are LIVE, in the
  game: the BBS's web socket refuses other sites (HTTP 400 for a foreign Origin; do NOT spoof Origin, that is
  their access rule), but its telnet port 24816 is open to any telnet client. Browsers cannot open raw TCP, so our
  own game service relays: a `/telnet` WebSocket on the Worker (cloudflare:sockets `connect('brosil.io:24816')`)
  and on the mini PC's Node home (net.connect), bridging bytes both ways. Be a polite client: answer the telnet
  option negotiation (IAC WILL/DO/WONT/DONT; send NAWS 80x24 and TERM ansi when asked), at most 4 sessions at
  once across the town, 10 min idle cut, nothing logged or stored, host and port fixed (no open proxy: the client
  cannot choose where it connects).
- The game draws the 80x24 ANSI screen (16 colours, cursor moves, clears: a small VT100 subset) onto the CRT
  in the world as a canvas texture, and full-screen on the green panel when sitting at it; desktop keyboard goes
  straight in, phones get an on-screen keyboard row (Enter, arrows, Esc, Y/N, digits) plus the system keyboard.
  A short card first: "This is a real BBS run by someone else on the internet: other people are there, and it
  asks you for a name." Fallback if the relay is down or not deployed: a button opening https://brosil.io:24816
  in a new tab (rel=noopener).
- Going live needs the Worker redeployed (kvbcawana deploy-port-calamity-city.yml, the owner presses Run) and the
  mini PC self-update; the game must work (fallback) before that.
- Its name stays as it is (Telnet Game Room / brosil.io): the owner asked for it by name, it is not a
  real-world brand being parodied.

Commit messages are player news (the WHAT'S NEW card shows them). Rule 12 in HANDOFF.md (privacy) applies.
