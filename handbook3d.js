/* Interactive 3D figures for the AVC 185 handbook.
 *
 * Progressive enhancement, deliberately: every figure ships as a static SVG in
 * the markup. If this module loads it mounts a live three.js version beside it
 * and hides the SVG on screen. The SVG is what prints -- a canvas does not
 * survive a PDF export, so the paper deliverable never depends on this file.
 *
 * The geometry is real. Subdivision is an actual Catmull-Clark implementation
 * on a quad mesh, support loops are actual extra edge loops, and the UV figure
 * is a real cube net folding on its real hinges. Nothing here is a lookalike
 * shape chosen because it renders nicely -- students are being shown the thing
 * the chapter is about.
 *
 * No CDN: three.js is vendored at ./vendor/three.module.min.js
 */
import * as THREE from './vendor/three.module.min.js';

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* =========================================================== quad mesh core */
/* A tiny quad-mesh type, because Catmull-Clark is defined on quads and
   three.js only speaks triangles. Faces are arrays of vertex indices. */

function cube(s = 1) {
  const h = s / 2;
  return {
    verts: [V(-h,-h, h), V( h,-h, h), V( h, h, h), V(-h, h, h),
            V(-h,-h,-h), V( h,-h,-h), V( h, h,-h), V(-h, h,-h)],
    faces: [[0,1,2,3], [5,4,7,6], [4,0,3,7], [1,5,6,2], [3,2,6,7], [4,5,1,0]]
  };
}

/* Split every face into a 3x3 grid whose outer ring hugs the border. That is
   literally what a support loop is: an edge loop placed close to the edge so
   subdivision has nothing left to round off. */
function addSupportLoops(mesh, inset = 0.86) {
  const verts = mesh.verts.map(v => v.clone());
  const faces = [];
  const key = new Map();
  const push = p => {
    const k = `${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`;
    if (key.has(k)) return key.get(k);
    verts.push(p); key.set(k, verts.length - 1); return verts.length - 1;
  };
  mesh.verts.forEach((v, i) => key.set(
    `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`, i));

  for (const f of mesh.faces) {
    const [a, b, c, d] = f.map(i => mesh.verts[i]);
    // bilinear sample of the quad
    const at = (u, w) => {
      const p = a.clone().lerp(b, u), q = d.clone().lerp(c, u);
      return p.lerp(q, w);
    };
    const t = [0, (1 - inset) / 2, 1 - (1 - inset) / 2, 1];
    const g = [];
    for (let r = 0; r < 4; r++) {
      g.push([]);
      for (let col = 0; col < 4; col++) g[r].push(push(at(t[col], t[r])));
    }
    for (let r = 0; r < 3; r++)
      for (let col = 0; col < 3; col++)
        faces.push([g[r][col], g[r][col + 1], g[r + 1][col + 1], g[r + 1][col]]);
  }
  return { verts, faces };
}

/* Catmull-Clark, by the book:
     face point   = centroid of the face
     edge point   = average of the two endpoints and the two adjacent face points
     vertex point = (F + 2R + (n-3)P) / n
   Boundary edges are not handled because nothing here is an open mesh. */
function catmullClark(mesh) {
  const { verts, faces } = mesh;
  const facePts = faces.map(f => {
    const c = V(0, 0, 0);
    f.forEach(i => c.add(verts[i]));
    return c.divideScalar(f.length);
  });

  const ekey = (a, b) => (a < b ? a + '_' + b : b + '_' + a);
  const edges = new Map();
  faces.forEach((f, fi) => {
    for (let e = 0; e < f.length; e++) {
      const a = f[e], b = f[(e + 1) % f.length], k = ekey(a, b);
      let rec = edges.get(k);
      if (!rec) { rec = { a, b, faces: [] }; edges.set(k, rec); }
      rec.faces.push(fi);
    }
  });

  const out = [];
  const origIdx = verts.map(() => -1);
  const faceIdx = [], edgeIdx = new Map();

  // vertex points
  const vFaces = verts.map(() => []), vEdges = verts.map(() => []);
  faces.forEach((f, fi) => f.forEach(i => vFaces[i].push(fi)));
  edges.forEach(rec => { vEdges[rec.a].push(rec); vEdges[rec.b].push(rec); });

  verts.forEach((P, i) => {
    const n = vFaces[i].length;
    const F = V(0, 0, 0);
    vFaces[i].forEach(fi => F.add(facePts[fi]));
    F.divideScalar(n || 1);
    const R = V(0, 0, 0);
    vEdges[i].forEach(rec => R.add(verts[rec.a].clone().add(verts[rec.b]).multiplyScalar(0.5)));
    R.divideScalar(vEdges[i].length || 1);
    const np = F.clone()
      .add(R.multiplyScalar(2))
      .add(P.clone().multiplyScalar(Math.max(n - 3, 0)))
      .divideScalar(n || 1);
    origIdx[i] = out.length; out.push(np);
  });

  facePts.forEach(p => { faceIdx.push(out.length); out.push(p.clone()); });

  edges.forEach((rec, k) => {
    const m = verts[rec.a].clone().add(verts[rec.b]).multiplyScalar(0.5);
    const f = V(0, 0, 0);
    rec.faces.forEach(fi => f.add(facePts[fi]));
    f.divideScalar(rec.faces.length);
    edgeIdx.set(k, out.length);
    out.push(m.clone().add(f).multiplyScalar(0.5));
  });

  const nf = [];
  faces.forEach((f, fi) => {
    for (let e = 0; e < f.length; e++) {
      const prev = f[(e - 1 + f.length) % f.length];
      const cur = f[e], next = f[(e + 1) % f.length];
      nf.push([origIdx[cur], edgeIdx.get(ekey(cur, next)),
               faceIdx[fi], edgeIdx.get(ekey(prev, cur))]);
    }
  });
  return { verts: out, faces: nf };
}

