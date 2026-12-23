/** 캐릭터 생김새: 한복 색, 기본 얼굴, 머리 장식. 2D(대기실·폰)와 3D(게임)가 같이 쓴다 */
import { HEAD_H, HEAD_W } from './face';
import { loadImage, makeCanvas } from './image';
import type { Hat } from './settings';

/** [저고리, 바지·치마, 고름] */
export const OUTFITS: [string, string, string][] = [
  ['#ffd34d', '#e8476a', '#2b4c8c'],
  ['#7cc7ec', '#2b4c8c', '#e8476a'],
  ['#ff9db5', '#2fa893', '#ffffff'],
  ['#8fd9b6', '#7a5bb5', '#ffd34d'],
  ['#ffffff', '#e8476a', '#2fa893'],
  ['#b79be6', '#ffd34d', '#e8476a'],
  ['#ff8a5c', '#2b4c8c', '#ffffff'],
  ['#2fa893', '#ffd34d', '#ffffff'],
  ['#e8476a', '#7cc7ec', '#ffd34d'],
  ['#c5e26d', '#ff7a94', '#2b4c8c'],
];
export const SKIN = '#ffd9bd';
const HAIR = ['#3b2a2a', '#5a3a28', '#2a2a38', '#7a4a2c', '#8d8d96'];

/** 셀카가 없을 때 쓰는 얼굴. seed마다 머리 모양과 표정이 다르다 */
const defaultCache = new Map<string, string>();
export function defaultHead(seed: number, baby = false): string {
  const key = `${seed}/${baby}`;
  const hit = defaultCache.get(key);
  if (hit) return hit;
  const [c, g] = makeCanvas(HEAD_W, HEAD_H);
  const hair = baby ? '#4a3228' : HAIR[seed % HAIR.length]!;
  const style = baby ? 9 : seed % 4;
  const x = HEAD_W / 2;

  const shape = (grow: number) => {
    g.beginPath();
    if (style === 1) { g.ellipse(x, 160, 104 + grow, 96 + grow, 0, 0, 7); }
    if (style === 2) { g.ellipse(x - 78, 66, 32 + grow, 32 + grow, 0, 0, 7); g.ellipse(x + 78, 66, 32 + grow, 32 + grow, 0, 0, 7); }
    if (style === 3) { g.moveTo(x, 40); g.ellipse(x, 38, 34 + grow, 28 + grow, 0, 0, 7); }
    g.fill();
    g.beginPath();
    g.ellipse(x, 150, 94 + grow, 100 + grow, 0, 0, 7);
    g.fill();
    if (baby) { g.beginPath(); g.ellipse(x - 92, 166, 18 + grow, 20 + grow, 0, 0, 7); g.ellipse(x + 92, 166, 18 + grow, 20 + grow, 0, 0, 7); g.fill(); }
  };
  g.fillStyle = '#fff';
  shape(7);
  g.fillStyle = baby ? SKIN : hair;
  shape(0);

  g.fillStyle = SKIN;
  g.beginPath();
  g.ellipse(x, baby ? 152 : 166, baby ? 92 : 80, baby ? 97 : 80, 0, 0, 7);
  g.fill();
  g.fillStyle = hair;
  if (baby) {
    // 배냇머리 한 가닥
    g.lineCap = 'round';
    g.lineWidth = 9;
    g.strokeStyle = hair;
    g.beginPath(); g.moveTo(x, 62); g.bezierCurveTo(x - 4, 40, x + 30, 34, x + 24, 54); g.stroke();
    g.beginPath(); g.moveTo(x - 12, 64); g.quadraticCurveTo(x - 26, 50, x - 38, 60); g.stroke();
  } else {
    g.beginPath();
    g.moveTo(x - 84, 150);
    g.quadraticCurveTo(x - 60, 76, x + 10, 84);
    g.quadraticCurveTo(x + 72, 92, x + 84, 150);
    g.quadraticCurveTo(x + 60, 116, x + 14, 112);
    g.quadraticCurveTo(x - 50, 112, x - 84, 150);
    g.fill();
  }
  const ey = baby ? 168 : 172;
  g.fillStyle = '#2c2430';
  for (const s of [-1, 1]) {
    g.beginPath(); g.ellipse(x + s * 33, ey, 9, baby ? 12 : 11, 0, 0, 7); g.fill();
  }
  g.fillStyle = '#fff';
  for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * 33 + 3, ey - 5, 3.4, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(255,110,120,.42)';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(x + s * 54, ey + 24, 15, 10, 0, 0, 7); g.fill(); }
  g.strokeStyle = '#a8433f';
  g.lineCap = 'round';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(x, ey + 14, 15, 0.25, Math.PI - 0.25);
  g.stroke();

  const url = c.toDataURL();
  defaultCache.set(key, url);
  return url;
}

