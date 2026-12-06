// Somebody else in town, drawn from the state frames their browser sends (about ten a second, and none at all
// while they stand still). The person is drawn only. Their car is drawn and SOLID (Vehicles.ghost): this browser's
// cars and people run into it, and it is never moved from here.
//
// Smoothing: every frame arrives stamped with the sender's clock. The picture shows where they were INTERP_MS ago,
// between the two frames either side of that moment, so an uneven network still gives even motion. When the next
// frame is late the last one is carried on along its velocity, for EXTRAP_MS at most. A jump too large to be
// driving is taken at once instead of being slid through walls.
//
// Dec 4 (owner: "weird lagging sometimes, especially when people are hit"; tools/net/hitlag.mjs measures it):
// - Their ragdoll is shown on the same timeline as the rest of them (INTERP_MS back, between its samples), not the
//   newest sample as it lands: it used to fly before the car that hit them reached them here, stand still whenever a
//   frame was late, then catch up with a jump.
// - What late news changes is blended out over about BLEND_MS instead of taken at once (a phone's link stalls for
//   200 ms and more when a packet is lost; the picture used to freeze, then jump a meter or more).
// - Knocked down by THIS player (a punch, this player's car): shown here at once, before their own screen can say
//   so (predictKnock, predictCar). Their own frames take over when they arrive.

import * as THREE from 'three';
import type { Game } from '../core/game';
import type { Look, Person, Pose, Vehicle } from '../core/api';
import { HORN_CHOICES, decodeLook, toStyled, type PlayerLook } from '../game/looks';
import { RNG, angleDiff, clamp } from '../core/util';
import { KINDS, SPECS, isBoatKind, type VehicleKind } from '../ent/vehicleSpecs';
import type { Boat, BoatKind } from '../ent/boat';
import { trainRemote } from '../world/train';
import { DAMAGE_WRECK, POSES, RAG_FLOATS, stepHealth, PlayerEvent, PlayerFlag, PlayerMode, type PlayerState } from './protocol';
import { groundAt } from '../world/plan';
import { charCar } from '../ent/weapons';
import { CarDamage, DAMAGE_BYTES, unpack } from '../ent/carDamage';
import { SAYS, nameText } from './names';

/** How far in the past the others are shown, ms. A little over one send interval, so there is nearly always a frame on each side. */
export const INTERP_MS = 130;
/** The longest a late frame is covered for by carrying on along the last velocity, ms. (Was 150: shorter than one lost packet's stall.) */
export const EXTRAP_MS = 250;
/** What a late frame's arrival changes in the picture fades out with this time constant, ms (gone in about three). */
const BLEND_MS = 50;
/** A correction bigger than this is a jump that really happened (a teleport): taken at once. Meters. */
const BLEND_MAX = 6;
/** Ragdoll samples kept; a late one is covered for this long along the last motion, and given up on after RAG_LOST_MS. */
const RAG_KEEP = 8, RAG_EXTRAP_MS = 250, RAG_LOST_MS = 700;
/** Gravity in the ragdoll's sums (ent/ragdoll.ts GRAV), for carrying a flight on through a late frame. */
const RAG_G = 9.81 * 0.8;
/** A knock shown here before their own frames say so is kept up this long at most, ms. */
const PREDICT_MS = 900;
/** Run down by this player's car here: how long their own screen has to show the flight too before this one gives up waiting, ms. */
const PREDICT_RAG_MS = 2500;
/** Where a flight shown here ahead of their own frames ended and where they really are, blended with this time constant, ms. */
const SETTLE_MS = 120;
/** Frames further apart than this are a pause, not motion: the move between them takes MOVE_MS, not the whole pause. */
const GAP_MS = 450;
const MOVE_MS = 100;
const KEEP = 12;
/** Labels: full strength to here, gone by there (meters from the camera). */
const LABEL_NEAR = 45, LABEL_FAR = 60;
/**
 * A car its driver has just got out of. Their browser hands it to the town only once it stands still, or after
 * cars.ts ROLL_MS (5 s) rolling, and the town's copy reaches this screen a moment after that; meanwhile it rolls on here
 * by itself, slowing at COAST_DECEL (m/s^2), until a town car of its kind is near it (COAST_TWIN, |dx| + |dz| metres),
 * or COAST_MS have passed. Before this it vanished the moment they stepped out.
 */
const COAST_MS = 7000, COAST_DECEL = 4, COAST_TWIN = 6;

/**
 * Stage 3, step 4: what a car's 16 steps of damage look like on a browser that is only shown it (a guest's copy of
 * the host's car, shared.ts; another player's own car, here). The health drives the steam, the smoke and the fire
 * exactly as it does for a car counted here (fx/particles.ts, ent/weapons.ts), so there is one look and not two.
 * Returns false when the car shown is a wreck and the step says it is not: it is another car, to be put there afresh.
 */
export function showDamage(v: Vehicle, step: number): boolean {
  if (step >= DAMAGE_WRECK) { if (!v.wreck) charCar(v); return true; }
  if (v.wreck) return false;
  v.health = stepHealth(step);
  return true;
}

interface Sample {
  /** Receiver's clock, ms. */
  t: number;
  x: number; y: number; z: number; yaw: number;
  vx: number; vz: number;
  pitch: number; roll: number; steer: number;
  mode: number; pose: number; flags: number; vehicle: number; color: number; damage: number;
}

const blank = (): Sample => ({ t: 0, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, pitch: 0, roll: 0, steer: 0, mode: 0, pose: 0, flags: 0, vehicle: 0, color: 0, damage: 0 });

