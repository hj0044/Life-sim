// data/ 폴더의 모든 JSON을 모아 엔진에 넘길 번들을 만든다.
// 새 데이터 파일은 data/ 아래에 두기만 하면 자동으로 포함된다.
import { buildDataBundle } from '../engine/core/data.js';

const modules = import.meta.glob('../../data/**/*.json', { eager: true });

export const data = buildDataBundle(modules);
export default data;
