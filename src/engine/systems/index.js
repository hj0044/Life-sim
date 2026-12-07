// 시스템 레지스트리. 새 기능 = 새 시스템 파일 + 여기 등록 한 줄.
// 실행 순서(onTurn·initState·이벤트 구독)는 각 시스템의 order로 정한다(낮을수록 먼저).
//   0 flags · 1 profile · 5 personality · 100 focus · 200 events(예정)
//   300 stats · 310 status · 320 body · 900 time · 950 milestones(기록 전용)
import flags from './flags.js';
import profile from './profile.js';
import personality from './personality.js';
import focus from './focus.js';
import stats from './stats.js';
import status from './status.js';
import body from './body.js';
import time from './time.js';
import milestones from './milestones.js';

export default [flags, profile, personality, focus, stats, status, body, time, milestones];