/** One ragdoll sample (protocol readRagTail: com xyz, quaternion xyzw, limbs) on the receiver's timeline. */
interface RagSample { t: number; f: Float32Array }
const POSE_DOWN = POSES.indexOf('down');

/**
 * Carrying on along the last motion while the next frame is late, and the blend when it comes. The extrapolation in
 * use is remembered; when the drawing goes back to between two frames, or on from a newer one, the difference between
 * where the old guess has them now and where the news has them is kept as an offset that fades (BLEND_MS).
 */
class Late {
  on = false;
  t = 0; x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0; g = 0; cap = 0;
  ox = 0; oy = 0; oz = 0;
  /** Where the remembered guess puts them at rt. */
  private at(rt: number, o: { x: number; y: number; z: number }): void {
    const k = Math.min(Math.max(0, rt - this.t), this.cap) / 1000;
    o.x = this.x + this.vx * k; o.z = this.z + this.vz * k; o.y = this.y + this.vy * k - 0.5 * this.g * k * k;
  }
  private readonly p = { x: 0, y: 0, z: 0 };
  /**
   * This frame's drawing: (x, y, z) at rt, and whether it is a guess from base time `t0` (else -1). The offset is
   * brought up to date; add ox, oy, oz to what is drawn.
   */
  step(rt: number, dt: number, x: number, y: number, z: number, t0: number): void {
    if (this.on && t0 !== this.t) {
      this.at(rt, this.p);
      const ex = this.p.x - x, ey = this.p.y - y, ez = this.p.z - z;
      if (Math.abs(ex) + Math.abs(ey) + Math.abs(ez) < BLEND_MAX) { this.ox += ex; this.oy += ey; this.oz += ez; }
      this.on = false;
    }
    const f = Math.exp(-dt * 1000 / BLEND_MS);
    this.ox *= f; this.oy *= f; this.oz *= f;
    if (Math.abs(this.ox) + Math.abs(this.oy) + Math.abs(this.oz) > BLEND_MAX) this.reset();
  }
  /** A guess is being drawn, from base time t0 along (vx, vy, vz) (and gravity g) for cap ms at most. */
  guess(t0: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, g: number, cap: number): void {
    this.on = true; this.t = t0; this.x = x; this.y = y; this.z = z; this.vx = vx; this.vy = vy; this.vz = vz; this.g = g; this.cap = cap;
  }
  /** Taken at once from here on (a teleport, a change of mode). */
  reset(): void { this.on = false; this.ox = this.oy = this.oz = 0; }
}

/** The same person in every browser: the look is made from the id and the name alone. */
function lookFor(game: Game, id: number, name: readonly number[]): Look {
  let seed = 0x9e3779b1 ^ Math.imul(id, 2654435761);
  for (const n of name) seed = Math.imul(seed ^ (n + 1), 0x85ebca6b) ^ (seed >>> 13);
  return game.people.randomLook(new RNG(seed >>> 0 || 1), true);
}

// ── The name tag ─────────────────────────────────────────────────────────────

const TAG_FONT = '600 44px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
const TAG_H = 72;
/** How long a spoken line stays up, ms, and how much of that is the fade. */
export const SAY_MS = 4000;
const SAY_FADE_MS = 600;

/** A bone slip with ink type and a vermilion rule, like the rest of the paperwork. Returns its width over its height. */
function drawTag(cv: HTMLCanvasElement, text: string, say = false, paused = false): number {
  let g = cv.getContext('2d') as CanvasRenderingContext2D;
  g.font = TAG_FONT;
  const w = Math.ceil(g.measureText(text).width) + 44;
  cv.width = w; cv.height = TAG_H;
  g = cv.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = '#14213d';
  g.fillRect(0, 0, w, TAG_H);
  // (Paused: grey paper and a slate rule, "PAUSED" after the name: they are away from the keys and cannot be hurt.)
  g.fillStyle = say ? '#ffffff' : paused ? '#c9ccd1' : '#f2e8cf';
  g.fillRect(4, 4, w - 8, TAG_H - 8);
  g.fillStyle = say ? '#8e3fb8' : paused ? '#5b6573' : '#e4572e';
  g.fillRect(4, 4, w - 8, 7);
  g.font = TAG_FONT;
  g.fillStyle = '#14213d';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, TAG_H / 2 + 6);
  return w / TAG_H;
}

