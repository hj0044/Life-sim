# 이벤트 버스 이름 목록

시스템 간 통신에 쓰는 이벤트. 새 이벤트를 만들면 여기에 추가한다. 이름은 바꾸지 않는다.
구독: 시스템 정의의 `on: { name(state, payload, ctx) {} }` 또는 `game.on(name, fn)`(UI).
아직 없는 시스템과는 `ctx.has('system.selector')`로 느슨하게 연결한다(예: focus → `relations.focusTargets`).

**턴 막기(`turnGate`, 플레이테스트 보완)**: 시스템 정의의 `turnGate(state, ctx) → 사유 문자열 | null`. 하나라도 사유가 있으면 `game.nextTurn()`(자동 결정 턴 `{ auto: true }` 제외)이 진행하지 않고 오류(`code: 'TURN_BLOCKED'`)를 낸다. `game.blocked()` → `{ system, reason } | null`. 지금: events `events_pending`(선택을 기다리는 이벤트).
**빨리 넘기기**: `fastForward(game, { mode: 'moment' | 'span' | 'birthday', stopWhen })`(`systems/pacing.js`, 상태 없음). 새 버스 이벤트 없이 `log_added`를 모아 반환한다. 멈춤 사유 `reason`: `pending` · `custom`(stopWhen 반환값, UI는 `chapter`) · `log:<type>` · `enter` · `status` · `stat` · `focus` · `span` · `birthday`(다음 생일 도착) · `max`.

관계 기록의 `history`(함께한 일) 항목: `{ kind, turn, age, ... }` — kind `met`(role) · `event`(id, choice, result, chain — 이벤트 등장) · `stage`(id=축, from, to, from_name, to_name, up) · `conflict`(id, conflict_name | from) · `npc_event`(life=사건 종류, variant, event, partner?, region?).

