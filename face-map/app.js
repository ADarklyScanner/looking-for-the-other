import { FaceLandmarker, FilesetResolver } from './vendor/vision/vision_bundle.js';
import { toMetric, alignTo, compareNodes, regionStats, faceMetrics } from './compare.js';
import { regionsWithComplement, regionLookup } from './regions.js';
import { drawMesh, drawNodeMap } from './render.js';

const $ = (id) => document.getElementById(id);

const MODEL_PATH = './vendor/face_landmarker.task';
const WASM_PATH = './vendor/vision';
const REGIONS = regionsWithComplement();
const REGION_OF = regionLookup(REGIONS);
const STATUS_LABEL = { match: 'lined up', close: 'close', miss: "didn't line up" };

const state = {
  a: null,
  b: null,
  tolerance: 0.02,
  comparison: null,
  mapScale: 1,
};

/* ------------------------------------------------------------------ engine */

let enginePromise = null;

function setEngine(text, status) {
  const el = $('engine-status');
  el.textContent = text;
  if (status) el.dataset.state = status;
  else delete el.dataset.state;
}

function engine() {
  if (!enginePromise) {
    setEngine('loading engine…');
    enginePromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
      const build = (delegate) =>
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_PATH, delegate },
          runningMode: 'IMAGE',
          numFaces: 4,
        });
      try {
        return await build('GPU');
      } catch (error) {
        console.warn('[facemap] GPU delegate unavailable, retrying on CPU', error);
        return await build('CPU');
      }
    })();
    enginePromise.then(
      () => setEngine('engine ready', 'ready'),
      (error) => {
        enginePromise = null;
        console.error('[facemap] engine failed to start', error);
        setEngine('engine failed', 'error');
      },
    );
  }
  return enginePromise;
}

/* -------------------------------------------------------------- mapping */

function setStatus(slot, text, status) {
  const el = $(`state-${slot}`);
  el.textContent = text;
  if (status) el.dataset.state = status;
  else delete el.dataset.state;
}

function largestFace(faces) {
  let best = faces[0];
  let bestArea = -1;
  for (const face of faces) {
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const p of face) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const area = (maxX - minX) * (maxY - minY);
    if (area > bestArea) {
      bestArea = area;
      best = face;
    }
  }
  return best;
}

async function decode(file) {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  } catch {
    throw new Error('that file is not an image');
  }
}

async function mapFace(file) {
  const image = await decode(file);
  const landmarker = await engine();
  const { faceLandmarks = [] } = landmarker.detect(image.source);
  if (!faceLandmarks.length) throw new Error('no face found');

  const points = toMetric(largestFace(faceLandmarks), image.width, image.height);
  return {
    image,
    points,
    faceCount: faceLandmarks.length,
    metrics: faceMetrics(points),
  };
}

async function handleFile(slot, file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    setStatus(slot, 'not an image', 'error');
    return;
  }

  setStatus(slot, 'mapping…', 'busy');
  try {
    const mapped = await mapFace(file);
    state[slot] = mapped;
    renderSlot(slot);
    setStatus(slot, mapped.faceCount > 1 ? `${mapped.faceCount} faces · largest used` : 'mapped', 'done');
    if (slot === 'a') unlockSecond();
  } catch (error) {
    state[slot] = null;
    renderSlot(slot);
    setStatus(slot, error.message, 'error');
    if (slot === 'a') lockSecond();
  }
  refresh();
}

/* -------------------------------------------------------------- rendering */

function metricRows(metrics, faceCount) {
  const pct = (value) => `${(value * 100).toFixed(1)}%`;
  const rows = [
    ['Nodes mapped', metrics.nodes],
    ['Width ÷ height', metrics.aspect.toFixed(2)],
    ['Eye spacing', `${pct(metrics.interocular)} of width`],
    ['Nose width', pct(metrics.noseWidth)],
    ['Mouth width', pct(metrics.mouthWidth)],
    ['Jaw width', pct(metrics.jawWidth)],
    ['Mesh symmetry', `±${(metrics.symmetry * 100).toFixed(2)}%`],
  ];
  if (faceCount > 1) rows.push(['Faces in photo', `${faceCount} · largest used`]);
  return rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('');
}

function renderSlot(slot) {
  const data = state[slot];
  const drop = $(`drop-${slot}`);
  const viewer = $(`viewer-${slot}`);
  const metricsEl = $(`metrics-${slot}`);

  if (!data) {
    drop.hidden = false;
    viewer.hidden = true;
    metricsEl.hidden = true;
    return;
  }

  drop.hidden = true;
  viewer.hidden = false;
  drawMesh($(`canvas-${slot}`), data.image.source, data.points, {
    tesselation: FaceLandmarker.FACE_LANDMARKS_TESSELATION || [],
    contours: FaceLandmarker.FACE_LANDMARKS_CONTOURS || [],
  });
  metricsEl.innerHTML = metricRows(data.metrics, data.faceCount);
  metricsEl.hidden = false;
}

function verdictFor(similarity) {
  if (similarity >= 90) return 'Nearly every node landed on its counterpart.';
  if (similarity >= 70) return 'Most nodes line up; the gaps sit in a few regions.';
  if (similarity >= 45) return 'A good part of the mesh lines up — expect real differences elsewhere.';
  if (similarity >= 20) return 'Only some regions line up; most of the mesh disagrees.';
  return 'The meshes barely line up anywhere.';
}

