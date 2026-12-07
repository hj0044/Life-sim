// 하단 탭 레지스트리. 새 탭 = 탭 파일 하나 + 아래 목록에 한 줄.
// 탭 인터페이스: { id, label, order, icon(): Node, render(app): Node, dock?(app): Node|null, soon?: boolean }
import progress from './progress.js';
import me from './me.js';
import people from './people.js';
import album from './album.js';
import menu from './menu.js';

export const tabs = [progress, me, people, album, menu].filter((t) => !t.hidden).sort((a, b) => a.order - b.order);