| 이름 | 보내는 곳 | payload | 설명 |
|---|---|---|---|
| `game_started` | core | `{ seed }` | 새 게임 시작 |
| `game_loaded` | core | `{}` | 세이브 불러옴 |
| `state_changed` | core | `{}` | 턴/액션 후 화면 갱신용 |
| `turn_started` | core | `{ turn }` | 턴 시작(시스템 onTurn 전) |
| `turn_ended` | core | `{ turn }` | 턴 끝(모든 onTurn 후) |
| `log_added` | core | 로그 항목 | 구조화 로그 추가됨 |
| `flag_added` | flags | `{ flag }` | |
| `flag_removed` | flags | `{ flag }` | |
| `date_changed` | time | `{ from, to, unit }` | 날짜가 넘어감 |
| `age_changed` | time | `{ from, to }` | 만 나이 바뀜 |
| `calendar_event` | time | `{ id, date, age }` | 이번 턴에 지나간 캘린더 일정(`when` 통과한 것) |
| `dense_changed` | time | `{ active, reason }` | 촘촘 모드 사유 추가/제거 |
| `focus_committed` | focus | `{ slots }` | 이번 턴 초점 배분 확정(onTurn) |
| `focus_applied` | focus | `{ gains, status, overuse }` | 초점 결과 반영 끝 |
| `person_focused` | focus | `{ target, years }` | 사람 초점 칸이 있었음 → relations가 친밀·신뢰↑(접촉) |
| `stats_changed` | stats | `{ deltas }` | `stats.add`로 능력치 직접 변경 |
| `status_changed` | status | `{ deltas }` | 상태값 변경(`status.change`) |
| `personality_changed` | personality | `{ deltas }` | Big5 변경 |
| `milestone_achieved` | milestones | `{ id, turn, date, age }` | 이정표 달성(기록 전용, 한 번씩) |
| `npc_met` | npc | `{ id, role }` | 인물 첫 만남(배경 → 주변). relations가 관계를 만든다 |
| `npc_tier_changed` | npc | `{ id, from, to }` | 등급 승격·강등 |
| `npc_life_event` | npc | `{ id, kind, event, variant, partner?, region? }` | NPC 자율 사건(진학·연애·이별·이사) |
| `relation_created` | relations | `{ id }` | 관계 생김(가족은 새 게임 때) |
| `relation_changed` | relations | `{ id, intimacy, trust, romance }` | `relations.change`로 수치 변경 |
| `relation_stage_changed` | relations | `{ id, axis, from, to }` | 우정·연애 단계 변화(axis: friend/romance) |
| `relation_conflict_changed` | relations | `{ id, from, to }` | 갈등 상태 진입/해제(to=null이면 해제) |
| `relation_sentiment_changed` | relations | `{ id, from, to }` | 감정(warm rival feud grudge neutral) 변화(세션 6.5) |
| `relation_recall_changed` | relations | `{ id, from, to }` | 망각 단계(active fading forgotten) 변화(세션 6.5) |
| `favor_asked` | relations | `{ id, kind, granted, reserved }` | 부탁 결과(세션 6.5-2, reserved = 세션 7 훅 job_referral·emergency_cash) |
| `circle_opened` `circle_closed` | circles | `{ id, kind }` | 모임 생김/닫힘(반 → 졸업 때 동창 alumni로) |
| `circle_joined` | circles | `{ id, kind, npc }` | 모임에 사람이 들어옴 |
| `rumor_started` | circles | `{ id, about, kind, tone }` | 소문 시작(about = hero 또는 NPC id, tone −1/0/+1) |
| `introduced` | circles | `{ id, via, reunion }` | 친구의 소개로 만남(via = 이어 준 사람, reunion = 이미 알던 사람). relations가 함께한 일에 남긴다(세션 7-1) |
| `romance_breakup` | romance | `{ id, reason, by }` | 이별 사유 기록(by = hero/them/unknown) |
| `cheating_started` `cheating_discovered` | romance | `{ id, by, partner, with }` | 바람 시작·발각(by = hero 또는 바람피운 NPC) |
| `marriage_cheating_discovered` | romance | `{ id, by, partner }` | 결혼 뒤 외도 발각 — 이별 없이 세션 8 이혼 규칙으로 |
| `event_shown` | events | `{ uid, id, npc }` | 이벤트 발생(선택 전, 이벤트 `effect` 적용 후) |
| `event_resolved` | events | `{ uid, id, npc, choice, result, chain, chance }` | 선택 결과 반영 끝(result: success/fail/null, chance: 판정 확률 또는 null). relations가 등장 인물의 함께한 일에 남긴다 |
| `life_stage_changed` | lifeStage | `{ id, entered, age }` | 인생 단계 진입(entered=true)/이탈(턴 끝에 평가) |
| `npc_reunited` | npc · relations | `{ id, role?, trigger?, source? }` | 만남 이벤트(`npc.recruit`)가 이미 만난 사람을 새 역할로 다시 데려옴(relations가 연결 추가 + 재회 처리), 또는 relations 재회(`source: 'relations'`, trigger: class_reunion sns chance ritual introduction) |
| `family_changed` | family | `{ kind, changed }` | 가정 변화(`family_change` 효과). kind: 묶음 id 또는 null, changed: 바뀐 항목 { 키: [전, 후] } |
| `school_transferred` | family | `{ city }` | 가정 변화로 전학(`transfer`) |
| (`npc_met`) | family | `{ id, role }` | 동생이 태어남(role `sibling`) — relations가 관계를 만든다 |
| `edu_term` | education | `{ ay, term, stage, year, z, pct, grade, study, big }` | 주인공 학기말 성적 확정(big: 큰 성적표, DESIGN 13.2) |
| `edu_high_school` | education | `{ type, ok }` | 주인공 고교 유형 확정(ok=원한 유형 합격) |
| `edu_exam` | education | `{ pct }` | 수능 응시(백분위) |
| `edu_exam_result` | education | `{ pct, tier }` | 수능 결과 발표(tier=합격 가능한 최고 등급 또는 null) |
| `edu_decided` | education | `{ choice, tier? }` | 진학 결정(enroll/retake/work) |
| `edu_graduated` | education | `{ tier }` | 대학 졸업 |
| `economy_settled` | economy | `{ year, cycle }` | 매년 1월(캘린더 `new_year`) 모든 계산 대상 가구 결산 끝 |
| `transfer_made` | economy | `{ year, kind, from, to, amount }`(만 원) | 가구 ↔ 주인공 개인 이전(용돈·세뱃돈·효과 `transfer`) |
| `household_split` | economy | `{ kind, household }` | 독립 훅(`economy.independence`: move_out·marriage·dorm). 실제 독립 흐름은 세션 7·8 |
| `work_status_changed` | jobs | `{ from, to }` | 일 상태 변화(student·military 전환은 교육 로그가 말하므로 job_seeking·employed·unemployed·leave·retired만, 세션 7①) |
| `job_started` `job_ended` | jobs | `{ job, employer, rank }` / `{ job, reason }` | 직장 기록 생김·끝남(`jobs.employ`/`jobs.quit`. 진입·승진 흐름은 7②) |
| `part_time_started` `part_time_ended` | partTime | `{ uid, kind }` / `{ uid, kind, reason }` | 알바 시작·끝(reason: quit fired closure season_end status hours event) |
| `income_earned` | partTime·jobs·money → economy | `{ kind, amount, source, gross? }`(만 원) | 주인공 개인 돈 입금(알바·월급 실수령 — `kind: 'salary'`, `gross` 세전(세션 7③), 실업급여 `kind: 'unemployment'`)(economy가 `people.hero.cash`에 더함) |
| `money_spent` | jobs·health → economy | `{ kind, amount }`(만 원) | 주인공 개인 돈 지출(창업 자본 등, 세션 7②. 생활비는 7③) |
| `military_judged` `military_scheduled` `military_started` `military_discharged` | military | `{ grade, kind }` / `{ plan, start }` / `{ kind }` / `{ kind }` | 병역 판정·입대 시기 확정·입대·전역(세션 7③, 14.12-4) |
| `home_moved` `home_choice` | housing | `{ tenure, city, independent, first }` / `{ kind, reason, choice }` | 이사(첫 독립이면 first)·주거 선택 결과(독립·근무지 변경·만기·청약, 세션 7③ 15B) |
| `health_changed` | health | `{ kind: 'condition'\|'burnout'\|'depression', id, stage, from }` | 질병 발생·번아웃·우울감 단계 변화(세션 7③ [B], 9.1). 병원비는 `money_spent` kind medical |
| `job_wish_changed` | jobs | `{ from, to }` | 꿈꾸는 직업 바뀜(세션 7②) |
| `job_applied` `job_result` | jobs | `{ job, route }` / `{ job, pass, route }` | 공채 지원·결과(면허·바로 시작은 지원 즉시 결과) |
| `job_prep_changed` `job_exam` | jobs | `{ job, on }` / `{ job, pass, tries }` | 시험 준비 시작·중단, 시험 응시 결과 |
| `job_evaluated` `job_promoted` | jobs | `{ grade, job }` / `{ rank, job }` | 연간 인사평가·승진(세션 7② — 매년 1월, 14.6) |
| `job_offer` | jobs | `{ job, employer, salary }` | 이직·스카우트 제안(합격 목록에 비교 카드) |
| `job_transfer` | jobs(rotation 모듈) | `{ dept, city, city_changed }` | 순환 발령 |
| `housing_choice_hook` | jobs(rotation 모듈) | `{ reason, city, from }` | 근무 도시가 바뀜 → 주거 선택 훅(15B, 세션 7③이 받음 — 강제 이사 없음) |
| `job_leave` | jobs | `{ on, kind }` | 휴직 시작·끝(육아휴직 등은 세션 7③·8 훅) |
| `edu_track` `edu_license` | education | `{ track, grad? }` / `{ track, ok, tries }` | 전문 트랙 진입(13.4)·국가시험 결과(세션 7②) |

