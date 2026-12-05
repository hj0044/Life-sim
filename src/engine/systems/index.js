// 시스템 레지스트리. 새 기능 = 새 시스템 파일 + 여기 등록 한 줄.
// 실행 순서는 각 시스템의 order로 정한다(낮을수록 먼저).
//   0 flags · 100 focus(예정) · 200 events(예정) · 300 stats(예정) … · 900 time
import flags from './flags.js';
import time from './time.js';

export default [flags, time];
