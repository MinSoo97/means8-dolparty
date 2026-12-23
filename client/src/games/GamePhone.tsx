import { phoneImg } from '../lib/image';
import { useEffect, useState } from 'react';
import type { GameMe, LottoView, PickMe, PlayerMsg, RattleMe, SurvivalMe } from '../../../shared/games.ts';
import { LOTTO_LINES } from '../../../shared/games.ts';
import { LottoBall } from './LottoHost';
import { makeTicket } from '../lib/ticket';
import { RATTLE_ACTS } from '../../../shared/games.ts';
import { josa } from './common';
import { ItemArt } from './PickHost';
import { ACT_ICONS } from './RattleHost';

interface P { baby: string; send: (m: PlayerMsg) => void }

export function GamePhone({ v, baby, send, party }: P & { v: GameMe; party?: { eventName: string; photo: string } }) {
  if (v.step === 'watch') return <Wait title="이번 게임은 구경해요" text="다음 게임부터 함께할 수 있어요. 큰 화면을 봐 주세요." />;
  if (v.kind === 'pick') return <PickPhone v={v as PickMe} baby={baby} send={send} />;
  if (v.kind === 'rattle') return <RattlePhone v={v as RattleMe} baby={baby} send={send} />;
  if (v.kind === 'lotto') return <LottoPhone v={v as LottoView} baby={baby} party={party} />;
  return <SurvivalPhone v={v as SurvivalMe} baby={baby} send={send} />;
}

function Wait({ title, text, big }: { title: string; text?: string; big?: string }) {
  return <div className="phone-wait">{big && <p className="big-rank">{big}</p>}<h1>{title}</h1>{text && <p>{text}</p>}</div>;
}

const tap = () => navigator.vibrate?.(12);

