# 직업·고용처 데이터 작성 안내 (코덱스용)

세션 7①에서 직업 **구조**와 대표 16직업을 만들었다. 이 문서는 나머지 약 45개 직업과 고용처를 채우는 사람(코덱스)을 위한 안내다.
설계 근거는 DESIGN 14장(14.1~14.4, 14.2.1~14.2.3, 14.3.1)이고, 용어는 DESIGN 10.4만 쓴다.

> **세션 7④**: 직업 27개(기존 16 + 공기업·소방관·직업군인·교수·약사·회계사·세무사·중등교사·디자이너·요리사·미용사·택배기사). 소득 구조 `pay_model`(ladder·hourly·venture, DESIGN 14.17), 진입 갈래 `entries`(9·7·5급, 로펌 등급, 공립·사립, 봉직·개원 …), 직급 표시 이름 `rank_names`, 시간형 `part_time`·`bridges`. 고용처는 `tier`(등급)와 실명 덮어쓰기(`real_name` — `npm run derive`가 data/real/employers.json에서 만든다)를 갖는다. 아래 2절 표 끝.
>
> 세션 7② [A]에서 **진입 동작**(공채 시즌·시험·면허·창업·바로 시작·선발, 꿈꾸는 직업·전문 트랙)이 붙었다. 새 필드 `openings` `turnover` `entry_exam` `scout`, 요건 `track` `license`는 아래 2·3절. 승진·평가·이직은 [B].

## 1. 파일과 소유권

| 파일 | 내용 | 누가 고치나 |
|---|---|---|
| `data/jobs.json` | 직업 목록 `{ "jobs": [...] }` | 코덱스(추가), Claude Code(구조 변경) |
| `data/defs/employers.json` | 고용처 형태 `types`, 가상 고용처 `list` | 코덱스(목록 추가), Claude Code(`types`) |
| `data/defs/ladders.json` | 직급 사다리(14.3 템플릿) | Claude Code. 새 사다리가 필요하면 **보고** |
| `data/defs/work.json` | 상태·직업군·모듈·근무 형태·진입 경로·태그 정의 | Claude Code. 새 태그·모듈이 필요하면 **보고** |
| `data/defs/part_time.json` | 아르바이트 종류 | Claude Code |

- 이미 있는 ID는 바꾸지 않는다. 폐기는 `"deprecated": true`.
- 직업 ID는 `job_` + 영문 소문자·숫자·밑줄, 고용처 ID는 `emp_` + 같은 규칙.
- 고용처는 **가상 이름**만 쓴다. 실제 회사·은행·병원 이름은 쓰지 않는다.

## 2. 직업 항목 필드

```json
{
  "id": "job_banker", "name": "은행원", "icon": "🏦",
  "family": "finance", "ladder": "bank",
  "employer_types": ["large", "mid"],
  "employers": ["emp_bank_hanul", "emp_bank_daeyang"],
  "entry": ["open_recruit"],
  "requires": { "education_min": "metro", "majors": ["business", "social"], "stats": { "logic": 25, "charisma": 20 }, "age": [22, 32] },
  "core_stats": ["logic", "charisma", "empathy"],
  "work_style": "regular_overtime", "employment": "regular",
  "modules": [{ "id": "sales_target", "params": { "period": "quarter", "items": ["예금", "대출"], "incentive": 0.1 } }],
  "event_tags": ["finance", "bank", "sales_pressure"],
  "exp_tags": ["sales", "service"],
  "flavor": { "intro": "…", "daily": ["…", "…", "…", "…"], "stress": ["sales_pressure"], "merits": ["stability"] }
}
```

