/**
 * Level data. Geometry is `{ x, y, w, h }` axis-aligned boxes in metres, where
 * (x, y) is the CENTRE. Physics reads this directly; nothing here is visual-only.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * TWO REGIONS, AND THE DIFFERENCE MATTERS
 *
 * `MAIN` (x ∈ [0, 82]) is the game. Redesign it freely — that is the job. Its
 * correctness is enforced by tools/solvable.mjs (can a bot still reach the goal
 * without dying or wedging?), not by a hash, so level design work does not fight
 * the regression gates.
 *
 * `CHAMBER` (x ∈ [96, 152]) is a frozen instrumentation fixture. Every feel tape
 * and every determinism tape runs in it. **Do not change its geometry, ever.**
 * The moment you do, every historical feel measurement and every golden hash in
 * the repo becomes incomparable with the new ones, and the ability to say
 * "movement changed" separately from "the level changed" is gone.
 *
 * Its lanes, all with a floor surface at an exact integer height:
 *   Lane A, floor y=0   — flat run-up, then a ledge at x=130 over a pit to x=137.
 *                         Run speed, accel, friction, jump arcs, coyote time.
 *   Lane B, floor y=20  — a wall at x=112 rising 14 m. Wall cling and wall jump.
 *   Lane C, floor y=40  — 3.4 m ceiling over x∈[106,120]. Head-bump and low gaps.
 *   Lane D, floor y=60  — two inert training dummies. Nail timing, hitstop,
 *                         pogo height, and the death sequence.
 * ────────────────────────────────────────────────────────────────────────────
 */

/** Feet-on-floor spawn positions. Body centre = floorTop + bodyHeight/2. */
export const SPAWNS = {
  start: [6, 2.93],
  chamber: [104, 0.43],
  /** High over lane A's unchanged flat floor, for hard-landing measurement. */
  chamberDrop: [104, 8.0],
  chamberLedge: [126, 0.43],
  chamberWall: [104, 20.43],
  chamberCeiling: [102, 40.43],
  /** Already within nail reach of the pogo dummy at x=112, so a combat tape
   *  measures the nail rather than the run-up to it. */
  chamberDummy: [110.4, 60.43],
  /** Directly above the pogo dummy at x=112, for down-attack bounce measurement. */
  chamberPogo: [112, 63.0],
};

const MAIN = {
  solids: [
    // Main floor, broken by three gaps.
    { x: 9, y: 1.5, w: 18, h: 2 }, //            0.0 .. 18.0
    // The opening 1.4 m gap teaches run + jump before later gaps demand timing.
    { x: 26.7, y: 1.5, w: 14.6, h: 2 }, //      19.4 .. 34.0
    { x: 42.6, y: 1.5, w: 12.0, h: 2 }, //      36.6 .. 48.6
    { x: 67.6, y: 1.5, w: 24.8, h: 2 }, //      55.2 .. 80.0
    // Pit floor under the spike gap, so a fall is survivable and readable.
    { x: 51.9, y: -1.6, w: 6.6, h: 2 },
    // Bounding walls.
    { x: -1, y: 9, w: 2, h: 20 },
    { x: 81, y: 9, w: 2, h: 20 },
    // Raised platforms — the vertical layer.
    { x: 15.5, y: 5.6, w: 3.2, h: 0.8 },
    { x: 25.5, y: 6.1, w: 3.0, h: 0.8 },
    { x: 41.5, y: 5.4, w: 3.4, h: 0.8 },
    { x: 56.5, y: 6.6, w: 3.6, h: 0.8 },
    { x: 63.0, y: 4.4, w: 2.6, h: 0.8 },
    { x: 74.0, y: 7.2, w: 3.0, h: 0.8 },
    // A short overhang, so the silhouette shot has something to frame against.
    { x: 46.0, y: 9.0, w: 6.0, h: 1.2 },
  ],
  hazards: [
    // Spikes in the pit between the third and fourth floor segments.
    { x: 51.9, y: 0.0, w: 6.6, h: 0.8, kind: 'spike', damage: 1 },
  ],
  lanterns: [
    { x: 21.0, y: 5.2, intensity: 3.2, radius: 12 },
    { x: 44.0, y: 5.6, intensity: 2.6, radius: 10 },
    { x: 57.0, y: 4.2, intensity: 2.2, radius: 9 },
  ],
  bench: { x: 57.0, y: 2.5 },
  goal: { x: 78.0, y: 3.4 },
  enemies: [
    // Keep the first landing safe: this optional husk patrols the raised shelf,
    // visible above the route without attacking through the vertical separation.
    { type: 'husk', x: 25.5, y: 6.96, patrol: [24.4, 26.6] },
    { type: 'leaper', x: 39.5, y: 3.0, patrol: [37.4, 47.6] },
    // Keep the portal approach readable; the last husk watches from a high
    // sentry shelf instead of pinning a first-time player against the wall.
    { type: 'husk', x: 74.0, y: 8.06, patrol: [73.0, 75.0] },
  ],
};

/** FROZEN. See the header. */
const CHAMBER = {
  solids: [
    // Lane A — floor y=0, ledge at x=130, landing resumes at x=137.
    { x: 115, y: -1, w: 30, h: 2 }, //  100 .. 130
    { x: 143.5, y: -1, w: 13, h: 2 }, // 137 .. 150
    { x: 99, y: 7, w: 2, h: 16 }, //    left wall
    { x: 151, y: 7, w: 2, h: 16 }, //   right wall
    // Lane B — floor y=20 with a 14 m wall at x=112.
    { x: 115, y: 19, w: 30, h: 2 },
    { x: 112.5, y: 27, w: 1, h: 14 },
    { x: 99, y: 27, w: 2, h: 16 },
    // Lane C — floor y=40 with a 3.4 m ceiling over x ∈ [106, 120].
    { x: 110, y: 39, w: 20, h: 2 },
    { x: 113, y: 44.2, w: 14, h: 1.6 },
    { x: 99, y: 47, w: 2, h: 16 },
    // Lane D — floor y=60, the combat fixture.
    { x: 115, y: 59, w: 30, h: 2 },
    { x: 99, y: 67, w: 2, h: 16 },
  ],
  hazards: [],
  lanterns: [],
  enemies: [
    // Inert: no aggro, no movement, no contact damage. A dummy that fights back
    // would make nail timing measurements depend on its AI instead of the nail.
    { type: 'husk', x: 112, y: 60.46, inert: true, hp: 9999, name: 'pogoDummy' },
    { type: 'husk', x: 118, y: 60.46, inert: true, name: 'killDummy' },
  ],
};

export const LEVEL = {
  spawn: SPAWNS.start,
  goal: MAIN.goal,
  bench: MAIN.bench,
  solids: [...MAIN.solids, ...CHAMBER.solids],
  hazards: [...MAIN.hazards, ...CHAMBER.hazards],
  lanterns: [...MAIN.lanterns, ...CHAMBER.lanterns],
  enemies: [...MAIN.enemies, ...CHAMBER.enemies],
  progression: {
    dashPickup: { x: 12.0, y: 3.0, radius: 1.15 },
    shortcutTrigger: { x: 60.0, y: 3.0, radius: 2.5 },
    bridge: { x: 51.9, y: 1.5, w: 6.6, h: 2.0 },
  },
  /** Visual bounds of the playable art space; the chamber is never rendered. */
  bounds: { minX: -2, maxX: 82, minY: -4, maxY: 22 },
};

/** The chamber is instrumentation, not art — cull it from the visible scene. */
export const isChamber = (x) => x > 90;
