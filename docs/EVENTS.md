# 이벤트 작성 가이드 (`data/events/*.json`)

GPT 등에 이벤트 대량 생성을 맡길 때 이 문서를 통째로 붙여 넣는다. **형식이 틀리면 로드 시 스키마 검증에서 걸린다**(`npm test`). 엔진 구현: `src/engine/systems/events.js`(세션 5-1).

---

## 1. 파일

- `data/events/` 아래 아무 이름의 JSON(예: `teen_school.json`). 두기만 하면 자동 포함된다.
- 파일 형태: `{ "_note": "설명(선택)", "events": [ 이벤트, ... ] }`
- 기본 파일에는 `childhood`(미취학), `elementary`(초등), `teen`(중고), `adult`(성인), `midlife`(중년·노년), `meet`(만남), `romance`(연애), `relations`(관계 체인), `life_stages`(인생 단계별 대표 체인, 11장)가 있다.
- 12장에 중후반·연애 추가 배치인 `thirties`, `middle_years`, `senior_years`, `romance_variety`를 정리했다.
- `education`(세션 6): 교육 결정 이벤트 3개 + 샘플 7개(13장).
- `relations_deep`(세션 6.5-2·7-1): 관계 심화 훅 샘플 12개(15장). 7-1에 준 도움 `evt_rel_helped_friend` — 효과 `relation.favor`가 +면 함께한 일에 '준 도움'으로 남는다.

## 2. 이벤트 한 개

```json
{
  "id": "evt_teen_festival",
  "title": "축제 준비",
  "icon": "🎤",
  "text": "학교 축제에서 반 무대를 맡게 됐다. {npc}{이/가} 같이 하자고 한다.",
  "when": { "school_stage": ["middle", "high"] },
  "weight": 10,
  "cooldown_days": 300,
  "max_times": 6,
  "npc": { "role": ["classmate"] },
  "choices": [
    {
      "id": "lead", "text": "내가 이끈다", "auto": { "extraversion": 0.8 },
      "check": { "stats": { "charisma": 1, "artistry": 0.5 }, "difficulty": "hard" },
      "success": { "text": "무대가 끝나자 박수가 쏟아졌다.", "effect": { "stat": { "charisma": 1 }, "relation": { "intimacy": 8 } } },
      "fail": { "text": "동선이 엉켜 웃음거리가 됐다.", "effect": { "state": { "stress": 6 }, "relation": { "intimacy": 3 } } }
    },
    { "id": "help", "text": "뒤에서 돕는다", "auto": { "agreeableness": 0.6 }, "result": { "text": "소품을 밤새 만들었다.", "effect": { "stat": { "craft": 0.5 }, "relation": { "intimacy": 5 } } } }
  ]
}
```

| 필드 | 필수 | 뜻 |
|---|---|---|
| `id` | ✔ | `evt_소문자_숫자_밑줄`. **한 번 정하면 절대 바꾸지 않는다**(폐기는 `"deprecated": true`). 전체 파일에서 유일 |
| `title` | ✔ | 짧은 제목(2~8자) |
| `icon` | | 이모지 1개(장면·칩·기록 카드에 쓰임). 넣는 것을 권장 |
| `album` | | `true`면 결과가 기록 탭 **사건 카드**로 평생 남는다. 인생의 전환점만(전체의 20~30%) |
| `notice` | | `true`면 **상태 알림**: 선택 화면·전체 화면 없이 알림 한 줄(토스트·기록)로 지나간다. 선택지 없이(`choices` 금지) `text`와 가벼운 `effect`만. 같은 대응이 반복될 일(피로 누적 등)을 선택 이벤트 대신 알릴 때 |
| `text` | ✔ | 상황 1~2문장. 치환 가능(3장) |
| `when` | | 발생 조건(조건식, 5장). 없으면 항상 |
| `weight` | | 가중치(기본 1). 흔한 일 10~15, 보통 5~8, 드문 일 1~3 |
| `cooldown_days` | | 다시 나오기까지 최소 일수(기본 180, `balance.json` events.cooldown_days) |
| `once` | | `true`면 평생 한 번 |
| `max_times` | | 평생 최대 횟수(1 이상 정수). **풀에서 뽑히는 이벤트에는 넣기를 권장**: 흔한 일 6~10, 보통 3~5, 드문 일 1~2. 없으면 쿨다운만으로 반복된다(8장 반복 감쇠) |
| `npc` | | 등장 인물 규칙(4장). 문구에 `{npc}`가 있으면 **필수** |
| `effect` | | 이벤트가 뜨는 순간 적용할 효과(선택과 무관) |
| `choices` | | 선택지 배열(6장). 없으면 읽기만 하는 이벤트 |
| `next` | | 선택지가 **없는** 이벤트의 다음 단계(7장) |
| `chain` | | 체인 이름(같은 체인의 단계끼리 같은 값) |
| `start` | | `false`면 풀에서 뽑히지 않음(체인 2단계 이후) |
| `tags` | | 분류용 문자열 배열(엔진은 안 씀) |
| `ai` | | `true`면 중요 이벤트(나중에 AI 서술 대상) |
| `note` | | 작성 메모(게임에 안 나옴) |

알 수 없는 필드는 에러다(오타 방지).

## 3. 문구 치환

- `{npc}` → 등장 인물 이름(가족은 "어머니"처럼 역할 이름). `{name}` → 주인공 이름.
- 조사는 **앞 단어 받침에 맞춰** 자동 선택: `{이/가}` `{을/를}` `{은/는}` `{과/와}` `{으로/로}`. 예: `{npc}{과/와} 눈이 마주쳤다` → "민준과 눈이 마주쳤다" / "서아와 눈이 마주쳤다".
  - `{npc}이/가`처럼 괄호 없이 쓰지 말 것. 이름 뒤 조사는 반드시 괄호 형태.
  - `{npc}에게서` `{npc}의`처럼 받침과 무관한 조사는 그냥 붙인다.
- 그 밖의 `{…}`는 에러.
- 문체: 3인칭 관찰자, 과거형 짧은 문장("~했다", "~다"). 선택지 `text`는 행동("먼저 사과한다"), 결과 `text`는 한 문장.

## 4. 등장 인물(`npc`)

이벤트가 뜰 때 규칙에 맞는 **만난 사람** 중 한 명을 무작위로 고른다. 후보가 없으면 그 이벤트는 안 뜬다. (예외: `from: "new"` 만남 이벤트는 새 사람을 데려온다 — 아래 "만남 이벤트")

| 키 | 값 |
|---|---|
| `role` | 역할 id 배열: `father` `mother` `classmate`(반 친구) `schoolmate`(학교 선후배) `childhood`(동네 친구) `teacher` `relative`(친척 어른) `neighbor_kid`(동네 동생) `cousin`(사촌 동생) `coworker`(직장 동료) `club`(동호회 친구) `introduced`(소개받은 사람). 뒤의 셋은 만남 이벤트로만 생긴다 |
| `group` | 사람 탭 묶음 기준: `family` · `friend`(우정 친구 이상 또는 썸 이상) · `acquaintance`(그 밖) 중 배열 |
| `gender` | `"M"` / `"F"` / `"opposite"`(주인공과 다른 성별) / `"same"` |
| `generation` | `peer` `elder` `junior` `family` 중 배열 |
| `age` | 그 사람 나이 조건(`[20, 35]`, `">=18"`) |
| `from` | `"focus"`면 **이번 턴 사람 초점을 준 사람**만. `"new"`면 만남 이벤트(아래) |
| `where` | 그 사람에 대한 조건식. `relation`·`npc`에서 `target`을 생략하면 그 사람 |
| `required` | `false`면 후보가 없어도 뜬다(`{npc}`는 빈칸 — 문구에 `{npc}`를 쓰지 말 것) |