## 조건식·효과식 키

| 키 | 시스템 | 조건 예 | 효과 예 |
|---|---|---|---|
| `all` `any` `not` `chance` `turn` | core | `{ "any": [{...}] }` | — |
| `seq` `log` `emit` | core | — | `{ "emit": "x" }` |
| `flag` `flags_any` `flags_none` / `flags_add` `flags_remove` | flags | `{ "flag": "in_school" }` | `{ "flags_add": ["x"] }` |
| `age` `month` `season` `school_stage` `school_year` `dense` | time | `{ "age": [15, 40] }` | — |
| `sex` | profile | `{ "sex": "F" }` | — |
| `personality` | personality | `{ "personality": { "extraversion": ">=60", "tags": "의리" } }` | `{ "personality": { "openness": 2, "tags_add": ["의리"] } }` |
| `stat` | stats | `{ "stat": { "logic": ">=50", "intellect": ">=40" } }` (계열 id = 평균) | `{ "stat": { "logic": 3 } }` |
| `talent` | stats | `{ "talent": { "looks": ">=70" } }` | `{ "talent": { "logic": 1 } }` |
| `state` | status | `{ "state": { "health": "<30" } }` | `{ "state": { "stress": 10 } }` (증가 시 신경성 보정) |
| `height` | body | `{ "height": ">=180" }` (현재 키) | `{ "height": 2 }` (최종키 +2cm) |
| `npc` | npc | `{ "npc": { "id": "npc_001", "met": true } }` · `{ "npc": { "role": "classmate", "count": ">=2" } }` · 스코프 `{ "npc": { "moved": false } }`. 필터: id role group tier generation gender met family age age_offset moved partner college school former_colleague(떠난 직장의 동료 — 지금 직장·알바 동료가 아니면 true, 세션 7 검수 S7-08) | `{ "npc": { "id": "npc_001", "meet": true } }` · `{ "npc": { "tier": "core" } }` |
| `relation` | relations | `{ "relation": { "target": "npc_001", "friend_stage": ">=friend" } }` · `{ "relation": { "target": "any", "romance_stage": "lover" } }` · `count` · 스코프(target 생략). 필드: intimacy trust romance their_intimacy their_romance friend_stage romance_stage friend_peak romance_peak conflict flag flags_none since_contact tie compat_tags sentiment recall memory one_sided | `{ "relation": { "target": "npc_001", "intimacy": 5, "trust": -20, "romance_stage": "lover", "memory": "saved_me", "cause": "favor" } }` — 전역 dating·engaged·married는 `romance_stage`로만(파생). 변화마다 원인(cause: contact event personality rumor favor time ritual, 이벤트 효과 안은 event) |
| `city` `housing` `parenting` `family_mood` `siblings` `income_decile` `income_tier` `family_class` `dual_income` `care` `constitution` `pet` `family_type` `grandparents_live_with` `lives_together` `opportunity` | family | `{ "city": { "school": ">=4" } }` · `{ "income_decile": [1, 3] }` · `{ "siblings": { "older": ">=1" } }` · `{ "opportunity": 0.3 }`(형편 배수 확률) — 값은 `docs/EVENTS.md` "가정환경 조건" | `{ "family_change": { "kind": "job_loss" } }` · `{ "family_change": { "income_mult": 1.2, "mood": -1 } }` |
| `event_seen` | events | `{ "event_seen": "evt_x" }` · `{ "event_seen": { "evt_x": ">=2" } }` 본 적 있는지·횟수 | — |
| `relation_stage` | relations | `{ "relation_stage": { "friend": ">=2", "lover": true, "broken": ">=1" } }` 그 단계 이상(갈등은 그 상태)인 사람 수 | — |
| `tie` `sentiment` `one_sided` `memory` `recall` | relations | 스코프 인물 단축(세션 6.5): `{ "tie": "coworker" }` · `{ "sentiment": ["rival", "feud"] }` · `{ "one_sided": "me" }`(내 짝사랑, them = 상대 짝사랑, true = 어느 쪽이든) · `{ "memory": "first_love" }` · `{ "memory": { "first_love": ">=30" } }` · `{ "recall": "fading" }` | — |
| `reunion` | relations | 스코프 인물 `{ "reunion": true }`(재회 뒤 다시 보는 기간) · `{ "reunion": "class_reunion" }`(그 계기로 재회한 적) | — |
| `relation_cause` | relations | 스코프 인물의 최근(window_turns) 변화 원인 `{ "relation_cause": "rumor" }` · `{ "relation_cause": { "cause": "event", "ref": "evt_x" } }` | — |
| `relation.favor` | relations | 스코프 인물 은혜 잔고 `{ "relation": { "favor": ">=10" } }`(세션 6.5-2) | `{ "ritual": { "kind": "funeral", "attend": true } }` · `{ "ask_favor": "help" }` · `{ "reunite": "class_reunion" }` |
| `circle` `circle_reputation` `rumor` | circles | `{ "circle": { "kind": "club", "member": true } }` · `{ "circle_reputation": { "class": "<=-20" } }` · `{ "rumor": { "tone": "<0", "heard": true } }` | `{ "circle_reputation": { "kind": "club", "amount": 8 } }` · `{ "rumor": { "about": "hero", "kind": "kind_act" } }` |
| `romance_mood` `cheating` `heartbreak` `breakup_reason` | romance | `{ "romance_mood": { "boredom": ">=60" } }` · `{ "cheating": true }` · `{ "heartbreak": ">=30" }` · `{ "breakup_reason": "boredom" }` | `{ "romance_mood": { "boredom": -30 } }` · `{ "break_up": "boredom" }` · `{ "cheating_discover": true }` |
| `trait_pair` | relations | 궁합 규칙용 주인공·스코프 인물 Big5 `{ "trait_pair": { "both": { "extraversion": ">=60" } } }` · `either` · `diff`(차이) · `me` · `them` | — |
| `life_stage` | lifeStage | `{ "life_stage": "midlife" }` · `["retirement", "elder_health"]`(하나라도) · `{ "midlife": true, "parenting": false }` — 단계 정의 `data/defs/life_stages.json` | — |
| `grade` `school_type` `university_tier` `major_field` `exam_retake` `edu_option` `military` | education | `{ "grade": "<=3" }`(최근 학기 등급, 1이 최고) · `{ "grade": { "pct": ">=80" } }` · `{ "school_type": ["special", "autonomous"] }` · `{ "university_tier": "any" }` · `{ "major_field": "engineering" }` · `{ "exam_retake": true }`(지금 재수 중) · `{ "edu_option": "retake" }`(결정 중 고를 수 있음) · `{ "edu_option": { "plan": "enroll" } }`(자동 결정 계획) · `{ "military": "serving" }` — 스코프 인물에도 같은 규칙(`edu_option` 제외). 값은 `docs/EVENTS.md` 13장 | `{ "education": { "decide": "enroll" } }` · `{ "high_school": "special" }` · `{ "major": "fit1" }` · `{ "term_bonus": 0.15 }`(다음 학기 성적 z, ±1) |
| `household_net_worth` `personal_money` `asset_component` `economy_cycle` | economy | `{ "household_net_worth": ">=100000" }`(가구 순자산, 만 원 — NPC 스코프면 그 사람의 부모 가구) · `{ "personal_money": ">=100" }`(주인공 개인 돈, 만 원) · `{ "asset_component": "realty" }` / `["realty", "business"]`(하나라도) / `{ "realty": true, "mortgage": false }` · `{ "economy_cycle": "recession" }`. 기존 `income_decile` `wealth` 등 family 조건은 세션 6.1부터 연간 결산 값 기준 | `{ "transfer": { "kind": "tuition", "amount": 400 } }`(가구 → 주인공 개인, 만 원. `"to": "household"`면 반대) |
| `work_status` `job` `part_time` `part_time_slots` `part_time_exp` `vacation` | jobs · partTime | `{ "work_status": "job_seeking" }` / `["unemployed", "leave"]` · `{ "job": true }` / `"job_banker"` / `{ "family": "finance" }` · `{ "part_time": true }` / `"pt_cafe"` · `{ "part_time_slots": ">=1" }` · `{ "part_time_exp": { "service": ">=6" } }`(개월) · `{ "vacation": true }`(1~2월·7~8월) — 세션 7① | `{ "part_time_quit": true }` / `"pt_cafe"`(이벤트로 알바 끝 — 임금 체불 등) |
| `job_family` `rank` `employer_type` `evaluation` `job_module` `work_style` `job_wish` `job_prep` `job_seek` `edu_track` | jobs · education | `{ "job_family": "finance" }` · `{ "rank": { "min": "manager" } }` · `{ "employer_type": "large" }` · `{ "evaluation": ["S", "A"] }` · `{ "job_module": "transfer" }`(모듈 id 또는 이벤트 태그) · `{ "work_style": "shift" }` — 세션 7②, 값은 `docs/EVENTS.md` 16장 | `{ "job_eval_bonus": 0.3 }`(올해 평가 z) · `{ "job_quit": "quit" }` |

