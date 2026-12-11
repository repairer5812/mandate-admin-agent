// 설명 영상의 3D 세계: 사람, 비서 로봇, 위임장, 학사 창구, 한빛마트, 전봇대와 전선. 모두 이 영상을 위해 만든 모양이다.
import * as THREE from "/node_modules/three/build/three.module.js";

export const C = {
  sky: 0xeef3f6,
  ground: 0xe7e2d8,
  path: 0xd9d2c4,
  crimson: 0x8b1538,
  robot: 0xfbfbfa,
  screen: 0x1f2a37,
  eye: 0x7fe3c4,
  sweater: 0x7fa7d6,
  skin: 0xf3d2b6,
  hair: 0x3b2a22,
  wood: 0xc89f74,
  wall: 0xf1ece2,
  roof: 0x5d7891,
  mint: 0x8fd6bf,
  wire: 0x39414a,
  pulse: 0xffd36b,
  pole: 0xb9b2a6,
  tree: 0x9ccf9a,
  gray: 0x9aa3ad,
};

const ramp = (() => {
  const data = new Uint8Array([90, 170, 255]);
  const t = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  t.needsUpdate = true;
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  return t;
})();

export const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...extra });

export function mesh(geo, color, pos = [0, 0, 0], extra) {
  const m = new THREE.Mesh(geo, typeof color === "number" ? toon(color, extra) : color);
  m.position.set(...pos);
  return m;
}

/** 캐릭터 아래 둥근 그림자(그림자 맵 대신). */
export function blob(r = 0.6) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.01;
  return m;
}

// 글자 그림 -------------------------------------------------------------------
const FONT = "Pretendard";

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** 말풍선, 표지판 같은 글자 덩어리. lines는 [글, 크기, 색, 굵기] 목록. */
export function textCanvas(lines, { pad = 36, bg = "#ffffff", border = "#d9d4cc", radius = 28, tail = false, minW = 0 } = {}) {
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  const measure = lines.map(([t, size, , weight = 700]) => {
    g.font = `${weight} ${size}px ${FONT}`;
    return { w: g.measureText(t).width, h: size * 1.32 };
  });
  const w = Math.max(minW, ...measure.map((m) => m.w)) + pad * 2;
  const h = measure.reduce((s, m) => s + m.h, 0) + pad * 2 + (tail ? 34 : 0);
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  if (bg) {
    g.fillStyle = bg;
    g.strokeStyle = border;
    g.lineWidth = 5;
    roundRect(g, 3, 3, c.width - 6, c.height - 6 - (tail ? 34 : 0), radius);
    g.fill();
    if (border) g.stroke();
    if (tail) {
      g.beginPath();
      g.moveTo(c.width * 0.3, c.height - 37);
      g.lineTo(c.width * 0.24, c.height - 4);
      g.lineTo(c.width * 0.42, c.height - 37);
      g.fill();
    }
  }
  let y = pad;
  lines.forEach(([t, size, color = "#1c1c1e", weight = 700], i) => {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    g.textBaseline = "top";
    g.fillText(t, (c.width - measure[i].w) / 2, y);
    y += measure[i].h;
  });
  return c;
}

/** 늘 카메라를 보는 글자판. height는 월드 단위 높이. */
export function label(lines, height, opts) {
  const tex = new THREE.CanvasTexture(textCanvas(lines, opts));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.renderOrder = 10;
  const aspect = tex.image.width / tex.image.height;
  s.scale.set(height * aspect, height, 1);
  s.userData.h = height;
  return s;
}

