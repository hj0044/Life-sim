# CHANGELOG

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
