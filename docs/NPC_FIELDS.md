# NPC 가족 새 필드 채우기 (data/npcs.json)

이 문서만 보고 `data/npcs.json`의 각 NPC `family`에 **가정환경 새 필드**를 채울 수 있게 쓴 작업 지침이다.
값의 뜻·분포는 `data/defs/family.json`(household)·`data/defs/regions.json`에 있고, 규칙 위반은 `npm test`(데이터 스키마 검증)가 잡는다.

## 0. 원칙

1. **기존 필드는 그대로 둔다**: `wealth`(1~5), `region`(5분류), `type`(가족 형태). 값을 바꾸지도, 지우지도 않는다. 새 필드는 이 셋과 **맞게** 고른다(2장).
2. 새 필드는 **전부 선택**이다. 빠진 필드는 게임이 기본값으로 채운다(5장). 확실하지 않으면 비워 둔다 — 틀린 값보다 빈 값이 낫다.
3. NPC의 `id`·다른 필드(`personality`, `talents`, `career_tendency` …)는 건드리지 않는다. `family` 안에만 키를 추가한다.
4. 금액(월 소득·자산)은 **직접 쓰지 않는다**. 분위·구간만 쓰면 게임이 2027년 기준 금액으로 바꾼다.
5. 다 채운 뒤 `npm test`가 통과해야 한다.

예(채우기 전 → 후):

```json
"family": { "wealth": 4, "region": "서울 강남권", "type": "양부모" }
```

```json
"family": {
  "wealth": 4, "region": "서울 강남권", "type": "양부모",
  "city": "seoul_seocho", "income_decile": 8, "income_tier": "normal", "class": "normal",
  "housing": "own_apt", "dual_income": true,
  "parents_employment": "regular", "parents_job_field": "legal_finance", "parents_edu": "college",
  "siblings": { "older": 0, "younger": 1 },
  "parenting": "strict", "mood": "normal", "care": "parents",
  "grandparents_live_with": false, "constitution": "healthy", "pet": null
}
```

## 1. 필드와 허용값

| 필드 | 타입 | 허용값 | 뜻 |
|---|---|---|---|
| `city` | 문자열 | 3장 city id | 자란 시·군·구 |
| `income_decile` | 정수 | 1~10 | 집안 소득분위. 1 = 하위 10%, 10 = 상위 10% |
| `income_tier` | 문자열 | `normal` `top10` `top1` `top01` | 상위 구간. 1~9분위는 `normal`, 10분위는 `top10`(상위 10%)·`top1`(상위 1%)·`top01`(상위 0.1%) |
| `class` | 문자열 | `normal` `local_elite` `chaebol` | 계층: 보통, 지역 유지(지역 토착 부자·인맥), 재벌급 |
| `housing` | 문자열 | `own_apt` `jeonse_apt` `monthly_rent` `villa` `house` | 자가 아파트, 전세 아파트, 월세, 빌라, 단독주택 |
| `dual_income` | 불리언 | `true` `false` | 맞벌이 |
| `parents_employment` | 문자열 | `regular` `self` `irregular` `none` | 주 소득자 고용: 정규직, 자영업, 비정규직, 무직·전업 |
| `parents_job_field` | 문자열 | 아래 표 | 주 소득자 직업 분야 |
| `parents_edu` | 문자열 | `high` `college` `grad` | 부모(대표) 학력: 고졸, 대졸, 대학원졸 |
| `siblings` | 객체 | `{ "older": 0~5, "younger": 0~5 }` | 손위·손아래 형제 수(본인 제외). 현실적으로 합 0~3 |
| `parenting` | 문자열 | `strict` `autonomous` `overprotective` `neglect` | 양육: 엄격, 자율, 과보호, 방임 |
| `mood` | 문자열 | `harmonious` `normal` `discord` | 집안 분위기: 화목, 보통, 불화 |
| `care` | 문자열 | `parents` `grandparents` `daycare` | 어릴 때 돌봄: 부모 직접, 조부모, 어린이집·방과후 |
| `grandparents_live_with` | 불리언 | `true` `false` | 조부모와 동거 |
| `constitution` | 문자열 | `healthy` `normal` `sickly` | 체질: 건강, 보통, 잔병치레 |
| `pet` | 문자열 또는 `null` | `null` `dog` `cat` `small` | 반려동물: 없음, 강아지, 고양이, 작은 동물 |

