// Use default new games, with no bot, target, preset or focus overrides.
import {createGame} from '../../src/engine/game.js';
import {data} from './simulation.mjs';
const day = d => Date.UTC(d.year,d.month-1,d.day)/86400000;
for(let seed=1;seed<=100;seed++) {
  const game=createGame({data});
  game.newGame({seed});
  const days={}, starts=[];
  let previous;
  while(game.state.time.age<65) {
    const {jobs,time,turn}=game.state;
    if(turn>15000) throw Error('Turn cap '+seed);
    const job=jobs.job?.job ?? 'none';
    if(job!==previous && job!=='none') starts.push([time.age,turn,job]);
    previous=job;
    const before=day(time.date),age=time.age;
    game.nextTurn({auto:true});
    if(age>=25) days[job]=(days[job]??0)+day(game.state.time.date)-before;
  }
  console.log(JSON.stringify({seed,starts,days}));
}
