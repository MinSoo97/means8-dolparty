/** 배경음악·아이 목소리·효과음. 올린 파일이 없으면 직접 만든 소리로 대신한다 */
let ctx: AudioContext | null = null;
let master: GainNode;
let muted = false;
let bgmEl: HTMLAudioElement | null = null;
let bgmUrl = '';
let bgmVol = 0.5;
let tuneTimer: ReturnType<typeof setInterval> | null = null;

/** 브라우저 정책상 첫 클릭 안에서 불러야 소리가 난다 */
export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
  }
  void ctx.resume();
}
/** 브라우저 음성으로 외친다. 한국어 음성이 없는 기기에서는 조용히 넘어간다 */
export function shout(text: string): void {
  const s = globalThis.speechSynthesis;
  if (muted || !s) return;
  const voice = s.getVoices().find((v) => v.lang.startsWith('ko'));
  if (!voice) return;
  s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 1.15;
  u.pitch = 1.35;
  s.speak(u);
}
export function stopShout(): void {
  globalThis.speechSynthesis?.cancel();
}

export function setMuted(m: boolean): void {
  muted = m;
  if (m) stopShout();
  if (ctx) master.gain.value = m ? 0 : 1;
  if (bgmEl) bgmEl.muted = m;
}

export function startBgm(file: Blob | null, volume: number, fast = false): void {
  stopBgm();
  bgmVol = volume;
  if (file) {
    bgmUrl = URL.createObjectURL(file);
    bgmEl = new Audio(bgmUrl);
    bgmEl.loop = true;
    bgmEl.volume = volume;
    bgmEl.muted = muted;
    void bgmEl.play().catch(() => {});
  } else if (ctx) {
    playTune(fast ? 0.15 : 0.23);
  }
}
export function stopBgm(): void {
  bgmEl?.pause();
  bgmEl = null;
  if (bgmUrl) URL.revokeObjectURL(bgmUrl);
  bgmUrl = '';
  if (tuneTimer) clearInterval(tuneTimer);
  tuneTimer = null;
}

/** 오르골풍 기본 배경음악(자작 멜로디, 5음계) */
const MELODY = [0, 2, 4, 7, 4, 2, 4, -1, 7, 9, 7, 4, 2, 4, 0, -1, 4, 7, 9, 12, 9, 7, 4, -1, 2, 4, 7, 4, 2, 0, 0, -1];
const BASS = [0, 0, 5, 5, 0, 0, 7, 0];
function playTune(beat: number): void {
  let i = 0;
  let at = ctx!.currentTime + 0.1;
  tuneTimer = setInterval(() => {
    while (at < ctx!.currentTime + 0.5) {
      const n = MELODY[i % MELODY.length]!;
      if (n >= 0) note(523.25 * 2 ** (n / 12), at, 0.5, 0.16 * bgmVol, 'triangle');
      if (i % 4 === 0) note(130.8 * 2 ** (BASS[(i / 4) % BASS.length]! / 12), at, 0.7, 0.2 * bgmVol, 'sine');
      at += beat;
      i++;
    }
  }, 150);
}

function note(freq: number, at: number, len: number, vol: number, type: OscillatorType, slideTo?: number): void {
  if (!ctx || vol <= 0) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + len);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(master);
  o.start(at);
  o.stop(at + len + 0.05);
}

export function playClip(file: Blob): void {
  const url = URL.createObjectURL(file);
  const a = new Audio(url);
  a.muted = muted;
  a.onended = () => URL.revokeObjectURL(url);
  if (bgmEl) bgmEl.volume = bgmVol * 0.35; // 아이 목소리가 잘 들리게 배경음을 낮춘다
  setTimeout(() => { if (bgmEl) bgmEl.volume = bgmVol; }, 3500);
  void a.play().catch(() => {});
}
export function babyCry(file: Blob | null): void {
  if (file) return playClip(file);
  if (!ctx) return;
  const t = ctx.currentTime;
  note(560, t, 0.4, 0.14, 'triangle', 420);
  note(600, t + 0.5, 0.55, 0.14, 'triangle', 400);
}
export function babyLaugh(file: Blob | null): void {
  if (file) return playClip(file);
  if (!ctx) return;
  for (let i = 0; i < 5; i++) note(720 + (i % 2) * 130, ctx.currentTime + i * 0.13, 0.13, 0.16, 'triangle', 900);
}
export function sfx(kind: 'ready' | 'start' | 'goal' | 'join' | 'ding' | 'buzz' | 'pop'): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kind === 'ready') for (let i = 0; i < 3; i++) note(392, t + i * 1, 0.25, 0.25, 'square');
  if (kind === 'start') { note(784, t, 0.7, 0.28, 'square'); note(1174, t, 0.7, 0.16, 'square'); }
  if (kind === 'goal') [523, 659, 784, 1046].forEach((f, i) => note(f, t + i * 0.1, 0.5, 0.22, 'triangle'));
  if (kind === 'ding') { note(988, t, 0.35, 0.2, 'sine'); note(1318, t + 0.12, 0.5, 0.2, 'sine'); }
  if (kind === 'buzz') { note(180, t, 0.5, 0.18, 'square', 120); }
  if (kind === 'pop') note(620, t, 0.08, 0.06, 'sine', 900);
  if (kind === 'join') { note(880, t, 0.12, 0.1, 'sine'); note(1318, t + 0.08, 0.16, 0.1, 'sine'); }
}