- 이벤트의 `when`도 **그 사람 기준**으로 평가된다. 예: `"when": { "relation": { "romance_stage": "some" } }` = 고른 사람과 썸인 경우만.
- 효과에서 `relation`의 `target`을 생략하면 그 사람: `{ "relation": { "intimacy": 5 } }`.
- 체인의 다음 단계는 **같은 사람**으로 이어진다.

### 만남 이벤트(`"from": "new"`)

성인이 되면 학교에서 만나는 사람이 끊기므로, 새 사람은 만남 이벤트로 들어온다.

```
"npc": { "from": "new", "role": ["coworker"], "gender": "opposite", "age": [22, 40] }
```

- `role`은 **정확히 하나**(그 역할로 만난다). `where`·`group`은 쓸 수 없다(아직 관계가 없으므로).
- 후보: 아직 안 만난 풀 인물(배경 포함) 중 역할 세대·`gender`·`age`가 맞는 사람. 없으면 **오래 연락이 끊긴 지인**(`balance.json` npc.recruit.reunite: 1년 이상 무연락, 지인 이하, 연애 중 아님)과 새 역할로 **재회**한다(관계 수치는 유지). 그마저 없으면 안 뜬다.
- 고른 사람은 그 자리에서 만나고(주변 등급), 이후 접촉·사람 초점·이벤트로 친해지면 핵심 인물로 승격된다.
- 첫 선택 결과에 `relation` 효과로 첫인상(친밀·끌림)을 주면 좋다. `when`으로 나이대(직장 동료 `age [22, 60]` 등)를 꼭 좁힌다.
- 연애 시작 경로 예: 소개팅(`introduced`, `gender opposite`) → 끌림 효과 → 2단계에서 `relation.flags_add ["dating"]`.

## 5. 조건식(`when`, `where`, 선택지 `if`)

모든 키는 AND. `{ "any": [...] }` `{ "all": [...] }` `{ "not": {...} }`로 묶는다. 비교값은 숫자(같음), `">=50"` `"<30"` 문자열, `[최소, 최대]` 범위.

| 키 | 예 | 비고 |
|---|---|---|
| `age` | `">=20"`, `[14, 40]` | 만 나이 |
| `school_stage` | `"elementary"`, `["middle", "high"]` | `preschool` `elementary` `middle` `high` `adult` |
| `school_year` | `[0, 5]` | 0 = 초1 |
| `month` / `season` | `[3, 5]` / `"spring"` | |
| `stat` | `{ "logic": ">=50", "charm": ">=40" }` | 능력치 또는 계열 id(6장 표) |
| `talent` | `{ "looks": ">=70" }` | 재능(잠재) |
| `state` | `{ "stress": ">=60" }` | `health` `happiness` `stress` (0~100) |
| `personality` | `{ "extraversion": ">=60" }` | Big5: `openness` `conscientiousness` `extraversion` `agreeableness` `neuroticism` |
| `flag` / `flags_any` / `flags_none` | `"in_school"` / `["a","b"]` | 주인공 플래그 |
| `relation` | `{ "intimacy": ">=30", "friend_stage": ">=friend", "conflict": false }` | 대상 생략 = 등장 인물. 필드: `intimacy` `trust` `romance`(−100~100), `friend_stage`(`stranger` `acquaintance` `friend` `best_friend`), `romance_stage`(`none` `some` `lover` `engaged` `spouse`), `friend_peak` `romance_peak`(가장 높았던 단계), `conflict`(`false`/`"breakup"` 등), `flag` `flags_none`(관계 플래그), `since_contact`(마지막 접촉 후 일수), `attraction`(끌림 0~1) |
| `relation_stage` | `{ "lover": true }` | 그 단계 이상인 사람이 있는가 |
| `npc` | `{ "role": "classmate", "count": ">=2" }` | 인물 존재 조건 |
| `event_seen` | `"evt_friend_fight"` / `{ "evt_x": ">=2" }` | 그 이벤트를 본 적 있나 / 횟수 |
| `life_stage` | `"midlife"`, `["retirement", "farewell"]`, `{ "parenting": true, "retirement": false }` | **인생 단계 태그**(11장): 문자열 = 그 단계, 목록 = 하나라도, 객체 = 각각 참/거짓. 30대 이후 이벤트는 나이 대신 이것을 쓰기를 권장 |
| `chance` | `0.3` | 30% 확률(가급적 `weight`로 조절) |
| `opportunity` | `0.3` | **경험 기회** 확률: 30% × 집안 형편 배수(하위 분위 0.6 ~ 상위 1.6, 상위 1%·0.1%는 더). 유학·해외여행·레슨·캠프처럼 돈이 드는 경험 이벤트의 `when`에 |

### 가정환경 조건(가정환경 세션)

주인공 집안 기준. 값 목록은 `data/defs/family.json`(household)·`data/defs/regions.json`에 있다.

| 키 | 예 | 값 |
|---|---|---|
| `city` | `"seoul_gangnam"`, `["bs_haeundae","dg_suseong"]`, `{ "school": ">=4" }`, `{ "region": "지방 중소도시" }`, `{ "province": "jeju" }` | city id(`data/defs/regions.json`) 또는 그 동네 속성: `school` `housing` `jobs`(1~5, 비교식), `region`(5분류), `province`(seoul gyeonggi incheon busan daegu gwangju daejeon ulsan sejong gangwon chungbuk chungnam jeonbuk jeonnam gyeongbuk gyeongnam jeju) |
| `income_decile` | `">=8"`, `[1, 3]` | 집안 소득분위 1(하위 10%)~10(상위 10%) |
| `income_tier` | `["top1", "top01"]` | `normal`(1~9분위) `top10` `top1` `top01` |
| `family_class` | `"local_elite"` | `normal` `local_elite`(지역 유지) `chaebol`(재벌급) |
| `housing` | `"own_apt"`, `{ "tenure": "monthly" }`, `{ "apt": true }` | `own_apt`(자가 아파트) `jeonse_apt` `monthly_rent`(월세) `villa` `house`(단독). `tenure`: `own` `jeonse` `monthly` |
| `dual_income` | `true` | 맞벌이 |
| `siblings` | `0`(외동), `">=2"`(합), `{ "older": ">=1" }`, `{ "younger": 0 }` | 형제 수(손아래는 태어난 뒤부터 셈) |
| `parenting` | `"strict"` | `strict`(엄격) `autonomous`(자율) `overprotective`(과보호) `neglect`(방임) |
| `family_mood` | `"discord"` | `harmonious`(화목) `normal` `discord`(불화) |
| `care` | `"grandparents"` | 어릴 때 돌봄: `parents` `grandparents` `daycare`(어린이집·방과후) |
| `constitution` | `"sickly"` | `healthy` `normal` `sickly`(잔병치레) |
| `pet` | `true`(아무거나), `false`(없음), `"dog"` | `dog` `cat` `small` |
| `family_type` | `"한부모"` | `양부모` `한부모` `조손` |
| `grandparents_live_with` | `true` | 조부모와 동거 |
| `lives_together` | `true` | (인물 스코프 안에서) 그 가족 인물과 같이 사는지 — 이혼 뒤 따로 사는 부모는 `false`. `npc` 스코프 조건과 같이 쓴다 |

