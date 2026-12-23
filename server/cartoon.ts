/**
 * 셀카 → AI 캐릭터 얼굴. OpenAI 이미지 편집 API를 서버에서만 호출한다(키가 폰으로 나가지 않게).
 * 하객이 한꺼번에 몰려도 분당 한도를 넘지 않도록 줄을 세우고, 요금이 새지 않게 상한을 둔다.
 */
import { randomUUID } from 'node:crypto';
import type { CartoonState } from '../shared/types.ts';
import { log } from './log.ts';

const env = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return process.env[name] && Number.isFinite(n) && n >= 0 ? n : fallback;
};

const config = () => ({
  key: process.env.OPENAI_API_KEY?.trim() ?? '',
  url: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  model: process.env.AI_MODEL || 'gpt-image-2.6-flare',
  quality: process.env.AI_QUALITY || 'medium',
  perMinute: Math.max(1, env('AI_PER_MINUTE', 5)),
  roomLimit: env('AI_ROOM_LIMIT', 120),
  dailyLimit: env('AI_DAILY_LIMIT', 150),
});
export const PER_PERSON = 3;

const PROMPT = `Redraw the person in this photo as a cute cartoon character head for a Korean first-birthday party game.

Likeness comes first: friends must recognize them at a glance. Keep their hairstyle, hair color, hairline, face shape, skin tone, eyebrows, glasses, facial hair, moles, hats and apparent age exactly as in the photo. Do not beautify, slim, lighten or make them younger.

Style: polished, warm storybook character illustration with clean confident shapes, soft two-step cel shading, slightly enlarged lively eyes, gentle blush on the cheeks and a happy smile. Simplify small details so the face reads clearly at thumbnail size. Even, bright front lighting.

Composition: one head only, facing straight forward, upright and centered, filling most of the frame with a small margin on every side. Include all of the hair and both ears where visible. End cleanly at the chin: no neck, no shoulders, no clothing, no hands. Fully transparent background. No text, no border, no sticker outline, no drop shadow.`;

export const aiReady = () => config().key !== '';

export class CartoonError extends Error {
  readonly retryAfter: number | null;
  /** retryAfter: 다시 해볼 만하면 기다릴 초, 아니면 null */
  constructor(message: string, retryAfter: number | null = null) {
    super(message);
    this.retryAfter = retryAfter;
  }
}

/** 사진 한 장을 그린다. 결과는 투명 배경 webp */
export async function drawCartoon(photo: Buffer, safetyId?: string): Promise<{ image: Buffer; outputTokens: number | null }> {
  const c = config();
  const form = new FormData();
  form.set('model', c.model);
  form.set('prompt', PROMPT);
  form.set('size', '1024x1024');
  form.set('quality', c.quality);
  form.set('background', 'transparent');
  form.set('output_format', 'webp');
  form.set('output_compression', '90');
  if (safetyId) form.set('safety_identifier', safetyId);
  form.append('image[]', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'selfie.jpg');
  return imageCall('/images/edits', form, '사진 스티커로 입장해 주세요.');
}