export class Remote {
  /** Smoothed, as drawn this frame. */
  x = 0; y = 0; z = 0; h = 0;
  speed = 0;
  mode = 0;
  pose: Pose = 'stand';
  /** The kind of car they are driving, or null on foot. */
  kind: VehicleKind | null = null;
  color = 0;
  /** State frames received. */
  frames = 0;
  /** True once a frame has arrived: until then there is nothing to draw. */
  seen = false;
  labelShown = false;
  text: string;
  /** Horn: sounding now (from their flags), and how many times it has started. */
  horn = false;
  horns = 0;
  vx = 0; vz = 0;
  /** The line they are saying now ('' = none), when it was said (this browser's clock, ms), and how many have been heard. */
  said = '';
  saidAt = 0;
  /** The last line heard, kept after the tag is gone (for the tests). */
  lastSaid = '';
  saidCount = 0;
  sayShown = false;
  /** The flags of the state frame being shown (PlayerFlag, and the weapon they have raised). */
  flags = 0;
  /**
   * Stage 4, step 5: in their pause menu, as their newest state frame says (not delayed: nobody may hurt them from the
   * moment it says so, and the moment it stops saying so they are fair game again). Their tag says PAUSED meanwhile.
   */
  paused = false;
  /** Stage 4, step 5 (jobs.ts): a word about their job on the tag ('' none): "fare aboard", "2 of 4 parcels", "towing". */
  job = '';
  /** Riding together (ride.ts): whose car they sit in as a passenger (a player id, 0 none), and which seat. */
  rideOf = 0;
  rideSeat = 0;
  /** Passenger of one of the town's buses (sim/bus.ts): its id (line * 4 + bus + 1, 1..12), or of a Budget Line coach (sim/rail.ts: 128 + the coach's car number, 129 or 130), or of a Calamity Shuttle ferry (sim/ferry.ts: 140 or 141), else 0. Such a rider's `rideOf` is 0. */
  rideBus = 0;
  /** How bent the car they are driving is, in the 16 steps of the wire (0 on foot). */
  damage = 0;
  /** Nov 23: their car's dents, glass, lamps, bumpers and tyres as their state frames' tail says (ent/carDamage.ts). */
  readonly dmgTail = new Uint8Array(DAMAGE_BYTES);
  hasDmg = false;
  private dmgShown = new Uint8Array(DAMAGE_BYTES);
  private dmgCar: Vehicle | null = null;
  /** Put the tail's damage on the car shown for them (only when it changes, or the car is a new one). */
  private showCarDamage(car: Vehicle, g: Game): void {
    let same = car === this.dmgCar;
    for (let i = 0; same && i < DAMAGE_BYTES; i++) if (this.dmgTail[i] !== this.dmgShown[i]) same = false;
    if (same || car.wreck) return;
    const fresh = car !== this.dmgCar;
    this.dmgCar = car; this.dmgShown.set(this.dmgTail);
    const host = car as unknown as { dmg: CarDamage | null };
    if (!('dmg' in host)) return;
    if (this.dmgTail.every((b) => b === 0)) { host.dmg = null; return; }
    const d = host.dmg ?? (host.dmg = new CarDamage());
    const dropped = unpack(d, new DataView(this.dmgTail.buffer), 0);
    // (A car first shown already without its bumper does not drop one in the road here.)
    const v = g.vehicles as unknown as { showDamage?: (v: Vehicle, dropped: number) => void };
    if (dropped && !fresh) v.showDamage?.(car, dropped);
  }
  /** Stage 3, step 3 (fight.ts): the health they last told of, whether they are dead until they say otherwise, and the counts. */
  health = 100;
  dead = false;
  deaths = 0;
  respawns = 0;
  killedBy = 0;

  private person: Person | null = null;
  private car: Vehicle | null = null;
  /** The car they have just got out of, rolling on here until the town's copy of it arrives (COAST_MS). */
  private coast: { v: Vehicle; at: number; sp: number } | null = null;
  /** Cars shown rolling on after their driver got out, and how many of those the town's copy took over. */
  static readonly coasts = { begun: 0, twinned: 0 };
  private readonly label: THREE.Sprite;
  private readonly tagCv = document.createElement('canvas');
  private tagTex: THREE.CanvasTexture;
  private tagW = 0;
  private tagAspect = 3;
  private hornFlag = false;
  private readonly sayLabel: THREE.Sprite;
  private sayTex: THREE.CanvasTexture | null = null;
  private sayAspect = 3;

  private readonly buf: Sample[] = [];
  /** Sender's clock unwrapped (it sends 16 bits), and the smallest (arrival - sender time) seen lately. */
  private sendT = 0;
  private lastArrive = -1;
  private offset = 0;
  private readonly cur = blank();
  /** Height of the tag over (x, y, z), and whether a first position has been drawn. */
  private top = 2;
  private placed = false;

  constructor(private readonly game: Game, readonly id: number, public name: number[]) {
    this.text = nameText(name);
    this.tagTex = new THREE.CanvasTexture(this.tagCv);
    this.tagTex.colorSpace = THREE.SRGBColorSpace;
    this.tagTex.generateMipmaps = true;
    this.tagTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.tagTex.anisotropy = 4;
    const mat = new THREE.SpriteMaterial({ map: this.tagTex, transparent: true, depthWrite: false, fog: false, toneMapped: false });
    this.label = new THREE.Sprite(mat);
    this.label.name = 'net_label';
    this.label.visible = false;
    this.label.renderOrder = 20;
    game.scene.add(this.label);
    this.sayLabel = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.sayLabel.name = 'net_say';
    this.sayLabel.visible = false;
    this.sayLabel.renderOrder = 21;
    game.scene.add(this.sayLabel);
    this.paintTag();
    // The HUD's face may not have arrived when the first player does.
    try { void document.fonts.load(TAG_FONT).then(() => this.paintTag(), () => {}); } catch { /* no font loading API */ }
  }

  /** Their job's word on the tag changes (jobs.ts). */
  setJob(word: string): void { if (word !== this.job) { this.job = word; this.paintTag(); } }

  private paintTag(): void {
    const t = this.job ? `${this.text} · ${this.job}` : this.text;
    this.tagAspect = drawTag(this.tagCv, this.paused ? `${t} · PAUSED` : t, false, this.paused);
    // (A texture keeps the size it was first uploaded at: a wider or narrower tag, PAUSED or a job's word, needs a new one.)
    if (this.tagW && this.tagW !== this.tagCv.width && this.label) {
      const old = this.tagTex, tex = new THREE.CanvasTexture(this.tagCv);
      tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4;
      const mat = this.label.material as THREE.SpriteMaterial;
      mat.map = tex; mat.needsUpdate = true;
      this.tagTex = tex;
      old.dispose();
    }
    this.tagW = this.tagCv.width;
    this.tagTex.needsUpdate = true;
  }

