#!/usr/bin/env python3
"""Export per-playthrough CSV and write the cohort tables to stdout."""
import argparse
from collections import Counter
from datetime import date
import csv
import json
import math
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parents[2]
BOTS = {'random': '랜덤', 'career': '커리어', 'social': '연애·관계', 'stable': '안정',
        'wanderer': '방랑', 'passive': '무기력', 'extreme': '극단'}
JOBS = {j['id']: j for j in json.loads((ROOT / 'data/jobs.json').read_text())['jobs']}
LADDERS = json.loads((ROOT / 'data/defs/ladders.json').read_text())['ladders']
EVENTS = {e['id']: e for p in (ROOT / 'data/events').glob('*.json')
          for e in json.loads(p.read_text())['events']}


def income(run, kind):
    return round(sum(entry.get(kind, 0) for entry in run.get('income', {}).values()), 2)


def avg(values, digits=1):
    values = list(values)
    return f'{mean(values):,.{digits}f}' if values else '—'


def med(values, digits=1):
    values = list(values)
    return f'{median(values):,.{digits}f}' if values else '—'


def quantile(values, q):
    values = sorted(values)
    if not values:
        return '—'
    i = (len(values) - 1) * q
    start = int(i)
    return f'{values[start] + (values[math.ceil(i)] - values[start]) * (i - start):,.0f}'


def pct(n, d):
    return f'{100 * n / d:.1f}%' if d else '—'


def corr(xs, ys):
    if len(xs) < 2:
        return '—'
    xmean, ymean = mean(xs), mean(ys)
    numer = sum((x - xmean) * (y - ymean) for x, y in zip(xs, ys))
    denom = math.sqrt(sum((x - xmean)**2 for x in xs) * sum((y - ymean)**2 for y in ys))
    return f'{numer / denom:+.3f}' if denom else '—'


def ref(run, loc):
    suffix = f' · {loc["age"]}세 T{loc["turn"]}' if loc else ''
    return f'{BOTS[run["bot"]]} #{run["seed"]}{suffix}'


def rank_name(job, rank):
    if job not in JOBS:
        return '미취업'
    return next((r['name'] for r in LADDERS[JOBS[job]['ladder']]['ranks'] if r['id'] == rank), rank)


def table(headers, rows):
    print('| ' + ' | '.join(headers) + ' |')
    print('| ' + ' | '.join(['---'] * len(headers)) + ' |')
    for row in rows:
        print('| ' + ' | '.join(map(str, row)) + ' |')
    print()