function toGeometry(mesh) {
  const pos = [];
  for (const f of mesh.faces) {
    const [a, b, c, d] = f.map(i => mesh.verts[i]);
    pos.push(a.x,a.y,a.z, b.x,b.y,b.z, c.x,c.y,c.z);
    pos.push(a.x,a.y,a.z, c.x,c.y,c.z, d.x,d.y,d.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/* Wireframe of the QUADS, not of the triangulation -- showing students a
   triangulated cube would contradict the chapter they are reading. */
function quadWire(mesh, color, opacity) {
  const pts = [], seen = new Set();
  for (const f of mesh.faces) {
    for (let e = 0; e < f.length; e++) {
      const a = f[e], b = f[(e + 1) % f.length];
      const k = a < b ? a + '_' + b : b + '_' + a;
      if (seen.has(k)) continue;
      seen.add(k);
      pts.push(mesh.verts[a], mesh.verts[b]);
    }
  }
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

/* ================================================================ scene kit */

function makeScene(host, opts = {}) {
  const fam = getComputedStyle(host).getPropertyValue('--fam').trim() || '#D904A0';
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.localClippingEnabled = !!opts.clipping;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(...(opts.camera || [3.1, 2.2, 3.6]));
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9389, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(new THREE.Color(fam), 0.9);
  rim.position.set(-4, 1, -3);
  scene.add(rim);

  const pivot = new THREE.Group();
  scene.add(pivot);
  let yaw = opts.yaw ?? 0.6, pitch = opts.pitch ?? 0.35, drag = null;
  const apply = () => pivot.rotation.set(pitch, yaw, 0);
  apply();

  host.style.touchAction = 'pan-y';
  if (!opts.noOrbit) host.addEventListener('pointerdown', e => {
    drag = { x: e.clientX, y: e.clientY };
    host.setPointerCapture(e.pointerId);
    host.classList.add('grabbing');
  });
  host.addEventListener('pointermove', e => {
    if (!drag) return;
    yaw += (e.clientX - drag.x) * 0.009;
    pitch = Math.max(-1.2, Math.min(1.2, pitch + (e.clientY - drag.y) * 0.009));
    drag = { x: e.clientX, y: e.clientY };
    apply();
  });
  const stop = e => {
    if (!drag) return;
    drag = null; host.classList.remove('grabbing');
    try { host.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  host.addEventListener('pointerup', stop);
  host.addEventListener('pointercancel', stop);

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    if (opts.onResize) opts.onResize(w, h);
  };
  resize();
  new ResizeObserver(resize).observe(host);

  let raf = null;
  const tick = () => {
    raf = requestAnimationFrame(tick);
    if (opts.spin && !REDUCED && !drag) { yaw += opts.spin; apply(); }
    if (opts.onFrame) opts.onFrame();
    // a figure can take over drawing entirely -- used by the split-view ones,
    // which have to render the same scene twice from two cameras
    if (opts.render) opts.render(renderer, scene, camera, host);
    else renderer.render(scene, camera);
  };
  new IntersectionObserver(es => es.forEach(en => {
    if (en.isIntersecting && !raf) tick();
    else if (!en.isIntersecting && raf) { cancelAnimationFrame(raf); raf = null; }
  }), { rootMargin: '140px' }).observe(host);

  return { scene, pivot, camera, renderer, fam, key };
}

const surface = fam => new THREE.MeshStandardMaterial({
  color: new THREE.Color(fam), roughness: 0.42, metalness: 0.05,
  side: THREE.DoubleSide, flatShading: false
});

/* Control strip. Readouts are refreshed as a group on every change, because
   more than one of them can describe the same shared state -- chapter 14's two
   sliders both report one position inside the triangle. */
function controls(host, defs) {
  const bar = document.createElement('div');
  bar.className = 'd3-controls';
  const readouts = [];
  const refreshAll = () => readouts.forEach(r => {
    r.out.textContent = r.def.readout(parseFloat(r.input.value));
  });

  defs.forEach(d => {
    const wrap = document.createElement('label');
    wrap.className = 'd3-ctl' + (d.type === 'check' ? ' is-toggle' : '');
    const i = document.createElement('input');
    if (d.type === 'range') {
      wrap.insertAdjacentHTML('beforeend', `<span>${d.label}</span>`);
      Object.assign(i, { type: 'range', min: d.min, max: d.max, step: d.step, value: d.value });
      wrap.appendChild(i);
      if (d.readout) {
        const out = document.createElement('b');
        out.textContent = d.readout(d.value);
        wrap.appendChild(out);
        readouts.push({ input: i, out, def: d });
      }
      i.addEventListener('input', () => {
        d.onInput(parseFloat(i.value));
        refreshAll();
      });
    } else {
      i.type = 'checkbox'; i.checked = !!d.value;
      i.addEventListener('change', () => { d.onInput(i.checked); refreshAll(); });
      wrap.appendChild(i);
      wrap.insertAdjacentHTML('beforeend', `<span>${d.label}</span>`);
    }
    bar.appendChild(wrap);
  });
  host.parentElement.appendChild(bar);
}

/* ========================================= 04 · subdivision surface, for real */

function subdivision(host) {
  const S = makeScene(host, { spin: 0.0015 });
  let level = 1, supports = false, mesh = null, cageLines = null;

  const cage = quadWire(cube(1.5), 0x1a1714, 0.22);
  S.pivot.add(cage);

  function rebuild() {
    [mesh, cageLines].forEach(o => o && S.pivot.remove(o));
    let m = cube(1.5);
    if (supports) m = addSupportLoops(m);
    for (let i = 0; i < level; i++) m = catmullClark(m);
    mesh = new THREE.Mesh(toGeometry(m), surface(S.fam));
    cageLines = quadWire(m, 0xffffff, level >= 3 ? 0.14 : 0.42);
    S.pivot.add(mesh); S.pivot.add(cageLines);
  }
  rebuild();

  controls(host, [
    { type: 'range', label: 'Subdivision', min: 0, max: 4, step: 1, value: 1,
      readout: v => `${v} · ${(supports ? 54 : 6) * Math.pow(4, v)} faces`,
      onInput: v => { level = v; rebuild(); } },
    { type: 'check', label: 'Support loops', value: false,
      onInput: v => { supports = v; rebuild(); } }
  ]);
}

/* =============================================== 05 · bevel catches the light */

function bevel(host) {
  const S = makeScene(host, { camera: [2.7, 2.0, 3.5] });
  let inset = 0.86, mesh = null, wires = null;

  function rebuild() {
    [mesh, wires].forEach(o => o && S.pivot.remove(o));
    // a bevel IS a pair of edge loops near the edge, then smoothing
    let m = inset >= 0.995 ? cube(1.5) : addSupportLoops(cube(1.5), inset);
    m = catmullClark(m);
    m = catmullClark(m);
    mesh = new THREE.Mesh(toGeometry(m), new THREE.MeshStandardMaterial({
      color: new THREE.Color(S.fam), roughness: 0.16, metalness: 0.3,
      side: THREE.DoubleSide
    }));
    S.pivot.add(mesh);
  }
  rebuild();

  let a = 0;
  const orbit = () => { if (!REDUCED) { a += 0.013; S.key.position.set(Math.cos(a) * 5, 4.2, Math.sin(a) * 5); } };
  const orig = S.renderer.render.bind(S.renderer);
  S.renderer.render = (sc, cam) => { orbit(); orig(sc, cam); };

  controls(host, [
    { type: 'range', label: 'Bevel width', min: 0.4, max: 0.99, step: 0.01, value: 0.86,
      readout: v => (v >= 0.985 ? 'none — sharp' : `${(1 - v).toFixed(2)}`),
      onInput: v => { inset = v; rebuild(); } }
  ]);
}

/* ================================================ 07 · a real cube net folding */

function unwrap(host) {
  const S = makeScene(host, { camera: [0, 1.2, 6.0], yaw: 0, pitch: 0.12 });
  const s = 1.2;
  const mkFace = col => {
    const g = new THREE.PlaneGeometry(s, s);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      color: new THREE.Color(col), roughness: 0.6, side: THREE.DoubleSide
    }));
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g),
      new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.55 })));
    return m;
  };

  const root = new THREE.Group();
  S.pivot.add(root);
  root.add(mkFace(S.fam));                       // the face that stays put

  const hinges = [];
  const flap = (parent, axis, sign, at) => {
    const h = new THREE.Group();
    h.position.copy(at);
    parent.add(h);
    const f = mkFace('#efebe4');
    f.position.set(axis === 'x' ? sign * s / 2 : 0, axis === 'y' ? sign * s / 2 : 0, 0);
    h.add(f);
    hinges.push({ h, axis, sign });
    return h;
  };
  const top = flap(root, 'y',  1, V(0,  s / 2, 0));
  flap(root, 'y', -1, V(0, -s / 2, 0));
  flap(root, 'x',  1, V( s / 2, 0, 0));
  flap(root, 'x', -1, V(-s / 2, 0, 0));
  flap(top,  'y',  1, V(0,  s,    0));           // the back, hinged off the top

  let fold = 0;
  const apply = () => {
    hinges.forEach(({ h, axis, sign }) => {
      const a = fold * Math.PI / 2 * sign;
      if (axis === 'y') h.rotation.x = a; else h.rotation.y = -a;
    });
    root.position.set(0, -fold * s * 0.42, -fold * s * 0.5);
  };
  apply();

  controls(host, [
    { type: 'range', label: 'Fold', min: 0, max: 1, step: 0.01, value: 0,
      readout: v => (v < 0.02 ? 'flat — the UV layout' : v > 0.98 ? 'closed — the model' : 'unfolding'),
      onInput: v => { fold = v; apply(); } }
  ]);
}

