// 설명 영상의 시간표. seek(t)는 t초의 모든 상태를 처음부터 계산해 그린다(프레임마다 같은 결과).
import * as THREE from "/node_modules/three/build/three.module.js";
import { adminCenter, C, cabinet, cable, checklist, cloud, desk, hub, label, mandateCard, mesh, person, plug, robot, router, serverBox, shop, tree } from "./world.js";

const W = 1920;
const H = 1080;
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("c"), antialias: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(C.sky);
scene.fog = new THREE.Fog(C.sky, 28, 70);
const camera = new THREE.PerspectiveCamera(38, W / H, 0.1, 200);
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cfc0, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(6, 12, 8);
scene.add(sun);

const V0 = (x, y, z) => new THREE.Vector3(x, y, z);

// 땅, 길, 나무, 구름
const ground = mesh(new THREE.CircleGeometry(80, 64), C.ground);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
for (const [x, z, w, d] of [[12, 0, 26, 1.6], [24, -3, 1.4, 6.5], [24, 3, 1.4, 6.5]]) {
  const p = mesh(new THREE.PlaneGeometry(w, d), C.path, [x, 0.005, z]);
  p.rotation.x = -Math.PI / 2;
  scene.add(p);
}
for (const [x, z, s] of [[-3, -3, 1.1], [6, -4, 0.9], [9, 4, 1], [17, -9, 1.2], [18, 9.5, 1], [31, 0, 1.3], [-4, 3.5, 0.8]]) scene.add(tree(x, z, s));
const clouds = [cloud(4, 9, -14), cloud(18, 10, -16), cloud(30, 8.5, -12)];
for (const c of clouds) scene.add(c);

// 집
const home = new THREE.Group();
const dsk = desk();
home.add(dsk);
const hanul = person();
hanul.position.set(-0.95, 0, 0);
home.add(hanul);
const house = mesh(new THREE.PlaneGeometry(4.4, 3.2), 0xf6f1e8, [-0.6, 1.6, -1.6]);
home.add(house);
home.add(mesh(new THREE.BoxGeometry(4.4, 0.08, 0.3), C.wood, [-0.6, 3.2, -1.5]));
home.add(mesh(new THREE.BoxGeometry(1.3, 1.0, 0.05), C.wood, [-1.5, 2.2, -1.57]));
home.add(mesh(new THREE.PlaneGeometry(1.15, 0.85), new THREE.MeshBasicMaterial({ color: 0xcfe8f7 }), [-1.5, 2.2, -1.54]));
home.add(mesh(new THREE.BoxGeometry(0.04, 0.85, 0.06), C.wood, [-1.5, 2.2, -1.53]));
const tray = mesh(new THREE.BoxGeometry(0.55, 0.12, 0.45), 0xe4dfd6, [0.15, 1.1, -0.55]);
home.add(tray);
const trayLabel = label([["보류함", 40, "#5e5e64", 700]], 0.22, { pad: 14, radius: 14 });
trayLabel.position.set(0.15, 1.38, -0.55);
home.add(trayLabel);
scene.add(home);

