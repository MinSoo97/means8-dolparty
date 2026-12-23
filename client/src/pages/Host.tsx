import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import QRCode from 'qrcode';
import type { Act, GameHost, GameKind, HostMsg, LottoView, PickHost as PickView, RattleHost as RattleView, SurvivalHost as SurvivalView } from '../../../shared/games.ts';
import type { Phase, PlayerInfo, RaceSnap, RaceStart, RankRow } from '../../../shared/types.ts';
import type { Message, Screen } from '../../../shared/extras.ts';
import { PhotoHost } from '../games/PhotoHost';
import { WallHost } from '../games/WallHost';
import { usePhoneOrigin } from '../lib/origin';
import { REMOTE_STORAGE_KEY, remoteKey, remoteUrl, startRemoteBridge } from '../lib/remote';
import type { HostKit } from '../games/common';
import { PickHost } from '../games/PickHost';
import { GameCall } from '../games/GameCall';
import { buildSetup, GAMES, notReady, type MenuKind } from '../games/prepare';
import { LottoHost } from '../games/LottoHost';
import { RattleHost } from '../games/RattleHost';
import { SurvivalHost } from '../games/SurvivalHost';
import { Doll } from '../components/Doll';
import { hash, RaceScene } from '../game/race3d';
import { babyCry, babyLaugh, setMuted, sfx, startBgm, stopBgm, unlockAudio } from '../lib/audio';
import { shrinkImage } from '../lib/image';
import { defaultHead, dressBaby } from '../lib/look';
import { applyTheme, blobToDataUrl, nick, useBlobUrl, useSavedSettings, type PartySettings } from '../lib/settings';

const ROOM = 'dol-party-room';
/** 서버가 다시 켜져도 메시지를 잃지 않게 사회자 PC에도 남겨 둔다 */
const MSGS = 'dol-party-messages';

export default function Host() {
  const settings = useSavedSettings();
  return settings ? <Party settings={settings} /> : <div className="loading">불러오는 중</div>;
}

