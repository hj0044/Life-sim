# CHANGELOG

## 세션 8-1 결혼·부부 (claude-code)
- DESIGN 15A.11(가족 형성 결정 7건, 2026-12-13)·15A.12(8-1 구현) 기록. 통계 출처 `docs/FAMILY_SOURCES.md`(공표치 현재가 고정).
- 새 시스템 `marriage`(order 416) + 규칙 순수 함수 `engine/family/marriage-rules.js`(위험률·상견례 점수·결혼 비용·축의금·배우자 소득·재산 분할·위자료 — 주인공과 NPC 공용). 데이터 `defs/marriage.json`, `balance.marriage`, 결정 이벤트 `data/events/family.json`(시스템이 띄움: 동거·청혼 2·상견례·맞선·결혼식·신혼집·부부 싸움·이혼 논의·외도·가벼운 관계).
- 흐름: 연인 → 동거(연애 단계 cohabit) → 청혼(양쪽, 수락·보류·거절) → 상견례 점수(설득·강행·미룸·포기) → 결혼 준비(지역·계층 정밀 비용·분담·축의금·부모 지원 이전) → 결혼식 → 신혼집(15B, 부부 합산 소득 대출) → 부부 생활(가구 합침·맞벌이/외벌이·가사 분담·갈등 누적 태그) → 외도·이혼(협의·재판, 재산 분할·위자료) → 재혼. 혼자면 맞선, 가벼운 관계 4결과 + 임신 갈고리(8-2).
- 단일 출처: `married`·`engaged`·`cohabiting`은 관계 단계에서 파생. 이혼은 단절 '이혼'(진입 = 관계 플래그 `divorce_filed`)로만.
- 바뀐 인터페이스(사용처 함께 수정):
  - relations: 연애 단계 `cohabit` · 파생 플래그 `cohabiting` · 단절 `replaces`(무거운 단절이 서먹·절교·이별을 바꿔 듦) · 연인 전용 플래그 `cohabit`·`divorce_filed`.
  - romance: 새 action `cheat({ with, partner })`(주인공 바람) · `npc_cheat.married` 배율.
  - npc: 조건 `married`·`ever_married`, 자율 사건 `hazard`('marry'|'divorce' → `marriage.hazard`), 새 사건 `le_divorce`.
  - housing: `offer({ kind: 'marriage' })`(신혼집 + 지금 집), 없는 선택자 `family.married` → `marriage.status`.
  - money: `loanLimit`이 전세·주담대에 맞벌이 배우자 세전 연봉을 더함.
  - `roughWon(0)` → '0원'(이전 '0만 원').
  - 이벤트 `evt_stage_my_pace` 청혼은 관계 상승만, `evt_stage_wedding` deprecated. scenes `people.our_family`(사람 탭 '우리 가족'), `scenes.life` family_* 결과 카드.
- 함께 고친 버그: 휴학·군 복무 학년 계산(그해 휴학을 이미 빼고 또 빼던 것 — `education.stalledNow`), 바로 입사하면 앞서 잡아 둔 입사 예정(졸업·전역 후)이 남아 나중에 새 직장을 덮어쓰던 것(`seek.accept`). 각 회귀 테스트.
- 테스트: `tests/marriage.test.js`(규칙·흐름·단일 출처·NPC 공용), `tests/balance.test.js` 가족 리포트(자동 100판 0→85세, FAMILY_SOURCES 목표). 시드 의존 단언 3개를 처지와 무관하게(출발 건강 고정·고졸 가능 직업·열린 칸 수), 목표값 그대로. 결정성 스냅샷 갱신. 화면 확인 `scripts/s8-shots.mjs`(360·390·430).
- 결과: __RESULTS__
- 남은 단계: [8-2] 자녀 → [8-3] 노후·사별·은퇴.

## 세션 7④ 후속 결정 반영 (claude-code)
- 사용자 결정 5건(2026-12-13) → DESIGN 14.18. 결과는 [review-7-4-followup.md](docs/qa/review-7-4-followup.md).
- 바꾼 것: 도달률을 요건 충족 표본으로 측정(`tools/sim --fit`, `tests/balance` '희망 직업 도달률') · 트랙 선발(희망 트랙 먼저, 다른 트랙 감쇠, 직접 고른 희망 하한) · 희망 트랙 컷 재수 · 재능 상한 곡선 z 3.5까지 · 빨리 넘기기는 칸 감소만 멈춤, 증가는 요약 카드 알림 · 시간형 건강 시간 구간 배수 · EVENTS 9.1 민감 주제 수위 · DESIGN 15A.5 자녀 상태 구조, 20장 결정 완료.
- 바뀐 인터페이스: `fastForward` 반환 `notices`(`slots_up`), `forwardSummary().notes`, `pickTrack/pickGradTrack({ firm })`, `decide({ pct, wishCut })`, 새 `wishCut`, `jobs/hourly.js strainMult·hourlyStrain`, `createPreset(…, { fitJob })`·`fitTalents`·`fitPercentile`(tools/sim), `simulate({ fit })`, `run.mjs --fit`. balance: `education.track.other_mult·wish_floor`, `education.retake.wish_gap·below_wish`, `part_time.full_time.strain`(`overwork.health` -0.5 → 0), `grade.talent_cap.ceiling` +[3.5, 1.45]. scenes: `ff_note_slots_up`.
- 밸런스(전 → 후):
  - 요건 충족 도달률 85.6% → 91.9%. 60% 미만 직업 6 → 0(의사 60 → 70, 약사 45 → 80, 변호사 50 → 75, 초등교사 50 → 75, 중등교사 35 → 90, 간호사 60 → 75%).
  - 무작위 표본 도달률 71.5% → 77.5%(보고만).
  - 버튼 비율 33.47% → 33.03%(상한 33.3%).
  - 배달 2년 누적 건강: 40시간 −12.5 → −6.5, 48시간 −21.0 → −9.8, 52시간 −24.9 → −21.6, 57시간 −29.4 → −30.3. 5년: 48시간 −28.7 → −15.8, 57시간 −36.4 → −37.7.
  - 봇 600판 크래시 0 → 0. 결정성 스냅샷 갱신.

## 세션 7④ 리뷰·보완 (claude-code)
- Codex [A](`codex/session-7-4-a`) 점검 후 다시 짬 + [B]~[D] 구현 → 결과·체크리스트·트리아지는 [review-7-4-code.md](docs/qa/review-7-4-code.md). 커밋 4a9825c [A] · e931b01 [C] · a47ec17 [B] · 0d5fa99 [D] + 마무리.
- 고친 것: 연구 자료 런타임 읽기 → 도출 스크립트(`scripts/derive-pay.mjs`, `defs/pay derived`·`real_name`) · 직업 id 분기 → 법정 산식·tiers · 시간형 단일 구현(`jobs/hourly.js`, 알바 전업 기록) · 진로 초점 묶음 4종·일 찾기·잠긴 이유 · 직업 27개·진입 갈래(`entries`) · 번아웃 선택·대표 동료+직장 모임·빚 위기(연체→신용 하락→선택)·선수 선발(근접 발견·대학 휴학)·고용 구분(상용·단기·비임금) · 바람 조건식·자유 칸 0·선발 공고 휴학·0일 휴학 버그 · 시험 포기 갈래별(5급 포기가 9급까지 막던 것) · 시간형 카드 '일 그만두기'.
- 바뀐 인터페이스: `partTime.startMain/endMain/main`(← open/close/workMain/mainIncome), `compensationBand(…, grade)`, `jobs.guide.entries`·`jobs.prep.exam/name`·`jobs.capital(job, entry)`·`startPrep({ job, entry })`·공고 `entry/start_rank/exam_name`, `focus.options` 활동 `group/shown`·`focus.groups`·`focus.countBy`·`jobs.act`, 조건식 `univ_year` `job_can_seek` `debt_option` `debt_auto` `credit_rating`, 효과식 `job_burnout` `money.debt`, 선택자 `jobs.circleOthers` `jobs.employmentKind`(카드 `employment`) `housing.downgradeOption` `money.debt`, 액션 `education.leave` `housing.downgrade`, `state.jobs.seek.prep_gaveup` 항목이 '직업:갈래'(예전 직업 id는 그 직업 전체).
- 밸런스(전 → 후): `part_time.full_time.max_hours` 60 → 57(국토부 주 시간 P90), `skill` [0.93, 1.07] → [0.93, 1.0], `overwork` 건강 -1.8 → -0.5·스트레스 3 → 1. 배달 전업 P50×48시간 382만·P90×57시간 678만/월(목표 380~420·600~700). 소득 기준표 27개 사례 P50 ±20%(법정 ±10%)·P10/P90 ±30% 전부 통과(`tests/balance.test.js` 소득 리포트, 1·5·10·20·30년차 곡선 출력). 시뮬 600판(main 4de830a → 지금): 크래시 0 → 0, 커리어 봇 마지막 본업 시간형 87% → 8%(목표 ≤ 15%), 안정 봇 25~29 상용 53.9% → 85.0%, 직업별 표적 26개 × 20판 도달 71.5%(목표 ≥ 60%, 트랙 직업은 낮음 — 설계 판단). 경계 잡음 단언 4개를 신뢰구간 기준으로(인사평가 S·사람 탭 30살·성인 같은 계층 친구·버튼 비율 10판, 목표값 그대로). 결정성 스냅샷 갱신.
- 역할 규칙: CLAUDE.md 5장·AGENTS.md — 지시서가 코덱스에 코드 작업을 맡긴 세션만 코덱스도 `src/`·`tests/`·`data/defs/*`·`data/balance.json` 수정, `codex/<작업명>` 브랜치 → PR → INBOX 코드 리뷰. 같은 파일 범위 동시 수정 금지.
- 봇 정책(`tools/sim/bots.mjs`, 게임 코드 아님): 진로·시간형 활동 사용, 시험 갈래 합격 가능성, 번아웃 선택, 표적 봇 요건 능력치 훈련. 화면 확인 `scripts/s74-shots.mjs`(360·390·430).