// 건물과 전선
const admin = adminCenter();
admin.position.set(27, 0, -6);
admin.rotation.y = -Math.PI / 2;
scene.add(admin);
const mart = shop();
mart.position.set(27, 0, 6);
mart.rotation.y = -Math.PI / 2;
scene.add(mart);
// 네트워크: 집 공유기 → 랜선 → 광케이블 분배함 → 광케이블 → 인터넷 교환기 → 광케이블 → 건물 서버함
const net = {
  router: router(),
  cabinet: cabinet("광케이블 분배함"),
  hub: hub(),
  adminServer: serverBox(),
  shopServer: serverBox(),
};
net.router.position.set(1.9, 0, -1.3);
net.cabinet.position.set(4.7, 0, -1.6);
net.cabinet.rotation.y = -0.5;
net.hub.position.set(13, 0, 0);
net.adminServer.position.set(22.4, 0, -7.6);
net.adminServer.rotation.y = -0.9;
net.shopServer.position.set(22.6, 0, 3.6);
net.shopServer.rotation.y = -0.6;
for (const o of Object.values(net)) scene.add(o);
const LAN = { radius: 0.15, shell: 0x5aa7ff, core: 0x2f7fe0 };
const FIBER = { radius: 0.21, shell: 0x9fe9ff, core: 0x34d6ff };
const cables = {
  lan: cable([V0(2.15, 0.13, -1.12), V0(2.8, 0.16, -0.75), V0(3.6, 0.16, -0.95), V0(4.3, 0.55, -1.35)], LAN),
  main: cable([V0(5.1, 0.75, -1.4), V0(8, 0.75, -1.0), V0(11.8, 0.85, -0.2), V0(12.15, 1.0, 0)], FIBER),
  admin: cable([V0(13.85, 1.0, -0.35), V0(17, 0.75, -3.6), V0(20.6, 0.75, -7.0), V0(22.05, 0.95, -7.5)], FIBER),
  shop: cable([V0(13.85, 1.0, 0.35), V0(17, 0.75, 2.2), V0(20.6, 0.75, 3.4), V0(22.25, 0.95, 3.6)], FIBER),
};
for (const c of Object.values(cables)) scene.add(c.group);
for (const [pos, rot] of [[[2.15, 0.13, -1.12], 0.6], [[4.3, 0.55, -1.35], -0.5]]) {
  const pl = plug(0x2f7fe0);
  pl.position.set(...pos);
  pl.rotation.y = rot;
  scene.add(pl);
}
// 광케이블 받침
for (const k of ["main", "admin", "shop"]) {
  for (const x of [0.2, 0.5, 0.8]) {
    const at = cables[k].curve.getPointAt(x);
    scene.add(mesh(new THREE.CylinderGeometry(0.05, 0.07, at.y, 8), C.pole, [at.x, at.y / 2, at.z]));
  }
}
const pulses = [];
for (const [k, n] of [["lan", 3], ["main", 6], ["admin", 5], ["shop", 5]]) {
  for (let i = 0; i < n; i++) {
    const s = mesh(new THREE.SphereGeometry(k === "lan" ? 0.05 : 0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    s.scale.set(1, 1, 2.2);
    scene.add(s);
    pulses.push({ s, k, off: i / n });
  }
}

// 비서, 위임장, 도장, 소품
const agent = robot();
scene.add(agent);
const card = mandateCard();
scene.add(card);
const stamp = new THREE.Group();
stamp.add(mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.14, 24), C.crimson, [0, 0, 0]));
stamp.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.5, 16), C.wood, [0, 0.32, 0]));
stamp.add(mesh(new THREE.SphereGeometry(0.15, 16, 12), C.wood, [0, 0.62, 0]));
stamp.rotation.x = Math.PI / 2;
scene.add(stamp);
const doc = mesh(new THREE.PlaneGeometry(0.55, 0.72), 0xffffff);
doc.material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
scene.add(doc);
const docLabel = label([["재학증명서 (모의)", 40, "#1c1c1e", 800]], 0.2, { pad: 12, radius: 12 });
scene.add(docLabel);
const box = mesh(new THREE.BoxGeometry(0.7, 0.45, 0.5), 0xcfe6f5);
scene.add(box);
const boxLabel = label([["생수 2L 12병", 40, "#1c1c1e", 800], ["영수증 OD-…", 30, "#5e5e64", 600]], 0.32, { pad: 12, radius: 12 });
scene.add(boxLabel);
const gate = new THREE.Group();
gate.add(mesh(new THREE.BoxGeometry(0.16, 1.1, 0.16), C.gray, [0, 0.55, 0]));
const arm = new THREE.Group();
arm.position.y = 1.05;
for (let i = 0; i < 6; i++) arm.add(mesh(new THREE.BoxGeometry(0.3, 0.12, 0.1), i % 2 ? 0xffffff : 0xb3261e, [0.15 + i * 0.3, 0, 0]));
gate.add(arm);
scene.add(gate);
const envelope = new THREE.Group();
envelope.add(mesh(new THREE.BoxGeometry(0.7, 0.45, 0.05), 0xdfe3e7));
const flapShape = new THREE.Shape([new THREE.Vector2(-0.35, 0.225), new THREE.Vector2(0.35, 0.225), new THREE.Vector2(0, -0.02)]);
envelope.add(mesh(new THREE.ShapeGeometry(flapShape), 0xc6ccd3, [0, 0, 0.03]));
const fishLine = mesh(new THREE.CylinderGeometry(0.008, 0.008, 3), 0x5e5e64, [0, 1.75, 0]);
envelope.add(fishLine);
const fishHook = mesh(new THREE.TorusGeometry(0.08, 0.018, 6, 16, Math.PI * 1.4), C.gray, [0, 0.3, 0]);
envelope.add(fishHook);
scene.add(envelope);

