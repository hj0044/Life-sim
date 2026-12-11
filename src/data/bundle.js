// data/ 폴더의 모든 JSON을 모아 엔진에 넘길 번들을 만든다.
// 새 데이터 파일은 data/ 아래에 두기만 하면 자동으로 포함된다.
import { buildDataBundle } from '../engine/core/data.js';

// 연구 자료(data/real/income.json·employers.json — 출처 포함 원본 1MB+)는 빼고, 도출한 defs/pay·defs/employers만 싣는다(core/data.js RESEARCH_ONLY와 같게)
const modules = import.meta.glob(['../../data/**/*.json', '!../../data/real/income.json', '!../../data/real/employers.json'], { eager: true });

export const data = buildDataBundle(modules);
export default data;
