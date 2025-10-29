import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AnaglyphEffect } from 'three/addons/effects/AnaglyphEffect.js';

// Ajusta esta ruta a tu modelo real
const MODEL_WITH_ANIM = new URL('../assets/models/Strut Walking.fbx', import.meta.url).href;
const SKYBOX_CDN = 'https://threejs.org/examples/textures/cube/pisa/';

// DOM
const viewer = document.getElementById('viewer');
const wrap = document.getElementById('viewerWrap');
const btnPlayPause = document.getElementById('btnPlayPause');
const btnSlower = document.getElementById('btnSlower');
const btnFaster = document.getElementById('btnFaster');
const chkAnaglyph = document.getElementById('chkAnaglyph');
const selClip = document.getElementById('selClip');

// Three core
let scene, camera, renderer, orbit, effect;
let useAnaglyph = true;

// Anim
let mixer = null, activeAction = null, clips = [];
const clock = new THREE.Clock();
let modelRoot = null;

init();

async function init(){
  // Escena y fondo
  scene = new THREE.Scene();
  const cube = await loadSkybox(SKYBOX_CDN).catch(()=>null);
  scene.background = cube || new THREE.Color(0x0b1020);

  // Cámara
  camera = new THREE.PerspectiveCamera(60, 16/9, 0.01, 200);
  camera.position.set(0, 1.6, 6);

  addLights();
  addGround();

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias:true, alpha:false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  // importante: asegurar estilo correcto del canvas
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  viewer.appendChild(renderer.domElement);

  // Efecto anaglifo
  effect = new AnaglyphEffect(renderer);

  // Controles
  orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.enablePan = true;
  orbit.minDistance = 1.2;
  orbit.maxDistance = 30;
  orbit.target.set(0, 1.2, 0);
  orbit.maxPolarAngle = Math.PI * 0.9;
  orbit.minPolarAngle = Math.PI * 0.15;

  // Primera redimensión (asegura tamaño inicial correcto)
  resizeToContainer();
  // Recalcular cuando cambia tamaño de ventana
  window.addEventListener('resize', resizeToContainer, { passive:true });

  // Cargar modelo y animaciones
  await loadCharacterWithEmbeddedAnimation();

  // UI wiring
  wireUI();

  // start loop
  renderer.setAnimationLoop(tick);
}

function wireUI(){
  btnPlayPause.addEventListener('click', ()=>{
    if (!mixer || !activeAction) return;
    if (mixer.timeScale === 0){
      mixer.timeScale = 1;
      btnPlayPause.innerHTML = `<i class="bi bi-pause-fill"></i> Pausar`;
    } else {
      mixer.timeScale = 0;
      btnPlayPause.innerHTML = `<i class="bi bi-play-fill"></i> Reproducir`;
    }
  });

  btnSlower.addEventListener('click', ()=>{
    if (!mixer) return;
    mixer.timeScale = Math.max(0, (mixer.timeScale || 1) - 0.25);
  });

  btnFaster.addEventListener('click', ()=>{
    if (!mixer) return;
    mixer.timeScale = (mixer.timeScale || 1) + 0.25;
  });

  chkAnaglyph.addEventListener('change', ()=>{
    useAnaglyph = chkAnaglyph.checked;
  });

  selClip.addEventListener('change', ()=>{
    if (!mixer || clips.length === 0) return;
    const idx = parseInt(selClip.value, 10);
    if (isNaN(idx) || idx < 0 || idx >= clips.length) return;
    playClip(clips[idx]);
  });
}

function addLights(){
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  scene.add(new THREE.HemisphereLight(0xbfdfff, 0x404040, 0.65));

  const dir = new THREE.DirectionalLight(0xffffff, 1.0);
  dir.position.set(6, 12, 6);
  dir.castShadow = true;
  dir.shadow.mapSize.set(2048, 2048);
  const d = 20;
  Object.assign(dir.shadow.camera, { left:-d, right:d, top:d, bottom:-d, near:0.5, far:60 });
  scene.add(dir);
}