// 글자판
const L = {
  title: label([["위임장 비서", 120, "#1c1c1e", 900], ["맡긴 만큼만 일하는 AI 비서", 52, "#5e5e64", 700]], 1.2, { bg: null }),
  askDoc: label([["재학증명서 좀 떼 줄래?", 54]], 0.42, { tail: true }),
  askShop: label([["생수 2L 12병 주문해 줘", 54]], 0.42, { tail: true }),
  approve: label([["사람 승인 = 사용자 키로 서명", 50, "#8b1538", 800]], 0.36),
  agentSign: label([["요청마다 비서 키로 서명", 50, "#1c1c1e", 800]], 0.3),
  lan: label([["랜선", 54, "#2f7fe0", 800]], 0.34),
  fiber: label([["광케이블", 54, "#0d8fb3", 800]], 0.34),
  net: label([["인터넷", 54, "#0d8fb3", 800]], 0.36),
  adminServer: label([["학사 창구 서버", 48, "#1c1c1e", 800]], 0.32),
  shopServer: label([["한빛마트 서버", 48, "#1c1c1e", 800]], 0.32),
  reuse: label([["횟수 초과", 64, "#b3261e", 900], ["이미 쓴 위임장", 40, "#5e5e64", 700]], 0.6),
  price: label([["9,900원", 76, "#1c1c1e", 900]], 0.5),
  price2: label([["10,900원", 76, "#b3261e", 900], ["승인 뒤 가격이 바뀜", 38, "#b3261e", 700]], 0.62),
  askAgain: label([["다시 여쭤볼게요", 54]], 0.42, { tail: true }),
  phone: label([["승인할까요?", 46, "#1c1c1e", 800], ["생수 10,900원, 10분, 1회", 36, "#5e5e64", 600]], 0.5),
  phish: label([["[긴급] 카드 번호를", 44, "#b3261e", 800], ["다시 입력해 주세요", 44, "#b3261e", 800]], 0.5),
  note: label([["직접 확인해 주세요", 50, "#1c1c1e", 800]], 0.36, { bg: "#fff3b8", border: "#e8d47a" }),
  hold: label([["보류", 64, "#a86400", 900]], 0.42),
  end1: label([["공공 모델: 학교 행정 서류", 56, "#1c1c1e", 800], ["상업 모델: 생활 쇼핑 주문", 56, "#1c1c1e", 800]], 3.2, { bg: "#ffffff" }),
  endTitle: label([["위임장 비서", 130, "#8b1538", 900], ["맡긴 만큼만 일합니다", 56, "#1c1c1e", 700]], 4.2, { bg: "#ffffff" }),
};
for (const s of Object.values(L)) scene.add(s);
const check = checklist();
check.userData.h = 1.4;
scene.add(check);

// 시간표 ------------------------------------------------------------------------
const SCENES = window.SCENES;
const S = Object.fromEntries(SCENES.map((s) => [s.key, s]));
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const pop = (x) => {
  const c = 1.70158 + 1;
  const y = clamp(x) - 1;
  return x <= 0 ? 0 : 1 + c * y ** 3 + (c - 1) * y ** 2;
};
const lerp = (a, b, x) => a + (b - a) * x;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const local = (t, k) => t - S[k].start;
const inScene = (t, k) => t >= S[k].start && t < S[k].start + S[k].dur;
const prog = (t, k, a, b) => clamp((local(t, k) - a) / (b - a));
const between = (t, k1, k2) => t >= S[k1].start && t < S[k2].start + S[k2].dur;