def csv_row(run):
    origin = run.get('origin', {})
    first = next(iter(run.get('starts', [])), {})
    final = (run.get('jobs') or [{}])[-1]
    retire = next((x for x in run.get('exits', []) if x['reason'] == 'retire'), {})
    return {
        'bot': run['bot'], 'seed': run['seed'], 'target_job': run.get('targetJob'), 'run_status': run['status'],
        'observed_age': run.get('finalAgeYears', round(run['finalAge']) if run.get('finalAge') is not None else None), 'lifespan': run.get('lifespan'), 'turns': run.get('finalTurn'),
        'duration_ms': round(run.get('ms', 0), 2), 'worker_rss_mib': round(run.get('rssMiB', 0), 2),
        'name': origin.get('name'), 'sex': origin.get('sex'), 'birth_city': origin.get('city'),
        'birth_family_type': origin.get('familyType'), 'birth_wealth': origin.get('wealth'), 'birth_decile': origin.get('decile'),
        'talent_mean': round(mean(origin['talents'].values()), 2) if origin.get('talents') else None,
        'preset': run.get('preset'), 'university_tier': run.get('education', {}).get('tier'),
        'education_decision': run.get('education', {}).get('decision'),
        'undergrad_grad_year': run.get('education', {}).get('graduated'),
        'undergrad_track': run.get('education', {}).get('track'), 'grad_track': (run.get('education', {}).get('grad') or {}).get('track'),
        'license': run.get('education', {}).get('license'),
        'first_job_age': first.get('age'), 'first_job_turn': first.get('turn'), 'first_job': first.get('job'),
        'final_job': final.get('job'), 'final_rank': final.get('rank'), 'peak_pay_manwon': run.get('peakPay'),
        'job_spells': len(run.get('jobs', [])), 'job_changes': run.get('changes'), 'direct_moves': run.get('directMoves'),
        'tenure_days': run.get('tenureDays'), 'unemployed_days': run.get('unemployedDays'), 'first_seek_days': run.get('seekDays'),
        'retire_age': retire.get('age'), 'retire_turn': retire.get('turn'), 'ever_dated': 'dated' in run, 'ever_married': 'married' in run,
        'first_marriage': run.get('married'), 'gross_pay_manwon': income(run, 'gross'), 'net_pay_manwon': income(run, 'salary'),
        'part_time_income_manwon': income(run, 'part_time'), 'benefits_manwon': income(run, 'unemployment'),
        'severance_manwon': income(run, 'severance'), 'final_net_worth_manwon': run.get('finalMoney', {}).get('net_worth'),
        'min_cash_manwon': run.get('cashMin'), 'independence_age': run.get('independence'),
        'first_own_age': run.get('firstOwn'), 'first_credit_age': run.get('creditAge'), 'paid_rent_first': run.get('paidRent'),
        'jobs': run.get('jobs'), 'job_starts': run.get('starts'), 'job_exits': run.get('exits'),
        'income_by_source': run.get('income'), 'bank_rank_attainment': run.get('banks'),
        'focus_slot_counts': run.get('focusCounts'), 'age_band_days': run.get('ageBands'), 'age_samples': run.get('ageSamples'),
        'onboarding_colleagues': run.get('colleagues'), 'former_colleagues_1y': run.get('formerCoworkers'),
        'event_counts': run.get('eventCounts'), 'log_type_counts': run.get('counts'), 'job_event_examples': run.get('jobEvents'),
        'evaluation_counts': run.get('evals'), 'turn_density': run.get('density'), 'issue_occurrences': run.get('issues'),
        'save_test': run.get('saveTest'), 'state_sha256': run.get('stateHash'), 'timeline_sha256': run.get('traceHash'),
        'failure': run.get('error'),
    }


def write_csv(path, runs):
    rows = [csv_row(run) for run in runs]
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys(), lineterminator='\n')
        writer.writeheader()
        for row in rows:
            writer.writerow({key: json.dumps(value, ensure_ascii=False, separators=(',', ':'))
                             if isinstance(value, (dict, list)) else value for key, value in row.items()})