직업 분야(`parents_job_field`):

| id | 이름 | 학력 하한 | 어울리는 재능(talents) | 형편 |
|---|---|---|---|---|
| `medical` | 의료 | college | logic, comprehension | 간호사 4~8분위, 약사·의사·한의사 8~10분위 |
| `legal_finance` | 법률·금융 | college | logic, language, charisma | 중상~상위 |
| `public` | 공공·행정 | — | comprehension, stamina | 중간 |
| `education` | 교육 | college | language, comprehension, empathy | 중간~중상 |
| `office` | 사무·기획 | — | logic, language, charisma | 넓게 |
| `it` | IT·연구 | college | logic, creativity | 중간~상위 |
| `manufacturing` | 생산·기술 | — | craft, stamina, athletics | 하위~중간 |
| `transport` | 건설·운송 | — | stamina, athletics | 하위~중간 |
| `service` | 서비스·판매 | — | empathy, style | 하위~중간 |
| `business` | 자영업 | — | charisma, empathy | 넓게(가게~사업체). `parents_employment`는 `self` |
| `arts` | 예술·미디어 | — | artistry, creativity, style | 넓게 |
| `agri` | 농림어업 | — | stamina, craft | 하위~중간, 지방 중소도시 위주 |

## 2. 개연성 규칙

**[검사]** 표시는 `npm test`가 오류로 잡는다(`data/defs/family.json` household.npc_rules). 나머지는 지켜야 할 작성 기준이다.

### 2.1 지역

- **[검사]** `city`의 권역은 `region`과 같아야 한다(3장 표에서 그 권역 밑의 id만).
- 같은 권역 안에서는 `wealth`에 맞게: wealth 4~5는 학군·집값 높은 곳(학군 4~5: 서울 강남구·서초구·송파구·양천구·노원구, 성남·과천·용인·안양, 인천 연수구, 부산 해운대구·동래구, 대구 수성구, 광주 남구, 대전 유성구·서구, 울산 남구, 세종 등), wealth 1~2는 집값 낮은 곳(학군 1~2)을 우선.
- 지방 중소도시 NPC는 시 이름(`gb_pohang` 등)이나 `…_etc`(기타 시군)를 쓴다.

### 2.2 형편

- **[검사]** `income_decile`은 `wealth`에 맞게:

  | wealth | income_decile |
  |---|---|
  | 1 | 1~2 |
  | 2 | 3~4 |
  | 3 | 5~6 |
  | 4 | 7~8 |
  | 5 | 9~10 |

- **[검사]** `income_tier`: 1~9분위는 `normal`, 10분위는 `top10`·`top1`·`top01` 중 하나(10분위에 `normal` 금지, 9분위 이하에 상위 구간 금지).
- `top1`은 NPC 중 많아야 1~2명, `top01`은 재벌급(아래)에만.
- `housing`(wealth 기준 권장):

  | wealth | 권장 | 가능 |
  |---|---|---|
  | 1 | `monthly_rent` | `villa`, 지방이면 `house` |
  | 2 | `villa`, `monthly_rent` | `jeonse_apt` |
  | 3 | `jeonse_apt`, `own_apt` | `villa`, 지방이면 `house` |
  | 4~5 | `own_apt` | 지방·재벌급이면 `house`(큰 단독) |

  서울 강남권은 wealth 3이어도 전세(`jeonse_apt`)가 자연스럽다. 지방 중소도시는 자가 비율이 높다.
- `dual_income: true`는 **[검사]** `type`이 `양부모`일 때만. wealth 3~4에서 흔하고, wealth 5(재벌·상위 0.1%)는 드물다.
- `parents_employment`: wealth 1은 `irregular`·`none`·`self` 위주, wealth 3~4는 `regular` 위주, wealth 5는 `regular`(전문직·임원)·`self`(사업). `parents_job_field: business`면 `self`.
- `parents_edu`: wealth 1~2는 `high`가 흔하고, wealth 4~5는 `college`·`grad`. 학력 하한이 college인 분야(의료·법률·금융·교육·IT)면 `high` 금지.

### 2.3 계층 — 지역 유지 1~2명, 재벌급 0~1명