/* ============================================ 12 · manifold vs non-manifold */
/* Three states a slicer actually cares about. The interior is painted red, so
   the moment a mesh stops being watertight you can see straight into it --
   which is exactly what the slicer "sees" when it fails. */

function manifold(host) {
  const S = makeScene(host, { camera: [3.4, 2.4, 3.9], spin: 0.0014 });

  const shell = new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.45, side: THREE.FrontSide });
  const inside = new THREE.MeshStandardMaterial({
    color: 0xB5302F, roughness: 0.7, side: THREE.BackSide });

  const s = 1.5, h = s / 2;
  // six faces built individually so one can simply be dropped
  const faces = [];
  const defs = [
    [[0, 0,  h], [0, 0, 0]], [[0, 0, -h], [0, Math.PI, 0]],
    [[ h, 0, 0], [0, Math.PI / 2, 0]], [[-h, 0, 0], [0, -Math.PI / 2, 0]],
    [[0,  h, 0], [-Math.PI / 2, 0, 0]], [[0, -h, 0], [Math.PI / 2, 0, 0]]
  ];
  const grp = new THREE.Group();
  defs.forEach(([p, r]) => {
    const g = new THREE.PlaneGeometry(s, s);
    const outer = new THREE.Mesh(g, shell);
    const inner = new THREE.Mesh(g, inside);
    const f = new THREE.Group();
    f.add(outer); f.add(inner);
    f.position.set(...p); f.rotation.set(...r);
    grp.add(f); faces.push(f);
  });
  S.pivot.add(grp);
  S.pivot.add(new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(s, s, s)),
    new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.4 })));

  // a face standing inside the solid: watertight to the eye, still non-manifold
  const internal = new THREE.Mesh(new THREE.PlaneGeometry(s, s),
    new THREE.MeshStandardMaterial({ color: 0xB5302F, roughness: 0.7,
      side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
  internal.rotation.y = Math.PI / 2;
  internal.visible = false;
  S.pivot.add(internal);

  let mode = 0;
  const VERDICT = [
    'manifold — the slicer can fill it',
    'a hole — no inside and outside',
    'internal face — one edge on 3 faces'
  ];
  const apply = () => {
    faces[0].visible = mode !== 1;      // drop the front face for the hole case
    internal.visible = mode === 2;
  };
  apply();

  controls(host, [
    { type: 'range', label: 'State', min: 0, max: 2, step: 1, value: 0,
      readout: v => VERDICT[v],
      onInput: v => { mode = v; apply(); } }
  ]);
}

/* ======================================================= slicing (unused hook) */

function slicing(host) {
  const S = makeScene(host, { camera: [3.1, 2.4, 3.7], clipping: true, spin: 0.0012 });
  const plane = new THREE.Plane(V(0, -1, 0), 0);
  const H = 2.0, R = 1.0, BASE = -1.0;

  const geo = new THREE.ConeGeometry(R, H, 7);
  geo.translate(0, BASE + H / 2, 0);

  S.pivot.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.5,
    clippingPlanes: [plane], side: THREE.DoubleSide })));
  S.pivot.add(new THREE.Mesh(geo.clone(), new THREE.MeshStandardMaterial({
    color: 0x1a1714, transparent: true, opacity: 0.06, side: THREE.DoubleSide })));

  // one line per printed layer, at that layer's true radius
  const lines = new THREE.Group();
  S.pivot.add(lines);
  const N = 30;
  for (let i = 0; i < N; i++) {
    const y = BASE + (i / N) * H;
    const r = R * (1 - (y - BASE) / H);
    if (r < 0.015) continue;
    const pts = [];
    for (let k = 0; k <= 7; k++) {
      const t = (k / 7) * Math.PI * 2;
      pts.push(V(Math.cos(t) * r, 0, Math.sin(t) * r));
    }
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.3 }));
    l.position.y = y;
    lines.add(l);
  }

  let h = 0.45;
  const apply = () => {
    const y = BASE + h * H;
    plane.constant = y;
    lines.children.forEach(l => { l.visible = l.position.y <= y; });
  };
  apply();

  controls(host, [
    { type: 'range', label: 'Print height', min: 0, max: 1, step: 0.01, value: 0.45,
      readout: v => `layer ${Math.round(v * N)} of ${N}`,
      onInput: v => { h = v; apply(); } }
  ]);
}