  /** The car they are driving, as drawn here (a ghost: see Vehicles.ghost), or null on foot. */
  get vehicle(): Vehicle | null { return this.car; }
  /** Their body, as drawn here (hidden while they drive), or null before the first frame. */
  get body(): Person | null { return this.person; }

  /** An Event frame from this player: a wave (arg ignored) or a shout (arg is the line). Anything else is ignored. */
  hear(code: number, arg: number, now: number): void {
    let line = '';
    if (code === PlayerEvent.Wave) line = SAYS[0];
    else if (code === PlayerEvent.Shout && arg >= 0 && arg + 1 < SAYS.length) line = SAYS[arg + 1];
    if (line) this.showSay(line, now);
  }

  /** Put `line` in a bubble over them for SAY_MS (the canned shouts above, and safe chat: game/chat.ts). Built-in text only. */
  showSay(line: string, now: number): void {
    this.said = this.lastSaid = line; this.saidAt = now; this.saidCount++;
    // A new canvas and texture for each line: a texture keeps the size it was first uploaded at.
    const cv = document.createElement('canvas');
    this.sayAspect = drawTag(cv, line, true);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = 4;
    const mat = this.sayLabel.material as THREE.SpriteMaterial;
    this.sayTex?.dispose();
    this.sayTex = tex;
    mat.map = tex;
    mat.needsUpdate = true;
  }

  /** The emote they last said they are doing (game/emotes.ts; 0 = none), when it was heard (ms), and how many were heard. */
  emote = 0;
  emoteAt = 0;
  emoteN = 0;
  /** Horn tunes of theirs played here (game/emotes.ts). */
  tunes = 0;

  /** Their look as they chose it (game/looks.ts), or null: an older page that never sent one keeps the made-up look. */
  look: PlayerLook | null = null;
  setLook(bytes: Uint8Array): void {
    const l = decodeLook(bytes);
    if (!l) return;
    this.look = l;
    if (this.person) this.person.look = toStyled(l);
  }

  rename(name: number[]): void {
    this.name = name;
    this.text = nameText(name);
    this.paintTag();
    // A new name is a new person: same rule as on every other screen.
    if (this.person) { this.game.people.remove(this.person); this.person = null; }
  }

  /**
   * Their own ragdoll, as their browser sends it (protocol readRagTail) with a state frame: kept on the same timeline
   * as the frames (pushT, the frame just pushed), so it is drawn INTERP_MS back like the rest of them. ragEnd: the
   * time of the first frame after a flight that came without one (the flight is over there).
   */
  private readonly ragBuf: RagSample[] = [];
  private ragN = 0;
  private ragEnd = Infinity;
  private ragGot = -1e9;
  private pushT = -1;
  private readonly ragQ = new THREE.Quaternion();
  private readonly ragQ2 = new THREE.Quaternion();
  private readonly ragL = new Float32Array(RAG_FLOATS - 7);
  private readonly rp = { x: 0, y: 0, z: 0 };
  private readonly late = new Late();
  private readonly ragLate = new Late();
  /** A jump the frames say really happened (push): taken at once, not blended. */
  private jumped = false;
  private lastMode = -1;
  /** Shown knocked down here ahead of their own frames (predictKnock), until this time (ms). */
  private knockUntil = 0;
  /** Flying here from this player's car ahead of their own frames (predictCar): since when, and no other until hitBlock. */
  private predRag = false;
  private predAt = 0;
  private hitBlock = 0;
  /** Where the flight shown here ended against where their frames have them, fading (SETTLE_MS). */
  private sx = 0; private sz = 0;
  /** Knocks shown here ahead of their own frames, and how many their frames then confirmed (for the tests). */
  predicted = 0;
  confirmed = 0;

  pushRag(r: Float32Array, now: number): void {
    const t = this.pushT;
    if (t < 0) return;
    // A new flight after one that had ended: the old one's samples go.
    if (this.ragEnd < t) this.ragN = 0;
    this.ragEnd = Infinity;
    this.ragGot = now;
    const b = this.ragBuf;
    let s: RagSample;
    if (this.ragN < RAG_KEEP) { s = b[this.ragN] ?? (b[this.ragN] = { t: 0, f: new Float32Array(RAG_FLOATS) }); this.ragN++; }
    else { s = b.shift() as RagSample; b.push(s); }
    s.t = t; s.f.set(r);
  }

