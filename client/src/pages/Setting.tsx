import { useEffect, useRef, useState } from 'react';
import { Choice, Group } from '../components/Form';
import { gameTitle } from '../games/prepare';
import { MonthsEditor, PickEditor, QuizEditor, RattleEditor } from './GameSettings';
import { Doll } from '../components/Doll';
import { FacePicker } from '../components/FacePicker';
import { aiAvailable, BG_STYLE_NAMES, drawBabyArt, restyleBackground } from '../lib/art';
import { shrinkImage } from '../lib/image';
import { OUTFITS } from '../lib/look';
import { dressBaby } from '../lib/look';
import {
  applyTheme, DEFAULTS, exportSettings, importSettings, loadSettings, nick, resetSettings, saveSettings, useBlobUrl,
  type Hat, type PartySettings,
} from '../lib/settings';
import type { Theme } from '../../../shared/types.ts';
import { OutfitPicker } from './Join';
import QRCode from 'qrcode';
import { usePhoneOrigin } from '../lib/origin';
import { remoteKey, remoteUrl, renewRemoteKey } from '../lib/remote';

type Patch = (p: Partial<PartySettings>) => void;

export default function Setting() {
  const [s, setS] = useState<PartySettings | null>(null);
  const [status, setStatus] = useState<{ text: string; bad?: boolean }>({ text: '' });
  const [asking, setAsking] = useState(false);
  const dirty = useRef(false);

  useEffect(() => { void loadSettings().then(setS).catch(() => setS(DEFAULTS)); }, []);

  // 바꾸면 바로 저장된다. 저장 버튼을 깜빡할 일이 없게
  useEffect(() => {
    if (!s || !dirty.current) return;
    const t = setTimeout(() => {
      dirty.current = false;
      saveSettings(s).then(
        () => setStatus({ text: '저장했어요' }),
        () => setStatus({ text: '저장하지 못했어요. 브라우저 저장 공간을 비우고 다시 해 주세요.', bad: true }));
    }, 350);
    return () => clearTimeout(t);
  }, [s]);

  useEffect(() => { if (s) applyTheme(s.theme); }, [s?.theme]);
  if (!s) return <div className="loading">불러오는 중</div>;
  const patch: Patch = (p) => { dirty.current = true; setS((old) => ({ ...old!, ...p })); };
  const race = (p: Partial<PartySettings['race']>) => patch({ race: { ...s.race, ...p } });
  const baby = nick(s.babyName);

  return (
    <main className="setting">
      <header className="setting-bar">
        <h1>잔치 꾸미기</h1>
        <span className={status.bad ? 'bad' : ''} role="status">{status.text}</span>
        <div>
          <button className="btn quiet" onClick={async () => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(await exportSettings(s));
            a.download = `${s.babyName || '우리아기'}_돌잔치세팅.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            setStatus({ text: '세팅을 내보냈어요' });
          }}>내보내기</button>
          <label className="btn quiet file">불러오기
            <input type="file" accept=".json,application/json" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const next = await importSettings(f);
                await saveSettings(next);
                setS(next);
                setStatus({ text: '세팅을 불러왔어요' });
              } catch (err) { setStatus({ text: (err as Error).message, bad: true }); }
            }} />
          </label>
          <button className="btn quiet" onClick={() => setAsking(true)}>초기화</button>
          <a className="btn main" href="/host">진행 화면 보기</a>
        </div>
      </header>

      <div className="setting-body">
        <nav className="setting-nav" aria-label="꾸미기 목차">
          {[['g-remote', '리모컨'], ['g-look', '디자인'], ['g-event', '행사'], ['g-photo', '사진'], ['g-baby', '아이 캐릭터'], ['g-guest', '하객 캐릭터'], ['g-sound', '소리'],
            ['g-race', '달려라'], ['g-pick', '이거일까'], ['g-quiz', '맞춰봐라'], ['g-months', '이때인가'], ['g-rattle', '우쭈쭈']]
            .map(([id, t]) => <a key={id} href={`#${id}`}>{t}</a>)}
        </nav>
        <Group id="g-remote" title="사회자 리모컨"><RemoteSetup /></Group>
        <Group id="g-look" title="화면 디자인">
          <div className="theme-pick" role="radiogroup" aria-label="화면 디자인">
            {THEME_CARDS.map(([id, name, about, sw]) => (
              <button key={id} type="button" role="radio" aria-checked={s.theme === id} onClick={() => patch({ theme: id })}>
                <span className="sw" style={{ background: sw[0], border: sw[1], borderRadius: sw[2] }}>
                  {sw[3].map((c) => <i key={c} style={{ background: c, border: sw[1], borderRadius: sw[2] }} />)}
                </span>
                <b>{name}</b><span className="hint">{about}</span>
              </button>
            ))}
          </div>
          <p className="hint">큰 화면, 꾸미기, 하객 폰이 모두 이 디자인으로 바뀌어요.</p>
        </Group>
        <Group id="g-event" title="행사">
          <label>아이 이름<input value={s.babyName} maxLength={12} placeholder="서아" onChange={(e) => patch({ babyName: e.target.value })} /></label>
          <label>행사 이름<input value={s.eventName} maxLength={40} placeholder={`${s.babyName || '서아'}의 첫 번째 생일`} onChange={(e) => patch({ eventName: e.target.value })} /></label>
        </Group>

        <Group id="g-photo" title="사진">
          <div className="pair">
            <PhotoField label="아이 메인 사진" help="메인 화면과 게임 속 병풍에 크게 나와요." value={s.mainPhoto} max={1600} onChange={(b) => patch({ mainPhoto: b })} onError={setStatus} />
            <div className="bg-field">
              <PhotoField label="배경 사진" help="메인 화면 전체에 깔려요. 가로 사진이 좋아요." value={s.background} max={1920} onChange={(b) => patch({ background: b, backgroundOriginal: null })} onError={setStatus} />
              <BackgroundAi s={s} patch={patch} onError={setStatus} />
            </div>
          </div>
        </Group>

        <Group id="g-baby" title="아이 캐릭터">
          <BabyMaker s={s} patch={patch} onError={setStatus} />
        </Group>

        <Group id="g-guest" title="하객 캐릭터">
          <AiChoice s={s} patch={patch} />
        </Group>

        <Group id="g-sound" title="소리">
          <SoundField label="보채는 목소리" help={`${baby}가 안아 달라고 할 때 나와요. 5초 안쪽이 좋아요.`} value={s.voiceCry} record onChange={(b) => patch({ voiceCry: b })} onError={setStatus} />
          <SoundField label="웃는 목소리" help="1등이 안아 줬을 때 나와요." value={s.voiceLaugh} record onChange={(b) => patch({ voiceLaugh: b })} onError={setStatus} />
          <SoundField label="배경음악" help="넣지 않으면 기본 오르골 음악이 나와요." value={s.bgm} onChange={(b) => patch({ bgm: b })} onError={setStatus} />
          <label className="slider">배경음악 크기
            <input type="range" min="0" max="1" step="0.05" value={s.bgmVolume} onChange={(e) => patch({ bgmVolume: Number(e.target.value) })} /></label>
        </Group>

        <Group id="g-race" title={gameTitle('race')}>
          <Choice label="달리는 거리" value={s.race.length} options={[[160, '짧게'], [260, '보통'], [400, '길게']]} onChange={(length) => race({ length })} />
          <Choice label="커브" value={s.race.curve} options={[[0, '없음'], [0.6, '살짝'], [1, '보통'], [1.5, '꼬불꼬불']]} onChange={(curve) => race({ curve })} />
          <label>기다릴 때 하는 말<input value={s.race.waitLine} maxLength={24} placeholder="나 좀 안아 주세요!" onChange={(e) => race({ waitLine: e.target.value })} /></label>
          <label>안겼을 때 하는 말<input value={s.race.hugLine} maxLength={24} placeholder="안아 줘서 고마워요!" onChange={(e) => race({ hugLine: e.target.value })} /></label>
          <div className="trio">
            {[0, 1, 2].map((i) => (
              <label key={i}>{i + 1}등 선물<input value={s.race.prizes[i]} maxLength={20} placeholder={['커피 쿠폰', '수건 세트', '떡 한 상자'][i]}
                onChange={(e) => race({ prizes: s.race.prizes.map((x, k) => (k === i ? e.target.value : x)) as [string, string, string] })} /></label>
            ))}
          </div>
        </Group>
        <Group id="g-pick" title={gameTitle('pick')}><PickEditor s={s} patch={patch} onError={setStatus} /></Group>
        <Group id="g-quiz" title={gameTitle('quiz')}><QuizEditor s={s} patch={patch} onError={setStatus} /></Group>
        <Group id="g-months" title={gameTitle('months')}><MonthsEditor s={s} patch={patch} onError={setStatus} /></Group>
        <Group id="g-rattle" title={gameTitle('rattle')}><RattleEditor s={s} patch={patch} onError={setStatus} /></Group>
        <p className="hint">꾸민 내용은 이 컴퓨터의 이 브라우저에만 저장돼요. 행사장 컴퓨터에서 쓰려면 내보내기로 파일을 만든 뒤 그곳에서 불러오세요.</p>
      </div>

      {asking && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="초기화 확인" onKeyDown={(e) => e.key === 'Escape' && setAsking(false)}>
          <div>
            <h2>모두 처음으로 되돌릴까요?</h2>
            <p>사진, 목소리, 게임 준비가 모두 지워져요. 되살리려면 내보낸 파일이 있어야 해요.</p>
            <div className="pair">
              <button className="btn quiet" autoFocus onClick={() => setAsking(false)}>그만두기</button>
              <button className="btn main" onClick={async () => {
                await resetSettings();
                dirty.current = false;
                setS(DEFAULTS);
                setAsking(false);
                setStatus({ text: '처음 상태로 되돌렸어요' });
              }}>초기화</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function AiChoice({ s, patch }: { s: PartySettings; patch: Patch }) {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => { void fetch('/api/ai').then((r) => r.json()).then((r: { ready: boolean }) => setReady(r.ready)).catch(() => {}); }, []);
  const way = s.faceStyle === 'pixel' ? 'pixel' : s.aiSelfie ? 'ai' : 'sticker';
  return (
    <>
      <Choice label="셀카를 캐릭터로 바꾸는 방법" value={way}
        options={[['pixel', '2D 픽셀 캐릭터'], ['sticker', '사진 스티커'], ['ai', 'AI 그림']]}
        onChange={(v) => patch({ faceStyle: v === 'pixel' ? 'pixel' : 'sticker', aiSelfie: v === 'ai' })} />
      {way === 'pixel' && <p className="hint">셀카를 도트 그림 같은 픽셀 얼굴로 바꿔요. 하객 폰 안에서 바로 만들어져서 비용이 없고, 사진은 폰 밖으로 나가지 않아요.</p>}
      {way === 'sticker' && <p className="hint">셀카를 그림처럼 다듬은 얼굴 스티커로 바꿔요. 폰 안에서 만들어져서 비용이 없어요.</p>}
      {way === 'ai' && <p className="hint">AI 그림은 하객이 직접 버튼을 눌러야 시작되고, 그때 얼굴 사진이 OpenAI로 전송돼요(장당 비용이 들어요). 만 14세 미만과 원하지 않는 분은 사진 스티커로 들어와요.</p>}
      {way === 'ai' && ready === false && <p className="notice bad">이 사이트에 AI 키가 등록되지 않아 지금은 사진 스티커로만 나와요.</p>}
    </>
  );
}

const THEME_CARDS: [Theme, string, string, [string, string, string, string[]]][] = [
  ['jelly', '말랑 젤리', '통통하게 부푼 말랑한 버튼', ['#f3ebff', '0', '14px', ['#ffb4a2', '#9ee6cf', '#ffe08a', '#c9b8ff']]],
  ['crayon', '크레용 스티커북', '손그림 테두리와 스티커', ['#eef7f1', '2px solid #33334d', '14px 5px 15px 6px', ['#ff9e8f', '#8fd3f0', '#ffe066', '#a8e09a']]],
  ['block', '블록 장난감', '굵은 테두리와 원색 블록', ['#e6f3fb', '3px solid #263159', '8px', ['#ff8a7d', '#6cc4f7', '#ffd257', '#6fd39a']]],
];

type OnError = (s: { text: string; bad: boolean }) => void;

function BabyMaker({ s, patch, onError }: { s: PartySettings; patch: Patch; onError: OnError }) {
  const [editing, setEditing] = useState<Blob | null>(null);
  const [dressed, setDressed] = useState('');
  const custom = useBlobUrl(s.babyCharacter);
  useEffect(() => {
    let live = true;
    void dressBaby(s.babyHead, s.hat).then((h) => live && setDressed(h));
    return () => { live = false; };
  }, [s.babyHead, s.hat]);

  const pick = async (f: File | undefined, max: number, alpha: boolean, done: (b: Blob) => void) => {
    if (!f) return;
    try { done(await shrinkImage(f, max, alpha)); } catch (e) { onError({ text: (e as Error).message, bad: true }); }
  };
  return (
    <div className="maker">
      <div className="maker-view">
        {custom ? <img src={custom} alt="올린 캐릭터" /> : dressed && <Doll head={dressed} outfit={s.babyOutfit} baby />}
      </div>
      <div className="maker-form">
        {!s.babyCharacter && <>
          <div className="row">
            <label className="btn blue file">{s.babyHead ? '얼굴 사진 바꾸기' : '아이 얼굴 사진 넣기'}
              <input type="file" accept="image/*" onChange={(e) => { void pick(e.target.files?.[0], 1280, false, (b) => { setEditing(b); patch({ babyFace: b }); }); e.target.value = ''; }} /></label>
            {s.babyFace && !editing && <button className="btn quiet" onClick={() => setEditing(s.babyFace)}>위치 다시 맞추기</button>}
            {s.babyHead && <button className="btn quiet" onClick={() => { setEditing(null); patch({ babyFace: null, babyHead: '' }); }}>얼굴 지우기</button>}
          </div>
          {!s.babyHead && !editing && <p className="hint">정면을 보는 밝은 사진이면 가장 잘 나와요.</p>}
          {editing && <><FacePicker source={editing} res={2} style={s.faceStyle} onHead={(babyHead) => patch({ babyHead })} />
            <button className="btn quiet" onClick={() => setEditing(null)}>이대로 쓰기</button></>}
          <Choice<Hat> label="머리 장식" value={s.hat} options={[['crown', '왕관'], ['flower', '꽃 머리띠'], ['none', '없음']]} onChange={(hat) => patch({ hat })} />
          <div className="field">한복 색<OutfitPicker value={s.babyOutfit} onChange={(babyOutfit) => patch({ babyOutfit })} /></div>
        </>}
        <BabyAi s={s} patch={patch} onError={onError} />
        <div className="row">
          <label className="btn quiet file">{custom ? '캐릭터 그림 바꾸기' : '직접 만든 캐릭터 그림 쓰기'}
            <input type="file" accept="image/*" onChange={(e) => { void pick(e.target.files?.[0], 900, true, (b) => patch({ babyCharacter: b })); e.target.value = ''; }} /></label>
          {custom && <button className="btn quiet" onClick={() => patch({ babyCharacter: null })}>얼굴 사진 캐릭터로 돌아가기</button>}
        </div>
        <p className="hint">그림을 쓰려면 배경이 투명한 PNG 전신 그림이 좋아요.</p>
      </div>
    </div>
  );
}

/** AI가 켜져 있을 때만 보인다 */
function useAi(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => { void aiAvailable().then(setReady); }, []);
  return ready;
}

function BabyAi({ s, patch, onError }: { s: PartySettings; patch: Patch; onError: OnError }) {
  const ai = useAi();
  const [busy, setBusy] = useState(false);
  if (!ai) return null;
  const draw = async () => {
    if (!s.babyArtDesc.trim()) return onError({ text: '어떤 아기인지 한 줄로 적어 주세요.', bad: true });
    setBusy(true);
    try {
      const [top, bottom] = OUTFITS[s.babyOutfit % OUTFITS.length]!;
      patch({ babyCharacter: await drawBabyArt(s.babyArtDesc, top, bottom, s.hat) });
      onError({ text: 'AI 캐릭터를 만들었어요', bad: false });
    } catch (e) { onError({ text: (e as Error).message, bad: true }); }
    setBusy(false);
  };
  return (
    <div className="ai-art">
      <b>AI로 아이 캐릭터 그리기</b>
      <label>어떤 아기인가요?
        <input value={s.babyArtDesc} maxLength={120} placeholder="볼이 통통, 짧은 배냇머리, 웃으면 눈이 반달" onChange={(e) => patch({ babyArtDesc: e.target.value })} />
      </label>
      <p className="hint">아이 사진은 보내지 않고 이 설명과 고른 한복 색, 머리 장식으로 그려요. 30초쯤 걸려요.</p>
      <button className="btn ai" disabled={busy} onClick={() => void draw()}>{busy ? 'AI가 그리는 중이에요' : s.babyCharacter ? 'AI로 다시 그리기' : 'AI로 그리기'}</button>
    </div>
  );
}

function BackgroundAi({ s, patch, onError }: { s: PartySettings; patch: Patch; onError: OnError }) {
  const ai = useAi();
  const [style, setStyle] = useState('storybook');
  const [busy, setBusy] = useState(false);
  if (!ai || !s.background) return null;
  const run = async () => {
    setBusy(true);
    try {
      const original = s.backgroundOriginal ?? s.background!;
      patch({ background: await restyleBackground(original, style), backgroundOriginal: original });
      onError({ text: '배경을 그림으로 바꿨어요', bad: false });
    } catch (e) { onError({ text: (e as Error).message, bad: true }); }
    setBusy(false);
  };
  return (
    <div className="ai-art">
      <Choice label="AI로 그림처럼 바꾸기" value={style} options={BG_STYLE_NAMES} onChange={setStyle} />
      <div className="row">
        <button className="btn ai" disabled={busy} onClick={() => void run()}>{busy ? 'AI가 그리는 중이에요' : '그림으로 바꾸기'}</button>
        {s.backgroundOriginal && <button className="btn quiet" onClick={() => patch({ background: s.backgroundOriginal, backgroundOriginal: null })}>원본 사진으로</button>}
      </div>
      <p className="hint">사람 얼굴이 보이는 사진은 보내지 않아요. 행사장이나 풍경 사진을 써 주세요.</p>
    </div>
  );
}

function PhotoField({ label, help, value, max, onChange, onError }: {
  label: string; help: string; value: Blob | null; max: number; onChange: (b: Blob | null) => void; onError: OnError;
}) {
  const url = useBlobUrl(value);
  return (
    <div className="photo-field">
      <label className="photo-drop">
        {url ? <img src={url} alt={label} /> : <span>사진 고르기</span>}
        <input type="file" accept="image/*" aria-label={label} onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try { onChange(await shrinkImage(f, max)); } catch (err) { onError({ text: (err as Error).message, bad: true }); }
        }} />
      </label>
      <div><b>{label}</b><p className="hint">{help}</p>{value && <button className="link" onClick={() => onChange(null)}>사진 지우기</button>}</div>
    </div>
  );
}

