# 에셋 목록 (GPT/디자이너 전달용)

지금은 모든 그림을 이모지·CSS로 대신 그린다. 아래 파일을 `public/assets/`에 넣고 다시 빌드하면 **코드 수정 없이 자동으로 이미지로 바뀐다.**

- 목록 원본: `data/assets.json` (ID·용도·권장 크기·대체 이모지). 이 문서와 ID가 어긋나면 테스트가 실패한다.
- 파일 경로: ID의 점(.)을 폴더로 바꾼다. `activity.study` → `public/assets/activity/study.png`
- 형식: `png`, `webp`, `svg`, `jpg`, `avif` 중 하나(확장자는 자유, 같은 ID에 하나만).
- 권장 크기는 2배수(레티나) 기준. 화면에는 그보다 작게 표시된다.

## 공통 스타일

- 따뜻하고 단순한 플랫 일러스트, 부드러운 둥근 형태. 한국의 평범한 일상(교실, 학원, 놀이터, 아파트) 분위기.
- 어두운 배경(#12141a 근처) 위에 놓이므로 너무 어두운 색은 피하고, 테두리는 쓰지 않는다.
- 생애 테마 색: 유아 핑크(#ffa8c5) · 학생 민트(#5fd3c6) · 청년 블루(#6ea8ff) · 중년 골드(#e8b65c) · 노년 라벤더(#c9b8e8). 장 배경은 해당 테마 색을 주조로.
- 글자를 그림 안에 넣지 않는다(문구는 화면이 따로 그린다).

## GPT에 줄 프롬프트 틀

```
플랫 벡터 일러스트, 부드러운 둥근 형태, 2~3색, 외곽선 없음, 투명 배경, 글자 없음.
주제: {아래 표의 설명}. 크기: {권장 크기}. 같은 시리즈의 다른 그림과 스타일을 통일.
```

## 로고·앱 아이콘 (2개)

투명 배경 PNG(또는 SVG). 앱 아이콘·시작 화면에 쓴다.

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `logo` | `public/assets/logo.png` | 1024x1024 | 🌱 | 게임 로고(라이프). 새싹·한 사람의 일생 느낌. 투명 배경 |
| `app.icon` | `public/assets/app/icon.svg` | 192x192 | 🌱 | 브라우저 탭 아이콘(favicon). 기본 SVG가 들어 있다 — 바꾸려면 같은 파일을 교체(index.html이 직접 가리킨다) |

## 하단 탭 아이콘 (5개)

단색 라인 아이콘, 선 두께 2px 상당, 여백 10%. 회색조로 칠해도 알아볼 수 있게(선택 안 된 탭은 흑백 처리됨). 투명 배경 PNG/SVG.

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `tab.progress` | `public/assets/tab/progress.png` | 96x96 | ⏳ | 하단 탭 아이콘 — 진행 탭. 단색 라인 아이콘 |
| `tab.me` | `public/assets/tab/me.png` | 96x96 | 🙂 | 하단 탭 아이콘 — 나 탭. 단색 라인 아이콘 |
| `tab.people` | `public/assets/tab/people.png` | 96x96 | 👥 | 하단 탭 아이콘 — 사람 탭. 단색 라인 아이콘 |
| `tab.album` | `public/assets/tab/album.png` | 96x96 | 📔 | 하단 탭 아이콘 — 기록(앨범) 탭. 단색 라인 아이콘 |
| `tab.menu` | `public/assets/tab/menu.png` | 96x96 | ☰ | 하단 탭 아이콘 — 메뉴 탭. 단색 라인 아이콘 |

## 초점 활동 픽토그램 (10개)

3열 그리드 칸(약 110×92px)에 40px 크기로 들어간다. 둥근 플랫 일러스트, 굵은 외곽선 없이 2~3색, 투명 배경.

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `activity.study` | `public/assets/activity/study.png` | 192x192 | 📚 | 초점 활동 픽토그램 — 공부: 혼자 공부한다 |
| `activity.academy` | `public/assets/activity/academy.png` | 192x192 | 🏫 | 초점 활동 픽토그램 — 학원: 돈을 내고 배운다. 공부보다 효율이 좋지만 지친다 |
| `activity.exercise` | `public/assets/activity/exercise.png` | 192x192 | 🏃 | 초점 활동 픽토그램 — 운동: 몸을 쓴다 |
| `activity.grooming` | `public/assets/activity/grooming.png` | 192x192 | 💄 | 초점 활동 픽토그램 — 꾸미기: 옷·머리·스타일을 가꾼다 |
| `activity.art` | `public/assets/activity/art.png` | 192x192 | 🎨 | 초점 활동 픽토그램 — 예술: 그림·음악 |
| `activity.craft` | `public/assets/activity/craft.png` | 192x192 | 🔧 | 초점 활동 픽토그램 — 만들기: 만들기·요리·조립 |
| `activity.reading` | `public/assets/activity/reading.png` | 192x192 | 📖 | 초점 활동 픽토그램 — 독서: 책을 읽는다 |
| `activity.play` | `public/assets/activity/play.png` | 192x192 | ⚽ | 초점 활동 픽토그램 — 놀기: 친구들과 논다 |
| `activity.rest` | `public/assets/activity/rest.png` | 192x192 | 🛌 | 초점 활동 픽토그램 — 휴식: 쉰다. 에너지를 되찾는다 |
| `activity.work_more` | `public/assets/activity/work_more.png` | 192x192 | 💼 | 초점 활동 픽토그램 — 일 더 하기: 야근·자기계발로 일에 더 쓴다(세션 7②) |
| `activity.hourly_shift` | `public/assets/activity/hourly_shift.png` | 192x192 | 🕒 | 시간제 근무 |
| `activity.hourly_night` | `public/assets/activity/hourly_night.png` | 192x192 | 🌙 | 야간 근무 |
| `activity.career_explore` | `public/assets/activity/career_explore.png` | 192x192 | 🧭 | 진로 탐색 |
| `activity.career_cert` | `public/assets/activity/career_cert.png` | 192x192 | 📝 | 자격증·시험 준비 |
| `activity.career_intern` | `public/assets/activity/career_intern.png` | 192x192 | 🧑‍💼 | 인턴·대외활동 |
| `activity.career_hunt` | `public/assets/activity/career_hunt.png` | 192x192 | 📮 | 구직 활동 |
| `activity.person` | `public/assets/activity/person.png` | 192x192 | 🧑 | 초점 활동 픽토그램 — 사람(특정 인물에게 집중) |

## 주인공 아바타 (12개)

원형으로 잘린다(object-fit: cover). 얼굴이 가운데 60% 안에 오게. 단계·성별마다 같은 인물이 자라는 느낌으로 통일.

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `avatar.baby_m` | `public/assets/avatar/baby_m.png` | 512x512 | 👶 | 주인공 아바타 — 아기(0~3세) 남. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.baby_f` | `public/assets/avatar/baby_f.png` | 512x512 | 👶 | 주인공 아바타 — 아기(0~3세) 여. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.child_m` | `public/assets/avatar/child_m.png` | 512x512 | 👦 | 주인공 아바타 — 어린이(4~12세) 남. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.child_f` | `public/assets/avatar/child_f.png` | 512x512 | 👧 | 주인공 아바타 — 어린이(4~12세) 여. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.teen_m` | `public/assets/avatar/teen_m.png` | 512x512 | 🧑 | 주인공 아바타 — 청소년(13~19세) 남. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.teen_f` | `public/assets/avatar/teen_f.png` | 512x512 | 👩 | 주인공 아바타 — 청소년(13~19세) 여. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.adult_m` | `public/assets/avatar/adult_m.png` | 512x512 | 👨 | 주인공 아바타 — 청년(20~39세) 남. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.adult_f` | `public/assets/avatar/adult_f.png` | 512x512 | 👩 | 주인공 아바타 — 청년(20~39세) 여. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.middle_m` | `public/assets/avatar/middle_m.png` | 512x512 | 👨‍🦱 | 주인공 아바타 — 중년(40~59세) 남. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.middle_f` | `public/assets/avatar/middle_f.png` | 512x512 | 👩‍🦱 | 주인공 아바타 — 중년(40~59세) 여. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.senior_m` | `public/assets/avatar/senior_m.png` | 512x512 | 👴 | 주인공 아바타 — 노년(60세~) 남. 상반신, 정면, 둥근 프레임에 들어가는 구도 |
| `avatar.senior_f` | `public/assets/avatar/senior_f.png` | 512x512 | 👵 | 주인공 아바타 — 노년(60세~) 여. 상반신, 정면, 둥근 프레임에 들어가는 구도 |

## 챕터 배경 (8개)

장 타이틀 카드 전체 화면 배경(세로 9:16). 가운데에 큰 흰 글씨가 올라가므로 가운데는 어둡고 단순하게. JPG/WebP 권장(300KB 이하).

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `chapter.ch_baby` | `public/assets/chapter/ch_baby.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제1장 · 아기: 세상의 모든 것이 처음이다. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_elementary` | `public/assets/chapter/ch_elementary.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제2장 · 초등학생: 커다란 가방, 새 신발, 낯선 교실. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_middle` | `public/assets/chapter/ch_middle.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제3장 · 중학생: 조금 큰 교복과 조금 큰 고민들. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_high` | `public/assets/chapter/ch_high.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제4장 · 고등학생: 모두가 같은 방향으로 달리는 3년. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_youth` | `public/assets/chapter/ch_youth.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제5장 · 스무 살 언저리: 이제부터는 내가 정한다. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_thirties` | `public/assets/chapter/ch_thirties.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제6장 · 서른의 시간: 조금씩 자리를 잡아 간다. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_middle_age` | `public/assets/chapter/ch_middle_age.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제7장 · 중년: 돌아보면 꽤 멀리 왔다. (세로 9:16, 위쪽 1/3에 글자가 올라감) |
| `chapter.ch_senior` | `public/assets/chapter/ch_senior.png` | 1080x1920 | CSS 그라데이션 | 챕터 타이틀 배경 — 제8장 · 노년: 천천히, 그러나 깊게. (세로 9:16, 위쪽 1/3에 글자가 올라감) |

## 캘린더 일정 아이콘 (12개)

작은 칩(14~20px)과 연출 카드(72px)에 쓴다. 픽토그램과 같은 스타일.

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `calendar.new_year` | `public/assets/calendar/new_year.png` | 192x192 | 🎍 | 캘린더 일정 아이콘 — 새해 |
| `calendar.birthday` | `public/assets/calendar/birthday.png` | 192x192 | 🎂 | 캘린더 일정 아이콘 — 생일 |
| `calendar.seollal` | `public/assets/calendar/seollal.png` | 192x192 | 🧧 | 캘린더 일정 아이콘 — 설날 |
| `calendar.chuseok` | `public/assets/calendar/chuseok.png` | 192x192 | 🌕 | 캘린더 일정 아이콘 — 추석 |
| `calendar.school_year_start` | `public/assets/calendar/school_year_start.png` | 192x192 | 🏫 | 캘린더 일정 아이콘 — 새 학년 |
| `calendar.semester1_start` | `public/assets/calendar/semester1_start.png` | 192x192 | 🏫 | 캘린더 일정 아이콘 — 1학기 개학 |
| `calendar.summer_vacation` | `public/assets/calendar/summer_vacation.png` | 192x192 | 🏖️ | 캘린더 일정 아이콘 — 여름방학 |
| `calendar.semester2_start` | `public/assets/calendar/semester2_start.png` | 192x192 | 📚 | 캘린더 일정 아이콘 — 2학기 개학 |
| `calendar.suneung` | `public/assets/calendar/suneung.png` | 192x192 | ✏️ | 캘린더 일정 아이콘 — 수능 |
| `calendar.winter_vacation` | `public/assets/calendar/winter_vacation.png` | 192x192 | ⛄ | 캘린더 일정 아이콘 — 겨울방학 |
| `calendar.christmas` | `public/assets/calendar/christmas.png` | 192x192 | 🎄 | 캘린더 일정 아이콘 — 크리스마스 |
| `calendar.year_end` | `public/assets/calendar/year_end.png` | 192x192 | 🔔 | 캘린더 일정 아이콘 — 연말 |

## 기분 아이콘 (6개)

아바타 오른쪽 아래 작은 원(24px) 안에 들어간다. 단순한 얼굴 표정.

| ID | 파일 | 권장 크기 | 지금 대체 | 설명 |
|---|---|---|---|---|
| `mood.great` | `public/assets/mood/great.png` | 128x128 | 😄 | 기분 아이콘 — 아주 좋음 |
| `mood.tired` | `public/assets/mood/tired.png` | 128x128 | 😫 | 기분 아이콘 — 지침 |
| `mood.sad` | `public/assets/mood/sad.png` | 128x128 | 😢 | 기분 아이콘 — 우울 |
| `mood.sick` | `public/assets/mood/sick.png` | 128x128 | 🤒 | 기분 아이콘 — 아픔 |
| `mood.good` | `public/assets/mood/good.png` | 128x128 | 🙂 | 기분 아이콘 — 좋음 |
| `mood.meh` | `public/assets/mood/meh.png` | 128x128 | 😐 | 기분 아이콘 — 그저 그럼 |

## 우선순위 제안

1. 초점 활동 픽토그램(가장 자주 보임) 2. 주인공 아바타 3. 탭 아이콘 4. 챕터 배경 5. 일정·기분 아이콘 6. 로고