  /** Is their ragdoll's flight on the timeline at rt? Puts it in rp, ragQ and ragL; -2 none, -1 between samples, else a guess from that time. */
  private ragFrame(rt: number, dt: number): number {
    const n = this.ragN, b = this.ragBuf, p = this.rp;
    const over = (): number => { this.ragN = 0; this.ragEnd = Infinity; this.ragLate.reset(); return -2; };
    if (n === 0) return -2;
    if (rt >= this.ragEnd) return over();
    if (rt < b[0].t) return -2;
    const last = b[n - 1];
    let t0 = -1;
    if (rt >= last.t) {
      if (rt - last.t > RAG_LOST_MS) return over();
      // Late: on along the last motion, still falling (unless the flight is known to be over, when it waits there).
      const f = last.f, prev = n > 1 ? b[n - 2] : null, span = prev ? (last.t - prev.t) / 1000 : 0;
      let vx = 0, vy = 0, vz = 0, g = 0;
      if (prev && span > 0.03 && this.ragEnd === Infinity) {
        vx = (f[0] - prev.f[0]) / span; vy = (f[1] - prev.f[1]) / span; vz = (f[2] - prev.f[2]) / span;
        const sp = Math.hypot(vx, vy, vz);
        if (sp > 30) { vx *= 30 / sp; vy *= 30 / sp; vz *= 30 / sp; }
        g = RAG_G;
      }
      const k = Math.min(rt - last.t, RAG_EXTRAP_MS) / 1000;
      p.x = f[0] + vx * k; p.z = f[2] + vz * k; p.y = f[1] + vy * k - 0.5 * g * k * k;
      this.ragQ.set(f[3], f[4], f[5], f[6]);
      this.ragL.set(f.subarray(7));
      this.ragLate.step(rt, dt, p.x, p.y, p.z, last.t);
      this.ragLate.guess(last.t, f[0], f[1], f[2], vx, vy, vz, g, RAG_EXTRAP_MS);
      t0 = last.t;
    } else {
      let i = n - 2;
      while (i > 0 && b[i].t > rt) i--;
      const a = b[i].f, c = b[i + 1].f, k = clamp((rt - b[i].t) / Math.max(1, b[i + 1].t - b[i].t), 0, 1);
      p.x = a[0] + (c[0] - a[0]) * k; p.y = a[1] + (c[1] - a[1]) * k; p.z = a[2] + (c[2] - a[2]) * k;
      this.ragQ.set(a[3], a[4], a[5], a[6]).slerp(this.ragQ2.set(c[3], c[4], c[5], c[6]), k);
      for (let j = 0; j < this.ragL.length; j++) this.ragL[j] = a[7 + j] + (c[7 + j] - a[7 + j]) * k;
      this.ragLate.step(rt, dt, p.x, p.y, p.z, -1);
    }
    const L = this.ragLate;
    p.x += L.ox; p.y += L.oy; p.z += L.oz;
    p.y = Math.max(p.y, groundAt(p.x, p.z) + 0.1);
    return t0;
  }

  /** This player's fist found them (fight.ts): shown going down here at once; their own frames confirm it a round trip later. */
  predictKnock(now: number): void {
    if (!this.person || this.kind || this.dead || this.paused || this.mode === PlayerMode.Passenger || this.mode === PlayerMode.Swimming) return;
    if (this.knockUntil <= now) this.predicted++;
    this.knockUntil = now + PREDICT_MS;
  }

  /**
   * This player's car has run into them as drawn here (fight.ts, the same rule as Player.update's on their screen):
   * they fly from here at once, by this screen's own sums, instead of a round trip later from wherever the car has got
   * to by then. Their own flight is not drawn over it; once this one lands they are blended to where their frames have them.
   */
  predictCar(v: Vehicle, now: number): boolean {
    const per = this.person, rags = this.game.people.rag;
    if (!per || !per.visible || this.kind || this.dead || this.paused || this.predRag || now < this.hitBlock) return false;
    // (Lying down already, as Player.update has it: a car that reaches her then does not throw her.)
    if (this.mode === PlayerMode.Passenger || this.mode === PlayerMode.Swimming || this.pose === 'down' || rags.flying(per)) return false;
    if (!rags.hitByCar(per, v.vx, v.vz, { always: true, silly: false })) return false;
    this.predRag = true; this.predAt = now; this.hitBlock = now + 1500;
    this.predicted++;
    return true;
  }


  push(s: PlayerState, now: number): void {
    // Unwrap the sender's 16 bit clock with the time that passed here, then keep the smallest lag seen: a frame that
    // was held up on the way is placed where it belongs instead of where it arrived.
    if (this.lastArrive < 0 || now - this.lastArrive > 20000) {
      this.sendT = s.t; this.offset = now - s.t;
    } else {
      const guess = this.sendT + (now - this.lastArrive);
      let t = guess - ((guess - s.t) % 65536 + 65536) % 65536;
      if (guess - t > 32768) t += 65536;
      // Out of order or a duplicate: the newer one is already in.
      if (t <= this.sendT) { this.pushT = -1; return; }
      this.sendT = t;
      // The lag estimate may only creep up, so one fast frame does not make every later one look late for ever.
      this.offset = Math.min(this.offset + 0.02 * (now - this.lastArrive), now - t);
    }
    this.lastArrive = now;
    this.frames++;

    const buf = this.buf, t = this.sendT + this.offset;
    const prev = buf.length ? buf[buf.length - 1] : null;
    if (prev) {
      const d = Math.hypot(s.x - prev.x, s.y - prev.y, s.z - prev.z), dt = Math.max(0.05, (t - prev.t) / 1000);
      const sp = Math.max(Math.hypot(s.vx, s.vz), Math.hypot(prev.vx, prev.vz));
      // Further than their speed explains (a teleport, a respawn): take it at once.
      if (d > 6 + sp * Math.min(dt, 1) * 2) { buf.length = 0; this.jumped = true; }
      else if (t - prev.t > GAP_MS) {
        // They stood still (nothing is sent then) and have set off again: the move starts now, not back then.
        const hold = buf.length >= KEEP ? (buf.shift() as Sample) : blank();
        Object.assign(hold, prev);
        hold.t = t - MOVE_MS; hold.vx = 0; hold.vz = 0;
        buf.push(hold);
      }
    }
    const a = buf.length >= KEEP ? (buf.shift() as Sample) : blank();
    a.t = t; a.x = s.x; a.y = s.y; a.z = s.z; a.yaw = s.yaw; a.vx = s.vx; a.vz = s.vz;
    a.pitch = s.pitch; a.roll = s.roll; a.steer = s.steer;
    a.mode = s.mode; a.pose = s.pose; a.flags = s.flags; a.vehicle = s.vehicle; a.color = s.color; a.damage = s.damage;
    buf.push(a);
    // (A ragdoll tail, if this frame has one, follows at once: pushRag. Without one, a flight has ended here.)
    this.pushT = t;
    if (this.ragN > 0 && this.ragEnd === Infinity) this.ragEnd = t;
    const paused = (s.flags & PlayerFlag.Paused) !== 0;
    if (paused !== this.paused) { this.paused = paused; this.paintTag(); }
    // The horn is a flag in the state frame; each time it goes on is one to be heard.
    const hornOn = (s.flags & PlayerFlag.Horn) !== 0;
    if (hornOn && !this.hornFlag) this.horns++;
    this.hornFlag = hornOn;
    this.seen = true;
  }

