import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BrainNode, BrainOverview, BrainRegion, FocusThought, SYNAPSE_COLORS, SynapseType } from '../../core/brain.models';

/** Short relationship names, drawn on the links of whatever is selected. */
const LINK_NAMES: Record<SynapseType, string> = {
  SEMANTIC: 'SIMILAR TO', ENTITY: 'SHARES', HEBBIAN: 'RECALLED WITH', DERIVED: 'DREAMT FROM', EXPLICIT: 'LINKED TO'
};

/** Where the user has dragged nodes, kept per browser so a hand-arranged graph survives a refresh. */
const POSITIONS_KEY = 'brain.sky.positions';

export interface SkySceneCallbacks {
  onThought(id: number): void;
  onRegion(id: number): void;
  /** A click on empty space while the graph is narrowed to a subject. */
  onClearFocus(): void;
  onHover(node: BrainNode | null, clientX: number, clientY: number): void;
}

const HIPPOCAMPUS_COLOR = '#e6e9ff';
const ORB_POSITION = new THREE.Vector3(0, 1.55, 0);
const MAX_NODE_LABELS = 40;
/** Idle drift: how long after a touch it resumes, how far it rocks, and how fast. */
const IDLE_BEFORE_DRIFT = 12000;
/**
 * How much of the graph the opening view holds. Below 1 the camera sits inside the
 * cloud and the graph runs off the edges of the screen — less like reading a map of a
 * mind, more like standing in one. A narrowed conversation fits almost exactly.
 */
const IMMERSION = 0.62;
const FOCUS_FIT = 0.78;
const DRIFT_TILT = 0.16;
const DRIFT_TILT_SPEED = 0.05;
/** How long a conversation ripple takes to spread and fade. */
const RIPPLE_SECONDS = 2.2;
const MAX_RIPPLES = 40;
/** Signals that run along the relationships between thoughts the conversation mentioned. */
const MAX_SIGNALS = 60;
const SIGNAL_SPEED = 0.85;

/** Force layout: how hard relationships pull, nodes push apart, and motion dies away. */
const SPRING = 0.03;
const REST_LENGTH = 0.75;
const REPULSION = 0.013;
const REPULSION_RADIUS = 1.9;
const COHESION = 0.0022;
const DAMPING = 0.9;
/** No node may bolt: the furthest a node can travel in one step. */
const MAX_STEP = 0.06;
const ALPHA_DECAY = 0.985;
const ALPHA_MIN = 0.015;
const MAX_LINK_LABELS = 18;
/** How far apart the region constellations sit, and how loosely each one is packed. */
const SPREAD = 3.2;
const CLUSTER = 3.4;

/**
 * A star: a soft core with a halo, breathing gently with its activation. Newly learned
 * thoughts arrive with {@code birth}, swelling out of the dark instead of popping in.
 */
const STAR_VERTEX = /* glsl */`
  attribute float size;
  attribute vec3 color;
  attribute float glow;
  attribute float birth;
  attribute float mask;
  uniform float uTime;
  uniform float uScale;
  uniform float uHighlight;
  varying vec3 vColor;
  varying float vGlow;
  varying float vFade;
  varying float vMask;
  void main() {
    vMask = mix(1.0, mask, uHighlight);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float age = clamp((uTime - birth) / 1.1, 0.0, 1.0);
    float arrive = birth < 0.0 ? 1.0 : smoothstep(0.0, 1.0, age);
    float px = size * (0.4 + 0.6 * arrive) * uScale / -mv.z;
    // Stars smaller than a pixel flicker as the sky turns; hold the size and fade instead.
    gl_PointSize = max(px, 3.0);
    vFade = clamp(px / 3.0, 0.0, 1.0) * arrive;
    vGlow = glow;
    vColor = color;
    gl_Position = projectionMatrix * mv;
  }`;

const STAR_FRAGMENT = /* glsl */`
  uniform float uOpacity;
  uniform float uDisc;
  varying vec3 vColor;
  varying float vGlow;
  varying float vFade;
  varying float vMask;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0 || vFade < 0.01) discard;
    if (uDisc < 0.5) {
      // Distant sky: a soft point of light.
      float core = pow(smoothstep(1.0, 0.0, r), 2.2);
      gl_FragColor = vec4(vColor * (0.8 + 1.4 * vGlow), core * uOpacity * vFade * vMask);
      return;
    }
    // A graph node: a flat filled circle with a ring, like a node in a graph browser.
    float body = smoothstep(0.68, 0.64, r);
    float rim = smoothstep(0.56, 0.62, r) - smoothstep(0.68, 0.74, r);
    // Active thoughts read through a brighter ring and fill, not through light spilling out.
    vec3 color = mix(vColor * (0.55 + 0.25 * vGlow), vColor * (1.15 + 0.25 * vGlow), rim);
    float alpha = max(body * 0.95, rim);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, alpha * uOpacity * vFade * vMask);
  }`;

/** A synapse: a faint thread that draws itself in when the link is new. */
const THREAD_VERTEX = /* glsl */`
  attribute vec3 color;
  attribute float birth;
  attribute float mask;
  uniform float uTime;
  uniform float uHighlight;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float age = clamp((uTime - birth) / 1.6, 0.0, 1.0);
    vAlpha = birth < 0.0 ? 1.0 : smoothstep(0.0, 1.0, age);
    vAlpha *= mix(1.0, mask, uHighlight);
    vColor = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const THREAD_FRAGMENT = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    gl_FragColor = vec4(vColor, vAlpha * uOpacity);
  }`;

/** A ripple over a thought the conversation just touched: two rings, expanding and fading. */
const RIPPLE_VERTEX = /* glsl */`
  attribute float size;
  attribute vec3 color;
  attribute float start;
  uniform float uTime;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAge;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vAge = (uTime - start) / RIPPLE_SECONDS;
    // The sprite is big enough from the start; the rings travel outwards inside it.
    gl_PointSize = size * uScale / -mv.z;
    vColor = color;
    gl_Position = projectionMatrix * mv;
  }`;

const RIPPLE_FRAGMENT = /* glsl */`
  varying vec3 vColor;
  varying float vAge;
  void main() {
    if (vAge < 0.0 || vAge > 1.0) discard;
    float r = length(gl_PointCoord - 0.5) * 2.0;
    // Two rings chasing each other outwards, thinning as they go.
    float first = smoothstep(0.10, 0.0, abs(r - mix(0.26, 1.0, vAge)));
    float second = smoothstep(0.08, 0.0, abs(r - mix(0.26, 1.0, max(0.0, vAge - 0.3))));
    float ring = max(first, second * 0.55);
    float alpha = ring * (1.0 - vAge * vAge);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor, alpha);
  }`;

