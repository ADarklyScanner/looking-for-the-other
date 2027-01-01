// Pure geometry for the nodal comparison. No DOM, no model — safe to unit test.
//
// Every function works in "metric" space: landmark coordinates multiplied by the
// image's pixel size, so x, y and z are the same unit and distances mean
// something. The mesh's z is a depth estimate in the same scale as x.

export const SCORED_NODES = 468; // the face mesh; 468-477 are iris points, shown but not scored

export function toMetric(landmarks, width, height) {
  return landmarks.map((p) => ({ x: p.x * width, y: p.y * height, z: (p.z || 0) * width }));
}

function centroid(points) {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
    z += p.z || 0;
  }
  return { x: x / points.length, y: y / points.length, z: z / points.length };
}

function rmsRadius(points, center) {
  let sum = 0;
  for (const p of points) {
    sum += (p.x - center.x) ** 2 + (p.y - center.y) ** 2 + ((p.z || 0) - center.z) ** 2;
  }
  return Math.sqrt(sum / points.length);
}

// Cyclic Jacobi eigen decomposition for a symmetric 4x4 matrix.
function eigenSymmetric4(input) {
  const a = input.map((row) => row.slice());
  const vectors = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];

  for (let sweep = 0; sweep < 32; sweep += 1) {
    for (let p = 0; p < 3; p += 1) {
      for (let q = p + 1; q < 4; q += 1) {
        const apq = a[p][q];
        if (Math.abs(apq) < 1e-12) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * apq);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;

        for (let k = 0; k < 4; k += 1) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 4; k += 1) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 4; k += 1) {
          const vkp = vectors[k][p];
          const vkq = vectors[k][q];
          vectors[k][p] = c * vkp - s * vkq;
          vectors[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }

  const values = [a[0][0], a[1][1], a[2][2], a[3][3]];
  return { values, vectors };
}

// Rotation that best maps `target` onto `reference`, from Horn's quaternion
// method: the eigenvector of the largest eigenvalue of the 4x4 matrix built from
// the cross-covariance. Solving it in 3D is what makes a turned head comparable
// with a front-on one — a 2D fit cannot undo yaw or pitch at all.
function rotationFromQuaternion(q) {
  const [w, x, y, z] = q;
  return [
    [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  ];
}

// Similarity transform (translate + uniform scale + rotate) that best maps
// `target` onto `reference`.
export function alignTo(reference, target) {
  const count = Math.min(reference.length, target.length);
  const ref = reference.slice(0, count);
  const tgt = target.slice(0, count);

  const refCenter = centroid(ref);
  const tgtCenter = centroid(tgt);

  const a = ref.map((p) => ({ x: p.x - refCenter.x, y: p.y - refCenter.y, z: (p.z || 0) - refCenter.z }));
  const b = tgt.map((p) => ({ x: p.x - tgtCenter.x, y: p.y - tgtCenter.y, z: (p.z || 0) - tgtCenter.z }));

  const refRms = rmsRadius(ref, refCenter);
  const tgtRms = rmsRadius(tgt, tgtCenter);
  const scale = tgtRms > 0 ? refRms / tgtRms : 1;

  // M = Σ (scaled target) (reference)ᵀ
  const m = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < count; i += 1) {
    const p = [b[i].x * scale, b[i].y * scale, b[i].z * scale];
    const q = [a[i].x, a[i].y, a[i].z];
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        m[r][c] += p[r] * q[c];
      }
    }
  }

  const n = [
    [m[0][0] + m[1][1] + m[2][2], m[1][2] - m[2][1], m[2][0] - m[0][2], m[0][1] - m[1][0]],
    [m[1][2] - m[2][1], m[0][0] - m[1][1] - m[2][2], m[0][1] + m[1][0], m[2][0] + m[0][2]],
    [m[2][0] - m[0][2], m[0][1] + m[1][0], -m[0][0] + m[1][1] - m[2][2], m[1][2] + m[2][1]],
    [m[0][1] - m[1][0], m[2][0] + m[0][2], m[1][2] + m[2][1], -m[0][0] - m[1][1] + m[2][2]],
  ];

  const { values, vectors } = eigenSymmetric4(n);
  let best = 0;
  for (let i = 1; i < 4; i += 1) {
    if (values[i] > values[best]) best = i;
  }
  const quaternion = [vectors[0][best], vectors[1][best], vectors[2][best], vectors[3][best]];
  const rotation = rotationFromQuaternion(quaternion);

  const aligned = b.map((p) => {
    const x = p.x * scale;
    const y = p.y * scale;
    const z = p.z * scale;
    return {
      x: refCenter.x + rotation[0][0] * x + rotation[0][1] * y + rotation[0][2] * z,
      y: refCenter.y + rotation[1][0] * x + rotation[1][1] * y + rotation[1][2] * z,
      z: refCenter.z + rotation[2][0] * x + rotation[2][1] * y + rotation[2][2] * z,
    };
  });

  return { aligned, rotation, scale, referenceRms: refRms };
}

