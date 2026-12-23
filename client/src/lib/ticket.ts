/** 행운의 번호를 사진첩에 저장할 이미지 한 장으로 만든다 */
import { loadImage } from './image';

const COLORS = (n: number) => (n <= 10 ? '#fbc400' : n <= 20 ? '#69c8f2' : n <= 30 ? '#ff7272' : n <= 40 ? '#aaaaaa' : '#b0d840');

export async function makeTicket(o: { eventName: string; baby: string; photo: string; lines: number[][] }): Promise<Blob> {
  const W = 1080, H = 1560;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  await document.fonts.load('60px Jua', o.eventName + o.baby + '행운의번호0123456789').catch(() => {});

  g.fillStyle = '#fdeef2';
  g.fillRect(0, 0, W, H);
  // 위쪽 색동 띠
  const band = ['#f58a9b', '#ffd766', '#86cdb9', '#8bb9e8', '#c3a6e6', '#ffb27d'];
  band.forEach((col, i) => { g.fillStyle = col; g.fillRect((W / band.length) * i, 0, W / band.length + 1, 22); });

  const center = (text: string, y: number, size: number, color: string, stroke = '') => {
    g.font = `${size}px Jua, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    while (g.measureText(text).width > W - 120 && size > 20) g.font = `${(size -= 4)}px Jua, sans-serif`;
    if (stroke) { g.lineWidth = size * 0.22; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(text, W / 2, y); }
    g.fillStyle = color;
    g.fillText(text, W / 2, y);
  };

  let y = 90;
  center(o.eventName, y, 50, '#1f3a6e');
  y += 70;
  if (o.photo) {
    try {
      const img = await loadImage(o.photo);
      const r = 150, cx = W / 2, cy = y + r;
      g.save();
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.clip();
      const k = Math.max((r * 2) / img.width, (r * 2) / img.height);
      g.drawImage(img, cx - (img.width * k) / 2, cy - (img.height * k) / 2, img.width * k, img.height * k);
      g.restore();
      g.lineWidth = 16;
      g.strokeStyle = '#fff';
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
      y += r * 2 + 30;
    } catch { /* 사진이 없으면 건너뛴다 */ }
  }
  center(`${o.baby}의 행운의 번호`, y + 50, 84, '#e0365c', '#fff');
  const d = new Date();
  center(`${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`, y + 130, 34, '#46618f');
  y += 190;

  const rowH = 150, gap = 22, ball = 112;
  o.lines.forEach((line, i) => {
    const top = y + i * (rowH + gap);
    g.fillStyle = '#f0c9a2';
    g.beginPath(); g.roundRect(60, top + 8, W - 120, rowH, 40); g.fill();
    g.fillStyle = '#fff';
    g.beginPath(); g.roundRect(60, top, W - 120, rowH, 40); g.fill();
    g.font = '56px Jua, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#e0365c';
    g.fillText(String.fromCharCode(65 + i), 128, top + rowH / 2 + 2);
    line.forEach((n, j) => {
      const cx = 238 + j * 132, cy = top + rowH / 2;
      g.fillStyle = COLORS(n);
      g.beginPath(); g.arc(cx, cy, ball / 2, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.beginPath(); g.arc(cx - 16, cy - 18, 20, 0, Math.PI * 2); g.fill();
      g.font = '54px Jua, sans-serif';
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(0,0,0,.18)';
      g.strokeText(String(n), cx, cy + 3);
      g.fillStyle = '#fff';
      g.fillText(String(n), cx, cy + 3);
    });
  });
  y += o.lines.length * (rowH + gap) + 40;
  center('와 주셔서 고마워요. 당첨되면 꼭 알려 주세요!', y + 20, 40, '#1f3a6e');
  center('재미로 뽑은 번호예요', y + 80, 28, '#8399b8');

  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('이미지를 만들지 못했어요.'))), 'image/png'));
}