function Party({ settings }: { settings: PartySettings }) {
  const sock = useRef<Socket | null>(null);
  const [code, setCode] = useState('');
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [phase, setPhase] = useState<Phase>('lobby');
  const [race, setRace] = useState<(RaceStart & { no: number }) | null>(null);
  const [rows, setRows] = useState<RankRow[]>([]);
  const [toast, setToast] = useState('');
  const [muted, setMute] = useState(false);
  const snapSink = useRef<(s: RaceSnap) => void>(() => {});
  const actSink = useRef<(a: Act[]) => void>(() => {});
  const [game, setGame] = useState<GameHost | null>(null);
  const [lastKind, setLastKind] = useState<GameKind | null>(null);
  const [opening, setOpening] = useState(false);
  /** 게임 소개 외치기 중인 게임 */
  const [calling, setCalling] = useState<MenuKind | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [screen, setScreen] = useState<Screen>('');
  const room = useRef({ code: '', token: '' });
  /** 같은 사진을 다시 올리지 않게. 서버가 재시작될 수 있으니 다시 연결되면 비운다 */
  const uploaded = useRef(new Map<Blob, string>());

  const baby = nick(settings.babyName);
  const title = settings.eventName || `${settings.babyName || '우리 아기'}의 첫 번째 생일`;
  const photo = useBlobUrl(settings.mainPhoto);
  const background = useBlobUrl(settings.background);
  const character = useBlobUrl(settings.babyCharacter);
  const [babyHead, setBabyHead] = useState('');
  useEffect(() => {
    let live = true;
    void dressBaby(settings.babyHead, settings.hat).then((h) => live && setBabyHead(h));
    return () => { live = false; };
  }, [settings.babyHead, settings.hat]);

  useEffect(() => {
    const s = io();
    sock.current = s;
    s.on('connect', () => {
      let saved: unknown = null;
      try { saved = JSON.parse(localStorage.getItem(ROOM) ?? 'null'); } catch { /* 처음 여는 경우 */ }
      uploaded.current.clear();
      s.emit('host:open', { ...(saved as object | null), remoteKey: remoteKey() }, (r: { code: string; token: string }) => {
        localStorage.setItem(ROOM, JSON.stringify(r));
        room.current = r;
        setCode(r.code);
        try {
          const cache = JSON.parse(localStorage.getItem(MSGS) ?? 'null') as { code: string; list: Message[] } | null;
          if (cache?.code === r.code && cache.list.length) s.emit('host:msgrestore', cache.list);
        } catch { /* 남겨 둔 메시지가 없다 */ }
      });
    });
    s.on('messages', (list: Message[]) => {
      setMessages(list);
      try { localStorage.setItem(MSGS, JSON.stringify({ code: room.current.code, list })); } catch { /* 저장 공간이 모자라면 서버에만 둔다 */ }
    });
    // 관리자가 방을 닫으면 새 방으로 다시 연다
    s.on('closed', () => {
      localStorage.removeItem(ROOM);
      setToast('관리자가 이 방을 닫았어요. 새 방으로 다시 열었어요.');
      s.disconnect().connect();
    });
    const stopBridge = startRemoteBridge(s);
    const keyChanged = (e: StorageEvent) => { if (e.key === REMOTE_STORAGE_KEY) s.emit('host:remotekey', remoteKey()); };
    addEventListener('storage', keyChanged);
    s.on('players', (list: PlayerInfo[]) => setPlayers((old) => {
      if (list.filter((p) => !p.bot).length > old.filter((p) => !p.bot).length) sfx('join');
      return list;
    }));
    s.on('phase', (p: Phase) => { setPhase(p); if (p !== 'lobby') setScreen(''); if (p === 'lobby') setRace(null); if (p === 'intro') setRows([]); if (p !== 'game') setGame(null); });
    s.on('game:host', setGame);
    s.on('game:acts', (a: Act[]) => actSink.current(a));
    s.on('race:start', (r: RaceStart) => setRace((old) => ({ ...r, no: (old?.no ?? 0) + 1 })));
    s.on('race:snap', (x: RaceSnap) => snapSink.current(x));
    s.on('race:result', setRows);
    return () => { stopBridge(); removeEventListener('storage', keyChanged); s.disconnect(); };
  }, []);

  // 폰 입장 화면에 보여 줄 잔치 정보
  useEffect(() => {
    if (!code) return;
    let live = true;
    void (async () => {
      const small = settings.mainPhoto ? await blobToDataUrl(await shrinkImage(settings.mainPhoto, 480)) : '';
      if (live) sock.current?.emit('host:profile', { eventName: title, babyName: settings.babyName, photo: small, ai: settings.aiSelfie && settings.faceStyle === 'sticker', theme: settings.theme, face: settings.faceStyle });
    })();
    return () => { live = false; };
  }, [code, settings.mainPhoto, settings.babyName, settings.aiSelfie, settings.faceStyle, settings.theme, title]);

  useEffect(() => () => stopBgm(), []);
  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const emit = (event: string, data?: unknown) => { sock.current?.emit(event, data); };
  const openRace = (intro = false) => {
    unlockAudio();
    sock.current?.emit('host:race', { length: settings.race.length, curve: settings.race.curve }, (err: string | null) => {
      if (err) return setToast(err);
      startBgm(settings.bgm, settings.bgmVolume);
      if (intro) call('race');
    });
  };

  const upload = async (b: Blob): Promise<string> => {
    const hit = uploaded.current.get(b);
    if (hit) return hit;
    const small = await shrinkImage(b, 1280);
    const res = await fetch(`/api/asset/${room.current.code}`, {
      method: 'POST', headers: { 'Content-Type': small.type, 'x-room-token': room.current.token }, body: small,
    });
    const r = await res.json().catch(() => ({})) as { url?: string; error?: string };
    if (!r.url) throw new Error(r.error ?? '사진을 올리지 못했어요. 새로고침해 주세요.');
    // 폰 화면에는 작은 사진이면 충분하다(하객 수만큼 내려받으므로 전송량이 크게 준다)
    const tiny = await shrinkImage(b, 640).catch(() => null);
    if (tiny && tiny.size < small.size * 0.8) {
      await fetch(`/api/asset/${room.current.code}?small=${r.url.split('/').pop()}`, {
        method: 'POST', headers: { 'Content-Type': tiny.type, 'x-room-token': room.current.token }, body: tiny,
      }).catch(() => {});
    }
    uploaded.current.set(b, r.url);
    return r.url;
  };

  const openScreen = (s: Screen) => {
    unlockAudio();
    setScreen(s);
    sock.current?.emit('host:screen', s);
  };
  const sendPhoto = async (full: Blob) => {
    // 하객 폰으로는 폰 화면에 맞게 줄여 보낸다(사회자 PC 저장본은 원래 크기)
    const b = await shrinkImage(full, 1280).catch(() => full);
    const res = await fetch(`/api/asset/${room.current.code}`, {
      method: 'POST', headers: { 'Content-Type': b.type || 'image/jpeg', 'x-room-token': room.current.token }, body: b,
    });
    const r = await res.json().catch(() => ({})) as { url?: string; error?: string };
    if (!r.url) throw new Error(r.error ?? '하객 폰으로 보내지 못했어요. 사진 저장으로 받아 주세요.');
    sock.current?.emit('host:photo', r.url);
  };

  /** 게임 소개를 사회자 화면과 하객 폰에 함께 띄운다 */
  const call = (kind: MenuKind) => {
    setCalling(kind);
    sock.current?.emit('host:call', kind);
  };

  const openGame = async (kind: MenuKind, intro = true) => {
    unlockAudio();
    if (kind === 'race') return openRace(intro);
    const why = notReady(kind, settings);
    if (why) return setToast(why);
    setOpening(true);
    try {
      const setup = await buildSetup(kind, settings, upload);
      sock.current?.emit('host:game', { kind, setup }, (err: string | null) => {
        setOpening(false);
        if (err) return setToast(err);
        setLastKind(kind);
        startBgm(settings.bgm, settings.bgmVolume);
        if (intro) call(kind);
      });
    } catch (e) {
      setOpening(false);
      setToast((e as Error).message);
    }
  };

  if (phase === 'game' && game && babyHead) {
    const kit: HostKit = {
      info: new Map(players.map((p) => [p.id, p])), baby, babyHead, character, settings,
      send: (m: HostMsg) => emit('host:do', m),
      onAgain: () => void openGame(lastKind ?? game.kind, false),
      onHome: () => { stopBgm(); emit('host:lobby'); },
      bindActs: (f) => { actSink.current = f; },
    };
    return (
      <>
        {game.kind === 'pick' && <PickHost v={game as PickView} k={kit} />}
        {game.kind === 'rattle' && <RattleHost v={game as RattleView} k={kit} />}
        {game.kind === 'lotto' && <LottoHost v={game as LottoView} k={kit} />}
        {(game.kind === 'quiz' || game.kind === 'months') && <SurvivalHost v={game as SurvivalView} k={kit} />}
        <button className="game-exit" onClick={kit.onHome}>처음 화면</button>
        {toast && <div className="toast" role="alert">{toast}</div>}
        {calling && <GameCall key={calling} kind={calling} baby={baby} onDone={() => setCalling(null)} />}
      </>
    );
  }

  if (race && phase !== 'lobby' && phase !== 'game' && babyHead) {
    return (
      <>
      {calling && <GameCall key={calling} kind={calling} baby={baby} onDone={() => setCalling(null)} />}
      <RaceView key={race.no} {...{ race, players, phase, rows, settings, title, baby, babyHead, photo, character }}
        bindSnap={(f) => { snapSink.current = f; }}
        onGo={() => { unlockAudio(); emit('host:go'); }}
        onAgain={() => openRace()}
        onHome={() => { stopBgm(); emit('host:lobby'); }} />
      </>
    );
  }

  if (screen === 'wall') {
    return <WallHost messages={messages} baby={baby} title={title} background={background}
      onHide={(id, hidden) => emit('host:msghide', { id, hidden })} onBack={() => openScreen('')} />;
  }
  if (screen === 'photo' && babyHead) {
    return <PhotoHost players={players} settings={settings} title={title} baby={baby} babyHead={babyHead} character={character}
      background={background} onShot={sendPhoto} onBack={() => openScreen('')} />;
  }

  const online = players.filter((p) => p.online);
  const bots = players.filter((p) => p.bot).length;
  const shownMsgs = messages.filter((m) => !m.hidden).length;
  const rowCount = online.length <= 14 ? 1 : online.length <= 32 ? 2 : 3;
  return (
    <main className="home" style={background ? { backgroundImage: `url(${background})` } : undefined}>
      <section className="home-baby">
        {photo
          ? <img className="baby-photo" src={photo} alt={`${settings.babyName || '아기'} 사진`} />
          : <a className="baby-photo empty" href="/setting">
              <img src={defaultHead(0, true)} alt="" />
              <span>아이 사진 넣기</span>
            </a>}
      </section>

      <section className="home-info">
        <h1>{title}</h1>
        <div className="home-cards">
          <JoinCard code={code} />
          <div className="home-menus">
          <ul className="game-menu" aria-label="게임" data-remote-group="게임">
            {GAMES.map((g) => {
              const why = notReady(g.kind, settings);
              return (
                <li key={g.kind}>
                  <button className={why ? 'unready' : ''} disabled={opening} onClick={() => void openGame(g.kind)}>
                    <b>{g.title.map((w, i) => <span key={i}>{w}</span>)}</b>
                    <span className="about">{why || g.about(baby)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="home-extra" data-remote-group="마무리">
            <button onClick={() => openScreen('wall')}><b>축하 메시지</b><span>{shownMsgs ? `${shownMsgs}개 도착` : '하객 폰에서 남겨요'}</span></button>
            <button onClick={() => openScreen('photo')}><b>엔딩 단체 사진</b><span>모두 모여 찰칵</span></button>
          </div>
          </div>
        </div>
      </section>

      <section className="home-road" aria-label="입장한 사람">
        <div className="road-baby">
          {character ? <img src={character} alt="" /> : babyHead && <Doll head={babyHead} outfit={settings.babyOutfit} baby />}
        </div>
        <ul className={`rows-${rowCount}`} style={{ '--cols': Math.max(12, Math.ceil(online.length / rowCount)) } as React.CSSProperties}>
          {online.map((p) => (
            <li key={p.id}><Doll head={p.head} outfit={p.outfit} seed={hash(p.id)} /><span>{p.name}</span></li>
          ))}
        </ul>
        {online.length === 0 && <p className="road-empty">QR코드를 찍으면 이 길 위에 한 명씩 나타나요</p>}
      </section>

      <nav className="home-tools" data-remote-group="도구">
        <span>{online.length}명 입장</span>
        <details data-remote="off">
          <summary>명단</summary>
          <div className="roster">
            {online.length === 0 && <p>아직 아무도 없어요.</p>}
            {online.map((p) => (
              <div key={p.id}><b>{p.name}</b><span>{p.bot ? '연습용' : p.tail}</span>
                {!p.bot && <button onClick={() => emit('host:kick', p.id)}>내보내기</button>}</div>
            ))}
          </div>
        </details>
        <button onClick={() => emit('host:bots', bots ? 0 : 12)}>{bots ? '연습용 친구 빼기' : '연습용 친구 12명 부르기'}</button>
        <button onClick={() => { unlockAudio(); setMuted(!muted); setMute(!muted); }}>{muted ? '소리 켜기' : '소리 끄기'}</button>
        <RemoteHint />
        <button data-remote="off" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>전체 화면</button>
        <a href="/setting">꾸미기</a>
        <a href="/" data-remote="off">처음으로</a>
      </nav>
      {toast && <div className="toast" role="alert">{toast}</div>}
    </main>
  );
}

/** 메인 화면에서도 리모컨 QR을 바로 볼 수 있게 */
function RemoteHint() {
  const origin = usePhoneOrigin();
  const [qr, setQr] = useState('');
  useEffect(() => { void QRCode.toString(remoteUrl(origin, remoteKey()), { type: 'svg', margin: 0, color: { dark: '#1f3a6e' } }).then(setQr); }, [origin]);
  return (
    <details data-remote="off">
      <summary>리모컨</summary>
      <div className="roster remote-pop">
        <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
        <p>사회자 폰으로 찍으면 이 화면을 폰에서 진행할 수 있어요. 남에게 보여 주지 마세요.</p>
      </div>
    </details>
  );
}

function JoinCard({ code }: { code: string }) {
  const [qr, setQr] = useState('');
  const [origin, setOrigin] = useState(location.origin);
  useEffect(() => {
    // PC에서 localhost로 열었으면 폰이 들어올 수 있는 공유기 주소로 바꾼다
    if (!/^(localhost|127\.)/.test(location.hostname)) return;
    void fetch('/api/lan').then((r) => r.json()).then((r: { origin: string | null }) => r.origin && setOrigin(r.origin)).catch(() => {});
  }, []);
  useEffect(() => {
    if (code) void QRCode.toString(`${origin}/join/${code}`, { type: 'svg', margin: 0, color: { dark: '#1f3a6e' } }).then(setQr);
  }, [code, origin]);
  return (
    <div className="join-card">
      <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
      <div><p>카메라로 찍고 입장</p><strong>{code || '····'}</strong><p className="url">{origin.replace(/^https?:\/\//, '')}/join</p></div>
    </div>
  );
}

// ───────── 게임 화면 ─────────

function RaceView(p: {
  race: RaceStart; players: PlayerInfo[]; phase: Phase; rows: RankRow[]; settings: PartySettings;
  title: string; baby: string; babyHead: string; photo: string; character: string;
  bindSnap: (f: (s: RaceSnap) => void) => void;
  onGo: () => void; onAgain: () => void; onHome: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<RaceScene | null>(null);
  const [snap, setSnap] = useState<RaceSnap | null>(null);
  const [flash, setFlash] = useState('');
  const [glError, setGlError] = useState(false);
  const { settings, phase, baby, rows } = p;
  const info = useMemo(() => new Map(p.players.map((x) => [x.id, x])), [p.players]);
  const fresh = useRef(true);
  const props = useRef(p);
  props.current = p;

  useEffect(() => {
    let dead = false;
    let shown = 0;
    let hugged = false;
    const q = props.current;
    // 이름표와 현수막이 기본 글꼴로 그려지지 않게 글꼴을 먼저 불러온다
    const text = q.title + q.players.map((x) => x.name).join('') + '출발';
    void document.fonts.load('40px Jua', text).catch(() => {}).then(() => {
      if (dead || !canvas.current) return;
      try {
        scene.current = new RaceScene(canvas.current, q.race, q.players, {
          eventName: q.title, babyHead: q.babyHead, babyOutfit: q.settings.babyOutfit, babyCharacter: q.character, mainPhoto: q.photo,
        });
      } catch { return setGlError(true); }
      scene.current.setPhase(props.current.phase);
      if (props.current.rows.length) scene.current.setResult(props.current.rows);
    });
    q.bindSnap((s) => {
      scene.current?.addSnap(s);
      if (!hugged && s.runners.some((r) => r[4] === 1)) {
        hugged = true;
        sfx('goal');
        setTimeout(() => !dead && babyLaugh(props.current.settings.voiceLaugh), 1800);
      }
      const now = performance.now();
      if (now - shown > 200) { shown = now; setSnap(s); }
    });
    return () => {
      dead = true;
      q.bindSnap(() => {});
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setPhase(phase);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (f: () => void, ms: number) => timers.push(setTimeout(f, ms));
    if (phase === 'intro' && fresh.current) babyCry(settings.voiceCry);
    fresh.current = false;
    if (phase === 'countdown') { setFlash('GET READY'); sfx('ready'); }
    if (phase === 'racing') {
      setFlash('START!');
      sfx('start');
      if (!settings.bgm) startBgm(null, settings.bgmVolume, true);
      later(() => setFlash(''), 1000);
      later(() => babyCry(settings.voiceCry), 12000);
    }
    if (phase === 'result') setFlash('');
    return () => timers.forEach(clearTimeout);
  }, [phase]);

  useEffect(() => { if (rows.length) scene.current?.setResult(rows); }, [rows]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.code === 'Space' && phase === 'intro') { e.preventDefault(); p.onGo(); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const board = useMemo(() => {
    if (!snap) return [];
    return p.race.ids.map((id, i) => ({ id, s: snap.runners[i]![0], rank: snap.runners[i]![4] }))
      .sort((a, b) => (a.rank || 1e6) - (b.rank || 1e6) || b.s - a.s);
  }, [snap, p.race]);
  const winner = board[0]?.rank === 1 ? info.get(board[0].id) : undefined;
  const near = Math.min(1, Math.max(0, (board[0]?.s ?? 0) / p.race.config.length));
  const headOf = (id: string) => info.get(id)?.head || defaultHead(hash(id));
  const nameOf = (id: string) => info.get(id)?.name ?? '';

  const say = winner ? settings.race.hugLine || '안아 줘서 고마워요!'
    : near > 0.6 ? '거의 다 왔어요!' : settings.race.waitLine || '나 좀 안아 주세요!';
  const prizes = settings.race.prizes;

  return (
    <main className="race">
      <canvas ref={canvas} />
      {glError && <p className="notice bad race-error">이 브라우저에서 3D 화면을 열 수 없어요. 크롬에서 하드웨어 가속을 켜고 다시 열어 주세요.</p>}

      {phase === 'intro' && (
        <section className="intro">
          <h1>달려라 달래줘라 안아줘라</h1>
          <p>왼쪽과 오른쪽을 번갈아 눌러 {baby}에게 달려가세요. 한쪽만 누르면 그쪽으로 휘어요.</p>
          <button className="btn main" onClick={p.onGo}>달리기 시작</button>
        </section>
      )}

      {phase === 'racing' && (
        <>
          <ol className="board">
            {board.slice(0, 5).map((b, i) => (
              <li key={b.id}><b>{i + 1}</b><img src={headOf(b.id)} alt="" />{nameOf(b.id)}</li>
            ))}
          </ol>
          <div className="baby-say"><img src={p.babyHead} alt="" /><p>{say}</p></div>
          <div className="ribbon">
            {[...board].reverse().map((b) => (
              <img key={b.id} src={headOf(b.id)} alt="" style={{ left: `${Math.min(1, Math.max(0, b.s / p.race.config.length)) * 100}%` }} />
            ))}
            <img className="goal" src={p.babyHead} alt="" />
          </div>
          {winner && <div className="closing"><b>{winner.name}</b>님이 {baby}를 안았어요!{snap!.closing >= 0 && <span>{snap!.closing}초 뒤 마감</span>}</div>}
        </>
      )}
      {flash && <div className={`flash ${flash === 'START!' ? 'go' : ''}`} key={flash} role="status">{flash}</div>}

      {phase === 'result' && rows.length > 0 && (
        <section className="result">
          <h1>{nameOf(rows[0]!.id)}님이 {baby}를 안았어요!</h1>
          <ol>
            {rows.slice(0, 3).map((r) => (
              <li key={r.id} className={`r${r.rank}`}>
                <img src={headOf(r.id)} alt="" />
                <div><b>{r.rank}등 {nameOf(r.id)}</b>
                  <span>{prizes[r.rank - 1] || (r.time ? `${r.time.toFixed(1)}초` : '달리는 중')}</span></div>
              </li>
            ))}
          </ol>
          <div className="result-actions">
            <button className="btn quiet" onClick={p.onAgain}>한 번 더</button>
            <button className="btn main" onClick={p.onHome}>처음 화면으로</button>
          </div>
        </section>
      )}
    </main>
  );
}
