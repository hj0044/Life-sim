// 날짜 유틸(순수 함수). 날짜는 { year, month, day } 객체로 다룬다(직렬화 가능).

const floor = Math.floor;

/** 그레고리력 → 율리우스 일수(정수) */
export function toJD({ year, month, day }) {
  const a = floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return day + floor((153 * m + 2) / 5) + 365 * y + floor(y / 4) - floor(y / 100) + floor(y / 400) - 32045;
}

export function fromJD(jd) {
  const a = jd + 32044;
  const b = floor((4 * a + 3) / 146097);
  const c = a - floor((b * 146097) / 4);
  const d = floor((4 * c + 3) / 1461);
  const e = c - floor((1461 * d) / 4);
  const m = floor((5 * e + 2) / 153);
  return {
    year: b * 100 + d - 4800 + floor(m / 10),
    month: m + 3 - 12 * floor(m / 10),
    day: e - floor((153 * m + 2) / 5) + 1,
  };
}

export const isLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function daysInMonth(year, month) {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

export const cmpDate = (a, b) => toJD(a) - toJD(b);
export const sameDate = (a, b) => cmpDate(a, b) === 0;
export const minDate = (a, b) => (cmpDate(a, b) <= 0 ? a : b);
export const daysBetween = (a, b) => toJD(b) - toJD(a);

export function addDays(d, n) {
  return fromJD(toJD(d) + n);
}

/** 월 더하기. 말일 넘치면 그 달 말일로. */
export function addMonths(d, n) {
  const idx = d.year * 12 + (d.month - 1) + n;
  const year = floor(idx / 12);
  const month = (idx % 12) + 1;
  return { year, month, day: Math.min(d.day, daysInMonth(year, month)) };
}

export function addYears(d, n) {
  return addMonths(d, n * 12);
}

/** 0=일 … 6=토 */
export function weekday(d) {
  return (toJD(d) + 1) % 7;
}

/** n번째 weekday(0=일)의 날짜. n=-1이면 마지막. */
export function nthWeekday(year, month, n, wd) {
  if (n > 0) {
    const first = weekday({ year, month, day: 1 });
    const day = 1 + ((wd - first + 7) % 7) + (n - 1) * 7;
    return { year, month, day };
  }
  const lastDay = daysInMonth(year, month);
  const last = weekday({ year, month, day: lastDay });
  return { year, month, day: lastDay - ((last - wd + 7) % 7) };
}

/** 만 나이 */
export function ageOn(birth, d) {
  let age = d.year - birth.year;
  if (d.month < birth.month || (d.month === birth.month && d.day < birth.day)) age--;
  return age;
}

/** 생일(윤일 2/29는 평년엔 2/28) */
export function birthdayIn(birth, year) {
  return { year, month: birth.month, day: Math.min(birth.day, daysInMonth(year, birth.month)) };
}

export const dateKey = (d) =>
  `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
