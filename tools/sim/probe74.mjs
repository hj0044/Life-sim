// Same starts as the six-bot run. Only the optional search arm takes extra UI actions.
import {data, simulate} from './simulation.mjs';
import {entryGate} from '../../src/engine/jobs/seek.js';
const jobs = new Map(data.jobs.jobs.map(j => [j.id,j]));
const print = row => console.log(JSON.stringify(row));
for (let i=0; i<Number(process.argv[2] ?? 20); i++) {
  for (const bot of ['social','random']) for (const search of [false,true]) {
    const seed = 6*i+(bot==='social'?3:1);
    const checks=[], choices=[], actions=[];
    let checked;
    const run=simulate({seed,bot,onChoice(game,uid,choice) {
      const e=game.select('events.pending').find(x=>x.uid===uid);
      if (!['evt_money_debt','evt_hourly_bridge'].includes(e.id)) return;
      const {time,turn,money}=game.state;
      choices.push({age:time.age,turn,id:e.id,options:game.select('events.choices',uid).filter(c=>c.available).map(c=>c.id),
        choice,cash:game.select('economy.person').cash,months:money.debt?.months,rating:money.debt?.rating});
    },probe(game) {
      const {jobs:J,part_time,time,turn} = game.state;
      const main=part_time.jobs.find(j=>j.main);
      if (!main) return;
      if (main.months>=12 && checked!==main) {
        checked=main;
        const def=jobs.get(main.job).bridges.regular;
        const gate=entryGate(game.state,game.ctx,{...def,rank:null,route:'bridge'});
        checks.push({age:time.age,turn,job:main.job,offered:!!main.offered,blocked:gate.reasons.filter(r=>!def.waive?.includes(r.key))});
      }
      if(!search || game.select('events.pending').length || J.seek.pending || !game.select('jobs.seekStatus').ok) return;
      const open=p=>jobs.get(p.job)?.employment==='regular' && p.route==='open_recruit';
      const offer=game.select('jobs.seek').offers.find(o=>open(o.posting));
      const posting=offer?.posting ?? game.select('jobs.postings').find(p=>p.ok && open(p));
      if(!posting) return;
      const action=offer?'jobs.accept':'jobs.apply';
      const response=game.dispatch(action,{id:posting.id});
      actions.push([time.age,turn,action,posting.job,response?.ok]);
    }});
    print({bot,seed,search,status:run.status,error:run.error,hash:run.stateHash,checks,choices,actions,starts:run.starts,last:run.finalJob?.id});
  }
}