- 등장 인물 역할에 가족이 늘었다: `sibling`(형제 — 화면엔 형·누나·오빠·언니·남동생·여동생), `grandparent`(할머니·할아버지, 함께 살거나 키워 줄 때만). 한부모·조손이면 `father`/`mother`가 없을 수 있다 → 부모 이벤트는 후보가 없으면 그냥 안 뜬다.
- 형편 이벤트 작성 요령: 돈이 드는 경험은 `opportunity`, 형편이 어려운 집 이야기는 `income_decile: [1, 3]`, 학군 이야기는 `city: { "school": ">=4" }`. 한 이벤트로 "잘사는 집만" 혜택을 주지 말고, 어려운 집에도 다른 종류의 이야기(아르바이트·형제 돌봄·이웃)를 준다.

## 6. 선택지(`choices`)

```json
{ "id": "apologize", "text": "먼저 사과한다", "if": { ... }, "auto": { "agreeableness": 0.8 }, "result": { "text": "...", "effect": { ... }, "next": "evt_..." } }
```

- `id`: 이벤트 안에서 유일한 짧은 영문(`talk`, `ignore`).
- `if`: 고를 수 있는 조건(안 맞으면 버튼 비활성, 자동 결정에서도 제외). 최소 한 선택지는 항상 고를 수 있게.
  - 이벤트에 `"hide_locked_choices": true`를 두면 `if`가 안 맞는 선택지는 비활성 대신 **아예 안 보인다**(해당 없는 선택지 — 미혼의 '주말 부부', 집이 없을 때 '세놓기'. 세션 7③ 주거 이벤트).
- `auto`: 자동 결정(스모크 테스트·안 고르고 넘긴 경우) 성향 계수, −1~1. `{ "extraversion": 0.8 }` = 외향적일수록 이걸 고름, 음수면 반대. 선택지마다 **서로 다른 성향**을 주면 인물별로 다른 삶이 나온다.
- `auto_if`(선택): 조건식. 참이면 자동 결정 가중치를 크게(× `balance.events.auto_if_weight`) 올린다. 시스템이 정한 계획을 자동 결정이 따르게 할 때 쓴다(13장 교육 결정 이벤트).
- 결과는 둘 중 하나:
  - 판정 없음: `result`.
  - 판정 있음: `check` + `success` + `fail`(둘 다 필수, `result`와 함께 쓰지 않음).
- 결과(`result`/`success`/`fail`): `text`(한 문장), `effect`(효과식), `next`(다음 단계 id), `next_delay_days`(다음 단계까지 일수, 기본 1), `context`(체인 컨텍스트 태그 배열, `next`가 있을 때만 — 7장).

### 성공 판정(`check`)

```json
"check": { "stats": { "charisma": 1, "empathy": 0.5 }, "relation": { "romance": 0.2 }, "context_bonus": { "talked": 5 }, "bonus": 0, "difficulty": "hard", "luck": 15 }
```

- 점수 = 능력치 **가중 평균**(`stats`의 값이 가중치) + Σ(관계 수치 × 계수) + `bonus` + Σ(체인에 쌓인 태그의 `context_bonus`).
  - 관계 수치가 **음수**면 `balance.json` events.relation_negative_scale(0.5)만큼만 깎인다(다툰 사이라도 화해 판정이 막히지 않게).
- 성공 = 점수 + 무작위(−luck ~ +luck) ≥ 난이도. `luck` 기본 15. 화면에 성공 확률 %가 보인다.
- **최종 확률은 `chance_min`~`chance_max`(15~90%)로 잘린다**(balance.json). 아무리 어려워도 15%, 아무리 쉬워도 90%.
- `difficulty`는 **말로 쓰기를 권장**: `"easy"` `"normal"` `"hard"` `"very_hard"`. 그 나이 또래 평균 능력치(balance.json events.difficulty.typical 곡선) + 단계 보정(−10 / −3 / +6 / +12)으로 계산되어 **나이가 바뀌어도 체감 난이도가 같다.** 숫자도 되지만(고정값) 나이대별로 확률이 크게 달라진다.
- **성공률 가이드(권장 범위)**: 평범한 주인공 기준 선택지 성공률 **30~80%**. `easy` ≈ 75~90%, `normal` ≈ 55~70%, `hard` ≈ 35~50%, `very_hard` ≈ 20~35%(관계·컨텍스트 보너스 전). 확인: `npm run balance`의 선택지별 성공률 표.
- 주의: `looks`(외모)는 평균이 50대로 다른 능력치보다 높다. 가중치를 크게 주면 판정이 쉬워진다(0.5 이하 권장).
- 능력치(0~100): `comprehension`(이해력) `logic`(논리) `language`(언어) `stamina`(체력) `athletics`(운동신경) `looks`(외모) `style`(센스) `empathy`(친화력) `charisma`(화술·리더십) `artistry`(예술감각) `creativity`(창의력) `craft`(손재주). 계열(평균): `intellect` `physical` `charm` `social` `creative`.
- **숫자 난이도 감각**(쓸 경우): 자동 진행 기준 평균 능력치는 8세 10, 15세 20, 25세 28, 35세 32, 50세 36 정도. 관계 계수는 0.1~0.3(관계 수치 30이면 +3~9). `context_bonus`는 3~12.

### 효과식(`effect`)

| 키 | 예 | 비고 |
|---|---|---|
| `stat` | `{ "logic": 1 }` | 능력치 직접 증감. 이벤트 한 번에 0.3~2 정도(크면 성장 밸런스가 깨짐) |
| `talent` | `{ "logic": 1 }` | 재능(아주 드물게) |
| `state` | `{ "stress": 5, "happiness": -3, "health": -2 }` | 상태값. 보통 ±3~15 |
| `personality` | `{ "conscientiousness": 1 }` | Big5 변화. ±1~2 |
| `relation` | `{ "intimacy": 5, "trust": -3, "romance": 8, "attraction": 0.3, "contact": true, "flags_add": ["dating"] }` | 대상 생략 = 등장 인물. 보통 ±3~15. `contact`: 연락한 것으로 침. `attraction`: 끌림 증감(0~1로 잘림, 연애 축이 있는 역할만). **끌림이 0이면 연애 수치가 자라지 않으므로**, 연애 시작 이벤트(첫눈·설렘·소개팅)는 0.2~0.5를 준다. 연인은 `flags_add ["dating"]` + 연애 수치 30 이상 |
| `flags_add` / `flags_remove` | `["x"]` | 주인공 플래그 |
| `npc` | `{ "id": "npc_001", "meet": true }` | 인물 만남 등 |
| `family_change` | `{ "kind": "job_loss" }`, `{ "income_mult": 1.2 }` | **가정 변화**(아래). 인생에 한두 번인 큰일에만 |

### 가정 변화(`family_change`)

`kind`(묶음, `data/defs/family.json` household.changes) 또는 연산을 직접 쓴다. 둘 다 쓰면 직접 쓴 값이 우선.

