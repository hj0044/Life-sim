// 에셋 해석: data/assets.json의 ID → public/assets/의 이미지가 있으면 그것, 없으면 fallback(이모지).
// ID의 점(.)은 폴더 구분: activity.study → assets/activity/study.(png|webp|svg|jpg|avif)
import files from 'virtual:asset-files';
import { data } from '../data/bundle.js';

const BASE = import.meta.env?.BASE_URL ?? '/';
const byStem = new Map(files.map((f) => [f.replace(/\.[^.]+$/, ''), f]));
const defs = new Map((data.assets?.assets ?? []).map((a) => [a.id, a]));

/** { src } (이미지 있음) | { emoji } (대체) */
export function asset(id, fallback) {
  const file = byStem.get(id.replaceAll('.', '/'));
  if (file) return { src: `${BASE}assets/${file}` };
  return { emoji: defs.get(id)?.fallback || fallback || '' };
}

export const assetDefs = defs;
export const assetFileList = files;
