// Canvas drawing for the mapped face and the comparison node map.

const COLORS = {
  match: '#34d399',
  close: '#f5b544',
  miss: '#f4614a',
  mesh: 'rgba(79, 209, 255, 0.16)',
  contour: 'rgba(79, 209, 255, 0.72)',
  node: 'rgba(226, 244, 255, 0.9)',
};

// Sizes the canvas to the container at device pixel ratio and returns the scale
// from source-image pixels to canvas CSS pixels.
export function prepareCanvas(canvas, image, maxWidth) {
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  const parentWidth = canvas.parentElement ? canvas.parentElement.clientWidth : maxWidth;
  const cssWidth = Math.max(220, Math.min(parentWidth || maxWidth, maxWidth));
  const cssHeight = Math.round((cssWidth * height) / width);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  return { ctx, scale: cssWidth / width, cssWidth, cssHeight };
}

function strokeConnections(ctx, points, connections, scale, color, lineWidth) {
  if (!connections) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (const { start, end } of connections) {
    const a = points[start];
    const b = points[end];
    if (!a || !b) continue;
    ctx.moveTo(a.x * scale, a.y * scale);
    ctx.lineTo(b.x * scale, b.y * scale);
  }
  ctx.stroke();
}

// A single mapped face: the photo, the full mesh, and every node.
export function drawMesh(canvas, image, points, options = {}) {
  const { ctx, scale, cssWidth, cssHeight } = prepareCanvas(canvas, image, options.maxWidth || 560);
  ctx.drawImage(image, 0, 0, cssWidth, cssHeight);

  strokeConnections(ctx, points, options.tesselation, scale, COLORS.mesh, 0.5);
  strokeConnections(ctx, points, options.contours, scale, COLORS.contour, 1);

  ctx.fillStyle = COLORS.node;
  for (const point of points) {
    ctx.fillRect(point.x * scale - 0.6, point.y * scale - 0.6, 1.2, 1.2);
  }

  return { scale, cssWidth, cssHeight };
}

// The comparison: reference face with each node coloured by whether the second
// face landed on it, plus the displacement from one to the other.
export function drawNodeMap(canvas, image, nodes, options = {}) {
  const { ctx, scale, cssWidth, cssHeight } = prepareCanvas(canvas, image, options.maxWidth || 640);

  ctx.globalAlpha = 0.42;
  ctx.drawImage(image, 0, 0, cssWidth, cssHeight);
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(6, 10, 15, 0.45)';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  if (options.showMesh) {
    strokeConnections(ctx, nodes, options.tesselation, scale, COLORS.mesh, 0.5);
  }

  if (options.showVectors) {
    ctx.strokeStyle = 'rgba(244, 97, 74, 0.5)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const node of nodes) {
      if (node.status === 'match') continue;
      ctx.moveTo(node.x * scale, node.y * scale);
      ctx.lineTo(node.bx * scale, node.by * scale);
    }
    ctx.stroke();
  }

  for (const node of nodes) {
    const x = node.x * scale;
    const y = node.y * scale;
    const radius = 1.3 + Math.min(2.8, node.distance * 26);
    ctx.fillStyle = COLORS[node.status];
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    if (node.status !== 'match') {
      ctx.strokeStyle = 'rgba(6, 10, 15, 0.85)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(node.bx * scale, node.by * scale, 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  return { scale, cssWidth, cssHeight };
}