  /** Where they are at `now - INTERP_MS`, into this.cur, with what late frames changed blended out (Late). */
  private sample(now: number, dt: number): void {
    const t0 = this.sampleRaw(now), c = this.cur, L = this.late;
    if (this.jumped || c.mode !== this.lastMode) { L.reset(); this.jumped = false; }
    this.lastMode = c.mode;
    L.step(now - INTERP_MS, dt, c.x, c.y, c.z, t0);
    if (t0 >= 0) { const last = this.buf[this.buf.length - 1]; L.guess(t0, last.x, last.y, last.z, last.vx, 0, last.vz, 0, EXTRAP_MS); }
    c.x += L.ox; c.y += L.oy; c.z += L.oz;
  }

  /** The same, as the frames have it: returns the time of the frame carried on from when the next is late, else -1. */
  private sampleRaw(now: number): number {
    const buf = this.buf, c = this.cur, rt = now - INTERP_MS, n = buf.length;
    const last = buf[n - 1];
    if (rt >= last.t) {
      Object.assign(c, last);
      const k = Math.min(rt - last.t, EXTRAP_MS) / 1000;
      c.x += last.vx * k; c.z += last.vz * k;
      return last.t;
    }
    let i = n - 2;
    while (i > 0 && buf[i].t > rt) i--;
    const a = buf[Math.max(i, 0)], b = buf[Math.max(i, 0) + 1] ?? a;
    if (rt <= a.t || b === a) { Object.assign(c, a); return -1; }
    const k = (rt - a.t) / (b.t - a.t);
    // What they are (on foot, in which car) is the earlier frame's until the later one is reached.
    Object.assign(c, k < 0.5 ? a : b);
    // Into or out of a seat in somebody's car: no sliding between the two. A seated passenger's frames are few (where
    // they sit follows from the car), so the earlier one can be far back down the road, and the halfway point between
    // it and where they got out (or were thrown out) is anywhere: through the car, often.
    if ((a.mode === PlayerMode.Passenger) !== (b.mode === PlayerMode.Passenger)) return -1;
    // The same at the wheel: a driver's frames place the car's middle, the next on-foot frame her beside the door. Blended,
    // she glided out sideways through the door with the car's speed (getting out with F slid on other screens).
    if ((a.mode === PlayerMode.Driving) !== (b.mode === PlayerMode.Driving)) return -1;
    c.x = a.x + (b.x - a.x) * k; c.y = a.y + (b.y - a.y) * k; c.z = a.z + (b.z - a.z) * k;
    c.yaw = a.yaw + angleDiff(a.yaw, b.yaw) * k;
    c.vx = a.vx + (b.vx - a.vx) * k; c.vz = a.vz + (b.vz - a.vz) * k;
    c.pitch = a.pitch + (b.pitch - a.pitch) * k; c.roll = a.roll + (b.roll - a.roll) * k;
    c.steer = a.steer + (b.steer - a.steer) * k;
    return -1;
  }