## 세션 7④ 진행 기록 (codex — 남은 항목은 위 "리뷰·보완"에서 마무리)
- [A] 소득 구조와 고용처 등급 구현 완료. 현재 `codex/session-7-4-a`에서 전체 밸런스·성능 검증과 [A] 배포가 남아 있다.
- 재개 순서: [A] 전체 테스트 통과 및 main 배포 → [B] 진로 활동·일 찾기 → [C] 직업 27개·진입/전직 경로 → [D] 검수 결정 5건 → 동일 시드 600판 비교, 직업별 표적 표본, 모바일 360·390·430 확인, 대기함 인계. 변경 전 비교 기준은 main `4de830a`의 봇 6종 × 100판, 시드 1~600.

## 세션 7④ [A] (claude-code)
- DESIGN 14.17에 세션 결정과 직업별 연봉 기준표를 기록했다. 직급별 총보수·근속 곡선·고용처 등급을 공고와 입직, 연간 평가와 이직에 연결했다. 표시명은 실명·가명 자료를 반영하며 기존 고용처 ID 22개를 유지한다.
- 시간형은 전업·투잡을 알바 시스템에서 정산한다. 초점에서 주당 근무·야간 시간을 정하고 장시간 근무의 건강·비용, 사고로 쉬는 기간, 매니저·정규직·창업 제안을 적용했다. 사업·성과형은 순이익 변동·적자와 카페 폐업을 반영한다. 유튜버 시장 상한과 기존 영업 인센티브는 유지한다.
- 기존 사람 탭 목표 15~25명은 유지했다. 활성 지인 기준값 8 → 7로 조정한 뒤 같은 24개 시드의 30세 평균이 25.25명 → 24.67명이 됐다. 결정성 스냅샷을 갱신했다.
- 변경 전 동일 시드 600판에서 85세까지 진행, 크래시 0. 25~29세 관찰 일수 기준 본업 87.66%, 부업 알바만 6.21%. 변경 후 전체 600판과 단기 고용 분리 비교는 [D] 완료 뒤 기록한다. [A] 중간 72판 표본 크래시 0. 13개 직급·등급 중앙값 앵커와 시간제 정산 회귀 테스트를 추가했다.

## 세션 7 검수 반영 (claude-code)
- Codex 리포트 [codex-review-7.md](docs/qa/codex-review-7.md) S7-01~16 → 트리아지·보류 사유·설계 판단은 [review-7.md](docs/qa/review-7.md). (a) 13건 수정, (c) 5건은 사용자 결정 대기. 회귀 테스트 `tests/review7.test.js` 22개, `tests/work-dom.test.js` +2.
- 고친 것: 입직 최종 자격 하나로(복무 중 임용·정년 뒤 입직·요건 미달 수락 차단, 복무 중 합격은 전역일 시작) · 유튜버 시장 상한·수익 체감 · 선수 은퇴 `career_end`(일반 구직 열림) · 사업대출 장부 · NPC 직업을 소속·정년과 맞춤(턴 끝 동기화, 지난 직업 `npc_past`) · 정원 직급 주인공·NPC 공통(직급별 분위) · 옛 동료 자동 접촉 끊김 · 정년 퇴직 소속 '은퇴' · 플랫폼·자영업 구조조정 제외 · 실업급여 시작일 · 이직 퇴직금 · 입사·퇴사 뒤 하루 턴 · 동성 연애 축 저장 왕복 · 이직 때 직급 체류기간 이어 감 · 승진한 해 연봉 감소 방지 · 정년 직전 입사자 정년 퇴직. 화면: 직장 카드 '회사 그만두기' 확인 시트, 돈 카드 '청약 통장 만들기', 이직 제안 카드 직급·연차 안내(`scripts/r7-shots.mjs` 360·390·430).
- 바뀐 인터페이스: `Seek.entryGate`(입직 판정 공통), 로그 `job_offer_void` · `job_accepted.deferred`, 퇴사 이유 `career_end`, `money.borrow { kind: 'business' }` · `state.money.loans.business` · `benefit.since`, `jobs.employ { rank_years }`, 선택자 `jobs.retired` `jobs.npcRetired` `jobs.pastMembers` `jobs.quitPreview`, 상태 `state.jobs.npc_past` `state.jobs.dense_until`, NPC 조건식 `former_colleague`, `Career.normalQuantile` · `audiencePay`, `present.quitView` · `subscriptionOffer`, 이벤트 `turn_ended`에서 NPC 직업 동기화. NPC 정원 키 `quota_cut/quota_merit` 폐기(직급 quota로).
- 밸런스(전 → 후): `jobs.entry.gate` 신설(경력직 이직은 공채 나이 상한 면제, 복무 유예 경로 시험·면허, 대기 1,100일), `audience.market_cap` 2,000만·`pay_knee` 100만, `restructure.employments` [정규·계약], `jobs.dense_days` 1, `workplace.network_cap` 22 → 21, `money.loans.business_years` 5. 사람 탭 30살 24.875 → 25.0명(목표 15~25), 27살 고용 100판 82% → 82%(40판 단언은 95% 신뢰구간으로, 목표 그대로), 첫 직장 근속 ≤ 36개월 유지. 결정성 스냅샷 갱신(의도한 변경 확인 뒤).
- 재검증(tools/sim 652판, 같은 시드): 크래시 0 → 0, 복무 중 본업 15 → 0, 본업·소속 충돌 22 → 0, NPC 직업·소속 충돌 600 → 0, NPC 정년 초과 600 → 0, 해고 603 → 294건, 유튜버 평생 최댓값 1.1×10¹⁵ → 1.9×10⁶만 원. 남은 것: 직장 이벤트 조건(코덱스 데이터 `events/*`, review-7 (b)), 현금 음수(설계 판단).
- 성능: 이 컨테이너에선 수정 전 코드도 로컬 예산 0.6초를 못 맞춘다(1.3~1.5초). 번갈아 잰 CPU 시간 2.322 → 2.319초로 같음. `PERF_BUDGET=1.5`(CI) 통과.

## 세션 7 ③ 후속 — 캐릭터 생성 스크롤 (claude-code)
- 캐릭터 생성에서 선택 상자를 바꾸면 화면이 위로 튀던 문제(iOS): 스크롤 위치를 scroll 이벤트로 기억하고, 같은 단계를 다시 그린 뒤 400ms 동안 그 위치를 지킨다(손가락·휠로 스크롤하면 바로 놓음). 터치 화면에선 선택 상자에 포커스를 돌려주지 않는다(iOS가 preventScroll을 무시).

