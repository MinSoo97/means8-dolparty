/**
 * 관리자 페이지 API. 비밀번호는 환경변수 ADMIN_PASSWORD 하나뿐이고, 없으면 관리자 기능 전체가 꺼진다.
 * 로그인하면 12시간짜리 서명 쿠키를 준다(서버가 다시 켜지면 다시 로그인).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { aiUsage } from './cartoon.ts';
import { log, logsAfter } from './log.ts';
import type { Room } from './room.ts';

const TTL = 12 * 60 * 60 * 1000;
const SALT = randomBytes(16).toString('hex');
const startedAt = Date.now();
const COOKIE = 'dol_admin';

const password = () => process.env.ADMIN_PASSWORD ?? '';
const enabled = () => password().length > 0;
const sha = (s: string) => createHash('sha256').update(s).digest();
const sign = (exp: number) => createHmac('sha256', `${password()}:${SALT}`).update(String(exp)).digest('hex');

function cookieOf(req: express.Request): string {
  const m = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : '';
}
function authed(req: express.Request): boolean {
  if (!enabled()) return false;
  const [e, s] = cookieOf(req).split('.');
  const exp = Number(e);
  if (!s || !Number.isFinite(exp) || exp < Date.now()) return false;
  const want = sign(exp);
  return s.length === want.length && timingSafeEqual(Buffer.from(s), Buffer.from(want));
}

/** 비밀번호를 마구 넣어 보지 못하게: 접속 주소마다 10분에 5번까지 틀릴 수 있다 */
const fails = new Map<string, { n: number; until: number }>();
setInterval(() => { const now = Date.now(); for (const [k, v] of fails) if (v.until < now) fails.delete(k); }, 60_000).unref();

export function adminRoutes(app: express.Express, rooms: Map<string, Room>, close: (code: string) => boolean): void {
  const guard: express.RequestHandler = (req, res, next) => {
    if (!enabled()) return void res.status(503).json({ error: '관리자 비밀번호(ADMIN_PASSWORD)가 설정되지 않았어요.' });
    if (!authed(req)) return void res.status(401).json({ error: '다시 로그인해 주세요.' });
    // 다른 사이트에서 몰래 보내는 요청을 막는다(쿠키는 SameSite=Strict, 쓰기 요청은 머리글까지 확인)
    if (req.method !== 'GET' && req.get('x-admin') !== '1') return void res.status(403).json({ error: '잘못된 요청이에요.' });
    next();
  };

  app.get('/api/admin/status', (req, res) => void res.json({ enabled: enabled(), authed: authed(req) }));

  app.post('/api/admin/login', express.json({ limit: '2kb' }), (req, res) => {
    if (!enabled()) return void res.status(503).json({ error: '관리자 비밀번호(ADMIN_PASSWORD)가 설정되지 않았어요.' });
    const ip = req.ip ?? '';
    const f = fails.get(ip);
    if (f && f.n >= 5 && f.until > Date.now()) {
      return void res.status(429).json({ error: `너무 많이 틀렸어요. ${Math.ceil((f.until - Date.now()) / 60000)}분 뒤에 다시 해 주세요.` });
    }
    const given = String((req.body as { password?: unknown } | undefined)?.password ?? '');
    if (!timingSafeEqual(sha(given), sha(password()))) {
      fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 10 * 60 * 1000 });
      log('admin', `로그인 실패 (${ip})`, '', 'warn');
      return void res.status(401).json({ error: '비밀번호가 맞지 않아요.' });
    }
    fails.delete(ip);
    const exp = Date.now() + TTL;
    const secure = req.secure ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${exp}.${sign(exp)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${TTL / 1000}${secure}`);
    log('admin', `로그인 (${ip})`);
    res.json({ ok: true });
  });

  app.post('/api/admin/logout', (_req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0`);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', guard, (_req, res) => {
    const list = [...rooms.values()].map((r) => r.adminInfo()).sort((a, b) => b.touched - a.touched);
    const mem = process.memoryUsage();
    res.json({
      now: Date.now(), startedAt, node: process.version, memoryMb: Math.round(mem.rss / 1048576),
      rooms: list, ai: aiUsage(),
    });
  });

  app.get('/api/admin/logs', guard, (req, res) => void res.json(logsAfter(Number(req.query.after) || 0)));

  app.post('/api/admin/rooms/:code/close', guard, (req, res) => {
    const ok = close(String(req.params.code));
    if (ok) log('admin', '관리자가 방을 닫음', String(req.params.code), 'warn');
    res.status(ok ? 200 : 404).json(ok ? { ok } : { error: '방이 없어요.' });
  });
}
