import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { RemoteButton, RemoteView } from '../../../shared/extras.ts';

type State = 'connecting' | 'bad' | 'wait' | 'live';
const GROUP_ORDER = ['', '게임', '마무리', '도구'];

/** 사회자 폰 리모컨. 사회자 화면에 지금 보이는 버튼이 그대로 나온다 */
export default function Remote() {
  const key = new URLSearchParams(location.hash.slice(1)).get('k') ?? '';
  const [state, setState] = useState<State>('connecting');
  const [view, setView] = useState<RemoteView | null>(null);
  const [offline, setOffline] = useState(false);
  const [pressed, setPressed] = useState(0);
  const sock = useRef<Socket | null>(null);

  useEffect(() => {
    const s = io();
    sock.current = s;
    s.on('connect', () => {
      setOffline(false);
      s.emit('remote:join', key, (r: { ok: boolean; host: boolean; view: RemoteView | null }) => {
        if (!r.ok) return setState('bad');
        setState(r.host ? 'live' : 'wait');
        setView(r.view);
      });
    });
    s.on('disconnect', () => setOffline(true));
    s.on('remote:host', (on: boolean) => { setState(on ? 'live' : 'wait'); if (!on) setView(null); });
    s.on('remote:view', (v: RemoteView | null) => setView(v));
    return () => { s.disconnect(); };
  }, [key]);

  // 진행하는 동안 폰 화면이 꺼지지 않게
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
      void nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => {}); };
  }, []);

  const press = (b: RemoteButton) => {
    navigator.vibrate?.(15);
    setPressed(b.id);
    setTimeout(() => setPressed((p) => (p === b.id ? 0 : p)), 400);
    sock.current?.emit('remote:press', b.id);
  };

  if (!key || state === 'bad') {
    return <main className="remote"><div className="remote-empty"><h1>리모컨 주소가 맞지 않아요</h1><p>꾸미기(/setting) 화면의 리모컨 QR코드를 다시 찍어 주세요.</p></div></main>;
  }

  const buttons = view?.buttons ?? [];
  const mains = buttons.filter((b) => b.main);
  const groups = GROUP_ORDER.concat([...new Set(buttons.map((b) => b.group))].filter((g) => !GROUP_ORDER.includes(g)))
    .map((g) => ({ g, list: buttons.filter((b) => !b.main && b.group === g) }))
    .filter((x) => x.list.length);

  return (
    <main className="remote">
      <header className="remote-top">
        <b>리모컨</b>
        <span className={`remote-dot ${state === 'live' && !offline ? 'on' : ''}`}>
          {offline ? '다시 연결하는 중' : state === 'live' ? '사회자 화면과 연결됨' : state === 'wait' ? '사회자 화면을 기다리는 중' : '연결하는 중'}
        </span>
      </header>
      {state === 'live' && view
        ? <>
            {view.title && <h1 className="remote-title">{view.title}</h1>}
            {mains.length > 0 && (
              <div className="remote-main">
                {mains.map((b) => <button key={b.id} className={`btn main ${pressed === b.id ? 'hit' : ''}`} onClick={() => press(b)}>{b.label}</button>)}
              </div>
            )}
            {groups.map(({ g, list }) => (
              <section key={g || 'etc'} className="remote-group">
                {g && <h2>{g}</h2>}
                <div className="remote-grid">
                  {list.map((b) => <button key={b.id} className={pressed === b.id ? 'hit' : ''} onClick={() => press(b)}>{b.label}</button>)}
                </div>
              </section>
            ))}
            {!buttons.length && <p className="remote-hint">지금은 누를 버튼이 없어요. 큰 화면을 봐 주세요.</p>}
          </>
        : <div className="remote-empty">
            <h1>{state === 'wait' ? '사회자 화면을 기다리고 있어요' : '연결하는 중'}</h1>
            <p>같은 PC에서 메인 화면을 열면 여기에 버튼이 나와요. 이 화면은 켜 둔 채로 두면 돼요.</p>
          </div>}
      <p className="remote-hint">소리가 나려면 잔치 시작 전에 사회자 PC 화면을 한 번 눌러 두세요.</p>
    </main>
  );
}
