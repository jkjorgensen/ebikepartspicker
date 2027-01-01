import * as THREE from 'three';
import { OrbitControls } from '/builder/3d/lib/OrbitControls.js';
import { GLTFLoader } from '/builder/3d/lib/GLTFLoader.js';
import { DRACOLoader } from '/builder/3d/lib/DRACOLoader.js';
import { MeshoptDecoder } from '/builder/3d/lib/meshopt_decoder.module.js';
import { MODEL_CONFIG, COLOR_SWATCHES, getShockColorForPid } from './config.js';

export class UltraBeeViewer {
  constructor(container, { onProgress, onLoaded, onError } = {}) {
    this.container = container;
    this.onProgress = onProgress || (() => {});
    this.onLoaded = onLoaded || (() => {});
    this.onError = onError || (() => {});
    this.meshesByName = new Map();
    this.groupsByName = new Map();
    this.bikeRoot = null;
    this.userInteracted = false;
    this.autoRotate = true;
    this.baseFrontY = 0.34;
    this.baseRearY = 0.34;
    this.pendingState = null;

    this._initScene();
    this._lazyLoadModel();
  }

  _initScene() {
    const w = this.container.clientWidth || 390;
    const h = this.container.clientHeight || 300;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.05, 40);
    this.camera.position.set(1.95, 1.05, 2.35);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.38;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    // Neutral studio lighting (charcoal studio, no blue/navy tint)
    const hemi = new THREE.HemisphereLight(0xffffff, 0x4a4a4a, 1.65);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.6);
    key.position.set(3.2, 5.2, 3.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    const d = 2.2;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xf5f5f5, 1.35);
    fill.position.set(-3.4, 2.4, -2.6);
    this.scene.add(fill);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.25);
    rimLight.position.set(0.2, 2.2, -3.8);
    this.scene.add(rimLight);

    // Studio floor shadow catcher + subtle turntable ring
    const floorGeo = new THREE.CircleGeometry(2.6, 48);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.36 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    floor.position.y = 0.001;
    this.scene.add(floor);

    const ringGeo = new THREE.RingGeometry(1.18, 1.205, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.10 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.002;
    this.scene.add(ring);

    // OrbitControls — auto-rotates until first user pointer/touch interaction
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.45;
    this.controls.maxDistance = 4.6;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.target.set(0, 0.56, 0);
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.35;

    const stopAuto = () => {
      if (!this.userInteracted) {
        this.userInteracted = true;
        this.autoRotate = false;
        this.controls.autoRotate = false;
        this.container.dispatchEvent(new CustomEvent('ub3d-autorotate', { detail: false }));
      }
    };
    this.controls.addEventListener('start', stopAuto);
    this.renderer.domElement.addEventListener('pointerdown', stopAuto, { passive: true });
    this.renderer.domElement.addEventListener('touchstart', stopAuto, { passive: true });

    this._onResize = () => {
      const nw = this.container.clientWidth || 390;
      const nh = this.container.clientHeight || 300;
      this.camera.aspect = nw / nh;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(this._onResize);
      this._ro.observe(this.container);
    }

    const tick = () => {
      this._raf = requestAnimationFrame(tick);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  _lazyLoadModel() {
    const startLoad = () => {
      const loader = new GLTFLoader();
      const draco = new DRACOLoader();
      draco.setDecoderPath(MODEL_CONFIG.dracoDecoderPath);
      loader.setDRACOLoader(draco);
      loader.setMeshoptDecoder(MeshoptDecoder);

      loader.load(
        MODEL_CONFIG.url,
        (gltf) => {
          this.bikeRoot = gltf.scene;
          // Clone materials per slot group so recoloring one slot never bleeds into another
          this.bikeRoot.traverse((obj) => {
            if (obj.name) {
              this.groupsByName.set(obj.name, obj);
            }
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (obj.material) {
                obj.material = obj.material.clone();
              }
              if (obj.name) {
                this.meshesByName.set(obj.name, obj);
              }
            }
          });

          const wf = this.groupsByName.get(MODEL_CONFIG.slots.wheelFrontGroup);
          const wr = this.groupsByName.get(MODEL_CONFIG.slots.wheelRearGroup);
          if (wf) this.baseFrontY = wf.position.y;
          if (wr) this.baseRearY = wr.position.y;

          this.scene.add(this.bikeRoot);
          if (this.pendingState) {
            this.applyState(this.pendingState);
          }
          this.onLoaded({ meshCount: this.meshesByName.size });
        },
        (evt) => {
          const pct = evt.total ? Math.round((evt.loaded / evt.total) * 100) : 50;
          this.onProgress(pct);
        },
        (err) => {
          console.error('Failed to load Ultra Bee GLB:', err);
          this.onError(err);
        }
      );
    };

    // Lazy-load when viewport is visible
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          startLoad();
        }
      }, { rootMargin: '120px' });
      io.observe(this.container);
    } else {
      startLoad();
    }
  }

  _setSlotMaterial(slotNames, props) {
    for (const name of slotNames || []) {
      const mesh = this.meshesByName.get(name);
      if (!mesh || !mesh.material) continue;
      if (props.hex) mesh.material.color.set(props.hex);
      if (typeof props.roughness === 'number') mesh.material.roughness = props.roughness;
      if (typeof props.metalness === 'number') mesh.material.metalness = props.metalness;
      mesh.material.needsUpdate = true;
    }
  }

  applyState(state) {
    this.pendingState = state;
    if (!this.bikeRoot) return;

    const slots = MODEL_CONFIG.slots;
    const pl = COLOR_SWATCHES.plastics.find((s) => s.id === state.colors.plastics) || COLOR_SWATCHES.plastics[0];
    const fr = COLOR_SWATCHES.frame.find((s) => s.id === state.colors.frame) || COLOR_SWATCHES.frame[0];
    const rm = COLOR_SWATCHES.rims.find((s) => s.id === state.colors.rims) || COLOR_SWATCHES.rims[0];
    const fk = COLOR_SWATCHES.fork.find((s) => s.id === state.colors.fork) || COLOR_SWATCHES.fork[0];
    const sw = COLOR_SWATCHES.swingarm.find((s) => s.id === state.colors.swingarm) || COLOR_SWATCHES.swingarm[0];

    this._setSlotMaterial(slots.plastics, { hex: pl.hex, roughness: pl.roughness, metalness: pl.metalness });
    this._setSlotMaterial(slots.frame, { hex: fr.hex, roughness: fr.roughness, metalness: fr.metalness });
    this._setSlotMaterial(slots.rims, { hex: rm.hex, roughness: 0.26, metalness: 0.86 });
    this._setSlotMaterial(slots.hubs, { hex: rm.hubHex || rm.hex, roughness: 0.24, metalness: 0.88 });
    this._setSlotMaterial(slots.forkOuter, { hex: fk.outerHex, roughness: 0.26, metalness: 0.85 });
    this._setSlotMaterial(slots.forkStanchion, { hex: fk.stanchionHex, roughness: 0.14, metalness: 0.94 });
    this._setSlotMaterial(slots.swingarm, { hex: sw.hex, roughness: sw.roughness, metalness: sw.metalness });
    this._setSlotMaterial(slots.shockSpring, { hex: getShockColorForPid(state.parts.shock), roughness: 0.34, metalness: 0.32 });

    // Wheel size / tire profile swap (Stock 19/19 vs 18/21 Dirt vs 17/17 Supermoto vs 16/19)
    const wf = this.groupsByName.get(slots.wheelFrontGroup);
    const wr = this.groupsByName.get(slots.wheelRearGroup);
    const wfDirt = this.groupsByName.get(slots.wheelFrontDirt);
    const wrDirt = this.groupsByName.get(slots.wheelRearDirt);
    const wfSm = this.groupsByName.get(slots.wheelFrontSupermoto);
    const wrSm = this.groupsByName.get(slots.wheelRearSupermoto);

    const mode = state.wheelMode || 'stock19';
    const isSm = mode === 'sm17';
    if (wfDirt) wfDirt.visible = !isSm;
    if (wrDirt) wrDirt.visible = !isSm;
    if (wfSm) wfSm.visible = isSm;
    if (wrSm) wrSm.visible = isSm;

    if (wf && wr) {
      let fScale = [1, 1, 1];
      let rScale = [1, 1, 1];
      let bikeY = 0;

      if (mode === 'dirt1821') {
        // 21" front (larger diameter, slimmer), 18" rear (wider knobby)
        fScale = [1.085, 1.085, 0.94];
        rScale = [0.97, 0.97, 1.12];
        bikeY = 0.014;
      } else if (mode === 'sm17') {
        // 17/17" Supermoto (smaller diameter, wider street profile)
        fScale = [0.90, 0.90, 1.24];
        rScale = [0.90, 0.90, 1.30];
        bikeY = -0.032;
      } else if (mode === 'dirt1619') {
        fScale = [1.0, 1.0, 1.0];
        rScale = [0.91, 0.91, 1.18];
        bikeY = -0.014;
      }

      wf.scale.set(...fScale);
      wr.scale.set(...rScale);
      wf.position.y = this.baseFrontY * fScale[1];
      wr.position.y = this.baseRearY * rScale[1];
      this.bikeRoot.position.y = bikeY;
    }
  }

  setAutoRotate(on) {
    this.autoRotate = !!on;
    this.controls.autoRotate = this.autoRotate;
    if (this.autoRotate) this.userInteracted = false;
    this.container.dispatchEvent(new CustomEvent('ub3d-autorotate', { detail: this.autoRotate }));
  }

  resetCamera() {
    this.camera.position.set(1.95, 1.05, 2.35);
    this.controls.target.set(0, 0.56, 0);
    this.controls.update();
  }

  setAngle(angle) {
    const presets = {
      hero: [1.95, 1.05, 2.35],
      side: [0.05, 0.72, 2.85],
      front: [2.45, 0.85, 0.85],
      rear: [-2.35, 0.90, 1.05]
    };
    const p = presets[angle] || presets.hero;
    this.camera.position.set(...p);
    this.controls.target.set(0, 0.56, 0);
    this.controls.update();
  }
}
