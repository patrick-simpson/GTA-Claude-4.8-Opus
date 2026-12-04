// The casino games pack. casinoFloor.ts calls registerCasinoGames(this) once; later units add theirs here.
import type { CasinoFloor } from '../casinoFloor';
import { slotsGame } from './slots';
import { blackjackGame } from './blackjack';
import { videoPokerGame } from './videoPoker';

export function registerCasinoGames(floor: CasinoFloor): void {
  floor.register(slotsGame);
  floor.register(blackjackGame);
  floor.register(videoPokerGame);
}
