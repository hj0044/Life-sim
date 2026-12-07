/** 출생 연대와 성별에 맞는 이름 목록. 범위 바깥은 가장 가까운 연대를 사용한다. */
export function givenNames(data, gender, birthYear) {
  const decades = data['defs/names'].decades;
  const years = Object.keys(decades).map(Number).sort((a, b) => a - b);
  const cohort = Math.floor(birthYear / 10) * 10;
  const decade = Math.min(years.at(-1), Math.max(years[0], cohort));
  return decades[decade][gender];
}

/** 성을 지정하지 않으면 성씨 분포를 따르고, 빈 문자열이면 이름만 뽑는다. */
export function generateName(ctx, gender, birthYear, { surname } = {}) {
  const familyName = surname ?? ctx.rng.weighted(ctx.data['defs/family'].surnames).name;
  return familyName + ctx.rng.pick(givenNames(ctx.data, gender, birthYear));
}

export function protagonistBirthYear(ctx) {
  return ctx.data.balance.time.start_date.year;
}

export function oppositeGender(gender) {
  return gender === 'M' ? 'F' : 'M';
}
