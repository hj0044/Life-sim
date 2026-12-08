# CLAUDE.md — 라이프(life-sim) 개발 규칙

작업 전에 `DESIGN.md`를 읽는다. 이 파일은 **패치를 거듭해도 구조가 무너지지 않게** 하기 위한 규칙이다. 모든 세션은 이 규칙을 지킨다.

## 1. 아키텍처

### 1.1 단일 상태 + 시스템 파이프라인

- 게임 상태는 **하나의 state 객체**(직렬화 가능한 순수 데이터)로만 존재한다. 클래스 인스턴스, 함수, 순환 참조를 넣지 않는다.
- 기능은 **시스템(system) 모듈**로 만든다: `time`, `stats`, `focus`, `relations`, `npc`, `events`, `education`, `economy` …
- 각 시스템은 같은 인터페이스를 따른다.

```js
export default {
  id: 'stats',
  order: 20,                         // 턴 파이프라인 실행 순서
  initState(state, ctx) {},          // 새 게임 시 자기 영역 초기화
  onTurn(state, ctx) {},             // 매 턴 결과 반영 단계에서 호출
  selectors: {},                     // 읽기 전용 조회 함수
  actions: {},                       // 상태 변경 함수 (state, payload, ctx) => void
};
```

- 시스템은 `src/engine/systems/index.js`의 **레지스트리에 등록만 하면** 파이프라인에 붙는다. 새 기능 추가 = 새 시스템 파일 + 등록 한 줄. 기존 시스템 코드를 고치지 않는 것이 원칙이다.
- 시스템은 **자기 영역**(`state.stats`, `state.focus` …)만 직접 쓴다. 다른 시스템의 데이터가 필요하면 그 시스템의 `selectors`로 읽고, 바꿔야 하면 그 시스템의 `actions`를 호출하거나 **이벤트 버스**로 알린다.

### 1.2 이벤트 버스

- 시스템 간 통신은 `ctx.emit('age_changed', {...})` / `on('age_changed', fn)` 방식을 우선한다.
- 이벤트 이름은 `src/engine/events.md`(또는 상수 파일)에 목록으로 관리한다.

### 1.3 공통 조건식·효과식

이벤트, 선택지, 직업 요건, 초점 효과 등 **데이터에서 조건과 결과를 표현하는 모든 곳은 같은 포맷**을 쓴다.

- **조건식(condition)**: `src/engine/core/conditions.js` 하나에서 평가한다. 예: `{ "age": [15, 40], "stat": { "logic": ">=50" }, "flag": "in_school" }`
- **효과식(effect)**: `src/engine/core/effects.js` 하나에서 적용한다. 예: `{ "stat": { "logic": 3 }, "relation": { "target": "focus_npc", "intimacy": 5 }, "flags_add": ["x"] }`
- 새 종류의 조건·효과가 필요하면 **핸들러를 등록**해서 확장한다(`registerCondition('weather', fn)`). 시스템마다 자체 조건 파서를 만들지 않는다.

### 1.4 데이터 주도

- 밸런스 수치, 목록, 표는 코드에 하드코딩하지 않고 `data/*.json`에 둔다(`balance.json`, `age_curves.json`, `calendar.json`, `jobs.json`, `npcs.json`, `events/*.json`).
- 능력치 12종, 관계 3축 같은 **정의 목록도 데이터**로 둔다(`data/defs/stats.json` 등). 코드는 목록을 순회하도록 작성해서, 항목이 늘어도 코드 수정이 없게 한다.
- 데이터 파일은 로드 시 **스키마 검증**을 한다(필수 필드, 타입, 존재하지 않는 ID 참조). 검증 실패는 개발 중 콘솔에 명확히 표시한다.

### 1.5 ID 규칙

- 모든 데이터 항목은 고정 문자열 ID를 가진다(`npc_001`, `job_banker`, `evt_confession_01`, 능력치 `logic`).
- **한 번 정한 ID는 바꾸지 않는다.** 표시 이름은 바꿔도 된다. 폐기할 땐 지우지 말고 `deprecated: true`.

### 1.6 엔진·UI·서술 분리

- `src/engine`: DOM, 브라우저 API 의존 금지(저장소 어댑터 제외). Node에서 테스트 가능해야 한다.
- `src/ui`: 엔진의 selectors로 읽고 actions로만 변경한다. UI가 state를 직접 수정하지 않는다.
- `src/narration`: 템플릿/AI 서술. 엔진 결과(구조화된 로그 항목)를 받아 문장을 만든다. 엔진은 문장을 만들지 않고 `{ type: 'stat_up', stat: 'logic', amount: 3 }` 같은 구조화 로그만 남긴다.