| 필드 | 필수 | 허용 값 |
|---|---|---|
| `family` | ✔ | `defs/work.json` families: finance office public education medical legal it manufacturing security service self_employed transport media arts_sports transition |
| `ladder` | ✔(시간형은 null) | `defs/ladders.json`의 키: developer corporate bank public_corp civil teacher professor doctor nurse licensed professional_firm startup skilled service police fire military self_employed media freelance gig athlete entertainer |
| `employer_types` | ✔ | `defs/employers.json` types: large mid small public foreign startup hospital school firm team platform self |
| `employers` | 선택 | `defs/employers.json` list의 ID. 그 고용처의 `families`에 이 직업의 family가 있어야 자연스럽다 |
| `entry` | ✔ | open_recruit exam license startup instant scout |
| `requires` | ✔ (없으면 `{}`) | 아래 3절 |
| `core_stats` | ✔ | 능력치 ID 12종(comprehension logic language stamina athletics looks style empathy charisma artistry creativity craft) 중 2~4개 |
| `work_style` | ✔ | regular regular_overtime shift weekend flexible long_hours |
| `employment` | ✔ | regular contract self gig |
| `modules` | ✔ (없으면 `[]`) | 아래 4절 |
| `event_tags` | ✔ | `defs/work.json` tags.event |
| `exp_tags` | 선택 | tags.exp: service sales teaching labor event (알바 경험이 이 직업 지원 가점이 된다) |
| `flavor` | ✔ | 아래 5절 |
| `openings` | 선택(기본 1) | 공채 시즌 공고 비중(0~10). 일자리가 많은 직업일수록 크게(생산직·영업 2 안팎) |
| `turnover` | 선택 | 한 해 이직·퇴사율(0~1, 이직률 통계 근거 — [B] 연간 사이클이 읽는다) |
| `entry_exam` | `entry`에 exam이 있으면 ✔ | `{ "name": "9급 공무원 공채", "month": 4, "pass_rate": 0.22 }` — 해마다 그 달 1일 시험, 한 해 합격률(준비를 다 했을 때) |
| `scout` | `entry`에 scout이 있으면 ✔ | `{ "age": [18, 23], "stat": "athletics", "need": 31, "p": 0.35 }` — 그 나이 창에 능력치가 need 이상이면 해마다 p 확률로 제의 |
| `pay_model` | 선택(기본 ladder) | `ladder`(직급 밴드·근속 곡선 × 고용처) · `hourly`(시간 × 시급, `part_time` 필수) · `venture`(순이익 분위, 손실·폐업). 수치는 `defs/pay.json`(Claude Code) |
| `part_time` | hourly면 ✔ | `defs/part_time.json` 알바 종류 id(본업 시간형은 그 알바 시스템의 풀타임) |
| `bridges` | 선택(hourly) | `{ "regular" \| "manager" \| "startup": { "job", "employer", "rank", "waive": [요건 키], "startup": true } }` — 1년쯤 일하면 오는 경력 제안 |
| `entries` | 선택 | 진입 갈래 `[{ "id", "name", "route", "rank"(시작 직급), "employers" \| "tiers"(고용처 등급), "exam", "requires"(덧붙는 요건), "experience"(이 직업 경력 연수), "capital", "loan", "openings", "chance_mult"(합격 가능성 배수) }]`. 없으면 `entry`·`entry_exam`에서 경로마다 하나. 갈래 경로는 `entry` 안, 경로마다 갈래 하나 이상 |
| `rank_names` | 선택 | `{ "직급 id": "표시 이름" }` — 같은 사다리를 쓰는 직업의 직함(요리사 셰프, 미용사 디자이너) |

## 3. 요건(requires) — 주인공·NPC 같은 필드

허용 키는 **이것뿐**이다(다른 키는 검증 오류): `age` `education_min` `majors` `stats` `enrolled` `military_done` `track` `license`.

- `age`: `[최소, 최대]` 만 나이.
- `education_min`: `none` < `high` < `junior` < `regional` < `flagship` < `metro` < `seoul` < `seoul_top` < `sky`. "이 이상".
- `majors`: humanities social business education natural engineering medical arts 중 하나라도.
- `stats`: `{ 능력치: 최소값 }`. **능력치 척도에 주의** — 성인(24세 자동 진행) 기준 **중앙값 ≈ 25, 상위 10% ≈ 31~36**. 그래서
  - 누구나: 요건 없음 또는 15~18
  - 보통 사무직: 20~25
  - 경쟁 직군(은행·대기업): 24~28 하나 + 18~22 하나
  - 상위 10% 직군(의사·변호사·운동선수): 30~35
  - 40 이상은 거의 아무도 못 넘는다. 쓰지 않는다.
- `enrolled`: `true`면 지금 대학 재학 중(과외 알바 등).
- `military_done`: `true`면 군 복무를 마쳤거나 면제.
- `track`: 전문 트랙 ID 목록(`defs/education.json` tracks: medicine dentistry oriental_medicine pharmacy education_univ nursing teaching law_school). 그중 하나를 다녔어야 한다(세션 7②, DESIGN 13.4).
- `license`: `true`면 그 트랙의 국가시험(의사·간호사·변호사 시험 등)에 합격했어야 한다. `track`과 함께 쓴다.

## 4. 모듈(modules) — 데이터로만 선언