| kind | 하는 일 |
|---|---|
| `job_loss` | 주 소득자 무직, 소득 ×0.55, 분위기 한 단계 나빠짐 |
| `promotion` | 소득 ×1.2 |
| `business_fail` | 소득 ×0.5, 자산 −1.5억, 부채 +1억, 분위기↓, 집 한 단계 아래 |
| `move` | 같은 권역의 다른 city로 이사 |
| `transfer` | 아무 city로 이사 + 전학(버스 `school_transferred`) |
| `sibling_birth` | 동생이 태어남(가족 인물·관계 생성) |
| `divorce` | 한부모가 되고 한 부모는 따로 삶(접촉 줄어듦), 소득 ×0.65, 자산 ×0.6, 집 한 단계 아래 |

연산: `income_mult` `assets_mult` `assets_add`(만 원) `debt_add`(만 원) `employment`(`"none"`·`"regular"` 등, 주 소득자) `mood`(id 또는 +1/−1 = 한 단계 좋아짐/나빠짐) `parenting` `city`(id, `"same_region"`, `"random"`) `housing`(id, `"upgrade"`, `"downgrade"`) `transfer` `sibling: "younger"` `divorce`. 소득·자산이 바뀌면 분위·구간·wealth가 다시 계산된다.

## 7. 체인(2~4단계)

```json
{ "id": "evt_romance_glance", "chain": "romance_start", "npc": {...}, "when": {...},
  "choices": [{ "id": "talk", "text": "...", "check": {...}, "success": { "text": "...", "next": "evt_romance_confess" }, "fail": { "text": "..." } }] },
{ "id": "evt_romance_confess", "chain": "romance_start", "start": false, "npc": {...},
  "choices": [{ "id": "confess", ..., "success": { ..., "next": "evt_romance_first_date" }, "fail": {...} }] },
{ "id": "evt_romance_first_date", "chain": "romance_start", "start": false, "npc": {...}, "choices": [...] }
```

- 첫 단계만 풀에서 뽑힌다. 2단계부터는 `"start": false`.
- 결과의 `next`가 다음 단계를 `next_delay_days`일 뒤로 예약한다. 체인 진행 중에는 **촘촘 모드(하루 턴)**가 되고, 새 이벤트가 끼어들지 않는다.
- `next`가 없는 결과로 끝나면 체인 종료 → 촘촘 모드 해제. 예약된 단계의 `when`이 그때 안 맞으면 체인이 끊긴다(종료와 같음).
- 모든 단계에 같은 `chain`과 같은 `npc` 규칙을 적는다(인물은 첫 단계 사람으로 고정).
- `next`가 가리키는 id가 없으면 검증 에러.

### 체인 컨텍스트 보너스

앞 단계에서 한 선택이 뒷 단계 판정에 영향을 주게 한다.

```
1단계 결과: { "text": "먼저 사과했다.", "next": "evt_friend_makeup", "context": ["apologized"] }
2단계 판정: "check": { "relation": { "trust": 0.2 }, "context_bonus": { "apologized": 10, "cooled_off": 5 }, "difficulty": "normal" }
```

- 결과의 `context` 태그는 체인이 끝날 때까지 쌓인다(단계마다 합쳐짐). 태그 이름은 자유(소문자 영문).
- 뒷 단계 `check.context_bonus`에서 태그별 점수를 더한다(3~12 권장, 10이면 확률 약 +33%p).
- 쓰임: 사과 → 화해 쉬움, 대화 성공 → 고백 쉬움, 소개팅 분위기 좋음 → 두 번째 만남 쉬움.

## 8. 발생 규칙(참고)

- 한 턴의 발생 수는 기간 길이에 비례한다(포아송). 연간 추첨 기대치는 미취학 1.5회, 초등 3회, 중고 5회, 그 외 30세 미만 6회, 30세 이후 4.5회다(`balance.json`의 `events.rate`). 한 턴 최대 2회(`max_per_turn`).
- 조건·쿨다운·once·max_times를 통과한 이벤트 중 가중치 비율로 뽑는다(같은 턴 중복 없음).
- **반복 감쇠**: 가중치 = `weight` × max(`repeat_floor`, `repeat_decay`^본 횟수)(balance.json 0.8 / 0.15). 많이 본 이벤트일수록 덜 나오고 새 이벤트가 앞선다. 그래도 평생 반복 상한은 `max_times`로 정한다.
- 선택을 기다리는 이벤트가 있으면 **다음 턴이 막힌다**(엔진 `turnGate`). 저장·새로고침·불러오기 뒤에도 그 선택 장면부터 다시 뜬다. `auto` 성향은 자동 진행·'선택 자동 결정' 설정에서만 쓰인다.
- 빨리 넘기기(DESIGN 4.1)는 선택 이벤트에서 항상 멈춘다. 선택지 없는 이벤트·알림은 요약 카드에 칩으로만 남는다.
- 성인기에 이벤트·일정이 없으면 여러 주를 한 턴에 넘긴다(DESIGN 3.2). 대기 중인 선택·체인이 있으면 넘기지 않는다.

## 9. 작성 규칙(체크리스트)

1. id는 `evt_<분류>_<내용>`(예: `evt_teen_exam_cheat`). 기존 id와 겹치지 않게.
2. `when`으로 **나이대**를 반드시 좁힌다(`school_stage` 또는 `age`). 풀 이벤트엔 `max_times`를 넣는다.
3. 문구에 `{npc}`가 있으면 `npc` 규칙을 넣는다. 조사는 `{이/가}` 형태로.
4. 선택지는 2~3개, 서로 다른 성향(`auto`)을 대표하게. 좋은 선택만 있지 않게(대가·위험이 있게).
5. `check`를 쓰면 `success`·`fail` 둘 다. 실패도 이야기가 되게(완전한 손해만은 피하기). `difficulty`는 말(`easy`~`very_hard`)로, 성공률 30~80%가 되게.
6. 효과 크기는 6장 범위 안. 한 이벤트가 인생을 바꾸지 않게.
7. 체인은 2~4단계, 2단계부터 `"start": false`.
8. 실제 사건이나 실존 인물·브랜드는 쓰지 않는다.
9. JSON만 출력(주석 금지 — 설명은 `note` 필드에).
10. `icon`은 모든 이벤트에, `album: true`는 기억에 남을 일(첫 경험·고백·화해·큰 대회 등)에만.
11. **반복 대신 체인 + 알림**: 상태값 조건(예: 스트레스 높음)으로 자주 걸리는 이야기는 선택 이벤트 하나를 반복시키지 말고 "첫 경고(선택) → 누적(체인, 선택) → 회복 또는 결과(선택 없음)" 짧은 체인 + 그 뒤 반복은 `notice` 알림으로. 예: `evt_adult_heavy_morning` → `evt_overwork_signal` → `evt_overwork_crash`, 반복은 `evt_overwork_notice`. 플레이 리포트 목표: 어떤 전략에서도 한 이벤트가 선택 화면의 15% 이하.
12. 나이 범위는 끝도 정한다(`[60, 72]`처럼). 끝이 열린 이벤트(`">=60"`)가 많으면 노년 풀이 한두 이벤트로 쏠린다.

### 9.1 민감 주제 수위 (DESIGN 14.18-4, 2026-12-13)

외도·이혼·난임·질병·사망·빚·실직·가족 갈등 같은 주제는 **갈등 장면까지** 쓴다.

