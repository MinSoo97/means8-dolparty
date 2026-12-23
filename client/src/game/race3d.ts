/**
 * 달려라 달래줘라 안아줘라 — 2.5D 장면.
 * 길과 한복 몸통은 3D, 얼굴은 늘 카메라를 바라보는 종이 인형. 그래서 뒤에서 쫓아가도 얼굴이 보인다.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { curvature, TRACK_HALF } from '../../../shared/race.ts';
import type { Phase, PlayerInfo, RaceSnap, RaceStart, RankRow } from '../../../shared/types.ts';
import { defaultHead, hash, OUTFITS, SKIN } from '../lib/look';
export { hash };

export interface SceneAssets {
  eventName: string;
  /** 머리 장식까지 얹은 아이 얼굴 (256:352 비율) */
  babyHead: string;
  babyOutfit: number;
  /** 직접 올린 전신 캐릭터 */
  babyCharacter: string;
  mainPhoto: string;
}

const SAEKDONG = ['#f58a9b', '#ffd766', '#ffffff', '#86cdb9', '#8bb9e8', '#ffffff', '#c3a6e6', '#ffb27d'];
/** 화면 보간을 위해 서버보다 살짝 늦게 그린다(ms) */
const LAG = 130;
const BABY_AT = 13;

interface Actor {
  id: string;
  root: THREE.Group;
  hips: THREE.Group;
  arms: THREE.Mesh[];
  legs: THREE.Mesh[];
  head: THREE.Mesh;
  tag: THREE.Object3D;
  s: number; d: number; h: number; v: number; rank: number; bump: boolean;
  stride: number;
  /** 결승 뒤 자리까지 이동 0~1 */
  settle: number;
  fromS: number; fromD: number;
  seed: number;
}

interface Spot { pos: THREE.Vector3; angle: number; right: THREE.Vector3; fwd: THREE.Vector3 }

