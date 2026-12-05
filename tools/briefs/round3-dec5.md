# Brief: round 3 (owner, Dec 5 2026)

Owner: "Yes, do all of those other items. Don't worry about the phone, I'm not going to run the debugger. Also, it
seems like sometimes I still run into walls where there's nothing."

## Units (each pushes; percentage = units pushed of 7)

1. Invisible walls (top model): find every collision box with nothing drawn there, fix the causes, add a
   standing check so it cannot come back.
2. Audit the never-audited systems (Sonnet, read-only): trains, buses, taxis/fast travel, races and the derby,
   shops/wardrobe, the radio, police chases and the helicopter, fire and explosions. Append to
   tools/briefs/glitch-audit-dec4.md as a new section.
3. Fixes from unit 2 (Sonnet/top model by item).
4. Pre-made reflections for car paint and glass + merging the ~300 small "props/other" draw calls (top model).
5. Blender art: SpeedScan floors 12-34 dressed (instanced office kit), confetti noise on 34, the plaza trees that
   read as green blobs (top model, the laptop, window showing).
6. Small fixes: Pardon's 240 ms entry stutter; why tools/net/people.mjs ("frames on the wire 0", "service gone")
   and tools/net/weapons.mjs ("rounds gathered into events") fail — fix the game or the test, whichever is wrong.
7. Lou's "New in town?" card: the owner said yes, it folds itself away (after a few seconds, or when the player
   starts moving), without breaking the tutorial's yes/no state; it can be reopened.

No real-phone measurement (owner: not running the debugger). Rules as ever: HANDOFF.md section 2, commit messages are
player news, never the live town in tests, Blender visible, one heavy GPU job at a time, no sound.