직업 고유 동작은 코드가 아니라 모듈 + 인자로 선언한다. 인자 형식이 틀리면 검증 오류다.

| 모듈 | 뜻 | 인자(★ 필수) |
|---|---|---|
| `sales_target` | 실적 목표 | ★period: month/quarter, items: 문자열 목록, incentive: 0~1 |
| `rotation` | 순환 발령 | ★every_years: [a,b], hq_every_years: [a,b], city_change: 0~1 |
| `shift` | 교대 근무 | ★pattern: three_shift/two_shift/day_night/duty_24, night_share: 0~1 |
| `exam_track` | 시험 승진 | ★ranks: 직급 ID 목록, pass_rate: 0~1 |
| `license` | 면허·자격 | ★name: 문자열, pass_rate: 0~1, retry: 정수 |
| `revenue` | 매출(자영업) | ★startup_cost: [만원,만원], survival_5y: 0~1, margin: 0~1 |
| `audience` | 구독자·인지도 | ★growth_sd: ≥0, breakout: 0~1 |
| `career_window` | 짧은 전성기 | ★peak_age: [a,b], ★retire_age: [a,b], injury: 0~1 |
| `tenure` | 정년 보장·호봉 | ★retire_age: 40~75 정수, step_per_year: ≥0 |

새 모듈이 필요하면 만들지 말고 보고한다.

**동작(세션 7②)**: 모듈 코드는 `src/engine/jobs/modules/<id>.js`, 레지스트리 `modules/index.js`. 매년 1월 인사평가 전에 직업의 모듈을 차례로 돌려 평가 가점·연봉 배수·연봉 대체(자영업·크리에이터)·스트레스·퇴사·발령을 모은다. 공통 수치는 `data/balance.json` `jobs.career.modules.<id>`.
- `sales_target`: 분기(또는 월)마다 항목별 달성률 — 은행은 부서(가계금융팀·기업금융팀)별 항목 가중치 `dept_weights`. 평균이 평가 가점·인센티브·압박 스트레스가 된다.
- `rotation`: 영업점 `every_years`, 본부(부서 이름에 '본부') `hq_every_years`마다 부서 이동, `city_change` 확률로 근무 도시 변경 → `housing_choice_hook` 이벤트만 보낸다(이사 강제 없음, 15B).
- `shift`: 야간 비중만큼 스트레스·건강 부담. `exam_track`: 지정 직급은 연차가 차도 시험(합격률 × 실력) 통과해야 승진. `license`: 구조조정 내성. `revenue`: 자본 × 회전 × 마진으로 연소득, `survival_5y`로 연간 폐업 위험. `audience`: 구독자 성장·대박·포기. `career_window`: 전성기 배수·부상·`retire_age` 은퇴. `tenure`: 정년·호봉 가산·구조조정 내성.

**연간 사이클과 평가(14.6)**: 평가 z = 핵심 능력(직업 `core_stats`) · 일 비중(초점 '일 더 하기') · 성실성 · 상사 관계 + 모듈 가점 + 잡음 → S/A/B/C/D(목표 약 10/25/38/20/8%). 승진은 사다리 `years_in_rank` 범위 안에서 평가 점수가 쌓이면(은행 계장→대리 3년차). 연봉 = 직급 밴드 × 고용처 배수 × (1 + 평가 가산). 불황·낮은 평가·고용처 민감도로 구조조정(퇴직금 = 월급 × 근속연수), 높은 스트레스는 번아웃 퇴사, 평가가 좋으면 이직 제안(합격 목록의 비교 카드).

**NPC·부모**: NPC는 `career_tendency` → 직군 가중치로 요건에 맞는 직업을 고르고(핵심 인물은 매년, 나머지는 볼 때 계산), 직급은 연차 + 개인 실력. 부모는 생성 때 직업명(`defs/work.json` parent_jobs)에 사다리·직급이 붙고, 경제 시스템의 경력 단계가 같은 승진 규칙을 쓴다.

## 5. 서술(flavor) — 품질 기준

- `intro`: 한 줄(8자 이상). 직업 이름을 반복하지 말고 **그 일의 장면**을 보여 준다.
- `daily`: **서로 다른 문장 3개 이상**(4개 권장). 각 8자 이상. 나 탭 직장 카드에 달마다 한 줄씩 돌아가며 나온다.
  - 구체적 사물·사람·시간이 들어간 과거형 한 문장.
  - 다른 직업으로 바꿔 넣어도 말이 되는 문장은 실패다.
- `stress`, `merits`: `defs/work.json` tags.stress / tags.merits에서 각각 하나 이상.

