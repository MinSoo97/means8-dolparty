import { useEffect, useState } from 'react';
import { createStore, del, get, set } from 'idb-keyval';
import { THEMES, type FaceStyle, type RaceConfig, type Theme } from '../../../shared/types.ts';

export type Hat = 'none' | 'crown' | 'flower';
export type Tie = 'all' | 'host';

export interface PickItemSetting { id: string; name: string; meaning: string; icon: string; photo: Blob | null }
export interface QuizOption { text: string; photo: Blob | null; sound: Blob | null }
export interface QuizQuestion {
  id: string; text: string; photo: Blob | null; mode: 'text' | 'choice';
  /** 주관식 정답. 여러 개면 쉼표로 */
  answers: string;
  options: QuizOption[];
  correct: number;
}
export interface MonthPhoto { id: string; photo: Blob; month: number }

/** 부모가 /setting 에서 꾸미는 모든 것. 이 브라우저에만 저장된다 */
export interface PartySettings {
  version: 1;
  eventName: string;
  babyName: string;
  mainPhoto: Blob | null;
  background: Blob | null;
  /** AI로 바꾸기 전 원래 배경 사진 */
  backgroundOriginal: Blob | null;
  /** AI 아이 캐릭터 설명 */
  babyArtDesc: string;
  /** 아이 얼굴 원본(다시 맞출 때 사용) */
  babyFace: Blob | null;
  /** 원본에서 오려 만든 얼굴 스티커 */
  babyHead: string;
  hat: Hat;
  babyOutfit: number;
  /** 직접 그린 전신 캐릭터. 있으면 얼굴+한복 대신 사용 */
  babyCharacter: Blob | null;
  voiceCry: Blob | null;
  voiceLaugh: Blob | null;
  bgm: Blob | null;
  bgmVolume: number;
  /** 화면 디자인 */
  theme: Theme;
  /** 하객 셀카를 AI 그림으로 바꿀 수 있게 할지 */
  aiSelfie: boolean;
  /** 하객 얼굴 모양 */
  faceStyle: FaceStyle;
  race: RaceConfig & { waitLine: string; hugLine: string; prizes: [string, string, string] };
  pick: { items: PickItemSetting[]; prize: string };
  quiz: { questions: QuizQuestion[]; tie: Tie; prize: string };
  months: { photos: MonthPhoto[]; tie: Tie; prize: string };
  rattle: { seconds: number; prize: string };
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/** 돌잡이 기본 물건 */
export const PICK_DEFAULTS: [string, string, string][] = [
  ['🧶', '실', '건강하게 오래오래'], ['✏️', '연필', '공부를 잘해요'], ['💰', '돈', '부자가 돼요'], ['🎤', '마이크', '끼 많은 연예인'],
  ['⚖️', '판사봉', '정의로운 법조인'], ['🩺', '청진기', '아픈 사람을 돌봐요'], ['🖱️', '마우스', 'IT 전문가'], ['⚽', '공', '운동선수'],
];
export const PICK_ICONS = ['🧶', '✏️', '💰', '🎤', '⚖️', '🩺', '🖱️', '⚽', '📚', '🎨', '🍚', '🎹', '👟', '🔬', '📷', '🎁'];

export const DEFAULTS: PartySettings = {
  version: 1,
  eventName: '', babyName: '',
  mainPhoto: null, background: null, backgroundOriginal: null, babyArtDesc: '',
  babyFace: null, babyHead: '', hat: 'crown', babyOutfit: 0, babyCharacter: null,
  voiceCry: null, voiceLaugh: null, bgm: null, bgmVolume: 0.5, aiSelfie: true, theme: 'jelly', faceStyle: 'pixel',
  race: { length: 260, curve: 1, waitLine: '', hugLine: '', prizes: ['', '', ''] },
  pick: { items: PICK_DEFAULTS.map(([icon, name, meaning], i) => ({ id: `d${i}`, icon, name, meaning, photo: null })), prize: '' },
  quiz: { questions: [], tie: 'all', prize: '' },
  months: { photos: [], tie: 'all', prize: '' },
  rattle: { seconds: 30, prize: '' },
};

const BLOB_KEYS = ['mainPhoto', 'background', 'backgroundOriginal', 'babyFace', 'babyCharacter', 'voiceCry', 'voiceLaugh', 'bgm'] as const;
export type BlobKey = (typeof BLOB_KEYS)[number];

const store = createStore('dol-party', 'settings');
const channel = new BroadcastChannel('dol-party-settings');

export async function loadSettings(): Promise<PartySettings> {
  const saved = await get<Partial<PartySettings>>('current', store);
  return normalize(saved);
}
export async function saveSettings(s: PartySettings): Promise<void> {
  await set('current', s, store);
  channel.postMessage('changed');
}
export async function resetSettings(): Promise<void> {
  await del('current', store);
  channel.postMessage('changed');
}

/** 메인 화면용: 다른 탭의 /setting 에서 바꾸면 바로 반영된다 */
export function useSavedSettings(): PartySettings | null {
  const [s, setS] = useState<PartySettings | null>(null);
  useEffect(() => {
    const load = () => void loadSettings().then(setS).catch(() => setS(DEFAULTS));
    load();
    channel.addEventListener('message', load);
    return () => channel.removeEventListener('message', load);
  }, []);
  return s;
}

const FILE_KIND = 'dol-party-settings';
const BAD_FILE = '세팅 파일이 아니에요. 내보내기로 저장한 파일을 골라 주세요.';

/** 사진·소리는 어디에 있든 { $blob: data URL } 로 바꿔 한 파일에 담는다 */
async function pack(v: unknown): Promise<unknown> {
  if (v instanceof Blob) return { $blob: await blobToDataUrl(v) };
  if (Array.isArray(v)) return Promise.all(v.map(pack));
  if (v && typeof v === 'object') {
    return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await pack(x)])));
  }
  return v;
}
function unpack(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unpack);
  if (v && typeof v === 'object') {
    const b = (v as { $blob?: unknown }).$blob;
    if (typeof b === 'string') return /^data:(image|audio|video)\//.test(b) ? dataUrlToBlob(b) : null;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
  }
  return v;
}

