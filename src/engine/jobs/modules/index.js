// 직업 특성 모듈 레지스트리(DESIGN 14.7, 세션 7②[B]). 새 특성 = 이 폴더에 파일 하나 + 아래 등록 한 줄.
// 모듈 인터페이스: { id, params(스키마는 defs/work.json modules[].params), onYear(io), conditions?, effects?, eventTags? }
//   onYear(io): 한 해 인사 사이클 앞에서 불린다(주인공·NPC·부모 공통 — 순수, 상태를 직접 쓰지 않고 io.out에만 쓴다).
//     io = { data, job, rec, params, age, years, cycle, rng, hero, stats, stress }
//     io.out = { evalBonus, payMult, payOverride, quit, stress, health, happiness, logs: [], emits: [], tags: [], transfer, rec: {} }
//       rec: 기록에 덮어쓸 모듈 상태(rec.mod[id]에 들어간다)
import sales_target from './sales_target.js';
import rotation from './rotation.js';
import shift from './shift.js';
import exam_track from './exam_track.js';
import license from './license.js';
import revenue from './revenue.js';
import audience from './audience.js';
import career_window from './career_window.js';
import tenure from './tenure.js';

const list = [sales_target, rotation, shift, exam_track, license, revenue, audience, career_window, tenure];
export const MODULES = new Map(list.map((m) => [m.id, m]));
export const moduleOf = (id) => MODULES.get(id) ?? null;

export function newOut() {
  return { evalBonus: 0, payMult: 1, payOverride: null, quit: null, stress: 0, health: 0, happiness: 0, logs: [], emits: [], tags: [], transfer: null, rec: {} };
}

/** 직업에 켜진 모듈을 차례로 돌린다 → out */
export function runModules(io) {
  const out = newOut();
  for (const m of io.job.modules ?? []) {
    const mod = MODULES.get(m.id);
    if (!mod?.onYear) continue;
    const state = io.rec.mod?.[m.id] ?? {};
    const res = mod.onYear({ ...io, params: m.params ?? {}, state, out });
    if (res !== undefined) out.rec[m.id] = res;
  }
  return out;
}

/** 직업의 모듈 이벤트 태그(조건식 job_module이 읽는다) */
export function moduleTags(job) {
  return (job?.modules ?? []).flatMap((m) => [m.id, ...(MODULES.get(m.id)?.eventTags ?? [])]);
}
