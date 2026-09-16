#!/usr/bin/env python3
"""Bakes the fsaverage5 cortical surface into a compact asset for the Second Brain.

Source: FreeSurfer's fsaverage5 average brain (pial surface + sulcal depth), as
redistributed by nilearn (https://github.com/nilearn/nilearn, BSD-3-Clause).

Usage:  python3 scripts/build-brain-mesh.py <dir with pial_left.gii.gz, pial_right.gii.gz,
        sulc_left.gii.gz, sulc_right.gii.gz>

Writes src/assets/brain/cortex.bin (little-endian):
  'BRN1' | uint32 vertexCount | uint32 indexCount | float32 cx, cy, cz, scale | pad to 32
  float32[vertexCount*3] positions in scene space (x = left/right, y = up, z = front)
  uint8[vertexCount] sulcal depth (0 = gyral crown, 255 = deepest sulcus) | pad to even
  uint16[indexCount] triangle indices
"""
import array
import base64
import gzip
import os
import struct
import sys
import xml.etree.ElementTree as ET
import zlib

HALF_LENGTH = 0.92  # front-to-back half extent in scene units, matching the backend's layout


def data_arrays(path):
    with gzip.open(path, "rb") as f:
        root = ET.fromstring(f.read())
    out = []
    for da in root.iter("DataArray"):
        raw = zlib.decompress(base64.b64decode(da.find("Data").text))
        typecode = {"NIFTI_TYPE_FLOAT32": "f", "NIFTI_TYPE_INT32": "i"}[da.get("DataType")]
        values = array.array(typecode)
        values.frombytes(raw)
        if sys.byteorder != "little":
            values.byteswap()
        out.append((da.get("Intent"), values))
    return out


def main(src):
    positions, indices, sulc = [], [], []
    for side in ("left", "right"):
        arrays = dict(data_arrays(os.path.join(src, f"pial_{side}.gii.gz")))
        base = len(positions) // 3
        positions.extend(arrays["NIFTI_INTENT_POINTSET"])
        indices.extend(i + base for i in arrays["NIFTI_INTENT_TRIANGLE"])
        sulc.extend(data_arrays(os.path.join(src, f"sulc_{side}.gii.gz"))[0][1])

    # MNI-style (x right, y anterior, z superior) -> scene (x right, y up, z front).
    xs, ys, zs = positions[0::3], positions[1::3], positions[2::3]
    cx, cy, cz = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, (max(zs) + min(zs)) / 2
    scale = HALF_LENGTH / ((max(ys) - min(ys)) / 2)
    scene = array.array("f")
    for x, y, z in zip(xs, ys, zs):
        scene.extend(((x - cx) * scale, (z - cz) * scale, (y - cy) * scale))

    # Swapping two axes mirrors the mesh, so flip the winding to keep normals outward.
    for t in range(0, len(indices), 3):
        indices[t + 1], indices[t + 2] = indices[t + 2], indices[t + 1]

    ordered = sorted(sulc)
    lo, hi = ordered[int(len(ordered) * 0.02)], ordered[int(len(ordered) * 0.98)]
    depth = bytes(max(0, min(255, round((v - lo) / (hi - lo) * 255))) for v in sulc)

    n, m = len(scene) // 3, len(indices)
    assert n < 65536, "uint16 indices need fewer than 65536 vertices"
    out = bytearray(b"BRN1" + struct.pack("<II4f", n, m, cx, cy, cz, scale))
    out += b"\0" * (32 - len(out))
    out += scene.tobytes()
    out += depth + (b"\0" if n % 2 else b"")
    out += array.array("H", indices).tobytes()

    dest = os.path.join(os.path.dirname(__file__), "..", "src", "assets", "brain", "cortex.bin")
    with open(dest, "wb") as f:
        f.write(out)
    print(f"{n} vertices, {m // 3} triangles, {len(out) / 1024:.0f} KB -> {os.path.normpath(dest)}")
    print(f"MNI center ({cx:.1f}, {cy:.1f}, {cz:.1f}) mm, scale {scale:.5f}/mm")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
