"""Aggregate the session 7-4 runs. Run from the repository root."""
from collections import Counter, defaultdict
import csv, json, sys
from pathlib import Path

root, probe, auto_path = map(Path, sys.argv[1:4])
out = Path('docs/qa/data/codex-review-7-4.csv')
jobs = {j['id']: j for j in json.load(open('data/jobs.json'))['jobs']}
tiers = {e['id']: e['tier'] for e in json.load(open('data/defs/employers.json'))['list']}
def read(path):
    return list(map(json.loads, path.open()))
def compact(x):
    return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def hourly(j):
    return j in jobs and jobs[j]['pay_model']=='hourly'
def regular(j):
    return j in jobs and jobs[j]['employment']=='regular'
def summarize(x):
    history=x['jobs']
    ids=[j['job'] for j in history]
    last=ids[-1] if ids else ''
    transitions=[b for a,b in zip(ids,ids[1:]) if hourly(a)]
    debt=x['audit']['debt']
    worst=max(debt,key=lambda r:r['days'],default={})
    band=x['ageBands']['25-29']
    return dict(bot=x['bot'],seed=x['seed'],target=x['targetJob'],status=x['status'],age=x['finalAgeYears'],turn=x['finalTurn'],
        first=ids[0] if ids else '',last=last,first_hourly=int(bool(ids) and hourly(ids[0])),last_hourly=int(hourly(last)),
        ever_hourly=int(any(map(hourly,ids))),ever_regular=int(any(map(regular,ids))),
        bridge_events=x['eventCounts'].get('evt_hourly_bridge',0),
        bridge_hires=sum(j['route']=='bridge' for j in history),hourly_to_regular=int(any(map(regular,transitions))),
        hire_after_hourly=int(any(regular(b['job']) and hourly(a['job']) and b['route']=='open_recruit' for a,b in zip(history,history[1:]))),
        single_hourly=int(len(ids)==1 and hourly(last)),
        rehab_relapse_year=int(any(t['days']>=365 and any(e[2]=='money_rehab' and e[3]=='start' and e[1]+1==t['start']['turn'] for e in x['audit']['events']) for t in debt)),
        negative_year_at_end=int(any(t['days']>=365 and t['end']['turn']==x['finalTurn'] for t in debt)),
        negative_runs=len(debt),max_negative_days=worst.get('days',0),min_cash=x['cashMin'],end_cash=x['finalMoney']['cash'],
        debt_events=x['eventCounts'].get('evt_money_debt',0),max_overdue_months=max((r['end']['months'] or 0 for r in debt),default=0),
        age25_days=band['all'],other_main=band['job'],short_main=band['shortMain'],side_only=band['partTimeOnly'],
        first_negative=compact(debt[0]['start'] if debt else None),longest_negative=compact(worst),
        issues=compact(x['issues']),starts=compact(x['starts']),history=compact(history),income=compact(x['income']),
        hash=x['stateHash'])
main=sorted(read(root/'main.jsonl'),key=lambda x:x['seed'])
targets=[x for k in jobs if jobs[k]["family"]!="transition" for x in sorted(read(root/(k+'.jsonl')),key=lambda x:x['seed'])]
assert [x['seed'] for x in main]==list(range(1,601))
assert all(x['status']=='age_limit' for x in main+targets)
rows=list(map(summarize,main+targets))
with out.open('w',newline='') as f:
    w=csv.DictWriter(f,fieldnames=rows[0],lineterminator='\n')
    w.writeheader()
    w.writerows(rows)
for bot in ['random','career','social','stable','wanderer','passive','all']:
    group=[r for r in rows[:600] if bot=='all' or r['bot']==bot]
    def total(k): return sum(x[k] for x in group)
    def n(k,v=0): return sum(x[k]>v for x in group)
    print(bot,*[total(k) for k in ('first_hourly','ever_hourly','ever_regular','last_hourly')],n('bridge_events'),n('bridge_hires'),total('hourly_to_regular'),total('hire_after_hourly'),
          n('negative_runs'),n('debt_events'),n('max_negative_days',364),n('max_negative_days',3651),sum(x['end_cash']<-.1 for x in group),
          *[round(100*total(k)/total('age25_days'),1) for k in ['other_main','short_main','side_only']])