function PickPhone({ v, baby, send }: P & { v: PickMe }) {
  const mine = v.items.find((i) => i.id === v.mine);
  const chosen = v.items.find((i) => i.id === v.chosen);
  const [reveal, setReveal] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const locked = !!v.mine;
  const picked = v.items.find((i) => i.id === (v.mine ?? draft));
  useEffect(() => {
    if (v.step !== 'grab') return setReveal(false);
    // 큰 화면에서 아기가 잡을 때쯤 알려 준다
    const t = setTimeout(() => setReveal(true), 5000);
    return () => clearTimeout(t);
  }, [v.step, v.chosen]);

  if (v.step === 'vote') {
    return (
      <div className="game-phone">
        <h1>{josa(baby, '이가')} 무엇을 잡을까요?</h1>
        <p className="hint">{mine ? `${josa(mine.name, '을를')} 제출했어요. 마감까지 기다려 주세요.` : picked ? `${josa(picked.name, '을를')} 골랐어요. 제출하면 바꿀 수 없어요.` : '하나를 고르고 제출해 주세요.'}</p>
        <ul className={`pick-grid ${locked ? 'locked' : ''}`}>
          {v.items.map((it) => (
            <li key={it.id}>
              <button className={it.id === picked?.id ? 'on' : ''} aria-pressed={it.id === picked?.id} disabled={locked} onClick={() => { tap(); setDraft(it.id); }}>
                <ItemArt item={it} phone /><b>{it.name}</b>{it.meaning && <span>{it.meaning}</span>}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn main submit-btn" disabled={!draft || locked} onClick={() => { if (draft) { tap(); send({ t: 'vote', id: draft }); } }}>{locked ? '제출했어요' : '제출하기'}</button>
      </div>
    );
  }
  if (v.step === 'cheer' || !reveal) {
    return (
      <div className="phone-wait">
        <h1>{josa(baby, '이가')} 어떤걸 고를지 응원해 주세요!</h1>
        {mine
          ? <>
              <div className="my-pick"><ItemArt item={mine} phone /><b>내 선택: {mine.name}</b></div>
              <button className="btn main cheer-btn" onClick={() => { tap(); send({ t: 'act', kind: 0 }); }}>응원하기</button>
            </>
          : <p>이번에는 고르지 않았어요. 함께 구경해요.</p>}
        {v.step === 'grab' && <p className="hint">{josa(baby, '이가')} 고르는 중이에요...</p>}
      </div>
    );
  }
  const right = !!mine && mine.id === chosen?.id;
  return <Wait big={right ? '정답!' : '아쉬워요'} title={`${josa(baby, '은는')} ${josa(chosen?.name ?? '', '을를')} 잡았어요`}
    text={right ? '맞혔어요! 큰 화면에 이름이 나와요.' : mine ? `나는 ${josa(mine.name, '을를')} 골랐어요.` : undefined} />;
}

function RattlePhone({ v, baby, send }: P & { v: RattleMe }) {
  useEffect(() => { if (v.near) navigator.vibrate?.([60, 40, 60]); }, [v.near]);
  if (v.step === 'ready') return <Wait title="곧 시작해요" text={`버튼을 눌러 재롱을 부리면 큰 화면의 내 캐릭터가 움직여요. ${josa(baby, '이가')} 나를 보러 오게 만들어요!`} />;
  if (v.step === 'done') {
    return v.winner
      ? <Wait big="당첨!" title={`${josa(baby, '이가')} 나를 골랐어요!`} text="큰 화면 앞으로 나와 주세요." />
      : <Wait title={`${josa(baby, '은는')} ${v.winnerName}님을 골랐어요`} text="다음 게임도 함께해요!" />;
  }
  return (
    <div className={`rattle-pad ${v.near ? 'near' : ''}`}>
      <p className="rattle-top">{v.near ? `${josa(baby, '이가')} 나를 보고 있어요! 더 열심히!` : `${josa(baby, '은는')} 누구에게 갈까요?`}</p>
      <div className="rattle-keys">
        {RATTLE_ACTS.map((label, i) => (
          <button key={label} onPointerDown={(e) => { e.preventDefault(); tap(); send({ t: 'act', kind: i }); }}
            onKeyDown={(e) => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) send({ t: 'act', kind: i }); }}>
            <span aria-hidden="true">{ACT_ICONS[i]}</span>{label}
          </button>
        ))}
      </div>
    </div>
  );
}

function LottoPhone({ v, baby, party }: { v: LottoView; baby: string; party?: { eventName: string; photo: string } }) {
  const [img, setImg] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => () => { if (img) URL.revokeObjectURL(img); }, [img]);
  const save = async () => {
    setErr('');
    try {
      const blob = await makeTicket({ eventName: party?.eventName ?? '', baby, photo: party?.photo ?? '', lines: v.lines });
      const file = new File([blob], `${baby}_행운의번호.png`, { type: 'image/png' });
      // 폰이 지원하면 공유 창(사진 저장)을 바로 연다
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
      }
      setImg(URL.createObjectURL(blob));
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="game-phone lotto-phone">
      <h1>{baby}의 행운의 번호</h1>
      <p className="hint">{v.step === 'ready' ? `곧 ${josa(baby, '이가')} 공을 던져요.` : v.step === 'done' ? '이미지로 저장해 두고 집에 가는 길에 꼭 사 보세요!' : `${josa(baby, '이가')} 공을 던지고 있어요!`}</p>
      <ol className="lotto-lines">
        {Array.from({ length: LOTTO_LINES }, (_, i) => {
          const line = v.lines[i] ?? null;
          return (
            <li key={i} className={line ? 'on' : ''}>
              <b>{String.fromCharCode(65 + i)}</b>
              {(line ?? Array<number | null>(6).fill(null)).map((n, j) => <LottoBall key={`${i}-${j}-${n}`} n={n} i={j} />)}
            </li>
          );
        })}
      </ol>
      {v.step === 'done' && <button className="btn main" onClick={() => void save()}>행운의 번호 이미지 저장하기</button>}
      {err && <p className="notice bad">{err}</p>}
      <p className="hint">재미로 뽑은 번호예요.</p>
      {img && (
        <div className="ticket-view" role="dialog" aria-label="행운의 번호 이미지">
          <img src={img} alt={`${baby}의 행운의 번호`} />
          <p>이미지를 길게 눌러 사진첩에 저장하세요</p>
          <div className="row">
            <a className="btn quiet" href={img} download={`${baby}_행운의번호.png`}>파일로 받기</a>
            <button className="btn main" onClick={() => setImg('')}>닫기</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SurvivalPhone({ v, baby, send }: P & { v: SurvivalMe }) {
  const months = v.kind === 'months';
  const [draft, setDraft] = useState('');
  const [sent, setSent] = useState(false);
  useEffect(() => { setDraft(v.mine ?? ''); setSent(!!v.mine); }, [v.q?.no, v.step]);

  if (v.step === 'ready') return <Wait title={months ? `${josa(baby, '이가')} 몇 개월 때일까요?` : `${baby} 퀴즈를 시작해요`} text="곧 문제가 나와요. 틀리면 탈락, 끝까지 남으면 우승이에요!" />;
  if (v.step === 'done') {
    return v.winner
      ? <Wait big="우승!" title={v.winnerNames.length > 1 ? `공동 우승이에요! (${v.winnerNames.length}명)` : '끝까지 다 맞혔어요!'} text="큰 화면 앞으로 나와 주세요." />
      : <Wait title={`${v.winnerNames.slice(0, 3).join(', ')}${v.winnerNames.length > 3 ? ` 외 ${v.winnerNames.length - 3}명` : ''}님 우승!`} text="함께해 주셔서 고마워요." />;
  }
  if (v.step === 'pickOne') return <Wait title="사회자가 우승자를 고르고 있어요" text={v.alive ? '내가 뽑힐까요?' : undefined} />;
  if (v.step === 'reveal') {
    return v.outcome
      ? <Wait big={v.outcome === 'right' ? '정답!' : '땡!'} title={`정답은 ${v.label}`}
          text={v.outcome === 'right' ? `${v.aliveCount}명이 남았어요. 다음 문제도 맞혀요!` : v.alive ? '모두 틀렸어요. 사회자가 정할 때까지 기다려 주세요.' : '탈락했어요. 함께 구경해요!'} />
      : <Wait title={`정답은 ${v.label}`} text={`${v.aliveCount}명이 남았어요.`} />;
  }
  const q = v.q!;
  if (!v.alive) {
    return (
      <div className="game-phone">
        <p className="q-small">{q.no}번째 {months ? '사진' : '문제'} · 탈락해서 구경 중</p>
        {months ? <img className="phone-photo" src={phoneImg(q.img)} alt="" /> : <h1>{q.text}</h1>}
      </div>
    );
  }
  const submit = (value: string) => { if (sent) return; tap(); setDraft(value); setSent(true); send({ t: 'answer', value }); };
  const choose = (value: string) => { if (!sent) { tap(); setDraft(value); } };
  const submitBtn = (ok: boolean) => <button className="btn main submit-btn" disabled={!ok || sent} onClick={() => submit(draft.trim())}>{sent ? '제출했어요' : '제출하기'}</button>;
  return (
    <div className="game-phone">
      <p className="q-small">{q.no} / {q.total} · 남은 사람 {v.aliveCount}명</p>
      {months && <img className="phone-photo" src={phoneImg(q.img)} alt={`${baby} 사진`} />}
      {!months && q.img && <img className="phone-photo" src={phoneImg(q.img)} alt="" />}
      <h1>{months ? '몇 개월 때일까요?' : q.text}</h1>
      {q.mode === 'choice' && (
        <ol className={`phone-options ${q.options.some((o) => o.img) ? 'pics' : ''}`}>
          {q.options.map((o, i) => (
            <li key={i}><button className={draft === String(i) ? 'on' : ''} aria-pressed={draft === String(i)} disabled={sent} onClick={() => choose(String(i))}>
              <b>{i + 1}</b>{o.img && <img src={phoneImg(o.img)} alt="" />}{o.text ? <span>{o.text}</span> : o.sound && <span>{i + 1}번 소리</span>}
            </button></li>
          ))}
        </ol>
      )}
      {q.mode === 'choice' && submitBtn(!!draft)}
      {q.mode === 'month' && (
        <>
          <div className="month-keys">
            {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((m) => (
              <button key={m} className={draft === m ? 'on' : ''} aria-pressed={draft === m} disabled={sent} onClick={() => choose(m)}>{m}개월</button>
            ))}
          </div>
          {submitBtn(!!draft)}
        </>
      )}
      {q.mode === 'text' && (
        <form className="text-answer" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) submit(draft.trim()); }}>
          <input value={draft} maxLength={30} aria-label="정답" placeholder="정답을 적어 주세요" readOnly={sent} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn main submit-btn" disabled={!draft.trim() || sent}>{sent ? '제출했어요' : '제출하기'}</button>
        </form>
      )}
      <p className="hint">{sent ? '제출했어요. 정답 공개를 기다려 주세요.' : '제출하면 바꿀 수 없어요.'}</p>
    </div>
  );
}