## 세션 7 ③ — 생활 시스템 [B] 건강 최소판·나 탭 섹션·화면 (claude-code)
- 시스템 `health`(315, DESIGN 9.1 최소판): 건강 숫자는 요약값 — status 드리프트 목표 `health.target` = 나이 기준선 + 체질 + 생활 습관(운동·휴식·야근·교대) + 질병 + 정신 건강(`data/defs/health.json`). 질병 5개(감기·부상 / 고혈압·당뇨·허리 디스크), 번아웃·우울감 3단계, 건강 z → 병역 판정. 번아웃은 인사평가 가점·퇴사 확률(`balance.health`)로 연결(예전 '스트레스 82 이상 30%' 규칙 대체). 부상 중 초점 고정 칸 `sick`.
- 나 탭(UI_RULES 8.1): 해당 없는 섹션 기본 접힘 + 펼침 상태 기억(prefs `meSections`), 지금 → 최근 변화 → 지난 기록. 군 복무 카드(학업 카드에서 분리), 내 돈(세전/실수령·대출·실업급여·청약·지난해 내역·투자 비율 프리셋 3개), 내 집(사는 곳·계약·시세·통근·이사 기록), 건강 카드(번아웃·앓는 병·향하는 값 구성). `present.militaryLines/homeView/moneyView/healthView`, 문구 `scenes.json` life_cards.
- 바뀐 인터페이스: 조건식 `health_condition` `burnout` `depression`, 효과식 `health`, 로그 `health_condition` `health_recovered` `health_burnout` `health_depression`, 버스 `health_changed`, status drift `target_selector`, 이벤트 필드 `hide_locked_choices`(안 맞는 선택지 숨김 — 주거 이벤트 4개, 빈 금액 자리표시자가 보이던 문제), `educationLines`에서 군 복무 줄 제거(→ 군 복무 카드).
- 밸런스: 청년 자발적 이직 `young` 2.8 → 3.6(첫 직장 근속 37.5 → 33개월, 목표 ≤ 36), 직장 사람 `network_cap` 23 → 22(사람 탭 30살 25.2 → 목표 안), 초등 동질성 단언을 95% 신뢰구간 기준으로(목표 40~55% 그대로, n≈240 경계 잡음). 시드 흐름이 바뀐 테스트 픽스처(알바 학생 시드 2468, 연애 접촉 대상) 정리, 결정성 스냅샷 갱신.
- 리포트(120판, 0→45세): 병역 현역 56·보충역 7(남 63), 입대 1학년 뒤 30·2학년 뒤 16·나이 11·졸업 후 6, 독립 중앙 25살(p25 23·p75 28), 근무지 변경 선택 전세 93·원룸 73·오피스텔 43·매매 33·세놓기 21·먼 통근 16, 첫 내 집 70.8%·중앙 36살, 45살 순자산 중앙 4억(p10 1.7억·p90 6.3억), 번아웃 2단계 이상 7.5%·지침 이상 16.7%, 만성 질환 40%. 화면 확인 `scripts/s73-shots.mjs`(360·390·430).

## 세션 7 ③ — 생활 시스템 [A] 군 복무·주거·독립·돈 (claude-code)
- 시스템 `military`(182: 건강 z 판정 → 현역·보충역·면제, 입대 시기 선택 `evt_mil_timing`, 휴가·전역 효과, 장거리 연애 이별 사유 `service`, NPC 같은 규칙 `military/rules.js`) · `housing`(187: 거주 상태·통근표·독립 제안·근무지 변경 5지선다·계약 만기·청약, `defs/housing.json`) · `money`(188: 실수령·생활비·실업급여 → 예적금 → 주식 → 부모 지원 → 신용대출, 투자 비율, 전세·주담대(LTV·DSR)·신용 한도, 청약 가점·확률, 기준 낮추기 `evt_money_lower_bar`).
- 교육의 18개월 군 복무 연결점·`defs/education.json` military 블록 폐기(→ `defs/military.json`). 독립하면 개인 가구 `hero_own` + 사회적 배경 전환(출신 비중을 독립 연수로 서서히 — DESIGN 14.16).
- 바뀐 인터페이스: `education.militaryWindow` 제거(→ `military/rules.js militaryFor`), 액션 `education.setMilitary` `jobs.lowerBar` `economy.adjustCash`, 버스 `military_started/discharged` `home_moved` `home_choice` `income_earned.gross`, 조건식 `military_kind/option/grade` `home_option` `home_tenure` `commute_minutes` `independent` `net_worth` `unemployment_benefit` `personal_debt`, 효과식 `military` `home` `money`, 이벤트 자리표시자 `{x_won|_n|_pct|_name|_type|_min}`.
- 새 데이터 파일 `data/events/life.json`(시스템이 띄우는 결정 이벤트 6개 — 세션 6 `events/education.json` 선례). 밸런스: 대학 등급 가점을 metro 기준 ± (`tier_pref` 상향 + `tier_floor` -2, 학력↔첫 고용처 상관 120판 0.29), 계약 갱신·청약은 더 나은 선택·당첨 가능성 8% 이상일 때만 묻기, 기준 낮추기는 구직 12개월 뒤·가점 0.02(27살 고용 상한 88% 유지), 직장 사람 `network_cap` 24 → 23(사람 탭 30살 25.2 → 목표 안).
- 성능: 이 컨테이너에서는 main도 0.78~0.83초라 로컬 예산 0.6초를 못 맞춘다(새 시스템 몫은 프로파일 1% 남짓). `PERF_BUDGET=1.5`(CI 예산)로 통과 확인 — 보고.

## 세션 7 ② — 직업 동작 [B] 연간 사이클·모듈·직장 관계·NPC/부모 (claude-code)
- 연간 사이클(14.6): `src/engine/jobs/career.js`(평가 S~D·사다리 승진·연봉 = 밴드 × 고용처 × 평가·구조조정·정년·퇴직금 — 주인공·NPC·부모 공통), 번아웃 퇴사, 이직 제안(같은 직업 다른 고용처, 취업 활동 카드에 '지금 연봉 → 제안' 비교), 휴직 훅 `jobs.leave`. 모듈 레지스트리 `src/engine/jobs/modules/` 9종(은행 부서별 상품 가중 분기 실적, 영업점 2~3년·본부 3~5년 순환 발령 + 도시 변경 시 `housing_choice_hook`만, 교대 부담, 시험 승진, 면허·정년 구조조정 내성, 자영업 매출·폐업, 구독자, 선수 수명).
- 직장 관계: 입사 때 동료(선배·후배·동료 연결)·상사, '직장 모임', '껄끄러운 상사' 라벨. 초점: 근무 방식 고정 칸, 활동 '일 더 하기'. 부모 직업은 `parent_jobs`로 사다리·직급('은행원 · 차장'), economy `careerStep` 인터페이스 유지. NPC는 career_tendency로 직업·직급(지연 계산), 사람 표시 '직업명 · 직급'(주인공 머리말도).
- 결과 장면(UI_RULES 7): 첫 출근·합격·시험·면허·승진·인사평가·이직 제안·발령·퇴사·폐업 카드(`present.jobScene`, `scenes.json` jobs), 직장 카드에 '최근 인사평가'.
- 바뀐 인터페이스: 조건식 `job_family` `rank` `employer_type` `evaluation` `job_module` `work_style`, 효과식 `job_eval_bonus` `job_quit`, 선택자 `jobs.npcJob/earnerRank/circleKey/circleMembers/circleName/evals/module`, action `jobs.leave` `jobs.runYear`, 버스 `job_evaluated` `job_promoted` `job_offer` `job_transfer` `housing_choice_hook` `job_leave`, 로그 `job_eval` `job_promoted` `job_offer` `job_severance` `job_leave` `job_sales` `job_transfer` `job_closure` `job_breakout` `job_injury`. 이직 제안 기한이 지나면 직접 플레이 직장인은 남는다(전: 더 나으면 자동 입사). docs/EVENTS.md 16장(코덱스용), JOBS.md 모듈 동작.
- 14.11 직업 리포트(`careerReport`, 자동 40판 0→45세)와 최신 통계 목표: 25~29세 고용률 71.8%(2025 연간) → 27살 65%, 첫 취업 11.3개월·첫 일자리 근속 1년 6.4개월(2025.5 청년층 부가조사) → 6.4개월·31개월, 비임금 22.6%(2025.8, 전 연령) → 40살 6~11%, 9급 합격자 수험 17.1개월(2025 수험생 조사) → 평균 17.7개월, 숙박·음식점 5년 생존 약 20%(기업생멸행정통계; 전체 신생기업 36.5%, 2025 잠정) → 카페 18.9%, 은행 대리 29·과장 36·차장 43·팀장 51·지점장 54(22%), 평가 S 11·A 24·B 42·C 17·D 6%, 학력↔첫 고용처 상관 0.41. 맞추려고 넣은 것: 평가 중심 0.7 → 0.55, 카페 survival_5y 0.35 → 0.22, 공채 중소·중견 합격 기준 낮춤, 자발적 이직·바로 이직·경력직 제안·창업 전환(자동 턴), 알바형 본업 중 계속 구직. 남은 차이(보고): 첫 취업까지 짧음(졸업 전 합격이 많음), 첫 직장 근속 김, 비임금 낮음(창업 자본·생활비는 7③).
- 화면 확인: `scripts/s72-shots.mjs`(360·390·430 — 진로 카드·직장 카드·1월 승진 결과 카드·이직 제안 비교·사람 탭). 이직 제안은 '연봉 약 …'·'이직 제안이 왔어요' 문구(첫 연봉·합격 대기 문구 대신).
- 수정: rotation 모듈이 자기 상태가 아니라 직장 기록에서 연차를 읽어 발령이 안 나던 문제, 모임 평판 -0(세이브 왕복 불일치). 사람 탭 30살 목표(15~25명)는 직장 사람 상한 `network_cap`으로 맞추고 관계 리포트 표본 8 → 24판(목표 유지, 경계 잡음). 결정성 스냅샷 갱신. 테스트 `jobs-career`(사다리·모듈·부모/NPC·직장 관계·조건식), 직업 리포트 단언.

