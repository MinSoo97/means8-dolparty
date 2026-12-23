import { useEffect, useState } from 'react';
import { Choice } from '../components/Form';
import { quizProblem } from '../games/prepare';
import { shrinkImage } from '../lib/image';
import {
  nick, PICK_ICONS, uid, useBlobUrl,
  type MonthPhoto, type PartySettings, type PickItemSetting, type QuizOption, type QuizQuestion, type Tie,
} from '../lib/settings';

type Patch = (p: Partial<PartySettings>) => void;
type OnError = (s: { text: string; bad: boolean }) => void;
interface Props { s: PartySettings; patch: Patch; onError: OnError }

async function photoFrom(f: File | undefined, onError: OnError): Promise<Blob | null> {
  if (!f) return null;
  try { return await shrinkImage(f, 1280); } catch (e) { onError({ text: (e as Error).message, bad: true }); return null; }
}

/** 작은 사진 칸: 누르면 고르기, 있으면 미리보기 */
function Thumb({ value, label, onChange, onError, empty }: {
  value: Blob | null; label: string; onChange: (b: Blob | null) => void; onError: OnError; empty?: string;
}) {
  const url = useBlobUrl(value);
  return (
    <span className="thumb">
      <label className="thumb-pick">
        {url ? <img src={url} alt={label} /> : <span>{empty ?? '사진'}</span>}
        <input type="file" accept="image/*" aria-label={label} onChange={async (e) => {
          const b = await photoFrom(e.target.files?.[0], onError);
          e.target.value = '';
          if (b) onChange(b);
        }} />
      </label>
      {value && <button type="button" className="thumb-x" aria-label={`${label} 지우기`} onClick={() => onChange(null)}>×</button>}
    </span>
  );
}

const TIE: [Tie, string][] = [['all', '공동 우승'], ['host', '사회자가 한 명 고르기']];

// ───────── 돌잡이 ─────────

export function PickEditor({ s, patch, onError }: Props) {
  const items = s.pick.items;
  const set = (next: PickItemSetting[]) => patch({ pick: { ...s.pick, items: next } });
  const edit = (i: number, p: Partial<PickItemSetting>) => set(items.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <>
      <p className="hint">하객 폰에 이 물건들이 나와요. 실제 돌잡이 상에 올릴 물건 사진을 찍어 넣으면 가장 좋아요.</p>
      <ul className="item-list">
        {items.map((it, i) => (
          <li key={it.id}>
            <Thumb value={it.photo} label={`${it.name || '물건'} 사진`} empty={it.icon} onChange={(photo) => edit(i, { photo })} onError={onError} />
            {!it.photo && (
              <select value={it.icon} aria-label="그림" onChange={(e) => edit(i, { icon: e.target.value })}>
                {PICK_ICONS.map((x) => <option key={x}>{x}</option>)}
              </select>
            )}
            <input value={it.name} maxLength={12} placeholder="물건 이름" aria-label="물건 이름" onChange={(e) => edit(i, { name: e.target.value })} />
            <input value={it.meaning} maxLength={20} placeholder="뜻 (예: 공부를 잘해요)" aria-label="뜻" onChange={(e) => edit(i, { meaning: e.target.value })} />
            <button type="button" className="link" onClick={() => set(items.filter((_, k) => k !== i))}>빼기</button>
          </li>
        ))}
      </ul>
      {items.length < 12 && (
        <button type="button" className="btn quiet" onClick={() => set([...items, { id: uid(), name: '', meaning: '', icon: '🎁', photo: null }])}>물건 더하기</button>
      )}
      <Prize value={s.pick.prize} onChange={(prize) => patch({ pick: { ...s.pick, prize } })} who="맞힌 사람" />
    </>
  );
}

// ───────── 퀴즈 ─────────

const blankOption = (): QuizOption => ({ text: '', photo: null, sound: null });

function examples(baby: string): QuizQuestion[] {
  const four = () => [0, 1, 2, 3].map(blankOption);
  return [
    { id: uid(), text: `${baby}의 태명은?`, photo: null, mode: 'choice', answers: '', correct: 0,
      options: ['꼬물이', '떡상이', '빵빵이', '하양이'].map((text) => ({ ...blankOption(), text })) },
    { id: uid(), text: `${baby}의 울음소리는?`, photo: null, mode: 'choice', answers: '', correct: 0, options: four() },
    { id: uid(), text: `우리 ${baby}는 어디에 있을까요?`, photo: null, mode: 'choice', answers: '', correct: 0, options: four() },
    { id: uid(), text: `${baby}가 처음 한 말은?`, photo: null, mode: 'text', answers: '엄마', correct: 0, options: [] },
  ];
}

