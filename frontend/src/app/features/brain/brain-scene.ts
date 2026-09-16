import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BrainNode, BrainOverview, BrainRegion, FocusThought } from '../../core/brain.models';
import {
  Cortex, CortexIndex, Plexus, brainstemGeometry, cerebellumGeometry, loadCortex, mni, mulberry32, plexus, surfaceOf
} from './brain-anatomy';

export interface BrainSceneCallbacks {
  onThought(id: number): void;
  onRegion(id: number): void;
  onHover(node: BrainNode | null, clientX: number, clientY: number): void;
}

const HIPPOCAMPUS_COLOR = '#e6e9ff';
const ORB_POSITION = new THREE.Vector3(0, 1.02, 0.05);
const MAX_PULSES = 50;
const BLOOM = 0.45;
const AXON_SEGMENTS = 14;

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
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    #ifdef FACING
    float facingFade = mix(0.2, 1.0, smoothstep(-0.2, 0.45, dot(normalize(normalMatrix * normal), normalize(-mv.xyz))));
    #else
    float facingFade = 1.0;
    #endif
    float pulse = 1.0 + 0.12 * glow * sin(uTime * 1.1 + phase) + uTwinkle * 0.08 * sin(uTime * 0.35 + phase * 7.0);
    float px = size * pulse * uScale / -mv.z;
    // Sub-pixel points pop in and out as the brain turns; draw them at a stable size and dim them instead.
    gl_PointSize = max(px, 2.0);
    vFade = clamp(px / 2.0, 0.0, 1.0) * facingFade;
    gl_Position = projectionMatrix * mv;
    vColor = color;
    vGlow = glow;
  }`;

const POINT_FRAGMENT = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vGlow;
  varying float vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5 || vFade < 0.01) discard;
    float core = pow(smoothstep(0.5, 0.0, d), 1.7);
    gl_FragColor = vec4(vColor * (0.75 + 1.2 * vGlow), core * uOpacity * vFade);
  }`;

/** Plexus links: dim, and dimmer still on the far side of the brain so the near surface reads clearly. */
const LINK_VERTEX = /* glsl */`
  attribute vec3 color;
  varying vec3 vColor;
  varying float vFacing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFacing = mix(0.15, 1.0, smoothstep(-0.2, 0.45, dot(normalize(normalMatrix * normal), normalize(-mv.xyz))));
    vColor = color;
    gl_Position = projectionMatrix * mv;
  }`;

const LINK_FRAGMENT = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vFacing;
  void main() {
    gl_FragColor = vec4(vColor, vFacing * uOpacity);
  }`;

/** A neuron seen up close: a bright soma with tapering, forking dendrites, unique per cell. */
const NEURON_VERTEX = /* glsl */`
  attribute float size;
  attribute vec3 color;
  attribute float glow;
  attribute float phase;
  uniform float uTime;
  uniform float uScale;
  varying vec3 vColor;
  varying float vGlow;
  varying float vPhase;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float pulse = 1.0 + 0.08 * glow * sin(uTime * 1.1 + phase);
    gl_PointSize = size * pulse * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
    vColor = color;
    vGlow = glow;
    vPhase = phase;
  }`;

const NEURON_FRAGMENT = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vGlow;
  varying float vPhase;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);
    float soma = smoothstep(0.15, 0.06, r);
    float halo = smoothstep(0.45, 0.0, r) * (0.08 + 0.22 * vGlow);
    float branches = 5.0 + floor(fract(vPhase * 3.7) * 3.0);
    float dendrites = 0.0;
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      if (fi >= branches) break;
      float reach = 0.62 + fract(vPhase * (fi + 2.1)) * 0.36;
      float angle = fi / branches * 6.2832 + fract(vPhase * (fi + 1.3)) * 0.9 + sin(r * 7.0 + vPhase + fi) * 0.22 * r;
      float width = mix(0.13, 0.03, r / reach);
      float along = step(0.0, cos(a - angle)) * smoothstep(reach, reach * 0.55, r);
      float stem = smoothstep(width, 0.0, abs(sin(a - angle)) * r) * along;
      float forkAngle = angle + (fract(vPhase * (fi + 4.7)) < 0.5 ? 0.55 : -0.55);
      float fork = smoothstep(width * 0.8, 0.0, abs(sin(a - forkAngle)) * r)
                 * step(0.0, cos(a - forkAngle)) * step(0.34, r) * smoothstep(reach * 0.95, reach * 0.5, r);
      dendrites = max(dendrites, max(stem, fork * 0.75));
    }
    float light = soma + dendrites * (0.55 + 0.35 * vGlow) + halo;
    if (light < 0.01) discard;
    gl_FragColor = vec4(vColor * (0.7 + 0.9 * vGlow), min(1.0, light) * uOpacity);
  }`;