// Node-by-node verdicts. Drift is measured in fractions of the reference face's
// RMS radius, so it is independent of photo resolution and camera distance.
export function compareNodes(reference, aligned, tolerance, referenceRms) {
  const nodes = reference.map((p, i) => {
    const q = aligned[i] || p;
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    const dz = (p.z || 0) - (q.z || 0);
    const distance = Math.hypot(dx, dy, dz) / referenceRms;
    const status = distance <= tolerance ? 'match' : distance <= tolerance * 2 ? 'close' : 'miss';
    return { index: i, x: p.x, y: p.y, bx: q.x, by: q.y, dx, dy, dz, distance, status };
  });

  const scored = nodes.slice(0, SCORED_NODES);
  let matched = 0;
  let close = 0;
  let miss = 0;
  let similarity = 0;

  for (const node of scored) {
    if (node.status === 'match') matched += 1;
    else if (node.status === 'close') close += 1;
    else miss += 1;
    similarity += Math.max(0, 1 - node.distance / (tolerance * 2));
  }

  return {
    nodes,
    scored,
    matched,
    close,
    miss,
    total: scored.length,
    similarity: (similarity / scored.length) * 100,
  };
}

export function regionStats(scored, regions) {
  return Object.entries(regions).map(([name, ids]) => {
    const subset = ids.map((i) => scored[i]).filter(Boolean);
    const matched = subset.filter((n) => n.status === 'match').length;
    const mean = subset.reduce((sum, n) => sum + n.distance, 0) / (subset.length || 1);
    return { name, nodes: subset.length, matched, mean };
  });
}

// Descriptive measurements of a single mapped face, all relative to face size so
// they read the same on a phone selfie and a studio photo.
export function faceMetrics(points) {
  const center = centroid(points);
  const rms = rmsRadius(points, center);
  const d = (i, j) => Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
  const irisCenter = (from) => {
    const group = points.slice(from, from + 5);
    if (group.length < 5) return null;
    return group.reduce((acc, p) => ({ x: acc.x + p.x / 5, y: acc.y + p.y / 5 }), { x: 0, y: 0 });
  };

  const faceWidth = d(234, 454);
  const faceHeight = d(10, 152);
  const leftIris = irisCenter(468);
  const rightIris = irisCenter(473);
  const interocular = leftIris && rightIris ? Math.hypot(leftIris.x - rightIris.x, leftIris.y - rightIris.y) : d(133, 362);

  return {
    nodes: points.length,
    faceWidth,
    faceHeight,
    aspect: faceHeight > 0 ? faceWidth / faceHeight : 0,
    interocular: faceWidth > 0 ? interocular / faceWidth : 0,
    noseWidth: faceWidth > 0 ? d(129, 358) / faceWidth : 0,
    mouthWidth: faceWidth > 0 ? d(61, 291) / faceWidth : 0,
    jawWidth: faceWidth > 0 ? d(172, 397) / faceWidth : 0,
    symmetry: mirrorDeviation(points, leftIris, rightIris) / rms,
  };
}

// Reflect the mesh across the face's own midline and measure how far each node
// lands from its nearest counterpart. Near 0 means a symmetric mesh.
function mirrorDeviation(points, leftIris, rightIris) {
  const mesh = points.slice(0, SCORED_NODES);
  let origin = { x: 0, y: 0 };
  let axis = { x: 1, y: 0 };

  if (leftIris && rightIris) {
    origin = { x: (leftIris.x + rightIris.x) / 2, y: (leftIris.y + rightIris.y) / 2 };
    // Midline is perpendicular to the line joining the pupils.
    const dx = rightIris.x - leftIris.x;
    const dy = rightIris.y - leftIris.y;
    const len = Math.hypot(dx, dy) || 1;
    axis = { x: -dy / len, y: dx / len };
  }

  const reflected = mesh.map((p) => {
    const vx = p.x - origin.x;
    const vy = p.y - origin.y;
    const proj = vx * axis.x + vy * axis.y;
    return {
      x: origin.x + 2 * proj * axis.x - vx,
      y: origin.y + 2 * proj * axis.y - vy,
    };
  });

  let total = 0;
  for (const r of reflected) {
    let best = Infinity;
    for (const p of mesh) {
      const dist = (p.x - r.x) ** 2 + (p.y - r.y) ** 2;
      if (dist < best) best = dist;
    }
    total += Math.sqrt(best);
  }
  return total / reflected.length;
}