/** 벽에 붙는 글자판(카메라를 따라 돌지 않는다). */
export function panel(lines, height, opts) {
  const tex = new THREE.CanvasTexture(textCanvas(lines, opts));
  tex.colorSpace = THREE.SRGBColorSpace;
  const aspect = tex.image.width / tex.image.height;
  return new THREE.Mesh(new THREE.PlaneGeometry(height * aspect, height), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
}

// 위임장 -----------------------------------------------------------------------
/** 위임장 카드. draw(state)로 내용과 도장을 다시 그린다. */
export function mandateCard() {
  const c = document.createElement("canvas");
  c.width = 720;
  c.height = 940;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const front = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.436), new THREE.MeshBasicMaterial({ map: tex }));
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.436), new THREE.MeshBasicMaterial({ color: 0xf4efe6 }));
  back.rotation.y = Math.PI;
  const card = new THREE.Group();
  card.add(front, back);
  let last = "";
  card.userData.draw = (s) => {
    const key = JSON.stringify(s);
    if (key === last) return;
    last = key;
    const g = c.getContext("2d");
    g.fillStyle = "#fffdf8";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#8b1538";
    g.lineWidth = 10;
    g.strokeRect(16, 16, c.width - 32, c.height - 32);
    g.fillStyle = "#8b1538";
    g.font = `800 76px ${FONT}`;
    g.textBaseline = "top";
    g.fillText("위임장", 58, 56);
    g.font = `600 30px ${FONT}`;
    g.fillStyle = "#5e5e64";
    g.fillText(s.site ?? "", 60, 150);
    const rows = s.rows ?? [];
    rows.slice(0, s.shown ?? rows.length).forEach(([k, v], i) => {
      const y = 220 + i * 92;
      g.strokeStyle = "#e3e1de";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(58, y + 76);
      g.lineTo(c.width - 58, y + 76);
      g.stroke();
      g.fillStyle = "#5e5e64";
      g.font = `600 32px ${FONT}`;
      g.fillText(k, 60, y + 18);
      g.fillStyle = s.redRow === i ? "#b3261e" : "#1c1c1e";
      g.font = `800 40px ${FONT}`;
      g.fillText(v, 230, y + 12);
    });
    g.fillStyle = "#5e5e64";
    g.font = `600 28px ${FONT}`;
    g.fillText(s.sealed ? "사용자 키로 서명됨" : "사람 승인을 기다림", 60, 850);
    if (s.sealed) {
      g.save();
      g.translate(560, 790);
      g.rotate(-0.22);
      g.strokeStyle = "#8b1538";
      g.lineWidth = 12;
      g.beginPath();
      g.arc(0, 0, 92, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "#8b1538";
      g.font = `900 56px ${FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("승인", 0, 4);
      g.restore();
    }
    if (s.used) {
      g.save();
      g.translate(360, 470);
      g.rotate(-0.3);
      g.strokeStyle = "rgba(80,80,86,0.85)";
      g.lineWidth = 14;
      g.strokeRect(-230, -70, 460, 140);
      g.fillStyle = "rgba(80,80,86,0.85)";
      g.font = `900 92px ${FONT}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("사용됨", 0, 6);
      g.restore();
    }
    tex.needsUpdate = true;
  };
  return card;
}

/** 확인 목록 판: rows는 [글, 상태] 목록, 상태는 null(아직), "ok", "no". */
export function checklist() {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 560;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.renderOrder = 11;
  s.scale.set(1.6, 1.4, 1);
  let last = "";
  s.userData.draw = (title, rows) => {
    const key = JSON.stringify([title, rows]);
    if (key === last) return;
    last = key;
    const g = c.getContext("2d");
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#ffffff";
    g.strokeStyle = "#cfccc8";
    g.lineWidth = 6;
    roundRect(g, 4, 4, c.width - 8, c.height - 8, 28);
    g.fill();
    g.stroke();
    g.fillStyle = "#1c1c1e";
    g.font = `800 44px ${FONT}`;
    g.textBaseline = "top";
    g.fillText(title, 40, 32);
    rows.forEach(([t, st], i) => {
      const y = 110 + i * 84;
      g.fillStyle = st === "no" ? "#b3261e" : "#1c1c1e";
      g.font = `700 40px ${FONT}`;
      g.fillText(t, 110, y + 14);
      g.lineWidth = 10;
      g.lineCap = "round";
      if (st === "ok") {
        g.strokeStyle = "#2c7a4b";
        g.beginPath();
        g.moveTo(44, y + 38);
        g.lineTo(62, y + 58);
        g.lineTo(92, y + 20);
        g.stroke();
      } else if (st === "no") {
        g.strokeStyle = "#b3261e";
        g.beginPath();
        g.moveTo(46, y + 18);
        g.lineTo(86, y + 58);
        g.moveTo(86, y + 18);
        g.lineTo(46, y + 58);
        g.stroke();
      } else {
        g.strokeStyle = "#cfccc8";
        g.beginPath();
        g.arc(68, y + 38, 18, 0, Math.PI * 2);
        g.stroke();
      }
    });
    tex.needsUpdate = true;
  };
  return s;
}

