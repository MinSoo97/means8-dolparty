import { useEffect, useState } from 'react';
import type { MyMessage } from '../../../shared/extras.ts';
import { MSG_MAX, MSG_PER_PERSON } from '../../../shared/extras.ts';

/** 하객 폰: 아기에게 축하 메시지 남기기 */
export function MessageBox({ baby, mine, big, send }: {
  baby: string; mine: MyMessage[]; big: boolean; send: (text: string) => Promise<string | null>;
}) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const left = MSG_PER_PERSON - mine.length;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const r = await send(t);
    setBusy(false);
    if (r) return setErr(r);
    setErr('');
    setText('');
    navigator.vibrate?.(20);
  };
  return (
    <section className={`msg-box ${big ? 'big' : ''}`} aria-label="축하 메시지">
      <h2>{baby}에게 축하 메시지</h2>
      {left > 0
        ? <form onSubmit={(e) => void submit(e)}>
            <textarea value={text} maxLength={MSG_MAX} rows={big ? 4 : 2} placeholder="생일 축하해! 건강하게 자라렴" aria-label="축하 메시지"
              onChange={(e) => setText(e.target.value)} />
            <div className="msg-row">
              <span>{text.length}/{MSG_MAX} · {left}개 더 남길 수 있어요</span>
              <button className="btn main" disabled={!text.trim() || busy}>{busy ? '보내는 중' : '보내기'}</button>
            </div>
          </form>
        : <p className="hint">메시지를 모두 남겼어요. 고마워요!</p>}
      {err && <p className="notice bad" role="alert">{err}</p>}
      {mine.length > 0 && (
        <ul className="msg-mine">
          {mine.map((m) => <li key={m.id} className={m.hidden ? 'off' : ''}>{m.text}{m.hidden && <small>큰 화면에는 나오지 않아요</small>}</li>)}
        </ul>
      )}
    </section>
  );
}

/** 하객 폰: 사회자가 찍은 단체 사진 받기 */
export function PhotoCard({ url, baby }: { url: string; baby: string }) {
  const [view, setView] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => () => { if (view) URL.revokeObjectURL(view); }, [view]);
  const save = async () => {
    setErr('');
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `${baby}_돌잔치_단체사진.jpg`, { type: blob.type || 'image/jpeg' });
      // 폰이 지원하면 공유 창(사진 저장)을 바로 연다
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
      }
      setView(URL.createObjectURL(blob));
    } catch { setErr('사진을 불러오지 못했어요. 잠시 후 다시 눌러 주세요.'); }
  };
  return (
    <section className="photo-card" aria-label="단체 사진">
      <h2>단체 사진이 도착했어요</h2>
      <img src={url} alt="돌잔치 단체 사진" />
      <button className="btn main" onClick={() => void save()}>사진 저장하기</button>
      {err && <p className="notice bad">{err}</p>}
      {view && (
        <div className="ticket-view" role="dialog" aria-label="단체 사진">
          <img src={view} alt="돌잔치 단체 사진" />
          <p>사진을 길게 눌러 사진첩에 저장하세요</p>
          <div className="row">
            <a className="btn quiet" href={view} download={`${baby}_돌잔치_단체사진.jpg`}>파일로 받기</a>
            <button className="btn main" onClick={() => setView('')}>닫기</button>
          </div>
        </div>
      )}
    </section>
  );
}