export class RaceScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 420);
  private actors: Actor[] = [];
  private byId = new Map<string, Actor>();
  private snaps: RaceSnap[] = [];
  private clock0 = 0;
  private phase: Phase = 'intro';
  private phaseAt = 0;
  private now = 0;
  private start: RaceStart;
  private line: { x: number; z: number; a: number }[] = [];
  private baby = new THREE.Group();
  private babyHead!: THREE.Mesh;
  private babyArms: THREE.Mesh[] = [];
  private balloon = new THREE.Group();
  private balloonFace!: THREE.Mesh;
  private hearts: THREE.Mesh[] = [];
  private confetti: THREE.InstancedMesh | null = null;
  private lookAt = new THREE.Vector3();
  private camS = 0;
  private winnerId = '';
  private raf = 0;
  private last = 0;
  private resize: ResizeObserver;
  private toon: THREE.Texture;
  private disposed = false;
  private loader = new THREE.TextureLoader();
  private box: HTMLElement;

  constructor(canvas: HTMLCanvasElement, start: RaceStart, players: PlayerInfo[], assets: SceneAssets) {
    this.start = start;
    this.box = canvas.parentElement!;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.toon = toonSteps();
    this.buildLine();
    this.buildWorld(assets);
    this.buildBaby(assets);
    this.buildRunners(players);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(this.box);
    this.fit();
    this.last = performance.now();
    const loop = (t: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (t - this.last) / 1000);
      this.last = t;
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(loop);
  }

  setPhase(p: Phase): void {
    if (p === this.phase) return;
    this.phase = p;
    this.phaseAt = this.now;
    if (p === 'result') this.burst();
  }

  addSnap(s: RaceSnap): void {
    if (this.snaps.length === 0) this.clock0 = performance.now() - s.t;
    // 네트워크가 빨라지면 기준 시각을 당겨 지연이 쌓이지 않게 한다
    this.clock0 = Math.min(this.clock0, performance.now() - s.t);
    this.snaps.push(s);
    if (this.snaps.length > 30) this.snaps.shift();
  }

  /** 새로고침으로 결과만 받은 경우에도 자리를 잡아 준다 */
  setResult(rows: RankRow[]): void {
    for (const row of rows) {
      const a = this.byId.get(row.id);
      if (!a) continue;
      if (!a.rank) this.sendToPlaza(a);
      a.rank = row.rank;
      if (row.rank === 1) this.winnerId = a.id;
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of m.material ? [m.material].flat() : []) {
        (mat as THREE.MeshBasicMaterial).map?.dispose();
        mat.dispose();
      }
    });
    this.toon.dispose();
    this.renderer.dispose();
  }

  // ───────── 길 ─────────

  private buildLine(): void {
    let x = 0, z = 0, a = 0;
    const pts: { x: number; z: number; a: number }[] = [];
    for (let s = 0; s <= this.start.config.length + 60; s++) {
      pts.push({ x, z, a });
      a += curvature(s + 0.5, this.start.config);
      x -= Math.sin(a);
      z -= Math.cos(a);
    }
    this.line = pts;
  }

  private at(s: number, d = 0): Spot {
    const i = Math.max(0, Math.min(this.line.length - 2, Math.floor(s)));
    const p = this.line[i]!;
    const q = this.line[i + 1]!;
    const f = s - i;
    const angle = p.a + (q.a - p.a) * Math.min(1, Math.max(0, f));
    const fwd = new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle));
    const right = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle));
    const pos = new THREE.Vector3(p.x + (q.x - p.x) * f, 0, p.z + (q.z - p.z) * f).addScaledVector(right, d);
    return { pos, angle, right, fwd };
  }

  private mat(color: string): THREE.MeshToonMaterial {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.toon });
  }

  // ───────── 배경 ─────────

  private buildWorld(assets: SceneAssets): void {
    const L = this.start.config.length;
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog('#d9f0fb', 70, 230);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b9dca0', 2.1));
    const sun = new THREE.DirectionalLight('#fff4dc', 1.7);
    sun.position.set(-30, 60, 20);
    this.scene.add(sun);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 1200), this.mat('#b5dd8a'));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.12, -L / 2);
    this.scene.add(ground);

    // 색동길: 저고리 소매처럼 색 띠가 이어진다
    const stripes = new Map<string, number[]>();
    const W = TRACK_HALF;
    const quad = (color: string, s0: number, s1: number, d0: number, d1: number, y: number) => {
      const out = stripes.get(color) ?? stripes.set(color, []).get(color)!;
      const [a, b, c, e] = [this.at(s0, d0).pos, this.at(s0, d1).pos, this.at(s1, d1).pos, this.at(s1, d0).pos];
      for (const p of [a, b, c, a, c, e]) out.push(p.x, y, p.z);
    };
    for (let s = -12; s < L + 4; s += 1.5) {
      const color = SAEKDONG[((Math.floor(s / 3) % SAEKDONG.length) + SAEKDONG.length) % SAEKDONG.length]!;
      quad(color, s, s + 1.5, -W, W, 0);
      quad('#fffdf6', s, s + 1.5, -W - 0.5, -W, 0.03);
      quad('#fffdf6', s, s + 1.5, W, W + 0.5, 0.03);
    }
    // 출발선·결승선 바둑무늬
    for (const line of [0, L]) {
      for (let r = 0; r < 2; r++) for (let c = 0; c < 20; c++) {
        const d = -W + c * 0.7;
        quad((r + c) % 2 ? '#ffffff' : '#27406f', line + r * 0.7, line + (r + 1) * 0.7, d, d + 0.7, 0.04);
      }
    }
    for (const [color, pts] of stripes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.computeVertexNormals();
      const m = this.mat(color);
      m.side = THREE.DoubleSide;
      this.scene.add(new THREE.Mesh(g, m));
    }

    // 길가: 풍선 울타리, 나무, 구름, 언덕
    const fence: THREE.Matrix4[] = [];
    const stick: THREE.Matrix4[] = [];
    for (let s = -10; s < L + 3; s += 4) for (const side of [-1, 1]) {
      const p = this.at(s, side * (W + 0.9)).pos;
      stick.push(new THREE.Matrix4().makeTranslation(p.x, 0.45, p.z));
      fence.push(new THREE.Matrix4().makeTranslation(p.x, 1.05, p.z));
    }
    this.instanced(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5), '#ffffff', stick);
    this.instanced(new THREE.SphereGeometry(0.32, 12, 10), '#ffffff', fence, ['#e8476a', '#ffcb3d', '#2fa893', '#6fa8e6', '#b79be6']);

    const rnd = seeded(7);
    const trunks: THREE.Matrix4[] = [];
    const leaves: THREE.Matrix4[] = [];
    for (let s = -20; s < L + 46; s += 3.2) for (const side of [-1, 1]) {
      const d = side * (14 + rnd() * 26);
      const p = this.at(s + rnd() * 3, d).pos;
      const k = 0.8 + rnd() * 0.9;
      trunks.push(new THREE.Matrix4().makeScale(k, k, k).setPosition(p.x, k * 0.9, p.z));
      leaves.push(new THREE.Matrix4().makeScale(k, k * 1.08, k).setPosition(p.x, k * 2.9, p.z));
    }
    this.instanced(new THREE.CylinderGeometry(0.2, 0.28, 1.9, 6), '#b98a62', trunks);
    this.instanced(new THREE.SphereGeometry(1.5, 14, 12), '#ffffff', leaves, ['#7cc576', '#95d17c', '#62b58a', '#ffb3c4']);

    const hills: THREE.Matrix4[] = [];
    for (let s = -20; s < L + 60; s += 26) for (const side of [-1, 1]) {
      const p = this.at(s, side * (62 + rnd() * 40)).pos;
      const k = 18 + rnd() * 16;
      hills.push(new THREE.Matrix4().makeScale(k * 1.5, k * 0.6, k).setPosition(p.x, -2, p.z));
    }
    this.instanced(new THREE.SphereGeometry(1, 22, 14), '#ffffff', hills, ['#a4d585', '#93cc8c', '#b9dd8c']);

    const puffs: THREE.Matrix4[] = [];
    for (let s = 0; s < L + 60; s += 24) {
      const p = this.at(s, (rnd() - 0.5) * 120).pos;
      const y = 26 + rnd() * 14;
      for (let i = 0; i < 4; i++) {
        const k = 2.6 + rnd() * 2.2;
        puffs.push(new THREE.Matrix4().makeScale(k * 1.3, k * 0.8, k).setPosition(p.x + i * 3.2 - 5, y + (i % 2) * 1.2, p.z));
      }
    }
    this.instanced(new THREE.SphereGeometry(1, 12, 9), '#ffffff', puffs);

    // 길가에 세운 커다란 돌잡이 물건과 떡
    const props = [thread, brush, coins, books, mic, ricecake, gavel, stethoscope];
    let n = 0;
    for (let s = 14; s < L - 8; s += 19) {
      const side = n % 2 ? 1 : -1;
      const spot = this.at(s, side * (W + 5));
      const g = props[n % props.length]!((c) => this.mat(c));
      g.position.copy(spot.pos);
      g.rotation.y = spot.angle - side * 0.35;
      g.scale.setScalar(1.25);
      this.scene.add(g);
      n++;
    }

    this.gate(0, '출발', '#2fa893');
    this.gate(L, assets.eventName, '#e8476a');

    // 잔치 마당: 병풍 + 방석
    const c = this.at(L + BABY_AT);
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 0.16, 48), this.mat('#fff3d4'));
    yard.position.copy(c.pos);
    this.scene.add(yard);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(13, 0.28, 8, 64), this.mat('#e8476a'));
    rim.rotation.x = Math.PI / 2;
    rim.position.copy(c.pos).setY(0.1);
    this.scene.add(rim);
    this.screenPanels(L + BABY_AT + 9, assets.mainPhoto);
    this.buildBalloon(assets);
  }

  private instanced(geo: THREE.BufferGeometry, color: string, at: THREE.Matrix4[], colors?: string[]): void {
    const m = new THREE.InstancedMesh(geo, this.mat(color), at.length);
    at.forEach((mx, i) => {
      m.setMatrixAt(i, mx);
      if (colors) m.setColorAt(i, new THREE.Color(colors[i % colors.length]!));
    });
    m.frustumCulled = false;
    this.scene.add(m);
  }

  private gate(s: number, label: string, color: string): void {
    const spot = this.at(s);
    const g = new THREE.Group();
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 6.4, 14), this.mat('#ffffff'));
      pole.position.set(side * (TRACK_HALF + 1.2), 3.2, 0);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), this.mat('#ffcb3d'));
      top.position.set(side * (TRACK_HALF + 1.2), 6.8, 0);
      g.add(pole, top);
    }
    const tex = canvasTexture(1400, 180, (x) => {
      x.fillStyle = color;
      x.fillRect(0, 0, 1400, 180);
      x.fillStyle = '#fff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      let size = 112;
      do { x.font = `${size}px Jua, sans-serif`; size -= 6; } while (x.measureText(label).width > 1280);
      x.fillText(label, 700, 98);
    });
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(TRACK_HALF * 2 + 2.4, 1.95, 0.3),
      [0, 1, 2, 3, 4, 5].map((i) => (i >= 4 ? new THREE.MeshBasicMaterial({ map: tex }) : this.mat(color))));
    banner.position.y = 5.6;
    g.add(banner);
    g.position.copy(spot.pos);
    g.rotation.y = spot.angle;
    this.scene.add(g);
  }

  /** 아이 뒤에 서는 병풍. 여섯 폭에 걸쳐 메인 사진이 이어진다 */
  private screenPanels(s: number, photo: string): void {
    const spot = this.at(s);
    const g = new THREE.Group();
    const n = 6, w = 2.9, h = 7.4, fold = 0.3;
    const frame = this.mat('#27406f');
    const fills: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < n; i++) {
      const sign = i % 2 ? -1 : 1;
      const p = new THREE.Group();
      p.position.set((i - (n - 1) / 2) * w * Math.cos(fold), h / 2 + 0.2, 0);
      p.rotation.y = sign * fold;
      p.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.16), frame));
      const geo = new THREE.PlaneGeometry(w - 0.24, h - 0.3);
      const uv = geo.attributes.uv!;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / n);
      const mat = new THREE.MeshBasicMaterial({ color: SAEKDONG[(i * 3) % SAEKDONG.length]! });
      fills.push(mat);
      const face = new THREE.Mesh(geo, mat);
      face.position.z = 0.09;
      p.add(face);
      g.add(p);
    }
    if (photo) {
      const img = new Image();
      img.onload = () => {
        if (this.disposed) return;
        const tex = canvasTexture(1400, 600, (x) => {
          // 가로로 긴 병풍이라 흐린 배경 위에 사진을 통째로 얹는다
          const k = Math.max(1400 / img.width, 600 / img.height) * 1.1;
          x.filter = 'blur(26px)';
          x.drawImage(img, 700 - (img.width * k) / 2, 300 - (img.height * k) / 2, img.width * k, img.height * k);
          x.filter = 'none';
          const f = Math.min(1400 / img.width, 600 / img.height);
          x.drawImage(img, 700 - (img.width * f) / 2, 300 - (img.height * f) / 2, img.width * f, img.height * f);
        });
        for (const m of fills) { m.map = tex; m.color.set('#ffffff'); m.needsUpdate = true; }
      };
      img.src = photo;
    }
    g.position.copy(spot.pos);
    g.rotation.y = spot.angle;
    this.scene.add(g);
  }

  /** 결승 쪽 하늘에 떠 있는 아이 얼굴 열기구. 어디서 달려도 아이가 보인다 */
  private buildBalloon(assets: SceneAssets): void {
    const colors = ['#e8476a', '#ffffff', '#ffcb3d', '#ffffff', '#2fa893', '#ffffff', '#6fa8e6', '#ffffff'];
    const fogless = (c: string) => { const m = this.mat(c); m.fog = false; return m; };
    colors.forEach((c, i) => {
      const slice = new THREE.Mesh(
        new THREE.SphereGeometry(6, 6, 20, (i / 8) * Math.PI * 2, Math.PI / 4), fogless(c));
      this.balloon.add(slice);
    });
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1, 1.5, 12), fogless('#c98f57'));
    basket.position.y = -8.6;
    this.balloon.add(basket);
    for (const x of [-1, 1]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.6, 5), fogless('#ffffff'));
      rope.position.set(x * 1.5, -6.6, 0);
      rope.rotation.z = -x * 0.2;
      this.balloon.add(rope);
    }
    this.balloonFace = this.faceCard(assets.babyHead, 8.2, 8.2 * (352 / 256));
    (this.balloonFace.material as THREE.MeshBasicMaterial).fog = false;
    this.scene.add(this.balloon, this.balloonFace);
  }

  // ───────── 사람 ─────────

  private faceCard(src: string, w: number, h: number): THREE.Mesh {
    const tex = this.loader.load(src);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide });
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  }

  private bodyGeo = new Map<number, THREE.BufferGeometry>();
  /** 앞뒤가 같은 한복 몸통. 뒤에서 봐도 얼굴 카드와 어색하지 않다 */
  private body(outfit: number): THREE.BufferGeometry {
    const hit = this.bodyGeo.get(outfit);
    if (hit) return hit;
    const [top, bottom, tie] = OUTFITS[outfit % OUTFITS.length]!;
    const parts: THREE.BufferGeometry[] = [];
    const add = (g: THREE.BufferGeometry, color: string) => {
      const c = new THREE.Color(color);
      const n = g.attributes.position!.count;
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
      parts.push(g);
    };
    add(new THREE.CylinderGeometry(0.27, 0.47, 0.52, 18).translate(0, 0.5, 0), bottom);
    add(new THREE.SphereGeometry(0.36, 18, 12).scale(1, 0.86, 0.9).translate(0, 0.92, 0), top);
    for (const z of [1, -1]) {
      add(new THREE.BoxGeometry(0.1, 0.46, 0.05).rotateZ(0.14).translate(0.06, 0.72, z * 0.36), tie);
      add(new THREE.BoxGeometry(0.34, 0.08, 0.05).rotateZ(-0.5).translate(0, 1.0, z * 0.32), '#ffffff');
    }
    const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
    this.bodyGeo.set(outfit, merged);
    return merged;
  }

  private limbs(outfit: number): { arms: THREE.Mesh[]; legs: THREE.Mesh[] } {
    const arm = new THREE.CapsuleGeometry(0.115, 0.3, 4, 10).translate(0, -0.2, 0);
    const leg = new THREE.CapsuleGeometry(0.12, 0.2, 4, 10).translate(0, -0.18, 0);
    const sleeve = this.mat(OUTFITS[outfit % OUTFITS.length]![0]);
    const sock = this.mat('#ffffff');
    const hand = new THREE.SphereGeometry(0.11, 10, 8).translate(0, -0.46, 0);
    const skin = this.mat(SKIN);
    const arms = [-1, 1].map((x) => {
      const m = new THREE.Mesh(arm, sleeve);
      m.add(new THREE.Mesh(hand, skin));
      m.position.set(x * 0.34, 1.02, 0);
      return m;
    });
    const legs = [-1, 1].map((x) => {
      const m = new THREE.Mesh(leg, sock);
      m.position.set(x * 0.17, 0.36, 0);
      return m;
    });
    return { arms, legs };
  }

  private buildRunners(players: PlayerInfo[]): void {
    const info = new Map(players.map((p) => [p.id, p]));
    const bodyMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this.toon });
    const shadow = new THREE.MeshBasicMaterial({ color: '#27406f', transparent: true, opacity: 0.2, depthWrite: false });
    const disc = new THREE.CircleGeometry(0.55, 20).rotateX(-Math.PI / 2);
    this.start.ids.forEach((id, i) => {
      const p = info.get(id);
      const outfit = p?.outfit ?? i;
      const root = new THREE.Group();
      const hips = new THREE.Group();
      hips.add(new THREE.Mesh(this.body(outfit), bodyMat));
      const { arms, legs } = this.limbs(outfit);
      hips.add(...arms, ...legs);
      const head = this.faceCard(p?.head || defaultHead(hash(p?.id ?? id)), 1.5, 1.5 * (288 / 256));
      const tag = nameTag(p?.name ?? '');
      const sh = new THREE.Mesh(disc, shadow);
      sh.position.y = 0.06;
      root.add(hips, sh);
      this.scene.add(root, head, tag);
      const a: Actor = {
        id, root, hips, arms, legs, head, tag, s: -1, d: 0, h: 0, v: 0, rank: 0, bump: false,
        stride: i * 1.7, settle: 0, fromS: 0, fromD: 0, seed: i,
      };
      // 서버가 첫 위치를 보내기 전까지 쓸 출발 대형(서버 규칙과 같다)
      const row = Math.floor(i / 14);
      const inRow = Math.min(14, this.start.ids.length - row * 14);
      const gap = Math.min(1.6, ((TRACK_HALF - 0.6) * 2) / Math.max(1, inRow - 1));
      a.s = -(1 + row * 1.3);
      a.d = ((i % 14) - (inRow - 1) / 2) * gap;
      this.actors.push(a);
      this.byId.set(id, a);
    });
  }

  private buildBaby(assets: SceneAssets): void {
    const spot = this.at(this.start.config.length + BABY_AT);
    if (assets.babyCharacter) {
      this.babyHead = this.faceCard(assets.babyCharacter, 2.6, 2.6);
      const img = new Image();
      img.onload = () => { this.babyHead.userData.wide = Math.min(1.4, img.width / img.height); };
      img.src = assets.babyCharacter;
      this.babyHead.userData.lift = 1.35;
    } else {
      const bodyMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this.toon });
      this.baby.add(new THREE.Mesh(this.body(assets.babyOutfit), bodyMat));
      const { arms, legs } = this.limbs(assets.babyOutfit);
      this.babyArms = arms;
      // 앉은 자세: 다리를 카메라 쪽으로 뻗는다
      legs.forEach((l, i) => { l.rotation.x = -1.35; l.rotation.z = (i ? 1 : -1) * 0.3; l.position.y = 0.3; });
      this.baby.add(...arms, ...legs);
      this.babyHead = this.faceCard(assets.babyHead, 1.95, 1.95 * (352 / 256));
      this.babyHead.userData.lift = 2.1;
    }
    this.baby.position.copy(spot.pos).setY(0.45);
    this.baby.rotation.y = spot.angle;
    this.scene.add(this.baby, this.babyHead);

    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.42, 28), this.mat('#e8476a'));
    cushion.position.copy(spot.pos).setY(0.28);
    this.scene.add(cushion);

    const heart = new THREE.Shape();
    heart.moveTo(0, -0.4);
    heart.bezierCurveTo(-0.75, 0.1, -0.4, 0.62, 0, 0.26);
    heart.bezierCurveTo(0.4, 0.62, 0.75, 0.1, 0, -0.4);
    const hg = new THREE.ShapeGeometry(heart);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: i % 2 ? '#ff7a94' : '#e8476a', side: THREE.DoubleSide }));
      m.visible = false;
      this.hearts.push(m);
      this.scene.add(m);
    }
  }

  // ───────── 매 프레임 ─────────

  private sendToPlaza(a: Actor): void {
    a.settle = 0.001;
    a.fromS = a.s;
    a.fromD = a.d;
  }

  /** 순위별 자리. 1등은 아이 앞, 2·3등은 양옆, 나머지는 뒤로 둘러선다 */
  private seat(rank: number): { s: number; d: number } {
    const base = this.start.config.length + BABY_AT;
    if (rank === 1) return { s: base, d: -0.5 };
    if (rank <= 3) return { s: base - 0.6, d: rank === 2 ? -3.7 : 3.7 };
    const i = rank - 4;
    const perRow = 13;
    const row = Math.floor(i / perRow);
    const k = i % perRow;
    const side = k % 2 ? 1 : -1;
    const d = side * (Math.floor(k / 2) + (k % 2 ? 1 : 0)) * 1.5;
    return { s: base + 2.6 + row * 1.1, d: d + (row % 2) * 0.7 };
  }

  private readSnaps(dt: number): void {
    if (!this.snaps.length) return;
    const t = performance.now() - this.clock0 - LAG;
    let i = this.snaps.length - 1;
    while (i > 0 && this.snaps[i]!.t > t) i--;
    const a = this.snaps[i]!;
    const b = this.snaps[Math.min(i + 1, this.snaps.length - 1)]!;
    const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    this.actors.forEach((ac, k) => {
      if (ac.settle) return;
      const p = a.runners[k];
      const q = b.runners[k];
      if (!p || !q) return;
      ac.s = p[0] + (q[0] - p[0]) * f;
      ac.d = p[1] + (q[1] - p[1]) * f;
      ac.h += (p[2] + (q[2] - p[2]) * f - ac.h) * Math.min(1, dt * 10);
      ac.v = p[3] + (q[3] - p[3]) * f;
      ac.bump = !!q[5];
      if (p[4] || (f >= 1 && q[4])) {
        ac.rank = q[4];
        if (ac.rank === 1) this.winnerId = ac.id;
        this.sendToPlaza(ac);
      }
    });
  }

  private update(dt: number): void {
    this.now += dt;
    if (this.phase === 'racing' || this.phase === 'result') this.readSnaps(dt);
    const t = this.now;
    const eye = this.camera.quaternion;
    const L = this.start.config.length;

    for (const a of this.actors) {
      let hop = 0;
      let spin = 0;
      let tilt = 0;
      let armUp = 0;
      let running = a.v > 0.4;

      if (a.settle) {
        const seat = this.seat(a.rank || 99);
        a.settle = Math.min(1, a.settle + dt / 1.7);
        const e = a.settle * a.settle * (3 - 2 * a.settle);
        a.s = a.fromS + (seat.s - a.fromS) * e;
        a.d = a.fromD + (seat.d - a.fromD) * e;
        a.v = a.settle < 1 ? 6 : 0;
        a.h *= 0.9;
        running = a.settle < 1;
        if (!running) {
          // 재롱: 2등은 빙글 점프, 3등은 덩실덩실, 나머지는 만세
          if (a.rank === 1) { armUp = 0.45; tilt = Math.sin(t * 2.2) * 0.06; }
          else if (a.rank === 2) { const c = (t * 0.8) % 1; hop = Math.sin(c * Math.PI) * 1.0; spin = c * Math.PI * 2; armUp = 1; }
          else if (a.rank === 3) { tilt = Math.sin(t * 5) * 0.32; hop = Math.abs(Math.sin(t * 5)) * 0.25; armUp = 0.75; }
          else { hop = Math.max(0, Math.sin(t * 6 + a.seed)) * 0.28; armUp = 0.9; }
        }
      }

      const spot = this.at(a.s, a.d);
      if (running) {
        a.stride += a.v * dt * 1.75;
        hop = Math.abs(Math.sin(a.stride)) * Math.min(0.22, a.v * 0.04);
        tilt = -a.h * 0.45 + Math.sin(a.stride) * 0.06;
      } else if (!a.settle) {
        // 출발선에서 들썩들썩
        hop = Math.abs(Math.sin(t * 4 + a.seed)) * 0.06;
      }
      if (a.bump) tilt += Math.sin(t * 50) * 0.12;

      // 1등은 방석 위에 크게 선다
      const hero = a.rank === 1 ? a.settle : 0;
      const size = 1 + hero * 0.4;
      const base = hero * 0.48;
      a.root.position.copy(spot.pos).setY(base);
      a.root.scale.setScalar(size);
      a.root.rotation.y = spot.angle - a.h + spin;
      a.hips.position.y = hop;
      a.hips.rotation.z = tilt;
      const swing = running ? Math.sin(a.stride) * 0.95 : 0;
      a.legs[0]!.rotation.x = swing;
      a.legs[1]!.rotation.x = -swing;
      a.arms.forEach((m, i) => {
        const side = i ? 1 : -1;
        m.rotation.x = running ? (i ? swing : -swing) : 0;
        m.rotation.z = side * (0.35 + armUp * 2.2 + (armUp ? Math.sin(t * 9 + a.seed) * 0.18 : 0));
      });
      if (a.rank === 1 && a.settle === 1) a.arms.forEach((m, i) => { m.rotation.x = 1.25; m.rotation.z = i ? 0.75 : 0.5; });

      a.head.position.copy(spot.pos);
      a.head.position.y += base + (1.74 + hop) * size;
      a.head.position.addScaledVector(spot.right, -Math.sin(tilt) * 1.3);
      a.head.quaternion.copy(eye);
      a.head.rotateZ(tilt);
      a.head.scale.x = spin ? Math.max(0.12, Math.abs(Math.cos(spin))) : 1;
      a.head.scale.set(a.head.scale.x * size, size, 1);
      a.tag.position.copy(spot.pos).setY((a.rank === 1 && a.settle ? 4.35 : 2.86) + hop);
      // 멀리 있어도 이름이 읽히게 키운다
      const far = Math.min(1.9, Math.max(1, this.camera.position.distanceTo(a.tag.position) / 12));
      a.tag.scale.set(1.75 * far, 0.46 * far, 1);
    }

    this.moveBaby(t, dt, eye);
    this.moveBalloon(t, eye, L);
    this.moveCamera(dt, L);
    this.moveConfetti(dt);
  }

  private moveBaby(t: number, dt: number, eye: THREE.Quaternion): void {
    const winner = this.byId.get(this.winnerId);
    const hugged = !!winner && winner.settle === 1;
    const home = this.at(this.start.config.length + BABY_AT);
    const goal = home.pos.clone();
    let wobble: number;
    if (hugged) {
      // 1등 품에 안겨 카메라 쪽을 본다
      goal.addScaledVector(home.fwd, -0.8).addScaledVector(home.right, 0.6).setY(0.78 + Math.sin(t * 4) * 0.05);
      wobble = Math.sin(t * 2.2) * 0.07;
    } else {
      goal.setY(0.45 + Math.abs(Math.sin(t * 7)) * 0.05);
      wobble = Math.sin(t * 9) * 0.05;
    }
    this.baby.position.lerp(goal, Math.min(1, dt * 6));
    const size = THREE.MathUtils.lerp(this.baby.scale.x, hugged ? 0.72 : 1, Math.min(1, dt * 6));
    this.baby.scale.setScalar(size);
    this.babyHead.scale.y = size;
    this.babyHead.scale.x = size * ((this.babyHead.userData.wide as number | undefined) ?? 1);
    this.baby.rotation.z = wobble;
    // 기다릴 때는 팔을 뻗어 보채고, 안기면 만세
    this.babyArms.forEach((m, i) => {
      m.rotation.x = hugged ? 0 : -1.3 + Math.sin(t * 10 + i) * 0.35;
      m.rotation.z = (i ? 1 : -1) * (hugged ? 2.3 + Math.sin(t * 8) * 0.25 : 0.3);
    });
    const lift = this.babyHead.userData.lift as number;
    this.babyHead.position.copy(this.baby.position).addScaledVector(home.fwd, -0.12);
    this.babyHead.position.y += lift * size;
    this.babyHead.quaternion.copy(eye);
    this.babyHead.rotateZ(wobble * 1.4);

    this.hearts.forEach((m, i) => {
      m.visible = hugged;
      if (!hugged) return;
      const k = (t * 0.45 + i / this.hearts.length) % 1;
      m.position.copy(this.baby.position).addScaledVector(home.right, Math.sin(i * 2.4 + k * 3) * (1.2 + k * 1.2));
      m.position.y += 1.6 + k * 4;
      m.quaternion.copy(eye);
      m.scale.setScalar(0.9 * Math.sin(k * Math.PI));
    });
  }

  private moveBalloon(t: number, eye: THREE.Quaternion, L: number): void {
    const s = Math.min(this.camS + 72, L + 34);
    const p = this.at(s).pos;
    this.balloon.position.set(p.x, 14.5 + Math.sin(t * 0.8) * 0.7, p.z);
    this.balloon.rotation.y = t * 0.12;
    const toCam = this.camera.position.clone().sub(this.balloon.position).normalize();
    this.balloonFace.position.copy(this.balloon.position).addScaledVector(toCam, 6.6);
    this.balloonFace.quaternion.copy(eye);
    this.balloonFace.rotateZ(Math.sin(t * 1.3) * 0.06);
    const show = this.phase !== 'result';
    this.balloon.visible = this.balloonFace.visible = show;
  }

  private moveCamera(dt: number, L: number): void {
    const since = this.now - this.phaseAt;
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    let ease = 3;

    if (this.phase === 'intro' && since < 7.6) {
      // 아이에게서 출발해 길을 거슬러 참가자들에게로
      const k = Math.max(0, Math.min(1, (since - 2.6) / 5));
      const e = k * k * (3 - 2 * k);
      const s = L + BABY_AT - 9 + (34 - (L + BABY_AT - 9)) * e;
      pos.copy(this.at(s).pos).setY(3 + Math.sin(e * Math.PI) * 13 + e * 5);
      look.copy(this.at(s + 12).pos).setY(0.2 - e);
      this.camS = s;
      ease = since < 0.2 ? 1000 : 30;
    } else if (this.phase === 'intro') {
      // 출발선 앞으로 돌아와 한 명씩 얼굴이 보이게 마주 본다
      const wide = Math.min(14, this.actors.length);
      const c = this.at(6 + wide * 0.45 + this.actors.length * 0.05);
      pos.copy(c.pos).addScaledVector(c.right, Math.sin(this.now * 0.5) * 1.2).setY(3.4 + this.actors.length * 0.045);
      look.copy(this.at(0).pos).addScaledVector(c.fwd, 1).setY(0.9);
      this.camS = -14;
      ease = since < 7.8 ? 1000 : 4;
    } else if (this.phase === 'countdown' && since < 0.1) {
      const c = this.at(0);
      pos.copy(c.pos).addScaledVector(c.fwd, -26).setY(12);
      look.copy(c.pos).setY(1);
      ease = 1000;
    } else if (this.phase === 'result' || this.allHome()) {
      const c = this.at(L + BABY_AT);
      const sway = Math.sin(this.now * 0.35) * 2.2;
      pos.copy(c.pos).addScaledVector(c.fwd, -11).addScaledVector(c.right, sway).setY(4.4);
      look.copy(c.pos).setY(1.25);
      this.camS = L;
      ease = 2;
    } else {
      // 선두 무리를 뒤에서 쫓는다. 무리가 벌어지면 조금 물러난다
      const racing = this.actors.filter((a) => !a.settle).map((a) => a.s).sort((a, b) => b - a);
      const lead = racing[0] ?? L;
      const mid = racing[Math.floor(racing.length / 3)] ?? lead;
      const spread = Math.min(12, lead - mid);
      const deep = this.phase === 'racing' ? 0 : Math.min(4, (this.actors.length / 14) * 1.1);
      const s = lead - 12.5 - spread * 0.6 - deep;
      this.camS += (s - this.camS) * Math.min(1, dt * 3.5);
      const c = this.at(this.camS);
      pos.copy(c.pos).setY(6.6 + spread * 0.2 + deep * 0.5);
      look.copy(this.at(this.camS + 19 + spread * 0.5).pos).setY(2.6);
      ease = 7;
    }
    const k = Math.min(1, dt * ease);
    this.camera.position.lerp(pos, k);
    this.lookAt.lerp(look, k);
    this.camera.lookAt(this.lookAt);
  }

  private allHome(): boolean {
    return this.actors.length > 0 && this.actors.every((a) => a.settle > 0);
  }

  private burst(): void {
    const n = 260;
    const geo = new THREE.PlaneGeometry(0.2, 0.32);
    const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    const colors = ['#e8476a', '#ffcb3d', '#2fa893', '#6fa8e6', '#b79be6', '#ffffff'];
    const c = this.at(this.start.config.length + BABY_AT - 3);
    const drops = Array.from({ length: n }, (_, i) => {
      m.setColorAt(i, new THREE.Color(colors[i % colors.length]!));
      return new THREE.Vector3(c.pos.x + (Math.random() - 0.5) * 22, 8 + Math.random() * 14, c.pos.z + (Math.random() - 0.5) * 16);
    });
    m.userData.drops = drops;
    m.frustumCulled = false;
    this.confetti = m;
    this.scene.add(m);
  }

  private moveConfetti(dt: number): void {
    const m = this.confetti;
    if (!m) return;
    const o = new THREE.Object3D();
    (m.userData.drops as THREE.Vector3[]).forEach((p, i) => {
      p.y -= dt * (1.6 + (i % 5) * 0.3);
      if (p.y < 0) p.y = 14;
      o.position.set(p.x + Math.sin(this.now * 2 + i) * 0.4, p.y, p.z);
      o.rotation.set(this.now * 3 + i, this.now * 2 + i * 2, 0);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }

  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.box;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

// ───────── 도구 ─────────

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(4, 512, (g) => {
    const s = g.createLinearGradient(0, 0, 0, 512);
    s.addColorStop(0, '#7fc4ee');
    s.addColorStop(0.45, '#c2e6f8');
    s.addColorStop(0.62, '#e9f7fc');
    g.fillStyle = s;
    g.fillRect(0, 0, 4, 512);
  });
}

function toonSteps(): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array([150, 205, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

function nameTag(name: string): THREE.Sprite {
  const tex = canvasTexture(320, 84, (g) => {
    g.font = '46px Jua, sans-serif';
    const w = Math.min(312, g.measureText(name).width + 44);
    g.fillStyle = 'rgba(31,58,110,.88)';
    g.beginPath();
    g.roundRect(160 - w / 2, 8, w, 66, 33);
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name, 160, 44, 280);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(1.75, 0.46, 1);
  return s;
}

function seeded(n: number): () => number {
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

// ───────── 돌잡이 소품 ─────────

type Mat = (c: string) => THREE.Material;
function put(g: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.z = rz;
  g.add(o);
  return o;
}
function thread(m: Mat): THREE.Group {
  const g = new THREE.Group();
  for (const y of [0.25, 3.2]) put(g, new THREE.CylinderGeometry(1.15, 1.15, 0.4, 24), m('#d9a066'), 0, y);
  const white = m('#ffffff');
  const pink = m('#ffd3dc');
  for (let i = 0; i < 9; i++) put(g, new THREE.TorusGeometry(0.8, 0.18, 8, 24).rotateX(Math.PI / 2), i % 2 ? white : pink, 0, 0.6 + i * 0.29);
  return g;
}
function brush(m: Mat): THREE.Group {
  const g = new THREE.Group();
  put(g, new THREE.CylinderGeometry(0.26, 0.26, 3.4, 14), m('#d9a066'), 0, 3.2);
  put(g, new THREE.CylinderGeometry(0.36, 0.3, 0.5, 14), m('#e8476a'), 0, 1.5);
  put(g, new THREE.ConeGeometry(0.46, 1.4, 16).rotateX(Math.PI), m('#3a3a4c'), 0, 0.7);
  g.children.forEach((c) => { c.position.x += (c.position.y - 0.5) * 0.22; c.rotation.z = -0.22; });
  return g;
}
function coins(m: Mat): THREE.Group {
  const g = new THREE.Group();
  const a = m('#ffcb3d');
  const b = m('#f0a91e');
  for (let i = 0; i < 6; i++) put(g, new THREE.CylinderGeometry(1, 1, 0.34, 28), i % 2 ? a : b, (i % 3) * 0.07, 0.2 + i * 0.35);
  put(g, new THREE.TorusGeometry(0.75, 0.34, 10, 28), a, 0.1, 3.25);
  return g;
}
function books(m: Mat): THREE.Group {
  const g = new THREE.Group();
  ['#2b4c8c', '#e8476a', '#2fa893'].forEach((c, i) => {
    put(g, new THREE.BoxGeometry(2.6, 0.55, 1.9), m(c), 0, 0.3 + i * 0.6).rotation.y = i * 0.25;
    put(g, new THREE.BoxGeometry(2.62, 0.36, 1.7), m('#ffffff'), 0.08, 0.3 + i * 0.6).rotation.y = i * 0.25;
  });
  return g;
}
function mic(m: Mat): THREE.Group {
  const g = new THREE.Group();
  put(g, new THREE.CylinderGeometry(0.5, 0.3, 2.4, 18), m('#b79be6'), 0, 1.4);
  put(g, new THREE.CylinderGeometry(0.62, 0.62, 0.26, 18), m('#ffcb3d'), 0, 2.65);
  put(g, new THREE.SphereGeometry(0.85, 20, 16), m('#e9edf5'), 0, 3.35);
  return g;
}
function ricecake(m: Mat): THREE.Group {
  const g = new THREE.Group();
  ['#ffffff', '#ffb3c4', '#ffe08a', '#a9dcb4', '#d9c2a3'].forEach((c, i) => put(g, new THREE.BoxGeometry(2.3, 0.52, 1.7), m(c), 0, 0.3 + i * 0.52));
  put(g, new THREE.SphereGeometry(0.28, 12, 10), m('#e8476a'), 0, 3);
  return g;
}
function gavel(m: Mat): THREE.Group {
  const g = new THREE.Group();
  put(g, new THREE.CylinderGeometry(1.2, 1.35, 0.4, 24), m('#a86b3d'), 0, 0.2);
  put(g, new THREE.CylinderGeometry(0.17, 0.17, 2.8, 10), m('#d9a066'), 0.9, 2.4, 0, -0.9);
  put(g, new THREE.CylinderGeometry(0.6, 0.6, 1.7, 18), m('#a86b3d'), -0.2, 1.55, 0, 0.67);
  return g;
}
function stethoscope(m: Mat): THREE.Group {
  const g = new THREE.Group();
  const tube = m('#2b4c8c');
  put(g, new THREE.TorusGeometry(1, 0.15, 10, 30, Math.PI), tube, 0, 2, 0, Math.PI);
  for (const x of [-1, 1]) {
    put(g, new THREE.CylinderGeometry(0.13, 0.13, 1.5, 10), m('#dfe5ee'), x * 0.95, 2.7, 0, x * 0.08);
    put(g, new THREE.SphereGeometry(0.22, 12, 10), m('#3a3a4c'), x * 0.88, 3.5);
  }
  put(g, new THREE.CylinderGeometry(0.14, 0.14, 0.7, 10), tube, 0, 0.75);
  put(g, new THREE.CylinderGeometry(0.55, 0.55, 0.26, 22).rotateX(Math.PI / 2), m('#ffcb3d'), 0, 0.5);
  return g;
}