  /** Once a frame: smooth, then put the person or the car and the name tag where they belong. */
  update(now: number, dt: number, eye: THREE.Vector3, night: number): void {
    if (!this.seen || !this.buf.length) return;
    // The people and the cars were drawn earlier in this step, from what the last one left here (game.systems run
    // after them). The tag goes where they were drawn, not where they will be next, or it runs ahead of its owner.
    if (this.placed) this.tag(eye, night);
    this.sample(now, dt);
    if (this.coast) this.coastOn(now, dt);
    const c = this.cur, g = this.game;
    this.x = c.x; this.y = c.y; this.z = c.z; this.h = c.yaw;
    this.mode = c.mode;
    this.rideOf = c.mode === PlayerMode.Passenger ? c.vehicle : 0;
    this.rideSeat = c.mode === PlayerMode.Passenger ? c.color & 0xff : 0;
    this.rideBus = c.mode === PlayerMode.Passenger && c.vehicle === 0 ? (c.color >>> 8) & 0xff : 0;
    this.flags = c.flags;
    this.pose = POSES[c.pose] ?? 'stand';
    const kind = c.mode === PlayerMode.Driving && c.vehicle > 0 ? KINDS[c.vehicle - 1] ?? null : null;
    this.kind = kind;
    this.color = c.color;
    const fwd = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
    this.speed = kind ? fwd : Math.hypot(c.vx, c.vz);
    this.vx = c.vx; this.vz = c.vz;
    this.horn = kind !== null && (c.flags & PlayerFlag.Horn) !== 0;

    if (!this.person) this.person = g.people.spawn(c.x, c.z, c.yaw, this.look ? toStyled(this.look) : lookFor(g, this.id, this.name));
    const per = this.person;
    let top: number;
    if (kind) {
      this.predRag = false; this.knockUntil = 0; this.sx = this.sz = 0;
      // (Another kind, or a whole car where a burnt out one was shown: another car.)
      if (this.car && (this.car.spec.kind !== kind || (this.car.wreck && c.damage < DAMAGE_WRECK))) { this.drop(); }
      if (kind === 'train') {
        // The Budget Line (world/train.ts): its consist is moved to the driver's locomotive; nobody is drawn in the cab.
        trainRemote(this.id, c.x, c.y, c.z, c.yaw, c.pitch, c.roll, fwd);
        this.damage = 0;
        per.visible = false;
        per.x = c.x; per.y = c.y; per.z = c.z; per.h = c.yaw; per.pose = 'sit'; per.speed = 0;
        this.top = SPECS.train.height + 1;
        if (!this.placed) { this.placed = true; this.tag(eye, night); }
        return;
      }
      if (isBoatKind(kind)) {
        // A boat (ent/boat.ts): drawn by the boats, with its wake and spray, and its driver sat on the seat.
        if (!this.car) this.car = g.player.boats.ghost(kind as BoatKind, c.color);
        const boat = this.car as unknown as Boat;
        this.damage = 0;
        g.player.boats.ghostPose(boat, c.x, c.y, c.z, c.yaw, c.pitch, c.roll, dt);
        per.visible = true;
        const sp = boat.seatPos(0, this.seat);
        per.x = sp.x; per.y = sp.y; per.z = sp.z; per.h = c.yaw; per.pose = 'sit'; per.speed = 0; per.bench = true;
        top = SPECS[kind].height + 1.2;
        this.top = top;
        if (!this.placed) { this.placed = true; this.tag(eye, night); }
        return;
      }
      if (!this.car) {
        // (Back in the car they had just got out of: the same one, not a second.)
        const co = this.coast;
        if (co && co.v.spec.kind === kind && Math.abs(co.v.x - c.x) + Math.abs(co.v.z - c.z) < COAST_TWIN) { this.car = co.v; co.v.driver = 'ai'; this.coast = null; }
        else this.car = g.vehicles.ghost(kind, c.color);
      }
      const car = this.car;
      // Stage 3, step 4: as bent as its owner's browser says, which is what makes it steam, smoke and burn here.
      showDamage(car, c.damage);
      this.damage = c.damage;
      if (this.hasDmg) this.showCarDamage(car, g);
      if (!car.wreck) car.color = c.color;
      else car.driver = null;
      // Their Garage (game/looks.ts): the finish goes with their own paint; rims and horn with any car they drive.
      const lk = this.look;
      car.finish = lk && lk.finish > 0 && c.color === lk.paint ? lk.finish : 0;
      car.rims = lk ? lk.rims : 0;
      car.hornKind = lk ? HORN_CHOICES[lk.horn] ?? null : null;
      g.vehicles.ghostPose(car, c.x, c.y, c.z, c.yaw, c.pitch, c.roll, c.steer, fwd,
        (c.flags & PlayerFlag.Braking) !== 0, (c.flags & PlayerFlag.Reversing) !== 0, dt);
      // As with the player's own car: hidden rather than sat inside (the roof of the lowest car is below a cap).
      per.visible = false;
      per.x = c.x; per.y = c.y; per.z = c.z; per.h = c.yaw; per.pose = 'sit'; per.speed = 0;
      top = SPECS[kind].height + 0.3;
    } else {
      if (this.car) this.letGo(now);
      this.damage = 0;
      per.visible = true;
      const rags = g.people.rag, rt = now - INTERP_MS;
      if (this.predRag && this.predicting(per, rt, now, dt)) {
        // Flying (or lying where the flight ended) by this screen's own sums: see predictCar.
        this.x = per.x; this.y = per.y; this.z = per.z;
        this.pose = 'down';
        top = 0.9;
      } else {
        // Where a flight shown here ahead of their frames ended, blended into where they are.
        const f = Math.exp(-dt * 1000 / SETTLE_MS);
        this.sx *= f; this.sz *= f;
        per.x = c.x + this.sx; per.y = c.y; per.z = c.z + this.sz; per.h = c.yaw;
        this.x = per.x; this.z = per.z;
        // Knocked down by this player's fist: down here until their own frames say so (or long enough that they never will).
        if (this.knockUntil > now) {
          if (c.pose === POSE_DOWN) { this.knockUntil = 0; this.confirmed++; } else this.pose = 'down';
        }
        per.pose = this.pose;
        // Flying as a ragdoll on their screen: the same body here, on the same timeline as the rest of them.
        if (this.ragFrame(rt, dt) > -2 && rags.remote(per)) {
          const p = this.rp;
          rags.setRemote(per, p.x, p.y, p.z, this.ragQ, this.ragL, dt, true);
        } else if (rags.flying(per)) rags.drop(per);
        per.bench = (c.flags & PlayerFlag.Bench) !== 0;
        per.speed = this.pose === 'down' ? 0 : this.speed;
        // (A swimmer treads water upright with the feet far below the surface, so the head is where it would be standing.)
        top = this.pose === 'down' ? 0.9 : this.pose === 'sit' ? 1.6 : 1.82 * per.look.height + 0.3;
      }
    }

    this.top = top;
    if (!this.placed) { this.placed = true; this.tag(eye, night); }
  }