/* ================================================================ masthead */
/* The cage and the surface it defines -- the one idea the whole course is
   built on, rotating. Real Catmull-Clark, not a stand-in shape. */

function hero(host) {
  const S = makeScene(host, { camera: [0, 0.9, 5.4], spin: 0.0022, yaw: 0.5, pitch: 0.22 });
  const base = cube(2.0);
  let m = base;
  for (let i = 0; i < 2; i++) m = catmullClark(m);

  S.pivot.add(new THREE.Mesh(toGeometry(m), new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.38, metalness: 0.08,
    side: THREE.DoubleSide })));
  S.pivot.add(quadWire(m, 0xffffff, 0.14));
  S.pivot.add(quadWire(base, 0x1a1714, 0.3));
}

/* ======================================================= shared odds and ends */

/* deterministic value noise -- same bumps every reload, and the same height
   field feeds both the high-poly displacement and the baked normal map */
function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise3(p, f) {
  const x = p.x * f, y = p.y * f, z = p.z * f;
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return L(L(L(c(0,0,0), c(1,0,0), u), L(c(0,1,0), c(1,1,0), u), v),
           L(L(c(0,0,1), c(1,0,1), u), L(c(0,1,1), c(1,1,1), u), v), w) * 2 - 1;
}
const relief = p => noise3(p, 3.2) * 0.5 + noise3(p, 7.4) * 0.22 + noise3(p, 15) * 0.1;

/* A normal map baked from that same height field, on a canvas. This is the
   point of chapter 09: the low poly keeps its silhouette and borrows the
   detail. */
function bakedNormalMap(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const H = (u, v) => {
    const th = u * Math.PI * 2, ph = v * Math.PI;
    return relief(V(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)));
  };
  const e = 1 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const dx = (H(u + e, v) - H(u - e, v)) * 7;
      const dy = (H(u, v + e) - H(u, v - e)) * 7;
      const n = new THREE.Vector3(-dx, -dy, 1).normalize();
      const i = (y * size + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/* Two viewports in one canvas, each drawn from its own camera, with a rule
   between them. Chapters 11 and 13 are both about seeing the same scene from
   two places at once, so they are genuinely split views rather than one view
   with a caption. */
function splitView(host, camLeft, camRight, textLeft, textRight) {
  const wrap = document.createElement('div');
  wrap.className = 'v-labels';
  wrap.innerHTML = `<span>${textLeft}</span><span>${textRight}</span>`;
  host.appendChild(wrap);

  const onResize = (w, h) => {
    const half = w / 2;
    [camLeft, camRight].forEach(c => {
      if (c.isPerspectiveCamera) { c.aspect = half / h; }
      else {
        const s = c.userData.frustum || 4;
        const a = half / h;
        c.left = -s * a; c.right = s * a; c.top = s; c.bottom = -s;
      }
      c.updateProjectionMatrix();
    });
  };

  const render = (renderer, scene) => {
    const w = host.clientWidth, h = host.clientHeight, half = Math.floor(w / 2);
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, half, h);
    renderer.setScissor(0, 0, half, h);
    renderer.render(scene, camLeft);
    renderer.setViewport(half, 0, w - half, h);
    renderer.setScissor(half, 0, w - half, h);
    renderer.render(scene, camRight);
    renderer.setScissorTest(false);
  };
  return { onResize, render };
}

function label(S, text, pos, color = 0x1a1714) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
  ctx.font = '600 46px "JetBrains Mono", monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 48);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
  sp.position.copy(pos);
  sp.scale.set(1.5, 0.28, 1);
  S.pivot.add(sp);
  return sp;
}

/* ====================================================== 01 · navigating space */

function axes(host) {
  const S = makeScene(host, { camera: [3.4, 2.4, 3.8] });
  const obj = new THREE.Group();
  S.pivot.add(obj);

  const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.8, 1.0),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(S.fam), roughness: 0.45 }));
  obj.add(box);
  obj.add(new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry),
    new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.4 })));

  const gizmo = g => {
    const grp = new THREE.Group();
    const A = (dir, col) => grp.add(new THREE.ArrowHelper(dir, V(0,0,0), 1.55, col, 0.26, 0.15));
    A(V(1,0,0), 0xE2504B); A(V(0,1,0), 0x7BB661); A(V(0,0,1), 0x4B7BE2);
    return grp;
  };
  const worldGizmo = gizmo(), localGizmo = gizmo();
  S.pivot.add(worldGizmo);
  obj.add(localGizmo);
  localGizmo.visible = false;

  let tilt = 0.4;
  const apply = () => obj.rotation.set(tilt * 0.6, tilt, tilt * 0.35);
  apply();

  controls(host, [
    { type: 'range', label: 'Object rotation', min: 0, max: 1.6, step: 0.01, value: 0.4,
      readout: v => `${Math.round(v * 57)}°`,
      onInput: v => { tilt = v; apply(); } },
    { type: 'check', label: 'Local orientation', value: false,
      onInput: v => { localGizmo.visible = v; worldGizmo.visible = !v; } }
  ]);
}

/* ============================================= 02 · a face cannot bend, normals */

function topology(host) {
  const S = makeScene(host, { camera: [2.9, 2.2, 3.4] });
  let segs = 1, showN = false, mesh = null, wires = null, norms = null;

  function rebuild() {
    [mesh, wires, norms].forEach(o => o && S.pivot.remove(o));
    const g = new THREE.PlaneGeometry(2.4, 2.4, segs, segs);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      p.setZ(i, Math.cos(x * 1.25) * 0.55 + Math.sin(y * 1.1) * 0.25);
    }
    g.computeVertexNormals();
    mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      color: new THREE.Color(S.fam), roughness: 0.5, side: THREE.DoubleSide,
      flatShading: true }));
    mesh.rotation.x = -0.9;
    wires = new THREE.LineSegments(new THREE.WireframeGeometry(g),
      new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.45 }));
    wires.rotation.x = -0.9;
    S.pivot.add(mesh); S.pivot.add(wires);

    norms = new THREE.Group();
    norms.rotation.x = -0.9;
    norms.visible = showN;
    if (showN) {
      const n = g.attributes.normal;
      for (let i = 0; i < p.count; i += Math.max(1, Math.floor(p.count / 60))) {
        norms.add(new THREE.ArrowHelper(
          V(n.getX(i), n.getY(i), n.getZ(i)).normalize(),
          V(p.getX(i), p.getY(i), p.getZ(i)), 0.42, 0x4B7BE2, 0.1, 0.06));
      }
    }
    S.pivot.add(norms);
  }
  rebuild();

  controls(host, [
    { type: 'range', label: 'Subdivisions', min: 1, max: 10, step: 1, value: 1,
      readout: v => (v === 1 ? '1 face — stays flat' : `${v * v} faces`),
      onInput: v => { segs = v; rebuild(); } },
    { type: 'check', label: 'Show normals', value: false,
      onInput: v => { showN = v; rebuild(); } }
  ]);
}

