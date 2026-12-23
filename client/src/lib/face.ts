/**
 * 사진 한 장 → 캐릭터 얼굴 스티커.
 * 얼굴 찾기 → 기울기 맞추기 → 배경 지우기 → 눈 키우기 → 그림처럼 뭉개기 → 흰 테두리.
 * 전부 기기 안에서 처리하므로 원본 사진은 서버로 나가지 않는다.
 */
import { loadImage, makeCanvas } from './image';

export const HEAD_W = 256;
export const HEAD_H = 288;
/** 완성 스티커에서 두 눈의 가운데 위치와 간격 */
const EYE_Y = 150;
const EYE_GAP = 56;
/** 작업용 정사각 캔버스 */
const WORK = 640;
const WORK_GAP = 110;

export interface FaceWork {
  img: HTMLCanvasElement;
  mask: HTMLCanvasElement | null;
  /** 얼굴을 찾았는지. 못 찾았으면 직접 맞춰야 한다 */
  found: boolean;
}
export interface FaceAdjust { x: number; y: number; zoom: number }
export const NO_ADJUST: FaceAdjust = { x: 0, y: 0, zoom: 1 };

interface Pt { x: number; y: number }
interface VisionTool<R> {
  setOptions(o: object): void;
  onResults(cb: (r: R) => void): void;
  send(i: { image: HTMLCanvasElement }): Promise<void>;
}
type FaceResult = { detections: { boundingBox: { width: number }; landmarks: Pt[] }[] };
type SegResult = { segmentationMask: CanvasImageSource };

const tools = new Map<string, Promise<VisionTool<never>>>();

function loadTool<R>(dir: string, cls: string, options: object): Promise<VisionTool<R>> {
  const key = dir + JSON.stringify(options);
  let p = tools.get(key) as Promise<VisionTool<R>> | undefined;
  if (!p) {
    p = new Promise<void>((ok, no) => {
      if (cls in window) return ok();
      const s = document.createElement('script');
      s.src = `/vision/${dir}/${dir}.js`;
      s.onload = () => ok();
      s.onerror = () => no(new Error('얼굴 인식 도구를 불러오지 못했어요.'));
      document.head.append(s);
    }).then(() => {
      const Ctor = (window as unknown as Record<string, new (o: object) => VisionTool<R>>)[cls]!;
      const t = new Ctor({ locateFile: (f: string) => `/vision/${dir}/${f}` });
      t.setOptions(options);
      return t;
    });
    p.catch(() => tools.delete(key));
    tools.set(key, p as Promise<VisionTool<never>>);
  }
  return p;
}

