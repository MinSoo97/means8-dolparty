import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { OUTFIT_COUNT, type Foot, type JoinPayload, type JoinResult, type MyRace, type PartyProfile, type Phase, type RankRow } from '../../../shared/types.ts';
import type { GameMe, PlayerMsg } from '../../../shared/games.ts';
import { Doll } from '../components/Doll';
import { GameCall } from '../games/GameCall';
import { GamePhone } from '../games/GamePhone';
import type { MenuKind } from '../games/prepare';
import { FacePicker } from '../components/FacePicker';
import { MessageBox, PhotoCard } from '../components/PhoneExtras';
import type { MyMessage, Screen } from '../../../shared/extras.ts';
import { useCartoon, type Cartoon } from '../lib/cartoon';
import type { FaceWork } from '../lib/face';
import { OUTFITS } from '../lib/look';
import { applyTheme, nick } from '../lib/settings';

const SAVE = 'dol-party-me';
type Saved = JoinPayload;

function readSaved(code: string): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null') as Saved | null;
    return s && s.code === code ? s : null;
  } catch { return null; }
}
function writeSaved(s: Saved | null): void {
  try { s ? localStorage.setItem(SAVE, JSON.stringify(s)) : localStorage.removeItem(SAVE); } catch { /* 저장이 막힌 브라우저 */ }
}

export default function Join({ code }: { code: string }) {
  const [party, setParty] = useState<PartyProfile | null | undefined>(undefined);
  const [me, setMe] = useState<Saved | null>(() => readSaved(code));
  const [joined, setJoined] = useState(false);
  const [phase, setPhase] = useState<Phase>('lobby');
  const [mine, setMine] = useState<MyRace | null>(null);
  const [result, setResult] = useState<(RankRow & { total: number }) | null>(null);
  const [game, setGame] = useState<GameMe | null>(null);
  const [calling, setCalling] = useState<MenuKind | null>(null);
  const [gone, setGone] = useState('');
  const [offline, setOffline] = useState(false);
  const [screen, setScreen] = useState<Screen>('');
  const [photo, setPhoto] = useState('');
  const [myMsgs, setMyMsgs] = useState<MyMessage[]>([]);
  const sock = useRef<Socket | null>(null);
  const meRef = useRef(me);
  meRef.current = me;
  const joinedRef = useRef(joined);
  joinedRef.current = joined;
  // 먼저 입장했어도 AI 그림이 완성되면 큰 화면의 얼굴까지 바꾼다
  const cartoon = useCartoon(code, (head) => {
    if (!joinedRef.current || !meRef.current) return;
    const next = { ...meRef.current, head };
    sock.current?.emit('player:join', next, (r: JoinResult) => {
      if (!r.ok) return;
      writeSaved(next);
      setMe(next);
    });
  });

  useEffect(() => {
    if (!code) return;
    const s = io();
    sock.current = s;
    s.on('connect', () => {
      setOffline(false);
      s.emit('party:peek', code, setParty);
      // 끊겼다 돌아오면 저장해 둔 정보로 자동 재입장
      if (meRef.current) s.emit('player:join', meRef.current, (r: JoinResult) => {
        if (r.ok) { setJoined(true); setPhase(r.phase); } else { setJoined(false); }
      });
    });
    s.on('disconnect', () => setOffline(true));
    s.on('profile', setParty);
    s.on('phase', (p: Phase) => {
      setPhase(p);
      if (p === 'intro' || p === 'lobby') { setMine(null); setResult(null); }
      if (p !== 'game') setGame(null);
    });
    s.on('race:mine', setMine);
    s.on('game:me', setGame);
    s.on('call', (k: MenuKind) => setCalling(k));
    s.on('race:result', setResult);
    s.on('screen', setScreen);
    s.on('photo', setPhoto);
    s.on('mymsgs', setMyMsgs);
    s.on('kicked', () => { writeSaved(null); setMe(null); setJoined(false); });
    s.on('replaced', () => { setGone('다른 폰에서 같은 이름으로 입장했어요.'); s.disconnect(); });
    s.on('closed', () => { setGone('잔치가 끝났어요. 함께해 주셔서 고마워요!'); s.disconnect(); });
    return () => { s.disconnect(); };
  }, [code]);

  useEffect(() => { if (party) applyTheme(party.theme); }, [party]);
  if (!code) return <EnterCode />;
  if (gone) return <Center title={gone} />;
  if (party === undefined) return <Center title="잔치에 들어가는 중" />;
  if (party === null) return <Center title="잔치를 찾을 수 없어요" text="화면에 있는 QR코드를 다시 찍어 주세요." />;

  const baby = nick(party.babyName);
  if (!joined || !me) {
    return <Entry party={party} code={code} before={me} cartoon={cartoon} onJoin={(p) => new Promise<string>((done) => {
      if (!sock.current?.connected) return done('연결이 끊겼어요. 잠시 후 다시 눌러 주세요.');
      sock.current.emit('player:join', p, (r: JoinResult) => {
        if (!r.ok) return done(r.error);
        writeSaved(p);
        setMe(p);
        setPhase(r.phase);
        setJoined(true);
        done('');
      });
    })} />;
  }

  const racing = phase === 'racing' || phase === 'countdown';
  const sendMsg = (t: string) => new Promise<string | null>((done) => {
    if (!sock.current?.connected) return done('연결이 끊겼어요. 잠시 후 다시 보내 주세요.');
    sock.current.emit('player:msg', t, done);
  });
  const lobby = phase === 'lobby';
  return (
    <main className="phone">
      {offline && <div className="offline" role="status">다시 연결하는 중이에요</div>}
      {calling && <GameCall key={calling} kind={calling} baby={baby} quiet onDone={() => setCalling(null)} />}
      {phase === 'game' && game
        ? <GamePhone v={game} baby={baby} party={party} send={(m: PlayerMsg) => sock.current?.emit('player:game', m)} />
        : racing && !mine?.finished && (phase === 'countdown' || mine)
        ? <Pad live={phase === 'racing'} mine={mine} photo={party.photo} onTap={(f) => sock.current?.emit('player:tap', f)} />
        : <div className={`phone-wait ${lobby && (screen || photo) ? 'has-extra' : ''}`}>
            {lobby && screen === 'wall' && <MessageBox baby={baby} mine={myMsgs} big send={sendMsg} />}
            {lobby && photo && screen !== 'wall' && <PhotoCard url={photo} baby={baby} />}
            {lobby && screen === 'photo' && !photo && <h1>큰 화면을 보며 함께 사진 찍어요!</h1>}
            {lobby && (screen || photo) ? null : phase === 'result' && result
              ? <>
                  <p className="big-rank">{result.rank}등</p>
                  <h1>{result.rank === 1 ? `${baby}를 안아 주세요!` : result.rank <= 3 ? '옆에서 재롱을 보여 주세요!' : `${result.total}명 중 ${result.rank}등으로 달렸어요`}</h1>
                </>
              : mine?.finished
                ? <><p className="big-rank">{mine.rank}등</p><h1>도착! 큰 화면을 봐 주세요</h1></>
                : phase === 'intro'
                  ? <><h1>곧 달리기를 시작해요</h1><p>왼쪽, 오른쪽 버튼을 번갈아 누르면 달려요. 한쪽을 더 누르면 그쪽으로 휘어요.</p></>
                  : phase === 'lobby'
                    ? <><h1>{me.name}님, 어서 오세요</h1><p>큰 화면에 내 캐릭터가 나왔는지 확인해 보세요. 게임이 시작되면 여기에 버튼이 나와요.</p></>
                    : <><h1>이번 게임이 진행 중이에요</h1><p>다음 게임부터 함께할 수 있어요.</p></>}
            {!(lobby && (screen === 'wall' || photo)) && <Doll head={me.head} outfit={me.outfit} seed={me.outfit} className="doll-big" />}
            {lobby && screen !== 'wall' && <MessageBox baby={baby} mine={myMsgs} big={false} send={sendMsg} />}
            {lobby && !screen && <button className="btn quiet" onClick={() => setJoined(false)}>캐릭터 다시 만들기</button>}
            {cartoon.busy && <p className="drawing" role="status"><span className="spinner" />{cartoon.busy}</p>}
            {cartoon.error && <p className="notice bad">{cartoon.error}</p>}
          </div>}
    </main>
  );
}