- **[검사]** `class: "local_elite"`(지역 유지)는 전체 NPC 중 **최대 2명**, `wealth` 4 이상. 지방(지방 광역시·중소도시)에 어울린다: 지역 건설사·병원·학교재단·땅 부자 집안. `housing`은 `own_apt` 또는 `house`, `parents_employment`는 보통 `self`.
- **[검사]** `class: "chaebol"`(재벌급)은 **최대 1명**(0명도 됨), `wealth` 5, `income_decile` 10, `income_tier` `top01`. 서울 강남권(또는 용산·성북 같은 서울 비강남 부촌)이 자연스럽다. `parents_job_field`는 `business` 또는 `legal_finance`, `parents_employment`는 `self`, `dual_income: false`가 흔하다.
- 나머지는 `normal`(생략해도 `normal`).
- 지금 데이터라면 지역 유지 후보는 wealth 4 이상인 지방 NPC가 없으니 **억지로 만들지 않는다**(0명도 된다). 재벌급 후보는 wealth 5·서울 강남권 NPC(npc_005 정우진)뿐이다.

### 2.4 가족 형태

- `type: "한부모"`: `dual_income: false`, 형편이 한 단계 어려운 쪽이 자연스럽다. `care`는 `grandparents`·`daycare`가 흔하다.
- `type: "조손"`(조부모가 키움): `care: "grandparents"`, `grandparents_live_with: true`, `parents_employment`는 보통 `none`·`irregular`. 데이터에 `"조부모"`라고 적힌 NPC(npc_006)도 같은 뜻으로 보고 이렇게 채운다(**type 값 자체는 고치지 않는다**).
- `grandparents_live_with: true`는 지방·조손·맞벌이 가정에서 흔하다.

### 2.5 성격·재능과의 연결 (NPC의 `personality` big5 0~100, `talents`, `career_tendency`)

- `parenting`:
  - `strict` ← 성실성(conscientiousness) 높음(70+)·신경성 중간 이상, 학업 지향 진로(법조·의료·금융·연구).
  - `autonomous` ← 개방성(openness) 높음(65+), 예술·창작·IT 진로.
  - `overprotective` ← 신경성(neuroticism) 높음(55+)·외향성 낮음.
  - `neglect` ← 형편 어려움(wealth 1~2)·부모 바쁨, 성실성 낮음(40 이하)이거나 일찍 자립한 성격.
- `mood`: 친화성(agreeableness)·정서 안정(신경성 낮음)이면 `harmonious`, 신경성 높고 친화성 낮으면 `discord`. 대부분은 `normal`. `discord`는 2~3명까지만.
- `parents_job_field`: NPC의 재능·진로와 **약하게** 겹치게(부모 직업이 자식 재능의 원인이 아니라 배경). 예: logic·comprehension 높은 NPC → 부모 `medical`·`legal_finance`·`it`; artistry 높음 → `arts`; athletics·stamina → `manufacturing`·`transport`·`public`; 진로 '자영업' → `business`. 절반쯤은 일부러 엇갈리게 둬도 된다(현실감).
- `constitution`: 운동 재능(athletics·stamina) 높으면 `healthy`, 낮고 신경성 높으면 `sickly`도 가능. 대부분 `normal`.
- `siblings`: 장남·장녀 같은 성격(책임감·성실성 높음)이면 `older: 0, younger: 1~2`, 막내 같은 성격(외향·응석)이면 `older: 1`. 외동은 40% 정도.
- `pet`: 대부분 `null`. 단독주택·자가는 `dog`가 자연스럽다.

## 3. city id 목록

`region` 값별로 고른다. 학군·집값은 1(낮음)~5(높음).

#### 서울 강남권

| city id | 이름 | 학군 | 집값 |
|---|---|---|---|
| `seoul_gangnam` | 서울 강남구 | 5 | 5 |
| `seoul_seocho` | 서울 서초구 | 5 | 5 |
| `seoul_songpa` | 서울 송파구 | 4 | 5 |

#### 서울 비강남