function band(value) {
  if (value >= 50) return 'good';
  if (value >= 20) return 'mid';
  return 'low';
}

function drawMap() {
  const geometry = drawNodeMap($('canvas-map'), state.a.image.source, state.comparison.nodes, {
    tesselation: FaceLandmarker.FACE_LANDMARKS_TESSELATION || [],
    showMesh: $('opt-mesh').checked,
    showVectors: $('opt-vectors').checked,
  });
  state.mapScale = geometry.scale;
}

function renderResult() {
  const result = state.comparison;
  $('result').hidden = false;
  $('gauge').style.setProperty('--value', result.similarity.toFixed(1));
  $('score-value').textContent = `${result.similarity.toFixed(1)}%`;
  $('count-match').textContent = result.matched;
  $('count-close').textContent = result.close;
  $('count-miss').textContent = result.miss;
  $('verdict').textContent = verdictFor(result.similarity);

  drawMap();

  $('regions-body').innerHTML = regionStats(result.scored, REGIONS)
    .map((region) => {
      const pct = Math.round((region.matched / (region.nodes || 1)) * 100);
      return `<tr>
        <td>${region.name}</td>
        <td>${region.nodes}</td>
        <td class="bar-cell"><span class="bar-line"><span class="bar"><i data-band="${band(pct)}" style="width:${pct}%"></i></span>${pct}%</span></td>
        <td>${(region.mean * 100).toFixed(1)}%</td>
      </tr>`;
    })
    .join('');

  const worst = [...result.scored].sort((x, y) => y.distance - x.distance).slice(0, 8);
  const peak = worst[0] ? worst[0].distance : 1;
  $('worst-list').innerHTML = worst
    .map(
      (node, i) => `<li>
        <span class="rank">${String(i + 1).padStart(2, '0')}</span>
        <span class="wlabel">node ${node.index} <em>· ${REGION_OF[node.index]}</em></span>
        <span class="wval">${(node.distance * 100).toFixed(1)}%</span>
        <span class="wbar"><i style="width:${Math.max(6, (node.distance / peak) * 100).toFixed(1)}%"></i></span>
      </li>`,
    )
    .join('');
}

function refresh() {
  if (state.a && state.b) {
    const { aligned, referenceRms } = alignTo(state.a.points, state.b.points);
    state.comparison = compareNodes(state.a.points, aligned, state.tolerance, referenceRms);
    renderResult();
  } else {
    state.comparison = null;
    $('result').hidden = true;
  }
  $('flow').hidden = Boolean(state.comparison);
}

/* ------------------------------------------------------------------ wiring */

function lockSecond() {
  $('drop-b').setAttribute('aria-disabled', 'true');
  if (!state.b) setStatus('b', 'waiting for step 1');
}

function unlockSecond() {
  $('drop-b').setAttribute('aria-disabled', 'false');
  if (!state.b) setStatus('b', 'empty');
}

function wireSlot(slot) {
  const drop = $(`drop-${slot}`);
  const input = $(`file-${slot}`);
  const panel = drop.closest('.panel');
  const blocked = () => drop.getAttribute('aria-disabled') === 'true';
  const openPicker = () => {
    if (!blocked()) input.click();
  };

  drop.addEventListener('click', openPicker);
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  });
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    handleFile(slot, file);
  });
  $(`replace-${slot}`).addEventListener('click', openPicker);

  for (const element of [drop, panel]) {
    element.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (!blocked()) drop.classList.add('over');
    });
    element.addEventListener('dragleave', () => drop.classList.remove('over'));
    element.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.classList.remove('over');
      if (!blocked()) handleFile(slot, event.dataTransfer.files[0]);
    });
  }
}

const mapCanvas = $('canvas-map');

function resetReadout() {
  const readout = $('node-readout');
  readout.textContent = 'hover the map to inspect a single node';
  delete readout.dataset.hot;
}

mapCanvas.addEventListener('mousemove', (event) => {
  if (!state.comparison) return;
  const rect = mapCanvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;

  let nearest = null;
  let nearestDistance = 9;
  for (const node of state.comparison.nodes) {
    const distance = Math.hypot(node.x * state.mapScale - x, node.y * state.mapScale - y);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = node;
    }
  }

  if (!nearest) {
    resetReadout();
    return;
  }

  const readout = $('node-readout');
  readout.dataset.hot = 'true';
  readout.textContent = `node ${nearest.index} · ${REGION_OF[nearest.index]} · drift ${(
    nearest.distance * 100
  ).toFixed(1)}% · ${STATUS_LABEL[nearest.status]}`;
});

mapCanvas.addEventListener('mouseleave', resetReadout);

$('tolerance').addEventListener('input', (event) => {
  state.tolerance = Number(event.target.value) / 100;
  $('tol-out').textContent = `${(state.tolerance * 100).toFixed(1)}%`;
  if (state.a && state.b) refresh();
});

for (const id of ['opt-vectors', 'opt-mesh']) {
  $(id).addEventListener('change', () => {
    if (state.comparison) drawMap();
  });
}

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.a) renderSlot('a');
    if (state.b) renderSlot('b');
    if (state.comparison) drawMap();
  }, 200);
});

wireSlot('a');
wireSlot('b');
lockSecond();
engine().catch(() => {});