/* ======================================================== 03 · array modifier */

function array(host) {
  const S = makeScene(host, { camera: [4.6, 2.6, 4.6], spin: 0.001 });
  let count = 5, gap = 1.25, curve = false, grp = null;

  function rebuild() {
    if (grp) S.pivot.remove(grp);
    grp = new THREE.Group();
    const g = new THREE.BoxGeometry(0.7, 0.7, 0.7);
    const m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(S.fam), roughness: 0.45 });
    const base = new THREE.MeshStandardMaterial({ color: 0xece8e0, roughness: 0.6 });
    for (let i = 0; i < count; i++) {
      const cube = new THREE.Mesh(g, i === 0 ? base : m);
      if (curve) {
        const a = (i / Math.max(count - 1, 1)) * Math.PI * 0.95 - Math.PI * 0.47;
        cube.position.set(Math.sin(a) * 2.4, 0, Math.cos(a) * 2.4 - 2.0);
        cube.rotation.y = a;
      } else {
        cube.position.x = (i - (count - 1) / 2) * gap;
      }
      cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(g),
        new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.35 })));
      grp.add(cube);
    }
    S.pivot.add(grp);
  }
  rebuild();

  controls(host, [
    { type: 'range', label: 'Count', min: 1, max: 14, step: 1, value: 5,
      readout: v => `${v}`, onInput: v => { count = v; rebuild(); } },
    { type: 'range', label: 'Offset', min: 0.75, max: 2.0, step: 0.01, value: 1.25,
      readout: v => v.toFixed(2), onInput: v => { gap = v; rebuild(); } },
    { type: 'check', label: 'Follow curve', value: false,
      onInput: v => { curve = v; rebuild(); } }
  ]);
}

/* ================================================= 06 · sculpt vs retopologised */

/* Both meshes describe the SAME form. The sculpt carries every frequency of
   the height field; the retopology carries only the low one -- same silhouette,
   evenly distributed quads, two orders of magnitude fewer faces. The fine
   detail is not lost, it goes to the normal map in chapter 09. */
const R0 = 1.25;
const formLow = p => R0 * (1 + noise3(p.clone().normalize(), 3.2) * 0.5 * 0.19);
const formFull = p => R0 * (1 + relief(p.clone().normalize()) * 0.19);

function retopo(host) {
  const S = makeScene(host, { camera: [3.2, 2.2, 3.6], spin: 0.0014 });

  // the sculpt: dense triangles, every frequency
  const hi = new THREE.IcosahedronGeometry(R0, 6);
  const hp = hi.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i < hp.count; i++) {
    v.fromBufferAttribute(hp, i);
    v.normalize().multiplyScalar(formFull(v));
    hp.setXYZ(i, v.x, v.y, v.z);
  }
  hi.computeVertexNormals();
  const hiMesh = new THREE.Mesh(hi, new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.55 }));
  const hiWire = new THREE.LineSegments(new THREE.WireframeGeometry(hi),
    new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.09 }));
  S.pivot.add(hiMesh); S.pivot.add(hiWire);

  // the retopology: a quad sphere (cube -> Catmull-Clark) pushed onto the very
  // same form, which is what makes this a retopology and not a different object
  let lo = cube(1.6);
  for (let i = 0; i < 3; i++) lo = catmullClark(lo);
  lo.verts = lo.verts.map(p => p.clone().normalize().multiplyScalar(formLow(p)));
  const loMesh = new THREE.Mesh(toGeometry(lo), new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.55, side: THREE.DoubleSide }));
  const loWire = quadWire(lo, 0x1a1714, 0.5);
  loMesh.visible = loWire.visible = false;
  S.pivot.add(loMesh); S.pivot.add(loWire);

  const hiFaces = hi.attributes.position.count / 3;
  controls(host, [
    { type: 'check', label: 'Show retopology', value: false,
      onInput: v => {
        hiMesh.visible = hiWire.visible = !v;
        loMesh.visible = loWire.visible = v;
        read.textContent = v
          ? `${lo.faces.length} quads — same form`
          : `${hiFaces.toLocaleString()} tris`;
      } }
  ]);
  const read = document.createElement('b');
  read.textContent = `${hiFaces.toLocaleString()} tris`;
  host.parentElement.querySelector('.d3-controls').appendChild(read);
}

/* =================================================== 08 · the material channels */

function channels(host) {
  const S = makeScene(host, { camera: [0, 0.6, 3.9], spin: 0.0013 });
  const nmap = bakedNormalMap(256);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.45, metalness: 0.0 });
  S.pivot.add(new THREE.Mesh(new THREE.SphereGeometry(1.25, 96, 64), mat));

  controls(host, [
    { type: 'range', label: 'Roughness', min: 0, max: 1, step: 0.01, value: 0.45,
      readout: v => v.toFixed(2), onInput: v => { mat.roughness = v; } },
    { type: 'range', label: 'Metallic', min: 0, max: 1, step: 0.01, value: 0,
      readout: v => v.toFixed(2), onInput: v => { mat.metalness = v; } },
    { type: 'check', label: 'Normal map', value: false,
      onInput: v => { mat.normalMap = v ? nmap : null; mat.needsUpdate = true; } }
  ]);
}

/* ================================================ 09 · baking high onto low poly */

function baking(host) {
  const S = makeScene(host, { camera: [3.1, 2.1, 3.5], spin: 0.0013 });
  const nmap = bakedNormalMap(256);

  const hi = new THREE.SphereGeometry(1.2, 192, 128);
  const hp = hi.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i < hp.count; i++) {
    v.fromBufferAttribute(hp, i);
    v.multiplyScalar(1 + relief(v) * 0.14);
    hp.setXYZ(i, v.x, v.y, v.z);
  }
  hi.computeVertexNormals();
  const hiMesh = new THREE.Mesh(hi, new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.5 }));
  S.pivot.add(hiMesh);

  const loMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(S.fam), roughness: 0.5, flatShading: true });
  const loMesh = new THREE.Mesh(new THREE.SphereGeometry(1.2, 22, 14), loMat);
  const loWire = new THREE.LineSegments(
    new THREE.WireframeGeometry(loMesh.geometry),
    new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.3 }));
  loMesh.visible = loWire.visible = false;
  S.pivot.add(loMesh); S.pivot.add(loWire);

  let onLow = false, baked = false;
  const sync = () => {
    hiMesh.visible = !onLow;
    loMesh.visible = loWire.visible = onLow;
    loMat.normalMap = baked ? nmap : null;
    loMat.flatShading = !baked;
    loMat.needsUpdate = true;
  };
  controls(host, [
    { type: 'check', label: 'Low poly', value: false,
      onInput: v => { onLow = v; sync(); } },
    { type: 'check', label: 'Baked normal map', value: false,
      onInput: v => {
        baked = v;
        // baking only means anything on the low poly, so bring it along --
        // and keep the other checkbox honest about it
        if (v) { onLow = true; lowBox.checked = true; }
        sync();
      } }
  ]);
  const lowBox = host.parentElement.querySelectorAll('input[type=checkbox]')[0];
}

