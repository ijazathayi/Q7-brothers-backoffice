// 3D viewer for a saved custom T-shirt design. Uses the saved 2D images as decals.
import { mediaUrl } from './config.js';

const MODEL_URL = './assets/models/tshirt/tshirt.glb';
const STAGE_ASPECT = 620 / 680;
const STAGE_VIEW_W = 2.10;
const STAGE_VIEW_H = STAGE_VIEW_W / STAGE_ASPECT;

export async function initDesignViewer(container, frontUrl, backUrl) {
  const THREE = await import('./vendor/three/three.module.min.js');
  const { OrbitControls } = await import('./vendor/three/addons/controls/OrbitControls.js');
  const { GLTFLoader } = await import('./vendor/three/addons/loaders/GLTFLoader.js');
  const { DecalGeometry } = await import('./vendor/three/addons/geometries/DecalGeometry.js');

  container.innerHTML = '';
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(0, 0.1, 5);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2a33, 1.35));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
  keyLight.position.set(2.5, 3.5, 5);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xffffff, 1.1);
  fillLight.position.set(-4, 1, 2.5);
  scene.add(fillLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.8;
  controls.minPolarAngle = Math.PI * 0.22;
  controls.maxPolarAngle = Math.PI * 0.66;

  const fabricMat = new THREE.MeshStandardMaterial({ color: 0xe4e4e8, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide });

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const loader = new GLTFLoader();
  let gltf;
  try {
    gltf = await new Promise((resolve, reject) => loader.load(MODEL_URL, resolve, undefined, reject));
  } catch (err) {
    console.error('model load failed', err);
    return;
  }

  const model = gltf.scene;
  const wrapper = new THREE.Group();
  wrapper.add(model);
  model.traverse((obj) => { if (obj.isMesh) { obj.material = fabricMat; obj.frustumCulled = false; } });
  wrapper.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(wrapper);
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const rawSize = rawBox.getSize(new THREE.Vector3());
  model.position.sub(rawCenter);

  const holder = new THREE.Group();
  holder.add(wrapper);
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
  holder.scale.setScalar(2 / maxDim);
  scene.add(holder);
  scene.updateMatrixWorld(true);

  const modelBounds = new THREE.Box3().setFromObject(holder);
  const decalTargets = [];
  model.traverse((obj) => {
    if (obj.isMesh && obj.geometry && obj.geometry.attributes.position && obj.geometry.attributes.normal) decalTargets.push(obj);
  });

  function faceSide(side) {
    const isBack = side === 'back';
    const sphere = modelBounds.getBoundingSphere(new THREE.Sphere());
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const baseDistance = Math.max(sphere.radius / Math.sin(vFov / 2), sphere.radius / Math.sin(hFov / 2)) * 0.98;
    controls.target.set(0, 0, 0);
    camera.position.set(0, 0, isBack ? -baseDistance : baseDistance);
    controls.update();
  }

  async function applySide(sideKey, imageUrl) {
    if (!imageUrl) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = mediaUrl(imageUrl);
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(STAGE_VIEW_W * 400);
    canvas.height = Math.round(STAGE_VIEW_H * 400);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: 0.9, metalness: 0.0 });

    scene.updateMatrixWorld(true);
    const size = modelBounds.getSize(new THREE.Vector3());
    const depth = Math.max(size.z * 0.55, 0.05);
    const isBack = sideKey === 'back';
    const position = new THREE.Vector3(0, 0, isBack ? modelBounds.min.z - 0.001 : modelBounds.max.z + 0.001);
    const orientation = new THREE.Euler(0, isBack ? Math.PI : 0, 0);
    const box = new THREE.Vector3(STAGE_VIEW_W, STAGE_VIEW_H, depth);

    for (const mesh of decalTargets) {
      const geo = new DecalGeometry(mesh, position, orientation, box);
      if (!geo.attributes.position || geo.attributes.position.count === 0) { geo.dispose(); continue; }
      const decal = new THREE.Mesh(geo, mat);
      decal.renderOrder = 2;
      decal.frustumCulled = false;
      scene.add(decal);
    }
  }

  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(container);
  else window.addEventListener('resize', resize);

  faceSide('front');

  if (frontUrl) await applySide('front', frontUrl);
  if (backUrl) await applySide('back', backUrl);

  function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  return { dispose() { renderer.dispose(); } };
}
