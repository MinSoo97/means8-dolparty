import { useEffect, useRef, useState } from 'react';
import type { Message } from '../../../shared/extras.ts';
import { MSG_PER_PERSON } from '../../../shared/extras.ts';
import { sfx } from '../lib/audio';
import { downloadBlob, makeWallImages } from '../lib/wallImage';
import { Bunting } from './Stage';
import { josa } from './common';

interface Flying { key: number; m: Message; x: number; color: number; dur: number; big: boolean }
const MAX_FLYING = 8;
/** 풍선이 겹치지 않게 세로 줄(자리) 네 개를 돌아가며 쓴다 */
const LANES = [3, 27, 51, 75];

/** 축하 메시지 화면: 하객 폰에서 보낸 메시지가 풍선처럼 떠오른다 */
export function WallHost({ messages, baby, title, background, onHide, onBack }: {
  messages: Message[]; baby: string; title: string; background: string;
  onHide: (id: string, hidden: boolean) => void; onBack: () => void;
}) {
  const shown = messages.filter((m) => !m.hidden);
  const [flying, setFlying] = useState<Flying[]>([]);
  const now = useRef(flying);
  now.current = flying;
  const [manage, setManage] = useState(false);
  const [busy, setBusy] = useState('');
  const seen = useRef(new Set(messages.map((m) => m.id)));
  const turn = useRef(0);
  const key = useRef(0);
  const laneAt = useRef(LANES.map(() => 0));
  /** 새로 온 메시지는 차례를 기다렸다가 크게 띄운다(한꺼번에 와도 겹치지 않게) */
  const queue = useRef<Message[]>([]);
  const list = useRef(shown);
  list.current = shown;

  // 처음 들어올 때는 이미 있던 메시지를 순서대로, 새 메시지는 바로 크게 띄운다
  useEffect(() => {
    const fresh = shown.filter((m) => !seen.current.has(m.id));
    if (!fresh.length) return;
    for (const m of fresh) seen.current.add(m.id);
    queue.current.push(...fresh);
  }, [messages]);

  useEffect(() => {
    const t = setInterval(() => {
      const l = list.current;
      const next = queue.current.shift();
      if (next) {
        if (!l.some((m) => m.id === next.id)) return; // 그새 숨긴 메시지
        sfx('pop');
        const b = launch(next, true);
        return setFlying((f) => f.concat(b).slice(-MAX_FLYING - 2));
      }
      if (!l.length || now.current.length >= MAX_FLYING) return;
      const m = l[turn.current++ % l.length]!;
      if (now.current.some((x) => x.m.id === m.id)) return;
      const b = launch(m, false);
      setFlying((f) => f.concat(b));
    }, 2300);
    return () => clearInterval(t);
  }, []);

  function launch(m: Message, big: boolean): Flying {
    const k = ++key.current;
    // 가장 오래전에 쓴 자리에 띄운다
    const lane = laneAt.current.indexOf(Math.min(...laneAt.current));
    laneAt.current[lane] = performance.now();
    return { key: k, m, x: LANES[lane]! + ((k * 7) % 5), color: (k % 6) + 1, dur: 17 + (k % 3) * 1.5, big };
  }

  const saveImage = async () => {
    setBusy('이미지를 만드는 중');
    try {
      const date = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
      const blobs = await makeWallImages(`${baby}에게 보내는 축하 메시지`, `${title} · ${shown.length}개의 마음`, shown.map(({ name, text }) => ({ name, text })));
      blobs.forEach((b, i) => setTimeout(() => downloadBlob(b, `${baby}_축하메시지_${date}${blobs.length > 1 ? `_${i + 1}` : ''}.png`), i * 400));
    } finally { setBusy(''); }
  };
  const saveText = () => {
    const body = shown.map((m) => `${m.name}\n${m.text}\n`).join('\n');
    downloadBlob(new Blob([`${title}\n${baby}에게 보내는 축하 메시지 (${shown.length}개)\n\n${body}`], { type: 'text/plain;charset=utf-8' }), `${baby}_축하메시지.txt`);
  };

  return (
    <main className="wall" style={background ? { backgroundImage: `url(${background})` } : undefined}>
      <Bunting />
      <header className="wall-top">
        <h1 data-remote-title>{josa(baby, '이가')} 받은 축하 메시지</h1>
        <p>폰 화면에서 메시지를 남겨 주세요 · 한 사람 {MSG_PER_PERSON}개까지 · 지금 <b>{shown.length}</b>개</p>
      </header>
      <div className="wall-sky" aria-live="polite">
        {flying.map((f) => (
          <div key={f.key} className={`balloon ${f.big ? 'big' : ''}`}
            style={{ left: `${f.x}%`, animationDuration: `${f.dur}s`, '--bc': `var(--c${f.color})` } as React.CSSProperties}
            onAnimationEnd={(e) => { if (e.target === e.currentTarget) setFlying((x) => x.filter((y) => y.key !== f.key)); }}>
            <div className="balloon-card"><p>{f.m.text}</p><b>{f.m.name}</b></div>
          </div>
        ))}
        {!shown.length && <p className="wall-empty">첫 번째 축하 메시지를 기다리고 있어요</p>}
      </div>
      <nav className="wall-tools" data-remote-group="마무리">
        <button className="btn quiet" disabled={!shown.length || !!busy} onClick={() => void saveImage()}>{busy || '이미지로 저장'}</button>
        <button className="btn quiet" disabled={!shown.length} onClick={saveText}>글로 저장</button>
        <button className="btn quiet" data-remote="off" onClick={() => setManage(!manage)}>메시지 관리{messages.length > shown.length ? ` (숨김 ${messages.length - shown.length})` : ''}</button>
        <button className="btn main" onClick={onBack}>처음 화면으로</button>
      </nav>
      {manage && (
        <aside className="wall-manage" data-remote="off" aria-label="메시지 관리">
          <header><b>메시지 {messages.length}개</b><button className="link" onClick={() => setManage(false)}>닫기</button></header>
          <p>숨긴 메시지는 큰 화면과 저장하는 이미지에서 빠져요.</p>
          <ol>
            {[...messages].reverse().map((m) => (
              <li key={m.id} className={m.hidden ? 'off' : ''}>
                <div><b>{m.name}</b><span>{m.text}</span></div>
                <button className="link" onClick={() => onHide(m.id, !m.hidden)}>{m.hidden ? '다시 보이기' : '숨기기'}</button>
              </li>
            ))}
            {!messages.length && <li className="none">아직 메시지가 없어요.</li>}
          </ol>
        </aside>
      )}
    </main>
  );
}
