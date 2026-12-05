# 이벤트 버스 이름 목록

시스템 간 통신에 쓰는 이벤트. 새 이벤트를 만들면 여기에 추가한다. 이름은 바꾸지 않는다.
구독: 시스템 정의의 `on: { name(state, payload, ctx) {} }` 또는 `game.on(name, fn)`(UI).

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

## 구조화 로그 타입

엔진은 문장을 만들지 않는다. `ctx.log({ type, ... })`로 남기고 `src/narration`이 `data/narration/ko.json` 템플릿으로 문장을 만든다.

| type | 필드 | 보내는 곳 |
|---|---|---|
| `game_new` | `seed` | core |
| `born` | `date` | time |
| `period` | `from, to, unit, age, grade` | time (턴 구분선) |
| `calendar` | `id, name, date, age, grade` | time (`log: true`인 일정) |
