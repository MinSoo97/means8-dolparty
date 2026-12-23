export async function loadImage(src: Blob | string): Promise<HTMLImageElement> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw new Error('이 사진은 열 수 없어요. JPG나 PNG 사진으로 골라 주세요.');
  } finally {
    if (typeof src !== 'string') setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return img;
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

/** 긴 변을 max 이하로 줄인다. keepAlpha면 투명 배경 유지 */
export async function shrinkImage(src: Blob, max: number, keepAlpha = false): Promise<Blob> {
  const img = await loadImage(src);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const [c, g] = makeCanvas(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(new Error('사진을 저장하지 못했어요.'))), keepAlpha ? 'image/png' : 'image/jpeg', 0.88));
}

/** 폰에서는 사회자가 함께 올린 작은 사진을 받는다(서버에 없으면 큰 사진) */
export const phoneImg = (url: string) => (url.startsWith('/asset/') ? `${url}?s=1` : url);
