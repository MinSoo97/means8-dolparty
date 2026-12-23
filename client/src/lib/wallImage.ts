/** 축하 메시지를 사진첩에 넣기 좋은 이미지로 만든다. 너무 길면 여러 장으로 나눈다 */
export interface WallItem { name: string; text: string }

const W = 1600;
const PAD = 80;
const COLS = 3;
const GAP = 30;
const MAX_H = 6000;

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of [...para]) {
      if (ctx.measureText(line + ch).width > width && line) {
        // 가능하면 띄어쓰기에서 끊는다
        const cut = line.lastIndexOf(' ');
        if (cut > line.length * 0.5) { out.push(line.slice(0, cut)); line = line.slice(cut + 1) + ch; }
        else { out.push(line); line = ch; }
      } else line += ch;
    }
    out.push(line);
  }
  return out;
}

export async function makeWallImages(title: string, sub: string, items: WallItem[]): Promise<Blob[]> {
  const display = cssVar('--display', "'Jua'");
  const body = "'Gowun Dodum', sans-serif";
  const all = title + sub + items.map((m) => m.name + m.text).join('');
  await Promise.all([document.fonts.load(`40px ${display}`, all), document.fonts.load(`30px ${body}`, all)]).catch(() => {});
  const colors = [1, 2, 3, 4, 5, 6].map((i) => cssVar(`--c${i}`, ['#ffb4a2', '#9ee6cf', '#ffe08a', '#b8a4ff', '#8fd0ff', '#ffc2dc'][i - 1]!));
  const ink = cssVar('--ink', '#3a3a5a');
  const bg = cssVar('--scene', '#fff7ef');

  const measure = document.createElement('canvas').getContext('2d')!;
  const cardW = (W - PAD * 2 - GAP * (COLS - 1)) / COLS;
  const cards = items.map((m) => {
    measure.font = `30px ${body}`;
    const lines = wrap(measure, m.text, cardW - 56);
    return { ...m, lines, h: 40 + 44 + lines.length * 44 + 28 };
  });

  // 높이가 너무 커지지 않게 여러 장으로 나눈다
  const pages: typeof cards[] = [];
  let page: typeof cards = [];
  let cols = Array<number>(COLS).fill(0);
  for (const c of cards) {
    const i = cols.indexOf(Math.min(...cols));
    if (cols[i]! + c.h > MAX_H && page.length) { pages.push(page); page = []; cols = Array<number>(COLS).fill(0); }
    const j = cols.indexOf(Math.min(...cols));
    cols[j]! += c.h + GAP;
    page.push(c);
  }
  if (page.length || !pages.length) pages.push(page);

  const date = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
  const blobs: Blob[] = [];
  let n = 0;
  for (const [pi, list] of pages.entries()) {
    const heights = Array<number>(COLS).fill(0);
    const placed = list.map((c) => {
      const i = heights.indexOf(Math.min(...heights));
      const at = { c, x: PAD + i * (cardW + GAP), y: heights[i]! };
      heights[i]! += c.h + GAP;
      return at;
    });
    const top = 300;
    const H = top + Math.max(240, ...heights) + 140;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `72px ${display}`;
    ctx.fillText(title, W / 2, 150);
    ctx.font = `32px ${body}`;
    ctx.globalAlpha = 0.75;
    ctx.fillText(pages.length > 1 ? `${sub}  (${pi + 1}/${pages.length})` : sub, W / 2, 212);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    for (const { c, x, y } of placed) {
      const yy = top + y;
      ctx.fillStyle = colors[n++ % colors.length]!;
      ctx.beginPath();
      ctx.roundRect(x, yy, cardW, c.h, 36);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.font = `30px ${body}`;
      c.lines.forEach((l, k) => ctx.fillText(l, x + 28, yy + 64 + k * 44));
      ctx.font = `28px ${display}`;
      ctx.globalAlpha = 0.8;
      ctx.fillText(`- ${c.name}`, x + 28, yy + c.h - 30);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'center';
    ctx.font = `28px ${body}`;
    ctx.globalAlpha = 0.6;
    ctx.fillText(`${date} · 돌잔치 놀이터`, W / 2, H - 60);
    ctx.globalAlpha = 1;
    blobs.push(await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('이미지를 만들지 못했어요.'))), 'image/png')));
  }
  return blobs;
}

export function downloadBlob(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
