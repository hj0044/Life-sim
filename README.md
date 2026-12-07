# 라이프 (life-sim)

모바일 웹 인생 시뮬레이션. 설계는 [DESIGN.md](DESIGN.md), 개발 규칙은 [CLAUDE.md](CLAUDE.md).

- 플레이: https://hj0044.github.io/Life-sim/
- 개발: `npm install` → `npm run dev` (http://localhost:5173/Life-sim/)
- 테스트: `npm test` / 빌드: `npm run build` / 밸런스 리포트(시드 40개): `npm run balance`

## 구조

```
data/                 밸런스·캘린더·나이 곡선·정의 목록(defs/)·서술 템플릿 (JSON, 로드 시 스키마 검증)
src/engine/core/      rng, bus, conditions, effects, schema, data, dates, lunar, curves
src/engine/gen/       주인공 생성(지금은 시드 랜덤, 세션 4에서 부모 유전)
src/engine/systems/   시스템 모듈 + index.js 레지스트리
src/engine/save/      세이브 직렬화 + IndexedDB 어댑터
src/engine/game.js    createGame(): 단일 state + 턴 파이프라인
src/narration/        구조화 로그 → 템플릿 문장
src/ui/               모바일 UI 셸, 디버그 메뉴
tests/                스모크(0→80세), 조건식·효과식, 스키마, time, stats, focus, 밸런스 리포트
```
