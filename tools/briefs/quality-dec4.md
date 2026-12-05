# Brief: quality run, casino + whole game (owner, Dec 4 2026, evening)

Owner: "Do a quality run on the casino. It, including all the designs should be surprisingly nice. Also do a run
through the whole game and make sure that glitchiness is fixed. When a car crashes and there's a passenger the
passenger gets sent through the vehicle. Also, with multiplayer there seems to be some weird lagging sometimes,
especially when people are hit. Go through and find the inconsistencies and issues."

## Units (each pushes; percentage = units pushed of 6)

1. Casino looks, "surprisingly nice" (top model, Blender): exterior and interior art, the game panels' designs.
2. Passenger thrown through the car in a crash (top model): find the cause, fix, a repeatable test.
3. Multiplayer lag when people are hit (top model): measure with two or three browsers on the local service, fix.
4. Whole-game glitch audit (read-only sweep, Sonnet): scripted play of every system, a ranked list of
   inconsistencies and glitches a player would see, in tools/briefs/glitch-audit-dec4.md.
5. Fixes from the audit, round 1 (Sonnet/top model by item).
6. Fixes round 2 + final check.

Rules as ever: HANDOFF.md section 2; commit messages are player news; never point tests at the live town (net=0 or
the local service); Blender visible; one heavy GPU render at a time; no sound.

## Owner examples for the audit (Dec 4, evening)

- "The floor of speed scan elevator looks weird" (src/world/speedscanInterior.ts / speedscanFloors.ts: the lift car's
  floor: z-fighting, wrong texture, gap, floating?). Check every lift stop, both lifts, day and night, all qualities.
- "Sometimes people are walking backwards in there" (SpeedScan HQ's staff/visitors: walk animation vs heading,
  foot sliding, moonwalking on stairs or in lifts). Then check the same in every interior with people (Pardon's,
  casino, civic rooms, campus) and on the streets.
These are EXAMPLES of the kind of thing to hunt for everywhere: things that look off up close.

## Phone graphics stage (owner, Dec 4: "Yeah, let's make it happen. Do it.")

After units 1-6. Goal: looks far beyond what people expect from a browser game on a phone (the owner asked about
"GTA 6 quality on a phone"; told honestly that is not reachable, but the free tricks below go a long way).
Total becomes 10 units.
7. Real-phone baseline: frame time, memory, draw calls, load time on the owner's Android phone via Chrome remote
   debugging (chrome://inspect over USB, needs the owner to plug in with USB debugging on) and, if useful, Android
   GPU Inspector. Fall back to the laptop's phone emulation if no phone is available, and say so.
8. KTX2/Basis compressed textures (three's KTX2Loader; transcoder files served from public/), all model textures,
   a fallback for devices without support; measure memory and load time before/after.
9. Film-style colour grade (a 3D LUT pass, AgX/ACES tone map check) + cheap atmosphere (height fog, light-shaft
   cards, wet-road decals), every quality level, phone cost measured.
10. Baked light for the city (Blender: lightmaps or vertex AO for buildings and streets, as Pardon's/casino) +
    pre-made reflections for cars and glass + far-building impostors to cut draw calls. Possibly split in two.

## Seen by the lead in pictures (add to the audit)
- The same notice shown twice at once ("Derby Night is on at Flounder Field" as NO. 4073 and 4074).
- The board/panels show a made-up name with "(Pending)" after it ("Overdue Wrench (Pending)"): what is pending, and should players see it?
- Casino leftovers: hard to spot by day from afar; the win badge covers the cards ~2 s; poker table is decor only; slot cabinets boxy.
- From unit 2: drivers are never thrown however hard the crash; a ragdoll can pass through other cars; getting out with F slides on other screens; test weather "clear" still snows.

## From unit 3 (hit lag), for round 2
- warmup.ts recompiles ~17 materials every second: some materials (ufo, launchers, duck ring) keep bumping their version.
- A predicted hit the victim dodged on their own screen shows a false fall, then slides back ~2.5 s later.
- ragdoll.mjs part 2 failed twice with one particular pedestrian (then passed 3 in a row).