/** 달리기 버튼. 화면 절반씩을 통째로 쓰고, 두 손가락을 동시에 눌러도 된다 */
function Pad({ live, mine, photo, onTap }: { live: boolean; mine: MyRace | null; photo: string; onTap: (f: Foot) => void }) {
  const [last, setLast] = useState<Foot | null>(null);
  const press = (f: Foot) => {
    if (!live) return;
    onTap(f);
    setLast(f);
    navigator.vibrate?.(12);
  };
  return (
    <div className={`pad ${mine?.bump && live ? 'bumped' : ''}`}>
      <div className="pad-top">
        <strong>{!live ? '준비!' : mine?.bump ? '벽이에요! 반대쪽을 누르세요' : `${mine?.rank ?? '-'}등`}</strong>
        <div className="pad-track">
          <i style={{ width: `${(mine?.progress ?? 0) * 100}%` }} />
          {photo ? <img src={photo} alt="" /> : <span className="pad-goal" />}
        </div>
      </div>
      <div className="pad-keys">
        {(['L', 'R'] as Foot[]).map((f) => (
          <button key={f} className={`key key-${f} ${live && last !== f ? 'next' : ''}`} disabled={!live}
            onPointerDown={(e) => { e.preventDefault(); press(f); }}
            onKeyDown={(e) => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) press(f); }}
            onContextMenu={(e) => e.preventDefault()}>
            <svg viewBox="0 0 100 100" aria-hidden="true"><path d={f === 'L' ? 'M66 16 26 50 66 84Z' : 'M34 16 74 50 34 84Z'} /></svg>
            {f === 'L' ? '왼쪽' : '오른쪽'}
          </button>
        ))}
      </div>
    </div>
  );
}