## 세션 7 ② — 직업 동작 [A] 진입·진로·전문 트랙 (claude-code)
- 전문 트랙(DESIGN 13.4): `defs/education.json` tracks 8개(의·치·한의대·약대 6년, 교대·간호대·사범대 4년, 로스쿨 3년) — 컷·선발 비율·기간·국가시험 합격률·재응시 횟수가 데이터. 주인공·NPC 같은 함수(`pickTrack` `pickGradTrack` `licensePass`), 꿈꾸는 직업의 트랙이면 선발 × 8(상한 0.92). 요건 키 `track` `license` 추가(8개).
- 진입(14.5): `src/engine/jobs/entry.js`(합격·시험 확률·첫 연봉 — 주인공·NPC 공통) · `seek.js`(공채 시즌 3·9월 지원 5곳 → 45일 뒤 결과 → 30일 안 입사 결정/자동 입사, 시험 준비 초점 1칸 + 해마다 응시, 면허 공고, 창업 자본 = 개인 돈 + 가구 지원 + 대출, 바로 시작, 선발 제의, 졸업 예정자 3월 1일 첫 출근, 구직 6개월+ 스트레스·부모 친밀↓, 은혜 job_referral 가점). 월급은 세전 × 0.82를 개인 돈으로(생활비는 7③).
- 진로(14.12-1): 꿈꾸는 직업 `jobs.setWish`·가는 길 `jobs.guide`·능력·성격 추천 `jobs.recommend`(학교를 마친 뒤엔 못 가는 직업 제외). 자동 결정 턴은 16살부터 꿈꾸는 직업을 정하고 알아서 지원. 나 탭 학업/일에 '진로' 카드(고르기 시트)와 '취업 활동' 카드(시즌·준비·합격 입사/사양·결과, 공고 비교 시트 — 연봉·근무·거리·안정성·합격 가능성).
- 바뀐 인터페이스: 소속 `working` 입력 `career.job` → `jobs.working`(과도기 재직 제거), 선택자 `npc.careerTendency` `education.track/tracks/license/trackDef(s)` `jobs.working/wish/wishTracks/guide/recommend/seekStatus/postings/season/seek/offers/prep/capital`, action `jobs.setWish/apply/accept/decline/prep/stopPrep/askReferral`, 조건식 `edu_track` `edu_license` `job_prep` `job_wish` `job_seek`, 효과식 `education.track`, 버스 `money_spent` `job_wish_changed` `job_applied` `job_result` `job_prep_changed` `job_exam` `edu_track` `edu_license`, 로그 `job_*`·`edu_track`·`edu_license`(멈춤: 면허·입사·합격·시험). `jobs.json`에 `openings` `turnover` `entry_exam` `scout`, `defs/work.json`에 `career_fields`(NPC 성향 분야 → 직군)·`recommend`, `balance.jobs.entry`·`take_home`, 초점 고정 칸 `exam_prep`.
- 보고: 치과의사·한의사·약사·중등교사 직업이 대표 16직업에 없어 그 트랙 졸업생은 일반 공채로 간다(직업 데이터 필요). 편입은 교육 시스템에 단계가 없어 미구현. 결정성 스냅샷 갱신(성인기 진로가 소속 추첨 → 구직). 테스트 `jobs-entry` · `jobs-dom`, 인생 단계 결혼 체인 테스트는 사이에 자연히 뜬 이벤트를 치우도록.

## 세션 7 ① — 직업 기반 구조 [B] (claude-code)
- 데이터: `data/jobs.json` 대표 16직업(은행원·대기업 사무직·9급 공무원·초등 교사·의사·간호사·변호사·개발자·생산직·경찰관·영업직·카페 사장·배달 라이더·유튜버·운동선수·아르바이트생 — 소개·일상 4줄·스트레스/장점 태그, 모듈 9종 전부 사용), `defs/ladders.json`(14.3 템플릿 22개, 은행 계장→…→은행장), `defs/employers.json`(형태 12 + 가상 고용처 22), `defs/work.json`(상태 7·직업군 15·모듈 인자 명세·태그), `defs/part_time.json`(알바 9종). 작성 안내 `docs/JOBS.md`(코덱스 45개 추가용).
- 시스템 `jobs`(work_status 7종, 직장 기록·세전 연봉·직장 카드, 요건 판정 `jobs.meets` — 키 6개 고정) · `partTime`(달마다 공고, 고등학생 주 12시간·부모 동의/대학생 학기 24·방학 36/취업 준비·실직·휴직 40, 최대 3개, 시급 = 2027 최저임금 × 배수 + 주휴, 근무 12시간당 초점 고정 칸 1, 급여 → 개인 돈, 경험 태그, 동료·사장님 관계와 '알바 모임', 그만둠·잘림·폐업·방학 끝, NPC 지연 계산). 모임 종류 `key: select`(선택자로 열쇠·구성원).
- 바뀐 인터페이스: 버스 `work_status_changed` `job_started` `job_ended` `part_time_started` `part_time_ended` `income_earned`(economy가 개인 돈에 반영), 조건식 `work_status` `job` `part_time` `part_time_slots` `part_time_exp` `vacation`, 효과식 `part_time_quit`, 로그 `work_status` `job_*` `part_time_*`. `balance.focus.fixed`에 알바 칸 규칙, `balance.jobs` `balance.part_time`. 나 탭은 접는 섹션(나·능력치·학업/일·돈·집·상태) + 바로가기, 학업/일에 직장 카드·아르바이트 카드·알바 찾기 시트(비교 카드, 못 하는 이유 표시).
- 밸런스: 알바 부담을 초점 활동 단위(1칸당 1년)로 맞춤 — 놀기형 평균 스트레스 19.8(목표 ≤ 25). 직업·알바 능력치 요건은 실측 척도(24세 중앙값 ≈ 25)로 보정. 결정성 스냅샷 갱신(알바·동료 등장). 7②(진입·승진) 전까지 성인 '직장인'은 소속 추첨에서 오는 과도기 재직(DESIGN 14.13). 테스트 `jobs` · `work-dom`.

## 세션 7 ① — 6.5 보완 [A] (claude-code)
- review-6.5 반영: 여러 턴 요약·빨리 넘기기 토스트에 '이 기간의 사람 소식'(첫 만남·재회·소개·발각, 누르면 인물 상세), 선택 결과에 새 단계·기존 연인(양다리)·재회·부탁 수락/거절·은혜 방향·경조사 메모(`present.choiceNotes`). 인물 상세 '연애'(바람·발각 전후·이별 사유·다음 연애의 상처 상한) · '도움·경조사'(받은/준 도움·참석, 날짜순, 사건 상세 링크) · '마음'. 한쪽 마음 라벨·표시(💘 내가/💌 상대가, 🔁 재회, 🤫 바람), 썸은 양쪽일 때만. 검색 빈 결과 문구·숨김 안내 유지, 같은 종류 모임 구분 이름, 정수 백분위, 빈 칸 정책 한 줄(`focusbar.emptyPolicy`).
- 공통 시트: 배경 inert, 사건 상세 → 인물 상세는 최상단 시트로 포커스가 넘어가고 Esc·마지막 복귀는 처음 칩으로(`close({ handoff })`). 모임별 바로가기는 펼치지 않고 모임 머리 목록으로, 기준 안내, 다시 그려도 포커스 유지. 함께한 일 이벤트 줄 → 공통 사건 상세.
- 바뀐 인터페이스: 함께한 일 기록 kind `favor` `ritual` `cheating` `introduction` + 모든 기록 `date`·이벤트 안 기록 `event`(DESIGN 10.4 주), 버스 `introduced`(circles → relations), 선택자 `romance.about` `romance.trustCap`, `circles.list` 항목 `label`·모임 `since_age`, `relation_favor` 로그에 favor·balance, `relations.history_max` 30 → 40. 샘플 이벤트 `evt_rel_helped_friend`(이삿날 — 준 도움).
- 주인공 바람 발각 경로 확인: 0.00은 표본 잡음(8판 1건). 24판 0→45세 바람 10건·발각 7건(70%) — balance에 `heroCheatReport` 단언(Wilson 구간). 느린 테스트 원인: 무거운 balance 파일이 단위 테스트와 병렬로 돌며 CPU 다툼 + 드문 경로 보조 실행이 기본 5초 `it` 안에 있었음 → `npm test`가 balance를 따로 순서대로 돌리고, 보조 실행은 `beforeAll`(드문 이벤트는 한 번의 판들에서 한꺼번에). 성능: 이 컨테이너에서 HEAD도 0.9~1.0초(로컬 0.6초 예산 초과는 환경 차이), 이번 변경은 프로파일 차이 없음(턴 수 +4%), CI 1.5초 안.