export async function exportSettings(s: PartySettings): Promise<Blob> {
  return new Blob([JSON.stringify({ kind: FILE_KIND, format: 2, settings: await pack(s) })], { type: 'application/json' });
}

export async function importSettings(file: Blob): Promise<PartySettings> {
  let data: { kind?: string; format?: number; settings?: unknown; files?: Record<string, unknown> };
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error(BAD_FILE);
  }
  if (data?.kind !== FILE_KIND) throw new Error(BAD_FILE);
  if (data.format === 2) return normalize(unpack(data.settings) as Partial<PartySettings>);
  // 처음 버전 파일: 사진·소리가 files 에 따로 있다
  const blobs: Partial<Record<BlobKey, Blob>> = {};
  for (const k of BLOB_KEYS) {
    const v = data.files?.[k];
    if (typeof v === 'string' && /^data:(image|audio|video)\//.test(v)) blobs[k] = dataUrlToBlob(v);
  }
  return normalize({ ...(data.settings as Partial<PartySettings>), ...blobs });
}

/** 빠지거나 이상한 값은 기본값으로 채운다 */
function normalize(raw: Partial<PartySettings> | undefined): PartySettings {
  const r = raw ?? {};
  const race = { ...DEFAULTS.race, ...(r.race ?? {}) };
  const prize = (i: number) => str(race.prizes?.[i], 20);
  const blob = (v: unknown) => (v instanceof Blob ? v : null);
  const tie = (v: unknown): Tie => (v === 'host' ? 'host' : 'all');
  const list = <T>(v: unknown, max: number, f: (x: Record<string, unknown>) => T | null): T[] =>
    (Array.isArray(v) ? v : []).slice(0, max).map((x) => f((x ?? {}) as Record<string, unknown>)).filter((x): x is T => x !== null);
  const out: PartySettings = {
    version: 1,
    eventName: str(r.eventName, 40),
    babyName: str(r.babyName, 12),
    mainPhoto: null, background: null, backgroundOriginal: null, babyArtDesc: str(r.babyArtDesc, 120), babyFace: null, babyCharacter: null, voiceCry: null, voiceLaugh: null, bgm: null,
    babyHead: /^data:image\//.test(r.babyHead ?? '') ? r.babyHead! : '',
    hat: ['none', 'crown', 'flower'].includes(r.hat!) ? r.hat! : DEFAULTS.hat,
    babyOutfit: clampNum(r.babyOutfit, 0, 9, 0),
    bgmVolume: clampNum(r.bgmVolume, 0, 1, 0.5),
    aiSelfie: r.aiSelfie !== false,
    faceStyle: r.faceStyle === 'sticker' ? 'sticker' : 'pixel',
    theme: THEMES.includes(r.theme as Theme) ? r.theme! : 'jelly',
    race: {
      length: clampNum(race.length, 120, 500, 260),
      curve: clampNum(race.curve, 0, 1.5, 1),
      waitLine: str(race.waitLine, 24),
      hugLine: str(race.hugLine, 24),
      prizes: [prize(0), prize(1), prize(2)],
    },
    pick: r.pick
      ? {
          items: list(r.pick.items, 12, (x) => ({
            id: str(x.id, 20) || uid(), name: str(x.name, 12), meaning: str(x.meaning, 20), icon: str(x.icon, 8) || '🎁', photo: blob(x.photo),
          })),
          prize: str(r.pick.prize, 20),
        }
      : DEFAULTS.pick,
    quiz: {
      questions: list(r.quiz?.questions, 40, (x) => ({
        id: str(x.id, 20) || uid(), text: str(x.text, 80), photo: blob(x.photo), mode: x.mode === 'text' ? 'text' : 'choice',
        answers: str(x.answers, 80),
        options: list(x.options, 6, (o) => ({ text: str(o.text, 30), photo: blob(o.photo), sound: blob(o.sound) })),
        correct: clampNum(x.correct, 0, 5, 0),
      })),
      tie: tie(r.quiz?.tie), prize: str(r.quiz?.prize, 20),
    },
    months: {
      photos: list(r.months?.photos, 24, (x) => {
        const photo = blob(x.photo);
        return photo ? { id: str(x.id, 20) || uid(), photo, month: Math.round(clampNum(x.month, 1, 12, 1)) } : null;
      }),
      tie: tie(r.months?.tie), prize: str(r.months?.prize, 20),
    },
    rattle: { seconds: clampNum(r.rattle?.seconds, 15, 90, 30), prize: str(r.rattle?.prize, 20) },
  };
  for (const k of BLOB_KEYS) if (r[k] instanceof Blob) out[k] = r[k];
  return out;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const clampNum = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });
}
function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(',');
  const type = url.slice(5, url.indexOf(';'));
  const bin = atob(url.slice(comma + 1));
  return new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type });
}

/** Blob을 화면에서 쓸 주소로. 바뀌거나 사라지면 자동으로 해제한다 */
export function useBlobUrl(blob: Blob | null | undefined): string {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) return setUrl('');
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** 받침이 있으면 '이'를 붙여 부른다: 서아 → 서아, 민준 → 민준이. 뒤에는 항상 를/가/에게가 온다 */
/** 화면 디자인을 페이지 전체에 적용한다 */
export function applyTheme(t: Theme | undefined): void {
  document.documentElement.dataset.theme = t && THEMES.includes(t) ? t : 'jelly';
}

export function nick(babyName: string): string {
  const n = babyName.trim() || '아기';
  const c = n.charCodeAt(n.length - 1) - 0xac00;
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? `${n}이` : n;
}