const HOME_SPOT = V(1.45, 0, 0.9);
const ADMIN_SPOT = V(23.5, 0, -5.4);
const SHOP_SPOT = V(23.5, 0, 5.8);
const MINI = 0.16;
const inCable = (k, x) => cables[k].curve.getPointAt(clamp(x)).add(V(0, -0.12, 0));

/** 0~0.12 공유기로 뛰어들며 작아짐, 랜선, 분배함, 광케이블, 교환기, 광케이블, 0.86~1 서버함에서 나와 커짐. */
function rideState(u, branch) {
  const server = branch === "admin" ? net.adminServer.position : net.shopServer.position;
  const spot = branch === "admin" ? ADMIN_SPOT : SHOP_SPOT;
  const legs = [["lan", 0.12, 0.27], ["main", 0.3, 0.5], [branch, 0.54, 0.84]];
  if (u < 0.12) {
    const x = ease(u / 0.12);
    const p = HOME_SPOT.clone().lerp(inCable("lan", 0), x);
    p.y += Math.sin(Math.PI * x) * 0.9;
    return { pos: p, scale: lerp(1, MINI, x) };
  }
  for (const [k, a, b] of legs) if (u >= a && u < b) return { pos: inCable(k, ease((u - a) / (b - a))), scale: MINI, inside: k };
  if (u < 0.3) return { pos: inCable("lan", 1).lerp(inCable("main", 0), ease((u - 0.27) / 0.03)), scale: MINI, inside: "lan" };
  if (u < 0.54) return { pos: inCable("main", 1).lerp(inCable(branch, 0), ease((u - 0.5) / 0.04)), scale: MINI, inside: "main" };
  const x = ease((u - 0.84) / 0.16);
  const exit = server.clone().add(V(-0.5, 0.2, 0.3));
  const p = inCable(branch, 1).lerp(exit, Math.min(1, x * 2)).lerp(spot, Math.max(0, x * 2 - 1));
  p.y += Math.sin(Math.PI * x) * 0.5;
  return { pos: p, scale: lerp(MINI, 1, ease(Math.min(1, x * 1.6))) };
}

function agentState(t) {
  if (inScene(t, "ride")) return { ...rideState(prog(t, "ride", 0, S.ride.dur), "admin"), rotY: 0.7, riding: prog(t, "ride", 0, S.ride.dur) };
  if (inScene(t, "shopRide")) return { ...rideState(prog(t, "shopRide", 0, S.shopRide.dur), "shop"), rotY: 0.7, riding: prog(t, "shopRide", 0, S.shopRide.dur) };
  if (between(t, "counter", "reuse")) return { pos: ADMIN_SPOT, rotY: Math.PI / 2 - 0.65 };
  if (between(t, "price", "shopDone")) return { pos: SHOP_SPOT, rotY: Math.PI / 2 - 0.65 };
  return { pos: HOME_SPOT, rotY: -0.35 };
}

const docRows = [["맡길 일", "재학증명서 1부"], ["사이트", "학사 창구"], ["기간", "30분"], ["횟수", "1회"]];
const shopRows = (amount) => [["맡길 일", "생수 2L 12병"], ["금액", amount], ["상점", "한빛마트"], ["기간, 횟수", "10분, 1회"]];