print('one job, immediate relapse year, negative year at end',*[sum(x[k] for x in rows[:600]) for k in ['single_hourly','rehab_relapse_year','negative_year_at_end']])
print('issues',Counter(k for x in main for k in x['issues']),sum(len(x['issues']) for x in main))
print('counts',Counter(k for x in main for k,v in x['issues'].items() for _ in range(v['count']) if k!='negative_cash'))
print('negative observations',sum(x['issues'].get('negative_cash',{}).get('count',0) for x in main))
print('worst',min((r['min_cash'],r['seed']) for r in rows[:600]))
print('long without event',sum(r['max_negative_days']>=365 and not r['debt_events'] for r in rows[:600]))
print('injury/burnout',sum(x['counts'].get('hourly_injury',0) for x in main),sum(x['eventCounts'].get('evt_work_burnout',0) for x in main))
p=[r for r in read(probe) if r['bot']!='auto']
auto=Counter()
extra=read(auto_path)
assert [r['seed'] for r in extra]==list(range(1,101))
with out.with_name(out.stem+'-probe.csv').open('w',newline='') as f:
    w=csv.writer(f,lineterminator='\n')
    w.writerow(['bot','seed','search','starts','checks','choices','actions','last','days'])
    for r in p:
        if not r['search']:
            assert r['hash']==main[r['seed']-1]['stateHash']
        w.writerow([r['bot'],r['seed'],int(r['search']),*[compact(r[k]) for k in ('starts','checks','choices','actions')],r['last'],''])
    for r in extra:
        auto.update(r['days'])
        w.writerow(['auto',r['seed'],'',compact(r['starts']),'','','','',compact(r['days'])])
print('auto',auto)
for bot in ['social','random']:
    for search in [False,True]:
        group=[r for r in p if r['bot']==bot and r['search']==search]
        assert len(group)==20 and all(r['status']=='age_limit' for r in group)
        gates=[r['checks'][0] for r in group if r['checks']]
        print(bot,search,'last hourly,applicants,accepts,checks,fail',sum(hourly(r['last']) for r in group),
              *[sum(any(a[2]==t and a[4] for a in r['actions']) for r in group) for t in ('jobs.apply','jobs.accept')],
              len(gates),sum(bool(g['blocked']) for g in gates),Counter(k['stat'] if 'stat' in k else k['key'] for g in gates for k in g['blocked']))
        if not search:
            print('choices',Counter(c['choice'] for r in group for c in r['choices'] if c['id']=='evt_hourly_bridge'))
pay=defaultdict(list)
for x in main+targets:
    for age,turn,j,e,rank,model,v in x['audit']['pay']:
        pay[j,tiers.get(e,''),rank or '',model].append(v)
with out.with_name(out.stem+'-pay.csv').open('w',newline='') as f:
    w=csv.writer(f,lineterminator='\n')
    w.writerow(['job','tier','rank','model','snapshots','p10','p50','p90'])
    for key,vs in sorted(pay.items()):
        w.writerow([*key,len(vs),*[sorted(vs)[round(q*(len(vs)-1))] for q in (.1,.5,.9)]])
for k,j in jobs.items():
    sample=[x for x in targets if x['targetJob']==k]
    assert [x['seed'] for x in sample]==([] if j['family']=='transition' else list(range(613,633)))
    hit=sum(any(s['job']==k for s in x['starts']) for x in sample)
    print('|',j['name'],'|',hit if sample else '대상 외','|',round(100*auto[k]/(auto.total()-auto['none']),2),'|')
