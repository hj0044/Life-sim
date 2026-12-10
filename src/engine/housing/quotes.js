// 주거 시세·통근 계산(DESIGN 15B, 세션 7③) — 순수 함수. 데이터 data/defs/housing.json. 금액 만 원.
import { clamp } from '../core/curves.js';

const H = (data) => data['defs/housing'];
export const cityDef = (data, id) => data['defs/regions'].cities.find((c) => c.id === id) ?? null;
export const levelOf = (data, city) => clamp(cityDef(data, city)?.housing ?? 3, 1, 5);
export const typeDef = (data, id) => H(data).types.find((t) => t.id === id) ?? null;

/** 시세 { type, tenure, city, level, deposit, rent, price } | null(그 점유로 못 사는 형태). index = 집값 지수(economy market.house) */
export function quote(data, { type, tenure, city, index = 1 }) {
  const t = typeDef(data, type);
  if (!t || !t.tenures.includes(tenure)) return null;
  const i = levelOf(data, city) - 1;
  const r10 = (v) => Math.round(v / 10) * 10;
  if (tenure === 'monthly') return { type, tenure, city, level: i + 1, deposit: r10(t.deposit[i] * index), rent: Math.round(t.rent[i] * index), price: 0 };
  if (tenure === 'jeonse') return { type, tenure, city, level: i + 1, deposit: r10(t.jeonse[i] * index), rent: 0, price: 0 };
  if (!t.price) return null;
  return { type, tenure, city, level: i + 1, deposit: 0, rent: 0, price: r10(t.price[i] * index) };
}

/** 통근 시간(편도, 분): 같은 도시 → 같은 시·도 → 시·도 쌍 표 → 먼 곳 */
export function commuteMinutes(data, a, b) {
  if (!a || !b) return 0;
  const C = H(data).commute;
  if (a === b) return C.same_city;
  const pa = cityDef(data, a)?.province;
  const pb = cityDef(data, b)?.province;
  if (!pa || !pb) return C.far;
  if (pa === pb) return C.same_province[pa] ?? C.same_province_default;
  return C.pairs[`${pa}|${pb}`] ?? C.pairs[`${pb}|${pa}`] ?? C.far;
}