function cardState(t) {
  if (inScene(t, "title")) return { show: 1, s: { site: "학사 창구에 보낼 위임장", rows: docRows, sealed: true } };
  if (inScene(t, "mandate")) {
    const u = local(t, "mandate");
    return { show: pop(prog(t, "mandate", 0.6, 1.4)), s: { site: "학사 창구에 보낼 위임장", rows: docRows, shown: Math.floor(clamp((u - 1.4) / 4) * 4 + 0.001), sealed: u > S.mandate.dur - 3.2 } };
  }
  if (between(t, "ride", "reuse")) return { show: 1, s: { site: "학사 창구에 보낼 위임장", rows: docRows, sealed: true, used: t > S.counter.start + S.counter.dur - 2.2 } };
  if (inScene(t, "shopAsk")) {
    const u = local(t, "shopAsk");
    return { show: pop(prog(t, "shopAsk", 1.2, 2.0)), s: { site: "한빛마트에 보낼 위임장", rows: shopRows("9,900원"), shown: Math.floor(clamp((u - 2.0) / 2.2) * 4 + 0.001), sealed: u > S.shopAsk.dur - 2.0 } };
  }
  if (inScene(t, "shopRide")) return { show: 1, s: { site: "한빛마트에 보낼 위임장", rows: shopRows("9,900원"), sealed: true } };
  if (inScene(t, "price")) {
    const u = local(t, "price");
    const renewed = u > S.price.dur * 0.55;
    return { show: 1, s: { site: "한빛마트에 보낼 위임장", rows: shopRows(renewed ? "10,900원" : "9,900원"), sealed: !renewed || u > S.price.dur - 1.6, redRow: renewed ? 1 : undefined } };
  }
  if (inScene(t, "shopDone")) return { show: 1, s: { site: "한빛마트에 보낼 위임장", rows: shopRows("10,900원"), sealed: true, used: local(t, "shopDone") > 2.2 } };
  return { show: 0, s: {} };
}

function stampState(t) {
  const press = (k, at) => {
    const u = local(t, k) - at;
    if (u < -1.2 || u > 0.9) return null;
    const down = u < 0 ? ease(clamp((u + 1.2) / 1.0)) : 1 - ease(clamp(u / 0.9));
    return down;
  };
  return press("mandate", S.mandate.dur - 3.2) ?? press("shopAsk", S.shopAsk.dur - 2.0) ?? (inScene(t, "price") ? press("price", S.price.dur - 1.6) : null);
}

const cams = {
  title: [[3.6, 2.7, 7.6], [0.5, 2.0, 0.4], [3.2, 2.6, 7.0], [0.5, 2.0, 0.4]],
  ask: [[4.6, 3.4, 7.8], [0.2, 1.3, 0], [3.8, 2.8, 6.6], [0.2, 1.3, 0]],
  mandate: [[4.3, 2.7, 6.0], [0.9, 1.9, 0.5], [3.8, 2.6, 5.3], [0.9, 1.9, 0.5]],
  counter: [[20.8, 3.4, 0.6], [24.2, 1.8, -5.6], [21.3, 3.1, -0.2], [24.2, 1.8, -5.6]],
  reuse: [[21.3, 3.1, -0.2], [24.0, 1.6, -5.2], [21.6, 2.9, -0.8], [24.0, 1.6, -5.2]],
  shopAsk: [[4.3, 2.7, 6.0], [0.9, 1.9, 0.5], [3.8, 2.6, 5.3], [0.9, 1.9, 0.5]],
  price: [[19.6, 3.5, 11.4], [24.2, 1.9, 5.4], [20.1, 3.3, 10.6], [24.2, 1.9, 5.4]],
  shopDone: [[20.1, 3.3, 10.6], [24.0, 1.7, 5.4], [20.6, 3.1, 10.0], [24.0, 1.7, 5.4]],
  phish: [[3.6, 2.7, 5.2], [0.6, 1.6, 0.2], [3.1, 2.5, 4.5], [0.6, 1.6, 0.2]],
  end: [[9, 8, 20], [13, 1.5, 0], [11, 14, 30], [13, 1, 0]],
};

function cameraAt(t) {
  const k = SCENES.find((s) => t >= s.start && t < s.start + s.dur)?.key ?? "end";
  if (k === "ride" || k === "shopRide") {
    // 비서가 작아지면 카메라도 다가간다.
    const a = agentState(t);
    const near = clamp((1 - a.scale) / (1 - MINI));
    // 인터넷 교환기를 지날 때는 물러나서 교환기 전체를 보여 준다.
    const wide = 1 + 1.6 * Math.max(0, 1 - Math.abs((a.riding ?? 0) - 0.52) / 0.09);
    camera.position.copy(a.pos).add(V(lerp(-3.0, -1.1, near) * wide, lerp(2.2, 0.75, near) * wide, lerp(6.2, 2.4, near) * wide));
    camera.lookAt(a.pos.clone().add(V(lerp(1.2, 0.5, near), lerp(0.6, 0.12, near), 0)));
    return;
  }
  const [p0, t0, p1, t1] = cams[k];
  const x = ease(clamp(local(t, k) / S[k].dur));
  camera.position.set(lerp(p0[0], p1[0], x), lerp(p0[1], p1[1], x), lerp(p0[2], p1[2], x));
  camera.lookAt(lerp(t0[0], t1[0], x), lerp(t0[1], t1[1], x), lerp(t0[2], t1[2], x));
}