- **쓰는 것**: 다툼 대화(무엇을 두고 부딪히는지), 인물의 감정(서운함·분노·두려움·죄책감·체념), 관계 변화(친밀·신뢰 하락, 별거·이별), 결과(이혼 서류, 치료 결정, 장례, 남은 사람의 일상). 숫자 효과는 6장 범위 안에서.
- **쓰지 않는 것**:
  - 노골적인 성적 묘사. 외도·연애는 "만났다", "선을 넘었다", "밤을 같이 보냈다" 수준에서 장면을 끊는다. 신체 묘사·행위 묘사는 하지 않는다.
  - 폭력의 상세 묘사. 다툼은 말과 감정까지만 쓴다. 신체 폭력·자해·학대가 이야기에 필요하면 일어난 사실과 결과(신고·상담·분리·치료)만 짧게 쓰고 과정은 묘사하지 않는다.
  - 죽음과 질병의 고통을 자극적으로 늘이는 묘사. 진단·투병·임종은 사실과 감정 중심으로 쓴다.
- **실명 고용처**: `data/real/employers.json`의 실명 기업·기관을 특정해서 비리·사고·괴롭힘·부당해고 같은 부정적 사건을 만들지 않는다(DESIGN 14.17-6). 부정적 직장 사건은 `employer_type`·가명 고용처·"회사" 같은 일반 명칭으로 쓴다.
- 미성년(학령기) 인물이 나오는 이벤트에는 연애·성적 맥락의 묘사를 넣지 않는다. 학대·방임은 위 폭력 규칙을 따른다.

| 주제 | 좋은 예 | 나쁜 예 |
|---|---|---|
| 외도 | "{npc}의 휴대폰에 낯선 이름이 계속 떴다. '설명해 봐.' 긴 침묵 끝에 {npc}{이/가} 고개를 숙였다. 그날 밤 너는 거실에서 잤다." | 상대와의 만남을 신체·행위 중심으로 묘사하는 문장 |
| 부부 싸움 | "'또 그 얘기야?' 목소리가 높아졌고, {npc}{은/는} 현관문을 세게 닫고 나갔다. 며칠째 집 안이 조용하다." | 밀치거나 때리는 장면을 동작 하나하나로 묘사하는 문장 |

## 10. GPT에게 줄 프롬프트 예시

```
아래 문서(docs/EVENTS.md)의 형식을 정확히 지켜서 한국 배경 인생 시뮬레이션 이벤트 JSON을 만들어줘.
- 대상: 중고등학생(school_stage middle/high), 15개
- 그중 3개는 반 친구(role classmate)가 등장, 1개는 2단계 체인
- 기존 id: (data/events의 id 목록 붙여넣기) 와 겹치지 않게
- 출력은 { "_note": "...", "events": [...] } 하나만, 다른 말 없이
```

생성 결과를 `data/events/새파일.json`으로 저장 → `npm test`로 검증 → 에러 메시지(파일·경로·이유)를 그대로 GPT에 돌려주면 고친다.

## 11. 인생 단계 태그(`life_stage`)

30대 이후는 학교처럼 나이를 나누는 틀이 없어서 이벤트가 비기 쉽다. 그래서 **인생 단계**를 데이터(`data/defs/life_stages.json`)로 정의하고, 이벤트 `when`·선택지 `if`에서 조건식 `life_stage`로 쓴다. 단계는 겹칠 수 있다(예: 45세 부모 = 육아 + 중년 위기).

| id | 이름 | 지금 정의(`when`) | 대표 체인(`data/events/life_stages.json`) |
|---|---|---|---|
| `marriage_age` | 결혼 적령 | 미혼(`flags_none married`) 30~39세 | 청첩장 시즌 → 명절의 질문 → 나의 속도 →(연인에게 프러포즈 성공 시) 결혼식. 결혼식은 관계 플래그 `married`(배우자 단계) + 주인공 플래그 `married` |
| `parenting` | 육아 | 주인공 플래그 `parent`, 60세 미만 | 첫 울음(결혼한 29~44세, `parent`를 붙임) → 새벽 세 시 → 일과 육아 사이 |
| `midlife` | 중년 위기 | 40~49세 | 거울 속 얼굴 → 뜻밖의 제안 → 마흔의 답 |
| `farewell` | 이별 | 50세 이상 | 부고(이름 없는 은사) → 오랜만의 얼굴들 → 남은 사람에게 |
| `retirement` | 은퇴 | 60세 이상 | 마지막 출근(60~66세, 플래그 `retired`) → 은퇴 후 첫 월요일 → 새 일과 |
| `elder_health` | 노년 건강 | 70세 이상, 또는 60세 이상 + 건강 35 이하 | 재검 안내(70~85세) → 병원 대기실 → 몸에 맞춘 하루 |

- 쓰는 법: `"when": { "life_stage": "retirement", "age": [60, 75] }`. 단계 안에서도 **나이 끝을 정한다**(9장 12번) — 한 단계가 수십 년이면 앞쪽에 몰린다.
- 결혼·자녀·직업·사망 시스템이 생기면 단계의 `when`만 그 시스템 조건으로 바꾼다. 이벤트 쪽은 그대로 둔다(id 불변).
- 새 단계가 필요하면 `life_stages.json`에 추가(조건식에 `chance`·`life_stage` 금지). 없는 단계 id를 쓰면 `npm test`(tests/life-stage.test.js)가 실패한다.
- 아이는 육아·입시 이벤트에서 `parent` 플래그(또는 `parenting` 단계)로 확인하고, 본문에는 “아이”로 부른다. 60세 이후에는 `parent`가 있는 판에서 첫 손주 만남이 `grandparent` 플래그를 붙인다. 이후 손주 이벤트는 이 플래그를 확인한다.
- 배우자가 등장하면 `npc.where: { "relation": { "flag": "married" } }`로 대상을 찾는다. 출근 마지막 날 이후의 이야기는 `retired` 플래그로 확인한다.
- 부고가 나올 때는 이름 없는 어른이나 친구로 쓴다. `{npc}`가 등장하는 이별은 이사처럼 이후 연락과 재회가 가능한 장면에 쓴다.

## 12. 나이대별 필요 이벤트 수(GPT 생성 배치 계획)

목표는 **어떤 10년에도 처음 보는 선택 이벤트가 판마다 3개 이상**이고 한 이벤트가 선택 화면의 15% 이하를 차지하는 것이다. 밸런스 테스트의 플레이 리포트가 전략 5가지와 여러 시드로 검사한다. 성인기에는 10년 동안 45~60번을 추첨하므로(8장) 조건이 다른 선택 이벤트가 같은 시기에 골고루 열리도록 배치한다.

| 나이대 | 추가 배치 전 시작 가능 수(열린 나이 포함) | 초기 목표 | 당시 추가 권장 수 | 주로 쓸 조건·주제 |
|---|---|---|---|---|
| 0~9세 | 7 | 25 | 18 | `school_stage` preschool·elementary, 가정환경 조건(5장) — 가족·놀이·첫 경험 |
| 10~19세 | 16 | 40 | 24 | middle·high — 시험·진로·축제·첫사랑·친구 갈등 |
| 20~29세 | 14 | 40 | 26 | `age [19, 29]` — 대학·첫 직장·자취·연애·군대(남) |
| 30~39세 | 15 | 35 | 20 | `life_stage` marriage_age·parenting, 직장 — 이직·내 집·결혼·출산 |
| 40~49세 | 16 | 30 | 14 | midlife·parenting — 승진·학부모·부모 돌봄·건강 신호 |
| 50~59세 | 13 | 30 | 17 | farewell·parenting — 자녀 독립·부모 간병·부고·노후 준비 |
| 60~69세 | 17 | 30 | 13 | retirement·farewell — 은퇴·손주·배움·여행 |
| 70세 이상 | 15 | 25 | 10 | elder_health·farewell — 병원·동창·기록·정리 |