def cohort_tables(main, extra, bank):
    print('## 통계\n')
    print('금액은 2027년 고정 만 원. 소득은 0~85세까지 `income_earned.salary`의 세전·실수령 합계다. '
          '알바·퇴직금·실업급여·자산 수익은 별도다. 근속은 재직일 ÷ 고용 건수, 직장 변경은 첫 입사를 뺀 입직 횟수이며 실직 후 재입사도 포함한다. '
          '실업은 첫 일자리 이후 `unemployed`로 분류된 기간이다. 결혼·연애는 관계 플래그를 한 번이라도 얻은 판의 비율이다.\n')
    rows = []
    for bot in BOTS:
        s = [x for x in (extra if bot == 'extreme' else main) if x['bot'] == bot]
        if not s:
            continue
        n = len(s)
        completed = [x for x in s if x['status'] == 'age_limit']
        spells = sum(len(x['jobs']) for x in completed)
        firsts = [x['starts'][0]['age'] for x in completed if x['starts']]
        gross = [income(x, 'gross') for x in completed]
        net = [income(x, 'salary') for x in completed]
        rows.append([BOTS[bot], f'{len(completed)}/{n}', med(firsts), med(gross, 0), med(net, 0), avg(gross, 0),
                     f'{sum(x["tenureDays"] for x in completed) / 365.2425 / spells:.1f}' if spells else '—',
                     avg(x['changes'] for x in completed), avg(x['directMoves'] for x in completed),
                     avg(x['unemployedDays'] / 365.2425 for x in completed), pct(sum('dated' in x for x in completed), len(completed)),
                     pct(sum('married' in x for x in completed), len(completed))])
    table(['봇', '완주/판', '초직 중앙 나이', '세전 중앙', '실수령 중앙', '세전 평균', '근속 년/건', '직장 변경', '공백 없는 변경', '실업 년', '연애', '결혼'], rows)

    rows = []
    for bot in BOTS:
        s = [x for x in (extra if bot == 'extreme' else main) if x['bot'] == bot and x['status'] == 'age_limit']
        if not s:
            continue
        final = Counter((last.get('job'), last.get('rank')) for x in s for last in [(x.get('jobs') or [{}])[-1]])
        rows.append([BOTS[bot], ', '.join(
            f'{JOBS[j]["name"]} {rank_name(j, r)} {n}' if j else f'미취업 {n}'
            for (j, r), n in sorted(final.items(), key=lambda p: (-p[1], str(p[0]))))])
    table(['봇', '마지막으로 보유한 직업·직급 (명)'], rows)

    cohorts = [x for x in main if x['status'] == 'age_limit']
    if not cohorts:
        print('관찰 나이에 도달한 기본 표본이 없다.')
        return
    rows = []
    for j, definition in JOBS.items():
        workers = [x for x in cohorts if any(job['job'] == j for job in x['jobs'])]
        gross = [x['income'].get(j, {}).get('gross', 0) for x in workers]
        net = [x['income'].get(j, {}).get('salary', 0) for x in workers]
        rows.append([definition['name'], len(workers), sum(y['job'] == j for x in workers for y in x['jobs']),
                     med(gross, 0), quantile(gross, 0.1), quantile(gross, 0.9), avg(gross, 0), med(net, 0)])
    print('직업별 금액은 해당 직업에서 받은 누적 급여다. 여러 직업을 경험한 사람은 여러 행에 포함된다.\n')
    table(['직업', '인원', '입직 건수', '세전 중앙', '세전 P10', '세전 P90', '세전 평균', '실수령 중앙'], rows)

    base_banks = [x for x in cohorts if x['banks']]
    focus_banks = [x for x in bank if x['status'] == 'age_limit' and x['banks']]
    print(f'은행원 입행은 기본 {len(base_banks)}/{len(cohorts)}판, 은행 공고만 지원한 별도 표본은 '
          f'{len(focus_banks)}/{len(bank)}판이었다. 두 표본은 합산하지 않았다. 직급 도달은 한 사람당 처음 한 번만 센다.\n')
    rows = []
    for rank in LADDERS['bank']['ranks']:
        i = rank['id']
        reached = [(x, x['banks'][i]) for x in focus_banks if i in x['banks']]
        normal = [(x, x['banks'][i]) for x in base_banks if i in x['banks']]
        examples = normal[:1] + reached[:1]
        rows.append([rank['name'], len(normal), len(reached),
                     med(t['ageExact'] for x, t in normal), med(t['ageExact'] for x, t in reached),
                     ' / '.join(ref(x, t) for x, t in examples) or '—'])
    table(['은행 직급', '기본 도달', '표적 도달', '기본 중앙 나이', '표적 중앙 나이', '첫 도달 예'], rows)

    rows = []
    for band in ['18-24', '25-29', '30-39', '40-49', '50-59', '60-69', '70+']:
        totals = Counter()
        for x in cohorts:
            totals.update(x['ageBands'].get(band, {}))
        rows.append([band, pct(totals['job'], totals['all']), pct(totals['job'] + totals['partTimeOnly'], totals['all']),
                     pct(totals['seeking'], totals['all']),
                     pct(totals['seeking'], totals['seeking'] + totals['job'])])
    table(['만 나이', '본업', '본업 또는 단기 알바', '구직 상태/전체', '구직/(본업+구직)'], rows)
    print('연령 표는 턴 시작 상태를 기간 일수로 가중했다. 학업·병역은 본업과 병존하는 경우도 포함된다. '
          '구직 상태는 실제 경제활동인구 조사 요건과 다르므로 마지막 열은 게임 내 대리지표다. '
          '생일에서 나뉜 근사 나이의 경계에는 최대 한 턴의 오차가 있을 수 있다.\n')

    tenure = sum(len(x['starts']) for x in cohorts)
    regular = sum(JOBS[y['job']]['employment'] == 'regular' for x in cohorts for y in x['starts'])
    self_counts = sum(JOBS[y['job']]['employment'] == 'self' for x in cohorts for y in x['starts'])
    workers = [x for x in cohorts if x['starts']]
    retire = [(x, y) for x in cohorts for y in x['exits'] if y['reason'] == 'retire']
    print(f'- 최초 본업 중앙 {med(x["starts"][0]["age"] for x in workers)}세. '
          f'시스템 정년 퇴직 {len(retire)}건의 중앙 {med(y["age"] for _, y in retire)}세. '
          f'정규직 {regular}/{tenure}({pct(regular, tenure)}), 자영업 태그 {self_counts}/{tenure}({pct(self_counts, tenure)})는 **입직 건 기준**이다.')
    grad_delays = []
    for x in workers:
        year = x['education'].get('graduated')
        if year is not None:
            days = (date(**x['starts'][0]['date']) - date(year, 3, 1)).days
            if days >= 0:
                grad_delays.append(days)
    print(f'- 학부 졸업 이후 최초 본업까지 평균 {avg(d / 30.437 for d in grad_delays)}개월, '
          f'중앙 {med(d / 30.437 for d in grad_delays)}개월(학년 경계 3월 1일 기준 {len(grad_delays)}판, 대학원·복무 포함).')
    print(f'- 최고 연봉 1억 원 이상 경험 {sum(x["peakPay"] >= 10000 for x in cohorts)}/{len(cohorts)}판. '
          f'본업 퇴직 사유 {dict(Counter(y["reason"] for x in cohorts for y in x["exits"]).most_common())}.')
    tal = [mean(x['origin']['talents'].values()) for x in cohorts]
    birth = [x['origin']['decile'] for x in cohorts]
    gross = [income(x, 'gross') for x in cohorts]
    log_gross = [math.log1p(y) for y in gross]
    print(f'- 출생 소득분위 ↔ 세전 누적 급여 상관 r={corr(birth, gross)}, log(1+급여) r={corr(birth, log_gross)}. '
          f'재능 12종 평균 ↔ 세전 누적 급여 r={corr(tal, gross)}, log(1+급여) r={corr(tal, log_gross)}.')
    reg = [any(JOBS[y['job']]['employment'] == 'regular' for y in x['starts']) for x in cohorts]
    print(f'- 정규직 경험과의 상관은 출생 소득분위 r={corr(birth, reg)}, 재능 평균 r={corr(tal, reg)}. '
          '성향과 재능 배분 방식이 섞인 관찰 상관이며 인과효과로 읽을 수 없다.')
    print(f'- 독립 {sum(x["independence"] is not None for x in cohorts)}판, 자가 취득 {sum(x["firstOwn"] is not None for x in cohorts)}판, '
          f'월세 지출 확인 {sum("paidRent" in x for x in cohorts)}판, 실업급여 수령 {sum(income(x,"unemployment") > 0 for x in cohorts)}판, '
          f'부족분 신용대출 {sum(x["creditAge"] is not None for x in cohorts)}판. '
          f'현금 장부가 한 번이라도 -0.1만 원 아래로 내려간 판 {sum(x["cashMin"] < -0.1 for x in cohorts)}판, '
          f'-100만 원 미만 {sum(x["cashMin"] < -100 for x in cohorts)}판.')
    colleagues = [c for x in cohorts for c in x['colleagues'] if JOBS[c['job']]['ladder'] not in ('gig', 'media', 'self_employed', 'athlete')]
    former = [c for x in cohorts for c in x.get('formerCoworkers', [])]
    people30 = [x['ageSamples']['30']['displayed'] for x in cohorts if '30' in x.get('ageSamples', {})]
    if people30:
        print(f'- 30세 사람 탭 라벨 인원 평균 {avg(people30)}, 중앙 {med(people30)}, 범위 {min(people30)}~{max(people30)}명.')
    print(f'- 일반 직장 입직 {len(colleagues)}건에서 동료·상사 수 {dict(sorted(Counter(len(c["people"]) for c in colleagues).items()))}. '
          f'떠난 직장 동료 1년 추적 {len(former)}명 중 무접촉 일수 0인 경우 {sum(c.get("noContact") == 0 for c in former)}건, '
          f'친밀도가 같거나 증가한 경우 {sum(c.get("after", -1) >= c["intimacy"] for c in former)}건.')
    print()

    rows = []
    for name in ['adult', 'job_started', 'job_promoted', 'job_ended', 'job_transfer']:
        c = Counter()
        for x in cohorts:
            c.update(x['density'].get(name, {}))
        rows.append([name, c['n'], f'{c["days"] / c["n"]:.1f}' if c['n'] else '—', pct(c['daily'], c['n']),
                     f'{c["nextDays"] / c["nextN"]:.1f}' if c['nextN'] else '—', pct(c['nextDaily'], c['nextN'])])
    table(['턴 분류', '건수', '이벤트 기록 턴 일수', '하루 턴', '다음 턴 일수', '다음 하루 턴'], rows)
    print('밀도는 사건을 포함해 처리한 턴 묶음의 평균이다. 입직 버튼 직후에 턴이 진행되면 해당 구간에 함께 집계된다. '
          '직접 이어지는 변경에는 독립적인 `job_ended` 로그가 생기지 않는다.\n')

    events = Counter()
    log_types = Counter()
    for x in cohorts:
        events.update(x['eventCounts'])
        log_types.update(x['counts'])
    work_ids = {'evt_adult_crunch', 'evt_adult_new_colleague', 'evt_adult_heavy_morning',
                'evt_overwork_signal', 'evt_overwork_crash', 'evt_overwork_notice',
                'evt_stage_last_workday', 'evt_stage_first_monday', 'evt_stage_new_routine', 'evt_stage_parent_balance',
                'evt_thirties_room_move', 'evt_money_lower_bar', 'evt_college_internship'}
    work_ids |= {id for id in EVENTS if id.startswith(('evt_home_', 'evt_thirties_newcomer', 'evt_thirties_credit', 'evt_thirties_retro',
                                                       'evt_thirties_temp_lead', 'evt_thirties_friday_offer', 'evt_thirties_offer',
                                                       'evt_thirties_returning', 'evt_thirties_oncall'))}
    work_ids &= EVENTS.keys()
    print('직장·과로·구직·주거·은퇴 인접 이벤트 빈도다. 이벤트 정의에 `job_module` 또는 특정 `job` 요건을 걸어 둔 항목은 현재 데이터에 없다.\n')
    table(['이벤트', '발생', '판당'], [[key, events[key], f'{events[key] / len(cohorts):.2f}']
          for key in sorted(work_ids, key=lambda key: (-events[key], key))])
    print('대표 모듈 결과 로그 ' + ', '.join(f'`{key}` {log_types[key]}건' for key in
          ('job_sales', 'job_transfer', 'job_closure', 'job_breakout', 'job_injury')) + '.')
    print(f'기본 {len(cohorts)}판 전체 이벤트 중 0회 ' + ', '.join(f'`{key}`' for key in sorted(EVENTS.keys() - events.keys())) + '.\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--main', type=Path, required=True)
    parser.add_argument('--extreme', type=Path)
    parser.add_argument('--bank', type=Path)
    parser.add_argument('--csv', type=Path, required=True)
    args = parser.parse_args()

    def read(path):
        return sorted((json.loads(line) for line in path.read_text().splitlines()), key=lambda x: x['seed']) if path else []

    primary, extra, bank = read(args.main), read(args.extreme), read(args.bank)
    write_csv(args.csv, primary + extra + bank)
    cohort_tables(primary, extra, bank)


if __name__ == '__main__':
    main()