function show(obj, v) {
  obj.visible = v > 0.001;
  if (obj.isSprite) obj.scale.set((obj.userData.w ??= obj.scale.x / obj.scale.y) * obj.userData.h * v, obj.userData.h * v, 1);
  else obj.scale.setScalar(Math.max(v, 0.001));
}

window.seek = (t) => {
  cameraAt(t);
  // 배경: 전선 위 신호, 구름, 깃발
  for (const p of pulses) {
    const x = (p.off + t * (p.k === "lan" ? 0.35 : 0.22)) % 1;
    const c = cables[p.k].curve;
    p.s.position.copy(c.getPointAt(x));
    p.s.lookAt(c.getPointAt(Math.min(1, x + 0.01)));
  }
  clouds.forEach((c, i) => (c.position.x = [4, 18, 30][i] + Math.sin(t * 0.1 + i) * 1.5));
  admin.userData.flag.rotation.y = Math.sin(t * 2.2) * 0.25;

  // 비서
  const a = agentState(t);
  agent.position.copy(a.pos);
  agent.rotation.y = a.rotY;
  agent.scale.setScalar(a.scale ?? 1);
  agent.updateMatrixWorld(true);
  const u = agent.userData;
  const blink = (t % 3.1) < 0.12 ? 0.15 : 1;
  for (const e of u.eyes) e.scale.y = blink;
  u.inner.position.y = a.riding ? 0 : Math.abs(Math.sin(t * 2.4)) * 0.04;
  u.arms[0].rotation.z = a.inside ? -2.4 : -0.15 + Math.sin(t * 2) * 0.05;
  u.arms[1].rotation.z = a.inside ? 0.6 : 0.15;
  const shake = (inScene(t, "reuse") && local(t, "reuse") > 2 && local(t, "reuse") < 3.6) || (inScene(t, "phish") && local(t, "phish") > 2 && local(t, "phish") < 3.2);
  u.head.rotation.y = shake ? Math.sin(t * 18) * 0.35 : 0;
  // 네트워크 표시: 신호, 불빛, 이름표
  net.hub.userData.core.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
  for (const [i, led] of [...net.router.userData.leds, ...net.adminServer.userData.leds, ...net.shopServer.userData.leds].entries()) led.visible = Math.sin(t * 9 + i * 1.7) > -0.3;
  const riding = inScene(t, "ride") || inScene(t, "shopRide");
  show(L.lan, riding && a.inside === "lan" ? 1 : 0);
  L.lan.position.copy(cables.lan.curve.getPointAt(0.5)).add(V(0, 0.42, 0));
  show(L.fiber, riding && a.inside === "main" && a.riding < 0.37 ? 1 : 0);
  L.fiber.position.copy(a.pos).add(V(0.4, 0.6, 0));
  show(L.net, riding && a.riding > 0.45 && a.riding < 0.6 ? 1 : 0);
  L.net.position.copy(net.hub.position).add(V(0, 2.25, 0));
  show(L.adminServer, inScene(t, "ride") && a.riding > 0.78 ? 1 : 0);
  L.adminServer.position.copy(net.adminServer.position).add(V(0, 1.6, 0));
  show(L.shopServer, inScene(t, "shopRide") && a.riding > 0.78 ? 1 : 0);
  L.shopServer.position.copy(net.shopServer.position).add(V(0, 1.6, 0));

  // 사람
  hanul.userData.head.rotation.z = Math.sin(t * 1.3) * 0.04;
  const askDoc = inScene(t, "ask") || (inScene(t, "mandate") && local(t, "mandate") < 3);
  show(L.askDoc, askDoc ? pop(inScene(t, "ask") ? prog(t, "ask", 0.6, 1.2) : 1) : 0);
  L.askDoc.position.set(-0.4, 3.0, 0.3);
  show(L.askShop, inScene(t, "shopAsk") && local(t, "shopAsk") < 4 ? pop(prog(t, "shopAsk", 0.2, 0.8)) : 0);
  L.askShop.position.set(-0.4, 3.0, 0.3);

  // 위임장
  const cs = cardState(t);
  card.userData.draw(cs.s);
  show(card, cs.show * (inScene(t, "ride") || inScene(t, "shopRide") ? a.scale : 1));
  const hand = agent.localToWorld(u.hand.position.clone().add(V(0.1, 0.35, 0.05)));
  if (inScene(t, "title")) card.position.set(2.0, 2.3, 2.6);
  else if (inScene(t, "mandate") || inScene(t, "shopAsk")) card.position.set(2.3, 2.45, 1.4);
  else card.position.copy(hand);
  card.lookAt(camera.position);

  // 도장
  const st = stampState(t);
  stamp.visible = st !== null;
  if (st !== null) {
    // 카드의 도장 자리로 비스듬히 다가가 찍는다. 옆에서 보여야 도장 모양이 보인다.
    const normal = camera.position.clone().sub(card.position).normalize();
    const left = new THREE.Vector3().crossVectors(V(0, 1, 0), normal).normalize();
    const target = card.position.clone().add(V(0, -0.35, 0)).add(left.clone().multiplyScalar(-0.22)).add(normal.clone().multiplyScalar(0.03));
    const away = normal.clone().multiplyScalar(0.55).add(left.clone().multiplyScalar(0.75)).add(V(0, 0.35, 0));
    stamp.position.copy(target).add(away.multiplyScalar(1 - st)).add(normal.clone().multiplyScalar(0.08));
    stamp.lookAt(target.clone().sub(normal.clone().multiplyScalar(0.5)).sub(left.clone().multiplyScalar(0.35)));
    stamp.rotateX(-Math.PI / 2);
  }
  show(L.approve, inScene(t, "mandate") && local(t, "mandate") > S.mandate.dur - 2.9 ? pop(prog(t, "mandate", S.mandate.dur - 2.9, S.mandate.dur - 2.4)) : 0);
  L.approve.position.set(0.6, 3.15, 1.3);
  show(L.agentSign, inScene(t, "ride") && a.riding > 0.38 && a.riding < 0.46 ? 1 : 0);
  L.agentSign.position.copy(a.pos).add(V(-0.2, 0.75, 0));

  // 학사 창구 확인
  const checking = inScene(t, "counter");
  show(check, checking || inScene(t, "price") || inScene(t, "shopDone") ? 1 : 0);
  if (checking) {
    const v = local(t, "counter");
    const rows = ["서명", "사이트", "서류", "기간", "횟수"].map((n, i) => [n, v > 1.0 + i * 0.75 ? "ok" : null]);
    check.userData.draw("창구가 확인", rows);
    check.position.set(24.3, 3.15, -3.0);
  }
  const docIn = checking ? ease(prog(t, "counter", 5.0, 6.4)) : between(t, "reuse", "reuse") ? 1 : 0;
  show(doc, docIn ? 1 : 0);
  show(docLabel, docIn > 0.9 ? 1 : 0);
  if (docIn) {
    const from = V(24.9, 1.6, -6.0);
    const to = agent.localToWorld(V(-0.55, 1.0, 0.35));
    doc.position.copy(from.lerp(to, docIn));
    doc.lookAt(camera.position);
    docLabel.position.copy(doc.position).add(V(0, 0.55, 0));
  }

  // 재사용 거절
  const re = inScene(t, "reuse") ? local(t, "reuse") : -1;
  gate.visible = re >= 0;
  gate.position.set(22.9, 0, -4.2);
  gate.rotation.y = 0.2;
  arm.rotation.z = re >= 0 ? lerp(1.4, 0, ease(clamp((re - 0.8) / 0.8))) : 1.4;
  show(L.reuse, re > 1.7 ? pop(clamp((re - 1.7) / 0.5)) : 0);
  L.reuse.position.copy(ADMIN_SPOT).add(V(-0.3, 2.75, 0.9));

  // 상점: 가격
  const pr = inScene(t, "price") ? local(t, "price") : -1;
  const flip = pr >= 0 ? clamp((pr - 1.6) / 0.6) : 0;
  show(L.price, pr >= 0 && flip < 0.5 ? 1 - flip * 2 : 0);
  show(L.price2, pr >= 0 && flip >= 0.5 ? (flip - 0.5) * 2 : 0);
  L.price.position.set(24.4, 3.35, 7.4);
  L.price2.position.set(24.4, 3.35, 7.4);
  if (pr >= 0) {
    const renewed = pr > S.price.dur * 0.55;
    check.userData.draw("상점이 확인", [["서명", "ok"], ["상품, 수량", "ok"], ["금액", pr > 2.2 && !renewed ? "no" : renewed ? null : null], ["횟수", null]]);
    check.position.set(23.2, 3.0, 3.6);
  }
  show(L.askAgain, pr > 3.2 && pr < S.price.dur * 0.55 + 0.6 ? pop(clamp((pr - 3.2) / 0.5)) : 0);
  L.askAgain.position.copy(SHOP_SPOT).add(V(-0.5, 2.45, 0.7));
  show(L.phone, pr > S.price.dur * 0.55 ? pop(clamp((pr - S.price.dur * 0.55) / 0.5)) : 0);
  L.phone.position.copy(SHOP_SPOT).add(V(-0.6, 2.55, 0.8));

  // 상점: 주문 끝
  const sd = inScene(t, "shopDone") ? local(t, "shopDone") : -1;
  if (sd >= 0) {
    check.userData.draw("상점이 확인", [["서명", "ok"], ["상품, 수량", "ok"], ["금액 10,900원", sd > 0.6 ? "ok" : null], ["횟수", sd > 1.1 ? "ok" : null]]);
    check.position.set(23.2, 3.0, 3.6);
  }
  show(box, sd > 1.6 ? pop(clamp((sd - 1.6) / 0.6)) : 0);
  box.position.copy(SHOP_SPOT).add(V(-0.6, 0.23, 0.6));
  show(boxLabel, sd > 2.2 ? 1 : 0);
  boxLabel.position.copy(box.position).add(V(0, 0.75, 0));

  // 수상한 메일
  const ph = inScene(t, "phish") ? local(t, "phish") : -1;
  envelope.visible = ph >= 0;
  if (ph >= 0) {
    const drop = ease(clamp((ph - 0.3) / 1.2));
    const toTray = ease(clamp((ph - 3.2) / 1.2));
    const hang0 = V(1.9, lerp(5.5, 2.3, drop), 1.0);
    envelope.position.copy(hang0.lerp(V(0.15, 1.3, -0.55), toTray));
    envelope.rotation.set(0, -0.4, Math.sin(t * 3) * 0.12 * (1 - toTray));
    fishLine.visible = toTray < 0.2;
    fishHook.visible = toTray < 0.2;
  }
  show(L.phish, ph > 1.3 && ph < 3.4 ? 1 : 0);
  L.phish.position.set(1.9, 2.75, 1.0);
  show(L.hold, ph > 4.3 ? pop(clamp((ph - 4.3) / 0.4)) : 0);
  L.hold.position.set(0.15, 1.85, -0.55);
  show(L.note, ph > 4.8 ? pop(clamp((ph - 4.8) / 0.5)) : 0);
  L.note.position.set(-0.9, 3.05, 0.3);

  // 제목과 끝
  show(L.title, inScene(t, "title") ? pop(prog(t, "title", 0.2, 0.8)) : 0);
  L.title.position.set(-0.6, 3.5, 1.4);
  show(trayLabel, inScene(t, "phish") ? 1 : 0);
  const en = inScene(t, "end") ? local(t, "end") : -1;
  show(L.end1, en > 0.8 && en < 3.8 ? pop(clamp((en - 0.8) / 0.5)) : 0);
  L.end1.position.set(13, 5.9, 3);
  show(L.endTitle, en > 3.6 ? pop(clamp((en - 3.6) / 0.5)) : 0);
  L.endTitle.position.set(13, 7.8, 3);

  card.lookAt(camera.position);
  renderer.render(scene, camera);
};

await document.fonts.ready;
window.ready = true;
