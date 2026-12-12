import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const canvas = document.getElementById('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111111);
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.AmbientLight(0xffffff, 0.55));
const dir = new THREE.DirectionalLight(0xffffff, 1.1);
dir.position.set(1, 2, 3);
scene.add(dir);
const dir2 = new THREE.DirectionalLight(0xffffff, 0.4);
dir2.position.set(-2, -1, -2);
scene.add(dir2);

const grid = new THREE.GridHelper(100, 50, 0x333333, 0x1a1a1a);
scene.add(grid);
const axes = new THREE.AxesHelper(20);
scene.add(axes);

let currentGeom = null;
let mesh = null;
let edgesObj = null;
let pointsObj = null;
let mode = 'shaded';

const badge = document.getElementById('badge');
const status = document.getElementById('status');
const info = document.getElementById('info');
const urlbox = document.getElementById('urlbox');

function b64urlDecode(s) {
  s = (s || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  return decodeURIComponent(escape(atob(s + pad)));
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function clearModel() {
  if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh = null; }
  if (edgesObj) { scene.remove(edgesObj); edgesObj.geometry.dispose(); edgesObj.material.dispose(); edgesObj = null; }
  if (pointsObj) { scene.remove(pointsObj); pointsObj.geometry.dispose(); pointsObj.material.dispose(); pointsObj = null; }
  currentGeom = null;
}

function buildMaterial(m) {
  switch (m) {
    case 'wireframe':
      return new THREE.MeshBasicMaterial({ color: 0x88ccff, wireframe: true });
    case 'flat':
      return new THREE.MeshStandardMaterial({ color: 0x9a9a9a, flatShading: true, metalness: 0.05, roughness: 0.8 });
    case 'xray':
      return new THREE.MeshStandardMaterial({ color: 0x7fd1ff, transparent: true, opacity: 0.32, depthWrite: false, metalness: 0.1, roughness: 0.4 });
    default:
      return new THREE.MeshStandardMaterial({ color: 0xb0b0b0, metalness: 0.12, roughness: 0.65 });
  }
}

function applyGeometry(geom) {
  clearModel();
  currentGeom = geom.clone();
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const size = new THREE.Vector3(); bb.getSize(size);
  const center = new THREE.Vector3(); bb.getCenter(center);

  // mesh
  const mat = buildMaterial(mode);
  mesh = new THREE.Mesh(geom, mat);
  mesh.position.sub(center);
  scene.add(mesh);

  // edges for shadedges mode
  if (mode === 'shadedges') {
    const eg = new THREE.EdgesGeometry(geom, 15);
    edgesObj = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x222222 }));
    edgesObj.position.copy(mesh.position);
    scene.add(edgesObj);
  }

  // points mode: also show points
  if (mode === 'points') {
    const pg = geom.clone();
    pointsObj = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x7fd1ff, size: 0.3, sizeAttenuation: true }));
    pointsObj.position.copy(mesh.position);
    scene.add(pointsObj);
    mesh.visible = false;
  }

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const s = 40 / maxDim;
  mesh.scale.setScalar(s);
  if (edgesObj) edgesObj.scale.setScalar(s);
  if (pointsObj) pointsObj.scale.setScalar(s);
  // re-center positions after scale? position already set pre-scale; scale around origin. center was subtracted before scale, fine.

  const r = 60;
  camera.position.set(r, r * 0.7, r);
  camera.near = 0.1; camera.far = 5000;
  camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.update();

  // grid placement
  grid.position.y = - (size.y * s) / 2;

  badge.textContent = `loaded · ${geom.attributes.position.count} verts`;
  info.textContent = `verts: ${geom.attributes.position.count}\nbbox: ${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}\nmode: ${mode}`;
  status.textContent = 'Loaded.';
}

function loadFromProxy(v) {
  status.textContent = 'Loading STL…';
  badge.textContent = 'loading…';
  // Cache-bust: unique query param + no-store fetch options so a re-pushed
  // STL at the same URL is never served stale from browser/proxy cache.
  // STLLoader uses fetch internally; pass cache-busting URL. The proxy
  // itself also sends no-store (app.py) and forwards Cache-Control upstream.
  const bust = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const url = '/proxy?v=' + encodeURIComponent(v) + '&_cb=' + bust;
  const loader = new STLLoader();
  loader.setRequestHeader('Cache-Control', 'no-cache, no-store');
  loader.load(url, (geom) => {
    applyGeometry(geom);
  }, undefined, (err) => {
    status.textContent = 'Load failed: ' + (err && err.message ? err.message : err);
    badge.textContent = 'error';
  });
}

function loadFromRawUrl(rawUrl) {
  // encode the url into v-style param locally by fetching via proxy? proxy needs v.
  // Instead fetch directly (may hit CORS). Prefer proxy: build v.
  const v = btoa(unescape(encodeURIComponent(rawUrl))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // Actually produce base64url
  const b64 = btoa(unescape(encodeURIComponent(rawUrl)));
  const b64url = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  history.replaceState(null, '', '?v=' + b64url);
  urlbox.textContent = rawUrl;
  loadFromProxy(b64url);
}

// params
const params = new URLSearchParams(location.search);
const vParam = params.get('v');
let decodedUrl = '';
if (vParam) {
  try { decodedUrl = b64urlDecode(vParam); } catch (e) { decodedUrl = ''; }
}
urlbox.textContent = decodedUrl || '(no v param)';

// mode handling
const modeSel = document.getElementById('mode');
modeSel.addEventListener('change', () => {
  mode = modeSel.value;
  if (currentGeom) {
    applyGeometry(currentGeom.clone());
  }
});

// background
const bgSel = document.getElementById('bg');
function applyBg() {
  const v = bgSel.value;
  if (v === 'light') scene.background = new THREE.Color(0xeeeeee);
  else if (v === 'checker') scene.background = new THREE.Color(0x1a1a2e);
  else scene.background = new THREE.Color(0x111111);
  grid.visible = document.getElementById('show-grid').checked;
  axes.visible = document.getElementById('show-axes').checked;
}
bgSel.addEventListener('change', applyBg);
document.getElementById('show-grid').addEventListener('change', applyBg);
document.getElementById('show-axes').addEventListener('change', applyBg);

// fit button
document.getElementById('btn-fit').addEventListener('click', () => {
  if (!currentGeom) return;
  const size = new THREE.Vector3(); currentGeom.boundingBox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const s = 40 / maxDim;
  const r = 60;
  camera.position.set(r, r * 0.7, r);
  controls.target.set(0, 0, 0);
  controls.update();
});

// load url button
document.getElementById('btn-loadurl').addEventListener('click', () => {
  const u = document.getElementById('urlinput').value.trim();
  if (!u) return;
  loadFromRawUrl(u);
});

// auto load
if (vParam && decodedUrl) {
  loadFromProxy(vParam);
} else {
  status.textContent = 'Provide ?v=<base64url> or paste a URL.';
}

// render loop
renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
resize();
applyBg();
