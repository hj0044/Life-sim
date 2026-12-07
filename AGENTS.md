# AGENTS.md — 코덱스 작업 규칙

이 리포는 모바일 인생시뮬 게임 「라이프」다. 역할: **설계 = Claude(채팅), 코딩 = Claude Code, 데이터 = 코덱스.**

작업 전에 반드시 읽을 것
1. `CLAUDE.md` — 개발 규칙 전체, 특히 5장 역할 분담과 파일 소유권
2. `DESIGN.md` — 설계. 10.4 관계 용어집, 11.0 주인공·NPC 같은 규칙, 19장 로드맵·콘텐츠 게이트
3. 작업 종류별 문서: NPC → `docs/NPC_FIELDS.md`, 이벤트 → `docs/EVENTS.md`

코덱스 범위 = 데이터 전담
- 수정 가능: `data/npcs.json`, `data/events/*`, `data/real/*`, 데이터 관련 문서 절
- 수정 금지: `src/`, `tests/`, `scripts/`, `data/balance.json`, `data/defs/*`, `DESIGN.md`, `CLAUDE.md`
- 테스트가 실패하면 데이터를 고친다. 테스트 기대값·제한을 바꿔서 통과시키지 않는다. 데이터로 못 고치면 원인을 보고한다.
- 설계 판단(새 규칙·밸런스 목표 변경)이 필요하면 임의로 정하지 말고 보고한다.
- 지시서에 "모든 필드를 채울 것"이면 선택 필드라도 비워 두지 않는다.
- 플레이테스트를 요청받으면 리포트만 작성한다(수정 없음).

공통
- 시작 전 main 최신 받기, 푸시 전 rebase, `npm test`·`npm run build` 통과 후에만 푸시
- 커밋 메시지 끝에 `(codex)`, CHANGELOG에 한두 줄 기록
- 연애·끌림 관련 데이터는 이성 간에만, 성인 한정 관계는 20세 이상만(DESIGN 10.4)
