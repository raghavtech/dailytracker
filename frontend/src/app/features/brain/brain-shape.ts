/**
 * Procedural brain volume, in the same frame the backend lays thoughts out in:
 * x = left/right hemisphere, y = up, z = front. Values below zero are inside.
 */
export function brainField(x: number, y: number, z: number): number {
  let f = Infinity;
  for (const s of [-1, 1]) {
    // Cerebral hemisphere: fuller at the back, flatter underneath.
    const hx = x - s * 0.355, hy = y - 0.04, hz = z + 0.02;
    const ry = hy < 0 ? 0.4 : 0.52;
    const rz = hz > 0 ? 0.88 : 0.93;
    const rx = 0.33 + 0.05 * (1 - Math.min(1, Math.abs(hz) / 0.9));
    f = Math.min(f, sq(hx / rx) + sq(hy / ry) + sq(hz / rz) - 1);
    // Temporal lobe.
    f = Math.min(f, sq((x - s * 0.4) / 0.25) + sq((y + 0.2) / 0.19) + sq((z - 0.08) / 0.46) - 1);
  }
  // Cerebellum and brainstem.
  f = Math.min(f, sq(x / 0.42) + sq((y + 0.36) / 0.19) + sq((z + 0.6) / 0.27) - 1);
  f = Math.min(f, sq(x / 0.1) + sq((y + 0.56) / 0.26) + sq((z + 0.32) / 0.11) - 1);
  // Longitudinal fissure between the hemispheres.
  if (Math.abs(x) < 0.022 && y > -0.08) f = Math.max(f, 0.05);
  return f;
}

/** Folding pattern that carves gyri and sulci into the cortex shell. */
function gyri(x: number, y: number, z: number): number {
  return Math.sin(x * 23 + Math.cos(y * 17) * 1.3) * Math.sin(y * 19 + z * 7) * Math.cos(z * 21 + x * 5);
}

export interface BrainSample { positions: Float32Array; shade: Float32Array; hindbrain: Uint8Array; }

/** Cerebellum or brainstem (tinted differently so the anatomy reads). */
function isHindbrain(x: number, y: number, z: number): boolean {
  return sq(x / 0.42) + sq((y + 0.36) / 0.19) + sq((z + 0.6) / 0.27) < 1.05
    || sq(x / 0.1) + sq((y + 0.56) / 0.26) + sq((z + 0.32) / 0.11) < 1.05;
}

/** Particles filling the brain, dense on the folded cortex and sparse inside. */
export function sampleBrain(count: number, seed = 7): BrainSample {
  const rnd = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const shade = new Float32Array(count);
  const hindbrain = new Uint8Array(count);
  let n = 0, guard = 0;
  while (n < count && guard++ < count * 400) {
    const x = (rnd() * 2 - 1) * 0.8;
    const y = -0.86 + rnd() * 1.5;
    const z = (rnd() * 2 - 1) * 1.0;
    const fold = gyri(x, y, z);
    const f = brainField(x, y, z) + 0.07 * fold;
    if (f > 0) continue;
    const shell = f > -0.12;
    // Leave the sulci dark so the folds read as folds.
    if (shell && Math.abs(fold) < 0.1) continue;
    if (!shell && rnd() > 0.05) continue;
    positions[n * 3] = x;
    positions[n * 3 + 1] = y;
    positions[n * 3 + 2] = z;
    shade[n] = shell ? 1 - (-f / 0.12) * 0.55 : 0.25;
    hindbrain[n] = isHindbrain(x, y, z) && brainField(x, y, z) > -0.5 ? 1 : 0;
    n++;
  }
  return { positions: positions.subarray(0, n * 3), shade: shade.subarray(0, n), hindbrain: hindbrain.subarray(0, n) };
}

function sq(v: number) { return v * v; }

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
