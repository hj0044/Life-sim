# 세션 7④ 직업 소득·고용처 조사

기준일 2026-12-11. 금액은 연간 세전 만 원이며 시급은 원이다. 2027년 게임에는 자료의 기준연도 금액을 물가 보정 없이 사용한다. 시간형 플랫폼과 사업·성과형의 순소득은 영업비용 차감 후 개인소득세 전이다. 조사 결과와 구현용 초기값은 각각 `observed`·`derived`·`proxy`와 `scenario`로 표기했다. 값마다 기준연도·신뢰도·근거를 기록했고, 해당 범위의 수치를 확인하지 못한 필드에는 `null`과 사유를 넣었다. [소득 원자료](../data/real/income.json) · [고용처 목록](../data/real/employers.json)

## 직업별 요약

괄호는 기준연도다. †는 조사 대상 또는 소득 정의가 게임 직무보다 넓거나 다르거나, 분포를 보간한 값이다. 모델 P50은 초기 시나리오이며, 공개 평균은 중위값과 구분한다. 취업자 비중은 조사마다 분모와 시점이 다르며, 배달·택배의 1.51%는 동일한 전체 배달원 지표다. 직업별 근거와 분모는 원자료를 따른다.

| 직업 | 방식 | 조사 중앙값·대리지표 | 모델 P50 | 공개 평균 참고 | 취업자 비중 | 소득 출처 |
|---|---|---:|---:|---:|---:|---|
| 은행원 | 월급 | 5,547 (2021) † | — | 9,324 (2024) | — | [career_255](https://www.career.go.kr/cloud/w/job/view?seq=255) · [wage24](https://www.mods.go.kr/board.es?act=view&bid=11113&list_no=443648&mid=a10301010000) |
| 대기업 사무직 | 월급 | 6,163 (2024) † | — | — | — | [wage24](https://www.mods.go.kr/board.es?act=view&bid=11113&list_no=443648&mid=a10301010000) |
| 일반직 공무원 | 월급 | 3,626 (2021) † | — | — | 0.53% † | [career_362](https://www.career.go.kr/cloud/w/job/view?seq=362) · [recruit26](https://www.mpm.go.kr/mpm/etc/yearlySchedule/) · [civil_law](https://www.law.go.kr/법령/국가공무원법) |
| 초등교사 | 월급 | 4,072 (2021) | — | — | 0.66% | [career_410](https://www.career.go.kr/cloud/w/job/view?seq=410) |
| 의사 | 월급 | 8,500 (2021) † | — | 28,518 (2023) | 0.42% | [career_25](https://www.career.go.kr/cloud/w/job/view?seq=25) · [exams_license](https://www.kuksiwon.or.kr/) · [health23](https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=1492074) |
| 간호사 | 월급 | 3,665 (2021) | — | 5,195 (2023) | 1.23% | [career_354](https://www.career.go.kr/cloud/w/job/view?seq=354) · [exams_license](https://www.kuksiwon.or.kr/) · [health23](https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=1492074) |
| 변호사 | 월급 | 7,770 (2021) | — | — | — | [career_375](https://www.career.go.kr/cloud/w/job/view?seq=375) · [exams_law](https://www.moj.go.kr/moj/406/subview.do) |
| 개발자 | 월급 | 3,730 (2021) | — | — | 1.89% † | [career_834](https://www.career.go.kr/cloud/w/job/view?seq=834) |
| 생산직 | 월급 | 3,358 (2021) † | — | — | 1.28% † | [career_1087](https://www.career.go.kr/cloud/w/job/view?seq=1087) |
| 경찰 | 월급 | 3,900 (2021) | — | — | 0.50% | [career_359](https://www.career.go.kr/cloud/w/job/view?seq=359) |
| 영업직 | 월급 | 3,937 (2021) † | — | — | 2.12% † | [career_474](https://www.career.go.kr/cloud/w/job/view?seq=474) |
| 카페 사장 | 사업·성과 | — | 2,160 (2026) | — | — | [biz24](https://www.mods.go.kr/board.es?mid=a10301090700&bid=11469&act=view&list_no=447531) · [small24](https://www.mss.go.kr/site/smba/foffice/ex/statDB/StReport_fileDownload.do?downType=down&gb=2&rfSeq=3873) |
| 배달 라이더 | 시간 | 2,850 (2021) † | 3,425.8 (2026) | — | 1.51% † | [career_1129](https://www.career.go.kr/cloud/w/job/view?seq=1129) |
| 유튜버 | 사업·성과 | 3,937 (2021) † | 1,400 (2026) | — | 0.12% † | [career_10021](https://www.career.go.kr/cloud/w/job/view?seq=10021) · [youtube](https://support.google.com/youtube/answer/72851?hl=ko) |
| 운동선수 | 사업·성과 | 4,662 (2021) † | 3,900 (2026) | 17,536 (2026) | — | [career_336](https://www.career.go.kr/cloud/w/job/view?seq=336) · [kbo26](https://www.koreabaseball.com/MediaNews/Notice/View.aspx?bdSe=11861) |
| 아르바이트 | 시간 | — | 1,104.5 (2026) | — | — | [min27](https://www.minimumwage.go.kr/minWage/policy/decisionMain.do) · [work25](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156759381) |
| 공기업 직원 | 월급 | — | 6,600 (2025) | 8,905.2 (2025) | 0.50% | [nabo](https://nabo.go.kr/ko/report/budgetAllView.do?idx=9296&pageIndex=1&pageUnit=10&orderBy=&key=2509090001&sc_detailAt=N) · [alio](https://www.alio.go.kr/statistics/employeeAvg.do) |
| 소방관 | 월급 | 4,000 (2021) | — | — | 0.23% | [career_385](https://www.career.go.kr/cloud/w/job/view?seq=385) |
| 직업군인 | 월급 | 3,600 (2021) † | — | — | — | [career_407](https://www.career.go.kr/cloud/w/job/view?seq=407) · [mil_law](https://www.law.go.kr/법령/군인사법) · [mpm26](https://www.mpm.go.kr/mpm/info/resultPay/bizSalary/2026/) |
| 교수 | 월급 | 7,785 (2021) | — | — | 0.30% | [career_364](https://www.career.go.kr/cloud/w/job/view?seq=364) |
| 약사 | 월급 | 6,500 (2021) | — | 8,426 (2023) | 0.19% | [career_23](https://www.career.go.kr/cloud/w/job/view?seq=23) · [exams_license](https://www.kuksiwon.or.kr/) · [health23](https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=1492074) |
| 회계사·세무사 | 월급 | 회계사 7,770 (2021) · 세무사 6,750 (2021) | 7,300 (2021) | — | — | [career_206](https://www.career.go.kr/cloud/w/job/view?seq=206) · [career_224](https://www.career.go.kr/cloud/w/job/view?seq=224) |
| 중등교사(중·고) | 월급 | 4,540 (2021) | — | — | 0.84% | [career_406](https://www.career.go.kr/cloud/w/job/view?seq=406) |
| 디자이너 | 월급 | 3,500 (2021) † | — | — | — | [career_937](https://www.career.go.kr/cloud/w/job/view?seq=937) |
| 요리사 | 월급 | 3,937 (2021) † | — | — | 3.00% | [career_173](https://www.career.go.kr/cloud/w/job/view?seq=173) |
| 미용사 | 월급 | 3,500 (2021) | — | — | 1.26% † | [career_1122](https://www.career.go.kr/cloud/w/job/view?seq=1122) |
| 택배기사 | 시간 | 3,765 (2021) † | 3,748.3 (2026) | — | 1.51% † | [career_371](https://www.career.go.kr/cloud/w/job/view?seq=371) |

## 밸런스 기준

| 지표 | 기준값 | 표본·시점 |
|---|---:|---|
| 연령대별 고용률 | 15–19세 5.8%, 20–24세 40.0%, 25–29세 71.0%, 30대 81.7%, 40대 81.0%, 50대 79.1%, 60세 이상 47.8% | 2026년 10월 전국 경활. 전체 63.3%, 65세 이상 41.5%. [국가데이터처](https://mods.go.kr/board.es?mid=a10301020100&bid=210&act=view&list_no=447893) |
| 시간제·한시적·기간제 | 19.5%, 26.8%, 24.4% | 2026년 8월 임금근로자 2,252.6만 명. 범주 간 중복이 있고 계약 길이 제한 없는 기간제를 단기 계약으로 세지 않는다. [근로형태별 부가조사](https://eiec.kdi.re.kr/policy/materialView.do?num=288340) |
| 청년 첫 일자리 | 평균 근속 18.8개월, 첫 취업까지 평균 11.2개월, 첫 계약 1년 이하 32.0% | 2026년 5월 15–29세 졸업·중퇴 청년. 계약 비율 분모는 첫 일자리 경험자. [청년층 부가조사](https://www.mods.go.kr/boardDownload.es?bid=210&list_no=446080&seq=3) |
| 총급여 1억 원 초과 | 7.33% | 2024년 귀속 연말정산 신고자 2,107만 8,535명 중 154만 5,725명. 공개 통계 재인용으로 계산. 공식 원문에서 직접 확인한 2022년 비교치는 6.4%. [국세통계포털](https://tasis.nts.go.kr/) · [2024 재인용](https://blog.naver.com/smkshin2/224476740293) · [2022 공식 원문](https://www.nts.go.kr/comm/nttFileDownload.do?fileKey=43892840853ccaa95f48f83754c59c58) |
| 2027년 최저임금 | 시간당 10,700원 | 주 40시간·유급주휴 포함 209시간에 월 223만 6,300원. [최저임금위원회](https://www.minimumwage.go.kr/minWage/policy/decisionMain.do) |

## 소득 모델에 전달할 근거

- 월급형의 직급 P10·P50·P90과 1·5·10·15·20·25·30년차 곡선은 기본급 기준 입력이다. 민간 밴드는 구간 조정, 공무원·교육·치안·군인 밴드는 공식 월 기본봉급의 선택 호봉 ×12로 산정했다. 고정수당·교대근무·성과급 등은 기본급과 분리한다. 2026년 국가직 지원 경쟁률은 9급 28.6대 1, 7급 38.4대 1, 5급 행정 32.5대 1·과학기술 25.4대 1이다. 외교관후보까지 포함한 공표 경쟁률은 31.2대 1이다. 공채 접수 경쟁률을 개인 합격 확률로 바로 쓰면 전형별 조건이 사라진다. [봉급표](https://www.mpm.go.kr/mpm/info/resultPay/bizSalary/2026/) · [9급](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156743553) · [7급](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156761979) · [5급·외교관](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156741167)
- 2024년 12월 금융·보험업 평균 월 보수는 777만 원, 대기업은 613만 원, 중소기업은 307만 원이다. 2025년 삼성전자 직원 평균 세전 보수는 1억 5,800만 원, 공기업 일반정규직 평균은 8,905.2만 원, 그 중 시장형은 9,589.5만 원, 준시장형은 8,306.5만 원이다. 직급·근속 구성과 상여가 평균에 들어가므로 개별 기업의 직원 평균급여를 신입 밴드나 기본급에 곱하지 않는다. [임금근로일자리 소득](https://www.mods.go.kr/board.es?act=view&bid=11113&list_no=443648&mid=a10301010000) · [전자공시시스템](https://dart.fss.or.kr/dsab001/main.do) · [삼성전자 사업보고서](https://images.samsung.com/is/content/samsung/assets/global/ir/docs/2025_4Q_Interim_Report.pdf) · [국회예산정책처 p.72](https://www.nabo.go.kr/ko/report/budgetAllView.do?idx=9296)
- 은행 직급 순서는 계장→대리→과장→차장→팀장→지점장→본부장→부행장→은행장이다. 밴드가 적용되는 일반 직원과 임원 보수 공시를 구분한다. 상위 직급은 영업점 수·본부 수·임원 자리에 연결하는 편이 타당하다. 은행당 은행장 1자리는 모델 가정이다. 일반직·경찰·소방의 행정부 현원은 상위 직급 비중의 실증 기준으로 제공한다. 예를 들어 경정은 경찰 현원 144,547명 중 3,562명(2.46%), 소방경은 67,071명 중 7,553명(11.26%)이다. 현원 점유율과 생애 도달률은 따로 검증한다. [인사혁신통계연보](https://www.mpm.go.kr/mpm/lawStat/infoStatistics/hrStatistics/statisticsAnnual/?mode=view&cntId=1023) · [세션 7 설계](../DESIGN.md)
- 시간형 세전 순수입은 시간당 총수입 × 주 근무시간 × 활동 주 수에서 영업비용을 빼서 구한다. 2022년 국토교통부 배달업 조사 응답자의 월평균 총수입은 381만 원, 비용은 95만 원, 순수입은 286만 원이다. 기사별 비용을 차감할 때 유류·보험·장비·수수료를 별도 항목으로 기록한다. 2025년 6월 단시간근로자 평균 시간당 임금총액 16,256원과 월 실근로시간 71.3시간은 전체 단시간근로자 비교 기준이다. 시간제 근로자 법정 야간·연장 가산과 플랫폼 피크 수요 할증은 별도다. 모형 기준 사례는 아르바이트 주 18시간 21.2만 원, 배달 주 48시간 총 87.8만 원·순 65.9만 원, 택배 주 51시간 총 97.4만 원·순 72.1만 원이다. 52주 연환산이므로 쉬는 주와 공백기를 따로 적용한다. [국토교통부 배달업 실태조사](https://www.molit.go.kr/USR/NEWS/dtl.jsp?id=95087683) · [근로기준법](https://www.law.go.kr/법령/근로기준법) · [고용형태별근로실태조사](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156759381)
- 카페 기준 시나리오는 연 매출 1억 8,000만 원에서 영업비용 1억 5,840만 원을 빼 순이익 2,160만 원이다. 2024년 숙박·음식점업의 사업체 소멸률은 14.1%, 해당 종료연도 1·3·5년 코호트 생존율은 67.2%·39.6%·27.8%, 창업비용 평균은 1억 800만 원이다. 소멸·생존은 서로 다른 모집단이며 카페 단독 폐업률에는 별도 값이 필요하다. [기업생멸행정통계](https://www.mods.go.kr/board.es?mid=a10301090700&bid=11469&act=view&list_no=447531) · [소상공인실태조사 표 2-5](https://www.mss.go.kr/site/smba/foffice/ex/statDB/StReport_fileDownload.do?downType=down&gb=2&rfSeq=3873)
- 창작자는 수익이 없는 채널과 수익 신고자를 분리한다. 국세청 자료를 인용한 보도에서 2024년 신고자 34,806명의 평균 수입금액은 약 7,100만 원, 상위 1% 집단 평균은 약 12억 9,339만 원이다. 신고 매출과 필요경비 차감 후 소득 분위는 다르다. 2026 KBO 연봉 평균 1억 7,536만 원은 신인·외국인·아시아쿼터를 뺀 529명 계약 보수이며 모든 종목 운동선수에게 적용하면 과대해진다. [국세청 제출자료 인용](https://mbn.co.kr/news/society/5176154) · [KBO 선수단 등록·보수](https://www.koreabaseball.com/MediaNews/Notice/View.aspx?bdSe=11861)
- 의사와 간호사는 고용처 규모 효과 방향이 다를 수 있다. 공식 조사에서 2023년 요양기관 의사 평균은 2억 8,518만 원, 상급종합병원은 1억 9,976만 원, 종합병원은 2억 5,145만 원, 의원은 3억 2,599만 원이다. 전공의 및 봉직·개원 구성 차이가 섞인 값이다. 봉직 의사에 병원 일반 배수를 일괄 적용하기 전에 경력과 개원 여부를 분리한다. 군의 퇴직은 법정 계급·근속·연령 조건이 달라 공통 60세로 단순화하면 길어진다. [보건의료인력 실태조사](https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=1492074) · [군인사법 제8조](https://www.law.go.kr/법령/군인사법/제8조)

## 실명 고용처

160곳 중 실명 90곳, 가명 전용 70곳이다. 기존 ID 22개는 기존 가명과 함께 유지했다. 수도권 59곳, 비수도권 101곳이며, 주요 고용처는 실제 본사·사업장·캠퍼스·경기장에 연결했다. 은행 본사와 플랫폼 운영사 주소는 영업점·배달권역이 아니다. 게임 도시 목록에 없는 나주·김천·계룡·부산 서구는 해당 기타 권역 코드와 실제 위치를 함께 적었다. 실명 대기업의 보상 등급은 게임의 규모·직종 배치용이며 실명은 공시의 식별과 위치에만 사용한다. 실명 기업을 특정하는 비리·사고·소송 문구는 가명·익명 고용처 또는 일반 사건에 배정한다. [고용처 목록](../data/real/employers.json) · [도시 목록](../data/defs/regions.json)

## 추정·미확인 항목

- **직급별 보수 분위·근속별 종단 곡선·도달 나이·성과급**은 낮은 신뢰도의 설계값이다. 공식 봉급표 원 단위 금액과 행정부 현원 통계는 별도로 확인했다. 은행 상위직의 전국 인원 및 실제 도달 나이, 민간 직급·고용처·근속을 교차한 공표치는 비워 두었다.
- **민간 고용처의 등급 배수와 성과급**은 산업 보수, 직원 평균 공시 및 게임의 타깃 역할로 범위를 정했다. 실명 고용처별 지급 수준·주거비·정년 전 자발적 퇴직률은 별도 추정이 필요하다. 동일 호봉의 공립·사립 교원 기본 배수는 1.0으로 두었다.
- **일부 직종의 중앙값은 2021년 직업조사 또는 관련 직종 대리지표**다. 일반직·은행사무·의사·군인·영업·생산·디자인과 플랫폼 직종은 특히 범위를 확인한다. 회계사·세무사 두 중앙값을 합산하거나 평균해 모집단 중앙값이라고 부르지 않는다. 공기업·아르바이트·카페는 해당 정의와 맞는 공개 중앙값을 확인하지 못했다.
- **시간형 구간**은 지역·시간대·근로시간·단가·상위 월수입과 비용 구성을 시나리오로 제공했다. 택배기사 순수입·영업비용 실측 분포는 확인하지 못했다. 주휴·야간·연장 가산은 근로자성과 법정 적용 범위를 만족하는 경우에 적용한다.
- **사업·성과형의 순이익 P10·P50·P90·P99 및 적자율**은 매출·비용 사례로 만든 초기값이다. 개원·개업·개국·프리랜서는 각 직업의 대안 경로다. 업종 고유 생존율·폐업률의 미확인값은 `null`이다. 신고 매출과 순이익, 활동 중단과 사업체 소멸을 섞지 않는다.
- **직업별 취업자 비중**은 전국 분모에 대응하는 공식 집계를 쓸 수 있는 범위만 수록했다. 지방 일반직은 국가직 집계에서 빠지며, 개발·영업·제조·미용·플랫폼 일부는 상위 또는 인접 분류다. 미확인 직업은 0%로 해석하지 않는다. 연봉 1억 원 초과 2024년 7.33%는 두 번째 출처를 통해 대조한 값이므로 확정 보정 전 국세통계 원표를 재확인한다.

## 출처 목록

다음 표는 원자료 `source_ids`의 출처다. 각 조사 기준연도와 해석 범위는 [소득 원자료의 sources](../data/real/income.json)에 기록했다.

| 키 | 출처 | 기준연도 |
|---|---|---:|
| `wage24` | [국가데이터처 2024년 임금근로일자리 소득(보수) 결과](https://www.mods.go.kr/board.es?act=view&bid=11113&list_no=443648&mid=a10301010000) | 2024 |
| `work25` | [고용노동부 2025년 6월 고용형태별근로실태조사](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156759381) | 2025 |
| `youth26` | [국가데이터처 2026년 5월 청년층 부가조사](https://www.mods.go.kr/boardDownload.es?bid=210&list_no=446080&seq=3) | 2026 |
| `part26` | [국가데이터처 2026년 8월 근로형태별 부가조사](https://eiec.kdi.re.kr/policy/materialView.do?num=288340) | 2026 |
| `employment26` | [국가데이터처 2026년 10월 고용동향](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156788661) | 2026 |
| `emp23` | [통계청 2023년 12월 및 연간 고용동향](https://mods.go.kr/board.es?mid=a10301010000&bid=210&act=view&list_no=429025) | 2023 |
| `education26` | [교육부·한국교육개발원 2026년 교육기본통계](https://www.kedi.re.kr/khome/main/announce/selectBroadAnnounceForm.do?selectTp=0&board_sq_no=3&article_sq_no=36467) | 2026 |
| `health23` | [보건복지부 제2차 보건의료인력 실태조사](https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=1492074) | 2023 |
| `mpm26` | [인사혁신처 2026년 공무원봉급표](https://www.mpm.go.kr/mpm/info/resultPay/bizSalary/2026/) | 2026 |
| `recruit26` | [인사혁신처 국가공무원 채용시험 공고](https://www.mpm.go.kr/mpm/etc/yearlySchedule/) | 2026 |
| `min27` | [최저임금위원회 연도별 최저임금 결정현황](https://www.minimumwage.go.kr/minWage/policy/decisionMain.do) | 2027 |
| `rider22` | [국토교통부 2022년 배달업 실태조사](https://www.molit.go.kr/USR/NEWS/dtl.jsp?id=95087683) | 2022 |
| `biz24` | [국가데이터처 2025년 기업생멸행정통계 잠정](https://www.mods.go.kr/board.es?mid=a10301090700&bid=11469&act=view&list_no=447531) | 2024 |
| `small24` | [중소벤처기업부·소상공인시장진흥공단 2024년 소상공인실태조사](https://www.mss.go.kr/site/smba/foffice/ex/statDB/StReport_fileDownload.do?downType=down&gb=2&rfSeq=3873) | 2024 |
| `nts` | [국세청 국세통계포털 국세통계연보](https://tasis.nts.go.kr/) | 2024 |
| `kbo26` | [KBO 2026 선수단 등록 현황 및 평균 연봉](https://www.koreabaseball.com/MediaNews/Notice/View.aspx?bdSe=11861) | 2026 |
| `alio` | [ALIO 공공기관 공시 직원 평균보수](https://www.alio.go.kr/statistics/employeeAvg.do) | 2025 |
| `dart` | [금융감독원 DART 사업보고서](https://dart.fss.or.kr/dsab001/main.do) | 2025 |
| `samsung25` | [삼성전자 2025 사업보고서 회사 IR](https://images.samsung.com/is/content/samsung/assets/global/ir/docs/2025_4Q_Interim_Report.pdf) | 2025 |
| `hospital47` | [보건복지부 제5기 상급종합병원 47개소 지정](https://www.mohw.go.kr/board.es?mid=a10503010100&bid=0027&act=view&list_no=1479568) | 2024 |
| `laborlaw` | [근로기준법 제18조·제56조](https://www.law.go.kr/법령/근로기준법) | 2026 |
| `retirelaw` | [고령자고용법 제19조](https://www.law.go.kr/법령/고용상연령차별금지및고령자고용촉진에관한법률) | 2026 |
| `civil_law` | [국가공무원법 제74조](https://www.law.go.kr/법령/국가공무원법) | 2026 |
| `teacher_law` | [교육공무원법 제47조](https://www.law.go.kr/법령/교육공무원법) | 2026 |
| `police_law` | [경찰공무원법 제30조](https://www.law.go.kr/법령/경찰공무원법) | 2026 |
| `fire_law` | [소방공무원법 제25조](https://www.law.go.kr/법령/소방공무원법) | 2026 |
| `mil_law` | [군인사법 제8조](https://www.law.go.kr/법령/군인사법) | 2026 |
| `exams_license` | [한국보건의료인국가시험원 직종별 시험정보](https://www.kuksiwon.or.kr/) | 2026 |
| `exams_cpa` | [금융감독원 공인회계사시험](https://cpa.fss.or.kr/) | 2026 |
| `exams_tax` | [한국산업인력공단 Q-Net 세무사](https://www.q-net.or.kr/man001.do?gSite=L&gId=22) | 2026 |
| `exams_law` | [법무부 변호사시험](https://www.moj.go.kr/moj/406/subview.do) | 2026 |
| `design` | [라이프 DESIGN.md 14장](https://github.com/hj0044/Life-sim/blob/08bc8dc/DESIGN.md#14-직업-세션-7-설계--2026-12-09) | 2026 |
| `ladder_data` | [라이프 현재 직급 사다리](https://github.com/hj0044/Life-sim/blob/08bc8dc/data/defs/ladders.json) | 2026 |
| `part_data` | [라이프 현재 단기 알바 정의](https://github.com/hj0044/Life-sim/blob/08bc8dc/data/defs/part_time.json) | 2026 |
| `youtube` | [YouTube 공식 파트너 프로그램 개요](https://support.google.com/youtube/answer/72851?hl=ko) | 2026 |
| `parcel` | [한국교통연구원 택배 집·배송기사 실태조사](https://www.koti.re.kr/common/file/download.do?atch_no=NRsw67WF3CIbsbwMo0PHSw%3D%3D) | 2021 |
| `nabo` | [국회예산정책처 2026 대한민국 공공기관](https://nabo.go.kr/ko/report/budgetAllView.do?idx=9296&pageIndex=1&pageUnit=10&orderBy=&key=2509090001&sc_detailAt=N) | 2025 |
| `local26` | [국가데이터처 2026년 상반기 지역별고용조사 취업자의 산업 및 직업별 특성](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156786639) | 2026 |
| `review` | [라이프 세션 7 검수](https://github.com/hj0044/Life-sim/blob/08bc8dc/docs/qa/codex-review-7.md) | 2026 |
| `career_255` | [커리어넷 은행출납사무원](https://www.career.go.kr/cloud/w/job/view?seq=255) | 2021 |
| `career_362` | [커리어넷 일반공무원](https://www.career.go.kr/cloud/w/job/view?seq=362) | 2021 |
| `career_410` | [커리어넷 초등학교교사](https://www.career.go.kr/cloud/w/job/view?seq=410) | 2021 |
| `career_25` | [커리어넷 전문의사](https://www.career.go.kr/cloud/w/job/view?seq=25) | 2021 |
| `career_354` | [커리어넷 간호사](https://www.career.go.kr/cloud/w/job/view?seq=354) | 2021 |
| `career_375` | [커리어넷 변호사](https://www.career.go.kr/cloud/w/job/view?seq=375) | 2021 |
| `career_834` | [커리어넷 시스템소프트웨어개발자](https://www.career.go.kr/cloud/w/job/view?seq=834) | 2021 |
| `career_1087` | [커리어넷 전자 부품 및 제품 생산직](https://www.career.go.kr/cloud/w/job/view?seq=1087) | 2021 |
| `career_110` | [커리어넷 자동차조립원](https://www.career.go.kr/cloud/w/job/view?seq=110) | 2021 |
| `career_359` | [커리어넷 경찰관](https://www.career.go.kr/cloud/w/job/view?seq=359) | 2021 |
| `career_474` | [커리어넷 아이티(IT)기술영업원](https://www.career.go.kr/cloud/w/job/view?seq=474) | 2021 |
| `career_1129` | [커리어넷 요리배달원](https://www.career.go.kr/cloud/w/job/view?seq=1129) | 2021 |
| `career_10021` | [커리어넷 개인미디어 콘텐츠제작자(크리에이터)](https://www.career.go.kr/cloud/w/job/view?seq=10021) | 2021 |
| `career_336` | [커리어넷 운동선수](https://www.career.go.kr/cloud/w/job/view?seq=336) | 2021 |
| `career_385` | [커리어넷 소방관](https://www.career.go.kr/cloud/w/job/view?seq=385) | 2021 |
| `career_407` | [커리어넷 직업군인](https://www.career.go.kr/cloud/w/job/view?seq=407) | 2021 |
| `career_364` | [커리어넷 이공학계열교수](https://www.career.go.kr/cloud/w/job/view?seq=364) | 2021 |
| `career_23` | [커리어넷 약사 및 한약사](https://www.career.go.kr/cloud/w/job/view?seq=23) | 2021 |
| `career_206` | [커리어넷 회계사](https://www.career.go.kr/cloud/w/job/view?seq=206) | 2021 |
| `career_224` | [커리어넷 세무사](https://www.career.go.kr/cloud/w/job/view?seq=224) | 2021 |
| `career_406` | [커리어넷 인문계중등학교교사](https://www.career.go.kr/cloud/w/job/view?seq=406) | 2021 |
| `career_937` | [커리어넷 시각디자이너](https://www.career.go.kr/cloud/w/job/view?seq=937) | 2021 |
| `career_173` | [커리어넷 조리사 및 주방장](https://www.career.go.kr/cloud/w/job/view?seq=173) | 2021 |
| `career_1122` | [커리어넷 미용사](https://www.career.go.kr/cloud/w/job/view?seq=1122) | 2021 |
| `career_371` | [커리어넷 택배원](https://www.career.go.kr/cloud/w/job/view?seq=371) | 2021 |
| `civil9comp` | [인사혁신처 2026년 국가직 9급 공채 원서접수](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156743553) | 2026 |
| `civil7comp` | [인사혁신처 2026년 국가직 7급 공채 원서접수](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156761979) | 2026 |
| `civil5comp` | [인사혁신처 2026년 국가직 5급·외교관후보자 원서접수](https://www.korea.kr/briefing/pressReleaseView.do?newsId=156741167) | 2026 |
| `mpmstaff25` | [인사혁신처 2026 인사혁신통계연보 §1.2.2·1.3](https://www.mpm.go.kr/mpm/lawStat/infoStatistics/hrStatistics/statisticsAnnual/?mode=view&cntId=1023) | 2025 |
| `emp24` | [국가데이터처 2025년 12월 및 연간 고용동향](https://mods.go.kr/board.es?mid=a10301030100&bid=210&act=view&list_no=443017) | 2024 |
| `emp25` | [국가데이터처 2025년 12월 및 연간 고용동향](https://mods.go.kr/board.es?mid=a10301030100&bid=210&act=view&list_no=443017) | 2025 |
| `nts22` | [국세청 2023년 4차 국세통계](https://www.nts.go.kr/comm/nttFileDownload.do?fileKey=43892840853ccaa95f48f83754c59c58) | 2022 |
| `nts24_secondary` | [2024년 귀속 국세통계 집계 재인용](https://blog.naver.com/smkshin2/224476740293) | 2024 |
| `nts24_creators` | [MBN 보도, 국세청 제출 2024년 귀속 1인 미디어 창작자 수입](https://mbn.co.kr/news/society/5176154) | 2024 |
