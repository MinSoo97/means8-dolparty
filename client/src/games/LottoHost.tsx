import { useEffect, useRef, useState } from 'react';
import { LOTTO_LINES, type LottoView } from '../../../shared/games.ts';
import { babyLaugh, sfx } from '../lib/audio';
import { BabyDoll, GameTop, josa, type HostKit } from './common';
import { GAMES } from './prepare';
import { Bunting, Confetti } from './Stage';

const TITLE = GAMES.find((g) => g.kind === 'lotto')!.title;
/** 던진 공이 날아가는 시간. 이 뒤에 번호 한 줄이 나온다 */
const FLIGHT = 1300;

/** 실제 로또 공 색: 1~10 노랑, 11~20 파랑, 21~30 빨강, 31~40 회색, 41~45 초록 */
export function ballColor(n: number): string {
  return n <= 10 ? '#fbc400' : n <= 20 ? '#69c8f2' : n <= 30 ? '#ff7272' : n <= 40 ? '#aaaaaa' : '#b0d840';
}

export function LottoBall({ n, i = 0 }: { n: number | null; i?: number }) {
  return n === null
    ? <span className="lball empty">?</span>
    : <span className="lball" style={{ background: ballColor(n), animationDelay: `${i * 0.14}s` }}>{n}</span>;
}

/** 공 장난감: 색동 비치볼 */
function ToyBall() {
  const c = ['#e0365c', '#ffcb3d', '#2fa893', '#6fa8e6', '#ffffff', '#b79be6'];
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden="true">
      {c.map((col, i) => {
        const a = (i / 6) * Math.PI * 2, b = ((i + 1) / 6) * Math.PI * 2;
        return <path key={i} d={`M0 0 L${Math.cos(a) * 46} ${Math.sin(a) * 46} A46 46 0 0 1 ${Math.cos(b) * 46} ${Math.sin(b) * 46}Z`} fill={col} />;
      })}
      <circle r="46" fill="none" stroke="#fff" strokeWidth="5" />
      <circle r="9" fill="#fff" />
      <ellipse cx="-16" cy="-20" rx="10" ry="6" fill="#fff" opacity=".55" />
    </svg>
  );
}

export function LottoHost({ v, k }: { v: LottoView; k: HostKit }) {
  const [visible, setVisible] = useState(0);
  const [throwing, setThrowing] = useState(false);
  const seen = useRef(0);
  useEffect(() => {
    if (v.lines.length <= seen.current) return;
    seen.current = v.lines.length;
    setThrowing(true);
    sfx('pop');
    const t = setTimeout(() => {
      setThrowing(false);
      setVisible(v.lines.length);
      sfx('ding');
      if (v.lines.length === LOTTO_LINES) babyLaugh(k.settings.voiceLaugh);
    }, FLIGHT);
    return () => clearTimeout(t);
  }, [v.lines.length]);

  const done = v.step === 'done' && visible === LOTTO_LINES;
  return (
    <main className="game-scene lotto">
      <Bunting />
      <GameTop title={TITLE}><p>여기까지 와 주셔서 고마워요. 행운이 함께하길!</p></GameTop>
      <div className="lotto-body">
        <div className={`lotto-play ${throwing ? 'throwing' : ''} ${done ? 'happy' : ''}`}>
          <div className="lotto-baby"><BabyDoll k={k} pose={throwing || done ? 'up' : 'stand'} /></div>
          {!done && <div className={`toy ${throwing ? 'fly' : v.step === 'ready' ? 'rest' : 'roll'}`} key={throwing ? `fly${v.lines.length}` : 'roll'}><ToyBall /></div>}
        </div>
        <ol className="lotto-lines">
          {Array.from({ length: LOTTO_LINES }, (_, i) => {
            const line = i < visible ? v.lines[i]! : null;
            return (
              <li key={i} className={line ? 'on' : ''}>
                <b>{String.fromCharCode(65 + i)}</b>
                {(line ?? Array<number | null>(6).fill(null)).map((n, j) => <LottoBall key={`${i}-${j}-${n}`} n={n} i={j} />)}
              </li>
            );
          })}
        </ol>
      </div>
      {v.step === 'ready' && (
        <section className="intro">
          <h1>{josa(k.baby, '이가')} 공을 던져요!</h1>
          <p>공을 던질 때마다 행운의 번호가 한 줄씩 나와요. 폰에도 똑같이 저장돼요.</p>
          <button className="btn main" onClick={() => k.send({ t: 'go' })}>공 던지기</button>
        </section>
      )}
      {done && (
        <>
          <Confetti />
          <footer className="game-bar center lotto-end">
            <p>당첨되면 {k.baby}에게 꼭 알려 주세요! <small>재미로 뽑은 번호예요</small></p>
            <button className="btn quiet" onClick={k.onAgain}>새 번호 뽑기</button>
            <button className="btn main" onClick={k.onHome}>처음 화면으로</button>
          </footer>
        </>
      )}
    </main>
  );
}