- 위 표는 중후반·연애 배치 전 기준이다. `age`·`school_stage`·`life_stage` 범위가 해당 나이대와 겹치는 시작 단계(선택지 있는, 알림이 아닌) 이벤트를 센다. 끝이 열린 이벤트(`">=20"`)는 20세 이후 각 나이대에 포함되므로 실제 등장 수는 조건과 선택에 따라 다르다.
- 배치 하나 = 한 나이대 15~20개 + 그중 2~3개는 2~3단계 체인. 생성 뒤 `npm run balance`(또는 `npm test`)의 플레이 리포트 "10년 구간 고유 선택(평균/최소)"·"10년 구간 선택 화면"을 확인한다.

| 추가 파일 | 전체 | 풀에서 시작 | 이어지는 단계 | 주요 소재 |
|---|---:|---:|---:|---|
| [`thirties.json`](../data/events/thirties.json) | 20 | 18 | 2 | 결혼 생활, 돌봄 교대, 중간 연차 업무 |
| [`middle_years.json`](../data/events/middle_years.json) | 20 | 18 | 2 | 자녀 입시·독립, 부모 돌봄, 중년의 일과 생활 |
| [`senior_years.json`](../data/events/senior_years.json) | 20 | 18 | 2 | 은퇴, 일상 건강, 손주, 친구와의 이별 |
| [`romance_variety.json`](../data/events/romance_variety.json) | 15 | 13 | 2 | 청소년기 호감, 성인 만남과 관계 확인, 중년 이후 데이트 |

연애 시작은 이미 만난 사람과 호감이 생기는 장면, 새 사람을 만나는 체인, 썸에서 연애를 확인하는 장면으로 나눴다. 기존 `evt_romance_glance`의 평생 상한은 4회, 쿨다운은 365일이다. 새 호감 이벤트와 교제 확인에는 연인 이상 관계가 없고 결혼 플래그가 없다는 조건을 사용한다. 중후반의 반복 장면에는 평생 상한을 두어 새 이벤트가 나올 자리를 남긴다.

## 13. 교육 조건(세션 6)

교육 시스템(`education`)이 학기 성적·고교 유형·수능·대학·전공·군 복무를 정한다. 이벤트는 아래 조건으로 그 결과를 확인한다. 정의 목록은 `data/defs/education.json`, 샘플은 [`education.json`](../data/events/education.json)(10개).

| 조건 | 값 | 예 |
|---|---|---|
| `grade` | 최근 학기 9등급(1이 최고) 비교식, 또는 `{ "pct": 백분위(높을수록 좋음), "grade": 등급 }` | `{ "grade": "<=2" }` 상위권 · `{ "grade": ">=6" }` 하위권 · `{ "grade": { "pct": [40, 70] } }` |
| `school_type` | 고교 유형 `general` `special`(특목) `autonomous`(자사) `vocational`(특성화), 고교 전이면 `none`. 목록 가능 | `{ "school_type": "vocational" }` |
| `university_tier` | `sky` `seoul_top` `seoul` `metro` `flagship` `regional` `junior`, 또는 `any`(대학 등록함)·`none`. 목록 가능 | `{ "university_tier": ["sky", "seoul_top"] }` |
| `major_field` | `humanities` `social` `business` `education` `natural` `engineering` `medical` `arts`. 목록 가능 | `{ "major_field": "medical" }` |
| `exam_retake` | `true` = 지금 재수 중인 해 · 비교식 = 재수 횟수(0~1) | `{ "exam_retake": true }` |
| `military` | `serving`(복무 중) `done`(전역) `exempt`(면제) `none`(대상 아님·아직). 남자만 복무 | `{ "military": "serving" }` |
| `edu_option` | 결정 이벤트 전용: 지금 고를 수 있는 진로(`special` `autonomous` `vocational` `general` / `enroll` `retake` `work`) · `{ "plan": ... }` = 시스템의 자동 결정 계획 | 선택지 `if`·`auto_if` |

- `grade`·`school_type`·`university_tier`·`major_field`·`exam_retake`·`military`는 인물 스코프(`npc.where`)에서 그 NPC의 교육 경로를 본다. 예: `"npc": { "role": "classmate", "where": { "university_tier": "sky" } }`.
- 학교 시기는 기존 `school_stage`·`school_year`(10~12 = 고1~고3)·`affiliation`과 함께 쓴다. 소속 유형에 `retake`(재수생)·`military`(군 복무)가 추가됐다.
- 효과 `education`: `{ "term_bonus": 0.15 }`(다음 학기 성적에 z 보정, 누적 ±1) — 시험 기간·상담 같은 이벤트가 쓴다. `decide`·`high_school`·`major`는 아래 결정 이벤트 전용이다.

### 13.1 결정 이벤트(시스템이 부른다, `start: false`)

| id | 언제 | 선택지 |
|---|---|---|
| `evt_edu_highschool_apply` | 중3 2학기 성적표 뒤 | 특목·자사·특성화(조건 맞을 때만 `edu_option`)·일반고 |
| `evt_edu_exam_result` | 수능 다음 달 결과 발표(12월 6일) | 등록(합격 있을 때)·재수(1회까지)·취업 |
| `evt_edu_major` | 등록 직후 | 적성 1순위·2순위·하고 싶은 것 |

- 이 셋은 id를 바꾸지 않는다. 선택지마다 `auto_if: { "edu_option": { "plan": "..." } }`가 있어 자동 결정은 시스템 계획을 따른다. 이벤트가 안 뜨거나 고르지 않으면 시스템이 계획대로 정한다.
- 결과 장면(성적표 카드·수능 당일·결과 발표·합격 챕터·입대·졸업)은 이벤트가 아니라 로그 장면(`data/scenes.json` education)이다. 같은 장면을 이벤트로 또 만들지 않는다.

### 13.2 작성 규칙

- 수능·성적표·합격처럼 시스템이 이미 보여 주는 순간 대신, 그 **사이의 일상**(시험 기간·수행평가·모의고사·진로 상담·재수 학원·새내기·군 생활)을 쓴다.
- 성적에 따라 선택지를 나눌 때 `if`에 `grade`를 쓰고, 최소 한 선택지는 조건 없이 둔다. 성적 보정은 `term_bonus` 0.1~0.2 안에서.
- 대학·전공 이벤트는 `university_tier: "any"` + 나이 끝(`age [18, 26]` 등)을 함께 둔다. 재수·군 이벤트는 `max_times`를 1~2로.
- 학기말 성적표는 큰 변화(등급 2단계 이상 · 고3 · 특수 고교 판정)일 때만 카드로 뜨고 나머지는 한 줄 알림이다(DESIGN 13.2). 성적표 직후를 노리는 이벤트는 `grade` 조건으로 쓰되, 카드가 떴다고 가정하지 않는다.
- 하위권도 대부분 어딘가 합격한다(전문대 정원). '대학에 못 갔다'는 상황은 성적보다 형편·진로 선택(`{ "edu_option": "work" }`, 특성화고)으로 쓴다.
- 대량 생성은 세션 8 이후(DESIGN 19.4). 그때 나이대 10~29세 배치에 위 조건을 섞어 쓴다.

