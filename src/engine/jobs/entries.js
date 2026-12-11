// 진입 갈래(DESIGN 14.5·14.17, 세션 7④) — 한 직업에 들어가는 여러 길(9·7·5급, 대형·중형·소형 로펌·개업, 공립·사립 …).
// job.entries: [{ id, name, route, rank?(시작 직급), employers?[고용처 id] | tiers?[고용처 등급], exam?{ name, month, pass_rate },
//                 requires?(직업 요건에 덮어쓰는 키), experience?(이 직업 경력 연수 — 개업), capital?(창업 자본, 만 원), openings?(공채 가중) }]
// entries가 없으면 job.entry(경로 목록) + entry_exam에서 경로마다 하나씩 만든다(id = 경로).
import { employerList } from './employers.js';

const cache = new WeakMap();

/** 직업의 진입 갈래 목록 */
export function entriesOf(job) {
  if (!job) return [];
  if (job.entries?.length) return job.entries;
  let list = cache.get(job);
  if (!list) {
    list = (job.entry ?? []).map((route) => ({ id: route, route, ...(route === 'exam' && job.entry_exam ? { exam: job.entry_exam } : {}) }));
    cache.set(job, list);
  }
  return list;
}

/** id로 갈래(없으면 같은 경로의 첫 갈래, 그것도 없으면 첫 갈래) */
export function entryOf(job, id, route = null) {
  const list = entriesOf(job);
  return list.find((e) => e.id === id) ?? (route ? list.find((e) => e.route === route) : null) ?? list[0] ?? null;
}

/** 이 직업에 그 경로가 있나 */
export const hasRoute = (job, route) => entriesOf(job).some((e) => e.route === route);

/** 갈래의 시험(없으면 직업 entry_exam) */
export const examOf = (job, entry) => entry?.exam ?? job?.entry_exam ?? null;

/** 갈래 요건 = 직업 요건 + 갈래 요건(같은 키는 갈래가 이긴다) */
export function entryRequires(job, entry) {
  return entry?.requires ? { ...(job.requires ?? {}), ...entry.requires } : job.requires ?? {};
}

/** 갈래로 갈 수 있는 고용처(직업 employers 중 갈래 employers·tiers에 맞는 것) */
export function entryEmployers(data, job, entry) {
  const all = employerList(data);
  const ids = entry?.employers ?? job.employers ?? [];
  let list = ids.map((id) => all.find((e) => e.id === id)).filter((e) => e && !e.deprecated);
  if (entry?.tiers) list = list.filter((e) => entry.tiers.includes(e.tier));
  return list;
}

/** 갈래 표시 이름(없으면 직업 이름) */
export const entryName = (job, entry) => (entry?.name ? `${job.name} · ${entry.name}` : job.name);
