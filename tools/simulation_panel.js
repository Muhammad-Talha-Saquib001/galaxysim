function setOptions(select, values, selected, format = value => value.toLocaleString()) {
  select.replaceChildren(...values.map(value => new Option(format(value), value)));
  if (selected !== null) select.value = selected;
}

async function read(url, options) {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error || 'The viewer could not complete the request. Try again.');
  }
  return result;
}

(() => {
  const find = id => document.getElementById(id);
  const panel = find('simulation-panel');
  const canvas = find('plot');
  const context = canvas.getContext('2d');
  const bodies = find('bodies');
  const workers = find('workers');
  const start = find('start');
  const stop = find('stop');
  const error = find('error');
  const phase = find('phase');
  const step = find('step');
  const progress = find('step-progress');
  const simulatedTime = find('sim-time');
  const elapsed = find('elapsed');
  const plotCount = find('plot-count');
  const plotMessage = find('plot-message');
  const runHint = find('run-hint');
  const blocked = find('run-blocked');
  const zoomIn = find('zoom-in');
  const zoomOut = find('zoom-out');
  const resetView = find('reset-view');
  const zoomLevel = find('zoom-level');
  const statusLabels = {
    ready: 'Ready', running: 'Computing live', stopped: 'Stopped', finished: 'Run complete', error: 'Run failed'
  };
  const styles = getComputedStyle(document.documentElement);
  const galaxyColors = ['--first', '--second'].map(name => styles.getPropertyValue(name).trim());
  const gridColor = styles.getPropertyValue('--grid').trim();
  const camera = { zoom: 1, x: 0, y: 0 };
  const minZoom = 0.5;
  const maxZoom = 4;

  let seed = 42;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const stars = Array.from({ length: 220 }, () => [random(), random(), random()]);
  let preview = null;
  let current = null;
  let drag = null;
  let pending = false;
  let revision = 0;

  function drawGrid(width, height, originX, originY, scale) {
    const interval = scale < 32 ? 2 : 1;
    const spacing = interval * scale;
    const firstX = ((originX % spacing) + spacing) % spacing;
    const firstY = ((originY % spacing) + spacing) % spacing;
    context.strokeStyle = gridColor;
    context.globalAlpha = .18;
    context.beginPath();
    for (let x = firstX; x < width; x += spacing) {
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    for (let y = firstY; y < height; y += spacing) {
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    context.stroke();
    context.globalAlpha = .34;
    context.beginPath();
    context.moveTo(originX, 0);
    context.lineTo(originX, height);
    context.moveTo(0, originY);
    context.lineTo(width, originY);
    context.stroke();
    context.globalAlpha = 1;
  }

  function drawStars(width, height) {
    context.fillStyle = '#d3d6fe';
    for (const [x, y, brightness] of stars) {
      const radius = brightness > .96 ? 1.4 : .7;
      context.globalAlpha = .13 + .52 * brightness ** 3;
      context.fillRect(x * width, y * height, radius, radius);
    }
    context.globalAlpha = 1;
  }

  function drawGalaxies(points, originX, originY, scale) {
    const count = points.length / galaxyColors.length;
    const size = points.length > 4000 ? 1.3 : 1.9;
    context.globalCompositeOperation = 'screen';
    for (const [disk, color] of galaxyColors.entries()) {
      const first = disk * count;
      const [centerX, centerY] = points[first];
      const x = originX + centerX * scale;
      const y = originY - centerY * scale;
      const radius = Math.max(13, .95 * scale);
      const glow = context.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, color + 'a6');
      glow.addColorStop(.2, color + '3c');
      glow.addColorStop(1, color + '00');
      context.fillStyle = glow;
      context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      context.fillStyle = color;
      for (let index = first; index < first + count; index++) {
        const [px, py] = points[index];
        context.globalAlpha = index % 5 === 0 ? .91 : .52;
        context.fillRect(originX + px * scale, originY - py * scale, size, size);
      }
      context.globalAlpha = 1;
      context.fillStyle = '#f7ecff';
      context.beginPath();
      context.arc(x, y, 2, 0, 2 * Math.PI);
      context.fill();
    }
    context.globalCompositeOperation = 'source-over';
  }

  function draw() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!context || !width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const scale = Math.min(width / 11.5, height / 6.7) * camera.zoom;
    const originX = width / 2 + camera.x;
    const originY = height / 2 + camera.y;
    drawStars(width, height);
    drawGrid(width, height, originX, originY, scale);
    const frame = current?.frame;
    const points = frame?.points || preview?.points;
    if (points?.length) drawGalaxies(points, originX, originY, scale);

    const label = frame
      ? points.length.toLocaleString() + ' of ' + current.bodies.toLocaleString() + ' bodies shown'
      : preview ? 'Initial conditions preview' : '';
    setText(plotCount, label);
    plotCount.hidden = !label;
    const message = !frame && current?.phase === 'running' ? 'Computing first frame…'
      : !points && current?.phase === 'ready' ? 'Start a run to see the collision here.' : '';
    setText(plotMessage, message);
    plotMessage.hidden = !message;
  }

  function updateCamera() {
    zoomLevel.value = Math.round(camera.zoom * 100) + '%';
    zoomIn.disabled = camera.zoom >= maxZoom;
    zoomOut.disabled = camera.zoom <= minZoom;
    resetView.disabled = camera.zoom === 1 && camera.x === 0 && camera.y === 0;
    draw();
  }

  function changeZoom(factor) {
    const zoom = Math.max(minZoom, Math.min(maxZoom, camera.zoom * factor));
    const change = zoom / camera.zoom;
    camera.x *= change;
    camera.y *= change;
    camera.zoom = zoom;
    updateCamera();
  }

  function pan(x, y) {
    const { clientWidth: width, clientHeight: height } = canvas;
    camera.x = Math.max(-width, Math.min(width, camera.x + x));
    camera.y = Math.max(-height, Math.min(height, camera.y + y));
    updateCamera();
  }

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function showError(message) {
    setText(error, message || '');
    error.hidden = !message;
  }

  function updateRunHint() {
    setText(runHint, Number(bodies.value) >= 50000
      ? 'Updates every five steps. Large runs take longer.'
      : 'The plot updates every five steps.');
  }

  function render(state) {
    const previous = current;
    current = state;
    if (!workers.options.length) {
      setOptions(workers, state.workerChoices, state.workers, count =>
        count === 1 ? '1 worker' : count + ' workers'
      );
      setOptions(bodies, state.bodyChoices, state.bodies);
    }
    setText(phase, statusLabels[state.phase]);
    phase.dataset.phase = state.phase;
    const running = state.phase === 'running';
    start.disabled = running || pending || state.benchmarkRunning;
    stop.disabled = !running || pending;
    bodies.disabled = workers.disabled = running || pending;
    if (running || (state.runId !== previous?.runId && state.workers)) {
      bodies.value = state.bodies;
      workers.value = state.workers;
    }
    updateRunHint();
    blocked.hidden = !state.benchmarkRunning;
    const frameStep = state.frame?.step ?? 0;
    setText(step, frameStep + ' / ' + state.steps);
    progress.max = state.steps;
    progress.value = frameStep;
    setText(simulatedTime, (state.frame?.time ?? 0).toFixed(2));
    setText(elapsed, state.elapsed.toFixed(2) + ' s');
    showError(state.error);
    if (previous?.runId !== state.runId || previous?.frame?.step !== state.frame?.step ||
        previous?.phase !== state.phase) draw();
  }

  async function act(path, data) {
    pending = true;
    revision++;
    start.disabled = stop.disabled = workers.disabled = bodies.disabled = true;
    try {
      const state = await read(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      pending = false;
      render(state);
    } catch (failure) {
      pending = false;
      if (current) render(current);
      showError(failure.message);
    }
  }

  async function poll() {
    if (!pending && !panel.hidden) {
      const atStart = revision;
      try {
        const state = await read('/state');
        if (atStart === revision) render(state);
      } catch {
        if (atStart === revision) {
          setText(phase, 'Disconnected');
          phase.dataset.phase = 'disconnected';
          start.disabled = stop.disabled = workers.disabled = bodies.disabled = true;
          showError('Start the local viewer server to reconnect.');
        }
      }
    }
    const running = current?.phase === 'running';
    setTimeout(poll, running && current.bodies < 50000 ? 120 : 750);
  }

  start.addEventListener('click', () => act('/start', {
    workers: Number(workers.value), bodies: Number(bodies.value)
  }));
  stop.addEventListener('click', () => act('/stop', {}));
  bodies.addEventListener('change', updateRunHint);
  zoomIn.addEventListener('click', () => changeZoom(1.25));
  zoomOut.addEventListener('click', () => changeZoom(1 / 1.25));
  resetView.addEventListener('click', () => {
    Object.assign(camera, { zoom: 1, x: 0, y: 0 });
    updateCamera();
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    pan(event.clientX - drag.x, event.clientY - drag.y);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });
  const directions = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };
  canvas.addEventListener('keydown', event => {
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    pan(...directions[event.key]);
  });
  new ResizeObserver(draw).observe(canvas);
  updateCamera();
  read('/preview').then(({ frame }) => { preview = frame; draw(); }).catch(() => {});
  poll();
})();