## 14. 가계 조건(세션 6.1)

세션 6.1부터 집안 돈은 **가구 대차대조표**(거주 주택·투자 부동산·사업체 지분·금융자산 / 주담대·전세대출·사업대출·임대보증금·신용대출)를 매년 1월 결산한 값이다. 주인공 개인 돈(용돈·세뱃돈 저축)은 가구와 따로 센다. 금액 단위는 **만 원**.

| 조건 | 예 | 뜻 |
|---|---|---|
| `household_net_worth` | `{ "household_net_worth": ">=100000" }` | 주인공 가구 순자산(10억 이상). 인물 스코프면 그 사람의 부모 가구 |
| `personal_money` | `{ "personal_money": ">=100" }` | 주인공 개인 돈 100만 원 이상 |
| `asset_component` | `{ "asset_component": "realty" }` · `["realty", "business"]` · `{ "realty": true, "mortgage": false }` | 그 구성요소를 가졌는지. id: `home` `home_deposit` `realty` `business` `financial` / `mortgage` `jeonse_loan` `business_loan` `rent_deposit` `credit` |
| `economy_cycle` | `{ "economy_cycle": "recession" }` · `["boom", "normal"]` | 올해 경기(`boom` `normal` `recession` — `balance.economy.market.cycles`) |
| `income_decile` `income_tier` `family_class` | (5장 가정환경 조건) | 생성 때 값이 아니라 **최근 결산 값**. 실직·승진·은퇴로 해마다 바뀔 수 있다 |

효과 `{ "transfer": { "kind": "tuition", "amount": 400 } }`는 가구 금융자산에서 주인공 개인 돈으로 400만 원을 옮긴다(`"to": "household"`면 개인 → 가구, 가진 만큼만). `kind`는 기록용 이름(`allowance` `new_year_money` `tuition` `gift` 등, 표시 이름은 `data/scenes.json` economy.transfer_names). 가구 금융자산이 모자라면 신용대출로 메운다.

작성 규칙
- 큰 돈 사건(사업 실패·상속·복권)은 `family_change`(6장)로 쓴다. 돈의 흐름은 economy가 대차대조표에 반영한다.
- 금액 조건은 넓게(10억 이상·1억 미만처럼). 경계값에 걸치는 조건은 결산마다 켜졌다 꺼진다.
- 건물주·임대 이벤트는 `{ "asset_component": "realty" }`, 자영업 이벤트는 `"business"`로 거른다. 집안 직업 라벨(`asset_type`)은 구성요소에서 계산한 결과라 직접 쓰지 않는다.

## 인물 소속·연애 규칙

- 이벤트의 직접 효과와 모든 선택 결과에서 `relation.romance`·`relation.attraction` 또는 연인 플래그를 쓰면 `npc.gender`는 `"opposite"`여야 한다. 동성 대상으로 전달된 연애·끌림 증가도 관계 엔진에서 무시한다.
- `{ "affiliation": { "type": "middle", "grade": [1, 3] } }`는 현재 스코프 인물의 소속을 검사한다. 인물 스코프가 없으면 주인공을 검사한다. `affiliation`에는 유형 문자열이나 유형 목록도 쓸 수 있다.
- `{ "same_institution": true }`는 스코프 인물이 주인공과 같은 기관에 있을 때 맞는다. 스코프 밖에서는 NPC ID를 값으로 지정할 수 있다. 미소속끼리는 같은 기관으로 세지 않는다.
- `{ "social_affinity": ">=0.6" }`는 스코프 인물과 주인공 사이의 사회적 동질성을 검사한다. 스코프 밖에서는 `{ "social_affinity": { "target": "npc_001", "value": ">=0.6" } }`처럼 쓴다.
- `npc.from: "new"`는 나이·성별·역할 조건에 맞는 인물을 사회적 동질성에 따라 선택한다. 목표 계층의 후보가 없으면 설정된 한도에서 해당 지역·계층의 배경 인물을 만들 수 있다.

## 15. 관계 심화(세션 6.5)

관계는 한 사람에 대해 **연결(복수)·우정 단계·연애 단계·감정·기억**으로 나뉘고, 모든 변화는 원인(`event`·`personality`·`time`·`rumor`·`ritual`·`favor` …)과 함께 기록된다. 이벤트 효과 안의 변화는 원인 `event`(ref = 이벤트 id)로 자동 기록되므로 따로 적을 것은 없다. 아래 조건식은 `npc.where`·`when`(인물 스코프)에서 그 사람을 본다.

### 15.1 조건식

| 키 | 예 | 뜻 |
|---|---|---|
| `tie` | `{ "tie": "coworker" }` | 그 사람과의 연결(여러 개 가능: classmate·schoolmate·senior·junior·club·coworker·boss·subordinate·friend_of_friend …) |
| `sentiment` | `{ "sentiment": ["rival", "feud"] }` | 감정(warm·rival·feud·grudge·neutral) |
| `one_sided` | `{ "one_sided": "me" }` | 짝사랑(me = 내가, them = 상대가, true = 어느 쪽이든) |
| `memory` | `{ "memory": "first_love" }` · `{ "memory": { "betrayal": ">=20" } }` | 공유 기억(태그·세기) |
| `recall` | `{ "recall": "fading" }` | 망각 단계(active·fading·forgotten) — 동창회처럼 "오랜만인 사람"을 고를 때 |
| `reunion` | `{ "reunion": "class_reunion" }` | 그 계기로 다시 만났는지(true = 재회 뒤 기간) |
| `relation_cause` | `{ "relation_cause": "rumor" }` | 최근 변화 원인 중 그 종류가 있는지 |
| `relation.favor` | `{ "relation": { "favor": ">=10" } }` | 은혜 잔고(+ = 상대가 갚을 차례, − = 내가 빚짐) |
| `circle` | `{ "circle": "club" }` · `{ "circle": { "kind": "club", "member": true } }` | 주인공이 그 종류의 열린 모임에 있다 / 스코프 인물이 같은 모임에 있다(`closed: true`면 닫힌 모임 포함) |
| `circle_reputation` | `{ "circle_reputation": ">=20" }` · `{ "circle_reputation": { "class": "<=-20" } }` | 모임 평판(−100~100, 나쁨 ≤−20 · 보통 · 좋음 ≥20) |
| `rumor` | `{ "rumor": { "tone": "<0", "heard": true } }` | 주인공에 대한 소문이 돈다(`kind`·`tone`, `heard` = 스코프 인물이 들었다, `about: "scope"` = 그 사람 소문) |
| `romance_mood` | `{ "romance_mood": { "boredom": ">=60" } }` | 스코프 연인의 권태·질투(0~100)·사귄 햇수(`years`) |
| `cheating` | `true` · `{ "by": "partner" }` · `{ "partner": "scope", "discovered": true }` | 주인공이 몰래 바람 중 / 연인이 바람 중 / 그 연인과 얽힌 바람이 들켰다 |
| `heartbreak` | `">=30"` · `{ "cheated_on": ">=1" }` | 연애 상처(0~100), 바람 당한·피운·이별 횟수 |
| `breakup_reason` | `"boredom"` · `{ "scope": ["distance", "values"] }` | 마지막 이별 사유 / 스코프 인물과의 이별 사유 |

### 15.2 효과식

