// 곡선(점 목록) 유틸. 곡선은 [[x, y], ...] (x 오름차순). 사이는 선형 보간, 범위 밖은 끝값.
export function interp(points, x) {
  if (!points?.length) throw new Error('empty curve');
  if (x <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return last[1];
}

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** 스키마: 곡선 */
export const curveSchema = {
  type: 'array',
  items: { type: 'array', items: { type: 'number' }, custom: (p) => (p.length === 2 ? null : '[x, y] 쌍이어야 함') },
  custom: (pts) => {
    if (!pts.length) return '점이 하나 이상 있어야 함';
    for (let i = 1; i < pts.length; i++) if (!(pts[i][0] > pts[i - 1][0])) return 'x가 오름차순이어야 함';
    return null;
  },
};
