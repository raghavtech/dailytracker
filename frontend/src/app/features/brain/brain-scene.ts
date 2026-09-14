import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BrainNode, BrainOverview, BrainRegion, FocusThought } from '../../core/brain.models';
import { sampleBrain } from './brain-shape';

export interface BrainSceneCallbacks {
  onThought(id: number): void;
  onRegion(id: number): void;
  onHover(node: BrainNode | null, clientX: number, clientY: number): void;
}

const HIPPOCAMPUS_COLOR = '#e6e9ff';
const ORB_POSITION = new THREE.Vector3(0, 0.9, 0.05);
const MAX_PULSES = 220;

const POINT_VERTEX = /* glsl */`
  attribute float size;
  attribute vec3 color;
  attribute float glow;
  attribute float phase;
  uniform float uTime;
  uniform float uScale;
  uniform float uTwinkle;
  varying vec3 vColor;
  varying float vGlow;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float pulse = 1.0 + 0.5 * glow * sin(uTime * 3.2 + phase) + uTwinkle * 0.35 * sin(uTime * 0.9 + phase * 7.0);
    gl_PointSize = size * pulse * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
    vColor = color;
    vGlow = glow;
  }`;

const POINT_FRAGMENT = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = pow(smoothstep(0.5, 0.0, d), 1.7);
    gl_FragColor = vec4(vColor * (0.75 + 1.8 * vGlow), core * uOpacity);
  }`;

/**
 * The level-0 view: a slowly turning particle brain. Every thought is a glowing
 * point at its consolidated position; synapses are faint filaments; active
 * thoughts pulse and fire light along their links; a consciousness orb floats
 * above, beaming to whatever is in working memory.
 */
export class BrainScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private clock = new THREE.Clock();
  private raf = 0;
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDown: { x: number; y: number } | null = null;
  private hovered: BrainNode | null = null;

  private brainGroup = new THREE.Group();
  private tissue?: THREE.Points;
  private thoughtPoints?: THREE.Points;
  private synapseLines?: THREE.LineSegments;
  private beams?: THREE.LineSegments;
  private orb?: THREE.Points;
  private orbRing?: THREE.Mesh;
  private pulses?: THREE.Points;
  private pulseState: { from: THREE.Vector3; to: THREE.Vector3; t: number; speed: number; color: THREE.Color }[] = [];
  private uniforms: { uTime: { value: number }; uScale: { value: number } }[] = [];

  private nodes: BrainNode[] = [];
  private nodeIndex = new Map<number, number>();
  private regions: BrainRegion[] = [];
  private regionColors = new Map<number, THREE.Color>();
  private linksCache: BrainOverview['synapses'] = [];
  private activeLinks: [number, number][] = [];
  private focusIds: number[] = [];
  private labelEls = new Map<number | 'hippo', HTMLElement>();
  private flying = false;
  private disposed = false;

  constructor(private host: HTMLElement, private labelsHost: HTMLElement, private cb: BrainSceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x04050c, 1);
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 50);
    // Side-on first: the profile (frontal lobe, temporal lobe, cerebellum) is what reads as a brain.
    this.camera.position.set(2.55, 0.42, 0.55);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 5;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.target.set(0, 0.05, 0);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.85, 0.5, 0.1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.scene.add(this.brainGroup);
    this.buildTissue();
    this.buildOrb();
    this.buildPulses();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();

    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointerleave', this.onPointerLeave);
    this.controls.addEventListener('start', this.stopAutoRotate);

    this.loop();
  }

  setData(data: BrainOverview) {
    this.nodes = data.thoughts;
    this.regions = data.regions;
    this.regionColors = new Map(data.regions.map(r => [r.id, new THREE.Color(r.color)]));
    this.nodeIndex = new Map(this.nodes.map((n, i) => [n.id, i]));
    this.buildThoughts();
    this.buildSynapses(data);
    this.buildLabels(data);
    this.setActivations(data.thoughts, data.consciousness.focus);
  }

  /** Refreshes glow/pulse without rebuilding geometry. */
  setActivations(nodes: BrainNode[], focus: FocusThought[]) {
    if (!this.thoughtPoints) return;
    const glow = this.thoughtPoints.geometry.getAttribute('glow') as THREE.BufferAttribute;
    const act = new Map(nodes.map(n => [n.id, n.activation]));
    for (const f of focus) act.set(f.id, Math.max(act.get(f.id) ?? 0, f.activation));
    this.nodes.forEach((n, i) => {
      n.activation = act.get(n.id) ?? 0;
      glow.setX(i, Math.min(1, n.activation));
    });
    glow.needsUpdate = true;
    this.focusIds = focus.map(f => f.id).filter(id => this.nodeIndex.has(id));
    this.buildBeams(focus);
    this.recomputeActiveLinks();
  }

  /** Swoops the camera into a region, then resolves. */
  flyToRegion(regionId: number): Promise<void> {
    const region = this.regions.find(r => r.id === regionId);
    if (!region) return Promise.resolve();
    this.flying = true;
    this.controls.autoRotate = false;
    const target = new THREE.Vector3(region.x, region.y, region.z);
    const fromTarget = this.controls.target.clone();
    const fromPos = this.camera.position.clone();
    const outward = target.clone().normalize();
    if (outward.lengthSq() < 1e-6) outward.set(1, 0, 0);
    const toPos = target.clone().add(outward.multiplyScalar(0.55)).add(new THREE.Vector3(0, 0.12, 0));
    const start = performance.now();
    const duration = 950;
    return new Promise(resolve => {
      const step = () => {
        if (this.disposed) return resolve();
        const k = Math.min(1, (performance.now() - start) / duration);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        this.controls.target.lerpVectors(fromTarget, target, e);
        this.camera.position.lerpVectors(fromPos, toPos, e);
        this.bloom.strength = 0.85 + e * 0.9;
        if (k < 1) requestAnimationFrame(step);
        else { this.flying = false; resolve(); }
      };
      step();
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    this.controls.removeEventListener('start', this.stopAutoRotate);
    this.controls.dispose();
    this.scene.traverse(obj => {
      const o = obj as THREE.Mesh;
      o.geometry?.dispose();
      const m = o.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach(x => x.dispose()); else m?.dispose();
    });
    this.composer.dispose();
    this.renderer.dispose();
    el.remove();
    this.labelEls.forEach(l => l.remove());
    this.labelEls.clear();
  }

  // ----- Building -----

  private pointMaterial(opacity: number, twinkle: number): THREE.ShaderMaterial {
    const uniforms = {
      uTime: { value: 0 }, uScale: { value: 800 }, uOpacity: { value: opacity }, uTwinkle: { value: twinkle }
    };
    this.uniforms.push(uniforms);
    return new THREE.ShaderMaterial({
      uniforms, vertexShader: POINT_VERTEX, fragmentShader: POINT_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
  }

  private buildTissue() {
    const { positions, shade, hindbrain } = sampleBrain(24000);
    const n = shade.length;
    const colors = new Float32Array(n * 3), sizes = new Float32Array(n), glow = new Float32Array(n), phase = new Float32Array(n);
    const deep = new THREE.Color('#2a3a8c'), rim = new THREE.Color('#7a5cc8'), c = new THREE.Color();
    const hindDeep = new THREE.Color('#1f4f7a'), hindRim = new THREE.Color('#3fa0b8');
    for (let i = 0; i < n; i++) {
      const [d, r] = hindbrain[i] ? [hindDeep, hindRim] : [deep, rim];
      c.copy(d).lerp(r, shade[i] * 0.9 + Math.random() * 0.1).multiplyScalar(0.28 + shade[i] * 0.42);
      colors.set([c.r, c.g, c.b], i * 3);
      sizes[i] = 0.005 + Math.random() * 0.005;
      phase[i] = Math.random() * Math.PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    this.tissue = new THREE.Points(g, this.pointMaterial(0.8, 1));
    this.brainGroup.add(this.tissue);
  }

  private buildThoughts() {
    if (this.thoughtPoints) {
      this.brainGroup.remove(this.thoughtPoints);
      this.thoughtPoints.geometry.dispose();
      (this.thoughtPoints.material as THREE.Material).dispose();
    }
    const n = this.nodes.length;
    const pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);
    const glow = new Float32Array(n), phase = new Float32Array(n);
    const hippo = new THREE.Color(HIPPOCAMPUS_COLOR);
    this.nodes.forEach((t, i) => {
      pos.set([t.x, t.y, t.z], i * 3);
      const c = (t.regionId != null ? this.regionColors.get(t.regionId) : undefined)?.clone() ?? hippo.clone();
      if (t.fading) c.multiplyScalar(0.45);
      colors.set([c.r, c.g, c.b], i * 3);
      sizes[i] = (0.022 + 0.032 * t.strength) * (t.type === 'INSIGHT' ? 1.35 : 1);
      phase[i] = (t.id * 2.399) % (Math.PI * 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    this.thoughtPoints = new THREE.Points(g, this.pointMaterial(1, 0));
    this.brainGroup.add(this.thoughtPoints);
  }

  private buildSynapses(data: BrainOverview) {
    if (this.synapseLines) {
      this.brainGroup.remove(this.synapseLines);
      this.synapseLines.geometry.dispose();
      (this.synapseLines.material as THREE.Material).dispose();
    }
    const pos: number[] = [], col: number[] = [];
    const hippo = new THREE.Color(HIPPOCAMPUS_COLOR);
    for (const l of data.synapses) {
      const ia = this.nodeIndex.get(l.a), ib = this.nodeIndex.get(l.b);
      if (ia == null || ib == null) continue;
      const a = this.nodes[ia], b = this.nodes[ib];
      const k = 0.08 + 0.32 * l.w;
      const ca = (a.regionId != null ? this.regionColors.get(a.regionId) : undefined) ?? hippo;
      const cb = (b.regionId != null ? this.regionColors.get(b.regionId) : undefined) ?? hippo;
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      col.push(ca.r * k, ca.g * k, ca.b * k, cb.r * k, cb.g * k, cb.b * k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.synapseLines = new THREE.LineSegments(g, m);
    this.brainGroup.add(this.synapseLines);
    this.linksCache = data.synapses;
  }

  private recomputeActiveLinks() {
    this.activeLinks = [];
    for (const l of this.linksCache) {
      const ia = this.nodeIndex.get(l.a), ib = this.nodeIndex.get(l.b);
      if (ia == null || ib == null) continue;
      const aa = this.nodes[ia].activation, ab = this.nodes[ib].activation;
      if (Math.max(aa, ab) > 0.2) this.activeLinks.push(aa >= ab ? [ia, ib] : [ib, ia]);
    }
  }

  private buildOrb() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([ORB_POSITION.x, ORB_POSITION.y, ORB_POSITION.z], 3));
    const gold = new THREE.Color('#ffd27a');
    g.setAttribute('color', new THREE.Float32BufferAttribute([gold.r, gold.g, gold.b], 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute([0.085], 1));
    g.setAttribute('glow', new THREE.Float32BufferAttribute([0.35], 1));
    g.setAttribute('phase', new THREE.Float32BufferAttribute([0], 1));
    this.orb = new THREE.Points(g, this.pointMaterial(1, 0));
    this.scene.add(this.orb);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.0018, 8, 96),
      new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.copy(ORB_POSITION);
    this.orbRing = ring;
    this.scene.add(ring);
  }

  private buildBeams(focus: FocusThought[]) {
    if (this.beams) {
      this.scene.remove(this.beams);
      this.beams.geometry.dispose();
      (this.beams.material as THREE.Material).dispose();
    }
    const pos: number[] = [], col: number[] = [];
    for (const f of focus) {
      const i = this.nodeIndex.get(f.id);
      if (i == null) continue;
      const t = this.nodes[i];
      const k = 0.06 + 0.22 * Math.min(1, f.activation);
      pos.push(ORB_POSITION.x, ORB_POSITION.y, ORB_POSITION.z, t.x, t.y, t.z);
      col.push(1 * k, 0.82 * k, 0.48 * k, 0.25 * k, 0.2 * k, 0.12 * k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.beams = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.scene.add(this.beams);
  }

  private buildPulses() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PULSES * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_PULSES * 3), 3));
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_PULSES), 1));
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(MAX_PULSES).fill(0.6), 1));
    g.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(MAX_PULSES), 1));
    this.pulses = new THREE.Points(g, this.pointMaterial(1, 0));
    this.pulses.frustumCulled = false;
    this.scene.add(this.pulses);
  }

  private buildLabels(data: BrainOverview) {
    this.labelEls.forEach(l => l.remove());
    this.labelEls.clear();
    for (const r of data.regions) {
      const el = document.createElement('button');
      el.className = 'region-label';
      el.style.setProperty('--region', r.color);
      el.innerHTML = `<span class="dot"></span><span class="name"></span><span class="count">${r.size}</span>`;
      (el.querySelector('.name') as HTMLElement).textContent = r.label;
      el.addEventListener('click', () => this.cb.onRegion(r.id));
      this.labelsHost.appendChild(el);
      this.labelEls.set(r.id, el);
    }
    if (data.stats.hippocampus > 0) {
      const el = document.createElement('div');
      el.className = 'region-label hippo';
      el.innerHTML = `<span class="dot"></span><span class="name">Hippocampus</span><span class="count">${data.stats.hippocampus} new</span>`;
      el.title = 'New thoughts wait here until the brain sleeps and consolidates them into regions';
      this.labelsHost.appendChild(el);
      this.labelEls.set('hippo', el);
    }
  }

  // ----- Frame loop -----

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    for (const u of this.uniforms) u.uTime.value = time;
    this.controls.update();
    if (this.orbRing) {
      this.orbRing.rotation.x = Math.PI / 2 + Math.sin(time * 0.5) * 0.25;
      this.orbRing.rotation.z = time * 0.6;
    }
    if (!this.flying) this.bloom.strength += (0.85 - this.bloom.strength) * 0.05;
    this.stepPulses(dt);
    this.positionLabels();
    this.composer.render();
  };

  private stepPulses(dt: number) {
    if (!this.pulses) return;
    // Fire new signals along links leaving active thoughts, and up the consciousness beams.
    const spawn = Math.min(6, this.activeLinks.length * dt * 1.4 + this.focusIds.length * dt * 0.8);
    for (let s = 0; s < spawn * 2; s++) {
      if (this.pulseState.length >= MAX_PULSES || Math.random() > spawn / (s + 1)) break;
      if (this.focusIds.length && Math.random() < 0.3) {
        const n = this.nodes[this.nodeIndex.get(this.focusIds[Math.floor(Math.random() * this.focusIds.length)])!];
        this.pulseState.push({ from: new THREE.Vector3(n.x, n.y, n.z), to: ORB_POSITION, t: 0, speed: 0.55 + Math.random() * 0.4, color: new THREE.Color('#ffd98f') });
      } else if (this.activeLinks.length) {
        const [ia, ib] = this.activeLinks[Math.floor(Math.random() * this.activeLinks.length)];
        const a = this.nodes[ia], b = this.nodes[ib];
        const c = (a.regionId != null ? this.regionColors.get(a.regionId) : undefined)?.clone() ?? new THREE.Color(HIPPOCAMPUS_COLOR);
        this.pulseState.push({ from: new THREE.Vector3(a.x, a.y, a.z), to: new THREE.Vector3(b.x, b.y, b.z), t: 0, speed: 0.7 + Math.random() * 0.8, color: c.lerp(new THREE.Color('#ffffff'), 0.5) });
      }
    }
    const g = this.pulses.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const size = g.getAttribute('size') as THREE.BufferAttribute;
    this.pulseState = this.pulseState.filter(p => (p.t += dt * p.speed) < 1);
    const v = new THREE.Vector3();
    for (let i = 0; i < MAX_PULSES; i++) {
      const p = this.pulseState[i];
      if (!p) { size.setX(i, 0); continue; }
      v.lerpVectors(p.from, p.to, p.t);
      pos.setXYZ(i, v.x, v.y, v.z);
      col.setXYZ(i, p.color.r, p.color.g, p.color.b);
      size.setX(i, 0.018 * Math.sin(Math.PI * p.t));
    }
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = true;
  }

  private positionLabels() {
    if (!this.labelEls.size) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const v = new THREE.Vector3();
    const camDir = this.camera.position.clone().sub(this.controls.target).normalize();
    const place = (el: HTMLElement, x: number, y: number, z: number) => {
      v.set(x, y, z);
      const facing = v.clone().normalize().dot(camDir);
      v.project(this.camera);
      const visible = v.z < 1;
      el.style.transform = `translate(-50%, -50%) translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px)`;
      el.style.opacity = visible ? String(0.35 + 0.65 * Math.max(0, Math.min(1, facing + 0.6))) : '0';
      el.style.zIndex = String(Math.round((facing + 1) * 100));
    };
    for (const r of this.regions) {
      const el = this.labelEls.get(r.id);
      if (el) place(el, r.x * 1.25, r.y * 1.2 + 0.08, r.z * 1.1);
    }
    const hippo = this.labelEls.get('hippo');
    if (hippo) place(hippo, 0, -0.3, 0.05);
  }

  // ----- Interaction -----

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const scale = (h * this.renderer.getPixelRatio() * 0.5) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    for (const u of this.uniforms) u.uScale.value = scale;
  }

  private stopAutoRotate = () => { this.controls.autoRotate = false; };

  private onPointerMove = (e: PointerEvent) => {
    const node = this.pick(e);
    if (node !== this.hovered) {
      this.hovered = node;
      this.renderer.domElement.style.cursor = node ? 'pointer' : 'grab';
    }
    this.cb.onHover(node, e.clientX, e.clientY);
  };

  private onPointerDown = (e: PointerEvent) => { this.pointerDown = { x: e.clientX, y: e.clientY }; };

  private onPointerUp = (e: PointerEvent) => {
    const down = this.pointerDown;
    this.pointerDown = null;
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const node = this.pick(e);
    if (node) this.cb.onThought(node.id);
  };

  private onPointerLeave = () => {
    this.hovered = null;
    this.cb.onHover(null, 0, 0);
  };

  private pick(e: PointerEvent): BrainNode | null {
    if (!this.thoughtPoints) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.params.Points = { threshold: 0.022 * this.camera.position.distanceTo(this.controls.target) / 2.5 };
    const hits = this.raycaster.intersectObject(this.thoughtPoints);
    if (!hits.length) return null;
    hits.sort((a, b) => (a.distanceToRay ?? 0) - (b.distanceToRay ?? 0));
    return this.nodes[hits[0].index!] ?? null;
  }
}