function addGround(){
  const g = new THREE.PlaneGeometry(200, 200);
  const m = new THREE.MeshStandardMaterial({ color:0x2a2f3a, metalness:0, roughness:0.95 });
  const ground = new THREE.Mesh(g, m);
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  scene.add(ground);
}

function resizeToContainer(){
  // important: wrap must have computed size (flex child)
  const rect = wrap.getBoundingClientRect();
  const w = Math.max(10, Math.floor(rect.width));
  const h = Math.max(10, Math.floor(rect.height));
  if (!camera || !renderer) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  if (effect && typeof effect.setSize === 'function') effect.setSize(w, h);
}

function loadSkybox(base){
  return new Promise((resolve, reject)=>{
    const urls = ['px','nx','py','ny','pz','nz'].map(f => `${base}${f}.png`);
    new THREE.CubeTextureLoader().load(urls, resolve, undefined, reject);
  });
}

async function loadCharacterWithEmbeddedAnimation(){
  const loader = new FBXLoader();
  try{
    const obj = await loader.loadAsync(MODEL_WITH_ANIM);

    obj.traverse(o=>{
      if (o.isMesh){
        o.castShadow = true;
        o.receiveShadow = false;
        if (o.material) o.material.side = THREE.FrontSide;
      }
    });

    // Centrar y pegar al piso (1.8m alto aproximado)
    centerAndDropToFloor(obj, 1.8);
    modelRoot = obj;
    scene.add(modelRoot);

    clips = obj.animations || [];
    mixer = new THREE.AnimationMixer(modelRoot);

    // Popular selector
    selClip.innerHTML = '';
    if (clips.length > 0){
      clips.forEach((c, i)=>{
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${i+1}. ${c.name || 'Clip'} (${c.duration.toFixed(2)}s)`;
        selClip.appendChild(opt);
      });
      selClip.value = '0';
      playClip(clips[0]);
      btnPlayPause.innerHTML = `<i class="bi bi-pause-fill"></i> Pausar`;
    } else {
      const opt = document.createElement('option');
      opt.value = '-1';
      opt.textContent = '(sin clips)';
      selClip.appendChild(opt);
      btnPlayPause.disabled = true;
      btnFaster.disabled = true;
      btnSlower.disabled = true;
    }

    // ajustar target de la cámara al centro del personaje (torso)
    const box = new THREE.Box3().setFromObject(modelRoot);
    const c = box.getCenter(new THREE.Vector3());
    orbit.target.set(c.x, Math.max(c.y, 1.2), c.z);
    orbit.update();

    // una última redimensión por si la caja cambió el layout
    requestAnimationFrame(() => resizeToContainer());

  } catch (e) {
    console.error('[Modelo] Error al cargar:', e);
  }
}

function playClip(clip){
  if (!clip || !mixer) return;

  const action = mixer.clipAction(clip, modelRoot);
  action.reset();
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.clampWhenFinished = false;
  action.enabled = true;
  action.weight = 1.0;
  action.play();

  if (activeAction && activeAction !== action){
    activeAction.crossFadeTo(action, 0.35, false);
  }
  activeAction = action;
  mixer.timeScale = 1;
}

function centerAndDropToFloor(root, targetHeight = null){
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  // centrar en XZ
  root.position.sub(new THREE.Vector3(center.x, 0, center.z));

  // escalar a altura deseada (~humano)
  if (targetHeight && size.y > 0){
    const s = targetHeight / size.y;
    root.scale.setScalar(s);
  }

  // recalcular y pegar al piso
  const finalBox = new THREE.Box3().setFromObject(root);
  root.position.y -= finalBox.min.y;
}

function tick(){
  const dt = clock.getDelta();
  if (mixer) mixer.update(dt);
  orbit.update();

  if (useAnaglyph && effect){
    effect.render(scene, camera);
  } else {
    renderer.render(scene, camera);
  }
}