/** Holographic brain tissue: a glowing rim (fresnel), brighter gyral crowns and fine lines where folds turn. */
const TISSUE_VERTEX = /* glsl */`
  attribute float sulc;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vSulc;
  varying vec3 vPos;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = -mv.xyz;
    vNormal = normalMatrix * normal;
    vSulc = sulc;
    vPos = position;
    gl_Position = projectionMatrix * mv;
  }`;

const TISSUE_FRAGMENT = /* glsl */`
  uniform vec3 uDeep;
  uniform vec3 uRim;
  uniform vec3 uCrest;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  varying float vSulc;
  varying vec3 vPos;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vView);
    float facing = abs(dot(n, v));
    float fresnel = pow(1.0 - facing, 2.2);
    float crown = 1.0 - smoothstep(0.3, 0.7, vSulc);
    float fold = 1.0 - smoothstep(0.0, 0.14, abs(vSulc - 0.5));
    vec3 color = mix(uDeep, uRim, fresnel) * (0.3 + 0.7 * crown) + uCrest * fold * 0.5;
    float alpha = (0.035 + 0.4 * fresnel + 0.1 * crown * facing + 0.22 * fold * facing) * uOpacity;
    gl_FragColor = vec4(color, alpha);
  }`;

interface Axon { a: number; b: number; ctrl: THREE.Vector3; }