export function QuizEditor({ s, patch, onError }: Props) {
  const qs = s.quiz.questions;
  const set = (questions: QuizQuestion[]) => patch({ quiz: { ...s.quiz, questions } });
  const edit = (i: number, p: Partial<QuizQuestion>) => set(qs.map((q, k) => (k === i ? { ...q, ...p } : q)));
  const move = (i: number, d: number) => {
    const next = [...qs];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    set(next);
  };
  return (
    <>
      <p className="hint">문제는 적은 순서대로 나와요. 틀린 사람은 탈락하고, 한 명이 남으면 게임이 끝나요.</p>
      {qs.map((q, i) => (
        <QuestionCard key={q.id} q={q} no={i + 1} onError={onError}
          onChange={(p) => edit(i, p)} onRemove={() => set(qs.filter((_, k) => k !== i))}
          onUp={i > 0 ? () => move(i, -1) : undefined} onDown={i < qs.length - 1 ? () => move(i, 1) : undefined} />
      ))}
      <div className="row">
        {qs.length < 40 && <button type="button" className="btn quiet" onClick={() => set([...qs, { id: uid(), text: '', photo: null, mode: 'choice', answers: '', correct: 0, options: [0, 1, 2, 3].map(blankOption) }])}>문제 더하기</button>}
        <button type="button" className="btn quiet" onClick={() => set([...qs, ...examples(nick(s.babyName))].slice(0, 40))}>예시 문제 넣기</button>
      </div>
      <Choice label="마지막 문제까지 여러 명이 남으면" value={s.quiz.tie} options={TIE} onChange={(tie) => patch({ quiz: { ...s.quiz, tie } })} />
      <Prize value={s.quiz.prize} onChange={(prize) => patch({ quiz: { ...s.quiz, prize } })} who="우승자" />
    </>
  );
}

function QuestionCard({ q, no, onChange, onRemove, onUp, onDown, onError }: {
  q: QuizQuestion; no: number; onChange: (p: Partial<QuizQuestion>) => void; onRemove: () => void;
  onUp?: () => void; onDown?: () => void; onError: OnError;
}) {
  const problem = quizProblem(q);
  const opt = (i: number, p: Partial<QuizOption>) => onChange({ options: q.options.map((o, k) => (k === i ? { ...o, ...p } : o)) });
  return (
    <fieldset className="qcard">
      <legend>{no}번 문제</legend>
      <div className="qhead">
        <Thumb value={q.photo} label={`${no}번 문제 사진`} empty="문제 사진" onChange={(photo) => onChange({ photo })} onError={onError} />
        <input value={q.text} maxLength={80} placeholder="질문" aria-label={`${no}번 질문`} onChange={(e) => onChange({ text: e.target.value })} />
      </div>
      <Choice label="답하는 방법" value={q.mode} options={[['choice', '보기 고르기'], ['text', '직접 쓰기']]} onChange={(mode) => onChange({
        mode, options: mode === 'choice' && q.options.length < 2 ? [0, 1, 2, 3].map(blankOption) : q.options,
      })} />
      {q.mode === 'text'
        ? <label>정답 <span className="hint">여러 개면 쉼표로 나눠요. 띄어쓰기는 상관없어요.</span>
            <input value={q.answers} maxLength={80} placeholder="꼬물이, 꼬물" onChange={(e) => onChange({ answers: e.target.value })} /></label>
        : <ol className="options">
            {q.options.map((o, i) => (
              <li key={i} className={q.correct === i ? 'is-right' : ''}>
                <label className="right-pick"><input type="radio" name={`right-${q.id}`} checked={q.correct === i} onChange={() => onChange({ correct: i })} />정답</label>
                <input value={o.text} maxLength={30} placeholder={`${i + 1}번 보기`} aria-label={`${i + 1}번 보기`} onChange={(e) => opt(i, { text: e.target.value })} />
                <Thumb value={o.photo} label={`${i + 1}번 보기 사진`} onChange={(photo) => opt(i, { photo })} onError={onError} />
                <SoundPick value={o.sound} label={`${i + 1}번 보기 소리`} onChange={(sound) => opt(i, { sound })} onError={onError} />
                {q.options.length > 2 && <button type="button" className="link" onClick={() => onChange({
                  options: q.options.filter((_, k) => k !== i), correct: q.correct > i ? q.correct - 1 : q.correct === i ? 0 : q.correct,
                })}>빼기</button>}
              </li>
            ))}
            {q.options.length < 6 && <li><button type="button" className="link" onClick={() => onChange({ options: [...q.options, blankOption()] })}>보기 더하기</button></li>}
          </ol>}
      {problem && <p className="notice bad">{problem} 고치기 전에는 이 문제를 건너뛰어요.</p>}
      <div className="row">
        {onUp && <button type="button" className="link" onClick={onUp}>위로</button>}
        {onDown && <button type="button" className="link" onClick={onDown}>아래로</button>}
        <button type="button" className="link" onClick={onRemove}>문제 지우기</button>
      </div>
    </fieldset>
  );
}