| city id | 이름 | 학군 | 집값 |
|---|---|---|---|
| `seoul_gangdong` | 서울 강동구 | 3 | 4 |
| `seoul_yangcheon` | 서울 양천구 | 5 | 4 |
| `seoul_yongsan` | 서울 용산구 | 3 | 5 |
| `seoul_seongdong` | 서울 성동구 | 3 | 4 |
| `seoul_mapo` | 서울 마포구 | 3 | 4 |
| `seoul_gwangjin` | 서울 광진구 | 3 | 4 |
| `seoul_dongjak` | 서울 동작구 | 3 | 4 |
| `seoul_yeongdeungpo` | 서울 영등포구 | 3 | 4 |
| `seoul_jongno` | 서울 종로구 | 3 | 4 |
| `seoul_junggu` | 서울 중구 | 2 | 4 |
| `seoul_nowon` | 서울 노원구 | 4 | 3 |
| `seoul_gangseo` | 서울 강서구 | 3 | 3 |
| `seoul_eunpyeong` | 서울 은평구 | 3 | 3 |
| `seoul_seongbuk` | 서울 성북구 | 3 | 3 |
| `seoul_seodaemun` | 서울 서대문구 | 3 | 3 |
| `seoul_guro` | 서울 구로구 | 2 | 3 |
| `seoul_dongdaemun` | 서울 동대문구 | 2 | 3 |
| `seoul_dobong` | 서울 도봉구 | 3 | 3 |
| `seoul_jungnang` | 서울 중랑구 | 2 | 3 |
| `seoul_gwanak` | 서울 관악구 | 2 | 3 |
| `seoul_geumcheon` | 서울 금천구 | 2 | 3 |
| `seoul_gangbuk` | 서울 강북구 | 2 | 3 |

#### 수도권

| city id | 이름 | 학군 | 집값 |
|---|---|---|---|
| `gg_seongnam` | 경기 성남시 | 4 | 5 |
| `gg_gwacheon` | 경기 과천시 | 4 | 5 |
| `gg_yongin` | 경기 용인시 | 4 | 4 |
| `gg_suwon` | 경기 수원시 | 3 | 4 |
| `gg_goyang` | 경기 고양시 | 3 | 4 |
| `gg_hwaseong` | 경기 화성시 | 3 | 4 |
| `gg_hanam` | 경기 하남시 | 3 | 4 |
| `gg_gwangmyeong` | 경기 광명시 | 3 | 4 |
| `gg_anyang` | 경기 안양시 | 4 | 4 |
| `gg_uiwang` | 경기 의왕시 | 3 | 4 |
| `gg_gunpo` | 경기 군포시 | 3 | 4 |
| `gg_bucheon` | 경기 부천시 | 3 | 3 |
| `gg_namyangju` | 경기 남양주시 | 3 | 3 |
| `gg_gimpo` | 경기 김포시 | 3 | 3 |
| `gg_paju` | 경기 파주시 | 3 | 3 |
| `gg_siheung` | 경기 시흥시 | 2 | 3 |
| `gg_ansan` | 경기 안산시 | 2 | 3 |
| `gg_pyeongtaek` | 경기 평택시 | 2 | 3 |
| `gg_uijeongbu` | 경기 의정부시 | 3 | 3 |
| `gg_gwangju` | 경기 광주시 | 2 | 3 |
| `gg_osan` | 경기 오산시 | 3 | 3 |
| `gg_icheon` | 경기 이천시 | 2 | 3 |
| `gg_yangju` | 경기 양주시 | 2 | 3 |
| `gg_guri` | 경기 구리시 | 3 | 4 |
| `gg_anseong` | 경기 안성시 | 2 | 2 |
| `gg_pocheon` | 경기 포천시 | 1 | 2 |
| `gg_etc` | 경기 경기 기타 시군 | 2 | 2 |
| `ic_yeonsu` | 인천 연수구 | 4 | 4 |
| `ic_seogu` | 인천 서구 | 3 | 3 |
| `ic_namdong` | 인천 남동구 | 3 | 3 |
| `ic_bupyeong` | 인천 부평구 | 3 | 3 |
| `ic_michuhol` | 인천 미추홀구 | 2 | 3 |
| `ic_gyeyang` | 인천 계양구 | 2 | 3 |
| `ic_junggu` | 인천 중구 | 2 | 3 |
| `ic_etc` | 인천 인천 기타(동구·강화·옹진) | 1 | 2 |

#### 지방 광역시

