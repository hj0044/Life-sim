# CHANGELOG

## 세션 1 — 프로젝트 뼈대
- Vite + 바닐라 JS, Vitest, GitHub Actions(모든 브랜치 테스트·빌드, main은 GitHub Pages 배포).
- 엔진 코어: 단일 state, 시스템 레지스트리·턴 파이프라인(`order`), 이벤트 버스, 시드 RNG(state에 저장), 조건식·효과식(핸들러 등록), 데이터 로더·스키마 검증.
- 시스템: `flags`(order 0), `time`(order 900). 데이터: `balance.json`, `calendar.json`, `narration/ko.json`.
- 세이브: IndexedDB 자동 저장, schemaVersion 다르면 초기화, JSON 내보내기/불러오기. 최소 모바일 UI, 디버그 메뉴.