// 인물 -------------------------------------------------------------------------
export function person() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.12, 0.7), C.wood, [0, 0.62, 0]));
  for (const [x, z] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.62), C.wood, [x, 0.31, z]));
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.8, 0.7), C.wood, [-0.33, 1.05, 0]));
  g.add(mesh(new THREE.CapsuleGeometry(0.33, 0.45, 6, 16), C.sweater, [0, 1.15, 0]));
  const head = new THREE.Group();
  head.position.set(0.05, 1.92, 0);
  head.add(mesh(new THREE.SphereGeometry(0.42, 32, 24), C.skin));
  const hair = mesh(new THREE.SphereGeometry(0.45, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.55), C.hair, [-0.04, 0.05, 0]);
  hair.rotation.z = 0.35;
  head.add(hair);
  for (const z of [-0.14, 0.14]) {
    head.add(mesh(new THREE.SphereGeometry(0.045, 12, 12), 0x1c1c1e, [0.39, 0.0, z]));
    const cheek = mesh(new THREE.CircleGeometry(0.06, 16), new THREE.MeshBasicMaterial({ color: 0xf2a7a0 }), [0.4, -0.1, z * 1.45]);
    cheek.rotation.y = Math.PI / 2;
    head.add(cheek);
  }
  g.add(head);
  for (const z of [-0.26, 0.26]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.09, 0.38, 4, 10), C.sweater, [0.3, 1.25, z]);
    arm.rotation.z = -1.2;
    g.add(arm);
  }
  g.userData.head = head;
  g.add(blob(0.55));
  return g;
}

export function desk() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(1.2, 0.08, 1.6), C.wood, [0, 1.0, 0]));
  for (const [x, z] of [[-0.5, -0.7], [0.5, -0.7], [-0.5, 0.7], [0.5, 0.7]]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0), C.wood, [x, 0.5, z]));
  g.add(mesh(new THREE.BoxGeometry(0.5, 0.03, 0.7), 0xd7dbe0, [-0.05, 1.06, 0]));
  const screen = mesh(new THREE.BoxGeometry(0.03, 0.46, 0.7), 0xd7dbe0, [0.2, 1.3, 0]);
  screen.rotation.z = 0.18;
  g.add(screen);
  const glow = mesh(new THREE.PlaneGeometry(0.62, 0.38), new THREE.MeshBasicMaterial({ color: 0xbfe7ff }), [0.18, 1.3, 0]);
  glow.rotation.y = -Math.PI / 2;
  glow.rotation.x = 0.18;
  g.add(glow);
  g.add(mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.2, 16), 0xffffff, [0.1, 1.14, 0.55]));
  return g;
}

// 비서 로봇 ---------------------------------------------------------------------
export function robot({ eye = C.eye, body = C.robot, accent = C.crimson, scale = 1 } = {}) {
  const g = new THREE.Group();
  const inner = new THREE.Group();
  g.add(inner);
  inner.add(mesh(new THREE.CapsuleGeometry(0.34, 0.3, 6, 18), body, [0, 0.62, 0]));
  const belt = mesh(new THREE.TorusGeometry(0.345, 0.035, 8, 32), accent, [0, 0.55, 0]);
  belt.rotation.x = Math.PI / 2;
  inner.add(belt);
  for (const x of [-0.16, 0.16]) inner.add(mesh(new THREE.SphereGeometry(0.12, 16, 12), body, [x, 0.12, 0.02]));
  const head = new THREE.Group();
  head.position.y = 1.32;
  head.add(mesh(new THREE.SphereGeometry(0.48, 32, 24), body)).scale.set(1.15, 0.92, 1);
  const face = mesh(new THREE.CircleGeometry(0.34, 32), new THREE.MeshBasicMaterial({ color: C.screen }), [0, 0, 0.47]);
  face.scale.set(1.25, 0.86, 1);
  head.add(face);
  const eyes = [];
  for (const x of [-0.15, 0.15]) {
    const e = mesh(new THREE.CapsuleGeometry(0.05, 0.08, 4, 10), new THREE.MeshBasicMaterial({ color: eye }), [x, 0.02, 0.485]);
    head.add(e);
    eyes.push(e);
  }
  const mouth = mesh(new THREE.TorusGeometry(0.06, 0.016, 6, 16, Math.PI), new THREE.MeshBasicMaterial({ color: eye }), [0, -0.12, 0.485]);
  mouth.rotation.z = Math.PI;
  head.add(mouth);
  head.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.28), C.gray, [0, 0.55, 0]));
  head.add(mesh(new THREE.SphereGeometry(0.07, 16, 12), accent, [0, 0.72, 0]));
  inner.add(head);
  const arms = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0.4 * side, 0.82, 0);
    const arm = mesh(new THREE.CapsuleGeometry(0.07, 0.26, 4, 10), body, [0.06 * side, -0.16, 0]);
    pivot.add(arm);
    pivot.add(mesh(new THREE.SphereGeometry(0.085, 12, 10), body, [0.1 * side, -0.34, 0]));
    inner.add(pivot);
    arms.push(pivot);
  }
  const hand = new THREE.Group();
  hand.position.set(0.55, 0.92, 0.32);
  inner.add(hand);
  g.add(blob(0.45));
  g.scale.setScalar(scale);
  g.userData = { inner, head, eyes, arms, hand, mouth };
  return g;
}

