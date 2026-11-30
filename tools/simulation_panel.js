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
  const figure = document.querySelector('#simulation-panel .viewport');
  const canvas = find('plot');
  const context = canvas.getContext('2d');
  // Motion trails live on their own layer, which only holds history; the current frame is drawn
  // on the main canvas every time, so its brightness never depends on the trails.
  const layer = document.createElement('canvas');
  const layerContext = layer.getContext('2d');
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
  const present = find('present');
  const toggles = {
    stars: find('toggle-stars'), trails: find('toggle-trails'), orbit: find('toggle-orbit'), centre: find('toggle-centre')
  };
  const sourceSwitch = find('sim-source');
  const liveControls = find('live-controls');
  const savedControls = find('saved-controls');
  const savedRun = find('saved-run');
  const compareRun = find('compare-run');
  const savedHint = find('saved-hint');
  const saveRun = find('save-run');
  const saveHint = find('save-hint');
  const rateNote = find('rate-note');
  const colourMode = find('colour-mode');
  const speedScale = find('speed-scale');
  const projectionLabel = find('projection-label');
  const hudStep = find('hud-step');
  const hudRate = find('hud-rate');
  const rateMs = find('rate-ms');
  const rateSteps = find('rate-steps');
  const rateInteractions = find('rate-interactions');
  const rateRemaining = find('rate-remaining');
  const spark = find('rate-spark');
  const sparkRange = find('spark-range');
  const sparkEnd = find('spark-end');
  const timeline = find('timeline');
  const play = find('play');
  const scrub = find('scrub');
  const timelineStep = find('timeline-step');
  const replayPace = find('replay-pace');
  const playSpeed = find('play-speed');
  const statusLabels = {
    ready: 'Ready', running: 'Computing live', stopped: 'Stopped', finished: 'Run complete', error: 'Run failed'
  };
  const styles = getComputedStyle(document.documentElement);
  const galaxyColors = ['--first', '--second'].map(name => styles.getPropertyValue(name).trim());
  const gridColor = styles.getPropertyValue('--grid').trim();
  const accent = styles.getPropertyValue('--first').trim();
  // Slow to fast: deep blue through white to orange.
  const speedColors = ['#33407a', '#3f63b8', '#4f8fe0', '#78c0f2', '#bfe6f7', '#fff3d6', '#ffc37a', '#ff8a4c'];
  const camera = { zoom: 1, x: 0, y: 0, yaw: 0, pitch: 0 };
  const minZoom = 0.5;
  const maxZoom = 6;
  const trailMs = 110;
  const trailAlpha = 0.3;
  const replayFramesPerSecond = 10;
  const settings = { stars: true, trails: true, orbit: false, centre: true };

  let seed = 42;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const stars = Array.from({ length: 260 }, () => [random(), random(), random()]);

  // A view is one plot: the main one, and a second one when two saved runs are compared.
  function makeView() {
    return {
      motion: { from: null, to: null, start: 0, duration: 400 },
      speedMax: 0, lastArrival: 0, arrivalGap: 400, fetching: null, clock: 0, done: false
    };
  }
  const main = makeView();
  const other = makeView();
  let current = null;
  let preview = null;
  let drag = null;
  let pending = false;
  let revision = 0;
  let paintRequest = null;
  let lastPaint = 0;
  let lastTrailFeed = 0;
  let clearTrails = true;
  const replay = { active: false, playing: false, step: 0, timer: null, wanted: null };
  // "As computed" replay: a clock in recorded seconds drives which frame each view shows.
  const pace = { playing: false, base: 0, startedAt: 0, timer: null };
  // What the plot shows: the live run, or a saved run replayed from disk.
  let source = 'live';
  let recordings = [];
  const savedRunIds = new Set();

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function showError(message) {
    setText(error, message || '');
    error.hidden = !message;
  }

  function toFrame(data, runId) {
    const count = data.points.length;
    const xyz = new Float32Array(3 * count);
    data.points.forEach(([x, y, z = 0], index) => xyz.set([x, y, z], 3 * index));
    const speed = Float32Array.from(data.speed || []);
    return { runId, step: data.step, time: data.time, count, xyz, speed, order: null };
  }

  // Groups bodies by speed band once per frame, so drawing changes colour only eight times.
  function speedOrder(view, frame) {
    if (!frame.speed.length) return null;
    const sorted = Float32Array.from(frame.speed).sort();
    view.speedMax = Math.max(view.speedMax, sorted[Math.floor(0.98 * (sorted.length - 1))] || 0);
    const bands = speedColors.map(() => []);
    for (let index = 0; index < frame.count; index++) {
      const band = Math.min(speedColors.length - 1, Math.floor(frame.speed[index] / (view.speedMax || 1) * speedColors.length));
      bands[band].push(index);
    }
    return bands;
  }

  function showFrame(view, frame, duration = null) {
    const now = performance.now();
    if (view.lastArrival && duration === null) view.arrivalGap = 0.6 * view.arrivalGap + 0.4 * (now - view.lastArrival);
    view.lastArrival = now;
    const previous = view.motion.to;
    const continues = previous && previous.runId === frame.runId && previous.count === frame.count;
    view.motion.from = continues ? interpolated(view, now) : null;
    view.motion.to = frame;
    view.motion.start = now;
    view.motion.duration = Math.max(60, Math.min(2500, duration ?? view.arrivalGap));
    frame.order = speedOrder(view, frame);
    if (!continues) clearTrails = true;
    updateFrameText();
    requestPaint();
  }

  function moving(view, now) {
    return !!view.motion.from && now < view.motion.start + view.motion.duration;
  }

  // The positions on screen right now: part way between the last two frames.
  function interpolated(view, now) {
    const { from, to } = view.motion;
    if (!to) return null;
    const share = from ? Math.min(1, (now - view.motion.start) / view.motion.duration) : 1;
    if (share >= 1 || !from) return to;
    const xyz = new Float32Array(to.xyz.length);
    for (let index = 0; index < xyz.length; index++) xyz[index] = from.xyz[index] + (to.xyz[index] - from.xyz[index]) * share;
    return { ...to, xyz };
  }

  function project(x, y, z) {
    const cosYaw = Math.cos(camera.yaw), sinYaw = Math.sin(camera.yaw);
    const cosPitch = Math.cos(camera.pitch), sinPitch = Math.sin(camera.pitch);
    const across = x * cosYaw - y * sinYaw;
    const depth = x * sinYaw + y * cosYaw;
    return [across, depth * cosPitch - z * sinPitch];
  }

  function rotated() {
    return camera.yaw !== 0 || camera.pitch !== 0;
  }

  function comparing() {
    return source === 'saved' && !!compareRun.value && compareRun.value !== savedRun.value && !!recordingById(compareRun.value);
  }

  function drawStars(width, height) {
    // Distant sky: it moves a little with the camera, so it never looks like bodies stuck in place.
    const shiftX = camera.x * 0.12 + camera.yaw * 40;
    const shiftY = camera.y * 0.12 + camera.pitch * 40;
    const spread = 1 + (camera.zoom - 1) * 0.06;
    context.fillStyle = '#cfd3fb';
    for (const [x, y, brightness] of stars) {
      const sx = (((x - 0.5) * spread + 0.5) * width + shiftX) % width;
      const sy = (((y - 0.5) * spread + 0.5) * height + shiftY) % height;
      context.globalAlpha = 0.05 + 0.28 * brightness ** 3;
      context.fillRect(sx < 0 ? sx + width : sx, sy < 0 ? sy + height : sy, 1, 1);
    }
    context.globalAlpha = 1;
  }

  function drawFlatGrid(rect, originX, originY, scale) {
    const interval = scale < 32 ? 2 : 1;
    const spacing = interval * scale;
    const firstX = (((originX - rect.x) % spacing) + spacing) % spacing + rect.x;
    const firstY = ((originY % spacing) + spacing) % spacing;
    context.strokeStyle = gridColor;
    context.globalAlpha = 0.16;
    context.beginPath();
    for (let x = firstX; x < rect.x + rect.width; x += spacing) {
      context.moveTo(x, 0);
      context.lineTo(x, rect.height);
    }
    for (let y = firstY; y < rect.height; y += spacing) {
      context.moveTo(rect.x, y);
      context.lineTo(rect.x + rect.width, y);
    }
    context.stroke();
    context.globalAlpha = 0.32;
    context.beginPath();
    context.moveTo(originX, 0);
    context.lineTo(originX, rect.height);
    context.moveTo(rect.x, originY);
    context.lineTo(rect.x + rect.width, originY);
    context.stroke();
    context.globalAlpha = 1;
  }

  // In 3D the X–Y plane is drawn as a tilted floor of grid lines.
  function drawTiltedGrid(originX, originY, scale) {
    const reach = 10;
    const line = (a, b) => {
      const [ax, ay] = project(...a);
      const [bx, by] = project(...b);
      context.moveTo(originX + ax * scale, originY - ay * scale);
      context.lineTo(originX + bx * scale, originY - by * scale);
    };
    context.strokeStyle = gridColor;
    context.globalAlpha = 0.14;
    context.beginPath();
    for (let value = -reach; value <= reach; value += 2) {
      line([value, -reach, 0], [value, reach, 0]);
      line([-reach, value, 0], [reach, value, 0]);
    }
    context.stroke();
    context.globalAlpha = 0.3;
    context.beginPath();
    line([-reach, 0, 0], [reach, 0, 0]);
    line([0, -reach, 0], [0, reach, 0]);
    context.stroke();
    context.globalAlpha = 1;
  }

  // Draws one frame's bodies with the given context; `strength` scales every opacity.
  function plotBodies(target, frame, originX, originY, scale, strength) {
    const size = frame.count > 4000 ? 1.3 : 1.9;
    const { xyz } = frame;
    const plotBody = index => {
      const [px, py] = project(xyz[3 * index], xyz[3 * index + 1], xyz[3 * index + 2]);
      target.fillRect(originX + px * scale, originY - py * scale, size, size);
    };
    const half = Math.floor(frame.count / 2);
    if (colourMode.value === 'speed' && frame.order) {
      target.globalAlpha = 0.85 * strength;
      frame.order.forEach((band, level) => {
        target.fillStyle = speedColors[level];
        band.forEach(plotBody);
      });
    } else {
      for (const [disk, color] of galaxyColors.entries()) {
        target.fillStyle = color;
        for (let index = disk * half; index < (disk + 1) * half; index++) {
          target.globalAlpha = (index % 5 === 0 ? 0.91 : 0.52) * strength;
          plotBody(index);
        }
      }
    }
    target.globalAlpha = 1;
  }

  // A soft glow and a small dot on each galaxy's central body (the first body of each disk).
  function plotCores(frame, originX, originY, scale) {
    const half = Math.floor(frame.count / 2);
    for (const [disk, color] of galaxyColors.entries()) {
      const index = disk * half;
      const [cx, cy] = project(frame.xyz[3 * index], frame.xyz[3 * index + 1], frame.xyz[3 * index + 2]);
      const x = originX + cx * scale;
      const y = originY - cy * scale;
      const radius = Math.max(8, 0.45 * scale);
      const glow = context.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, color + '4d');
      glow.addColorStop(0.2, color + '14');
      glow.addColorStop(1, color + '00');
      context.fillStyle = glow;
      context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
      context.fillStyle = color;
      context.globalAlpha = 0.6;
      context.beginPath();
      context.arc(x, y, 1.3, 0, 2 * Math.PI);
      context.fill();
      context.globalAlpha = 1;
    }
  }

  function meanPosition(frame) {
    let sx = 0, sy = 0, sz = 0;
    for (let index = 0; index < frame.xyz.length; index += 3) {
      sx += frame.xyz[index];
      sy += frame.xyz[index + 1];
      sz += frame.xyz[index + 2];
    }
    return project(sx / frame.count, sy / frame.count, sz / frame.count);
  }

  // Centre lock for the single view: ease the camera onto the bodies' mean position.
  function centreOn(frame, scale, dt) {
    const [mx, my] = meanPosition(frame);
    const targetX = -mx * scale, targetY = my * scale;
    const share = Math.min(1, dt / 90);
    camera.x += (targetX - camera.x) * share;
    camera.y += (targetY - camera.y) * share;
    const still = Math.abs(targetX - camera.x) <= 0.5 && Math.abs(targetY - camera.y) <= 0.5;
    if (still) {
      camera.x = targetX;
      camera.y = targetY;
    }
    return !still;
  }

  function viewLabel(view) {
    const recording = view === main ? selectedRecording() : recordingById(compareRun.value);
    if (!recording) return ['', ''];
    const name = recording.bodies.toLocaleString() + ' bodies · ' + recording.workers +
      (recording.workers === 1 ? ' worker' : ' workers');
    const end = wallFor(view).at(-1) ?? 0;
    const clock = view.done ? 'Done in ' + end.toFixed(1) + ' s' : view.clock.toFixed(1) + ' s';
    return [name, clock];
  }

  function paint(now) {
    paintRequest = null;
    const dt = lastPaint ? Math.min(250, now - lastPaint) : 16;
    lastPaint = now;
    const { width, height } = canvas.getBoundingClientRect();
    if (!context || !width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    if (layer.width !== canvas.width || layer.height !== canvas.height) {
      layer.width = canvas.width;
      layer.height = canvas.height;
      clearTrails = true;
    }
    const split = comparing();
    const rects = split
      ? [{ view: main, x: 0, width: width / 2, height }, { view: other, x: width / 2, width: width / 2, height }]
      : [{ view: main, x: 0, width, height }];
    let centring = false;

    // Trails: fade the history, then add this paint's positions only for views that are moving.
    layerContext.setTransform(1, 0, 0, 1, 0, 0);
    if (!settings.trails || clearTrails) {
      layerContext.clearRect(0, 0, layer.width, layer.height);
      clearTrails = false;
    } else {
      layerContext.globalCompositeOperation = 'destination-out';
      layerContext.fillStyle = `rgba(0, 0, 0, ${Math.min(1, 1 - Math.exp(-dt / trailMs))})`;
      layerContext.fillRect(0, 0, layer.width, layer.height);
      layerContext.globalCompositeOperation = 'source-over';
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    if (settings.stars) drawStars(width, height);
    const placed = rects.map(rect => {
      const frame = interpolated(rect.view, now) || (rect.view === main && source === 'live' ? preview : null);
      const scale = Math.min(rect.width / 11.5, height / 6.7) * camera.zoom;
      let originX, originY;
      if (split) {
        // Side by side: each half stays centred on its own run.
        const [mx, my] = frame ? meanPosition(frame) : [0, 0];
        originX = rect.x + rect.width / 2 - mx * scale;
        originY = height / 2 + my * scale;
      } else {
        if (settings.centre && frame) centring = centreOn(frame, scale, dt);
        originX = rect.x + rect.width / 2 + camera.x;
        originY = height / 2 + camera.y;
      }
      context.save();
      context.beginPath();
      context.rect(rect.x, 0, rect.width, height);
      context.clip();
      if (rotated()) drawTiltedGrid(originX, originY, scale);
      else drawFlatGrid(rect, originX, originY, scale);
      context.restore();
      if (frame && settings.trails && moving(rect.view, now)) {
        layerContext.setTransform(ratio, 0, 0, ratio, 0, 0);
        layerContext.save();
        layerContext.beginPath();
        layerContext.rect(rect.x, 0, rect.width, height);
        layerContext.clip();
        plotBodies(layerContext, frame, originX, originY, scale, trailAlpha);
        layerContext.restore();
        lastTrailFeed = now;
      }
      return { rect, frame, originX, originY, scale };
    });

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'screen';
    context.drawImage(layer, 0, 0);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const { rect, frame, originX, originY, scale } of placed) {
      if (!frame) continue;
      context.save();
      context.beginPath();
      context.rect(rect.x, 0, rect.width, height);
      context.clip();
      plotBodies(context, frame, originX, originY, scale, 1);
      plotCores(frame, originX, originY, scale);
      context.restore();
    }
    context.globalCompositeOperation = 'source-over';

    if (split) {
      context.strokeStyle = gridColor;
      context.globalAlpha = 0.6;
      context.beginPath();
      context.moveTo(width / 2, 0);
      context.lineTo(width / 2, height);
      context.stroke();
      context.globalAlpha = 1;
      for (const { rect } of placed) {
        const [name, clock] = viewLabel(rect.view);
        context.font = '600 13px system-ui, sans-serif';
        context.textBaseline = 'top';
        context.fillStyle = '#f2effb';
        context.fillText(name, rect.x + 14, 12);
        context.font = '600 16px system-ui, sans-serif';
        context.fillStyle = rect.view.done ? accent : '#f2effb';
        context.textAlign = 'right';
        context.fillText(clock, rect.x + rect.width - 14, 11);
        context.textAlign = 'left';
      }
    }

    // Keep painting while bodies move, while their trails fade, and while the camera eases.
    const busy = rects.some(rect => moving(rect.view, now)) ||
      (settings.trails && now < lastTrailFeed + 5 * trailMs) || drag || centring || pace.playing;
    if (busy) requestPaint();
  }

  function requestPaint() {
    if (!paintRequest) paintRequest = requestAnimationFrame(paint);
  }

  function recordingById(id) {
    return recordings.find(item => item.id === id) || null;
  }

  function selectedRecording() {
    return recordingById(savedRun.value);
  }

  function sourceKey(view = main) {
    if (view === other) return 'saved:' + compareRun.value;
    return source === 'saved' ? 'saved:' + savedRun.value : current?.runId;
  }

  // Seconds from the first saved frame to each frame, in step order. Older recordings without
  // write times get an even pace from their measured time per step.
  function wallFor(view) {
    const recording = view === other ? recordingById(compareRun.value) : source === 'saved' ? selectedRecording() : null;
    const info = recording || current;
    if (!info) return [];
    if (info.wall?.length) return info.wall;
    const every = info.saveEvery ?? 5;
    const last = recording ? recording.lastStep : info.frame?.step ?? 0;
    const seconds = (info.rate?.msPerStep ?? 100) / 1000;
    return Array.from({ length: Math.floor(last / every) + 1 }, (_, index) => index * every * seconds);
  }

  function saveEvery(view = main) {
    const recording = view === other ? recordingById(compareRun.value) : source === 'saved' ? selectedRecording() : null;
    return recording?.saveEvery ?? current?.saveEvery ?? 5;
  }

  function updateFrameText() {
    const frame = main.motion.to;
    const recording = source === 'saved' ? selectedRecording() : null;
    const live = frame && (source === 'saved' ? !!recording : current?.runId > 0) && frame.runId === sourceKey();
    const frameStep = live ? frame.step : 0;
    const steps = recording?.steps ?? current?.steps ?? 800;
    const bodyCount = recording?.bodies ?? current?.bodies ?? 0;
    setText(step, frameStep + ' / ' + steps);
    progress.max = steps;
    progress.value = frameStep;
    setText(simulatedTime, (live ? frame.time : 0).toFixed(2));
    setText(hudStep, replay.active ? 'Replay · step ' + frameStep : 'Step ' + frameStep);
    if (replay.active && replayPace.value === 'even') {
      scrub.value = frameStep;
      setText(timelineStep, frameStep + ' / ' + scrub.max);
    }
    const label = live
      ? frame.count.toLocaleString() + ' of ' + bodyCount.toLocaleString() + ' bodies shown'
      : preview && source === 'live' ? 'Initial conditions preview' : '';
    setText(plotCount, label);
    plotCount.hidden = !label;
    const message = source === 'saved' ? (recording ? '' : 'Choose a saved run to replay it.')
      : !live && current?.phase === 'running' ? 'Computing first frame…'
      : !live && !preview && current?.phase === 'ready' ? 'Start a run to see the collision here.' : '';
    setText(plotMessage, message);
    plotMessage.hidden = !message;
  }

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined) return '—';
    if (seconds < 60) return seconds.toFixed(seconds < 10 ? 1 : 0) + ' s';
    return Math.floor(seconds / 60) + ' min ' + String(Math.round(seconds % 60)).padStart(2, '0') + ' s';
  }

  function formatRate(perSecond) {
    const units = [[1e9, ' billion'], [1e6, ' million'], [1e3, ' thousand']];
    const [size, name] = units.find(([limit]) => perSecond >= limit) || [1, ''];
    return (perSecond / size).toFixed(perSecond / size < 10 ? 2 : 1) + name;
  }

  function formatMs(ms) {
    return ms < 1000 ? ms.toFixed(1) + ' ms' : (ms / 1000).toFixed(2) + ' s';
  }

  function drawSpark(history, finished) {
    if (!history?.length) {
      spark.replaceChildren();
      setText(sparkRange, '');
      setText(sparkEnd, 'now');
      return;
    }
    const top = Math.max(...history) * 1.15;
    const y = value => (44 - value / top * 40).toFixed(1);
    const gap = history.length > 1 ? 200 / (history.length - 1) : 0;
    const points = history.map((value, index) => `${(index * gap).toFixed(1)},${y(value)}`);
    const average = history.reduce((sum, value) => sum + value, 0) / history.length;
    const avg = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    avg.setAttribute('x1', '0');
    avg.setAttribute('x2', '200');
    avg.setAttribute('y1', y(average));
    avg.setAttribute('y2', y(average));
    avg.setAttribute('class', 'spark-avg');
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line.setAttribute('points', points.join(' '));
    line.setAttribute('class', 'spark-line');
    spark.replaceChildren(avg, line);
    setText(sparkRange, 'fastest ' + formatMs(Math.min(...history)) + ' · slowest ' + formatMs(Math.max(...history)));
    setText(sparkEnd, finished ? 'end' : 'now');
  }

  function renderRate(state) {
    const recording = source === 'saved' ? selectedRecording() : null;
    if (source === 'saved') {
      state = { rate: recording?.rate || null, phase: 'saved', workers: recording?.workers };
      setText(rateNote, recording ? 'Recorded on ' + recording.cpu + ', ' + recording.date + '. Replaying it computes nothing.'
        : 'Saved runs replay their recorded speed.');
      setText(elapsed, recording ? recording.elapsed.toFixed(2) + ' s' : '—');
    } else {
      setText(rateNote, 'Measured from when each snapshot is written. It only observes the run.');
    }
    const rate = state.rate;
    setText(rateMs, rate ? formatMs(rate.msPerStep) : '—');
    setText(rateSteps, rate ? rate.stepsPerSecond.toFixed(rate.stepsPerSecond < 10 ? 2 : 1) : '—');
    setText(rateInteractions, rate ? formatRate(rate.interactionsPerSecond) : '—');
    setText(rateRemaining, state.phase === 'running' && rate ? formatDuration(rate.remainingSeconds) : '—');
    setText(hudRate, rate ? (source === 'saved' ? 'Recorded ' : '') + rate.stepsPerSecond.toFixed(rate.stepsPerSecond < 10 ? 2 : 1) + ' steps/s · ' +
      state.workers + (state.workers === 1 ? ' worker' : ' workers') : '');
    drawSpark(rate?.history, state.phase !== 'running');
  }

  function updateRunHint() {
    setText(runHint, Number(bodies.value) >= 50000
      ? 'Updates every five steps. Large runs take longer.'
      : 'The plot updates every five steps.');
  }

  async function fetchFrame(wanted, duration = null, view = main) {
    const key = sourceKey(view);
    const recording = view === other ? compareRun.value : source === 'saved' ? savedRun.value : null;
    view.fetching = key + ':' + wanted;
    try {
      const result = await read('/frame?step=' + wanted + (recording ? '&recording=' + encodeURIComponent(recording) : ''));
      if (key === sourceKey(view) && (recording ? result.recording === recording : result.runId === current?.runId)) {
        showFrame(view, toFrame(result.frame, key), duration);
      }
    } catch {
      // A frame that is not ready yet is requested again on the next poll.
    } finally {
      view.fetching = null;
    }
  }

  // Even-frames replay: walk through the saved snapshots at a fixed number of frames per second.
  function replayInterval() {
    return 1000 / (replayFramesPerSecond * Number(playSpeed.value));
  }

  async function replayTo(wanted, duration) {
    replay.active = true;
    replay.step = wanted;
    if (main.fetching) {
      replay.wanted = wanted;
      return;
    }
    await fetchFrame(wanted, duration);
    if (replay.wanted !== null) {
      const next = replay.wanted;
      replay.wanted = null;
      replayTo(next, duration);
    }
  }

  function stopReplay() {
    clearTimeout(replay.timer);
    replay.playing = false;
    stopPace();
    setText(play, 'Replay');
  }

  function playReplay() {
    if (!replay.playing) return;
    const last = Number(scrub.max);
    const started = performance.now();
    replayTo(replay.step, replayInterval()).then(() => {
      if (!replay.playing) return;
      if (replay.step >= last) {
        stopReplay();
        return;
      }
      replay.step = Math.min(last, replay.step + saveEvery());
      replay.timer = setTimeout(playReplay, Math.max(0, replayInterval() - (performance.now() - started)));
    });
  }

  // "As computed" replay: each view shows the frame that had been written by recorded time t.
  function paceViews() {
    return comparing() ? [main, other] : [main];
  }

  function paceEnd() {
    return Math.max(0, ...paceViews().map(view => wallFor(view).at(-1) ?? 0));
  }

  function paceShow(t) {
    const speed = Number(playSpeed.value);
    for (const view of paceViews()) {
      const wall = wallFor(view);
      if (!wall.length) continue;
      let index = 0;
      while (index + 1 < wall.length && wall[index + 1] <= t) index++;
      view.clock = Math.min(t, wall.at(-1));
      view.done = t >= wall.at(-1);
      const wanted = index * saveEvery(view);
      const glide = index + 1 < wall.length ? (wall[index + 1] - wall[index]) * 1000 / speed : 120;
      if (view.motion.to?.step !== wanted && !view.fetching) fetchFrame(wanted, glide, view);
    }
    scrub.value = Math.round(t * 1000);
    setText(timelineStep, t.toFixed(1) + ' s / ' + paceEnd().toFixed(1) + ' s');
    requestPaint();
  }

  function paceTime() {
    return pace.base + (performance.now() - pace.startedAt) / 1000 * Number(playSpeed.value);
  }

  function paceTick() {
    if (!pace.playing) return;
    const t = Math.min(paceTime(), paceEnd());
    paceShow(t);
    if (t >= paceEnd()) {
      stopReplay();
      return;
    }
    pace.timer = setTimeout(paceTick, 40);
  }

  function stopPace() {
    if (pace.playing) pace.base = Math.min(paceTime(), paceEnd());
    clearTimeout(pace.timer);
    pace.playing = false;
  }

  function startPace() {
    if (pace.base >= paceEnd()) pace.base = 0;
    pace.startedAt = performance.now();
    pace.playing = true;
    replay.active = true;
    setText(play, 'Pause');
    paceTick();
  }

  function configureTimeline() {
    if (replayPace.value === 'computed') {
      scrub.min = 0;
      scrub.step = 10;
      scrub.max = Math.round(paceEnd() * 1000);
      scrub.value = Math.round(pace.base * 1000);
      setText(timelineStep, pace.base.toFixed(1) + ' s / ' + paceEnd().toFixed(1) + ' s');
    } else {
      scrub.step = 5;
    }
  }

  function renderTimeline(state) {
    if (source === 'saved') {
      const recording = selectedRecording();
      timeline.hidden = !recording;
      if (recording && replayPace.value === 'even') scrub.max = recording.lastStep;
      return;
    }
    const available = state.phase !== 'running' && state.runId > 0 && (state.frame?.step ?? 0) > 0;
    timeline.hidden = !available;
    if (!available) {
      stopReplay();
      replay.active = false;
      return;
    }
    if (replayPace.value === 'even') scrub.max = state.frame.step;
    if (!replay.active && replayPace.value === 'even') {
      scrub.value = state.frame.step;
      setText(timelineStep, state.frame.step + ' / ' + state.frame.step);
    }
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
    if (previous && previous.runId !== state.runId && source === 'live') {
      resetMotion();
      replay.active = false;
    }
    if (!previous && !state.liveAvailable && source === 'live') {
      // No simulator on this machine: open on the saved runs instead.
      sourceSwitch.querySelector('input[value="saved"]').checked = true;
      selectSource();
    }
    setText(phase, statusLabels[state.phase]);
    phase.dataset.phase = state.phase;
    const running = state.phase === 'running';
    start.disabled = running || pending || state.benchmarkRunning || !state.liveAvailable;
    stop.disabled = !running || pending;
    bodies.disabled = workers.disabled = running || pending;
    if (running || (state.runId !== previous?.runId && state.workers)) {
      bodies.value = state.bodies;
      workers.value = state.workers;
    }
    updateRunHint();
    if (!state.liveAvailable) setText(runHint, 'Build the native preset to simulate live. Saved runs still play.');
    blocked.hidden = !state.benchmarkRunning;
    saveRun.hidden = running || state.runId === 0 || !state.frame || state.frame.step === 0 || savedRunIds.has(state.runId);
    if (source === 'live') setText(elapsed, state.elapsed.toFixed(2) + ' s');
    showError(state.error);
    renderRate(state);
    renderTimeline(state);
    const latest = state.frame?.step;
    const have = main.motion.to;
    if (source === 'live' && !replay.active && latest !== undefined && !main.fetching &&
        (!have || have.runId !== state.runId || have.step !== latest)) {
      fetchFrame(latest);
    }
    updateFrameText();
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
    if (document.body?.dataset.closed) return;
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
    setTimeout(poll, running ? (current.bodies < 50000 ? 120 : 400) : 750);
  }

  function updateCamera(userMoved = false) {
    zoomLevel.value = Math.round(camera.zoom * 100) + '%';
    zoomIn.disabled = camera.zoom >= maxZoom;
    zoomOut.disabled = camera.zoom <= minZoom;
    resetView.disabled = camera.zoom === 1 && settings.centre && !rotated();
    setText(projectionLabel, rotated() ? '3D view' : 'X–Y projection');
    if (userMoved) clearTrails = true;
    requestPaint();
  }

  // Zoom about a point given relative to the canvas centre (the centre itself by default).
  function changeZoom(factor, anchorX = 0, anchorY = 0) {
    const zoom = Math.max(minZoom, Math.min(maxZoom, camera.zoom * factor));
    const change = zoom / camera.zoom;
    camera.x = anchorX - (anchorX - camera.x) * change;
    camera.y = anchorY - (anchorY - camera.y) * change;
    camera.zoom = zoom;
    updateCamera(true);
  }

  function setToggle(name, value) {
    settings[name] = value;
    toggles[name].setAttribute('aria-pressed', String(value));
    if (name === 'trails') clearTrails = true;
    updateCamera();
  }

  function pan(x, y) {
    if (comparing()) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    if (settings.centre) setToggle('centre', false);
    camera.x = Math.max(-2 * width, Math.min(2 * width, camera.x + x));
    camera.y = Math.max(-2 * height, Math.min(2 * height, camera.y + y));
    updateCamera(true);
  }

  function orbit(x, y) {
    camera.yaw = (camera.yaw + x * 0.008) % (2 * Math.PI);
    camera.pitch = Math.max(-1.5, Math.min(1.5, camera.pitch + y * 0.008));
    updateCamera(true);
  }

  function reset() {
    Object.assign(camera, { zoom: 1, yaw: 0, pitch: 0 });
    setToggle('centre', true);
    updateCamera(true);
  }

  function resetView_(view) {
    view.motion.from = view.motion.to = null;
    view.speedMax = 0;
    view.lastArrival = 0;
    view.clock = 0;
    view.done = false;
  }

  function resetMotion() {
    stopReplay();
    pace.base = 0;
    resetView_(main);
    resetView_(other);
    clearTrails = true;
  }

  function recordingLabel(item) {
    const speed = item.rate ? ' · ' + item.rate.msPerStep.toFixed(1) + ' ms/step' : '';
    return item.bodies.toLocaleString() + ' bodies · ' + item.workers + (item.workers === 1 ? ' worker' : ' workers') +
      speed + ' · ' + item.date + (item.complete ? '' : ' (stopped early)');
  }

  function updateCompareOptions() {
    const chosen = compareRun.value;
    const others = recordings.filter(item => item.id !== savedRun.value);
    setOptions(compareRun, ['', ...others.map(item => item.id)], null,
      id => id ? recordingLabel(recordingById(id)) : 'Nothing');
    compareRun.value = others.some(item => item.id === chosen) ? chosen : '';
    compareRun.disabled = !others.length;
  }

  function updateSavedHint() {
    if (!recordings.length) {
      setText(savedHint, 'No saved runs yet. Finish a live run and press Save this run.');
      return;
    }
    const left = selectedRecording(), right = recordingById(compareRun.value);
    if (comparing() && left?.rate && right?.rate) {
      const ratio = left.rate.msPerStep / right.rate.msPerStep;
      setText(savedHint, ratio >= 1
        ? 'The right run computed each step ' + ratio.toFixed(1) + '× faster than the left. Press Replay to watch both at the pace they were computed.'
        : 'The left run computed each step ' + (1 / ratio).toFixed(1) + '× faster than the right. Press Replay to watch both at the pace they were computed.');
    } else {
      setText(savedHint, 'Replays saved frames only; nothing is computed. Saved in bench/recordings.');
    }
  }

  function showRecordings(list, selected = savedRun.value) {
    recordings = list;
    setOptions(savedRun, list.map(item => item.id), null, id => recordingLabel(recordingById(id)));
    // Keep the current choice if it still exists; otherwise the newest run (listed first).
    const choice = list.some(item => item.id === selected) ? selected : list[0]?.id ?? '';
    savedRun.value = choice;
    savedRun.disabled = !list.length;
    updateCompareOptions();
    updateSavedHint();
    if (source === 'saved' && choice !== selected) selectSaved();
  }

  function applyComparePace() {
    // Comparing only makes sense at the pace each run was computed, on one shared clock.
    if (comparing()) replayPace.value = 'computed';
    replayPace.disabled = comparing();
    configureTimeline();
  }

  function selectSaved() {
    resetMotion();
    updateCompareOptions();
    applyComparePace();
    updateSavedHint();
    replay.active = true;
    replay.step = 0;
    if (current) render(current);
    if (selectedRecording()) fetchFrame(0, 0);
    if (comparing()) fetchFrame(0, 0, other);
    updateFrameText();
    requestPaint();
  }

  function selectSource() {
    source = sourceSwitch.querySelector('input:checked').value;
    liveControls.hidden = source !== 'live';
    savedControls.hidden = source !== 'saved';
    resetMotion();
    replay.active = source === 'saved';
    replay.step = 0;
    if (source === 'saved') selectSaved();
    else {
      applyComparePace();
      if (current) render(current);
    }
    updateFrameText();
    requestPaint();
  }

  async function saveCurrentRun() {
    const runId = current?.runId;
    saveRun.disabled = true;
    setText(saveHint, 'Saving…');
    saveHint.hidden = false;
    try {
      const result = await read('/recordings/save', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      savedRunIds.add(runId);
      showRecordings(result.recordings);
      setText(saveHint, 'Saved. Find it under Saved runs.');
      saveRun.hidden = true;
    } catch (failure) {
      setText(saveHint, failure.message);
    } finally {
      saveRun.disabled = false;
    }
  }

  function togglePresent() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else figure.requestFullscreen?.().catch(() => {});
  }

  start.addEventListener('click', () => act('/start', {
    workers: Number(workers.value), bodies: Number(bodies.value)
  }));
  stop.addEventListener('click', () => act('/stop', {}));
  saveRun.addEventListener('click', saveCurrentRun);
  const shutdown = find('shutdown');
  shutdown.addEventListener('click', async () => {
    const running = current?.phase === 'running';
    if (!confirm(running ? 'A simulation is running. Stop it and shut down the viewer?' : 'Shut down the GalaxySim viewer?')) return;
    shutdown.disabled = true;
    try {
      await read('/shutdown', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch {
      // The server may close before answering; the page shows the same screen either way.
    }
    document.body.dataset.closed = 'true';
    const screen = document.createElement('main');
    screen.className = 'site-frame closed-screen';
    const title = document.createElement('h1');
    title.textContent = 'GalaxySim viewer closed';
    const note = document.createElement('p');
    note.append('Any run in progress was stopped. You can close this tab, or start again with ');
    const command = document.createElement('code');
    command.textContent = './galaxysim';
    note.append(command, '.');
    screen.append(title, note);
    document.body.replaceChildren(screen);
  });
  sourceSwitch.addEventListener('change', selectSource);
  savedRun.addEventListener('change', selectSaved);
  compareRun.addEventListener('change', selectSaved);
  bodies.addEventListener('change', updateRunHint);
  zoomIn.addEventListener('click', () => changeZoom(1.25));
  zoomOut.addEventListener('click', () => changeZoom(1 / 1.25));
  resetView.addEventListener('click', reset);
  present.addEventListener('click', togglePresent);
  document.addEventListener('fullscreenchange', () => {
    setText(present, document.fullscreenElement ? 'Exit full screen' : 'Full screen');
    clearTrails = true;
    requestPaint();
  });
  for (const [name, button] of Object.entries(toggles)) {
    button.addEventListener('click', () => setToggle(name, !settings[name]));
  }
  colourMode.addEventListener('change', () => {
    speedScale.hidden = colourMode.value !== 'speed';
    clearTrails = true;
    requestPaint();
  });
  replayPace.addEventListener('change', () => {
    stopReplay();
    pace.base = 0;
    configureTimeline();
    if (replayPace.value === 'even') renderTimeline(current || {});
  });
  playSpeed.addEventListener('change', () => {
    if (!pace.playing) return;
    stopPace();
    startPace();
  });
  play.addEventListener('click', () => {
    if (replay.playing || pace.playing) {
      stopReplay();
      return;
    }
    if (replayPace.value === 'computed') {
      configureTimeline();
      startPace();
      return;
    }
    if (replay.step >= Number(scrub.max) || !replay.active) replay.step = 0;
    replay.playing = true;
    setText(play, 'Pause');
    playReplay();
  });
  scrub.addEventListener('input', () => {
    stopReplay();
    if (replayPace.value === 'computed') {
      pace.base = Number(scrub.value) / 1000;
      replay.active = true;
      paceShow(pace.base);
    } else {
      replayTo(Number(scrub.value), 120);
    }
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, rotate: settings.orbit || event.shiftKey };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (drag.rotate) orbit(dx, dy);
    else pan(dx, dy);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const box = canvas.getBoundingClientRect();
    // With the centre lock on (or two runs side by side), zoom keeps the collision in the middle.
    if (settings.centre || comparing()) changeZoom(Math.exp(-event.deltaY * 0.0015));
    else changeZoom(Math.exp(-event.deltaY * 0.0015),
      event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2);
  }, { passive: false });
  const directions = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };
  canvas.addEventListener('keydown', event => {
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    pan(...directions[event.key]);
  });
  document.addEventListener('keydown', event => {
    if (panel.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('select, input, textarea, button')) return;
    const key = event.key.toLowerCase();
    if (key === ' ') {
      event.preventDefault();
      if (!start.disabled) start.click();
      else if (!stop.disabled) stop.click();
    } else if (key === 'r') reset();
    else if (key === 'f') togglePresent();
    else if (key === 't') setToggle('trails', !settings.trails);
    else if (key === 'o') setToggle('orbit', !settings.orbit);
    else if (key === 'c') setToggle('centre', !settings.centre);
  });
  new ResizeObserver(() => { clearTrails = true; requestPaint(); }).observe(canvas);
  updateCamera();
  read('/preview').then(({ frame }) => {
    if (frame) preview = toFrame(frame, 0);
    preview && (preview.order = speedOrder(main, preview));
    updateFrameText();
    requestPaint();
  }).catch(() => {});
  read('/recordings').then(({ recordings: list }) => showRecordings(list)).catch(() => showRecordings([]));
  poll();
})();