interface Link { a: number; b: number; ctrl: THREE.Vector3; type: SynapseType; }

/**
 * The Second Brain as a night sky: every thought is a star, every synapse a thread
 * between two of them, and each region its own constellation. Talking to the brain
 * lights up what it recalls, wires new threads between them, and drops in new stars
 * as the conversation teaches it something.
 */
export class SkyScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer;
  private clock = new THREE.Clock();
  private raf = 0;
  private resizeObserver: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDown: { x: number; y: number } | null = null;
  private hovered: BrainNode | null = null;

  private group = new THREE.Group();
  private stars?: THREE.Points;
  private threads?: THREE.LineSegments;
  private beams?: THREE.LineSegments;
  private orbRing?: THREE.Mesh;
  private uniforms: { uTime: { value: number }; uScale?: { value: number } }[] = [];

  private nodes: BrainNode[] = [];
  private nodeIndex = new Map<number, number>();
  private seats: THREE.Vector3[] = [];
  private regions: BrainRegion[] = [];
  private regionCenters = new Map<number, THREE.Vector3>();
  private regionColors = new Map<number, THREE.Color>();
  private linkList: Link[] = [];
  private focusIds: number[] = [];
  private labelEls = new Map<number | 'hippo', HTMLElement>();
  private hippoCenter = new THREE.Vector3(0, -0.15, 0);
  private pointScale = 800;
  /** Ids already in the sky, so a refresh can tell what has just been learned. */
  private known = new Set<number>();
  /** Where each thought settled, so a refresh keeps the graph still. */
  private placed = new Map<number, THREE.Vector3>();
  private linkKeys = new Set<string>();
  private birthTimes = new Map<number, number>();
  private linkBirths = new Map<string, number>();
  /** How far the graph has faded towards whatever is in focus; eased each frame. */
  private highlighting = { value: 0 };
  private highlightTarget = 0;
  /** When set, only these thoughts and their relationships are drawn. */
  private focusSet: Set<number> | null = null;
  private adjacency = new Map<number, Set<number>>();
  private selectedId: number | null = null;
  private nodeLabels: HTMLElement[] = [];
  private ripples?: THREE.Points;
  private rippleSlot = 0;
  private signals?: THREE.Points;
  private signalState: { link: Link; t: number; color: THREE.Color; reverse: boolean }[] = [];
  private linkLabels: HTMLElement[] = [];
  private linksByNode = new Map<number, number[]>();
  /** Velocities and pins for the force layout, and how hot the simulation still is. */
  private velocities: THREE.Vector3[] = [];
  private pinned = new Set<number>();
  private anchors: (THREE.Vector3 | null)[] = [];
  private alpha = 0;
  /** The node being dragged, the plane it slides in, and where it was grabbed. */
  private drag: { index: number; plane: THREE.Plane; offset: THREE.Vector3; moved: boolean } | null = null;
  private moved = new Map<number, [number, number, number]>(readPositions());
  private flying = false;
  /** When the user last grabbed the view, and the horizon the drift rocks around. */
  private lastTouched = 0;
  private basePhi = Math.PI / 2.35;
  private disposed = false;
  private first = true;
  /** The camera frames the graph once, after the layout first settles. */
  private framed = false;
  private pending?: BrainOverview;

  constructor(private host: HTMLElement, private labelsHost: HTMLElement, private cb: SkySceneCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 1);
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 200);
    this.camera.position.set(0, 1.1, 5.6);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 16;
    // A slow drift while nobody is touching it; interaction stops it, idling resumes it.
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.12;
    this.controls.zoomToCursor = true;

    // The composer renders off-screen, bypassing the canvas's antialias — give it its own MSAA target.
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new OutputPass());

    this.scene.add(this.group);
    this.buildStarfield();
    this.buildOrb();
    this.buildEffects();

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
    // Wherever each thought is standing right now is where it stays; new data must not
    // shuffle the graph while someone is reading it.
    this.nodes.forEach((n, i) => { if (this.seats[i]) this.placed.set(n.id, this.seats[i].clone()); });
    this.pending = data;
    this.nodes = data.thoughts;
    this.regions = data.regions;
    this.regionColors = new Map(data.regions.map(r => [r.id, new THREE.Color(r.color)]));
    this.nodeIndex = new Map(this.nodes.map((n, i) => [n.id, i]));
    this.layout();
    this.buildStars();
    this.buildThreads(data);
    this.buildLabels(data);
    this.setActivations(data.thoughts, data.consciousness.focus);
    this.applyHighlight();
    this.first = false;
  }

  /** Refreshes glow and firing without rebuilding geometry. */
  setActivations(nodes: BrainNode[], focus: FocusThought[]) {
    if (!this.stars) return;
    const glow = this.stars.geometry.getAttribute('glow') as THREE.BufferAttribute;
    const act = new Map(nodes.map(n => [n.id, n.activation]));
    for (const f of focus) act.set(f.id, Math.max(act.get(f.id) ?? 0, f.activation));
    this.nodes.forEach((n, i) => {
      n.activation = act.get(n.id) ?? 0;
      glow.setX(i, Math.min(1, n.activation));
    });
    glow.needsUpdate = true;

    this.focusIds = focus.map(f => f.id).filter(id => this.nodeIndex.has(id));
    this.buildBeams(focus);
  }

  /**
   * Marks what the last exchange taught the brain: new stars swell in where they were
   * encoded, and thoughts it merely recalled flare. Called before the refreshed data
   * arrives, so the ids are remembered until their stars exist.
   */
  markLearned(createdIds: number[], reinforcedIds: number[]) {
    const now = this.clock.elapsedTime;
    for (const id of createdIds) this.birthTimes.set(id, now);
    if (!this.stars) return;
    const glow = this.stars.geometry.getAttribute('glow') as THREE.BufferAttribute;
    for (const id of reinforcedIds) {
      const i = this.nodeIndex.get(id);
      if (i != null) glow.setX(i, 1);
    }
    glow.needsUpdate = true;
  }

  /** Pulls the camera back far enough to hold the whole graph. */
  private frameAll(ease = false) {
    this.frame(this.seats, ease, IMMERSION);
  }

  /**
   * Centres the camera on a set of thoughts and pulls back just far enough to hold them,
   * taking the window's shape into account so a wide screen doesn't leave the graph tiny.
   */
  private frame(points: THREE.Vector3[], ease = true, fill = 1) {
    if (!points.length) return;
    const box = new THREE.Box3().setFromPoints(points);
    const centre = box.getCenter(new THREE.Vector3());
    // The true bounding sphere. The box's diagonal would overstate a roughly round
    // cloud by about 70%, which is what used to leave the graph adrift in empty space.
    let radius = 0.6;
    for (const p of points) radius = Math.max(radius, p.distanceTo(centre));
    const vertical = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    // The narrower of the two fields of view decides how far back the camera must sit.
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect);
    const distance = radius / Math.tan(Math.min(vertical, horizontal)) * 1.05 * fill;
    const direction = this.camera.position.clone().sub(this.controls.target);
    if (direction.lengthSq() < 1e-6) direction.set(0, 0.2, 1);
    direction.normalize();
    const to = centre.clone().addScaledVector(direction, distance);
    this.controls.maxDistance = Math.max(16, (distance / fill) * 2.5);
    if (!ease) {
      this.controls.target.copy(centre);
      this.camera.position.copy(to);
      this.controls.update();
      this.basePhi = new THREE.Spherical().setFromVector3(to.clone().sub(centre)).phi;
      return;
    }
    this.glide(centre, to, 900);
  }

  /** Eases the camera to a new place to stand and look. */
  private glide(target: THREE.Vector3, position: THREE.Vector3, duration: number): Promise<void> {
    this.flying = true;
    const fromTarget = this.controls.target.clone();
    const fromPos = this.camera.position.clone();
    const start = performance.now();
    return new Promise(resolve => {
      const step = () => {
        if (this.disposed) return resolve();
        const k = Math.min(1, (performance.now() - start) / duration);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        this.controls.target.lerpVectors(fromTarget, target, e);
        this.camera.position.lerpVectors(fromPos, position, e);
        if (k < 1) requestAnimationFrame(step);
        else {
          this.flying = false;
          // The drift rocks around wherever the camera came to rest.
          this.basePhi = new THREE.Spherical().setFromVector3(
            this.camera.position.clone().sub(this.controls.target)).phi;
          resolve();
        }
      };
      step();
    });
  }

  /** Swoops the camera to a constellation. */
  flyToRegion(regionId: number): Promise<void> {
    const center = this.regionCenters.get(regionId);
    return center ? this.flyTo(center, 1.5) : Promise.resolve();
  }

  /** Swoops in on a single node. */
  flyToThought(id: number): Promise<void> {
    const i = this.nodeIndex.get(id);
    return i == null ? Promise.resolve() : this.flyTo(this.seats[i], 0.75);
  }

  /** True once the user has dragged anything, so the view can offer to undo it. */
  get rearranged(): boolean {
    return this.moved.size > 0;
  }

  /** Puts every dragged node back where the brain's own layout placed it. */
  resetLayout() {
    this.moved.clear();
    this.pinned.clear();
    this.placed.clear();
    this.alpha = 1;
    savePositions(this.moved);
    this.layout();
    if (this.pending) {
      this.buildStars();
      this.buildThreads(this.pending);
    }
  }

  /** Isolates one thought and its relationships; null puts the whole graph back. */
  select(id: number | null) {
    this.selectedId = id;
    this.applyHighlight();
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
    this.nodeLabels.forEach(l => l.remove());
    this.nodeLabels = [];
    this.linkLabels.forEach(l => l.remove());
    this.linkLabels = [];
  }

  // ----- The sky -----

  private starMaterial(opacity: number, disc = false): THREE.ShaderMaterial {
    const uniforms = {
      uTime: { value: 0 }, uScale: { value: this.pointScale }, uOpacity: { value: opacity },
      uDisc: { value: disc ? 1 : 0 }, uHighlight: this.highlighting
    };
    this.uniforms.push(uniforms);
    return new THREE.ShaderMaterial({
      uniforms, vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
      transparent: true, depthWrite: false,
      // Nodes are bodies, not lights: they sit over the sky instead of adding to it.
      blending: disc ? THREE.NormalBlending : THREE.AdditiveBlending
    });
  }

  /** Distant stars in depth layers, so the space reads as vast rather than empty. */
  private buildStarfield() {
    const n = 4200;
    const pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);
    const glow = new Float32Array(n), birth = new Float32Array(n).fill(-1);
    const cold = new THREE.Color('#9fc6ff'), warm = new THREE.Color('#fff2d8'), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const r = 16 + Math.pow(rand(i, 1), 0.6) * 55;
      const theta = rand(i, 2) * Math.PI * 2, u = rand(i, 3) * 2 - 1, s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(theta) * s * r, u * r, Math.sin(theta) * s * r], i * 3);
      col.copy(cold).lerp(warm, rand(i, 4)).multiplyScalar(0.3 + Math.pow(rand(i, 5), 2) * 0.8);
      colors.set([col.r, col.g, col.b], i * 3);
      // Scaled by distance so a far star still lands on a few pixels, not a blob.
      sizes[i] = (0.002 + Math.pow(rand(i, 6), 4) * 0.007) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('birth', new THREE.BufferAttribute(birth, 1));
    g.setAttribute('mask', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
    this.scene.add(new THREE.Points(g, this.starMaterial(0.8)));
  }

  /**
   * Regions become constellations: each cluster is pushed out from the centre and
   * loosened, and thoughts the brain hasn't sorted yet drift together in the middle.
   */
  private layout() {
    const centroids = new Map<number, THREE.Vector3>();
    const counts = new Map<number, number>();
    for (const n of this.nodes) {
      if (n.regionId == null) continue;
      const c = centroids.get(n.regionId) ?? new THREE.Vector3();
      centroids.set(n.regionId, c.add(new THREE.Vector3(n.x, n.y, n.z)));
      counts.set(n.regionId, (counts.get(n.regionId) ?? 0) + 1);
    }
    centroids.forEach((c, id) => c.multiplyScalar(1 / (counts.get(id) ?? 1)));

    // Thoughts already on screen keep the place they settled into — a refresh must not
    // rearrange the graph under the reader. Only genuinely new ones are given a seat.
    let arrivals = 0;
    this.seats = this.nodes.map(n => {
      const settled = this.placed.get(n.id);
      if (settled) return settled.clone();
      const dragged = this.moved.get(n.id);
      if (dragged) return new THREE.Vector3(dragged[0], dragged[1], dragged[2]);
      arrivals++;
      if (n.regionId == null || !centroids.has(n.regionId)) {
        // Unconsolidated: a loose swarm around the middle, where the hippocampus label sits.
        const theta = rand(n.id, 1) * Math.PI * 2, u = rand(n.id, 2) * 2 - 1, s = Math.sqrt(1 - u * u);
        const r = 0.34 + rand(n.id, 3) * 0.22;
        return new THREE.Vector3(Math.cos(theta) * s * r, u * r * 0.7 - 0.1, Math.sin(theta) * s * r);
      }
      const c = centroids.get(n.regionId)!;
      return new THREE.Vector3(
        c.x * SPREAD + (n.x - c.x) * CLUSTER + (rand(n.id, 4) - 0.5) * 0.12,
        c.y * SPREAD + (n.y - c.y) * CLUSTER + (rand(n.id, 5) - 0.5) * 0.12,
        c.z * SPREAD + (n.z - c.z) * CLUSTER + (rand(n.id, 6) - 0.5) * 0.12);
    });

    this.velocities = this.seats.map(() => new THREE.Vector3());
    this.anchors = this.nodes.map(n => {
      const c = n.regionId == null ? null : centroids.get(n.regionId);
      return c ? c.clone().multiplyScalar(SPREAD) : null;
    });
    this.pinned = new Set(this.nodes.map((n, i) => this.moved.has(n.id) ? i : -1).filter(i => i >= 0));
    // A first layout settles from scratch; later, arrivals only nudge their neighbours.
    if (this.first) this.alpha = 1;
    else if (arrivals) this.alpha = Math.max(this.alpha, 0.3);

    this.regionCenters.clear();
    for (const r of this.regions) {
      const members = this.seats.filter((_, i) => this.nodes[i].regionId === r.id);
      if (!members.length) continue;
      this.regionCenters.set(r.id, members.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / members.length));
    }
  }

  private buildStars() {
    this.remove(this.stars);
    const n = this.nodes.length;
    const now = this.clock.elapsedTime;
    const pos = new Float32Array(n * 3), colors = new Float32Array(n * 3), sizes = new Float32Array(n);
    const glow = new Float32Array(n), birth = new Float32Array(n);
    const mask = new Float32Array(n).fill(1);
    this.nodes.forEach((t, i) => {
      const seat = this.seats[i], color = this.colorOf(t);
      pos.set([seat.x, seat.y, seat.z], i * 3);
      const fade = t.fading ? 0.5 : 1;
      colors.set([color.r * fade, color.g * fade, color.b * fade], i * 3);
      sizes[i] = (0.12 + 0.16 * t.strength) * (t.type === 'INSIGHT' ? 1.35 : 1);
      // Stars the brain has just learned swell in; everything already there is simply present.
      const learned = this.birthTimes.get(t.id);
      birth[i] = this.first || this.known.has(t.id) ? -1 : learned ?? now;
      this.known.add(t.id);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
    g.setAttribute('birth', new THREE.BufferAttribute(birth, 1));
    g.setAttribute('mask', new THREE.BufferAttribute(mask, 1));
    this.stars = new THREE.Points(g, this.starMaterial(1, true));
    this.stars.renderOrder = 2;
    this.group.add(this.stars);
  }

  /**
   * Relationships, drawn the way a graph browser draws them: one straight line per
   * synapse, coloured by what kind of link it is and brighter the stronger it is.
   */
  private buildThreads(data: BrainOverview) {
    this.remove(this.threads);
    this.linkList = [];
    this.adjacency = new Map();
    this.linksByNode = new Map();
    const now = this.clock.elapsedTime;
    const pos: number[] = [], col: number[] = [], birth: number[] = [];
    const fresh = new Set<string>();
    const color = new THREE.Color();
    for (const l of data.synapses) {
      const a = this.nodeIndex.get(l.a), b = this.nodeIndex.get(l.b);
      if (a == null || b == null) continue;
      const pa = this.seats[a], pb = this.seats[b];
      const type = (l.t as SynapseType) ?? 'SEMANTIC';
      this.linkList.push({ a, b, ctrl: pa.clone().add(pb).multiplyScalar(0.5), type });
      linkOf(this.linksByNode, a, this.linkList.length - 1);
      linkOf(this.linksByNode, b, this.linkList.length - 1);
      neighbour(this.adjacency, l.a, l.b);
      neighbour(this.adjacency, l.b, l.a);
      const key = l.a < l.b ? `${l.a}:${l.b}` : `${l.b}:${l.a}`;
      fresh.add(key);
      // A relationship drawn for the first time since the page opened draws itself in.
      let born = this.linkBirths.get(key);
      if (born === undefined) {
        born = this.first || !this.linkKeys.size ? -1 : now;
        this.linkBirths.set(key, born);
      }
      color.set(SYNAPSE_COLORS[type] ?? SYNAPSE_COLORS.SEMANTIC);
      const k = 0.34 + 0.5 * l.w;
      pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      col.push(color.r * k, color.g * k, color.b * k, color.r * k, color.g * k, color.b * k);
      birth.push(born, born);
    }
    this.linkKeys = fresh;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('birth', new THREE.Float32BufferAttribute(birth, 1));
    g.setAttribute('mask', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(1), 1));
    const uniforms = { uTime: { value: 0 }, uOpacity: { value: 0.9 }, uHighlight: this.highlighting };
    this.uniforms.push(uniforms);
    this.threads = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms, vertexShader: THREAD_VERTEX, fragmentShader: THREAD_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.threads.renderOrder = 1;
    this.group.add(this.threads);
    this.applyHighlight();
  }

  /**
   * Selecting or hovering a thought fades everything that isn't it or one of its
   * neighbours, the way a graph browser isolates the part you're looking at.
   */
  private applyHighlight() {
    const id = this.selectedId ?? this.hovered?.id ?? null;
    // A conversation subject hides the rest of the graph; a passing hover only dims it.
    const hiding = this.focusSet !== null;
    const shown = hiding ? this.focusSet!
      : id == null ? null : new Set<number>([id, ...(this.adjacency.get(id) ?? [])]);
    this.highlightTarget = shown ? 1 : 0;
    if (!this.stars || !this.threads) return;
    const faded = hiding ? 0 : 0.34, fadedLink = hiding ? 0 : 0.22;
    const nodeMask = this.stars.geometry.getAttribute('mask') as THREE.BufferAttribute;
    this.nodes.forEach((n, i) => nodeMask.setX(i, !shown || shown.has(n.id) ? 1 : faded));
    nodeMask.needsUpdate = true;
    const linkMask = this.threads.geometry.getAttribute('mask') as THREE.BufferAttribute;
    this.linkList.forEach((l, i) => {
      const a = this.nodes[l.a].id, b = this.nodes[l.b].id;
      // Keep a relationship when it joins two thoughts in focus — or touches the selected one.
      const on = !shown ? 1
        : hiding ? (shown.has(a) && shown.has(b) ? 1.4 : 0)
        : (a === id || b === id ? 1.6 : fadedLink);
      linkMask.setX(i * 2, on);
      linkMask.setX(i * 2 + 1, on);
    });
    linkMask.needsUpdate = true;
  }

  /**
   * Narrows the graph to what the conversation is about: these thoughts, whatever they
   * are directly connected to, and the relationships between them. Null shows everything
   * again. The change is eased, not snapped, so the eye can follow it.
   */
  focusOn(ids: number[] | null): number {
    if (!ids || !ids.length) {
      const wasNarrowed = this.focusSet !== null;
      this.focusSet = null;
      this.applyHighlight();
      if (wasNarrowed) this.frameAll(true);
      return 0;
    }
    const shown = new Set<number>();
    for (const id of ids) {
      if (!this.nodeIndex.has(id)) continue;
      shown.add(id);
      for (const neighbour of this.adjacency.get(id) ?? []) shown.add(neighbour);
    }
    this.focusSet = shown.size ? shown : null;
    this.applyHighlight();
    // Fill the screen with what's being discussed.
    if (this.focusSet) {
      const seats = this.nodes.map((n, i) => this.focusSet!.has(n.id) ? this.seats[i] : null)
        .filter((p): p is THREE.Vector3 => p !== null);
      this.frame(seats, true, FOCUS_FIT);
    }
    return shown.size;
  }

  // ----- Consciousness -----

  private buildOrb() {
    const g = new THREE.BufferGeometry();
    const gold = new THREE.Color('#ffd27a');
    g.setAttribute('position', new THREE.Float32BufferAttribute([ORB_POSITION.x, ORB_POSITION.y, ORB_POSITION.z], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([gold.r, gold.g, gold.b], 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute([0.12], 1));
    g.setAttribute('glow', new THREE.Float32BufferAttribute([0.4], 1));
    g.setAttribute('birth', new THREE.Float32BufferAttribute([-1], 1));
    g.setAttribute('mask', new THREE.Float32BufferAttribute([1], 1));
    this.scene.add(new THREE.Points(g, this.starMaterial(1)));

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.09, 0.0022, 8, 96),
      new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2.4;
    ring.position.copy(ORB_POSITION);
    this.orbRing = ring;
    this.scene.add(ring);
  }

  private buildBeams(focus: FocusThought[]) {
    this.remove(this.beams, this.scene);
    const pos: number[] = [], col: number[] = [], birth: number[] = [];
    const point = new THREE.Vector3(), prev = new THREE.Vector3();
    for (const f of focus) {
      const i = this.nodeIndex.get(f.id);
      if (i == null) continue;
      const seat = this.seats[i];
      const ctrl = new THREE.Vector3(seat.x * 0.5, ORB_POSITION.y - 0.35, seat.z * 0.5);
      const k = 0.05 + 0.18 * Math.min(1, f.activation);
      prev.copy(ORB_POSITION);
      for (let s = 1; s <= 12; s++) {
        const t = s / 12;
        bezier(ORB_POSITION, ctrl, seat, t, point);
        const k0 = k * (1 - (s - 1) / 12 * 0.7), k1 = k * (1 - t * 0.7);
        pos.push(prev.x, prev.y, prev.z, point.x, point.y, point.z);
        col.push(k0, 0.82 * k0, 0.48 * k0, k1, 0.82 * k1, 0.48 * k1);
        birth.push(-1, -1);
        prev.copy(point);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('birth', new THREE.Float32BufferAttribute(birth, 1));
    const uniforms = { uTime: { value: 0 }, uOpacity: { value: 1 } };
    this.uniforms.push(uniforms);
    this.beams = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms, vertexShader: THREAD_VERTEX, fragmentShader: THREAD_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.scene.add(this.beams);
  }

  /** Buffers for the conversation effects: ripples over thoughts, signals along relationships. */
  private buildEffects() {
    const rippleGeometry = new THREE.BufferGeometry();
    rippleGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_RIPPLES * 3), 3));
    rippleGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_RIPPLES * 3), 3));
    rippleGeometry.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_RIPPLES), 1));
    // Long ago, so nothing ripples until something does.
    rippleGeometry.setAttribute('start', new THREE.BufferAttribute(new Float32Array(MAX_RIPPLES).fill(-999), 1));
    const rippleUniforms = { uTime: { value: 0 }, uScale: { value: this.pointScale } };
    this.uniforms.push(rippleUniforms);
    this.ripples = new THREE.Points(rippleGeometry, new THREE.ShaderMaterial({
      uniforms: rippleUniforms,
      vertexShader: `#define RIPPLE_SECONDS ${RIPPLE_SECONDS.toFixed(1)}\n` + RIPPLE_VERTEX,
      fragmentShader: RIPPLE_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    this.ripples.frustumCulled = false;
    this.ripples.renderOrder = 3;
    this.scene.add(this.ripples);

    const signalGeometry = new THREE.BufferGeometry();
    signalGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SIGNALS * 3), 3));
    signalGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_SIGNALS * 3), 3));
    signalGeometry.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_SIGNALS), 1));
    signalGeometry.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(MAX_SIGNALS), 1));
    signalGeometry.setAttribute('birth', new THREE.BufferAttribute(new Float32Array(MAX_SIGNALS).fill(-1), 1));
    signalGeometry.setAttribute('mask', new THREE.BufferAttribute(new Float32Array(MAX_SIGNALS).fill(1), 1));
    this.signals = new THREE.Points(signalGeometry, this.starMaterial(0.9));
    this.signals.frustumCulled = false;
    this.signals.renderOrder = 3;
    this.scene.add(this.signals);
  }

  /**
   * The conversation just touched these thoughts: ripple over each of them, and send a
   * signal along every relationship that joins two of them, so the talk is visible as
   * something travelling through the graph.
   */
  pulse(ids: number[]) {
    if (!this.ripples || !ids.length) return;
    const now = this.clock.elapsedTime;
    const geometry = this.ripples.geometry;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = geometry.getAttribute('color') as THREE.BufferAttribute;
    const size = geometry.getAttribute('size') as THREE.BufferAttribute;
    const start = geometry.getAttribute('start') as THREE.BufferAttribute;
    const touched = new Set<number>();
    for (const id of ids) {
      const i = this.nodeIndex.get(id);
      if (i == null) continue;
      touched.add(i);
      const seat = this.seats[i], color = this.colorOf(this.nodes[i]);
      const slot = this.rippleSlot++ % MAX_RIPPLES;
      pos.setXYZ(slot, seat.x, seat.y, seat.z);
      col.setXYZ(slot, color.r, color.g, color.b);
      // Three times the node's own size, so the rings clear it and read at a glance.
      size.setX(slot, (0.12 + 0.16 * this.nodes[i].strength) * 3.2);
      start.setX(slot, now);
    }
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = start.needsUpdate = true;

    // Relationships between two mentioned thoughts carry a signal; so do links out to one.
    for (const link of this.linkList) {
      const both = touched.has(link.a) && touched.has(link.b);
      if (!both && !(touched.has(link.a) || touched.has(link.b))) continue;
      if (this.signalState.length >= MAX_SIGNALS) break;
      if (!both && Math.random() > 0.35) continue; // only a few of the loose ends fire
      const reverse = !touched.has(link.a);
      this.signalState.push({
        link, t: 0, reverse,
        color: this.colorOf(this.nodes[reverse ? link.b : link.a]).clone().lerp(new THREE.Color('#ffffff'), 0.35)
      });
    }
  }

  /** Moves the conversation signals along their relationships, and retires the finished ones. */
  private stepSignals(dt: number) {
    if (!this.signals) return;
    const geometry = this.signals.geometry;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = geometry.getAttribute('color') as THREE.BufferAttribute;
    const size = geometry.getAttribute('size') as THREE.BufferAttribute;
    this.signalState = this.signalState.filter(sig => (sig.t += dt * SIGNAL_SPEED) < 1);
    const v = new THREE.Vector3();
    for (let i = 0; i < MAX_SIGNALS; i++) {
      const sig = this.signalState[i];
      if (!sig) { size.setX(i, 0); continue; }
      const from = this.seats[sig.reverse ? sig.link.b : sig.link.a];
      const to = this.seats[sig.reverse ? sig.link.a : sig.link.b];
      if (!from || !to) { size.setX(i, 0); continue; }
      v.lerpVectors(from, to, sig.t);
      pos.setXYZ(i, v.x, v.y, v.z);
      col.setXYZ(i, sig.color.r, sig.color.g, sig.color.b);
      size.setX(i, 0.05 * Math.sin(Math.PI * sig.t));
    }
    pos.needsUpdate = col.needsUpdate = size.needsUpdate = true;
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
      el.title = 'New thoughts wait here until the brain sleeps and sorts them into constellations';
      this.labelsHost.appendChild(el);
      this.labelEls.set('hippo', el);
    }
  }

  // ----- Force layout -----

  /**
   * One step of a force-directed layout, the way a graph browser settles: relationships
   * pull like springs, nearby nodes push apart, and each constellation drifts back towards
   * its own centre. It cools down to a stop, and warms up again whenever the graph changes
   * or a node is dragged, so the sky is still most of the time.
   */
  private stepForces() {
    if (this.alpha < ALPHA_MIN || !this.stars || !this.threads) return;
    const n = this.seats.length;
    const delta = new THREE.Vector3();

    // Relationships pull their two ends towards a comfortable distance.
    for (const link of this.linkList) {
      const a = this.seats[link.a], b = this.seats[link.b];
      delta.subVectors(b, a);
      const d = delta.length() || 0.0001;
      const force = (d - REST_LENGTH) * SPRING * this.alpha;
      delta.multiplyScalar(force / d);
      this.velocities[link.a].add(delta);
      this.velocities[link.b].sub(delta);
    }

    // Nodes push their close neighbours away, found through a grid so this stays linear.
    const grid = new Map<string, number[]>();
    const cell = (v: THREE.Vector3) =>
      `${Math.floor(v.x / REPULSION_RADIUS)},${Math.floor(v.y / REPULSION_RADIUS)},${Math.floor(v.z / REPULSION_RADIUS)}`;
    for (let i = 0; i < n; i++) {
      const key = cell(this.seats[i]);
      const bucket = grid.get(key);
      if (bucket) bucket.push(i); else grid.set(key, [i]);
    }
    for (let i = 0; i < n; i++) {
      const p = this.seats[i];
      const cx = Math.floor(p.x / REPULSION_RADIUS), cy = Math.floor(p.y / REPULSION_RADIUS), cz = Math.floor(p.z / REPULSION_RADIUS);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
          if (j <= i) continue;
          delta.subVectors(p, this.seats[j]);
          const d2 = Math.max(0.0008, delta.lengthSq());
          if (d2 > REPULSION_RADIUS * REPULSION_RADIUS) continue;
          delta.multiplyScalar(REPULSION * this.alpha / (d2 * Math.sqrt(d2)));
          this.velocities[i].add(delta);
          this.velocities[j].sub(delta);
        }
      }
    }

    // Each thought drifts back towards its own constellation, and the whole graph towards the middle.
    for (let i = 0; i < n; i++) {
      const anchor = this.anchors[i];
      const v = this.velocities[i];
      if (anchor) v.addScaledVector(delta.subVectors(anchor, this.seats[i]), COHESION * this.alpha);
      else v.addScaledVector(delta.copy(this.seats[i]).negate(), COHESION * 2 * this.alpha);
    }

    // Move everything that isn't held in place.
    const held = this.drag?.index;
    for (let i = 0; i < n; i++) {
      const v = this.velocities[i].multiplyScalar(DAMPING);
      if (i === held || this.pinned.has(i)) { v.set(0, 0, 0); continue; }
      if (v.lengthSq() > MAX_STEP * MAX_STEP) v.setLength(MAX_STEP);
      this.seats[i].add(v);
    }
    this.alpha *= ALPHA_DECAY;
    this.writePositions();
    // Once it has settled, frame whatever shape it settled into.
    if (this.alpha < ALPHA_MIN && !this.framed) {
      this.framed = true;
      this.frameAll();
    }
  }

  /** Pushes the settled positions into the node and relationship geometry. */
  private writePositions() {
    if (!this.stars || !this.threads) return;
    const pos = this.stars.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.seats.length; i++) pos.setXYZ(i, this.seats[i].x, this.seats[i].y, this.seats[i].z);
    pos.needsUpdate = true;
    const linkPos = this.threads.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.linkList.forEach((link, i) => {
      const a = this.seats[link.a], b = this.seats[link.b];
      linkPos.setXYZ(i * 2, a.x, a.y, a.z);
      linkPos.setXYZ(i * 2 + 1, b.x, b.y, b.z);
      link.ctrl.copy(a).add(b).multiplyScalar(0.5);
    });
    linkPos.needsUpdate = true;
    this.regionCenters.clear();
    for (const r of this.regions) {
      const members = this.seats.filter((_, i) => this.nodes[i].regionId === r.id);
      if (members.length) {
        this.regionCenters.set(r.id, members.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / members.length));
      }
    }
  }

  // ----- Frame loop -----

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    for (const u of this.uniforms) u.uTime.value = time;
    this.highlighting.value += (this.highlightTarget - this.highlighting.value) * 0.12;
    this.stepSignals(dt);
    this.drift(time);
    this.controls.update();
    this.stepForces();
    this.positionLabels();
    this.composer.render();
  };

  /**
   * Names on the nodes, as a graph browser shows them — but a sky full of labels is a
   * mess, so only the ones worth reading are drawn: what's selected or hovered and its
   * neighbours first, then the strongest and most active, and nothing that would overlap.
   */
  private positionNodeLabels() {
    if (!this.nodes.length) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const near = this.selectedId ?? this.hovered?.id ?? null;
    const neighbours = near == null ? null : this.adjacency.get(near);
    const v = new THREE.Vector3();
    const candidates: { i: number; score: number; x: number; y: number }[] = [];
    this.nodes.forEach((n, i) => {
      // A thought the graph is hiding must not leave its name floating in the dark.
      if (this.focusSet && !this.focusSet.has(n.id)) return;
      const focused = near != null && (n.id === near || neighbours?.has(n.id));
      if (near != null && !focused) return;
      v.copy(this.seats[i]).project(this.camera);
      if (v.z >= 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return;
      const distance = this.camera.position.distanceTo(this.seats[i]);
      // Far-off nodes stay anonymous: their captions would be unreadable clutter.
      if (near == null && distance > 9) return;
      const score = (n.id === near ? 100 : focused ? 50 : 0) + n.activation * 4 + n.strength - distance * 0.5;
      candidates.push({ i, score, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h });
    });
    candidates.sort((a, b) => b.score - a.score);
    const placed: { x: number; y: number }[] = [];
    let used = 0;
    for (const c of candidates) {
      if (used >= MAX_NODE_LABELS) break;
      if (placed.some(p => Math.abs(p.x - c.x) < 150 && Math.abs(p.y - c.y) < 17)) continue;
      const node = this.nodes[c.i];
      const el = this.nodeLabel(used++);
      // Radius the node covers on screen right now, in pixels.
      const radius = (0.12 + 0.16 * node.strength) * 0.66 * this.pointScale / this.camera.position.distanceTo(this.seats[c.i]);
      // Only when the circle is roomy enough to hold readable text; otherwise it goes underneath.
      const inside = radius > 34;
      const chars = Math.max(7, Math.floor(radius / 4.4));
      el.textContent = inside
        ? (node.title.length > chars ? node.title.slice(0, chars - 1) + '…' : node.title)
        : (node.title.length > 34 ? node.title.slice(0, 33) + '…' : node.title);
      el.classList.toggle('inside', inside);
      el.style.transform = inside
        ? `translate(-50%, -50%) translate(${c.x}px, ${c.y}px)`
        : `translate(-50%, 0) translate(${c.x}px, ${c.y + radius + 4}px)`;
      el.style.color = inside ? '#ffffff' : '#' + this.colorOf(node).getHexString();
      el.style.opacity = near != null || node.activation > 0.15 ? '1' : '0.8';
      el.hidden = false;
      placed.push(c);
    }
    for (let i = used; i < this.nodeLabels.length; i++) this.nodeLabels[i].hidden = true;
  }

  /** Neo4j-style relationship captions, drawn only for what is selected or hovered. */
  private positionLinkLabels() {
    const id = this.selectedId ?? this.hovered?.id ?? null;
    const index = id == null ? null : this.nodeIndex.get(id);
    let used = 0;
    {
      const w = this.host.clientWidth, h = this.host.clientHeight;
      const v = new THREE.Vector3();
      const placed: { x: number; y: number }[] = [];
      // The focused node's relationships first; otherwise whatever is near enough to read.
      const indices = (index != null ? this.linksByNode.get(index) ?? []
        : this.linkList.map((_, i) => i).filter(i =>
            this.camera.position.distanceTo(this.linkList[i].ctrl) < 4.5))
        .filter(i => !this.focusSet
          || (this.focusSet.has(this.nodes[this.linkList[i].a].id) && this.focusSet.has(this.nodes[this.linkList[i].b].id)));
      for (const li of indices) {
        if (used >= MAX_LINK_LABELS) break;
        const link = this.linkList[li];
        v.copy(this.seats[link.a]).add(this.seats[link.b]).multiplyScalar(0.5).project(this.camera);
        if (v.z >= 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
        const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
        if (placed.some(p => Math.abs(p.x - x) < 90 && Math.abs(p.y - y) < 14)) continue;
        const el = this.linkLabel(used++);
        el.textContent = LINK_NAMES[link.type] ?? 'RELATED TO';
        el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
        el.style.color = SYNAPSE_COLORS[link.type] ?? SYNAPSE_COLORS.SEMANTIC;
        el.hidden = false;
        placed.push({ x, y });
      }
    }
    for (let i = used; i < this.linkLabels.length; i++) this.linkLabels[i].hidden = true;
  }

  private linkLabel(i: number): HTMLElement {
    let el = this.linkLabels[i];
    if (!el) {
      el = document.createElement('div');
      el.className = 'link-label';
      el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap';
      this.labelsHost.appendChild(el);
      this.linkLabels[i] = el;
    }
    return el;
  }

  private nodeLabel(i: number): HTMLElement {
    let el = this.nodeLabels[i];
    if (!el) {
      el = document.createElement('div');
      el.className = 'node-label';
      // Positioning belongs to the scene; the page's stylesheet only dresses it.
      el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap';
      this.labelsHost.appendChild(el);
      this.nodeLabels[i] = el;
    }
    return el;
  }

  private positionLabels() {
    this.positionNodeLabels();
    this.positionLinkLabels();
    if (!this.labelEls.size) return;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const v = new THREE.Vector3();
    const place = (el: HTMLElement, p: THREE.Vector3) => {
      v.copy(p).project(this.camera);
      const behind = v.z >= 1;
      el.style.transform = `translate(-50%, -50%) translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px)`;
      el.style.opacity = behind ? '0' : '0.9';
      el.style.pointerEvents = behind ? 'none' : 'auto';
    };
    // Region names describe the whole graph, so they step aside while it is narrowed.
    const narrowed = this.focusSet !== null;
    for (const [id, center] of this.regionCenters) {
      const el = this.labelEls.get(id);
      if (!el) continue;
      el.style.display = narrowed ? 'none' : 'inline-flex';
      if (!narrowed) place(el, center.clone().multiplyScalar(1.12).add(new THREE.Vector3(0, 0.16, 0)));
    }
    const hippo = this.labelEls.get('hippo');
    if (hippo) {
      hippo.style.display = narrowed ? 'none' : 'inline-flex';
      if (!narrowed) place(hippo, this.hippoCenter.clone().add(new THREE.Vector3(0, -0.5, 0)));
    }
  }

  /** Eases the camera to look at a point from a comfortable distance. */
  private flyTo(target: THREE.Vector3, distance: number): Promise<void> {
    this.flying = true;
    this.controls.autoRotate = false;
    const to = target.clone();
    const fromTarget = this.controls.target.clone();
    const fromPos = this.camera.position.clone();
    const outward = this.camera.position.clone().sub(this.controls.target).normalize();
    if (outward.lengthSq() < 1e-6) outward.set(0, 0, 1);
    const toPos = to.clone().addScaledVector(outward, distance).add(new THREE.Vector3(0, distance * 0.12, 0));
    const start = performance.now();
    const duration = 900;
    return new Promise(resolve => {
      const step = () => {
        if (this.disposed) return resolve();
        const k = Math.min(1, (performance.now() - start) / duration);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        this.controls.target.lerpVectors(fromTarget, to, e);
        this.camera.position.lerpVectors(fromPos, toPos, e);
        if (k < 1) requestAnimationFrame(step);
        else { this.flying = false; resolve(); }
      };
      step();
    });
  }

  // ----- Interaction -----

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pointScale = (h * this.renderer.getPixelRatio() * 0.5) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    for (const u of this.uniforms) if (u.uScale) u.uScale.value = this.pointScale;
  }

  private stopAutoRotate = () => {
    this.controls.autoRotate = false;
    this.lastTouched = performance.now();
  };

  /**
   * The graph turns gently on its own: around the vertical axis, and rocking a little
   * above and below the horizon so it reads as a body in space rather than a flat map.
   * It gives way the moment anyone touches it, and picks up again after a quiet spell.
   */
  private drift(time: number) {
    if (this.flying || this.drag) return;
    if (!this.controls.autoRotate) {
      if (performance.now() - this.lastTouched < IDLE_BEFORE_DRIFT) return;
      this.controls.autoRotate = true;
    }
    const offset = this.camera.position.clone().sub(this.controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    // Rock through a few degrees rather than drifting towards the poles.
    spherical.phi = THREE.MathUtils.clamp(
      this.basePhi + DRIFT_TILT * Math.sin(time * DRIFT_TILT_SPEED), 0.35, Math.PI - 0.35);
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
  }

  private onPointerMove = (e: PointerEvent) => {
    if (this.drag) {
      const hit = this.onPlane(e, this.drag.plane);
      if (hit) {
        this.drag.moved = true;
        this.moveNode(this.drag.index, hit.add(this.drag.offset));
        // Keep the springs awake so its neighbours trail along behind it.
        this.alpha = Math.max(this.alpha, 0.5);
      }
      return;
    }
    const node = this.pick(e);
    if (node !== this.hovered) {
      this.hovered = node;
      this.renderer.domElement.style.cursor = node ? 'pointer' : 'grab';
      this.applyHighlight();
    }
    this.cb.onHover(node, e.clientX, e.clientY);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDown = { x: e.clientX, y: e.clientY };
    const node = this.pick(e);
    if (!node) return;
    // Grabbing a node takes over from the orbit controls until it is dropped.
    const index = this.nodeIndex.get(node.id)!;
    const seat = this.seats[index];
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      this.camera.getWorldDirection(new THREE.Vector3()).negate(), seat);
    const hit = this.onPlane(e, plane);
    this.drag = { index, plane, offset: hit ? seat.clone().sub(hit) : new THREE.Vector3(), moved: false };
    this.alpha = Math.max(this.alpha, 0.55); // the rest of the graph follows the node being pulled
    this.controls.enabled = false;
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.renderer.domElement.style.cursor = 'grabbing';
  };

  /** Where the pointer meets a node's drag plane, in world space. */
  private onPlane(e: PointerEvent, plane: THREE.Plane): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, hit) ? hit : null;
  }

  /** Moves one node and the ends of every relationship attached to it. */
  private moveNode(index: number, to: THREE.Vector3) {
    if (!this.stars || !this.threads) return;
    this.seats[index].copy(to);
    const pos = this.stars.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(index, to.x, to.y, to.z);
    pos.needsUpdate = true;
    const linkPos = this.threads.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (const li of this.linksByNode.get(index) ?? []) {
      const link = this.linkList[li];
      const end = link.a === index ? 0 : 1;
      linkPos.setXYZ(li * 2 + end, to.x, to.y, to.z);
      link.ctrl.copy(this.seats[link.a]).add(this.seats[link.b]).multiplyScalar(0.5);
    }
    linkPos.needsUpdate = true;
  }

  private onPointerUp = (e: PointerEvent) => {
    const down = this.pointerDown;
    this.pointerDown = null;
    if (this.drag) {
      const { index, moved } = this.drag;
      this.drag = null;
      this.controls.enabled = true;
      this.renderer.domElement.releasePointerCapture(e.pointerId);
      this.renderer.domElement.style.cursor = 'pointer';
      if (moved) {
        const p = this.seats[index];
        this.moved.set(this.nodes[index].id, [p.x, p.y, p.z]);
        this.placed.set(this.nodes[index].id, p.clone());
        this.pinned.add(index); // dropped nodes stay where they were put
        savePositions(this.moved);
        this.alpha = Math.max(this.alpha, 0.35);
        return; // a drag is not a click
      }
    }
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const node = this.pick(e);
    if (node) this.cb.onThought(node.id);
    else if (this.focusSet) this.cb.onClearFocus();
  };

  private onPointerLeave = () => {
    this.hovered = null;
    this.applyHighlight();
    this.cb.onHover(null, 0, 0);
  };

  private pick(e: PointerEvent): BrainNode | null {
    if (!this.stars) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.params.Points = { threshold: 0.03 * this.camera.position.distanceTo(this.controls.target) / 2.5 };
    const hits = this.raycaster.intersectObject(this.stars);
    if (!hits.length) return null;
    hits.sort((a, b) => (a.distanceToRay ?? 0) - (b.distanceToRay ?? 0));
    return this.nodes[hits[0].index!] ?? null;
  }

  // ----- Helpers -----

  private colorOf(t: BrainNode): THREE.Color {
    return (t.regionId != null ? this.regionColors.get(t.regionId) : undefined) ?? HIPPO;
  }

  private remove(obj?: THREE.Object3D, parent: THREE.Object3D = this.group) {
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

/** Records that link index li touches node index i. */
function linkOf(map: Map<number, number[]>, i: number, li: number) {
  const list = map.get(i);
  if (list) list.push(li); else map.set(i, [li]);
}

function readPositions(): [number, [number, number, number]][] {
  try {
    return Object.entries(JSON.parse(localStorage.getItem(POSITIONS_KEY) ?? '{}'))
      .map(([id, p]) => [Number(id), p as [number, number, number]]);
  } catch {
    return [];
  }
}

function savePositions(moved: Map<number, [number, number, number]>) {
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify(Object.fromEntries(moved)));
  } catch { /* storage unavailable */ }
}

/** Records b as a neighbour of a. */
function neighbour(map: Map<number, Set<number>>, a: number, b: number) {
  const set = map.get(a);
  if (set) set.add(b); else map.set(a, new Set([b]));
}

/** Deterministic pseudo-random in [0, 1) from an id and a salt. */
function rand(id: number, salt: number): number {
  const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}
