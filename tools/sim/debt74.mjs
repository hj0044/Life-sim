// Capture state immediately before a debt choice and after the bot resolves it.
import {simulate} from './simulation.mjs';
for (const [bot,seed] of [['social',3],['social',9],['random',7]]) {
  let watch=false;
  function record(game,stage) {
    const {turn,time,money}=game.state;
    const {rating,months,offered,rehab}=money.debt;
    console.log(JSON.stringify({bot,seed,turn,age:time.age,stage,cash:game.select('economy.person').cash,
      credit:money.loans.credit,rating,months,offered,rehab}));
  }
  const r=simulate({bot,seed,onChoice(game,uid,choice) {
    if(game.select('events.pending').find(e=>e.uid===uid).id!=='evt_money_debt') return;
    record(game,choice);
    watch=true;
  },probe(game) {
    if(watch) record(game,'after');
    watch=false;
    if(seed===9 && [554,607].includes(game.state.turn)) record(game,'flow');
  }});
  if(r.error) throw Error(r.error.stack);
}