function Entry({ party, code, before, cartoon, onJoin }: {
  party: PartyProfile; code: string; before: Saved | null; cartoon: Cartoon; onJoin: (p: JoinPayload) => Promise<string>;
}) {
  const [name, setName] = useState(before?.name ?? '');
  const [tail, setTail] = useState(before?.tail ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [sticker, setHead] = useState(before?.head ?? '');
  const [work, setWork] = useState<FaceWork | null>(null);
  const head = cartoon.head || sticker;
  const take = (f: File | undefined) => {
    if (!f) return;
    cartoon.clear();
    setWork(null);
    setHead('');
    setPhoto(f);
  };
  const [outfit, setOutfit] = useState(() => before?.outfit ?? Math.floor(Math.random() * OUTFIT_COUNT));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <main className="phone entry">
      <header>
        {party.photo && <img src={party.photo} alt="" />}
        <h1>{party.eventName}</h1>
      </header>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (photo && !head) return setError('캐릭터를 만드는 중이에요. 잠시만 기다려 주세요.');
        setBusy(true);
        setError(await onJoin({ code, name: name.trim(), tail, head, outfit }));
        setBusy(false);
      }}>
        <div className="pair">
          <label>이름<input value={name} maxLength={8} required autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>
          <label>전화번호 뒤 4자리
            <input value={tail} inputMode="numeric" pattern="\d{4}" maxLength={4} required autoComplete="off"
              onChange={(e) => setTail(e.target.value.replace(/\D/g, ''))} /></label>
        </div>

        {photo && !cartoon.head
          ? <FacePicker source={photo} res={1} style={party.face} onHead={setHead} onWork={setWork} />
          : <Doll head={head} outfit={outfit} seed={outfit} className="doll-big" />}
        {party.ai && (work || cartoon.head) && (
          <div className="ai-box">
            {cartoon.busy
              ? <p className="drawing" role="status"><span className="spinner" />{cartoon.busy} 먼저 입장해도 완성되면 저절로 바뀌어요.</p>
              : <>
                  {work && <button type="button" className="btn ai" onClick={() => void cartoon.draw(work)}>{cartoon.head ? 'AI로 다시 그리기' : 'AI 그림으로 바꾸기'}</button>}
                  {cartoon.head && <button type="button" className="btn quiet" onClick={cartoon.clear}>사진 스티커로 되돌리기</button>}
                  {!cartoon.head && <p className="hint">누르면 얼굴 사진이 미국의 OpenAI로 전송되는 데 동의하게 돼요. 사진은 AI 학습에 쓰이지 않고, 악용 확인용으로 최대 30일 보관될 수 있어요. 만 14세 미만은 사진 스티커로 입장해 주세요.</p>}
                </>}
            {cartoon.error && <p className="notice bad" role="alert">{cartoon.error}</p>}
          </div>
        )}
        <div className="pair">
          <label className="btn blue file">{head ? '다시 찍기' : '셀카 찍기'}
            <input type="file" accept="image/*" capture="user" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <label className="btn quiet file">앨범에서 고르기
            <input type="file" accept="image/*" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        <OutfitPicker value={outfit} onChange={setOutfit} />
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button className="btn main" disabled={busy}>{head || photo ? '입장하기' : '셀카 없이 입장하기'}</button>
        <p className="hint">{party.ai ? '사진 스티커는 이 폰 안에서 만들어지고, 원본 사진은 잔치 서버에 저장되지 않아요.' : '사진은 이 폰에서 캐릭터로 바뀌고, 원본은 어디에도 저장되지 않아요.'}</p>
      </form>
    </main>
  );
}

export function OutfitPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="outfits" role="radiogroup" aria-label="한복 색">
      {OUTFITS.map(([top, bottom], i) => (
        <button type="button" key={i} role="radio" aria-checked={value === i} aria-label={`한복 ${i + 1}`}
          style={{ background: `linear-gradient(${top} 50%, ${bottom} 50%)` }} onClick={() => onChange(i)} />
      ))}
    </div>
  );
}

function EnterCode() {
  return (
    <main className="phone phone-wait">
      <h1>입장 번호를 입력해 주세요</h1>
      <form onSubmit={(e) => {
        e.preventDefault();
        location.href = `/join/${new FormData(e.currentTarget).get('code')}`;
      }}>
        <input name="code" className="code-input" inputMode="numeric" pattern="\d{4}" maxLength={4} required aria-label="입장 번호 4자리" />
        <button className="btn main">들어가기</button>
      </form>
    </main>
  );
}

function Center({ title, text }: { title: string; text?: string }) {
  return <main className="phone phone-wait"><h1>{title}</h1>{text && <p>{text}</p>}</main>;
}