/** OpenAI 이미지 API 호출. fallback: 실패했을 때 대신 할 일 안내 */
async function imageCall(path: string, payload: FormData | object, fallback: string): Promise<{ image: Buffer; outputTokens: number | null }> {
  const c = config();
  const json = !(payload instanceof FormData);
  let res: Response;
  try {
    res = await fetch(`${c.url}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.key}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(payload) : (payload as FormData),
      signal: AbortSignal.timeout(170_000),
    });
  } catch {
    throw new CartoonError('그림 서버가 응답하지 않아요. 잠시 후 다시 해 주세요.', 5);
  }
  const body = await res.json().catch(() => null) as {
    data?: { b64_json?: string }[]; usage?: { output_tokens?: number }; error?: { code?: string; message?: string };
  } | null;
  if (!res.ok) {
    const code = body?.error?.code ?? '';
    console.error(`[AI] ${res.status} ${code} ${body?.error?.message ?? ''}`);
    if (code === 'moderation_blocked') throw new CartoonError('이 사진으로는 그릴 수 없어요. 다른 사진으로 해 주세요.');
    if (code === 'insufficient_quota') throw new CartoonError(`지금은 AI 그림을 쓸 수 없어요. ${fallback}`);
    if (res.status === 429 || res.status >= 500) {
      throw new CartoonError('그림 서버가 붐벼요. 잠시 후 다시 해 주세요.', Number(res.headers.get('retry-after')) || 12);
    }
    throw new CartoonError(`지금은 AI 그림을 쓸 수 없어요. ${fallback}`);
  }
  const b64 = body?.data?.[0]?.b64_json;
  if (!b64) throw new CartoonError('그림을 받지 못했어요. 다시 해 주세요.', 2);
  return { image: Buffer.from(b64, 'base64'), outputTokens: body?.usage?.output_tokens ?? null };
}

// ───────── 부모용: 아이 캐릭터, 배경 그림 ─────────

const HATS: Record<string, string> = { crown: 'a small golden paper crown', flower: 'a pastel flower headband', none: 'no headwear' };

/** 아이 사진 없이 부모가 적은 설명만으로 그린다(13세 미만 사진은 보내지 않는다) */
export function drawBaby(description: string, top: string, bottom: string, hat: string): Promise<{ image: Buffer; outputTokens: number | null }> {
  const c = config();
  const prompt = `A cute full-body character of a one-year-old Korean baby, the star of a first-birthday party game.
Parent's description of the baby: "${description}".
Wearing a Korean baby hanbok (dol-bok): jeogori top in ${top}, pants in ${bottom}, ${HATS[hat] ?? HATS.none}.
Sitting pose facing forward, happy smile, big sparkly eyes, chubby cheeks, tiny hands raised a little.
Style: polished warm storybook character illustration, clean confident shapes, soft two-step cel shading, gentle pastel palette.
Whole body visible, centered with a small margin. Fully transparent background. No text, no border, no sticker outline, no drop shadow.`;
  return imageCall('/images/generations', {
    model: c.model, prompt, size: '1024x1536', quality: c.quality, background: 'transparent', output_format: 'webp', output_compression: 90,
  }, '직접 만든 그림을 올리거나 얼굴 사진 캐릭터를 써 주세요.');
}

export const BG_STYLES: Record<string, string> = {
  storybook: 'a warm hand-painted picture-book illustration with soft watercolor and gouache textures',
  pastel: 'a dreamy soft pastel illustration with gentle gradients, light airy colors and rounded simplified shapes',
  anime: 'a bright Japanese animation background painting with clean cel-shaded shapes, a luminous sky and crisp scenery',
};

export function restyleBackground(photo: Buffer, style: string): Promise<{ image: Buffer; outputTokens: number | null }> {
  const c = config();
  const form = new FormData();
  form.set('model', c.model);
  form.set('prompt', `Repaint this photo as ${BG_STYLES[style] ?? BG_STYLES.storybook}. Keep the same place, composition and main shapes so it is clearly the same scene. Remove any people. No text, no logos, no watermark.`);
  form.set('size', '1536x1024');
  form.set('quality', c.quality);
  form.set('output_format', 'jpeg');
  form.set('output_compression', '88');
  form.append('image[]', new Blob([new Uint8Array(photo)], { type: 'image/jpeg' }), 'background.jpg');
  return imageCall('/images/edits', form, '원본 사진을 그대로 써 주세요.');
}

/** 부모용 그림은 한 사람(접속 주소)이 하루 12장까지, 사이트 전체 하루 한도 안에서 */
const ART_PER_DAY = 12;
export function takeArtQuota(who: string): string | null {
  const c = config();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; used.clear(); }
  const k = `art:${who}`;
  if ((used.get('*') ?? 0) >= c.dailyLimit) return '오늘 준비한 AI 그림을 모두 썼어요. 내일 다시 해 주세요.';
  if ((used.get(k) ?? 0) >= ART_PER_DAY) return `AI 그림은 하루 ${ART_PER_DAY}장까지 그릴 수 있어요. 내일 다시 해 주세요.`;
  for (const x of [k, '*']) used.set(x, (used.get(x) ?? 0) + 1);
  return null;
}
export function refundArtQuota(who: string): void {
  for (const x of [`art:${who}`, '*']) used.set(x, Math.max(0, (used.get(x) ?? 1) - 1));
}

interface Job {
  id: string;
  person: string;
  room: string;
  photo: Buffer | null;
  tries: number;
  state: 'waiting' | 'drawing' | 'done' | 'failed';
  image: Buffer | null;
  error: string;
  endedAt: number;
}

const jobs = new Map<string, Job>();
const line: Job[] = [];
/** 최근 1분 안에 보낸 호출 시각 */
let sent: number[] = [];
let pausedUntil = 0;
let wake: NodeJS.Timeout | null = null;
const used = new Map<string, number>();
let day = '';

const KEEP_MS = 10 * 60 * 1000;

export function requestCartoon(room: string, person: string, photo: Buffer): { id: string } | { error: string } {
  const c = config();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; used.clear(); }
  const mine = `${room}/${person}`;
  const count = (k: string) => used.get(k) ?? 0;
  if ([...jobs.values()].some((j) => j.room === room && j.person === person && (j.state === 'waiting' || j.state === 'drawing'))) {
    return { error: '이미 그리고 있어요. 조금만 기다려 주세요.' };
  }
  if (count(mine) >= PER_PERSON) return { error: `AI 그림은 한 사람이 ${PER_PERSON}번까지 그릴 수 있어요.` };
  if (count(room) >= c.roomLimit || count('*') >= c.dailyLimit) return { error: '준비한 AI 그림을 모두 썼어요. 사진 스티커로 입장해 주세요.' };
  for (const k of [mine, room, '*']) used.set(k, count(k) + 1);

  const job: Job = { id: randomUUID(), person, room, photo, tries: 0, state: 'waiting', image: null, error: '', endedAt: 0 };
  jobs.set(job.id, job);
  line.push(job);
  pump();
  return { id: job.id };
}

export function cartoonState(id: string): CartoonState | null {
  const j = jobs.get(id);
  if (!j) return null;
  return { state: j.state, ahead: j.state === 'waiting' ? line.indexOf(j) : 0, error: j.error };
}
export const cartoonImage = (id: string) => jobs.get(id)?.image ?? null;

/** 관리자 페이지용 사용량 */
export function aiUsage() {
  const c = config();
  const today = new Date().toISOString().slice(0, 10);
  const states = [...jobs.values()].map((j) => j.state);
  return {
    ready: c.key !== '', model: c.model, today: today === day ? used.get('*') ?? 0 : 0, dailyLimit: c.dailyLimit,
    waiting: line.length, drawing: states.filter((s) => s === 'drawing').length,
    failed: states.filter((s) => s === 'failed').length, perMinute: c.perMinute,
  };
}

function pump(): void {
  if (wake) clearTimeout(wake);
  wake = null;
  const now = Date.now();
  sent = sent.filter((t) => now - t < 60_000);
  while (line.length && now >= pausedUntil && sent.length < config().perMinute) {
    sent.push(now);
    void run(line.shift()!);
  }
  if (line.length) {
    const next = Math.max(pausedUntil, sent.length >= config().perMinute ? sent[0]! + 60_000 : 0);
    wake = setTimeout(pump, Math.max(200, next - now));
  }
}

async function run(job: Job): Promise<void> {
  job.state = 'drawing';
  job.tries++;
  try {
    const r = await drawCartoon(job.photo!, job.person);
    job.image = r.image;
    job.state = 'done';
    log('ai', `셀카 캐릭터 완성 (${job.tries}번째 시도)`, job.room);
  } catch (e) {
    const err = e instanceof CartoonError ? e : new CartoonError('그림을 그리지 못했어요. 다시 해 주세요.');
    if (err.retryAfter !== null && job.tries < 3) {
      // 한도에 걸리면 모두 잠깐 쉬고 이 사람부터 다시
      pausedUntil = Date.now() + Math.min(60, err.retryAfter) * 1000;
      job.state = 'waiting';
      line.unshift(job);
      return pump();
    }
    job.state = 'failed';
    job.error = err.message;
    log('ai', `셀카 캐릭터 실패: ${err.message}`, job.room, 'warn');
    // 실패는 횟수에서 빼 준다
    for (const k of [`${job.room}/${job.person}`, job.room, '*']) used.set(k, Math.max(0, (used.get(k) ?? 1) - 1));
  }
  job.photo = null; // 원본은 다 쓰면 바로 버린다
  job.endedAt = Date.now();
  pump();
}

setInterval(() => {
  for (const [id, j] of jobs) if (j.endedAt && Date.now() - j.endedAt > KEEP_MS) jobs.delete(id);
}, 60_000).unref();