좋은 예(은행원):
- "마감 시간에 맞춰 시재를 맞추느라 계산기를 세 번 두드렸다." — 은행에만 있는 장면
- "단골 할머니가 적금 만기를 앞두고 사탕 한 봉지를 놓고 갔다." — 사람이 보인다

나쁜 예:
- "오늘도 열심히 일했다." — 어느 직업이든 같다
- "은행원으로서 보람을 느꼈다." — 설명이지 장면이 아니다
- "상사에게 혼났다." — 너무 일반적, 직업 고유 사물이 없다

## 6. 고용처(employers.json `list`)

```json
{ "id": "emp_bank_hanul", "name": "한울은행", "type": "large", "city": "seoul_junggu", "families": ["finance"], "depts": ["가계금융팀", "기업금융팀"] }
```

- `type`: types의 키. 연봉 배수·안정성·야근·구조조정 확률은 형태가 정한다(`pay_mult` 등은 Claude Code가 관리).
- `city`: `defs/regions.json`의 도시 ID(없는 ID는 검증 오류).
- `families`: 이 고용처에서 일할 수 있는 직업군.
- `depts`: 직장 카드에 나오는 부서 이름 2개 이상.

## 7. 연봉 범위

직급별 `pay_band`는 `defs/ladders.json`에 있고 **만 원, 세전, 중간 규모 고용처 기준**이다. 실제 연봉 = 범위 안 위치(연차) × 고용처 형태 배수.
직업 항목에는 연봉을 따로 적지 않는다. 사다리가 맞지 않는 직업은 보고한다.

## 8. 검증 규칙(로드 시 자동, `npm test`의 데이터 스키마 테스트)

- 없는 사다리·고용처·고용처 형태·직업군·모듈·태그·능력치·도시 ID 참조
- 사다리: 각 직급 `pay_band` 최소 ≤ 최대, 위 직급일수록 안 내려감(은퇴기 직급 `decline: true` 예외), `min_years` 오름차순
- `requires`의 모르는 키, `education_min`·`majors` 허용 값
- 모듈 인자 형식(필수 누락, 모르는 인자, 범위 밖)
- `flavor.intro` 8자 이상, `daily` 서로 다른 3줄 이상, `stress`·`merits` 하나 이상
- 직업 ID 형식(`job_…`)
- 진입 갈래: 경로가 `entry` 안, id 겹침 없음, 시험 갈래는 `exam`, 시작 직급·`rank_names`는 사다리에 있는 직급, 갈래 고용처는 직업 `employers` 안에서 하나 이상

데이터만 고쳐서 검증을 통과시킨다. `src/`, `tests/`, `data/balance.json`은 고치지 않는다(CLAUDE.md 5장).

## 9. 채울 목록(약 45개, 직업군별 목표)

> 세션 7④에서 표의 일부(공기업·7·5급·중등 교사·교수·약사·회계사·소방관·직업군인·미용사·요리사·디자이너·택배)가 채워졌다. 아래는 세션 7① 당시 목표 표다.

| 직업군 | 지금 | 더 채울 예 |
|---|---|---|
| finance | 은행원 | 증권사 영업, 보험 설계사, 회계사(licensed) |
| office | 대기업 사무직, 영업직 | 중소기업 사무, 외국계 마케터, 인사 담당 |
| public | 9급 공무원 | 7급·5급 공무원, 공기업 직원(public_corp) |
| education | 초등 교사 | 중등 교사, 학원 강사, 교수(professor) |
| medical | 의사, 간호사 | 약사, 치과의사, 물리치료사, 간호조무사 |
| legal | 변호사 | 법무사, 판사·검사(보고 후) |
| it | 개발자 | 데이터 분석가, 게임 기획자, IT 스타트업 창업 |
| manufacturing | 생산직 | 품질 관리, 설비 엔지니어, 용접공(skilled) |
| security | 경찰관 | 소방관(fire), 직업군인(military), 경비원 |
| service | — | 미용사, 요리사, 호텔리어, 승무원 |
| self_employed | 카페 사장 | 편의점 점주, 식당 사장, 온라인 쇼핑몰 |
| transport | 배달 라이더 | 택시 기사, 화물 기사, 버스 기사 |
| media | 유튜버 | 기자, PD, 작가(freelance) |
| arts_sports | 운동선수 | 배우·가수(entertainer), 디자이너, 코치 |
| transition | 아르바이트생 | 계약직, 프리랜서 번역가, 플랫폼 노동 |