async function ask<R>(tool: Promise<VisionTool<R>>, image: HTMLCanvasElement): Promise<R> {
  const t = await tool;
  return new Promise<R>((ok, no) => {
    t.onResults(ok);
    t.send({ image }).catch(no);
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export async function analyzeFace(src: Blob): Promise<FaceWork> {
  const photo = await loadImage(src);
  const k = Math.min(1, 1280 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const [full, fg] = makeCanvas(Math.round(photo.naturalWidth * k), Math.round(photo.naturalHeight * k));
  fg.drawImage(photo, 0, 0, full.width, full.height);

  const [work, wg] = makeCanvas(WORK, WORK);
  const eyes = await findEyes(full);
  if (eyes) {
    const [a, b] = eyes;
    const gap = Math.hypot(b.x - a.x, b.y - a.y);
    wg.translate(WORK / 2, WORK * 0.46);
    wg.scale(WORK_GAP / gap, WORK_GAP / gap);
    wg.rotate(-Math.atan2(b.y - a.y, b.x - a.x));
    wg.translate(-(a.x + b.x) / 2, -(a.y + b.y) / 2);
    wg.drawImage(full, 0, 0);
    wg.resetTransform();
  } else {
    const s = WORK / Math.min(full.width, full.height);
    wg.drawImage(full, (WORK - full.width * s) / 2, (WORK - full.height * s) / 2, full.width * s, full.height * s);
  }

  const seg = await withTimeout(
    ask(loadTool<SegResult>('selfie_segmentation', 'SelfieSegmentation', { modelSelection: 0 }), work), 20000);
  let mask: HTMLCanvasElement | null = null;
  if (seg) {
    const [m, mg] = makeCanvas(WORK, WORK);
    mg.drawImage(seg.segmentationMask, 0, 0, WORK, WORK);
    // 사람을 거의 못 찾았으면 배경 지우기를 건너뛴다
    const px = mg.getImageData(WORK * 0.35, WORK * 0.3, WORK * 0.3, WORK * 0.35).data;
    let solid = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i]! > 128) solid++;
    if (solid / (px.length / 4) > 0.6) mask = m;
  }
  return { img: work, mask, found: !!eyes };
}

/** 사진에 사람 얼굴이 있는지. 배경 사진을 AI로 보내기 전에 확인한다 */
export async function hasFace(src: Blob): Promise<boolean> {
  const photo = await loadImage(src);
  const k = Math.min(1, 1280 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const [c, g] = makeCanvas(Math.round(photo.naturalWidth * k), Math.round(photo.naturalHeight * k));
  g.drawImage(photo, 0, 0, c.width, c.height);
  return (await findEyes(c)) !== null;
}

async function findEyes(img: HTMLCanvasElement): Promise<[Pt, Pt] | null> {
  // 가까운 얼굴용 → 멀리 있는 얼굴용 순서로 찾는다
  for (const model of ['short', 'full']) {
    const r = await withTimeout(
      ask(loadTool<FaceResult>('face_detection', 'FaceDetection', { model, minDetectionConfidence: 0.5 }), img), 20000);
    const best = r?.detections?.slice().sort((a, b) => b.boundingBox.width - a.boundingBox.width)[0];
    if (best && best.landmarks.length >= 2) {
      const p = best.landmarks.slice(0, 2).map((q) => ({ x: q.x * img.width, y: q.y * img.height }));
      p.sort((a, b) => a.x - b.x);
      if (p[1]!.x - p[0]!.x > 4) return [p[0]!, p[1]!];
    }
  }
  return null;
}

/** 스티커를 그린다. res=2면 두 배 해상도(아이 얼굴용). pixel이면 2D 픽셀 캐릭터 얼굴 */
export function renderHead(work: FaceWork, adj: FaceAdjust, res = 1, style: 'sticker' | 'pixel' = 'sticker'): string {
  const w = HEAD_W * res;
  const h = HEAD_H * res;
  const [c, g] = makeCanvas(w, h);
  const base = work.found ? EYE_GAP / WORK_GAP : HEAD_H / WORK;
  const z = base * adj.zoom * res;
  const cx = (HEAD_W / 2 + adj.x) * res;
  const cy = (EYE_Y + adj.y) * res;
  const ox = WORK / 2;
  const oy = work.found ? WORK * 0.46 : WORK * 0.52;
  const place = (ctx: CanvasRenderingContext2D, src: HTMLCanvasElement) =>
    ctx.drawImage(src, cx - ox * z, cy - oy * z, WORK * z, WORK * z);

  place(g, work.img);
  if (work.found) {
    const gap = EYE_GAP * adj.zoom * res;
    bulge(g, cx - gap / 2, cy, gap * 0.5, 0.3);
    bulge(g, cx + gap / 2, cy, gap * 0.5, 0.3);
  }
  if (style === 'sticker') paint(g, w, h, res === 1 ? 3 : 5);

  // 사람 영역 × 머리 모양
  const [m, mg] = makeCanvas(w, h);
  if (work.mask) {
    mg.filter = `blur(${1.2 * res}px)`;
    place(mg, work.mask);
    mg.filter = 'none';
    mg.globalCompositeOperation = 'source-in';
  }
  headShape(mg, res);
  mg.fill();
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(m, 0, 0);

  const eyes = work.found ? { y: EYE_Y + adj.y, l: HEAD_W / 2 + adj.x - (EYE_GAP * adj.zoom) / 2, r: HEAD_W / 2 + adj.x + (EYE_GAP * adj.zoom) / 2 } : null;
  return style === 'pixel' ? pixelate(c, res, eyes) : outline(c, res);
}

/** 칸 수(스티커 256×288 → 40×45칸) */
const COLS = 40;
const ROWS = 45;
const PIXEL_COLORS = 10;
const INK: [number, number, number] = [52, 38, 70];

/**
 * 2D 픽셀 캐릭터 얼굴: 칸으로 줄이고 → 색을 몇 개로 정리하고 → 진한 테두리와 흰 테두리를 두른다.
 * 모두 폰 안에서 처리하므로 돈도, 서버 전송도 들지 않는다.
 */
function pixelate(c: HTMLCanvasElement, res: number, eyes: { y: number; l: number; r: number } | null): string {
  const cols = COLS;
  const rows = ROWS;
  const [s, sg] = makeCanvas(cols, rows);
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(c, 0, 0, cols, rows);
  const img = sg.getImageData(0, 0, cols, rows);
  const d = img.data;
  const n = cols * rows;

  // 칸마다 있거나 없거나(반투명 없이 또렷하게)
  const on = new Uint8Array(n);
  const px: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (d[i * 4 + 3]! < 110) continue;
    on[i] = 1;
    // 살짝 진하고 또렷하게
    const r = d[i * 4]!, g = d[i * 4 + 1]!, b = d[i * 4 + 2]!;
    const l = r * 0.3 + g * 0.59 + b * 0.11;
    const k = (v: number) => Math.max(0, Math.min(255, (l + (v - l) * 1.35 - 128) * 1.12 + 136));
    px.push([k(r), k(g), k(b)]);
  }
  const pal = palette(px, PIXEL_COLORS);
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (!on[i]) { d[i * 4 + 3] = 0; continue; }
    const [r, g, b] = nearest(pal, px[j++]!);
    d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
  }

  // 게임 캐릭터처럼 또렷한 눈(진한 2×2칸 + 반짝이 한 칸)과 발그레한 볼
  if (eyes) {
    const set = (x: number, y: number, rgb: number[]) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows || !on[y * cols + x]) return;
      const i = (y * cols + x) * 4;
      d[i] = rgb[0]!; d[i + 1] = rgb[1]!; d[i + 2] = rgb[2]!;
    };
    const gx = (v: number) => Math.round((v / HEAD_W) * cols);
    const gy = Math.round((eyes.y / HEAD_H) * rows);
    for (const ex of [gx(eyes.l), gx(eyes.r)]) {
      for (const [dx, dy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) set(ex + dx!, gy + dy!, INK);
      set(ex - 1, gy - 1, [255, 255, 255]);
    }
    const span = gx(eyes.r) - gx(eyes.l);
    for (const ex of [gx(eyes.l) - 1, gx(eyes.r)]) for (const dx of [0, 1]) set(ex + dx + (ex < cols / 2 ? -1 : 0), gy + Math.max(3, Math.round(span * 0.45)), [255, 150, 160]);
  }

  // 바깥 한 칸은 진한 선, 그 바깥 한 칸은 흰 선(스티커처럼)
  const ring = (inside: (i: number) => boolean, rgb: [number, number, number]) => {
    const add: number[] = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (inside(i)) continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const xx = x + dx!, yy = y + dy!;
        return xx >= 0 && yy >= 0 && xx < cols && yy < rows && inside(yy * cols + xx);
      });
      if (near) add.push(i);
    }
    for (const i of add) { d[i * 4] = rgb[0]; d[i * 4 + 1] = rgb[1]; d[i * 4 + 2] = rgb[2]; d[i * 4 + 3] = 255; }
  };
  ring((i) => on[i] === 1, INK);
  ring((i) => d[i * 4 + 3]! > 0, [255, 255, 255]);
  sg.putImageData(img, 0, 0);

  const [o, og] = makeCanvas(HEAD_W * res, HEAD_H * res);
  og.imageSmoothingEnabled = false;
  og.drawImage(s, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}