| city id | 이름 | 학군 | 집값 |
|---|---|---|---|
| `bs_haeundae` | 부산 해운대구 | 4 | 4 |
| `bs_suyeong` | 부산 수영구 | 3 | 4 |
| `bs_dongnae` | 부산 동래구 | 4 | 4 |
| `bs_namgu` | 부산 남구 | 3 | 3 |
| `bs_yeonje` | 부산 연제구 | 3 | 3 |
| `bs_geumjeong` | 부산 금정구 | 3 | 3 |
| `bs_busanjin` | 부산 부산진구 | 3 | 3 |
| `bs_gijang` | 부산 기장군 | 2 | 3 |
| `bs_gangseo` | 부산 강서구 | 2 | 3 |
| `bs_bukgu` | 부산 북구 | 2 | 3 |
| `bs_saha` | 부산 사하구 | 2 | 2 |
| `bs_sasang` | 부산 사상구 | 2 | 2 |
| `bs_etc` | 부산 부산 원도심(중·서·동·영도) | 2 | 2 |
| `dg_suseong` | 대구 수성구 | 5 | 4 |
| `dg_dalseo` | 대구 달서구 | 3 | 3 |
| `dg_bukgu` | 대구 북구 | 3 | 3 |
| `dg_donggu` | 대구 동구 | 2 | 3 |
| `dg_dalseong` | 대구 달성군 | 2 | 3 |
| `dg_junggu` | 대구 중구 | 2 | 3 |
| `dg_namgu` | 대구 남구 | 2 | 2 |
| `dg_seogu` | 대구 서구 | 2 | 2 |
| `gj_namgu` | 광주 남구 | 4 | 3 |
| `gj_gwangsan` | 광주 광산구 | 3 | 3 |
| `gj_seogu` | 광주 서구 | 3 | 3 |
| `gj_bukgu` | 광주 북구 | 3 | 3 |
| `gj_donggu` | 광주 동구 | 2 | 2 |
| `dj_yuseong` | 대전 유성구 | 4 | 4 |
| `dj_seogu` | 대전 서구 | 4 | 3 |
| `dj_junggu` | 대전 중구 | 3 | 3 |
| `dj_daedeok` | 대전 대덕구 | 2 | 2 |
| `dj_donggu` | 대전 동구 | 2 | 2 |
| `us_namgu` | 울산 남구 | 4 | 4 |
| `us_bukgu` | 울산 북구 | 3 | 3 |
| `us_donggu` | 울산 동구 | 2 | 3 |
| `us_ulju` | 울산 울주군 | 2 | 3 |
| `us_junggu` | 울산 중구 | 3 | 3 |

#### 지방 중소도시

| city id | 이름 | 학군 | 집값 |
|---|---|---|---|
| `sj_sejong` | 세종 세종시 | 4 | 4 |
| `gw_wonju` | 강원 원주시 | 3 | 3 |
| `gw_chuncheon` | 강원 춘천시 | 3 | 3 |
| `gw_gangneung` | 강원 강릉시 | 2 | 3 |
| `gw_etc` | 강원 강원 기타 시군 | 1 | 2 |
| `cb_cheongju` | 충북 청주시 | 3 | 3 |
| `cb_chungju` | 충북 충주시 | 2 | 2 |
| `cb_jecheon` | 충북 제천시 | 2 | 2 |
| `cb_etc` | 충북 충북 기타 시군 | 1 | 2 |
| `cn_cheonan` | 충남 천안시 | 3 | 3 |
| `cn_asan` | 충남 아산시 | 2 | 3 |
| `cn_seosan` | 충남 서산시 | 2 | 3 |
| `cn_dangjin` | 충남 당진시 | 2 | 3 |
| `cn_etc` | 충남 충남 기타 시군 | 1 | 2 |
| `jb_jeonju` | 전북 전주시 | 3 | 3 |
| `jb_iksan` | 전북 익산시 | 2 | 2 |
| `jb_gunsan` | 전북 군산시 | 2 | 2 |
| `jb_etc` | 전북 전북 기타 시군 | 1 | 2 |
| `jn_yeosu` | 전남 여수시 | 2 | 3 |
| `jn_suncheon` | 전남 순천시 | 3 | 3 |
| `jn_mokpo` | 전남 목포시 | 2 | 2 |
| `jn_gwangyang` | 전남 광양시 | 2 | 3 |
| `jn_etc` | 전남 전남 기타 시군 | 1 | 1 |
| `gb_pohang` | 경북 포항시 | 3 | 3 |
| `gb_gumi` | 경북 구미시 | 3 | 3 |
| `gb_gyeongsan` | 경북 경산시 | 2 | 3 |
| `gb_gyeongju` | 경북 경주시 | 2 | 2 |
| `gb_andong` | 경북 안동시 | 2 | 2 |
| `gb_etc` | 경북 경북 기타 시군 | 1 | 1 |
| `gn_changwon` | 경남 창원시 | 3 | 3 |
| `gn_gimhae` | 경남 김해시 | 3 | 3 |
| `gn_yangsan` | 경남 양산시 | 3 | 3 |
| `gn_jinju` | 경남 진주시 | 3 | 3 |
| `gn_geoje` | 경남 거제시 | 2 | 3 |
| `gn_etc` | 경남 경남 기타 시군 | 1 | 2 |
| `jj_jeju` | 제주 제주시 | 3 | 4 |
| `jj_seogwipo` | 제주 서귀포시 | 2 | 3 |

