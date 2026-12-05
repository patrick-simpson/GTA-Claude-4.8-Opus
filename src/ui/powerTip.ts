// The power tip (owner, Dec 5 2026: "Suggest changing power settings if a Windows laptop is plugged in and it's not on
// high performance").
//
// A web page cannot read the Windows power mode. What it can see: that it runs on Windows (the user agent), that a
// battery says it is charging (navigator.getBattery, Chromium only; a desktop also reports "charging", so the words
// say "if this is a laptop"), and how fast the game runs. So: on Windows, not a phone, plugged in, and the game slow for
// most of a minute of play (the smoothed frame rate under SLOW_FPS for SLOW_S of the checks), show ONE notice saying
// where the setting is. Once per browser, ever (localStorage `pc.powertip`), never during the first half minute, never
// in kid mode's way (it is only words), never when the tab is hidden.

import type { Game } from '../core/game';

const KEY = 'pc.powertip';
const SLOW_FPS = 40;
/** Seconds of slow checks (one check a second) before the tip, and the least seconds of play first. */
const SLOW_S = 40, WARM_S = 30;

interface BatteryLike { charging: boolean; level: number }

let started = false;

export function startPowerTip(game: Game): void {
  if (started) return;
  started = true;
  try { if (localStorage.getItem(KEY)) return; } catch { return; }
  const ua = navigator.userAgent;
  if (!/Windows/i.test(ua) || /Mobile|Android|iPhone|iPad/i.test(ua)) return;
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
  if (typeof nav.getBattery !== 'function') return;
  let battery: BatteryLike | null = null;
  nav.getBattery().then((b) => { battery = b; }).catch(() => { /* no battery API: no tip */ });

  let played = 0, slow = 0;
  const timer = setInterval(() => {
    if (document.hidden || game.state !== 'play' || game.frozen) return;
    played++;
    if (played < WARM_S || !battery || !battery.charging) return;
    if (game.fps < SLOW_FPS) slow++;
    if (slow < SLOW_S) return;
    clearInterval(timer);
    try { localStorage.setItem(KEY, String(Date.now())); } catch { /* fine */ }
    game.hud.toast('Running slow while plugged in? If this is a Windows laptop it may be saving power: open Settings > System > Power & battery and set Power mode to "Best performance". Some laptops also have a performance switch in their own app.', 14);
  }, 1000);
}
