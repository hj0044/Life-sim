// 시스템 레지스트리. 새 기능 = 새 시스템 파일 + 여기 등록 한 줄.
// 실행 순서(onTurn·initState·이벤트 구독)는 각 시스템의 order로 정한다(낮을수록 먼저).
//   0 flags · 1 profile · 2 family · 3 economy · 5 personality · 100 focus · 180 education · 182 military · 185 jobs · 186 partTime · 187 housing · 188 money · 190 lifeStage · 200 events
//   300 stats · 310 status · 315 health · 320 body · 400 npc · 410 relations · 415 romance · 416 marriage · 420 circles · 900 time · 950 milestones(기록 전용) · 980 pacing(상태 없음)
import flags from './flags.js';
import profile from './profile.js';
import family from './family.js';
import economy from './economy.js';
import personality from './personality.js';
import focus from './focus.js';
import education from './education.js';
import military from './military.js';
import jobs from './jobs.js';
import partTime from './part-time.js';
import housing from './housing.js';
import money from './money.js';
import lifeStage from './life-stage.js';
import events from './events.js';
import stats from './stats.js';
import status from './status.js';
import health from './health.js';
import body from './body.js';
import npc from './npc.js';
import affiliation from './affiliation.js';
import socialAffinity from './social-affinity.js';
import relations from './relations.js';
import romance from './romance.js';
import marriage from './marriage.js';
import circles from './circles.js';
import time from './time.js';
import milestones from './milestones.js';
import pacing from './pacing.js';

export default [flags, profile, family, economy, personality, focus, education, military, jobs, partTime, housing, money, lifeStage, events, stats, status, health, body, socialAffinity, affiliation, npc, relations, romance, marriage, circles, time, milestones, pacing];