## 4. 작업 순서

1. NPC마다 `wealth`·`region`·`type`·`personality`·`talents`·`career_tendency`를 읽는다.
2. 3장에서 `region`에 맞는 `city`를 고른다(2.1).
3. `income_decile` → `income_tier` → `class` → `housing` → `dual_income` → `parents_employment`·`parents_job_field`·`parents_edu` 순으로 2.2~2.3 표에 맞게.
4. `parenting`·`mood`·`care`·`siblings`·`grandparents_live_with`·`constitution`·`pet`을 2.4~2.5로.
5. 전체를 보고 다양성 확인: 모두 화목·외동·자가 아파트가 되지 않게. 재벌급 0~1명, 지역 유지 0~2명.
6. `npm test` 실행. 실패하면 메시지(`npcs.npcs[3].family: wealth 2면 income_decile 3~4` 같은 형식)대로 고친다.

## 5. 비워 둔 필드의 기본값

빈 필드는 랜덤 없이 이렇게 채워진다(`data/defs/family.json` household.defaults).

| 필드 | 기본값 |
|---|---|
| `city` | 그 `region`에서 인구가 가장 많은 city |
| `income_decile` | wealth 1→2, 2→4, 3→6, 4→8, 5→10 |
| `income_tier` | 분위에 맞게(10분위면 `top10`) |
| `class` | `normal` |
| `housing` | wealth 1 `monthly_rent`, 2 `villa`, 3 `jeonse_apt`, 4~5 `own_apt` |
| `parenting` / `mood` / `care` / `constitution` | `autonomous` / `normal` / `parents` / `normal` |
| `dual_income` / `grandparents_live_with` | `false` |
| `pet` | `null` |

## 6. 게임에서 쓰이는 곳

- 조회: `family.npcFamily(npcId)` 셀렉터가 기존 필드 + 새 필드(빈 것은 기본값)를 돌려준다.
- 아직 화면·이벤트 조건에서는 쓰지 않는다(가정 조건은 주인공 기준, `docs/EVENTS.md` "가정환경 조건"). 나중에 NPC 이벤트·인물 정보가 이 필드를 읽는다 — 그래서 지금 채워 두는 것.

## 이름·현재 소속·연인

- 미리 작성한 풀 인물의 `name`은 고정이다. 주인공 추천·형제·부모·조부모·연인·즉석 생성 인물은 `data/defs/names.json`의 출생 연대·성별 목록을 공통으로 쓴다.
- `family.city`가 있으면 해당 도시를 기준으로 소속을 계산한다. 빠졌으면 기존 `family.region` 안에서 도시가 정해진다. `affiliation.of(id)`와 `npc.person(id).affiliation`에서 기관 ID·유형·학년·반을 조회한다. 소속은 진행 상태이므로 풀 JSON에 적지 않는다.
- 게임의 연애는 이성 사이에서만 발생한다. 자율 연애의 `life.partner`는 이름, 성별, 출생 연도와 계층 순위를 담는다. 관련 이벤트에는 `npc.gender: "opposite"`가 필요하다.