/** 색을 k개로 줄인다(작은 k-평균). 칸이 1천 개 남짓이라 금방 끝난다 */
function palette(px: [number, number, number][], k: number): [number, number, number][] {
  if (!px.length) return [[255, 220, 190]];
  const lum = (p: number[]) => p[0]! * 0.3 + p[1]! * 0.59 + p[2]! * 0.11;
  const sorted = px.slice().sort((a, b) => lum(a) - lum(b));
  let c = Array.from({ length: Math.min(k, px.length) }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)]!.slice() as [number, number, number]);
  for (let it = 0; it < 8; it++) {
    const sum = c.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      const m = c.indexOf(nearest(c, p));
      const t = sum[m]!;
      t[0]! += p[0]; t[1]! += p[1]; t[2]! += p[2]; t[3]! += 1;
    }
    c = c.map((old, i) => { const t = sum[i]!; return t[3] ? [t[0]! / t[3]!, t[1]! / t[3]!, t[2]! / t[3]!].map(Math.round) as [number, number, number] : old; });
  }
  return c;
}

function nearest(pal: [number, number, number][], p: [number, number, number]): [number, number, number] {
  let best = pal[0]!;
  let bd = Infinity;
  for (const q of pal) {
    const dd = (q[0] - p[0]) ** 2 * 0.3 + (q[1] - p[1]) ** 2 * 0.59 + (q[2] - p[2]) ** 2 * 0.11;
    if (dd < bd) { bd = dd; best = q; }
  }
  return best;
}

function headShape(g: CanvasRenderingContext2D, k: number): void {
  const x = (HEAD_W / 2) * k;
  const y = 140 * k;
  g.beginPath();
  g.ellipse(x, y, 112 * k, 122 * k, 0, Math.PI, 0);
  // 아래쪽은 턱을 향해 좁아진다
  g.bezierCurveTo(x + 112 * k, y + 50 * k, x + 50 * k, y + 106 * k, x, y + 106 * k);
  g.bezierCurveTo(x - 50 * k, y + 106 * k, x - 112 * k, y + 50 * k, x - 112 * k, y);
  g.closePath();
}

