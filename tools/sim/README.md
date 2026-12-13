# 라이프 헤드리스 검수

Node.js 22 이상과 CSV 집계용 Python 3 표준 라이브러리만 필요하다. 리포 루트에서 실행한다.

```sh
node tools/sim/run.mjs --bot random,career,social,stable,wanderer,passive \
  --games 100 --seed 1 --age 85 --save-tests 50 --out docs/qa/data/session7_runs.jsonl
node tools/sim/run.mjs --bot extreme --games 12 --seed 601 --workers 1 \
  --out docs/qa/data/session7_extreme.jsonl
node tools/sim/run.mjs --bot career --target-job job_banker --games 40 --seed 613 --workers 1 \
  --out docs/qa/data/session7_bank.jsonl
python3 tools/sim/summarize.py --main docs/qa/data/session7_runs.jsonl \
  --extreme docs/qa/data/session7_extreme.jsonl --bank docs/qa/data/session7_bank.jsonl \
  --csv docs/qa/data/codex-review-7.csv
```

- `--games`는 봇당 판 수다. `--seed`부터 봇 목록 순서대로 한 판씩 번갈아 배정한다. 예를 들어 기본 순서에서 `career`의 첫 시드는 2다. 한 판을 재현할 때는 봇과 해당 시드를 직접 전달한다.
- `--bot random`은 현재 가능한 초점과 대기 이벤트 선택지를 균등 추첨한다. 일반 지원·관계·주거 등 화면의 선택은 봇 정책에 따라 열고, 열린 선택 집합에서 추첨하거나 선호도에 따라 고른다. 미세한 UI 탐색과 설정 토글은 모델링 범위 밖이다.
- `career`는 학업과 일 더 하기, 상향 이직을 우선한다. `social`은 사람 초점과 고백·결혼을 우선한다. `stable`은 재직 중 새 공고를 찾거나 이직을 수락하지 않는다. `wanderer`는 직군 전환, 다른 직장 제안, 발령 거절과 알바 중단을 선호한다. `passive`는 초점을 비우고 가끔 휴식하며 간헐적으로 즉시 입직 공고에 지원하고 제안 만료 시 엔진 결정을 기다린다.
- 기본 6종은 포인트 모드의 재능·환경 예산을 엔진으로 검증한다. 출생지·소득분위·가구 형태·양육·체질 일부는 지정하고 나머지는 생성 규칙에 맡긴다. `extreme`은 자유 모드에서 최저 재능 또는 소수 능력 최고·나머지 최저를 교대한다.
- `--target-job`은 `career`용 보조 시나리오다. 지정 직업만 희망·지원·수락하고, 입직 후 휴식·놀이·운동으로 장기 근속을 시도한다. 취업률 비교의 기본 표본에서 제외한다.
- `--fit`(`--target-job`과 함께)은 그 직업의 재능 요건을 갖춘 표본이다(DESIGN 14.18-1). 커스텀 생성 포인트 모드 안에서 필요 수능 백분위·능력치 요건·핵심 능력치에 재능을 배분한다(`bots.mjs fitTalents`). 희망 직업 도달률 60% 목표는 이 표본 기준이다. 수능 컷이 있는 목표면 진학이 정해질 때까지 공부·학원을 우선하고, 희망 트랙 컷에 못 미치면 재수를 고른다.
- `--age`는 현재 엔진에서의 관찰 종료 나이다. 기본 85세, `--max-turns` 기본 15,000. 세션 7에 사망 판정이 없어 `lifespan`은 빈 값이고 85세 도달은 `age_limit`이다. 이후 사망 검수에는 새 버전의 실제 종료 API 연결이 필요하다.
- `--workers` 기본 최대 2, `--timeout-ms` 기본 90,000. 병렬 실행에서 예외·턴 상한·작업자 시간 초과를 판 단위로 남기고 나머지를 계속한다. 각 판과 이상 유형의 첫 관찰은 각각 `--out`의 JSONL 및 `.issues.jsonl`에 즉시 기록된다. 같은 출력 경로로 재실행하면 덮어쓴다.
- `--save-tests 50`은 반복 없는 시드 표본을 뽑아 각 판의 무작위 턴 직후, 대기 선택을 답하기 전에 실제 세이브 직렬화 → 파싱 → 새 게임 인스턴스에 로드한다. 로드 직후 JSON, 비교 대상 턴 상태·로그 해시, 최종 세이브 상태까지 비교한다. 봇의 RNG 상태는 하니스가 보존한다. 브라우저 IndexedDB는 이 점검 범위 밖이다.
- `worker_rss_mib`는 128턴마다와 판 끝에 본 Node 프로세스 RSS 최대 표본이다. 스레드 공용 프로세스의 값이며 판의 독립 메모리 사용량과 차이가 있다.

