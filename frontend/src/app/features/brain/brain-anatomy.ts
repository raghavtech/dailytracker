import * as THREE from 'three';

/**
 * Human brain anatomy for the Second Brain scene.
 *
 * The cortex is FreeSurfer's fsaverage5 average brain (pial surface with sulcal depth),
 * baked by scripts/build-brain-mesh.py into assets/brain/cortex.bin. Scene frame:
 * x = left/right, y = up, z = front, matching the backend's layout.
 */

export interface Cortex {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  normals: Float32Array;
  /** 0 = gyral crown … 1 = deepest sulcus. */
  depth: Float32Array;
  /** Scene units per millimetre, and the MNI centre, to place other anatomy. */
  scale: number;
  mniCenter: [number, number, number];
}

export async function loadCortex(url = 'assets/brain/cortex.bin'): Promise<Cortex> {
  const buf = await (await fetch(url)).arrayBuffer();
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'BRN1') throw new Error('Not a brain mesh');
  const n = view.getUint32(4, true), m = view.getUint32(8, true);
  const mniCenter: [number, number, number] = [view.getFloat32(12, true), view.getFloat32(16, true), view.getFloat32(20, true)];
  const scale = view.getFloat32(24, true);
  const positions = new Float32Array(buf, 32, n * 3);
  const depthOffset = 32 + n * 12;
  const depth = Float32Array.from(new Uint8Array(buf, depthOffset, n), v => v / 255);
  const indexOffset = depthOffset + n + (n % 2);
  const indices = new Uint16Array(buf, indexOffset, m);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('sulc', new THREE.BufferAttribute(depth, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const normals = (geometry.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
  return { geometry, positions, normals, depth, scale, mniCenter };
}

/** Converts MNI millimetres to scene space using the cortex's own transform. */
export function mni(c: Cortex, x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3((x - c.mniCenter[0]) * c.scale, (z - c.mniCenter[2]) * c.scale, (y - c.mniCenter[1]) * c.scale);
}

/**
 * Finds where a direction from the brain's centre meets the outer cortex. Used to
 * seat each thought's neuron in the grey matter of the lobe it was laid out in.
 */
export class CortexIndex {
  private readonly bins: number[][];
  private readonly rows = 48;
  private readonly cols = 96;
  private readonly maxRadius: number;

  constructor(private cortex: Cortex) {
    this.bins = Array.from({ length: this.rows * this.cols }, () => []);
    const p = cortex.positions;
    let max = 0;
    for (let i = 0; i < p.length / 3; i++) {
      const r = Math.hypot(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
      max = Math.max(max, r);
      this.bins[this.bin(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])].push(i);
    }
    this.maxRadius = max;
  }

  /** Vertex index on the outer cortex in the direction of (x, y, z). */
  surfaceToward(x: number, y: number, z: number): number {
    const len = Math.hypot(x, y, z) || 1;
    const dx = x / len, dy = y / len, dz = z / len;
    const [row, col] = this.cell(dx, dy, dz);
    const p = this.cortex.positions;
    let best = 0, bestScore = -Infinity;
    for (let dr = -2; dr <= 2; dr++) {
      const r = row + dr;
      if (r < 0 || r >= this.rows) continue;
      for (let dc = -2; dc <= 2; dc++) {
        const c = (col + dc + this.cols) % this.cols;
        for (const i of this.bins[r * this.cols + c]) {
          const vx = p[i * 3], vy = p[i * 3 + 1], vz = p[i * 3 + 2];
          const vr = Math.hypot(vx, vy, vz) || 1;
          // Aligned with the direction, and on the outside rather than a buried fold.
          const score = (vx * dx + vy * dy + vz * dz) / vr + 0.35 * (vr / this.maxRadius);
          if (score > bestScore) {
            bestScore = score;
            best = i;
          }
        }
      }
    }
    return best;
  }

  private bin(x: number, y: number, z: number) {
    const len = Math.hypot(x, y, z) || 1;
    const [r, c] = this.cell(x / len, y / len, z / len);
    return r * this.cols + c;
  }

  private cell(dx: number, dy: number, dz: number): [number, number] {
    const row = Math.min(this.rows - 1, Math.floor(((Math.asin(Math.max(-1, Math.min(1, dy))) / Math.PI) + 0.5) * this.rows));
    const col = Math.min(this.cols - 1, Math.floor(((Math.atan2(dz, dx) / (2 * Math.PI)) + 0.5) * this.cols));
    return [row, col];
  }
}

/** A triangulated surface with a fold-depth attribute (0 = crown … 1 = deepest fold). */
export interface Surface {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  depth: ArrayLike<number>;
  index: ArrayLike<number>;
}

export function surfaceOf(geometry: THREE.BufferGeometry): Surface {
  return {
    positions: geometry.getAttribute('position').array,
    normals: geometry.getAttribute('normal').array,
    depth: geometry.getAttribute('sulc').array,
    index: geometry.getIndex()!.array
  };
}

/** Points scattered over a surface (area-weighted), optionally sunk a little way beneath it. */
export function sampleSurface(s: Surface, count: number, seed = 11, maxInset = 0.022): { positions: Float32Array; normals: Float32Array; depth: Float32Array } {
  const rnd = mulberry32(seed);
  const pos = s.positions, idx = s.index;
  const tris = idx.length / 3;
  const cumulative = new Float32Array(tris);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  let total = 0;
  for (let t = 0; t < tris; t++) {
    const i0 = idx[t * 3], i1 = idx[t * 3 + 1], i2 = idx[t * 3 + 2];
    a.set(pos[i1 * 3] - pos[i0 * 3], pos[i1 * 3 + 1] - pos[i0 * 3 + 1], pos[i1 * 3 + 2] - pos[i0 * 3 + 2]);
    b.set(pos[i2 * 3] - pos[i0 * 3], pos[i2 * 3 + 1] - pos[i0 * 3 + 1], pos[i2 * 3 + 2] - pos[i0 * 3 + 2]);
    total += d.crossVectors(a, b).length() / 2;
    cumulative[t] = total;
  }
  const out = new Float32Array(count * 3), normals = new Float32Array(count * 3), depth = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const target = rnd() * total;
    let lo = 0, hi = tris - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < target) lo = mid + 1; else hi = mid;
    }
    let u = rnd(), v = rnd();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v;
    const i0 = idx[lo * 3], i1 = idx[lo * 3 + 1], i2 = idx[lo * 3 + 2];
    const inset = rnd() * maxInset;
    for (let axis = 0; axis < 3; axis++) {
      const p = w * pos[i0 * 3 + axis] + u * pos[i1 * 3 + axis] + v * pos[i2 * 3 + axis];
      const n = w * s.normals[i0 * 3 + axis] + u * s.normals[i1 * 3 + axis] + v * s.normals[i2 * 3 + axis];
      out[k * 3 + axis] = p - n * inset;
      normals[k * 3 + axis] = n;
    }
    depth[k] = w * s.depth[i0] + u * s.depth[i1] + v * s.depth[i2];
  }
  return { positions: out, normals, depth };
}