/** 아이 얼굴에 머리 장식을 씌운다. 장식이 올라갈 자리만큼 위로 늘어난 그림을 돌려준다 */
export const HAT_SPACE = 64;
export async function dressBaby(head: string, hat: Hat): Promise<string> {
  const img = await loadImage(head || defaultHead(0, true));
  const k = img.naturalWidth / HEAD_W;
  const [c, g] = makeCanvas(img.naturalWidth, Math.round((HEAD_H + HAT_SPACE) * k));
  g.drawImage(img, 0, HAT_SPACE * k);
  if (hat === 'none') return c.toDataURL();

  // 실제 머리 꼭대기를 찾아 그 위에 얹는다
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let top = 0;
  scan: for (let y = 0; y < c.height; y++) {
    for (let x = Math.floor(c.width * 0.4); x < c.width * 0.6; x++) {
      if (px[(y * c.width + x) * 4 + 3]! > 120) { top = y; break scan; }
    }
  }
  g.scale(k, k);
  g.translate(HEAD_W / 2, top / k);
  g.lineJoin = 'round';
  if (hat === 'crown') {
    g.beginPath();
    g.moveTo(-58, 30); g.lineTo(-66, -30); g.lineTo(-32, -6); g.lineTo(0, -46);
    g.lineTo(32, -6); g.lineTo(66, -30); g.lineTo(58, 30);
    g.quadraticCurveTo(0, 44, -58, 30);
    g.closePath();
    g.strokeStyle = '#fff'; g.lineWidth = 12; g.stroke();
    g.fillStyle = '#ffcb3d'; g.fill();
    g.fillStyle = '#f0a91e';
    g.beginPath(); g.moveTo(-58, 30); g.quadraticCurveTo(0, 44, 58, 30); g.lineTo(59, 16); g.quadraticCurveTo(0, 30, -59, 16); g.fill();
    for (const [x, y, col] of [[-66, -30, '#e8476a'], [0, -46, '#2fa893'], [66, -30, '#e8476a']] as const) {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill();
    }
  } else {
    const colors = ['#ff9db5', '#ffd34d', '#ffffff', '#e8476a', '#b79be6'];
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.36;
      g.save();
      g.translate(Math.sin(a) * 100, 112 - Math.cos(a) * 100);
      const r = i === 2 ? 14 : 11;
      for (const [grow, col] of [[5, '#fff'], [0, colors[i]!]] as const) {
        g.fillStyle = col;
        for (let p = 0; p < 5; p++) {
          const b = (p / 5) * Math.PI * 2;
          g.beginPath(); g.arc(Math.cos(b) * r, Math.sin(b) * r, r * 0.8 + grow, 0, 7); g.fill();
        }
      }
      g.fillStyle = i === 1 ? '#e8476a' : '#ffcb3d';
      g.beginPath(); g.arc(0, 0, r * 0.6, 0, 7); g.fill();
      g.restore();
    }
  }
  return c.toDataURL();
}

/** 문자열 → 숫자. 기본 얼굴·한복 색을 사람마다 고정할 때 쓴다 */
export function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}