/* ====================================================== 10 · three point lighting */

function lighting(host) {
  const S = makeScene(host, { camera: [0, 2.0, 6.2], pitch: 0.12 });
  // this figure is about the lights, so drop the kit's default rig
  S.scene.children.filter(o => o.isLight).forEach(o => S.scene.remove(o));
  S.scene.add(new THREE.AmbientLight(0xffffff, 0.12));

  let m = cube(1.5);
  for (let i = 0; i < 3; i++) m = catmullClark(m);
  S.pivot.add(new THREE.Mesh(toGeometry(m), new THREE.MeshStandardMaterial({
    color: 0xe6e1d8, roughness: 0.5 })));

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 5.5),
    new THREE.MeshStandardMaterial({ color: 0xded8cd, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.25;
  S.pivot.add(floor);

  const mk = (col, pos, intensity) => {
    const l = new THREE.PointLight(col, intensity, 22, 2);
    l.position.copy(pos);
    S.pivot.add(l);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12),
      new THREE.MeshBasicMaterial({ color: col }));
    bulb.position.copy(pos);
    S.pivot.add(bulb);
    return l;
  };
  const key  = mk(0xfff3e2, V(-2.6, 2.4, 2.6), 26);
  const fill = mk(0xdce8ff, V( 3.0, 0.7, 1.8),  7);
  const rim  = mk(new THREE.Color(S.fam), V(0.4, 1.9, -3.1), 20);

  controls(host, [
    { type: 'range', label: 'Key', min: 0, max: 50, step: 1, value: 26,
      readout: v => `${v}`, onInput: v => { key.intensity = v; } },
    { type: 'range', label: 'Fill', min: 0, max: 50, step: 1, value: 7,
      readout: v => `${v}`, onInput: v => { fill.intensity = v; } },
    { type: 'range', label: 'Rim', min: 0, max: 50, step: 1, value: 20,
      readout: v => `${v}`, onInput: v => { rim.intensity = v; } }
  ]);
}

/* =================================================== 11 · camera move and easing */

/* Left: the move drawn from above, the way you plan it. Right: what the lens
   actually sees. Linear interpolation on the left looks mechanical; on the
   right it is the only thing that reads as cinematic. */
function camera(host) {
  host.dataset.hint = 'LIVE — SPLIT VIEW';
  const plan = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
  plan.userData.frustum = 4.2;
  plan.position.set(0, 12, 0.001);
  plan.lookAt(0, 0, 0);
  const lens = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  const split = splitView(host, plan, lens, 'THE PLAN — TOP DOWN', 'THROUGH THE LENS');

  host.classList.add('no-orbit');
  const S = makeScene(host, { onResize: split.onResize, render: split.render,
                             yaw: 0, pitch: 0, noOrbit: true });

  const path = new THREE.CatmullRomCurve3([
    V(-3.4, 0.9, 2.6), V(-1.3, 1.1, -1.2), V(1.5, 0.9, -2.3), V(3.4, 1.2, 1.4)
  ]);
  S.pivot.add(new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(path.getPoints(140)),
    new THREE.LineBasicMaterial({ color: new THREE.Color(S.fam),
      transparent: true, opacity: 0.6 })));

  [0, 1 / 3, 2 / 3, 1].forEach(t => {
    const k = new THREE.Mesh(new THREE.OctahedronGeometry(0.12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(S.fam) }));
    k.position.copy(path.getPointAt(t));
    S.pivot.add(k);
  });

  const subject = new THREE.Mesh(new THREE.TorusKnotGeometry(0.52, 0.18, 130, 20),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(S.fam), roughness: 0.42 }));
  S.pivot.add(subject);
  // a couple of landmarks so the right-hand view has parallax to read
  [[-2.2, -2.4], [2.6, -1.4], [0.4, 2.8]].forEach(([x, z], i) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9 + i * 0.4, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xded8cd, roughness: 0.75 }));
    b.position.set(x, -0.55 + (0.9 + i * 0.4) / 2, z);
    S.pivot.add(b);
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16),
    new THREE.MeshStandardMaterial({ color: 0xe4ded3, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.0;
  S.pivot.add(floor);

  // the rig, visible in the top-down half
  const rig = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 4),
    new THREE.MeshStandardMaterial({ color: 0x1a1714, roughness: 0.4 }));
  body.rotation.x = -Math.PI / 2;
  rig.add(body);
  S.pivot.add(rig);

  let t = 0, eased = false, playing = true, slider = null;
  const place = () => {
    const u = eased ? (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2) : t;
    const p = path.getPointAt(Math.min(Math.max(u, 0), 1));
    rig.position.copy(p);
    rig.lookAt(0, 0, 0);
    lens.position.copy(p);
    lens.lookAt(0, 0, 0);
  };
  place();

  const orig = S.renderer.render.bind(S.renderer);
  S.renderer.render = (sc, c) => {
    if (playing && !REDUCED) {
      t = (t + 0.0026) % 1;
      place();
      if (slider) slider.value = t;
    }
    orig(sc, c);
  };

  controls(host, [
    { type: 'range', label: 'Time', min: 0, max: 1, step: 0.001, value: 0,
      readout: v => `frame ${Math.round(v * 140)} of 140`,
      onInput: v => { t = v; playing = false; if (playBox) playBox.checked = false; place(); } },
    { type: 'check', label: 'Ease in / out', value: false,
      onInput: v => { eased = v; place(); } },
    { type: 'check', label: 'Play', value: true,
      onInput: v => { playing = v; } }
  ]);
  slider = host.parentElement.querySelector('input[type=range]');
  const playBox = host.parentElement.querySelectorAll('input[type=checkbox]')[1];
}

