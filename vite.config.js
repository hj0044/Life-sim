import { defineConfig } from 'vite';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// public/assets/ 아래 파일 목록을 가상 모듈로 제공한다.
// data/assets.json의 ID(activity.study)에 맞는 파일(public/assets/activity/study.png)이 있으면
// UI가 이모지 대신 그 이미지를 쓴다. 파일을 넣고 다시 빌드(개발 중엔 서버 재시작)하면 바뀐다.
function assetFiles() {
  const VID = 'virtual:asset-files';
  const RID = '\0' + VID;
  const root = join(process.cwd(), 'public', 'assets');
  const list = () => {
    if (!existsSync(root)) return [];
    const out = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(png|webp|svg|jpe?g|avif)$/i.test(name)) out.push(relative(root, p).split(sep).join('/'));
      }
    };
    walk(root);
    return out.sort();
  };
  return {
    name: 'life-sim-asset-files',
    resolveId: (id) => (id === VID ? RID : null),
    load: (id) => (id === RID ? `export default ${JSON.stringify(list())};` : null),
  };
}

// GitHub Pages: https://<user>.github.io/Life-sim/
export default defineConfig({
  base: '/Life-sim/',
  plugins: [assetFiles()],
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
  },
});
