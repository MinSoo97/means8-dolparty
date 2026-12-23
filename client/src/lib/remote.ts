/**
 * 사회자 폰 리모컨.
 * 사회자 화면에 보이는 버튼을 그대로 모아 리모컨에 보내고, 리모컨에서 누르면 같은 버튼을 대신 누른다.
 * 그래서 게임마다 리모컨 화면을 따로 만들 필요가 없다.
 */
import type { Socket } from 'socket.io-client';
import { REMOTE_KEY_RE, type RemoteButton, type RemoteView } from '../../../shared/extras.ts';

const KEY = 'dol-party-remote';
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function makeKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((b) => CHARS[b % CHARS.length]).join('');
}

/** 이 PC(브라우저)의 리모컨 열쇠. 없으면 만든다 */
export function remoteKey(): string {
  let k = '';
  try { k = localStorage.getItem(KEY) ?? ''; } catch { /* 저장이 막힌 브라우저 */ }
  if (!REMOTE_KEY_RE.test(k)) {
    k = makeKey();
    try { localStorage.setItem(KEY, k); } catch { /* 이번 창에서만 쓴다 */ }
  }
  return k;
}

/** 새 열쇠로 바꾼다. 예전 QR로 연 리모컨은 더 이상 움직이지 않는다 */
export function renewRemoteKey(): string {
  const k = makeKey();
  try { localStorage.setItem(KEY, k); } catch { /* 이번 창에서만 쓴다 */ }
  return k;
}

export const remoteUrl = (origin: string, key: string) => `${origin}/remote#k=${key}`;
export const REMOTE_STORAGE_KEY = KEY;

const SELECTOR = 'button, [data-remote-label]';

function labelOf(el: HTMLElement): string {
  // innerText는 줄바꿈한 글자(span)도 띄어 준다
  const raw = el.dataset.remoteLabel || el.getAttribute('aria-label') || el.querySelector('b')?.innerText || el.innerText || el.textContent || '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** 사회자 화면의 버튼을 리모컨과 이어 준다. 멈출 때 부르는 함수를 돌려준다 */
export function startRemoteBridge(sock: Socket): () => void {
  const ids = new WeakMap<Element, number>();
  const byId = new Map<number, HTMLElement>();
  let next = 1;
  let last = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  const collect = () => {
    timer = null;
    byId.clear();
    const buttons: RemoteButton[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(SELECTOR)) {
      if (el.closest('[data-remote="off"]') || (el as HTMLButtonElement).disabled || !el.getClientRects().length) continue;
      const label = labelOf(el);
      if (!label) continue;
      let id = ids.get(el);
      if (!id) { id = next++; ids.set(el, id); }
      byId.set(id, el);
      buttons.push({
        id, label, main: el.classList.contains('main') || el.hasAttribute('data-remote-main'),
        group: el.closest<HTMLElement>('[data-remote-group]')?.dataset.remoteGroup ?? '',
      });
    }
    const titleEl = document.querySelector<HTMLElement>('[data-remote-title]') ?? [...document.querySelectorAll<HTMLElement>('h1')].find((h) => h.getClientRects().length);
    const view: RemoteView = { title: (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80), buttons };
    const json = JSON.stringify(view);
    if (json !== last) { last = json; sock.emit('host:remote', view); }
  };
  const soon = () => { if (!timer) timer = setTimeout(collect, 150); };

  const watch = new MutationObserver(soon);
  watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'class', 'open', 'hidden'] });
  const every = setInterval(soon, 2000);
  const press = (id: number) => {
    const el = byId.get(id);
    if (el?.isConnected) el.click();
    soon();
  };
  const again = () => { last = ''; soon(); };
  sock.on('remote:press', press);
  sock.on('connect', again);
  soon();
  return () => {
    watch.disconnect();
    clearInterval(every);
    if (timer) clearTimeout(timer);
    sock.off('remote:press', press);
    sock.off('connect', again);
  };
}