const MAX_SOUND = 20 * 1024 * 1024;
function SoundField({ label, help, value, record, onChange, onError }: {
  label: string; help: string; value: Blob | null; record?: boolean; onChange: (b: Blob | null) => void; onError: OnError;
}) {
  const url = useBlobUrl(value);
  const rec = useRef<MediaRecorder | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => () => { if (rec.current?.state === 'recording') rec.current.stop(); }, []);

  const toggle = async () => {
    if (on) return rec.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setOn(false);
        if (parts.length) onChange(new Blob(parts, { type: r.mimeType }));
      };
      r.start();
      rec.current = r;
      setOn(true);
      setTimeout(() => r.state === 'recording' && r.stop(), 10000);
    } catch { onError({ text: '마이크를 쓸 수 없어요. 폰으로 녹음한 파일을 올려 주세요.', bad: true }); }
  };
  return (
    <div className="sound-field">
      <div><b>{label}</b><p className="hint">{help}</p></div>
      {url && <audio src={url} controls />}
      <div className="row">
        <label className="btn quiet file">{value ? '파일 바꾸기' : '파일 올리기'}
          <input type="file" accept="audio/*,.m4a,.mp3,.wav" onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (f.size > MAX_SOUND) return onError({ text: '20MB보다 작은 파일을 올려 주세요.', bad: true });
            onChange(new Blob([f], { type: f.type || 'audio/mpeg' }));
          }} /></label>
        {record && <button className={`btn quiet ${on ? 'recording' : ''}`} onClick={() => void toggle()}>{on ? '녹음 끝내기' : '바로 녹음'}</button>}
        {value && <button className="link" onClick={() => onChange(null)}>지우기</button>}
      </div>
    </div>
  );
}