function SoundPick({ value, label, onChange, onError }: { value: Blob | null; label: string; onChange: (b: Blob | null) => void; onError: OnError }) {
  const url = useBlobUrl(value);
  const [play, setPlay] = useState<HTMLAudioElement | null>(null);
  useEffect(() => () => play?.pause(), [play]);
  return (
    <span className="sound-pick">
      {value
        ? <>
            <button type="button" className="chip" onClick={() => { play?.pause(); const a = new Audio(url); void a.play(); setPlay(a); }}>소리 듣기</button>
            <button type="button" className="thumb-x" aria-label={`${label} 지우기`} onClick={() => onChange(null)}>×</button>
          </>
        : <label className="chip file">소리
            <input type="file" accept="audio/*,.m4a,.mp3,.wav" aria-label={label} onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 8 * 1024 * 1024) return onError({ text: '8MB보다 작은 소리 파일을 올려 주세요.', bad: true });
              onChange(new Blob([f], { type: f.type || 'audio/mpeg' }));
            }} />
          </label>}
    </span>
  );
}

// ───────── 개월 사진 ─────────

export function MonthsEditor({ s, patch, onError }: Props) {
  const photos = s.months.photos;
  const set = (next: MonthPhoto[]) => patch({ months: { ...s.months, photos: next } });
  return (
    <>
      <p className="hint">사진마다 몇 개월 때인지 골라 주세요. 게임에서는 순서를 섞어서 나와요.</p>
      <ul className="month-grid">
        {photos.map((p, i) => (
          <MonthCard key={p.id} p={p} onMonth={(month) => set(photos.map((x, k) => (k === i ? { ...x, month } : x)))} onRemove={() => set(photos.filter((_, k) => k !== i))} />
        ))}
        {photos.length < 24 && (
          <li>
            <label className="photo-drop add">사진 더하기
              <input type="file" accept="image/*" multiple aria-label="개월 사진 더하기" onChange={async (e) => {
                const files = [...(e.target.files ?? [])].slice(0, 24 - photos.length);
                e.target.value = '';
                const added: MonthPhoto[] = [];
                for (const f of files) {
                  const photo = await photoFrom(f, onError);
                  if (photo) added.push({ id: uid(), photo, month: Math.min(12, photos.length + added.length + 1) });
                }
                set([...photos, ...added]);
              }} />
            </label>
          </li>
        )}
      </ul>
      <Choice label="마지막 사진까지 여러 명이 남으면" value={s.months.tie} options={TIE} onChange={(tie) => patch({ months: { ...s.months, tie } })} />
      <Prize value={s.months.prize} onChange={(prize) => patch({ months: { ...s.months, prize } })} who="우승자" />
    </>
  );
}

function MonthCard({ p, onMonth, onRemove }: { p: MonthPhoto; onMonth: (m: number) => void; onRemove: () => void }) {
  const url = useBlobUrl(p.photo);
  return (
    <li>
      <img src={url} alt={`${p.month}개월 사진`} />
      <div className="row">
        <select value={p.month} aria-label="몇 개월" onChange={(e) => onMonth(Number(e.target.value))}>
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}개월</option>)}
        </select>
        <button type="button" className="link" onClick={onRemove}>빼기</button>
      </div>
    </li>
  );
}

// ───────── 딸랑딸랑 ─────────

export function RattleEditor({ s, patch }: Props) {
  return (
    <>
      <p className="hint">아기는 20~30초 사이 아무도 모르는 시간 동안 이 사람 저 사람에게 가려다 말다가 한 명을 골라요. 누가 뽑힐지는 운이지만, 버튼을 많이 누른 사람이 조금 더 유리해요.</p>
      <Prize value={s.rattle.prize} onChange={(prize) => patch({ rattle: { ...s.rattle, prize } })} who="뽑힌 사람" />
    </>
  );
}

function Prize({ value, onChange, who }: { value: string; onChange: (v: string) => void; who: string }) {
  return <label>{who} 선물<input value={value} maxLength={20} placeholder="비워 두면 안 보여요" onChange={(e) => onChange(e.target.value)} /></label>;
}