/* ============================================= 13 · stereoscopic: two renders */
/* The whole cost of VR in one picture: the same frame, computed twice from two
   eye positions. Objects near the camera shift a lot between the two halves,
   far ones barely move -- that disparity is the depth cue. */

function stereo(host) {
  host.dataset.hint = 'LIVE — ONE RENDER PER EYE';
  const eyeL = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  const eyeR = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  const split = splitView(host, eyeL, eyeR, 'LEFT EYE', 'RIGHT EYE');

  const S = makeScene(host, {
    onResize: split.onResize, render: split.render, spin: 0.0012
  });

  // staggered in depth, so the disparity between the halves is visible
  const near = new THREE.Mesh(new THREE.TorusKnotGeometry(0.42, 0.15, 110, 18),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(S.fam), roughness: 0.4 }));
  near.position.set(0, 0.1, 1.5);
  const mid = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 0),
    new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.55, flatShading: true }));
  mid.position.set(-1.1, -0.2, -0.6);
  const far = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.0),
    new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.7 }));
  far.position.set(1.3, 0.3, -3.0);
  [near, mid, far].forEach(o => S.pivot.add(o));

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14),
    new THREE.MeshStandardMaterial({ color: 0xded8cd, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.0;
  S.pivot.add(floor);

  let ipd = 0.28;
  const place = () => {
    [[eyeL, -1], [eyeR, 1]].forEach(([c, s]) => {
      c.position.set(s * ipd / 2, 0.55, 4.6);
      c.lookAt(0, 0, 0);
    });
  };
  place();
  split.onResize(host.clientWidth || 600, host.clientHeight || 360);

  controls(host, [
    { type: 'range', label: 'Eye separation', min: 0, max: 0.9, step: 0.01, value: 0.28,
      readout: v => (v < 0.01 ? 'identical — no depth' : `${(v * 100).toFixed(0)} mm-ish`),
      onInput: v => { ipd = v; place(); } }
  ]);
}

/* ===================================== 14 · McCloud's triangle, as a 3D space */
/* Scott McCloud, Understanding Comics, ch.2: abstraction is not one axis but a
   triangle. REALITY (resemblance) at one corner, THE PICTURE PLANE (marks as
   themselves) at another, LANGUAGE (iconic, symbolic) at the top. Move inside
   it and the vessel follows: detail falls away toward language, and the form
   flattens into pure marks toward the picture plane. */

function abstraction(host) {
  const S = makeScene(host, { camera: [0.6, 1.4, 6.4], yaw: 0.18, pitch: 0.16 });

  // --- the triangle itself, standing behind the object
  const R = V(-2.9, -1.05, 0), P = V(-0.35, -1.05, 0), L = V(-1.62, 1.35, 0);
  const tri = new THREE.BufferGeometry().setFromPoints([R, P, L]);
  const face = new THREE.Mesh(tri, new THREE.MeshBasicMaterial({
    color: new THREE.Color(S.fam), transparent: true, opacity: 0.1,
    side: THREE.DoubleSide }));
  S.pivot.add(face);
  S.pivot.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([R, P, L]),
    new THREE.LineBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.55 })));
  label(S, 'REALITY', R.clone().add(V(-0.1, -0.33, 0)));
  label(S, 'PICTURE PLANE', P.clone().add(V(0.15, -0.33, 0)));
  label(S, 'LANGUAGE', L.clone().add(V(0, 0.33, 0)));

  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(S.fam) }));
  S.pivot.add(marker);

  // --- the vessel, the most representational thing this course makes
  const profile = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const r = 0.5 + Math.sin(t * Math.PI * 1.08) * 0.33 - t * 0.11;
    profile.push(new THREE.Vector2(Math.max(r, 0.07), t * 2.0 - 1.0));
  }

  let wL = 0, wP = 0, mesh = null, wires = null;

  function rebuild() {
    const wR = Math.max(0, 1 - wL - wP);
    const sum = wR + wL + wP || 1;
    const r = wR / sum, l = wL / sum, p = wP / sum;

    marker.position.copy(
      R.clone().multiplyScalar(r)
       .add(P.clone().multiplyScalar(p))
       .add(L.clone().multiplyScalar(l)));

    [mesh, wires].forEach(o => o && S.pivot.remove(o));
    const seg = Math.max(5, Math.round(56 - l * 48));
    const g = new THREE.LatheGeometry(profile, seg);
    const pos = g.attributes.position, v = V(0, 0, 0);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.multiplyScalar(1 + relief(v) * r * 0.16);   // surface truth, only near reality
      v.z *= 1 - p * 0.94;                          // collapse onto the picture plane
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    g.translate(1.9, 0, 0);

    mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      color: new THREE.Color(S.fam), roughness: 0.5, side: THREE.DoubleSide,
      flatShading: l > 0.35,
      emissive: new THREE.Color(S.fam), emissiveIntensity: p * 0.55 }));
    wires = new THREE.LineSegments(new THREE.WireframeGeometry(g),
      new THREE.LineBasicMaterial({ color: 0x1a1714,
        transparent: true, opacity: 0.1 + l * 0.35 }));
    S.pivot.add(mesh); S.pivot.add(wires);
  }
  rebuild();

  const where = () => {
    const wR = Math.max(0, 1 - wL - wP);
    const m = Math.max(wR, wL, wP);
    if (m < 0.45) return 'somewhere in the middle';
    return wR === m ? 'resemblance' : wL === m ? 'icon, symbol, word' : 'marks as marks';
  };

  controls(host, [
    { type: 'range', label: 'Toward language', min: 0, max: 1, step: 0.01, value: 0,
      readout: () => where(), onInput: v => { wL = Math.min(v, 1 - wP); rebuild(); } },
    { type: 'range', label: 'Toward picture plane', min: 0, max: 1, step: 0.01, value: 0,
      readout: () => where(), onInput: v => { wP = Math.min(v, 1 - wL); rebuild(); } }
  ]);
}

/* ===================================================== masthead · AVC 200 */
/* Squash and stretch, with volume actually conserved: the perpendicular axes
   compensate for the squashed one. That is week two's first real note, and the
   whole course is animation that reacts to something. */