// 건물 -------------------------------------------------------------------------
function counterWindow(clerk) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(2.0, 1.4, 0.12), C.screen, [0, 1.6, 0]));
  g.add(mesh(new THREE.BoxGeometry(2.3, 0.12, 0.6), C.wood, [0, 0.9, 0.25]));
  clerk.position.set(0, 0.3, -0.4);
  g.add(clerk);
  return g;
}

export function adminCenter() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(6, 3.6, 5), C.wall, [0, 1.8, 0]));
  const tri = new THREE.Shape([new THREE.Vector2(-3.4, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(0, 1.5)]);
  const roof = mesh(new THREE.ExtrudeGeometry(tri, { depth: 5.4, bevelEnabled: false }), C.roof, [0, 3.6, -2.7]);
  g.add(roof);
  for (const x of [-2.4, -0.8, 0.8, 2.4]) g.add(mesh(new THREE.CylinderGeometry(0.16, 0.18, 3.4, 16), 0xffffff, [x, 1.7, 2.75]));
  g.add(mesh(new THREE.BoxGeometry(6.4, 0.2, 0.6), 0xffffff, [0, 3.5, 2.75]));
  const sign = panel([["학사 창구 (모의)", 64, "#1c1c1e", 800]], 0.5, { bg: "#ffffff", border: "#5d7891" });
  sign.position.set(0, 3.0, 2.56);
  g.add(sign);
  const clerk = robot({ eye: 0xffd36b, body: 0xe9edf1, accent: C.roof, scale: 0.85 });
  const win = counterWindow(clerk);
  win.position.set(0, 0, 2.55);
  g.add(win);
  const pole = mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), C.gray, [2.6, 5.3, 0]);
  g.add(pole);
  const flag = mesh(new THREE.PlaneGeometry(0.9, 0.55), C.crimson, [3.05, 6.1, 0]);
  flag.material.side = THREE.DoubleSide;
  g.add(flag);
  g.userData = { clerk, flag };
  return g;
}

export function shop() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(6, 3.2, 5), 0xffffff, [0, 1.6, 0]));
  g.add(mesh(new THREE.BoxGeometry(6.2, 0.25, 5.2), C.mint, [0, 3.3, 0]));
  for (let i = 0; i < 8; i++) {
    const stripe = mesh(new THREE.BoxGeometry(0.78, 0.06, 1.1), i % 2 ? 0xffffff : C.mint, [-2.73 + i * 0.78, 2.75, 2.9]);
    stripe.rotation.x = 0.45;
    g.add(stripe);
  }
  const sign = panel([["한빛마트 (모의)", 64, "#1c1c1e", 800]], 0.5, { bg: "#ffffff", border: "#8fd6bf" });
  sign.position.set(0, 3.32, 2.62);
  g.add(sign);
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < 4; i++) {
      g.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.42, 12), 0x8ec5ea, [1.7 + i * 0.25, 0.75 + s * 0.6, 2.42]));
    }
  g.add(mesh(new THREE.BoxGeometry(1.3, 0.06, 0.4), C.wood, [2.08, 0.52, 2.42]));
  g.add(mesh(new THREE.BoxGeometry(1.3, 0.06, 0.4), C.wood, [2.08, 1.12, 2.42]));
  const clerk = robot({ eye: 0x7fe3c4, body: 0xf2fbf7, accent: 0x5bb79a, scale: 0.85 });
  const win = counterWindow(clerk);
  win.position.set(-0.8, 0, 2.55);
  g.add(win);
  g.userData = { clerk };
  return g;
}