**선택지 `auto_if`(세션 6)**: 조건이 참이면 자동 결정 가중치 × `balance.events.auto_if_weight`(40). 시스템이 정한 기본 계획을 자동 결정이 따르게 할 때 쓴다(교육 결정 이벤트).

**스코프**: 인물별 규칙(단계·갈등·만남·접촉·승격·자율 사건, 이벤트 등장 인물)을 평가할 때 `npc`·`relation`의 대상을 생략하면 "지금 계산 중인 사람"(`src/engine/core/scope.js`). 스코프 밖에서 대상을 생략한 `npc`는 "그런 사람이 1명 이상".

## 구조화 로그 타입

엔진은 문장을 만들지 않는다. `ctx.log({ type, ... })`로 남기고 `src/narration`이 `data/narration/ko.json` 템플릿으로 문장을 만든다.

| type | 필드 | 보내는 곳 |
|---|---|---|
| `game_new` | `seed` | core |
| `born` | `date` | time |
| `period` | `from, to, unit, age, grade, units` | time (턴 구분선, units = 건너뛰기로 묶인 기본 단위 수) |
| `calendar` | `id, name, date, age, grade` | time (`log: true`인 일정) |
| `focus_result` | `id`(=mode: parent/partial/player), `slots`(활동 id 배열), `gains`({능력치: 증가량}), `status`({상태: 변화}), `overuse` | focus |
| `milestone` | `id, name, age` | milestones (`data/milestones.json` 이정표 달성) |
| `npc_met` | `id`(=역할), `npc, name, role_name` | npc |
| `npc_tier` | `id`(=새 등급), `npc, name, from, tier_name` | npc |
| `npc_event` | `id`(=college/college_skip/dating/breakup/move), `kind, event, npc, name`, (`partner` \| `region`) | npc |
| `relation_stage` | `id`(=축 friend/romance), `npc, name, from, to, from_name, to_name, up, turning_point { cause, ref }` | relations |
| `relation_conflict` | `id`(=갈등 id 또는 cleared), `npc, name, conflict_name \| from` , `turning_point` | relations |
| `relation_sentiment` | `id`(=감정), `npc, name, from, turning_point` (아이콘 있는 감정만: rival feud grudge) | relations (세션 6.5) |
| `relation_reunion` | `npc, name, trigger` (class_reunion sns chance ritual introduction) | relations (세션 6.5) |
| `relation_favor` | `id`(=부탁 종류), `npc, name, granted` | relations (세션 6.5-2) |
| `relation_ritual` | `id`(=의례), `npc, name, attend` | relations (세션 6.5-2) |
| `circle_formed` | `id, kind, name, count` (단톡방) | circles (세션 6.5-2) |
| `circle_introduction` | `npc, name, via, via_name, reunion` | circles (세션 6.5-2) |
| `romance_breakup` | `id`(=사유), `npc, name, reason_name, by` | romance (세션 6.5-2) |
| `romance_cheating_discovered` | `id`(hero = 주인공이 들킴 / partner = 연인 바람), `npc, name, with_name, via` | romance (세션 6.5-2) |
| `romance_jealousy` | `npc, name` (질투가 처음 넘칠 때) | romance (세션 6.5-2) |
| `event` | `id, uid, npc, choice, result, auto, chain, chance` | events (선택 결과. 문구는 이벤트 데이터 text) |
| `event_chain_broken` | `id, chain, npc` | events (예약된 체인 단계 조건 불충족) |
| `life_stage` | `id, entered, name, age` | lifeStage (인생 단계 진입·이탈) |
| `family` | `id`(=변화 kind 또는 change / sibling_born), `changed` 또는 `npc, name, title` | family (가정 변화·동생 출생) |
| `edu_term` | `stage, year, term, pct, grade, prev, big` | education (학기말 성적표 — `big`이면 카드·'다음 중요 순간까지' 멈춤, 아니면 요약 한 줄. 규칙 `balance.education.report_card`) |
| `economy_settlement` | `id`(big·quiet), `year, income, income_before, net, net_before, decile_from, decile_to, wealth_from, wealth_to, class_from, class_to, events, cycle, cycle_from, big` | economy (연간 결산 — big일 때만 요약 카드) |
| `edu_high_school` | `id`(=유형), `want, ok, institution` | education |
| `edu_exam` | `pct, grade, retake` | education (수능 당일) |
| `edu_exam_result` | `pct, grade, tier, hope, retake` | education (결과 발표) |
| `edu_admit` | `tier, institution, major` | education (합격 챕터) |
| `edu_retake` / `edu_work` | `pct, tier` | education (재수·취업 결정) |
| `edu_major` | `id`(=전공 계열) | education |
| `edu_military` | `id`(=start/end), `months?` | education (입대·전역) |
| `edu_graduated` | `tier, institution, major` | education |
| `work_status` | `id, from, name` | jobs (일 상태 변화 — 세션 7①) |
| `job_started` / `job_ended` | `id, name, employer, rank, salary, route` / `id, name, reason` | jobs |
| `part_time_started` | `id, uid, name, shop, hours, wage, period` | partTime |
| `part_time_ended` | `id, uid, name, shop, reason, earned, months` | partTime (reason: quit fired closure season_end status hours event) |
| `part_time_one_day` | `id, name, shop, hours, pay` | partTime (하루짜리 알바) |
| `edu_track` | `id`(=트랙), `name, years, grad?` | education (전문 트랙 진입 — 세션 7②) |
| `edu_license` | `id`(pass·fail), `track, name, ok, tries, left` | education (국가시험) |
| `job_wish` | `id`(set·clear), `job, from, name` | jobs (꿈꾸는 직업) |
| `job_applied` | `job, name, employer, route` | jobs (공채 지원) |
| `job_result` | `id`(pass·fail), `job, name, employer, route, pass` | jobs (지원 결과 — 합격은 멈춤) |
| `job_accepted` / `job_declined` | `job, name, employer, start?` | jobs (졸업 예정자 입사 확정 / 합격 사양) |
| `job_prep` | `id`(start·stop), `job, name, exam, tries?` | jobs (시험 준비) |
| `job_exam` | `id`(pass·fail), `job, name, exam, pass, tries` | jobs (시험 응시) |
| `job_startup` | `job, name, own, family, loan, total` | jobs (창업 자본) |
| `job_referral` | `npc, who` | jobs (은혜 job_referral — 공채 가점) |
| `job_eval` | `id`(등급 S~D), `grade, year, name, pay, work` | jobs (연간 인사평가 — pay 만 원, work 일 비중 %) |
| `job_promoted` | `id`(직급 id), `name, job, pay` | jobs (승진 — 멈춤) |
| `job_offer` | `job, name, employer, salary` | jobs (이직 제안 — 멈춤) |
| `job_severance` | `amount, years` | jobs (퇴직금) |
| `job_leave` | `id`(start·end), `kind` | jobs (휴직) |
| `job_sales` `job_transfer` `job_closure` `job_breakout` `job_injury` | 모듈별(`avg, periods` / `dept, city, city_changed, years` / `years` / `subs` / —) | jobs 모듈(sales_target·rotation·revenue·audience·career_window) |