## 세션 6.5 관계 심화 (claude-code)
- 6.5-2 [5]~[8]: 시스템 `circles`(모임 class·club·team·chat·alumni, 평판, NPC 아는 사이 그래프, 소문 전파, 친구의 소개 friend_of_friend)·`romance`(연인 1명 기본, 권태·질투·상처, 바람 {with, since, discovered}·발각, 이별 사유 6종·NPC 자율 이별 사유, 세션 8 훅), relations 은혜(부탁)·의례(결혼식·장례식·돌잔치·명절 안부). 사람 탭 '모임별'은 모임 기준, 장면 이별 사유·바람 발각·질투·소개. 샘플 `data/events/relations_deep.json` 11개, docs/EVENTS.md 15장.
- 6.5-2 바뀐 인터페이스: 조건식 `circle` `circle_reputation` `rumor` `romance_mood` `cheating` `heartbreak` `breakup_reason` `relation.favor`, 효과식 `ritual` `ask_favor` `reunite` `circle_reputation` `rumor` `romance_mood` `break_up` `cheating_discover`, action `relations.askFavor` `circles.startRumor/reputation/link` `romance.breakUp/discover`, 버스 이벤트 favor_asked circle_* rumor_started romance_breakup cheating_* marriage_cheating_discovered. **전역 dating·engaged·married는 관계 플래그에서 파생, lover 단계 = flag dating**(단계 깜빡임 제거 — DESIGN 10.4 보고). 밸런스 경계 잡음 단언 2개(공부형 인서울·놀기형 진학) 신뢰구간화(목표값 유지), 드문 경로 이벤트 추가 판 확인.
- codex/npc-family 병합(codex 데이터 · claude-code 병합): NPC 100명 가정환경 16필드. 결정성 스냅샷 갱신. 교육 자동−인구 인서울 차이는 NPC 데이터 탓이 아님(같은 시드 400판 짝 비교: main 23.5% vs 병합 22.3%, 지성값 동일 — 150판 표본 잡음) — 구조적 원인은 주인공 기준표: `intellect_ref.hero`를 학기 시점 실측(300판)으로, 컨디션 곡선 0점을 자동 평균 스트레스 38로 재보정 → 같은 150판에서 8.9%p → 4.9%p. 자동−인구 단언은 자동 쪽 Wilson 95% 구간 기준(목표 7%p 유지). 재벌급 연애 동질성: 연애 상대 소개의 '인접 계층'을 실제 ±1 계층(6·7 포함)에서 고르고, 풀에 그 계층이 없으면 `background.romance_extra`만큼 더 배경 인물을 그 계층·지역으로 생성 — 75.5% → 81.9%(116건), 전 계층 같은 계층 친구 초등 48.4%·성인 70.2%(목표 안 유지). 관계 원인 기록의 -0(세이브 JSON 왕복 불일치) 수정. 테스트 픽스처: 초점 가중치 대상은 초점 대상 중에서, 수능 테스트는 '첫 수능 고3 + 재수한 해만'으로.
- 6.5-1 [1]~[4] 관계 모델: 연결 `ties[]`(역할 재사용 + senior junior 등, 학교·직장 선후배는 나이 차), 감정 `sentiment`(rival feud grudge warm), 상대 쪽 `their.{intimacy, romance, attraction}`·짝사랑 `one_sided`, 성격 궁합 `compat_tags`(규칙 `compat.rules`·조건 `trait_pair`), 라벨 규칙(`labels.rules` → `{text, group}`, 예: 경쟁하는 동기). 전역 dating·engaged·married는 연애 단계에서 파생(이벤트 flags_add → `relation.romance_stage`, 스키마가 직접 붙이기 금지). 인과: 변화마다 원인(`relation.causes`, 이벤트 효과는 `core/cause.js` withCause), 전환은 계기(`turning_point`) 없으면 미룸 — 계기 없는 전환 0건. 활성 관계망 한도(외향성·나이)·멀어짐(drift), 공유 기억 `memories[]`·망각 `recall`·재회(class_reunion sns chance + `relations.reunite`). 사람 탭: 검색·바로가기(가족·지금 가까운 사람·모임별·연락 끊긴 사람)·접는 묶음·잊힌 사람 숨김(30살 평균 22명), 카드 이름 → 라벨 → 소속, 상세 '연결·감정·상대 마음·궁합·함께한 기억', 함께한 일에 계기 문장.
- 바뀐 인터페이스: 선택자 `relations.board/ties/tieName/oneSided/sentiment/memories/compat/causeKinds`, `npc.big5`, action `relations.reunite`, `relations.change`에 romance_stage their_intimacy their_romance memory cause ref. 버스 `relation_sentiment_changed` `relation_recall_changed`, `npc_reunited`에 trigger·source. 로그 `relation_sentiment` `relation_reunion`, 전환 로그에 `turning_point`. 테스트: `relations-deep`, 관계 리포트(balance), 라벨 '이별' → '전 연인'(DESIGN 10.4 표시 라벨), events-balance 끌림 테스트 대상에 연애 최소 나이 조건(동문 후배가 뽑혀 생긴 픽스처 문제), 결정성 스냅샷 갱신.
- [0] 선행 보완: 출생지 도·시 중복 제거(`placeLabel`), '기타 시군' 표시 이름 → '군 지역' 등(id 그대로), 부모 직업은 이름 유지 + 상태('어부 · 실직 중', `familyJobLabel`), 확인 화면 재산 구성/집 중복 제거·음수 '-3,200만 원', 0살 소속 '집에서 자라는 중', 결과 토스트는 주인공 머리 아래, 작은 체크박스·라디오 누르는 영역 44px. 가계 생성: 자가 주택 가치 하한(`home.min_by_level`)·신용대출 한도(`credit.max_income_years`) — 자가 + 순자산 마이너스 0.2%(목표 ≤ 2%, 가정환경 리포트 검사 `ownNegative`).

