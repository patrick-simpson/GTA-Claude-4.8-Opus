// The Loose Change Lodge (casino and hotel): where it stands, as plain numbers (no imports, so plan.ts can use it).
// Brief: tools/briefs/casino.md. After a big low lodge-style casino in the Maine woods (stone piers, heavy timber
// porte-cochere, green standing-seam roofs, pale siding, a hotel wing, a tall lit sign by the road); the name is made up.
//
// It takes block 45 of the Ledger District (Calamity Ave to Gannet St, Bollard St to Tinplate St), straight across
// Bollard St from SpeedScan HQ's plaza (block 44), so the porte-cochere and the sign face the plaza and the tower.
//
// Casino frame (tools/blender/casino.py authors in it, and the game places the model with no turn):
//   x east, y up from street level (the lot is at the curb, 0.16; the casino floor at FLOOR), z south.
//   World: X = CX + x, Z = CZ + z. The front wall is z = 0 and faces north (-z) over the lot to Bollard St.

export const CS = {
  CX: 17, CZ: 120,
  /** Block 45's lots inside the sidewalks (casino frame). */
  BLOCK: { x0: -33.5, x1: 53.5, z0: -30.5, z1: 50.5 },
  FLOOR: 0.18,
  /** The gaming hall: walls, eave height. */
  HALL: { x0: -28, x1: 28, z0: 0, z1: 44, eave: 7.0 },
  /** The hotel wing on the east end: ground floor lobby plus three floors of rooms. */
  HOTEL: { x0: 28, x1: 50, z0: -12, z1: 40, eave: 14.4 },
  /** The heavy timber porte-cochere over the drop-off; its four stone piers (centres, PIER m square). */
  PORTE: { x0: -7, x1: 7, z0: -16, z1: 0, eave: 7.4, ridge: 15.2 },
  PIERS: [[-6, -1.6], [6, -1.6], [-6, -14.4], [6, -14.4]] as [number, number][],
  PIER: 1.5,
  /** The way in: an open doorway in the front wall (x0..x1, height), into a vestibule to the inner doors at z = VEST. */
  DOOR: { x0: -2.6, x1: 2.6, h: 3.2 },
  VEST: { x0: -4, x1: 4, z1: 4 },
  /**
   * Reserved for unit 2 (the interior): the gaming floor, inside the hall's walls and past the vestibule, floor to the
   * coffered ceiling (y). Nothing of unit 1 stands in it except the blocking box casino.ts puts there until then.
   */
  INTERIOR: { x0: -27.6, x1: 27.6, z0: 4, z1: 43.6, y0: 0.18, y1: 4.8 },
  /** The Telnet Game Room: a 12 x 10 m back room off the gaming floor, the hall's south-west corner (inside INTERIOR). */
  TELNET: { x0: -27.6, x1: -15.6, z0: 33.6, z1: 43.6 },
  /** The roadside sign: centre of its stone base (it faces north and south: the plaza and Tinplate St). */
  SIGN: { x: -28.5, z: -26.5 },
  /** Lot light standards (casino frame). */
  LAMPS: [[-20, -29.7], [17.5, -29.7], [40, -29.7], [-31.8, -13.75], [52, -20]] as [number, number][],
};

/** The map's badge and label for it (src/ui/menu.ts): under the porte-cochere, and the sign's green. */
export const CASINO_MAP = { x: 17, z: 110, name: 'LOOSE CHANGE LODGE', color: '#1f5a3c' };

export const csWorld = (x: number, z: number): [number, number] => [CS.CX + x, CS.CZ + z];

/** Stalls in the lot (world centre and heading), cars nose-in: the plan parks a few cars in them. */
export function casinoStalls(): { x: number; z: number; h: number }[] {
  const out: { x: number; z: number; h: number }[] = [];
  // Rows run east-west, stalls 2.7 m wide; heading 0 points a car +z (south), PI north.
  const rows: [number, number, number, number][] = [
    // x0, x1, z centre, heading
    [-23, -8, -26.25, Math.PI], [-30, -8, -13.75, 0], [8, 27, -26.25, Math.PI], [8, 27, -13.75, 0], [29, 52, -26.25, Math.PI],
  ];
  for (const [x0, x1, z, h] of rows) {
    const n = Math.floor((x1 - x0) / 2.7);
    for (let k = 0; k < n; k++) {
      const x = x0 + (k + 0.5) * 2.7;
      if (CS.LAMPS.some(([lx, lz]) => Math.abs(lx - x) < 1.6 && Math.abs(lz - z) < 3.5)) continue;
      out.push({ x: CS.CX + x, z: CS.CZ + z, h });
    }
  }
  return out;
}