### 1.6.1 화면 규칙

- 모든 UI 작업은 **`docs/UI_RULES.md`**를 따른다(하단 주 동작, 모달 포커스, 숫자 표기, 기간 약속, 목록·상세 구조).

### 1.7 랜덤

- 모든 랜덤은 `ctx.rng`(시드 기반)로만 한다. `Math.random()` 사용 금지.

## 2. 세이브

- 초기 개발 단계: `schemaVersion`이 다르면 세이브를 버리고 새로 시작한다(호환 신경 쓰지 않음).
- 단, 각 시스템의 `initState`는 **자기 영역이 없으면 기본값으로 채우도록** 작성한다. 이렇게 하면 나중에 마이그레이션이 쉬워진다.

## 3. 테스트와 배포

- 테스트: Vitest. 최소한 다음을 유지한다.
  - **스모크 테스트**: 고정 시드로 새 게임 → 0세부터 80세까지 자동 진행(자동 결정)하며 에러 없이 끝나는지.
  - 조건식·효과식 단위 테스트.
  - 데이터 스키마 검증 테스트.
- 푸시 전에 `npm test`와 `npm run build`가 통과해야 한다. 실패하면 푸시하지 않는다.
- main 푸시 → GitHub Actions가 테스트 → 빌드 → GitHub Pages 배포.

## 4. 작업 방식

- **세션당 작업 하나**(DESIGN.md 19장). 범위 밖 기능은 만들지 않는다.
- 땜질 금지: 특정 상황만 처리하는 `if` 분기를 여기저기 넣지 말고, 조건식·효과식·데이터로 해결할 수 있는지 먼저 본다.
- 기존 시스템의 인터페이스(selectors/actions/이벤트 이름)를 바꿔야 하면, 사용하는 곳을 모두 함께 수정하고 이유를 커밋 메시지에 남긴다.
- DESIGN.md와 다르게 결정한 것이 있으면 DESIGN.md를 같이 고친다.
- 작업이 끝나면 `CHANGELOG.md`에 한두 줄 추가한다(세션 번호, 추가된 시스템, 바뀐 인터페이스).
- 끝날 때 사용자에게 배포 URL과 폰에서 확인할 것을 짧게 알려준다.

## 5. 역할 분담과 파일 소유권

여러 에이전트가 같은 리포를 다룬다. **자기 범위 밖 파일은 고치지 않는다.** 범위 밖 수정이 꼭 필요하면 하지 말고 보고만 한다.

| 담당 | 하는 일 | 수정 가능한 파일 |
|---|---|---|
| **Claude(채팅)** | **게임 설계 총괄**: 시스템·규칙·밸런스 목표 결정, 용어집, 로드맵, 리뷰, 각 담당 지시서 작성, 작은 국소 패치 | `DESIGN.md`, `CLAUDE.md`, `AGENTS.md`, 국소 패치 |
| **Claude Code** | 엔진·시스템·UI 코딩, 밸런스 수치 조정, 테스트 구조, 리팩터링, 성능 (DESIGN 19장 세션 작업) | `src/`, `tests/`, `scripts/`, `data/balance.json`, `data/defs/*`, 설정 파일, 세션 관련 문서 |
| **코덱스** | **데이터 전담**: NPC·이벤트·기관 등 콘텐츠 작성·채우기·정합화, 데이터 품질 검사, (요청 시) 플레이테스트 리포트 | `data/npcs.json`, `data/events/*`, `data/real/*`, 데이터 관련 문서 절 |

설계 결정은 Claude(채팅)가 하고 DESIGN.md에 기록한다. Claude Code와 코덱스는 DESIGN.md와 다른 설계 판단이 필요하면 임의로 정하지 말고 보고한다.

규칙
- **데이터 작업은 `data/balance.json`, `src/`, `tests/`를 고치지 않는다.** 데이터 때문에 테스트·밸런스 목표가 깨지면 데이터를 고치거나, 고칠 수 없으면 보고한다. 테스트 기대값을 데이터에 맞춰 바꾸거나 제한(timeout 등)을 늘려서 통과시키지 않는다.
- 코드(`src/`)는 Claude Code만 고친다. 코덱스 데이터 작업과는 파일이 겹치지 않으므로 동시에 진행해도 된다.
- 모든 작업은 시작 전에 main 최신을 받고, 푸시 전에 다시 rebase한다. `npm test`·`npm run build` 통과 후에만 푸시.
- 커밋 메시지 끝에 담당을 표시한다: `(claude-chat)`, `(claude-code)`, `(codex)`.
- CHANGELOG에는 담당과 함께 기록한다.