## UI 1차 정비 — docs/UI_RULES.md · QA ui-review-1 반영 (claude-code)
- 여러 턴 진행(P1-01·P2-03): 메뉴 제목 '여러 턴 진행', 하단 단축과 옵션 문구 '중요 순간까지' 통일, 메뉴 설정 '턴 연출 줄이기'. '3개월'은 넘기기 전에 끝나고(성인 4주 턴 → 84일), 한 턴이 더 길면 실제 단위('1년 진행' — '다음 생일까지'와 겹치면 숨김). 옵션마다 예상 종료, 요약에 멈춘 날·예정. 선택자 `time.turnEnd` `pacing.expectedEnd` 추가, `pacing.spanRule`은 실제 단위로 바뀐 규칙(`adjusted`)을 돌려준다.
- 장면(P1-02·P1-04): fullscreen·choiceScreen이 모달(배경 #app inert, Tab 순환, 끝나면 하단 '다음 턴'으로 포커스 — `holdModal`), 하단 '계속'/'요약으로'(Enter·Space는 포커스된 버튼만), 생일 + 나이 이정표 한 화면(`moment.also`). '요약으로'를 쓰면 어떤 턴도 3탭.
- 생성(P1-03·P1-09): 같은 단계 갱신은 포커스·스크롤·커서 유지(`data-cr`), 모든 단계 '이전/다음' 하단 고정 + 남은 포인트·초과 이유, 성별을 바꿔도 직접 입력한 이름 유지.
- 초점 시트(P1-05): 위 고정(칸·자원·편집 중인 칸·'3번 칸에 어머니 추가'·활동/사람/남은 칸 바로가기). 사건 상세 시트(P1-07, `src/ui/event-detail.js`, `present.eventDetail`): 진행 사건 칩·기록 사건 카드가 같은 상세, 인물은 상세 안에서.
- 표기·접근성(P1-08·P2-01·P2-02·P2-04·P2-05): 누르는 칩 44px·테두리·›, 슬라이더 44px, 보조 탭 축약 상단, 학업 카드 '지금 / 지난 기록'('고등학교 마지막 성적'), 능력치 '현재 / 재능' 상시, 돈 '월 용돈 0 / 40만 원'·'비용 월 30만 원', `--text-3` 4.5:1 이상(전 테마, `tests/contrast.test.js`)·`--text-on-hero`, 주사위·ⓘ·인물 카드·관계 막대 접근성 이름. 파비콘 슬롯 `app.icon`(`public/assets/app/icon.svg`).
- 바뀐 인터페이스: `relations.focusCostOf(F, role, moved)`(선택자 `npc.focusInfo`), `educationLines` 줄에 `now`, `info({ label }, …)`, `card({ label })`, `bar({ label, valueText })`, `fullscreen({ nextText, skipText })`. playtest '3개월' 기대값을 UI_RULES 4(기간을 넘기지 않음)에 맞춤. 테스트: `ui-dom`(jsdom 추가) · `ui-taps` · `forward-period` · `contrast`. 스크린샷 `scripts/ui1-shots.mjs`(360·390·430).
- 성능: 엔진 경로 메모이즈(가구 사회 배경·성인 우정·스코프·이벤트 후보 사전 거름)로 같은 결과(결정성 스냅샷 그대로)에서 약 2~3%. 이 컨테이너 0.75~0.84초(세션 6 이전 코드도 0.6초를 넘음 — 환경 차이), CI 예산 1.5초 안.

## 세션 6.1·6 보완 마무리 — 빨리 넘기기 두 모드 차이, 체인 도달 검사 (claude-code)
- 빨리 넘기기 멈춤: 관계 갈등은 절교·이별·이혼만(서먹함은 기록 한 줄). '다음 생일까지'는 관계 갈등에서도 안 멈추고, 생일에 닿아 끝나면 요약 카드에 생일 순간을 합쳐 한 장(`planTurn` forward.moment, `forwardScene(app, f, items, moment)`). '다음 중요 순간까지' 이전 대비 34.1% → 32.4%(8판 32.3%), '다음 생일까지'는 그보다 6.3% 적게. 단언 `birthday / forward ≤ 0.95` 추가. DESIGN 4.1·13.3 갱신.
- 이벤트 리포트: 자동 판에서 안 뜬 체인 뒷단계는 앞 단계에서 이어지는 선택을 골라 진행해 실제로 떠야 통과(`chainReach`). 손주 방문 체인은 자녀가 있어야 시작해(결혼·자녀는 세션 8) 20판에서 0회가 나올 수 있음. 스크린샷 05c 내 돈 · 21 연간 결산 카드. 빨리 넘기기 결정성 스냅샷 갱신(멈춤 수만 바뀜).

## 세션 6 보완 — 교육 균형(DESIGN 13.2) (claude-code)
- 재능 상한: 학기 점수의 지성·공부 몫이 지성 재능 상한(`grade.talent_cap.ceiling`)을 넘으면 0.05배만. 진학 의사 `enrollIntent`: 전문대 합격선을 넓혀 합격 없음 0.7%, 미진학은 형편·성향·고교 유형(`education.enroll`). 수능 분포 `exam.sd` 0.75 → 0.73.
- 큰 성적표만 카드·'다음 중요 순간까지' 멈춤(`education.report_card`, 로그 `edu_term.big`). '다음 생일까지'는 성적표에서 안 멈춤(`pacing.birthday.skip_logs`, `logMatches`가 추가 필드 비교). 작은 성적표는 한 줄 알림.
- 리포트(인구 1만 + 공부·놀기 200판, 자동 150판, 재능 상위 10%·공부 150판): 공부형 인서울 41.0%·SKY 4.5%·수능 백분위 73.9, 재능 상위 10%·공부형 SKY 16.7%, 놀기형 진학 54.5%, 인구 진학 74.1%·SKY 1.4%·인서울 16.4%, 자동 − 인구 진학 −2.1%p·인서울 +6.3%p. 목표 단언을 교육 리포트에 추가하고 '다음 생일까지 < 다음 중요 순간까지' 단언을 복원.
- 바뀐 인터페이스: `decide`·`enrollIntent`가 `big5`를 받는다, `termZ` 입력에 `talent`(지성 재능 z). 스크린샷 20~20d(고3 성적표·수능 날·성적 발표·합격 챕터), 스크린샷의 가정환경 카드 선택자 수정. 스냅샷 갱신.

## 세션 6.1 — 가계 기반 (claude-code)
- 시스템 추가: `economy`(order 3) — 가구·개인 분리(주인공은 부모 가구 구성원, 용돈·세뱃돈은 개인 돈), 이전 기록, 독립 훅(`economy.independence`), NPC 가구도 같은 규칙. 대차대조표 생성 `src/engine/gen/balance-sheet.js`(구성요소를 먼저 만들고 합산 — 총액 추첨 제거, 건물주형은 투자 부동산·임대소득 필수). 매년 1월 결산(커리어 곡선 `careerStep`·지출·상환·집값·주가·경기) 뒤 소득분위·계층·wealth 재계산.
- 조건식 `household_net_worth` `personal_money` `asset_component` `economy_cycle`, 효과 `transfer`. 버스 `economy_settled` `transfer_made` `household_split`, 로그 `economy_settlement`. 액션 `family.setFinances` `npc.setEconomy`, 셀렉터 `economy.household/person/transfers/market/last`. `docs/EVENTS.md` 14장, DESIGN 15.6.
- 화면: 생성 확인 화면 가구 기준 + 구성 요약(예: '자가 아파트 + 상가 건물'), 나 탭 '우리 집 / 내 돈' 카드, 연간 결산 요약 카드(큰 변화만, 빨리 넘기기 중엔 알림).
- 리포트(1만 시드): 전 연령 평균 순자산 4.51억(목표 4.7억), 소득↔순자산 순위 상관 0.54, 정합성 오류 0, 건물주형 212/212 임대소득. 계층 이동(1000판 × 20년) wealth 바뀜 46.9%. `tests/economy.test.js`, `tests/balance.test.js` 가계 리포트.
- 바뀐 인터페이스: family의 순자산·부채는 생성 때 추첨하지 않고 economy가 채운다(`income_decile` 등은 결산 값). `family.social`·`npc.home`은 출신 사회적 배경(`social`, `balance.economy.social_rank_age`)을 쓴다. `socialRank`·`socialAffinity`가 고정 배경을 본다. 스냅샷 갱신.
- 밸런스: `social_affinity` 성인 단계 `rank_bonus` 7(재벌급) +0.05(재벌급 연인 동질성 68.6% → 79.8%, 52시드 81.0%). 계층 이동 '2단계 이상' 잠정 범위 하한 5% → 3%.

## 세션 6 — 교육 경로 (claude-code)
- 시스템 추가: `education`(order 180) — 학기 성적(지성 계열·공부 초점·학군·사교육·컨디션·랜덤 → 백분위·9등급), 고교 유형(일반·특목·자사·특성화, 확률은 data), 수능·결과 발표·등록/재수(1회)/취업, 대학 7등급(가상 대학 102곳, id 고정), 전공 8계열(재능 추천 + 선택), 학년·졸업, 군 복무 연결점(남자, 18개월). 주인공·NPC 같은 순수 함수. 정의 `data/defs/education.json`, 계산 `balance.education`.
- 조건식 `grade` `school_type` `university_tier` `major_field` `exam_retake` `edu_option` `military`, 효과 `education`, 선택지 `auto_if`(`balance.events.auto_if_weight`). 버스 `edu_term` `edu_high_school` `edu_exam` `edu_exam_result` `edu_decided` `edu_graduated`, 로그 `edu_*`. 이벤트 10개(`data/events/education.json`), `docs/EVENTS.md` 13장.
- 연출: 학기말 성적표 카드, 수능 당일·결과 발표 순간, 합격 챕터 카드(kicker), 나 탭 '학업' 카드(`data/scenes.json` education).
- 밸런스(1만 시드): 진학 71%, SKY 1.8%, 인서울 합계 16.8%, 소득분위↔대학 등급 상관 0.33. 리포트·목표 테스트 `tests/balance.test.js` 교육 리포트, 단위 테스트 `tests/education.test.js`.
- 바뀐 인터페이스: `affiliation`이 `education.standing`을 먼저 묻는다(특수 고교·재수생·군 복무·대학, 소속 라벨 `retake`·`military`). 대학 캠퍼스 추첨은 education으로 이동, 구 도시별 대학 기관은 `deprecated`. NPC 자율 사건 '대학 진학'은 `education.npcCollege`를 따른다. 캘린더 `suneung`은 고3 또는 재수 해. `scenes.pendingEvents`는 대기 선택이 빌 때까지 반복(결과 → 전공 연쇄). 챕터 장면은 `kicker`를 쓴다. 스냅샷 갱신.
- 밸런스 조정: `social_affinity` 초등(7세) `same_class_chance` 0.47 → 0.44(교육 시스템으로 소속이 바뀌어 초등 같은 계층 친구가 57%로 목표 40~55% 밖 → 50%). 플레이 리포트의 '다음 생일까지' 입력 수는 '중요 순간까지'와 같아져(학기말 성적표가 생일 사이에 멈춤) 단언을 `≤`로 완화.

## 콘텐츠 — 중후반·연애 이벤트 75개

- 30대 결혼 생활·육아·중간 연차 20개, 40~50대 입시·부모 돌봄·중년 20개, 60세 이후 은퇴·건강·손주·작별 20개, 10대부터 노년까지의 연애 15개를 추가했다.
- 기존 설렘 이벤트 `evt_romance_glance`의 상한을 평생 12회에서 4회로 낮추고 쿨다운을 120일에서 365일로 늘렸다. 오랜만의 연락, 마감, 검진, 옛 사진, 권태기, 친구 다툼의 평생 상한도 낮췄다. 추가 파일과 작성 규칙은 `docs/EVENTS.md`에 기록했다.
- 30세 이후의 연간 이벤트 추첨 기대치를 6회에서 4.5회로 조정해 ‘다음 중요 순간까지’의 입력 수 기준을 유지했다.

## 국소 패치 — 사람 탭 성별 표시
- `present.personCard`에 `gender`·`genderLabel`(defs/body.sex) 추가, 사람 카드 메타("남 · 14살")와 인물 상세(성별 행)에 표시. 테스트 보강.

## 속도·중후반 구조 보완
- 속도: 0→80세(NPC 100명) 0.93초 → 0.37초(Node 중앙값). 성능 예산 테스트(로컬 0.6초·CI 1.5초) `tests/perf.test.js`, `npm run perf`, 결정성 스냅샷 `tests/determinism.test.js`. 조건 비교식·`ctx.has`·나이 캐시, 이벤트 나이 게이트, 풀 만들기 메모, NPC 가벼운 조회.
- 시스템 추가: `lifeStage`(order 190) — 조건식 `life_stage`, 로그 `life_stage`, 버스 `life_stage_changed`, `data/defs/life_stages.json`. 단계 체인 6개(`data/events/life_stages.json`). 플레이 리포트에 10년 구간별 고유 선택 수(목표 ≥3), `docs/EVENTS.md` 11~12장.
- 빨리 넘기기: '다음 생일까지(1년)' 모드(`balance.pacing.birthday`), 요약 카드 자연어('3개월이 지나갔다 · 30살 가을'). 선택지 표시 확률 = 실제 판정 테스트 `tests/chance.test.js`.
- 바뀐 인터페이스: `present.forwardSummary` → `{ title, when, line, span, turns, reason }`(날짜 범위 없음), 셀렉터 `pacing.birthdayRule`·`relations.focusCost` 추가, `npm test`가 성능 테스트를 따로 돌린다. 스냅샷 갱신(새 시스템·콘텐츠로 결과가 바뀜).

## 콘텐츠 — NPC 풀 100명
- NPC 100명의 고정 프로필을 반영했다. 연애 성향은 성장 후 이성 연애에서 보이는 태도로 작성했다. 지역 유지 계층의 초기 같은 계층 선발 확률을 5%p 낮춰 초등 친구 비율을 보정했다.

## 플레이테스트 보완 — 선택·초점 보존, 빨리 넘기기, 반복 완화, 시트 접근성
- P0 이벤트 선택 유실: 엔진에 턴 막기(`turnGate` → `game.blocked()`, 막힌 `nextTurn()`은 `TURN_BLOCKED` 오류, `{ auto: true }`만 통과). 불러온 뒤 진행 화면이 대기 선택 장면부터 다시, 하단 '선택 이어하기', 답한 직후 즉시 저장, uid 중복 장면 방지. 설정 '선택 자동 결정'.
- P1: 초점 칸 변경·시트 닫기 때 즉시 저장. 공통 시트 접근성(포커스 이동·Tab 가두기·Escape·포커스 복귀·aria 이름).
- 시스템 추가: `pacing`(order 980, 상태 없음) — `fastForward`(다음 중요 순간까지 / 한 학기·3개월, 현재 초점 유지), 멈춤 규칙·작은 턴 기준 `balance.pacing`. 화면: 하단 '⏭ 중요 순간까지'·'▾' 메뉴, 요약 카드, 작은 턴은 기록 한 줄. 턴 연출 계획을 `present.planTurn`으로(UI·리포트 공용).
- 초점: `focus.fill`(남은 칸 비워두기/자동 채우기)·`focus.setFill`·`focus.lastChosen`, 활동 카드 대표 효과 한 줄, 완료·지난번처럼 하단 고정.
- 이벤트: `notice`(상태 알림) 필드, 과로 체인(무거운 아침 → 몸이 보내는 신호 → 멈춘 몸 + 쌓인 피로 알림), 반복 상위 max_times·쿨다운 재조정, 노년 이벤트 5개.
- 검증: `tests/playtest.test.js`(새로고침·닫기·불러오기·uid·초점 복원·빨리 넘기기·작은 턴·남은 칸·과로 체인), 플레이 리포트(버튼 입력 수·전략별 반복·선택 화면 비중·고유 선택 공백 — 목표 밖이면 실패). 스크린샷 17~19(+접근성 검사).
- 바뀐 인터페이스: `nextTurn()`이 대기 선택이 있으면 오류(이전: 다음 턴 시작에 자동 결정) — 진행만 하는 테스트는 `{ auto: true }`로 수정. `scenes.buildScenes`는 `present.planTurn` 결과. 초점 시트 '성향대로' → '지금 채우기'.

## 인물 공통 규칙 — 이름·소속·관계 동질성
- 이성 연애 검증·관계 가드·NPC 연인 성별, 연대별 이름과 성별 사전 확정, 시·도 내 추첨과 생성 취소를 추가했다.
- `affiliation.of/institution`, `socialAffinity.between/rank`, 조건식 `affiliation`·`same_institution`·`social_affinity`를 추가했다. 소속을 주인공·사람 화면에 표시하고 계층별 관계 및 이성 연애 검증을 추가했다. 일반 표본에서 놓치기 쉬운 재벌급은 자연 생성 시드를 별도로 표집해 확인한다.

## 가정환경 세션 — 캐릭터 커스텀 생성 + 가정환경·형편 현실화
- 생성(`src/engine/gen/`): `household.js`(지역 133곳 인구 가중 → 소득분위·상위 구간(파레토 금액)·자산(소득과 상관 0.55)·부채·주거·맞벌이·고용·직업 분야·학력·계층·wealth 요약), `family.js` 재작성(형제·조부모·한부모/조손·양육·분위기·돌봄·체질·반려동물, 재능-형편 상관 약 0.35, 부모 역생성), `custom.js`(커스텀 설정 검사: 재능·환경 포인트 따로, 자유 모드·free_only 잠금). 금액은 2027년 기준 만 원 고정.
- family 시스템: 조건 16종(city housing parenting family_mood siblings income_decile income_tier family_class dual_income care constitution pet family_type grandparents_live_with lives_together opportunity), 효과 `family_change`(묶음 7종 + 연산, 이벤트는 아직 없음), 성장 보너스·초점 예산·홈 효과, 동생 출생 예약. 버스 `family_changed`·`school_transferred`, 로그 `family`.
- 데이터: `defs/regions.json`(새), `defs/family.json` household(분포·금액·NPC 개연성 규칙 `npc_rules`), `balance.json` family.env·home_effects·reverse·custom. NPC family 새 필드는 선택(없으면 기본값) + 개연성 검사(지역·분위·계층 인원 한도) — 채우는 규칙 `docs/NPC_FIELDS.md`(새). `data/npcs.json`은 그대로.
- 화면: 새 게임 생성 마법사(기본→재능→성격→신체→가정→확인, 항목별·전부 랜덤, 자유 모드), 나 탭 가정환경 카드. 스크린샷 00a~00g·05b.
- 바뀐 인터페이스: `newGame({ seed, preset })`, `family.parents`는 함께 사는(=있는) 부모만 → 유전용 `family.geneticParents` 추가, `family.info` 필드 확장, `focus.allowance` 기준이 wealth → income_decile(데이터), `defs/npc.json` 역할 sibling·grandparent와 부모 접촉 규칙 `lives_together`. schemaVersion 4(옛 세이브 초기화).
- 검증: 형편 리포트(시드 1만, 목표 범위 밖이면 실패), 포인트·자유 모드 0→80 스모크, `tests/family-env.test.js`.

## 세션 5 통합 보완 — 연애·만남·반복·판정 밸런스
- 연애·만남: 효과·조건 `relation.attraction`(끌림 0에서 연애 시작), 끌림 있는 사람 자동 사람 초점 가중(`balance.relations.focus.romance`, 외향·개방). 이벤트 `npc.from: "new"`(풀에서 새 사람, 없으면 오래 끊긴 지인과 재회 — npc `recruitable`·`recruit`, 버스 `npc_reunited`), 역할 `coworker` `club` `introduced`, `npc.gender` opposite/same·`npc.age`. 이벤트 파일 `romance.json` `meet.json` `midlife.json`. 이벤트 `npc.group`은 사람 탭 묶음 기준.
- 반복: 이벤트 `max_times`, 가중치 감쇠(`repeat_decay`·`repeat_floor`). focus 부담 누적(`balance.focus.burden`, 몰빵 스트레스 60~80). heavy_morning은 야근 체인으로.
- 판정: 확률 하한·상한(15~90%), 말 난이도(나이 곡선 + 단계), 체인 `context` + `check.context_bonus`, 음수 관계 완화. 로그 `event`·`event_resolved`에 `chance`. relations: 이벤트 효과로 수치가 바뀌어도 단계 즉시 재평가(하강 포함).
- 검증: `eventReport`(나이대별·이벤트별·연애·선택지 성공률) + 목표 범위 테스트, 정합성·메커니즘 테스트 `tests/events-balance.test.js`. `docs/EVENTS.md` 갱신. 화면 변경 없음. `data/npcs.json`은 그대로(10명).

## 세션 5-2 — 이벤트 화면·체인 연출·건너뛰기 요약·기록
- 턴 연출에 이벤트 장면: 상황 → 선택지(성공 %) → 결과(성공/실패 배지·흔들림 + 능력치·상태·관계 변화 하이라이트). 체인은 같은 인물 + "이어서"·앞 단계 제목·"이야기는 이어진다…". 여러 주 건너뛴 턴은 요약 카드 한 장.
- 기록: 기록 탭 중요 사건 카드(이벤트 `album: true` → `events.album` 셀렉터, 엔진 최소 추가), 최근 턴 카드 이벤트 칩, 인물 상세 함께한 일에 이벤트(relations가 `event_resolved` 구독, history kind `event`). `event_resolved` payload에 `chain` 추가.
- 데이터: 이벤트 `icon`·`album` 필드, `balance.events.album_max`(선택), `scenes.json` lines(event_*, quiet_skip)·people(appearance_min_age, event 템플릿).
- 정리: 사람 초점 에너지 정수(부모 0.5→1, 선생님 1.5→2, 비용 스키마 integer), 15살 미만 인물 외모 태그 숨김. 디버그 '이벤트 띄우기'. 스크린샷 12~16(이벤트·체인·건너뛰기·사건 카드·함께한 일).

## 세션 5-1 — 이벤트 엔진 + 속도 개선
- 속도: 스모크 timeout 30초, time 캘린더(음력 포함) 연도별 캐시, focus 자동 배분·한도 계산 캐시, relations 단계 재평가 생략, `ctx.select` 경로 캐시. 0→80세 약 2.5초 → 1.1초(로컬).
- 시스템 추가: `events`(order 200) — 조건·가중치·쿨다운 선발(포아송, `balance.events`), 2~4단계 체인(촘촘 모드), 선택지 판정(능력치+관계+랜덤), 인물 대상(`npc` 규칙·스코프), 성향 자동 결정. 조건 `event_seen`, 버스 `event_shown`·`event_resolved`, 로그 `event`·`event_chain_broken`.
- time: 별일 없는 성인기 여러 주 건너뛰기(`turn_units[].skip`, 기간 로그 `units`). relations: 사람 초점 받은 턴 `last_focus`. 시스템 `schemas`가 함수(data → 스키마)도 받음.
- 데이터: `data/events/` 샘플 20개(나이대 4 + 관계 체인 2). 문서 `docs/EVENTS.md`(GPT 대량 생성용). 화면: 이벤트 선택 화면(성공 %)·결과 장면.

## 세션 4-2 — 사람 탭·인물 상세·사람 초점
- 사람 초점: 실제 인물이 초점 칸 대상(`relations.focusTargets`), 사람별 비용(`defs/npc.json` roles[].focus), 초점 받은 사람 친밀·신뢰↑(`person_focused` 처리, `balance.relations.focus`). 부모·자동 배분에 가족·친구 포함. focus는 칸 검사 반복 중 대상·한도를 한 번만 계산(`batch`).
- 엔진 추가(최소): `relations.focusTargets`·`relations.history` 셀렉터, 관계별 함께한 일 `history`, `npc.brief` 셀렉터(능력치 계산 없는 가벼운 인물 정보). `relations.groups`의 친구 묶음은 역할과 무관하게 우정 단계로(인터페이스 동일).
- 화면: 사람 탭(가족/친구/아는 사람), 인물 상세 시트, 초점 그리드 사람 칸, 진행 탭 사람 장면·칩, 관계 이정표 5개. 데이터 `scenes.json` people, `lines.people`. '사람(준비 중)' 제거.
- 스크린샷: 사람 초점(04b·04c), 사람 탭(09·11), 인물 상세(10·10b).

## 세션 4-1 — 관계·가족·NPC(엔진)
- 시스템 추가: `family`(order 2, 부모 생성), `npc`(400, 풀 선발·역할·등급·자율 사건), `relations`(410, 3축·단계·갈등·감소). 코어 `core/scope.js`(인물 스코프).
- 데이터: `defs/relations.json`, `defs/npc.json`, `defs/family.json`, `npcs.json`(샘플 10명, 스키마 18.1 검증), `balance.json`의 `family`·`relations`·`npc`.
- 주인공 생성을 부모 유전으로 교체(`gen/protagonist.js`, `gen/family.js`, 공통 `gen/people.js`). 부모 초점 성향은 부모 성격·형편 기반.
- 조건식·효과식: `npc`, `relation`, `relation_stage`(조건), `npc`, `relation`(효과). 로그: `npc_met` `npc_tier` `npc_event` `relation_stage` `relation_conflict`.
- UI 변경 없음(사람 탭·사람 초점은 4-2).

## UI 개편 — 모바일 "게임 화면"
- 화면 구조: 상단 주인공 카드 + 하단 탭(진행/나/사람(준비 중)/기록/메뉴, `src/ui/tabs` 레지스트리) + 공통 컴포넌트(`src/ui/components`)·디자인 토큰(`tokens.css`)·생애 테마 5종.
- 턴 연출(기간 → 일정·이정표 → 성장 결과, 장 타이틀, 빠르게 보기), 정수 표시·하이라이트 최대 3개·카운트업·토스트. 표현 계층 `src/narration/present.js`, 연출 데이터 `data/scenes.json`.
- 초점 3열 그리드 시트, 부모님 시기 문구, 나 탭, 기록 탭(인생 앨범). 디버그 정보는 메뉴 › 디버그로 이동.
- 에셋 자리: `data/assets.json`(54개) + `public/assets/` 자동 교체, `docs/ASSETS.md`. 스크린샷 스크립트 `npm run shots`.
- 엔진 추가(밸런스·RNG 영향 없음): `profile.name`/`profile.setName`, 기록 전용 `milestones` 시스템(order 950, `data/milestones.json`, 이벤트 `milestone_achieved`, 로그 `milestone`).

## 밸런스 패치 1 — 초점이 성장의 주된 원인이 되게
- 자연 성장 2.0 → 0.6점/년(12세 이후 감소), 초점 활동 성장 base ×0.45, 외모 자연 성장 8 → 30(선천 능력이 나이 상한을 따라가도록).
- 감소 규칙 추가(`balance.stats.decay`, stats 시스템): 20세 이후 1년 넘게 안 쓴 능력치는 실효상한 × 0.35를 향해 서서히 감소. `stats.grow` 액션이 쓰인 능력치를 표시(`state.stats[id].idle`, 기존 세이브는 initState가 채움 → 스키마 버전 유지).
- 상태값: 행복·스트레스 회귀 속도 1.5·2.0 → 1.0, 공부·학원 스트레스↑ 행복↓, 놀기·휴식·운동 반대로 강화.
- 밸런스 리포트 테스트 `tests/balance.test.js`(시드 12개, CI) + `npm run balance`(시드 40개). 40시드 35세: 집중 85~91%, 비집중 34~44%, 자동 전체 63%.

## 세션 3 — 초점·자원·슬롯
- 시스템 추가: `focus`(order 100). 데이터: `defs/focus.json`(활동 9종 + 사람 슬롯), `balance.json`의 `focus`(칸·고정 일정·선택권·에너지·용돈·부모 성향).
- 자원 3종(시간 칸·에너지·월 예산), 단계별 선택권(부모/일부/직접), 부모·성향 자동 배분, 에너지 초과 스트레스. 결과는 `stats.grow`·`status.change` 액션으로 연결(stats 코드 변경 없음).
- 인터페이스 추가: `ctx.has(path)`. 바뀐 인터페이스: `createNarrator(templates, { names })`(이름 사전 인자 추가, 호출부 모두 수정), 서술 형식 `names`·`gains`.
- UI: 하단 초점 바, 초점 선택 시트(슬롯·활동 카드·자원 막대·이전 배분 유지). `SCHEMA_VERSION` 3.

## 세션 2 — 능력치·신체·성격·상태
- 시스템 추가: `profile`(1, 성별), `personality`(5), `stats`(300), `status`(310), `body`(320). `time`에 `ageExact` 셀렉터 추가.
- 데이터: `defs/stats.json`(12종·5계열), `defs/personality.json`, `defs/status.json`, `defs/body.json`, `age_curves.json`, `balance.json`의 stats·status·gen.
- 성장 공식(실효상한 = 재능 × 나이 상한), 자연 성장, 상태값 회귀, 신경성 스트레스 보정. 주인공 생성은 `src/engine/gen/protagonist.js`로 분리.
- 조건식·효과식: `stat` `talent` `personality` `state` `height` `sex`. 스키마 검증기에 `keyId`/`keyRef` 추가. 곡선 유틸 `core/curves.js`, `rng.normal`.
- UI: 상단 상태값 요약, 스탯 화면. `SCHEMA_VERSION` 2(기존 세이브 초기화). GitHub Actions 최신 버전(node24).

## 세션 1 — 프로젝트 뼈대
- Vite + 바닐라 JS, Vitest, GitHub Actions(모든 브랜치 테스트·빌드, main은 GitHub Pages 배포).
- 엔진 코어: 단일 state, 시스템 레지스트리·턴 파이프라인(`order`), 이벤트 버스, 시드 RNG(state에 저장), 조건식·효과식(핸들러 등록), 데이터 로더·스키마 검증.
- 시스템: `flags`(order 0), `time`(order 900). 데이터: `balance.json`, `calendar.json`, `narration/ko.json`.
- 세이브: IndexedDB 자동 저장, schemaVersion 다르면 초기화, JSON 내보내기/불러오기. 최소 모바일 UI, 디버그 메뉴.