/** 사회자 폰을 리모컨으로 미리 연결해 두는 QR */
function RemoteSetup() {
  const origin = usePhoneOrigin();
  const [key, setKey] = useState(remoteKey);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const url = remoteUrl(origin, key);
  useEffect(() => { void QRCode.toString(url, { type: 'svg', margin: 0, color: { dark: '#1f3a6e' } }).then(setQr); }, [url]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* 복사가 막힌 브라우저 */ }
  };
  const renew = () => {
    if (confirm('리모컨 주소를 새로 만들까요? 예전 QR로 연 리모컨은 더 이상 움직이지 않아요.')) setKey(renewRemoteKey());
  };
  return (
    <div className="remote-setup">
      <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
      <div>
        <p>사회자 폰 카메라로 찍어 두면, 이 PC에서 방을 만드는 순간 폰에 진행 버튼이 나와요. 게임 선택, 다음 문제, 정답 공개, 사진 찍기까지 폰으로 할 수 있어요.</p>
        <p className="hint">이 PC의 진행 화면과 짝이 맞는 주소예요. 다른 사람에게 보여 주지 마세요.</p>
        <div className="row">
          <a className="btn quiet" href={url} target="_blank" rel="noreferrer">리모컨 열기</a>
          <button type="button" className="btn quiet" onClick={() => void copy()}>{copied ? '복사했어요' : '주소 복사'}</button>
          <button type="button" className="btn quiet" onClick={renew}>새 주소 만들기</button>
        </div>
      </div>
    </div>
  );
}
