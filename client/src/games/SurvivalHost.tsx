import { useEffect, useRef, useState } from 'react';
import type { SurvivalHost as View } from '../../../shared/games.ts';
import { playClip, sfx } from '../lib/audio';
import { Face, Faces, GameTop, josa, Winners, type HostKit } from './common';
import { GAMES, quizSound } from './prepare';
import { Bunting } from './Stage';

export function SurvivalHost({ v, k }: { v: View; k: HostKit }) {
  const title = GAMES.find((g) => g.kind === v.kind)!.title;
  const months = v.kind === 'months';
  const total = v.total;
  const prize = months ? k.settings.months.prize : k.settings.quiz.prize;

  useEffect(() => {
    if (v.step !== 'reveal') return;
    sfx(v.reveal?.allOut ? 'buzz' : 'ding');
  }, [v.step, v.q?.no]);

  if (v.step === 'done') {
    return (
      <main className="game-scene">
        <Bunting />
        <Winners k={k} ids={v.winners} prize={prize}
          title={v.winners.length > 1 ? `공동 우승 ${v.winners.length}명!` : `우승은 ${v.winners.map((w) => k.info.get(w)?.name ?? '').join('')}님!`} />
      </main>
    );
  }

  if (v.step === 'ready') {
    return (
      <main className="game-scene survival-ready">
        <Bunting />
        <GameTop title={title}><p>{v.alive.length}명 참가 · {months ? `사진 ${total}장` : `문제 ${total}개`}</p></GameTop>
        {months
          ? <Film imgs={v.film} />
          : <ol className="rules"><li>폰에 문제가 나오면 답을 보내요</li><li>틀리면 탈락이에요</li><li>마지막까지 남은 사람이 우승!</li></ol>}
        {months && <p className="rules-line">사진 속 {josa(k.baby, '이가')} 몇 개월 때인지 맞혀요. 틀리면 탈락!</p>}
        <footer className="game-bar center">
          <button className="btn main big" onClick={() => k.send({ t: 'next' })}>{months ? '첫 사진 보기' : '첫 문제'}</button>
        </footer>
      </main>
    );
  }

  const q = v.q!;
  const r = v.step === 'reveal' ? v.reveal : null;
  const answered = v.answered.length;

  return (
    <main className={`game-scene survival ${months ? 'months' : 'quiz'} ${r ? 'revealed' : ''}`}>
      <Bunting />
      <header className="q-top">
        <span className="q-no">{q.no} / {q.total}</span>
        <span>남은 사람 <b>{r && !r.allOut ? r.right.length : v.alive.length}</b>명</span>
      </header>

      {months
        ? <div className="month-photo" key={q.no}>
            <img src={q.img} alt="" />
            {r ? <p className="stamp">{r.label}</p> : <p className="month-ask">몇 개월 때일까요?</p>}
          </div>
        : <section className="question">
            {q.img && <img className="q-img" src={q.img} alt="" />}
            <h1>{q.text}</h1>
            {q.mode === 'choice'
              ? <ol className={`q-options n${q.options.length} ${q.options.some((o) => o.img) ? 'pics' : ''}`}>
                  {q.options.map((o, i) => (
                    <li key={i} className={r ? (i === r.correct ? 'right' : 'wrong') : ''}>
                      <b className="q-num">{i + 1}</b>
                      {o.img && <img src={o.img} alt="" />}
                      {o.text && <span>{o.text}</span>}
                      {o.sound && <SoundButton k={k} no={q.no} i={i} />}
                      {r && <em>{r.counts[i]}명</em>}
                    </li>
                  ))}
                </ol>
              : r && <p className="stamp">정답 {r.label}</p>}
            {q.mode === 'choice' && q.options.some((o) => o.sound) && !r && <PlayAll k={k} no={q.no} n={q.options.length} />}
          </section>}

      {!r && (
        <footer className="game-bar">
          <div className="answered">
            <Faces k={k} ids={v.answered} max={24} className="mini" />
            <p>{answered} / {v.alive.length}명 답했어요{answered === v.alive.length && v.alive.length > 0 ? '. 모두 보냈어요!' : ''}</p>
          </div>
          <button className="btn main" onClick={() => k.send({ t: 'reveal' })}>정답 공개</button>
        </footer>
      )}

      {r && v.step === 'reveal' && (
        <footer className="reveal-panel">
          {r.allOut
            ? <>
                <h2>모두 틀렸어요!</h2>
                <div className="row">
                  <button className="btn main" onClick={() => k.send({ t: 'revive' })}>
                    직전 생존자 {v.alive.length}명으로 {q.no < q.total ? '다음 문제' : '이어서'}
                  </button>
                  <button className="btn quiet" onClick={() => k.send({ t: 'restart' })}>모두 다시 처음부터</button>
                </div>
              </>
            : <>
                <div className="reveal-sides">
                  <div><h2>정답 {r.right.length}명</h2><Faces k={k} ids={r.right} max={18} className="mini" /></div>
                  {r.out.length > 0 && <div className="out"><h2>탈락 {r.out.length}명</h2><Faces k={k} ids={r.out} max={18} className="mini" /></div>}
                </div>
                <button className="btn main" onClick={() => k.send({ t: 'next' })}>
                  {v.next === 'next' ? (months ? '다음 사진' : '다음 문제') : v.next === 'winner' ? '우승자 발표' : v.next === 'cowinners' ? '공동 우승 발표' : '우승자 고르기'}
                </button>
              </>}
        </footer>
      )}

      {v.step === 'pickOne' && (
        <div className="overlay">
          <section className="pick-one">
            <h1>마지막까지 {v.alive.length}명이 남았어요</h1>
            <p>우승자를 한 명 눌러 주세요</p>
            <ul>{v.alive.map((id) => <li key={id}><button onClick={() => k.send({ t: 'pick', id })}><Face k={k} id={id} /></button></li>)}</ul>
          </section>
        </div>
      )}
    </main>
  );
}

function SoundButton({ k, no, i }: { k: HostKit; no: number; i: number }) {
  const blob = quizSound(k.settings, no, i);
  if (!blob) return <span className="hint">소리 없음</span>;
  return <button className="chip" onClick={() => playClip(blob)}>▶ 듣기</button>;
}

function PlayAll({ k, no, n }: { k: HostKit; no: number; n: number }) {
  const [on, setOn] = useState(-1);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const run = async () => {
    stop.current = false;
    for (let i = 0; i < n && !stop.current; i++) {
      const b = quizSound(k.settings, no, i);
      if (!b) continue;
      setOn(i);
      await new Promise<void>((done) => {
        const url = URL.createObjectURL(b);
        const a = new Audio(url);
        const end = () => { URL.revokeObjectURL(url); setTimeout(done, 700); };
        a.onended = end;
        a.onerror = end;
        void a.play().catch(end);
      });
    }
    setOn(-1);
  };
  return <button className="btn quiet play-all" onClick={() => void run()} disabled={on >= 0}>{on >= 0 ? `${on + 1}번 듣는 중` : '1번부터 차례로 듣기'}</button>;
}

/** 사진들이 필름처럼 흘러간다 */
function Film({ imgs }: { imgs: string[] }) {
  const row = [...imgs, ...imgs];
  return (
    <div className="film" aria-hidden="true">
      <div className="film-roll" style={{ animationDuration: `${Math.max(16, imgs.length * 4)}s` }}>
        {row.map((src, i) => <div key={i} className="frame" style={{ rotate: `${((i * 7) % 5) - 2}deg` }}><img src={src} alt="" /></div>)}
      </div>
    </div>
  );
}