| 키 | 예 | 뜻 |
|---|---|---|
| `ritual` | `{ "ritual": { "kind": "wedding", "attend": true } }` | 의례(wedding·funeral·first_birthday·holiday_greeting) 참석/불참 — 수치는 `defs/relations.json` rituals. 참석하면 그 자리에서 멀어진 지인과 재회할 수 있다 |
| `ask_favor` | `{ "ask_favor": "help" }` | 부탁(help·money_small, 세션 7 예약: job_referral·emergency_cash). 받아 줄지는 확률(친밀·신뢰·은혜 잔고·부담) |
| `reunite` | `{ "reunite": "class_reunion" }` | 스코프 인물과 그 계기로 재회 |
| `circle_reputation` | `{ "circle_reputation": { "kind": "club", "amount": 8 } }` · `{ "shared": true, "amount": -10 }` | 모임 평판(종류 / 스코프 인물과 같이 있는 모임) |
| `rumor` | `{ "rumor": { "about": "hero", "kind": "kind_act" } }` | 소문 시작(kind_act·achievement 좋은 / gossip·betrayal·cheating 나쁜 / breakup) — 아는 사람 사이로 달마다 퍼진다 |
| `romance_mood` | `{ "romance_mood": { "boredom": -30 } }` | 스코프 연인의 권태·질투 조정 |
| `break_up` | `{ "break_up": "boredom" }` | 스코프 연인과 그 사유로 헤어진다(주인공 결정). 사유: `defs/romance.json` breakup_reasons |
| `cheating_discover` | `{ "cheating_discover": true }` | 스코프 연인과 얽힌 숨긴 바람이 드러난다 |

### 15.3 규칙

- **연인은 한 명이 기본.** 연인이 있는데 다른 이성과 `romance_stage: "lover"`가 되면 그것이 바람(`cheating`)이다. 이벤트가 `dating` 플래그를 직접 붙이지 않는다(검증 에러).
- 연애·끌림·바람은 **이성만**(`npc.gender: "opposite"`). 성인 한정 가벼운 관계(casual·one_night)는 세션 8.
- 모임 종류는 `class`(반)·`club`(동아리)·`team`(팀)·`chat`(단톡방)·`alumni`(동창 모임). "group"이라는 말은 쓰지 않는다.
- 의례·부탁은 **선택지**로 참석/불참·부탁/혼자를 보여 준다(가벼운 의례는 `notice: true` 알림으로 기본 참석도 가능 — 샘플 돌잔치·명절 안부).
- 이별 사유는 엔진이 기록한다: 이벤트 효과로 연애 수치가 떨어져 헤어지면 사유를 추정(바람 발각 → cheating, 이사 → distance, 권태 ≥70 → boredom, 군 복무·재수 → career, 집안 → family_opposition, 성향 충돌 → values).
- 샘플: `data/events/relations_deep.json`(청첩장·부고·돌잔치·명절 안부·부탁·질투·권태·흔들림·뒷말·동아리 엠티·동창회). 모두 평생 1회 — 대량 작성 시 `max_times`·`weight`는 기존 이벤트 기준(흔한 일 10~15, 드문 일 1~3)으로.


## 16. 직업 조건(세션 7②)

세션 7②부터 직장은 **매년 1월 연간 사이클**(14.6)을 돈다: 모듈(실적·발령·교대·시험·면허·매출·구독자·선수 수명·정년) → 인사평가 S~D → 승진(사다리 표, `data/defs/ladders.json`) → 연봉 = 급여 밴드 × 고용처 배수 × (1 + 평가 가산) → 구조조정·정년 → 이직 제안. 주인공·NPC·부모가 같은 규칙이다(NPC는 `career_tendency`로 직군을 고르고, 부모는 생성 때 직업명에 직업·직급이 붙는다).

| 조건 | 예 | 뜻 |
|---|---|---|
| `job` | `true` · `"job_banker"` · `{ "family": "finance" }` · `{ "tag": "bank" }` | 본업이 있는지 / 그 직업 / 직군 / 직업 이벤트 태그 |
| `job_family` | `"finance"` · `["medical", "education"]` | 지금 직업의 직군(`defs/work.json` families) |
| `rank` | `"manager"` · `{ "min": "manager" }` | 지금 직급 id / 그 직급 이상(같은 사다리 안 순서). 은행: `clerk` 계장 → `assistant_manager` 대리 → `manager` 과장 → `deputy_gm` 차장 → `team_leader` 팀장 → `branch_manager` 지점장 … |
| `employer_type` | `"large"` · `["public", "mid"]` | 고용처 유형(`defs/employers.json` types) |
| `evaluation` | `"S"` · `["C", "D"]` | 가장 최근 인사평가 등급 |
| `job_module` | `"rotation"` · `"transfer"` · `"sales_pressure"` | 지금 직업에 켜진 모듈 id 또는 모듈 이벤트 태그: `sales_target`/`sales_pressure` · `rotation`/`transfer` · `shift`/`night_shift` · `exam_track`/`promotion_exam` · `license`/`licensed` · `revenue`/`self_employed` · `audience`/`audience` · `career_window`/`short_career` · `tenure`/`tenure` |
| `work_style` | `true`(근무 중) · `false` · `"shift"` | 근무 방식(휴직 중이면 거짓) |
| `work_status` | `"employed"` · `["job_seeking", "unemployed"]` · `"leave"` | 주인공 일 상태(NPC 스코프에선 거짓) |
| `job_wish` | `true` · `"job_doctor"` · `{ "family": "medical" }` | 꿈꾸는 직업 |
| `job_prep` | `true` · `"job_civil9"` | 시험 준비 중 |
| `job_seek` | `{ "months": ">=6", "fails": ">=2" }` | 구직 기간(개월)·공채 낙방 시즌 수 |
| `edu_track` | `"medicine"` · `"any"` · `"none"` | 다닌·다니는 전문 트랙(13.4) |

효과

| 효과 | 예 | 뜻 |
|---|---|---|
| `job_eval_bonus` | `{ "job_eval_bonus": 0.3 }` | 올해 인사평가에 z 가점(±). 다음 1월 평가에 쓰이고 사라진다 |
| `job_quit` | `{ "job_quit": "burnout" }` | 지금 직장을 그만둔다(사유 `quit` `burnout` 등, 퇴직금은 엔진이 계산) |

작성 규칙
- 직급·평가·연봉 변화는 **엔진이 정한다.** 이벤트로 승진시키지 말고 `job_eval_bonus`로 평가에 영향을 준다(“큰 프로젝트를 맡았다” → 성공 0.3, 실패 -0.3).
- 직장 사람은 `npc.role`이 `coworker`(동료)이고, 나이 차로 `senior`·`junior`, 상사는 `boss` 연결이 붙는다. 상사 이벤트는 `{ "relation": { "tie": "boss" } }`로 거른다. 직장 모임은 사람 탭 '모임별'의 "직장 모임".
- 은행 영업점 이벤트는 `{ "job_module": "sales_pressure" }`(실적 압박), 지방 발령 이벤트는 `"transfer"`로 거른다. 발령으로 근무 도시가 바뀌어도 **이사는 강제하지 않는다**(주거 선택은 세션 7③).
- 공무원 승진 시험 이벤트는 `"promotion_exam"`, 자영업 이벤트는 `"self_employed"`, 크리에이터는 `"audience"`.
- 군 복무·주거·돈·건강 이벤트는 세션 7③ 조건이 생긴 뒤에 쓴다.
