import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerInfo } from '../../../shared/types.ts';
import { Doll } from '../components/Doll';
import { shout, sfx } from '../lib/audio';
import { hash } from '../lib/look';
import type { PartySettings } from '../lib/settings';
import { downloadBlob } from '../lib/wallImage';
import { Bunting, Confetti, project, Sprite, useBox, type Box } from './Stage';

type Step = 'gather' | 'count' | 'shot';

/** 줄마다 (깊이, 선 자리 구간들). 앞줄은 아기 자리를 비운다 */
const ROWS: [number, [number, number][]][] = [
  [0.95, [[-0.95, -0.34], [0.34, 0.95]]],
  [0.76, [[-0.97, -0.2], [0.2, 0.97]]],
  [0.57, [[-0.98, 0.98]]],
  [0.4, [[-0.98, 0.98]]],
  [0.25, [[-0.98, 0.98]]],
  [0.11, [[-0.98, 0.98]]],
  [0, [[-0.98, 0.98]]],
];

/** 사람 수에 맞춰 인형 크기를 줄여 가며 모두 들어가는 자리를 찾는다 */
function arrange(n: number, b: Box): { spots: { x: number; z: number }[]; width: number } {
  let width = b.h * (n <= 10 ? 0.2 : n <= 24 ? 0.16 : n <= 45 ? 0.125 : 0.1);
  for (let tries = 0; tries < 12; tries++, width *= 0.88) {
    const spots: { x: number; z: number }[] = [];
    for (const [z, spans] of ROWS) {
      const s = project(0, z, b).s;
      const step = (width * s * 0.72) / (b.w * 0.46 * s); // 바닥 좌표로 바꾼 한 사람 폭
      const caps = spans.map(([a, c]) => Math.max(0, Math.floor((c - a) / step)));
      const cap = caps.reduce((x, y) => x + y, 0);
      const take = Math.min(cap, n - spots.length);
      if (take <= 0) continue;
      // 줄을 다 채우지 못하면 구간마다 나눠 고르게 선다
      spans.forEach(([a, c], i) => {
        const k = i === spans.length - 1 ? take - spans.slice(0, i).reduce((x, _, m) => x + Math.round((take * caps[m]!) / cap), 0) : Math.round((take * caps[i]!) / cap);
        for (let j = 0; j < k && spots.length < n; j++) spots.push({ x: a + ((c - a) * (j + 0.5)) / k, z });
      });
      if (spots.length >= n) return { spots, width };
    }
    if (spots.length >= n) return { spots, width };
  }
  return { spots: Array.from({ length: n }, (_, i) => ({ x: -0.95 + ((i % 20) / 19) * 1.9, z: Math.floor(i / 20) * 0.1 })), width };
}

/** 엔딩 단체 사진: 하객 캐릭터가 모두 아기 곁에 모여 찰칵 */
export function PhotoHost({ players, settings, title, baby, babyHead, character, background, onShot, onBack }: {
  players: PlayerInfo[]; settings: PartySettings; title: string; baby: string; babyHead: string; character: string; background: string;
  onShot: (b: Blob) => Promise<void>; onBack: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const [step, setStep] = useState<Step>('gather');
  const [count, setCount] = useState(3);
  const [shot, setShot] = useState<Blob | null>(null);
  const [preview, setPreview] = useState('');
  const [note, setNote] = useState('');
  const people = useMemo(() => players.filter((p) => p.online), [players]);
  const { spots, width } = useMemo(() => (box.w ? arrange(people.length, box) : { spots: [], width: 0 }), [people.length, box]);
  const date = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const take = () => {
    setShot(null);
    setPreview('');
    setStep('count');
    setCount(3);
    shout('하나, 둘, 셋!');
    [1, 2].forEach((i) => setTimeout(() => { setCount(3 - i); sfx('pop'); }, i * 1000));
    setTimeout(() => void snap(), 3000);
  };

  const snap = async () => {
    setStep('shot');
    sfx('ding');
    await new Promise((r) => setTimeout(r, 450)); // 만세 자세가 다 올라간 뒤에
    const el = stage.current;
    if (!el) return;
    try {
      const { toJpeg } = await import('html-to-image');
      const ratio = Math.min(2, 1920 / el.clientWidth);
      const url = await toJpeg(el, { quality: 0.9, pixelRatio: ratio, cacheBust: false });
      const blob = await (await fetch(url)).blob();
      setShot(blob);
      setPreview(URL.createObjectURL(blob));
      setNote('하객 폰으로 보내는 중');
      await onShot(blob);
      setNote('하객 폰에도 사진을 보냈어요');
    } catch (e) {
      setNote((e as Error).message || '사진을 만들지 못했어요. 다시 찍어 주세요.');
    }
  };

  const up = step === 'shot';
  const order = spots.map((s, i) => ({ ...s, p: people[i]! })).filter((x) => x.p);

  return (
    <main className="photo">
      <div className="photo-stage" ref={stage} style={background ? { backgroundImage: `url(${background})` } : undefined}>
        <Bunting />
        <div className="photo-banner"><h1 data-remote-title>{title}</h1><p>{date} · 함께해 주셔서 고마워요</p></div>
        {box.w > 0 && order.map(({ x, z, p }, i) => (
          <Sprite key={p.id} box={box} x={x} z={z} width={width} className={`photo-guest ${up ? 'up' : ''}`}
            style={{ animationDelay: `${Math.min(2.4, i * 0.05)}s` }}>
            <Doll head={p.head} outfit={p.outfit} seed={hash(p.id)} pose={up ? 'up' : 'stand'} />
            <span className="photo-name">{p.name}</span>
          </Sprite>
        ))}
        {box.w > 0 && (
          <Sprite box={box} x={0} z={0.97} width={box.h * 0.3} className="photo-baby">
            <div className="crown" aria-hidden="true" />
            {character ? <img className="baby-art" src={character} alt="" /> : babyHead && <Doll head={babyHead} outfit={settings.babyOutfit} baby pose={up ? 'up' : 'stand'} />}
            <span className="photo-name baby">{baby}</span>
          </Sprite>
        )}
        {up && <Confetti n={50} />}
      </div>
      {step === 'count' && <div className="photo-count" key={count} aria-live="assertive">{count}</div>}
      {up && !shot && <div className="photo-flash" aria-hidden="true" />}
      <nav className="photo-tools" data-remote-group="마무리">
        {!people.length && <span className="photo-note">아직 입장한 사람이 없어요</span>}
        {note && <span className="photo-note">{note}</span>}
        {preview && <img className="photo-thumb" src={preview} alt="찍은 단체 사진" />}
        {shot && <button className="btn quiet" onClick={() => downloadBlob(shot, `${baby}_돌잔치_단체사진.jpg`)}>사진 저장</button>}
        <button className={`btn ${shot ? 'quiet' : 'main'}`} disabled={step === 'count'} onClick={take}>{shot ? '다시 찍기' : '사진 찍기'}</button>
        <button className={`btn ${shot ? 'main' : 'quiet'}`} onClick={onBack}>처음 화면으로</button>
      </nav>
    </main>
  );
}