export interface Plexus {
  /** Node positions and surface normals (xyz), and their fold depth. */
  positions: Float32Array;
  normals: Float32Array;
  depth: Float32Array;
  /** Pairs of node indices. */
  edges: Uint32Array;
}

/**
 * A low-poly "plexus" net draped over a surface: evenly spaced nodes on the outer folds,
 * each wired to its nearest neighbours — the glowing wireframe-brain look.
 */
export function plexus(s: Surface, spacing: number, opts: { seed?: number; candidates?: number; maxDepth?: number; links?: number } = {}): Plexus {
  const { seed = 3, candidates = 60000, maxDepth = 1, links = 4 } = opts;
  const sample = sampleSurface(s, candidates, seed, 0);
  const cell = spacing * 2;
  const key = (x: number, y: number, z: number) =>
    (Math.floor(x / cell) + 512) * 1048576 + (Math.floor(y / cell) + 512) * 1024 + (Math.floor(z / cell) + 512);
  const grid = new Map<number, number[]>();
  const pts: number[] = [], normals: number[] = [], depth: number[] = [];
  const near = (x: number, y: number, z: number, radius: number, visit: (j: number, d2: number) => boolean | void) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const bucket = grid.get((cx + dx + 512) * 1048576 + (cy + dy + 512) * 1024 + (cz + dz + 512));
      if (!bucket) continue;
      for (const j of bucket) {
        const ex = pts[j * 3] - x, ey = pts[j * 3 + 1] - y, ez = pts[j * 3 + 2] - z;
        const d2 = ex * ex + ey * ey + ez * ez;
        if (d2 < radius * radius && visit(j, d2) === false) return false;
      }
    }
    return true;
  };

  // Poisson-disc thinning: keep a candidate only if no kept node is closer than the spacing.
  const p = sample.positions;
  for (let k = 0; k < candidates; k++) {
    if (sample.depth[k] > maxDepth) continue;
    const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
    if (!near(x, y, z, spacing, () => false)) continue;
    const i = pts.length / 3;
    pts.push(x, y, z);
    normals.push(sample.normals[k * 3], sample.normals[k * 3 + 1], sample.normals[k * 3 + 2]);
    depth.push(sample.depth[k]);
    const kk = key(x, y, z);
    const bucket = grid.get(kk);
    if (bucket) bucket.push(i); else grid.set(kk, [i]);
  }

  // Wire each node to its nearest few neighbours.
  const seen = new Set<number>();
  const edges: number[] = [];
  const n = pts.length / 3;
  const found: { j: number; d2: number }[] = [];
  for (let i = 0; i < n; i++) {
    found.length = 0;
    near(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], cell, (j, d2) => { if (j !== i) found.push({ j, d2 }); });
    found.sort((a, b) => a.d2 - b.d2);
    for (let f = 0; f < Math.min(links, found.length); f++) {
      const j = found[f].j;
      const id = i < j ? i * n + j : j * n + i;
      if (seen.has(id)) continue;
      seen.add(id);
      edges.push(i, j);
    }
  }
  return { positions: new Float32Array(pts), normals: new Float32Array(normals), depth: new Float32Array(depth), edges: new Uint32Array(edges) };
}

