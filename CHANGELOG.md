# CHANGELOG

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
