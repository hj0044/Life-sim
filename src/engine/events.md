# 이벤트 버스 이름 목록

시스템 간 통신에 쓰는 이벤트. 새 이벤트를 만들면 여기에 추가한다. 이름은 바꾸지 않는다.
구독: 시스템 정의의 `on: { name(state, payload, ctx) {} }` 또는 `game.on(name, fn)`(UI).
아직 없는 시스템과는 `ctx.has('system.selector')`로 느슨하게 연결한다(예: focus → `relations.focusTargets`).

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
| `person_focused` | focus | `{ target, years }` | 사람 초점 칸이 있었음 → 관계 시스템(세션 4)이 처리 |
| `stats_changed` | stats | `{ deltas }` | `stats.add`로 능력치 직접 변경 |
| `status_changed` | status | `{ deltas }` | 상태값 변경(`status.change`) |
| `personality_changed` | personality | `{ deltas }` | Big5 변경 |
| `milestone_achieved` | milestones | `{ id, turn, date, age }` | 이정표 달성(기록 전용, 한 번씩) |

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

## 구조화 로그 타입

엔진은 문장을 만들지 않는다. `ctx.log({ type, ... })`로 남기고 `src/narration`이 `data/narration/ko.json` 템플릿으로 문장을 만든다.

| type | 필드 | 보내는 곳 |
|---|---|---|
| `game_new` | `seed` | core |
| `born` | `date` | time |
| `period` | `from, to, unit, age, grade` | time (턴 구분선) |
| `calendar` | `id, name, date, age, grade` | time (`log: true`인 일정) |
| `focus_result` | `id`(=mode: parent/partial/player), `slots`(활동 id 배열), `gains`({능력치: 증가량}), `status`({상태: 변화}), `overuse` | focus |
| `milestone` | `id, name, age` | milestones (`data/milestones.json` 이정표 달성) |