/** Cerebellum: two hemispheres of fine parallel folia tucked under the occipital lobes. */
export function cerebellumGeometry(c: Cortex): THREE.BufferGeometry {
  const center = mni(c, 0, -64, -44);
  const geo = new THREE.SphereGeometry(1, 160, 90);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const sulc = new Float32Array(pos.count);
  const rx = 46 * c.scale, ry = 17 * c.scale, rz = 25 * c.scale;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // Folia: fine transverse ridges, gently wavy so they don't read as perfect rings;
    // a shallow vermis groove separates the hemispheres.
    const folia = Math.sin((y * 0.9 + z * 0.45) * 70 + Math.sin(x * 9) * 1.5);
    const groove = Math.exp(-Math.pow(x / 0.12, 2)) * 0.12;
    const r = 1 + 0.02 * folia - groove * Math.max(0, y + 0.3);
    x *= r * rx; y *= r * ry; z *= r * rz;
    pos.setXYZ(i, center.x + x, center.y + y, center.z + z);
    sulc[i] = 0.5 - 0.5 * folia;
  }
  geo.setAttribute('sulc', new THREE.BufferAttribute(sulc, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Brainstem: the tapering stalk from the midbrain down through the pons and medulla. */
export function brainstemGeometry(c: Cortex): THREE.BufferGeometry {
  const top = mni(c, 0, -22, -8), bottom = mni(c, 0, -40, -72);
  const height = top.distanceTo(bottom);
  const geo = new THREE.CylinderGeometry(13 * c.scale, 8 * c.scale, height, 48, 24, true);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const sulc = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / height + 0.5; // 0 bottom … 1 top
    const pons = 1 + 0.45 * Math.exp(-Math.pow((t - 0.62) / 0.14, 2)); // the pons bulge
    pos.setX(i, pos.getX(i) * pons);
    pos.setZ(i, pos.getZ(i) * pons);
    sulc[i] = 0.35 + 0.3 * Math.sin(t * 20);
  }
  geo.setAttribute('sulc', new THREE.BufferAttribute(sulc, 1));
  geo.computeVertexNormals();
  const mid = top.clone().add(bottom).multiplyScalar(0.5);
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bottom).normalize());
  geo.applyQuaternion(tilt);
  geo.translate(mid.x, mid.y, mid.z);
  return geo;
}

export function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