/**
 * The level-0 view: a translucent human brain (real cortical anatomy, cerebellum and
 * brainstem). Every thought is a neuron — a glowing soma with branching dendrites
 * seated in the grey matter of its region — and synapses are curved axon fibres that
 * arc through the white matter. Active neurons pulse and fire signals along their
 * axons; a consciousness orb above beams to whatever is in working memory.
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
  private cortex?: Cortex;
  private cortexIndex?: CortexIndex;
  private somas?: THREE.Points;
  private dendrites?: THREE.LineSegments;
  private dendriteBase = new Float32Array(0);
  private dendriteNode = new Uint32Array(0);
  private axons?: THREE.LineSegments;
  private beams?: THREE.LineSegments;
  private orbRing?: THREE.Mesh;
  private pulses?: THREE.Points;
  private pulseState: { axon: Axon; t: number; speed: number; color: THREE.Color; reverse: boolean }[] = [];
  private uniforms: { uTime: { value: number }; uScale?: { value: number } }[] = [];
  /** Tissue fades as the camera moves in, so neurons and axons take over up close. */
  private tissueUniforms: { uOpacity: { value: number }; base: number }[] = [];
  private dust?: THREE.Points;

  private pending?: BrainOverview;
  private nodes: BrainNode[] = [];
  private nodeIndex = new Map<number, number>();
  private seats: THREE.Vector3[] = [];
  private regions: BrainRegion[] = [];
  private regionCenters = new Map<number, THREE.Vector3>();
  private regionColors = new Map<number, THREE.Color>();
  private axonList: Axon[] = [];
  private activeAxons: Axon[] = [];
  private focusIds: number[] = [];
  private labelEls = new Map<number | 'hippo', HTMLElement>();
  private hippoCenter = new THREE.Vector3(0, -0.2, 0);
  private pointScale = 800;
  private flying = false;
  private disposed = false;

  constructor(private host: HTMLElement, private labelsHost: HTMLElement, private cb: BrainSceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 1);
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 50);
    // A three-quarter side view: lobes, the Sylvian fissure and the cerebellum all read as a brain.
    this.camera.position.set(2.45, 0.55, 1.0);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 5;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.2;
    this.controls.zoomToCursor = true;
    this.controls.target.set(0, -0.05, 0);

    // The composer renders off-screen, bypassing the canvas's antialias — give it its own MSAA target.
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM, 0.5, 0.35);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.scene.add(this.brainGroup);
    this.buildDust();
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

    loadCortex().then(cortex => {
      if (this.disposed) return;
      this.cortex = cortex;
      this.cortexIndex = new CortexIndex(cortex);
      this.hippoCenter = mni(cortex, 0, -24, -16);
      this.buildAnatomy(cortex);
      if (this.pending) this.setData(this.pending);
    }).catch(err => console.error('Brain mesh failed to load', err));

    this.loop();
  }

  setData(data: BrainOverview) {
    this.pending = data;
    if (!this.cortex) return;
    this.nodes = data.thoughts;
    this.regions = data.regions;
    this.regionColors = new Map(data.regions.map(r => [r.id, new THREE.Color(r.color)]));
    this.nodeIndex = new Map(this.nodes.map((n, i) => [n.id, i]));
    this.seatNeurons();
    this.buildNeurons();
    this.buildAxons(data);
    this.buildLabels(data);
    this.setActivations(data.thoughts, data.consciousness.focus);
  }

  /** Refreshes glow, dendrite brightness and firing without rebuilding geometry. */
  setActivations(nodes: BrainNode[], focus: FocusThought[]) {
    if (!this.somas || !this.dendrites) return;
    const glow = this.somas.geometry.getAttribute('glow') as THREE.BufferAttribute;
    const act = new Map(nodes.map(n => [n.id, n.activation]));
    for (const f of focus) act.set(f.id, Math.max(act.get(f.id) ?? 0, f.activation));
    this.nodes.forEach((n, i) => {
      n.activation = act.get(n.id) ?? 0;
      glow.setX(i, Math.min(1, n.activation));
    });
    glow.needsUpdate = true;

    const colors = this.dendrites.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let v = 0; v < this.dendriteNode.length; v++) {
      const boost = 0.45 + 1.1 * Math.min(1, this.nodes[this.dendriteNode[v]].activation);
      colors.setXYZ(v, this.dendriteBase[v * 3] * boost, this.dendriteBase[v * 3 + 1] * boost, this.dendriteBase[v * 3 + 2] * boost);
    }
    colors.needsUpdate = true;

    this.focusIds = focus.map(f => f.id).filter(id => this.nodeIndex.has(id));
    this.buildBeams(focus);
    this.activeAxons = this.axonList.filter(x => Math.max(this.nodes[x.a].activation, this.nodes[x.b].activation) > 0.2);
  }

  /** Swoops the camera into a region, then resolves. */
  flyToRegion(regionId: number): Promise<void> {
    const center = this.regionCenters.get(regionId);
    if (!center) return Promise.resolve();
    this.flying = true;
    this.controls.autoRotate = false;
    const target = center.clone();
    const fromTarget = this.controls.target.clone();
    const fromPos = this.camera.position.clone();
    const outward = target.clone().normalize();
    if (outward.lengthSq() < 1e-6) outward.set(1, 0, 0);
    const toPos = target.clone().add(outward.multiplyScalar(0.6)).add(new THREE.Vector3(0, 0.12, 0));
    const start = performance.now();
    const duration = 950;
    return new Promise(resolve => {
      const step = () => {
        if (this.disposed) return resolve();
        const k = Math.min(1, (performance.now() - start) / duration);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        this.controls.target.lerpVectors(fromTarget, target, e);
        this.camera.position.lerpVectors(fromPos, toPos, e);
        this.bloom.strength = BLOOM + e * 0.35;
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

  // ----- Anatomy -----

  private pointMaterial(opacity: number, twinkle: number): THREE.ShaderMaterial {
    const uniforms = { uTime: { value: 0 }, uScale: { value: this.pointScale }, uOpacity: { value: opacity }, uTwinkle: { value: twinkle } };
    this.uniforms.push(uniforms);
    return new THREE.ShaderMaterial({
      uniforms, vertexShader: POINT_VERTEX, fragmentShader: POINT_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
  }

  private tissueMaterial(deep: string, rim: string, crest: string, opacity: number): THREE.ShaderMaterial {
    const uniforms = {
      uTime: { value: 0 }, uOpacity: { value: opacity },
      uDeep: { value: new THREE.Color(deep) }, uRim: { value: new THREE.Color(rim) }, uCrest: { value: new THREE.Color(crest) }
    };
    this.uniforms.push(uniforms);
    this.tissueUniforms.push({ uOpacity: uniforms.uOpacity, base: opacity });
    return new THREE.ShaderMaterial({
      uniforms, vertexShader: TISSUE_VERTEX, fragmentShader: TISSUE_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide
    });
  }

  private buildAnatomy(c: Cortex) {
    // A faint blue body behind the net: soft rim light and the lines of the folds.
    this.brainGroup.add(new THREE.Mesh(c.geometry, this.tissueMaterial('#061a4a', '#2a72ff', '#2f8fff', 0.55)));
    const cerebellum = cerebellumGeometry(c), brainstem = brainstemGeometry(c);
    this.brainGroup.add(new THREE.Mesh(cerebellum, this.tissueMaterial('#061a4a', '#1f6dff', '#3cc8ff', 0.25)));
    this.brainGroup.add(new THREE.Mesh(brainstem, this.tissueMaterial('#061a4a', '#1f6dff', '#3cc8ff', 0.35)));

    // The wireframe: evenly spaced nodes over the outer folds, wired to their neighbours.
    this.addPlexus(plexus(surfaceOf(c.geometry), 5.5 * c.scale, { candidates: 80000, maxDepth: 0.6, seed: 3 }), 1);
    this.addPlexus(plexus(surfaceOf(cerebellum), 3.5 * c.scale, { candidates: 20000, seed: 4 }), 0.8);
    this.addPlexus(plexus(surfaceOf(brainstem), 4 * c.scale, { candidates: 6000, seed: 5 }), 0.8);
  }

  private addPlexus(px: Plexus, brightness: number) {
    const n = px.depth.length;
    const rnd = mulberry32(n);
    const deep = new THREE.Color('#1d5cff'), light = new THREE.Color('#7fe6ff'), col = new THREE.Color();
    const colors = new Float32Array(n * 3), sizes = new Float32Array(n), glow = new Float32Array(n), phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // Crowns catch the light; a few nodes shine brighter, like the junctions in the net.
      const lift = (1 - px.depth[i]) * 0.6 + rnd() * 0.4;
      col.copy(deep).lerp(light, lift).multiplyScalar(brightness * (0.7 + 0.5 * lift));
      colors.set([col.r, col.g, col.b], i * 3);
      const star = rnd() < 0.06;
      sizes[i] = star ? 0.016 + rnd() * 0.008 : 0.006 + rnd() * 0.006;
      phase[i] = rnd() * Math.PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(px.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(px.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    const nodes = this.pointMaterial(1, 0);
    nodes.defines = { FACING: '' };
    this.tissueUniforms.push({ uOpacity: nodes.uniforms['uOpacity'], base: 1 });
    this.brainGroup.add(new THREE.Points(g, nodes));

    // Links fade from one node's colour to the other's, dimmed so the dots stay the brightest thing.
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(px.positions, 3));
    lg.setAttribute('normal', new THREE.BufferAttribute(px.normals, 3));
    lg.setAttribute('color', new THREE.BufferAttribute(colors.map(v => v * 0.95), 3));
    lg.setIndex(new THREE.BufferAttribute(px.edges, 1));
    const uniforms = { uOpacity: { value: 0.85 } };
    this.tissueUniforms.push({ uOpacity: uniforms.uOpacity, base: 0.85 });
    this.brainGroup.add(new THREE.LineSegments(lg, new THREE.ShaderMaterial({
      uniforms, vertexShader: LINK_VERTEX, fragmentShader: LINK_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    })));
  }

  /** Faint motes drifting in the dark around the brain. */
  private buildDust() {
    const n = 700;
    const rnd = mulberry32(21);
    const pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);
    const col = new THREE.Color('#3f8cff');
    for (let i = 0; i < n; i++) {
      const r = 1.6 + rnd() * 3.5, theta = rnd() * Math.PI * 2, y = (rnd() - 0.5) * 3.5;
      pos.set([Math.cos(theta) * r, y, Math.sin(theta) * r], i * 3);
      const k = 0.25 + rnd() * 0.45;
      colors.set([col.r * k, col.g * k, col.b * k], i * 3);
      sizes[i] = 0.01 + rnd() * 0.012;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(n), 1));
    this.dust = new THREE.Points(g, this.pointMaterial(0.7, 0));
    this.scene.add(this.dust);
  }

  // ----- Neurons -----

  /** Seats each neuron in the grey matter of its lobe, along the direction the backend laid it out. */
  private seatNeurons() {
    const c = this.cortex!, index = this.cortexIndex!;
    this.seats = this.nodes.map(t => {
      if (t.regionId == null) {
        // Not yet consolidated: strung along the two hippocampi, deep in the medial temporal lobes.
        const side = hash(t.id, 1) < 0 ? -1 : 1;
        const along = hash(t.id, 2); // tail (back, higher) … head (front, lower)
        return mni(c, side * (27 + hash(t.id, 3) * 3), -24 + along * 14, -12 - along * 5 + hash(t.id, 4) * 2);
      }
      const v = index.surfaceToward(t.x, t.y, t.z);
      const inset = 0.012 + (hash(t.id, 4) + 1) * 0.008;
      return new THREE.Vector3(
        c.positions[v * 3] - c.normals[v * 3] * inset + hash(t.id, 5) * 0.012,
        c.positions[v * 3 + 1] - c.normals[v * 3 + 1] * inset + hash(t.id, 6) * 0.012,
        c.positions[v * 3 + 2] - c.normals[v * 3 + 2] * inset + hash(t.id, 7) * 0.012);
    });
    this.regionCenters.clear();
    for (const r of this.regions) {
      const members = this.seats.filter((_, i) => this.nodes[i].regionId === r.id);
      if (!members.length) continue;
      this.regionCenters.set(r.id, members.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / members.length));
    }
  }

  private buildNeurons() {
    this.removeObject(this.somas);
    this.removeObject(this.dendrites);
    const n = this.nodes.length;
    const pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);
    const glow = new Float32Array(n), phase = new Float32Array(n);
    const dPos: number[] = [], dBase: number[] = [], dNode: number[] = [];
    const c = this.cortex!;
    const up = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), dir = new THREE.Vector3();
    const p = new THREE.Vector3(), q = new THREE.Vector3(), fork = new THREE.Vector3();

    this.nodes.forEach((t, i) => {
      const seat = this.seats[i];
      const color = this.colorOf(t);
      pos.set([seat.x, seat.y, seat.z], i * 3);
      colors.set([color.r, color.g, color.b], i * 3);
      // The sprite includes the dendrites, so it's much larger than the soma itself.
      sizes[i] = (0.06 + 0.07 * t.strength) * (t.type === 'INSIGHT' ? 1.3 : 1);
      phase[i] = (t.id * 2.399) % (Math.PI * 2);

      // Dendrites spread mostly along the cortical sheet, tapering and forking.
      const v = this.cortexIndex!.surfaceToward(seat.x, seat.y, seat.z);
      up.set(c.normals[v * 3], c.normals[v * 3 + 1], c.normals[v * 3 + 2]).normalize();
      t1.set(1, 0, 0).cross(up);
      if (t1.lengthSq() < 0.01) t1.set(0, 0, 1).cross(up);
      t1.normalize();
      t2.crossVectors(up, t1);
      const rnd = mulberry32(t.id * 7919 + 13);
      const length = 0.022 + 0.034 * t.strength;
      const branches = 4 + Math.floor(rnd() * 3);
      const fade = t.fading ? 0.45 : 1;
      const push = (from: THREE.Vector3, to: THREE.Vector3, k0: number, k1: number) => {
        dPos.push(from.x, from.y, from.z, to.x, to.y, to.z);
        dBase.push(color.r * k0 * fade, color.g * k0 * fade, color.b * k0 * fade, color.r * k1 * fade, color.g * k1 * fade, color.b * k1 * fade);
        dNode.push(i, i);
      };
      for (let b = 0; b < branches; b++) {
        const angle = (b / branches) * Math.PI * 2 + rnd() * 0.8;
        dir.copy(t1).multiplyScalar(Math.cos(angle)).addScaledVector(t2, Math.sin(angle)).addScaledVector(up, (rnd() - 0.65) * 0.9).normalize();
        p.copy(seat);
        for (let s = 0; s < 3; s++) {
          dir.add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.7)).normalize();
          const seg = (length / 3) * (1 - s * 0.18);
          q.copy(p).addScaledVector(dir, seg);
          push(p, q, 0.55 * (1 - s / 3), 0.55 * (1 - (s + 1) / 3));
          if (s === 1 && rnd() < 0.75) {
            fork.copy(dir).addScaledVector(t1.clone().cross(dir), rnd() < 0.5 ? 1 : -1).normalize();
            push(q, q.clone().addScaledVector(fork, seg * 0.85), 0.35, 0);
          }
          p.copy(q);
        }
      }
    });

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    sg.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    sg.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    sg.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
    const neuronUniforms = { uTime: { value: 0 }, uScale: { value: this.pointScale }, uOpacity: { value: 1 } };
    this.uniforms.push(neuronUniforms);
    this.somas = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: neuronUniforms, vertexShader: NEURON_VERTEX, fragmentShader: NEURON_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.brainGroup.add(this.somas);

    this.dendriteBase = new Float32Array(dBase);
    this.dendriteNode = new Uint32Array(dNode);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dg.setAttribute('color', new THREE.Float32BufferAttribute(dBase, 3));
    this.dendrites = new THREE.LineSegments(dg, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.brainGroup.add(this.dendrites);
  }

  // ----- Axons -----

  /** Synapses as curved fibres: longer links dive deeper, like white-matter tracts. */
  private buildAxons(data: BrainOverview) {
    this.removeObject(this.axons);
    this.axonList = [];
    const pos: number[] = [], col: number[] = [];
    const point = new THREE.Vector3(), prev = new THREE.Vector3(), core = new THREE.Vector3(0, -0.08, -0.02);
    for (const l of data.synapses) {
      const a = this.nodeIndex.get(l.a), b = this.nodeIndex.get(l.b);
      if (a == null || b == null) continue;
      const pa = this.seats[a], pb = this.seats[b];
      const dist = pa.distanceTo(pb);
      const ctrl = pa.clone().add(pb).multiplyScalar(0.5).lerp(core, Math.min(0.8, 0.18 + dist * 0.6));
      const axon = { a, b, ctrl };
      this.axonList.push(axon);
      const ca = this.colorOf(this.nodes[a]), cb = this.colorOf(this.nodes[b]);
      const k = 0.07 + 0.32 * l.w;
      const wobble = 0.004 + dist * 0.006;
      prev.copy(pa);
      for (let s = 1; s <= AXON_SEGMENTS; s++) {
        const t = s / AXON_SEGMENTS;
        bezier(pa, axon.ctrl, pb, t, point);
        if (s < AXON_SEGMENTS) {
          const w = Math.sin(t * Math.PI * 3 + l.a) * wobble * Math.sin(t * Math.PI);
          point.x += w; point.y += w * 0.6;
        }
        const t0 = (s - 1) / AXON_SEGMENTS;
        // Brighter near the neurons, dimmer mid-fibre.
        const k0 = k * (0.55 + 0.45 * Math.abs(t0 - 0.5) * 2), k1 = k * (0.55 + 0.45 * Math.abs(t - 0.5) * 2);
        pos.push(prev.x, prev.y, prev.z, point.x, point.y, point.z);
        col.push(
          (ca.r + (cb.r - ca.r) * t0) * k0, (ca.g + (cb.g - ca.g) * t0) * k0, (ca.b + (cb.b - ca.b) * t0) * k0,
          (ca.r + (cb.r - ca.r) * t) * k1, (ca.g + (cb.g - ca.g) * t) * k1, (ca.b + (cb.b - ca.b) * t) * k1);
        prev.copy(point);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.axons = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.brainGroup.add(this.axons);
  }

  // ----- Consciousness -----

  private buildOrb() {
    const g = new THREE.BufferGeometry();
    const gold = new THREE.Color('#ffd27a');
    g.setAttribute('position', new THREE.Float32BufferAttribute([ORB_POSITION.x, ORB_POSITION.y, ORB_POSITION.z], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([gold.r, gold.g, gold.b], 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute([0.085], 1));
    g.setAttribute('glow', new THREE.Float32BufferAttribute([0.35], 1));
    g.setAttribute('phase', new THREE.Float32BufferAttribute([0], 1));
    this.scene.add(new THREE.Points(g, this.pointMaterial(1, 0)));

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.0018, 8, 96),
      new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.copy(ORB_POSITION);
    this.orbRing = ring;
    this.scene.add(ring);
  }

  private buildBeams(focus: FocusThought[]) {
    this.removeObject(this.beams, this.scene);
    const pos: number[] = [], col: number[] = [];
    const point = new THREE.Vector3(), prev = new THREE.Vector3();
    for (const f of focus) {
      const i = this.nodeIndex.get(f.id);
      if (i == null) continue;
      const seat = this.seats[i];
      const ctrl = new THREE.Vector3(seat.x * 0.5, ORB_POSITION.y - 0.05, seat.z * 0.5);
      const k = 0.06 + 0.2 * Math.min(1, f.activation);
      prev.copy(ORB_POSITION);
      for (let s = 1; s <= 10; s++) {
        const t = s / 10;
        bezier(ORB_POSITION, ctrl, seat, t, point);
        const k0 = k * (1 - (s - 1) / 10 * 0.7), k1 = k * (1 - t * 0.7);
        pos.push(prev.x, prev.y, prev.z, point.x, point.y, point.z);
        col.push(k0, 0.82 * k0, 0.48 * k0, k1, 0.82 * k1, 0.48 * k1);
        prev.copy(point);
      }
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
    this.pulses = new THREE.Points(g, this.pointMaterial(0.7, 0));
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
    if (!this.flying) this.bloom.strength += (BLOOM - this.bloom.strength) * 0.05;
    const distance = this.camera.position.distanceTo(this.controls.target);
    const tissue = 0.3 + 0.7 * THREE.MathUtils.smoothstep(distance, 0.9, 2.3);
    for (const u of this.tissueUniforms) u.uOpacity.value = u.base * tissue;
    if (this.dust) this.dust.rotation.y = time * 0.01;
    this.stepPulses(dt);
    this.positionLabels();
    this.composer.render();
  };

  private stepPulses(dt: number) {
    if (!this.pulses) return;
    const spawn = Math.min(1, Math.sqrt(this.activeAxons.length) * dt * 0.5 + this.focusIds.length * dt * 0.2);
    for (let s = 0; s < spawn * 2; s++) {
      if (this.pulseState.length >= MAX_PULSES || Math.random() > spawn / (s + 1)) break;
      if (this.focusIds.length && Math.random() < 0.3) {
        const i = this.nodeIndex.get(this.focusIds[Math.floor(Math.random() * this.focusIds.length)])!;
        const seat = this.seats[i];
        const axon = { a: i, b: -1, ctrl: new THREE.Vector3(seat.x * 0.5, ORB_POSITION.y - 0.05, seat.z * 0.5) };
        this.pulseState.push({ axon, t: 0, speed: 0.55 + Math.random() * 0.4, color: new THREE.Color('#e0b870'), reverse: false });
      } else if (this.activeAxons.length) {
        const axon = this.activeAxons[Math.floor(Math.random() * this.activeAxons.length)];
        // Signals travel away from the more active neuron.
        const reverse = this.nodes[axon.b].activation > this.nodes[axon.a].activation;
        const source = this.nodes[reverse ? axon.b : axon.a];
        const color = this.colorOf(source).clone().lerp(new THREE.Color('#ffffff'), 0.2);
        this.pulseState.push({ axon, t: 0, speed: 0.6 + Math.random() * 0.7, color, reverse });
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
      const from = this.seats[p.axon.a];
      const to = p.axon.b < 0 ? ORB_POSITION : this.seats[p.axon.b];
      if (p.axon.b < 0) bezier(from, p.axon.ctrl, to, p.t, v);
      else bezier(p.reverse ? to : from, p.axon.ctrl, p.reverse ? from : to, p.t, v);
      pos.setXYZ(i, v.x, v.y, v.z);
      col.setXYZ(i, p.color.r, p.color.g, p.color.b);
      size.setX(i, 0.011 * Math.sin(Math.PI * p.t));
    }
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = true;
  }

  private positionLabels() {
    if (!this.labelEls.size) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const v = new THREE.Vector3();
    const camDir = this.camera.position.clone().sub(this.controls.target).normalize();
    const place = (el: HTMLElement, p: THREE.Vector3) => {
      v.copy(p);
      const facing = v.clone().normalize().dot(camDir);
      v.project(this.camera);
      el.style.transform = `translate(-50%, -50%) translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px)`;
      el.style.opacity = v.z < 1 ? String(0.35 + 0.65 * Math.max(0, Math.min(1, facing + 0.6))) : '0';
      el.style.zIndex = String(Math.round((facing + 1) * 100));
    };
    for (const [id, center] of this.regionCenters) {
      const el = this.labelEls.get(id);
      if (el) place(el, center.clone().multiplyScalar(1.22));
    }
    const hippo = this.labelEls.get('hippo');
    if (hippo) place(hippo, this.hippoCenter.clone().add(new THREE.Vector3(0, -0.12, 0)));
  }

  // ----- Interaction -----

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pointScale = (h * this.renderer.getPixelRatio() * 0.5) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    for (const u of this.uniforms) if (u.uScale) u.uScale.value = this.pointScale;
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
    if (!this.somas) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.params.Points = { threshold: 0.02 * this.camera.position.distanceTo(this.controls.target) / 2.5 };
    const hits = this.raycaster.intersectObject(this.somas);
    if (!hits.length) return null;
    hits.sort((a, b) => (a.distanceToRay ?? 0) - (b.distanceToRay ?? 0));
    return this.nodes[hits[0].index!] ?? null;
  }

  // ----- Helpers -----

  private colorOf(t: BrainNode): THREE.Color {
    return (t.regionId != null ? this.regionColors.get(t.regionId) : undefined) ?? HIPPO;
  }

  private removeObject(obj?: THREE.Object3D, parent: THREE.Object3D = this.brainGroup) {
    if (!obj) return;
    parent.remove(obj);
    const o = obj as THREE.Mesh;
    o.geometry?.dispose();
    (o.material as THREE.Material | undefined)?.dispose();
  }
}

const HIPPO = new THREE.Color(HIPPOCAMPUS_COLOR);

function bezier(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  return out.set(
    u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    u * u * a.z + 2 * u * t * c.z + t * t * b.z);
}

/** Deterministic pseudo-random in [-1, 1] from an id and a salt. */
function hash(id: number, salt: number): number {
  const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
