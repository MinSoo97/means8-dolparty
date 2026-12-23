/** 꾸미기 화면의 AI 그림: 아이 캐릭터(설명으로), 배경 그림체 바꾸기 */
import { hasFace } from './face';
import { blobToDataUrl } from './settings';
import { shrinkImage } from './image';

async function post(path: string, body: unknown): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('연결이 끊겼어요. 다시 해 주세요.');
  }
  const r = await res.json().catch(() => ({})) as { image?: string; error?: string };
  if (!r.image) throw new Error(r.error ?? '그림을 그리지 못했어요. 다시 해 주세요.');
  return (await fetch(r.image)).blob();
}

export async function aiAvailable(): Promise<boolean> {
  try { return ((await (await fetch('/api/ai')).json()) as { ready: boolean }).ready; } catch { return false; }
}

export async function drawBabyArt(description: string, top: string, bottom: string, hat: string): Promise<Blob> {
  const art = await post('/api/art/baby', { description, top, bottom, hat });
  return shrinkImage(art, 900, true);
}

export const BG_STYLE_NAMES: [string, string][] = [['storybook', '그림책'], ['pastel', '파스텔'], ['anime', '애니']];

export async function restyleBackground(photo: Blob, style: string): Promise<Blob> {
  // 사람이 나온 사진(아이 포함)은 밖으로 보내지 않는다
  if (await hasFace(photo)) throw new Error('사람 얼굴이 보이는 사진은 AI로 보낼 수 없어요. 장소나 풍경 사진을 골라 주세요.');
  const small = await shrinkImage(photo, 1280);
  return post('/api/art/background', { photo: await blobToDataUrl(small), style });
}