  /**
   * The flight from this player's car (predictCar): true while it is this screen's to draw, flying or lying where it
   * landed until their own flight is over on the timeline (or has had time to begin and never did). Then their frames
   * take over from where the body lies, blended (sx, sz).
   */
  private predicting(per: Person, rt: number, now: number, dt: number): boolean {
    const rags = this.game.people.rag;
    // (Their own flight's samples are kept moving along the timeline, not drawn.)
    const theirs = this.ragFrame(rt, dt) > -2;
    if (rags.simulated(per)) return true;
    const since = now - this.predAt;
    const wait = theirs || (this.ragGot < this.predAt && since < PREDICT_RAG_MS);
    if (wait && since < PREDICT_RAG_MS + 4000) { per.pose = 'down'; per.speed = 0; return true; }
    this.predRag = false;
    if (this.ragGot >= this.predAt) this.confirmed++;
    const c = this.cur, ex = per.x - c.x, ez = per.z - c.z;
    if (Math.abs(ex) + Math.abs(ez) < 10) { this.sx = ex; this.sz = ez; }
    return false;
  }

  private readonly seat = new THREE.Vector3();
  /** Take down whatever this player's ghost vehicle is (a car, or a boat). */
  /** Out of the car (on foot now): a boat goes at once; a car rolls on by itself until the town's copy arrives. */
  private letGo(now: number): void {
    const v = this.car;
    if (!v || isBoatKind(v.spec.kind)) { this.drop(); return; }
    this.endCoast();
    this.coast = { v, at: now, sp: v.vx * Math.sin(v.h) + v.vz * Math.cos(v.h) };
    v.driver = null;
    this.car = null;
    Remote.coasts.begun++;
  }

  private coastOn(now: number, dt: number): void {
    const co = this.coast, g = this.game;
    if (!co) return;
    const v = co.v;
    if (now - co.at > COAST_MS) { this.endCoast(); return; }
    // The town's copy has arrived (a shared car on a guest's screen, the host's own standing of it on the host's).
    for (const o of g.vehicles.list) {
      if (o.spec.kind === v.spec.kind && !o.removed && Math.abs(o.x - v.x) + Math.abs(o.z - v.z) < COAST_TWIN) {
        Remote.coasts.twinned++; this.endCoast(); return;
      }
    }
    const d = COAST_DECEL * dt;
    co.sp = co.sp > d ? co.sp - d : co.sp < -d ? co.sp + d : 0;
    const x = v.x + Math.sin(v.h) * co.sp * dt, z = v.z + Math.cos(v.h) * co.sp * dt;
    // (On the ground under it, not at the height it had where they got out.)
    const y = co.sp !== 0 ? groundAt(x, z) : v.y;
    g.vehicles.ghostPose(v, x, y, z, v.h, v.pitch, v.roll, 0, co.sp, co.sp !== 0, false, dt);
  }

  /** Stop showing the car they got out of (the town's copy has it, or it is about to stand where this one is). */
  endCoast(): void {
    const co = this.coast;
    if (!co) return;
    this.coast = null;
    this.game.vehicles.unghost(co.v);
  }

  /** The car they got out of, if it is of this kind and about here, is the one being stood now (cars.ts, the host). */
  endCoastNear(kind: VehicleKind, x: number, z: number): void {
    const co = this.coast;
    if (co && co.v.spec.kind === kind && Math.abs(co.v.x - x) + Math.abs(co.v.z - z) < COAST_TWIN * 2) { Remote.coasts.twinned++; this.endCoast(); }
  }

  private drop(): void {
    const v = this.car, g = this.game;
    if (!v) return;
    if (isBoatKind(v.spec.kind)) g.player.boats.unghost(v as never); else g.vehicles.unghost(v);
    this.car = null;
  }

  /** The tag keeps about the same size on screen until it is far off, then shrinks and fades. */
  private tag(eye: THREE.Vector3, night: number): void {
    const lab = this.label, top = this.top, d = Math.hypot(this.x - eye.x, this.y + top - eye.y, this.z - eye.z);
    const fade = clamp((LABEL_FAR - d) / (LABEL_FAR - LABEL_NEAR), 0, 1);
    this.labelShown = lab.visible = fade > 0.01 && d > 1.2;
    if (lab.visible) {
      const hgt = clamp(d * 0.04, 0.16, 1.25);
      lab.scale.set(hgt * this.tagAspect, hgt, 1);
      lab.position.set(this.x, this.y + top + hgt * 0.5, this.z);
      const mat = lab.material as THREE.SpriteMaterial;
      mat.opacity = fade;
      // Bone paper at full strength glares under the night exposure and the bloom until the type cannot be read.
      mat.color.setScalar(1 - 0.62 * night);
    }
    // The spoken line sits on top of the name for a few seconds.
    const sl = this.sayLabel, age = performance.now() - this.saidAt;
    this.sayShown = sl.visible = this.said !== '' && age < SAY_MS && fade > 0.01 && d > 1.2;
    if (this.said !== '' && age >= SAY_MS) this.said = '';
    if (sl.visible) {
      const hgt = clamp(d * 0.04, 0.16, 1.25);
      sl.scale.set(hgt * this.sayAspect, hgt, 1);
      sl.position.set(this.x, this.y + top + hgt * 1.6, this.z);
      const m = sl.material as THREE.SpriteMaterial;
      m.opacity = fade * clamp((SAY_MS - age) / SAY_FADE_MS, 0, 1);
      m.color.setScalar(1 - 0.62 * night);
    }
  }

  /** They left: take everything out of the scene. */
  dispose(): void {
    const g = this.game;
    if (this.person) { g.people.remove(this.person); this.person = null; }
    if (this.car) { this.drop(); }
    this.endCoast();
    g.scene.remove(this.label);
    g.scene.remove(this.sayLabel);
    this.sayTex?.dispose();
    (this.sayLabel.material as THREE.SpriteMaterial).dispose();
    this.tagTex.dispose();
    (this.label.material as THREE.SpriteMaterial).dispose();
    this.buf.length = 0;
    this.seen = false; this.placed = false;
  }
}
