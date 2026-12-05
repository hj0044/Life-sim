import { createGame } from '../src/engine/game.js';
import { data } from '../src/data/bundle.js';

export { data };
export function makeGame(seed = 12345) {
  const game = createGame({ data });
  game.newGame({ seed });
  return game;
}