function heroBounce(host) {
  const S = makeScene(host, { camera: [0, 0.9, 7.2], yaw: 0.35, pitch: 0.1 });
  const R = 0.95, FLOOR = -1.7;

  const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(S.fam), roughness: 0.38 }));
  S.pivot.add(ball);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16),
    new THREE.MeshStandardMaterial({ color: 0xded8cd, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR;
  S.pivot.add(floor);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(R * 1.05, 40),
    new THREE.MeshBasicMaterial({ color: 0x1a1714, transparent: true, opacity: 0.12 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = FLOOR + 0.01;
  S.pivot.add(shadow);

  let t = 0;
  const APEX = 2.6, PERIOD = 1.35;
  const orig = S.renderer.render.bind(S.renderer);
  S.renderer.render = (sc, cam) => {
    if (!REDUCED) t += 1 / 60;
    // a parabola per bounce, so the arc reads as gravity rather than a sine
    const u = (t % PERIOD) / PERIOD;
    const h = APEX * 4 * u * (1 - u);
    let y = FLOOR + R + h, sq = 1;
    const CONTACT = 0.16;
    if (h < CONTACT) {
      const k = 1 - h / CONTACT;
      sq = 1 - 0.34 * k * k;                   // squashed on the way in and out
      y = FLOOR + R * sq;
    }
    ball.position.y = y;
    // volume holds: shrink one axis, grow the other two by its square root
    ball.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    const near = Math.max(0, 1 - h / APEX);
    shadow.scale.setScalar(0.55 + near * 0.55);
    shadow.material.opacity = 0.05 + near * 0.13;
    orig(sc, cam);
  };
}

/* ===================================================== masthead · AVC 240 */
/* The dolly zoom, running on its own: focal length climbs while the camera
   walks back far enough to hold the subject exactly the same size. Nothing
   about the subject changes; the whole world behind it does. */

function heroDolly(host) {
  host.classList.add('no-orbit');
  const S = makeScene(host, { camera: [0, 1.0, 6], yaw: 0, pitch: 0, noOrbit: true });
  const SENSOR_H = 24, SUBJECT_H = 1.8;

  const subject = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 1.0, 8, 20),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(S.fam), roughness: 0.45 }));
  subject.position.y = SUBJECT_H / 2 - 0.9;
  S.pivot.add(subject);

  for (let i = 0; i < 10; i++) {
    const z = -2.4 - i * 2.6;
    [-2.3, 2.3].forEach(x => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 3.4, 16),
        new THREE.MeshStandardMaterial({
          color: i % 2 ? 0xe8e2d7 : 0xd9d2c5, roughness: 0.8 }));
      p.position.set(x, 0.8, z);
      S.pivot.add(p);
    });
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 80),
    new THREE.MeshStandardMaterial({ color: 0xded8cd, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.9, -16);
  S.pivot.add(floor);

  let t = 0;
  const orig = S.renderer.render.bind(S.renderer);
  S.renderer.render = (sc, cam) => {
    if (!REDUCED) t += 0.0042;
    const mm = 28 + (Math.sin(t) * 0.5 + 0.5) * 120;      // 28mm .. 148mm
    const fov = 2 * Math.atan(SENSOR_H / 2 / mm) * 180 / Math.PI;
    S.camera.fov = fov;
    S.camera.position.set(
      0, 1.0, (SUBJECT_H * 1.45) / (2 * Math.tan(fov / 2 * Math.PI / 180)));
    S.camera.lookAt(0, 0.35, 0);
    S.camera.updateProjectionMatrix();
    orig(sc, cam);
  };
}

/* ============================================ AVC240 · 01 focal length + dolly zoom */
/* The view IS the figure here, so there is nothing to orbit -- you are looking
   through the lens. Changing focal length alone zooms. Changing it while the
   camera walks in or out to hold the subject the same size is the dolly zoom:
   the subject is pinned and the world behind it compresses or stretches. */

function focal(host) {
  host.classList.add('no-orbit');
  host.dataset.hint = 'LIVE — THROUGH THE LENS';
  const S = makeScene(host, { camera: [0, 1.1, 6], yaw: 0, pitch: 0, noOrbit: true });

  const SENSOR_H = 24;                       // mm, full frame
  const SUBJECT_H = 1.8;

  const subject = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.34, 1.0, 8, 20),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(S.fam), roughness: 0.45 }));
  subject.position.y = SUBJECT_H / 2 - 0.9;
  S.pivot.add(subject);

  // a receding colonnade: the thing that actually shows compression
  for (let i = 0; i < 9; i++) {
    const z = -2.4 - i * 2.6;
    [-2.3, 2.3].forEach(x => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 3.4, 16),
        new THREE.MeshStandardMaterial({
          color: i % 2 ? 0xe8e2d7 : 0xd9d2c5, roughness: 0.8 }));
      p.position.set(x, 0.8, z);
      S.pivot.add(p);
    });
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 70),
    new THREE.MeshStandardMaterial({ color: 0xded8cd, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.9, -14);
  S.pivot.add(floor);

  let mm = 50, dolly = true;
  const apply = () => {
    const fov = 2 * Math.atan(SENSOR_H / 2 / mm) * 180 / Math.PI;
    S.camera.fov = fov;
    // hold the subject the same height in frame => distance scales with focal length
    const d = dolly
      ? (SUBJECT_H * 1.45) / (2 * Math.tan(fov / 2 * Math.PI / 180))
      : 6;
    S.camera.position.set(0, 1.0, d);
    S.camera.lookAt(0, 0.35, 0);
    S.camera.updateProjectionMatrix();
  };
  apply();

  controls(host, [
    { type: 'range', label: 'Focal length', min: 14, max: 200, step: 1, value: 50,
      readout: v => `${v}mm${v < 35 ? ' · wide' : v > 85 ? ' · telephoto' : v >= 45 && v <= 58 ? ' · ≈ the eye' : ''}`,
      onInput: v => { mm = v; apply(); } },
    { type: 'check', label: 'Dolly zoom (hold subject size)', value: true,
      onInput: v => { dolly = v; apply(); } }
  ]);
}

/* ==================================================================== mount */

const FIGURES = {
  hero, axes, topology, array, subdivision, bevel, retopo, unwrap,
  channels, baking, lighting, camera, manifold, stereo, abstraction,
  focal, heroBounce, heroDolly
};

function boot() {
  if (!document.createElement('canvas').getContext('webgl2')) return;  // keep the SVGs
  document.querySelectorAll('[data-fig]').forEach(host => {
    const fn = FIGURES[host.dataset.fig];
    if (!fn) return;
    try {
      fn(host);
      host.classList.add('is-live');
      const fig = host.closest('.diagram');
      if (fig) {
        fig.classList.add('has-live');
        // the badge has to tell the truth about what this figure affords
        fig.dataset.badge = host.dataset.hint
          || (host.classList.contains('no-orbit')
                ? 'LIVE — FIXED VIEW' : 'LIVE — DRAG TO ORBIT');
      }
    } catch (err) {
      console.warn('[handbook3d] figure failed, SVG kept:', host.dataset.fig, err);
    }
  });
}

if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', boot);
else boot();