// 네트워크: 공유기, 랜선, 광케이블, 분배함, 인터넷 교환기, 서버함 ---------------------------------
export function router() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.16, 0.45), 0xffffff, [0, 0.08, 0]));
  for (const x of [-0.25, 0.25]) {
    const ant = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5), 0xffffff, [x, 0.38, -0.18]);
    ant.rotation.z = x > 0 ? -0.2 : 0.2;
    g.add(ant);
  }
  const leds = [];
  for (let i = 0; i < 4; i++) {
    const led = mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: 0x5bd28f }), [-0.2 + i * 0.12, 0.12, 0.23]);
    g.add(led);
    leds.push(led);
  }
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.07, 0.04), 0xdfe5ea, [0.3, 0.08, 0.23]));
  g.userData.leds = leds;
  return g;
}

/** 속이 보이는 케이블. 겉은 투명 관, 가운데는 빛나는 심. */
export function cable(points, { radius, shell, core }) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, radius, 16), new THREE.MeshBasicMaterial({ color: shell, transparent: true, opacity: 0.28, depthWrite: false })));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 120, radius * 0.18, 8), new THREE.MeshBasicMaterial({ color: core })));
  return { curve, group: g };
}

/** 랜선 끝의 플러그(RJ45 모양). */
export function plug(color) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.22, 0.16, 0.28), new THREE.MeshBasicMaterial({ color: 0xe9f4ff, transparent: true, opacity: 0.85 })));
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.04, 0.16), color, [0, 0.1, 0.02]));
  return g;
}

export function cabinet(text) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.9, 1.3, 0.6), 0xd5d9de, [0, 0.65, 0]));
  g.add(mesh(new THREE.BoxGeometry(0.78, 1.1, 0.02), 0xc4c9cf, [0, 0.68, 0.31]));
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: i === 1 ? 0xffd36b : 0x5bd28f }), [-0.2 + i * 0.2, 1.15, 0.33]));
  const sign = panel([[text, 52, "#1c1c1e", 800]], 0.26, { pad: 16, radius: 12 });
  sign.position.set(0, 0.85, 0.33);
  g.add(sign);
  g.add(blob(0.6));
  return g;
}

export function hub() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.9, 1.05, 1.1, 32), 0xffffff, [0, 0.55, 0]));
  g.add(mesh(new THREE.SphereGeometry(0.55, 24, 16), new THREE.MeshBasicMaterial({ color: 0x9fe9ff, transparent: true, opacity: 0.85 }), [0, 1.35, 0]));
  const ring = mesh(new THREE.TorusGeometry(0.95, 0.05, 8, 40), 0x6ee7ff, [0, 1.1, 0]);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  g.add(blob(1.1));
  g.userData.core = g.children[1];
  return g;
}

export function serverBox() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.7, 1.4, 0.7), 0x2d3642, [0, 0.7, 0]));
  const leds = [];
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 3; i++) {
      const led = mesh(new THREE.BoxGeometry(0.08, 0.03, 0.02), new THREE.MeshBasicMaterial({ color: 0x6ee7ff }), [-0.18 + i * 0.18, 0.4 + r * 0.25, 0.36]);
      g.add(led);
      leds.push(led);
    }
  g.add(blob(0.55));
  g.userData.leds = leds;
  return g;
}

export function tree(x, z, s = 1) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.9, 10), C.wood, [0, 0.45, 0]));
  g.add(mesh(new THREE.SphereGeometry(0.75, 20, 16), C.tree, [0, 1.35, 0]));
  g.add(mesh(new THREE.SphereGeometry(0.5, 20, 16), C.tree, [0.4, 1.0, 0.2]));
  g.position.set(x, 0, z);
  g.scale.setScalar(s);
  g.add(blob(0.7));
  return g;
}

export function cloud(x, y, z) {
  const g = new THREE.Group();
  for (const [dx, dy, r] of [[0, 0, 0.9], [0.9, -0.1, 0.7], [-0.9, -0.15, 0.65], [0.3, 0.4, 0.6]]) g.add(mesh(new THREE.SphereGeometry(r, 18, 14), 0xffffff, [dx, dy, 0]));
  g.position.set(x, y, z);
  return g;
}