한 판의 나이·턴·능력치·개인 돈·주거·본업·급여·소속·관계 수·연인/배우자와 해당 턴 로그를 JSONL로 기록하려면 `--trace`를 쓴다. 출력 줄은 행동 후의 턴 종료 상태다. 턴 시작 전 누른 버튼의 결과는 로그 안 `turn`이 스냅샷 턴보다 하나 앞설 수 있다.

```sh
node tools/sim/run.mjs --bot career --games 1 --seed 2 --age 26 \
  --trace docs/qa/data/career-2-turns.jsonl --out docs/qa/data/career-2-result.jsonl
node tools/sim/run.mjs --bot wanderer --games 1 --seed 119 --load-turn 133 \
  --out docs/qa/data/wanderer-119-load.jsonl
```

엔진 진입은 `createGame` → `newGame` → `nextTurn()`이다. Vite의 JSON 번들과 같은 키로 디스크 파일을 읽는다. 게임의 RNG인 Mulberry32와 봇 RNG를 분리하며, 봇은 공고·선택지·초점 셀렉터가 제공하는 동작만 호출한다. `Math.random` 주입, 날짜 점프, 강제 입직, 자원 수정은 사용하지 않는다.

## 세션 7④ 재검증

main 6524acd 기준이다. 아래 명령은 검수 CSV 세 개를 다시 쓴다. 게임 데이터는 바꾸지 않는다.

```sh
runs=$(mktemp -d)
node tools/sim/run.mjs --bot random,career,social,stable,wanderer,passive --games 100 --seed 1 --age 85 --workers 2 --out "$runs/main.jsonl"
for id in $(node -p 'require("./data/jobs.json").jobs.filter(j=>j.family!=="transition").map(j=>j.id).join(" ")'); do
  node tools/sim/run.mjs --bot career --target-job "$id" --fit --games 20 --seed 613 --age 50 --workers 1 --out "$runs/$id.jsonl"
done
node tools/sim/probe74.mjs 20 > "$runs/probe.jsonl"
node tools/sim/auto74.mjs > "$runs/auto.jsonl"
node tools/sim/debt74.mjs
python3 tools/sim/review74.py "$runs" "$runs/probe.jsonl" "$runs/auto.jsonl"
```

- 판별 CSV에서 target이 빈 행은 기본 표본이다. starts의 turn은 로그 시점이다. audit.pay는 입직·직급·고용처·만 나이 변경 시점의 연액으로, 시간형은 비용 차감 연환산액이다. 별도 pay CSV는 이 관측값을 묶는다.
- probe74는 관계·랜덤의 첫 20시드를 각 두 번 실행한다. search=true만 시간형 재직 중 지원 가능한 정규직 공채 첫 건에 추가 지원하고 해당 공채 합격을 수락한다. 이후 난수 소비가 달라질 수 있다. checks는 전업 12개월을 처음 넘겨 다음 턴까지 남은 건의 정규직 조건이다. choices는 실제로 열린 선택지와 응답이다. auto는 기본 생성과 자동 결정만 쓴 별도 100판이다. probe CSV에서 auto의 starts는 [나이, 턴, 직업]이고 days는 25~64세 직업별 일수다.
- debt74는 현금·신용대출·회생 잔액의 선택 전후를 출력한다. audit.debt는 턴 종료 현금이 −0.1만 원 미만인 연속 구간이다. days는 첫 관측부터 마지막까지의 달력 일수로 한 번만 관측되면 0이다. 턴 안에서 잔액이 회복됐다가 다시 음수가 되는 경우는 구분하지 않는다.