/** 눈 주변을 볼록하게 키운다 */
function bulge(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, power: number): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const n = Math.ceil(r * 2);
  const src = g.getImageData(x0, y0, n, n);
  const out = g.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = x + x0 - cx;
      const dy = y + y0 - cy;
      const t = Math.min(1, Math.hypot(dx, dy) / r);
      const f = 1 - power * (1 - t * t) ** 2;
      const sx = Math.min(n - 1, Math.max(0, Math.round(cx + dx * f - x0)));
      const sy = Math.min(n - 1, Math.max(0, Math.round(cy + dy * f - y0)));
      const a = (y * n + x) * 4;
      const b = (sy * n + sx) * 4;
      for (let i = 0; i < 4; i++) out.data[a + i] = src.data[b + i]!;
    }
  }
  g.putImageData(out, x0, y0);
}

/** 쿠와하라 필터: 윤곽은 살리고 면은 붓으로 칠한 것처럼 정리한다 */
function paint(g: CanvasRenderingContext2D, w: number, h: number, r: number): void {
  const src = g.getImageData(0, 0, w, h);
  const s = src.data;
  const out = g.createImageData(w, h);
  const o = out.data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = s[i * 4]! * 0.3 + s[i * 4 + 1]! * 0.59 + s[i * 4 + 2]! * 0.11;
  const count = (r + 1) * (r + 1);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = Infinity;
      let R = 0, G = 0, B = 0;
      for (let q = 0; q < 4; q++) {
        const qx = q & 1 ? 0 : -r;
        const qy = q & 2 ? 0 : -r;
        let sum = 0, sq = 0, cr = 0, cg = 0, cb = 0;
        for (let j = 0; j <= r; j++) {
          const yy = Math.min(h - 1, Math.max(0, y + qy + j)) * w;
          for (let i = 0; i <= r; i++) {
            const p = yy + Math.min(w - 1, Math.max(0, x + qx + i));
            const l = lum[p]!;
            sum += l;
            sq += l * l;
            cr += s[p * 4]!;
            cg += s[p * 4 + 1]!;
            cb += s[p * 4 + 2]!;
          }
        }
        const v = sq / count - (sum / count) ** 2;
        if (v < best) { best = v; R = cr / count; G = cg / count; B = cb / count; }
      }
      // 조금 밝고 생기 있게
      const l = R * 0.3 + G * 0.59 + B * 0.11;
      const i = (y * w + x) * 4;
      o[i] = l + (R - l) * 1.2 + 8;
      o[i + 1] = l + (G - l) * 1.15 + 5;
      o[i + 2] = l + (B - l) * 1.15 + 4;
      o[i + 3] = s[i + 3]!;
    }
  }
  g.putImageData(out, 0, 0);
}

/** AI에 보낼 사진. 얼굴 둘레만 남기고 배경(뒤에 있는 사람들)은 지운다 */
export function portraitForAi(work: FaceWork): string {
  const [c, g] = makeCanvas(WORK, WORK);
  if (work.mask) {
    g.drawImage(work.mask, 0, 0);
    g.globalCompositeOperation = 'source-in';
  }
  g.drawImage(work.img, 0, 0);
  g.globalCompositeOperation = 'destination-over';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, WORK, WORK);
  return c.toDataURL('image/jpeg', 0.9);
}

/** AI가 그린 얼굴을 게임 얼굴 크기에 맞추고 흰 테두리를 두른다 */
export async function fitAiHead(src: string): Promise<string> {
  const img = await loadImage(src);
  const n = 512;
  const [a, ag] = makeCanvas(n, n);
  ag.drawImage(img, 0, 0, n, n);
  const px = ag.getImageData(0, 0, n, n).data;
  let x0 = n, y0 = n, x1 = -1, y1 = -1, solid = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (px[(y * n + x) * 4 + 3]! < 100) continue;
    solid++;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  // 배경이 안 지워졌거나 빈 그림이면 쓰지 않는다
  if (solid < n * n * 0.08 || solid > n * n * 0.93) throw new Error('그림이 제대로 나오지 않았어요. 다시 그려 주세요.');

  // 사파리는 webp로 저장하지 못해 파일이 커진다. 서버 한도를 넘으면 한 단계 작게
  for (const k of [1.5, 1]) {
    const [c, g] = makeCanvas(HEAD_W * k, HEAD_H * k);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const s = Math.min(228 / w, 240 / h) * k;
    const r = img.naturalWidth / n;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, x0 * r, y0 * r, w * r, h * r, (HEAD_W * k - w * s) / 2, 252 * k - h * s, w * s, h * s);
    const out = outline(c, k);
    if (out.length < 290_000) return out;
  }
  throw new Error('그림이 너무 커서 쓸 수 없어요. 다시 그려 주세요.');
}

function outline(c: HTMLCanvasElement, k: number): string {
  const [o, g] = makeCanvas(c.width, c.height);
  const r = 5 * k;
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    g.drawImage(c, Math.cos(a) * r, Math.sin(a) * r);
  }
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, o.width, o.height);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(c, 0, 0);
  return o.toDataURL('image/webp', 0.88);
}
