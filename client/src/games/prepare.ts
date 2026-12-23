/** 게임 메뉴, 준비가 됐는지 검사, 서버로 보낼 준비 내용 만들기 */
import type { GameKind } from '../../../shared/games.ts';
import type { PartySettings, QuizQuestion } from '../lib/settings';
import { josa } from './common';

export type MenuKind = 'race' | GameKind;

export const GAMES: { kind: MenuKind; title: [string, string, string]; about: (baby: string) => string }[] = [
  { kind: 'race', title: ['달려라', '달래줘라', '안아줘라'], about: (b) => `좌우 버튼으로 달려서 가장 먼저 ${b}를 안아요.` },
  { kind: 'pick', title: ['이거일까', '저거일까', '나의 첫물건은'], about: (b) => `${b}가 돌잡이로 무엇을 잡을지 맞혀요.` },
  { kind: 'quiz', title: ['맞춰봐라', '누가제일', '잘아나'], about: (b) => `${b} 퀴즈. 틀리면 탈락, 마지막 한 명이 우승해요.` },
  { kind: 'months', title: ['이때인가', '많이컸네', '우리아기'], about: (b) => `사진 속 ${b}가 몇 개월 때인지 맞혀요.` },
  { kind: 'rattle', title: ['우쭈쭈', '딸랑딸랑', '여기보세요'], about: (b) => `재롱을 부려 ${b}의 눈길을 끌어요. 고르는 건 ${b} 마음!` },
  { kind: 'lotto', title: ['행운의아기', '나에게도', '행운의번호를'], about: (b) => `와 주셔서 고마워요. ${josa(b, '이가')} 행운의 번호를 골라 드려요.` },
];
/** 게임을 열 때 외치는 설명 세 줄 */
export function gameRules(kind: MenuKind, baby: string): string[] {
  const b = baby;
  return {
    race: ['왼쪽, 오른쪽 버튼을 번갈아 누르면 달려요', '한쪽만 누르면 그쪽으로 휘어요', `가장 먼저 도착하면 ${josa(b, '을를')} 안아요!`],
    pick: ['폰에서 물건을 하나 골라요', `${josa(b, '이가')} 무엇을 잡는지 지켜봐요`, '맞힌 사람 모두 축하해요!'],
    quiz: [`폰에 나오는 ${b} 문제를 맞혀요`, '틀리면 바로 탈락!', '마지막 한 명이 우승!'],
    months: [`사진 속 ${josa(b, '이가')} 몇 개월인지 맞혀요`, '틀리면 바로 탈락!', '마지막 한 명이 우승!'],
    rattle: ['폰 버튼으로 재롱을 부려요', `${josa(b, '이가')} 이리저리 기어 다녀요`, `${josa(b, '이가')} 고른 한 명이 당첨!`],
    lotto: [`${josa(b, '이가')} 공을 던지면 번호가 나와요`, '모두 다섯 줄을 뽑아요', '폰에도 똑같이 나와요. 당첨되면 꼭 알려 주세요!'],
  }[kind];
}

export const gameTitle = (k: MenuKind) => GAMES.find((g) => g.kind === k)!.title.join(' ');

/** 문제 하나에서 고칠 점. 없으면 빈 문자열 */
export function quizProblem(q: QuizQuestion): string {
  if (!q.text.trim() && !q.photo) return '질문을 적어 주세요.';
  if (q.mode === 'text') return q.answers.split(',').some((a) => a.trim()) ? '' : '정답을 적어 주세요.';
  if (q.options.length < 2) return '보기를 두 개 이상 넣어 주세요.';
  const empty = q.options.findIndex((o) => !o.text.trim() && !o.photo && !o.sound);
  if (empty >= 0) return `${empty + 1}번 보기에 글자, 사진, 소리 중 하나를 넣어 주세요.`;
  return q.correct < q.options.length ? '' : '정답 보기를 골라 주세요.';
}

/** 시작할 수 없으면 이유를, 할 수 있으면 빈 문자열 */
export function notReady(kind: MenuKind, s: PartySettings): string {
  if (kind === 'pick') return s.pick.items.filter((i) => i.name.trim()).length >= 2 ? '' : '꾸미기에서 돌잡이 물건을 넣어 주세요.';
  if (kind === 'quiz') return s.quiz.questions.some((q) => !quizProblem(q)) ? '' : '꾸미기에서 퀴즈를 넣어 주세요.';
  if (kind === 'months') return s.months.photos.length ? '' : '꾸미기에서 아이 사진을 넣어 주세요.';
  return '';
}

export async function buildSetup(kind: GameKind, s: PartySettings, upload: (b: Blob) => Promise<string>): Promise<unknown> {
  const img = (b: Blob | null) => (b ? upload(b) : Promise.resolve(''));
  if (kind === 'pick') {
    const items = s.pick.items.filter((i) => i.name.trim());
    return { items: await Promise.all(items.map(async (i) => ({ name: i.name, meaning: i.meaning, icon: i.icon, img: await img(i.photo) }))) };
  }
  if (kind === 'quiz') {
    const qs = s.quiz.questions.filter((q) => !quizProblem(q));
    return {
      tie: s.quiz.tie,
      questions: await Promise.all(qs.map(async (q) => ({
        text: q.text, img: await img(q.photo), mode: q.mode, correct: q.correct,
        answers: q.answers.split(',').map((a) => a.trim()).filter(Boolean),
        options: await Promise.all(q.options.map(async (o) => ({ text: o.text, img: await img(o.photo), sound: !!o.sound }))),
      }))),
    };
  }
  if (kind === 'months') {
    return { tie: s.months.tie, questions: await Promise.all(s.months.photos.map(async (p) => ({ img: await img(p.photo), month: p.month }))) };
  }
  return {};
}

/** 소리 보기는 사회자 PC에서만 튼다. 서버로 보낸 순서 그대로 찾는다 */
export function quizSound(s: PartySettings, no: number, option: number): Blob | null {
  return s.quiz.questions.filter((q) => !quizProblem(q))[no - 1]?.options[option]?.sound ?? null;
}
