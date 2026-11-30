(() => {
  const find = id => document.getElementById(id);
  const simulation = find('simulation-panel');
  const panel = find('benchmark-panel');
  const simulationNav = find('simulation-nav');
  const benchmarkNav = find('benchmark-nav');
  const source = find('benchmark-source');
  const recordedPanel = find('recorded-panel');
  const recordedView = find('recorded-view');
  const recordedBodies = find('recorded-bodies');
  const recordedKernel = find('recorded-kernel');
  const recordedBasis = find('recorded-basis');
  const recordedNote = find('recorded-note');
  const localPanel = find('local-panel');
  const localBodies = find('local-bodies');
  const localNote = find('local-note');
  const localResultNote = find('local-result-note');
  const start = find('benchmark-start');
  const stop = find('benchmark-stop');
  const phase = find('benchmark-phase');
  const progress = find('benchmark-progress');
  const results = find('benchmark-results');
  const table = find('benchmark-table');
  const tableHead = find('benchmark-head');
  const tableRows = find('benchmark-rows');
  const chart = find('benchmark-chart');
  const plot = find('benchmark-plot');
  const legend = find('benchmark-legend');
  const empty = find('benchmark-empty');
  const summary = find('benchmark-summary');
  const baselineNote = find('benchmark-baseline');
  const error = find('benchmark-error');
  const raceButton = find('race-start');
  const race = find('benchmark-race');
  const raceTitle = find('race-title');
  const raceClock = find('race-clock');
  const raceLanes = find('race-lanes');
  const raceNote = find('race-note');
  const RACE_MS = 8000;
  let raceFrame = null;
  // The same split as tools/campaign_data.py: speedup is measured against the fastest of these.
  const SEQUENTIAL = ['seq', 'seq_n3', 'seq_simd'];
  const ALL = '__all__';
  const SVG = 'http://www.w3.org/2000/svg';
  let recorded = null;
  let local = null;
  let loadingRecorded = false;
  let polling = false;
  let pending = false;
  let revision = 0;
  let shownView = '';

  function showError(message) {
    setStatus(error, message || '');
    error.hidden = !message;
  }

  function setStatus(element, message) {
    if (element.textContent !== message) element.textContent = message;
  }

  function formatTime(seconds) {
    return seconds.toFixed(seconds < 0.1 ? 4 : 3) + ' s';
  }

  function workerLabel(count) {
    return count + (count === 1 ? ' worker' : ' workers');
  }

  // Physical cores come from the recorded CPU name ("... 6-Core Processor"); unknown otherwise.
  function physicalCores() {
    const match = /(\d+)-Core/i.exec(recorded?.cpu || '');
    return match ? Number(match[1]) : null;
  }

  function recordedAt(bodies) {
    return (recorded?.rows || []).filter(row => row.bodies === bodies);
  }

  function bestSequential(rows) {
    return rows.filter(row => SEQUENTIAL.includes(row.kernel) && row.workers === 1)
      .reduce((best, row) => !best || row.seconds < best.seconds ? row : best, null);
  }

  function heading(labels) {
    const row = document.createElement('tr');
    for (const label of labels) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      row.append(cell);
    }
    tableHead.replaceChildren(row);
  }

  function timingCell(row, seconds, slowest) {
    const layout = document.createElement('div');
    layout.className = 'timing';
    const time = document.createElement('span');
    time.textContent = formatTime(seconds);
    const track = document.createElement('span');
    track.className = 'timing-track';
    track.setAttribute('aria-hidden', 'true');
    const bar = document.createElement('span');
    bar.className = 'timing-bar';
    bar.style.width = 100 * seconds / slowest + '%';
    track.append(bar);
    layout.append(time, track);
    row.insertCell().append(layout);
  }

  function rowHeader(row, text, tag) {
    const cell = document.createElement('th');
    cell.scope = 'row';
    cell.textContent = text;
    if (tag) {
      const badge = document.createElement('span');
      badge.className = 'tag';
      badge.textContent = tag;
      badge.title = 'More workers than physical cores: two hardware threads share each core.';
      cell.append(' ', badge);
    }
    row.append(cell);
  }

  function svg(name, attributes, parent) {
    const element = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    parent?.append(element);
    return element;
  }

  function niceStep(range) {
    const raw = range / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map(factor => factor * power).find(step => step >= raw);
  }

  // series: [{ label, colour index, dashed, points: [{ workers, speedup, title }] }]
  function drawChart(series, { physical = null, labels = false, description }) {
    const workers = [...new Set(series.flatMap(line => line.points.map(point => point.workers)))]
      .sort((a, b) => a - b);
    const lines = series.filter(line => line.points.length);
    if (workers.length < 2 || !lines.some(line => line.points.length > 1)) {
      chart.hidden = true;
      return;
    }
    const width = 640, height = 300;
    const left = 46, right = 18, top = 16, bottom = 40;
    const maxWorkers = workers.at(-1);
    const highest = Math.max(1, ...lines.flatMap(line => line.points.map(point => point.speedup)));
    const step = niceStep(highest * 1.12);
    const yMax = Math.ceil(highest * 1.12 / step) * step;
    const x = count => left + (count - workers[0]) / (maxWorkers - workers[0]) * (width - left - right);
    const y = value => height - bottom - value / yMax * (height - top - bottom);

    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': description });
    for (let value = 0; value <= yMax + 1e-9; value += step) {
      svg('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), class: 'chart-grid' }, root);
      svg('text', { x: left - 8, y: y(value) + 4, class: 'chart-tick', 'text-anchor': 'end' }, root)
        .textContent = Number(value.toFixed(2)) + '×';
    }
    for (const count of workers) {
      svg('text', { x: x(count), y: height - bottom + 18, class: 'chart-tick', 'text-anchor': 'middle' }, root)
        .textContent = count;
    }
    svg('text', { x: (left + width - right) / 2, y: height - 4, class: 'chart-axis', 'text-anchor': 'middle' }, root)
      .textContent = 'CPU workers';
    if (physical && physical > workers[0] && physical < maxWorkers) {
      svg('line', { x1: x(physical), x2: x(physical), y1: top, y2: height - bottom, class: 'chart-cores' }, root);
      svg('text', { x: x(physical) + 5, y: top + 10, class: 'chart-tick' }, root)
        .textContent = physical + ' physical cores';
    }
    // Ideal scaling: speedup equal to the worker count, clipped to the plotted range.
    const idealEnd = Math.min(maxWorkers, yMax);
    if (idealEnd > workers[0]) {
      svg('line', { x1: x(workers[0]), y1: y(workers[0]), x2: x(idealEnd), y2: y(idealEnd),
        class: 'chart-ideal' }, root);
    }
    for (const line of lines) {
      const group = svg('g', { class: `series series-${line.colour}${line.dashed ? ' dashed' : ''}` }, root);
      svg('polyline', {
        points: line.points.map(point => `${x(point.workers)},${y(point.speedup)}`).join(' '),
        class: 'series-line'
      }, group);
      for (const point of line.points) {
        const dot = svg('circle', { cx: x(point.workers), cy: y(point.speedup), r: 4, class: 'series-dot' }, group);
        svg('title', {}, dot).textContent = point.title;
        if (labels) {
          svg('text', { x: x(point.workers), y: y(point.speedup) - 10, class: 'chart-label',
            'text-anchor': 'middle' }, group).textContent = point.speedup.toFixed(2) + '×';
        }
      }
    }
    plot.replaceChildren(root);

    const keys = lines.map(line => {
      const key = document.createElement('span');
      key.className = `key series-${line.colour}${line.dashed ? ' dashed' : ''}`;
      key.textContent = line.label;
      return key;
    });
    const ideal = document.createElement('span');
    ideal.className = 'key ideal';
    ideal.textContent = 'Ideal (speedup = workers)';
    legend.replaceChildren(...keys, ideal);
    chart.hidden = false;
  }

  function show(view) {
    const key = JSON.stringify(view.key);
    results.hidden = baselineNote.hidden = summary.hidden = false;
    empty.hidden = true;
    if (key === shownView) return false;
    shownView = key;
    table.dataset.view = view.kind;
    setStatus(summary, view.summary);
    setStatus(baselineNote, view.note);
    return true;
  }

  function showNothing(message) {
    shownView = '';
    results.hidden = baselineNote.hidden = summary.hidden = chart.hidden = true;
    empty.hidden = false;
    if (message) setStatus(empty, message);
  }

  // One kernel by worker count. baseline: { seconds, label }. overlay: an optional dashed series.
  function renderScaling(kernel, rows, baseline, { physical = null, overlay = null, note = '' }) {
    if (!rows.length) {
      showNothing();
      return;
    }
    const fastest = rows.reduce((best, row) => row.seconds < best.seconds ? row : best);
    const speedupOf = row => baseline ? baseline.seconds / row.seconds : null;
    const best = speedupOf(fastest);
    const changed = show({
      kind: 'scaling',
      key: ['scaling', kernel, rows, baseline, overlay, note],
      summary: 'Lowest median was ' + formatTime(fastest.seconds) + ' per step with ' +
        workerLabel(fastest.workers) + (best ? ', ' + best.toFixed(2) + '× the baseline.' : '.'),
      note: (baseline
        ? 'Speedup is against ' + baseline.label + '. Efficiency is speedup divided by worker count.'
        : 'Speedup and efficiency require a baseline timing for this kernel and body count.') +
        (note ? ' ' + note : '')
    });
    if (!changed) return;

    heading(['Workers', 'Time per step', 'Speedup', 'Efficiency']);
    const slowest = Math.max(...rows.map(row => row.seconds));
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const element = document.createElement('tr');
      element.toggleAttribute('data-fastest', row === fastest);
      rowHeader(element, row.workers, physical && row.workers > physical ? 'SMT' : '');
      timingCell(element, row.seconds, slowest);
      const speedup = speedupOf(row);
      element.insertCell().textContent = speedup === null ? '—' : speedup.toFixed(2) + '×';
      element.insertCell().textContent = speedup === null ? '—' : (100 * speedup / row.workers).toFixed(1) + '%';
      fragment.append(element);
    }
    tableRows.replaceChildren(fragment);

    const series = baseline ? [{
      label: kernel, colour: 0,
      points: rows.map(row => ({
        workers: row.workers, speedup: speedupOf(row),
        title: `${kernel}, ${workerLabel(row.workers)}: ${formatTime(row.seconds)}, ${speedupOf(row).toFixed(2)}×`
      }))
    }] : [];
    if (overlay) series.push(overlay);
    drawChart(series, { physical, labels: true, description: 'Speedup of ' + kernel + ' by worker count' });
  }

  function renderAllKernels(bodies, basis) {
    const rows = recordedAt(bodies);
    const reference = bestSequential(rows);
    const kernels = recorded.kernels.filter(kernel => !SEQUENTIAL.includes(kernel) &&
      rows.some(row => row.kernel === kernel));
    const workers = [...new Set(rows.filter(row => kernels.includes(row.kernel)).map(row => row.workers))]
      .sort((a, b) => a - b);
    const baselineOf = kernel => basis === 'best'
      ? reference?.seconds
      : rows.find(row => row.kernel === kernel && row.workers === 1)?.seconds;
    const parallel = rows.filter(row => kernels.includes(row.kernel));
    if (!parallel.length) {
      showNothing('No parallel timings at this body count.');
      return;
    }
    const fastest = parallel.reduce((best, row) => row.seconds < best.seconds ? row : best);
    const fastestBase = baselineOf(fastest.kernel);
    const changed = show({
      kind: 'matrix',
      key: ['all', bodies, basis],
      summary: 'Fastest: ' + fastest.kernel + ' with ' + workerLabel(fastest.workers) + ', ' +
        formatTime(fastest.seconds) + ' per step' +
        (fastestBase ? ' (' + (fastestBase / fastest.seconds).toFixed(2) + '×).' : '.'),
      note: basis === 'best' && reference
        ? 'Cells show speedup against the best sequential kernel, ' + reference.kernel + ' at ' +
          formatTime(reference.seconds) + ' per step.'
        : 'Cells show speedup against the same kernel on one worker; blank where it was not measured.'
    });
    if (!changed) return;

    heading(['Kernel', ...workers.map(workerLabel)]);
    const physical = physicalCores();
    const fragment = document.createDocumentFragment();
    for (const kernel of kernels) {
      const element = document.createElement('tr');
      rowHeader(element, kernel);
      const base = baselineOf(kernel);
      for (const count of workers) {
        const row = rows.find(item => item.kernel === kernel && item.workers === count);
        element.insertCell().textContent = row && base ? (base / row.seconds).toFixed(2) + '×' : '—';
      }
      element.toggleAttribute('data-fastest', kernel === fastest.kernel);
      fragment.append(element);
    }
    tableRows.replaceChildren(fragment);

    drawChart(kernels.map((kernel, index) => {
      const base = baselineOf(kernel);
      return {
        label: kernel, colour: index,
        points: base ? rows.filter(row => row.kernel === kernel).map(row => ({
          workers: row.workers, speedup: base / row.seconds,
          title: `${kernel}, ${workerLabel(row.workers)}: ${formatTime(row.seconds)}, ${(base / row.seconds).toFixed(2)}×`
        })) : []
      };
    }), { physical, description: 'Speedup of every parallel kernel by worker count' });
  }

  // Every kernel at one size: sequential kernels on one worker, parallel ones on the most workers.
  function ladderAt(bodies) {
    const rows = recordedAt(bodies);
    const reference = bestSequential(rows);
    const plain = rows.find(row => row.kernel === 'seq' && row.workers === 1);
    const most = Math.max(...rows.filter(row => !SEQUENTIAL.includes(row.kernel)).map(row => row.workers));
    const ladder = (recorded?.kernels || []).map(kernel => rows.find(row => row.kernel === kernel &&
      row.workers === (SEQUENTIAL.includes(kernel) ? 1 : most))).filter(Boolean);
    return { ladder, reference, plain, most };
  }

  // The race replays one recorded step of every kernel, scaled so the slowest lasts RACE_MS.
  function stopRace() {
    if (raceFrame) cancelAnimationFrame(raceFrame);
    raceFrame = null;
    race.hidden = true;
    raceButton.textContent = 'Race one step';
  }

  function startRace() {
    stopRace();
    const bodies = Number(recordedBodies.value);
    const { ladder, reference } = ladderAt(bodies);
    if (!ladder.length || !reference) return;
    const slowest = Math.max(...ladder.map(row => row.seconds));
    const lanes = ladder.map(row => {
      const lane = document.createElement('li');
      lane.className = 'lane';
      const name = document.createElement('span');
      name.className = 'lane-name';
      name.textContent = row.kernel + (row.workers > 1 ? ' · ' + row.workers : '');
      const track = document.createElement('span');
      track.className = 'lane-track';
      track.setAttribute('aria-hidden', 'true');
      const bar = document.createElement('span');
      bar.className = 'lane-bar';
      track.append(bar);
      const result = document.createElement('span');
      result.className = 'lane-result';
      lane.append(name, track, result);
      return { row, lane, bar, result, done: false };
    });
    raceLanes.replaceChildren(...lanes.map(entry => entry.lane));
    setStatus(raceTitle, 'One step of every kernel at ' + bodies.toLocaleString() + ' bodies');
    setStatus(raceNote, 'Replayed from the recorded medians, ' + (RACE_MS / 1000) + ' s for the slowest (' +
      formatTime(slowest) + '). Numbers after each kernel are its worker count; speedup is against ' +
      reference.kernel + '.');
    race.hidden = false;
    raceButton.textContent = 'Restart race';

    const reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const begun = performance.now();
    let place = 0;
    const tick = now => {
      const elapsed = reduced ? RACE_MS : Math.min(RACE_MS, now - begun);
      const recordedTime = elapsed / RACE_MS * slowest;
      setStatus(raceClock, recordedTime.toFixed(2) + ' s of recorded time');
      for (const entry of lanes) {
        entry.bar.style.width = 100 * Math.min(1, recordedTime / entry.row.seconds) + '%';
      }
      // Kernels that cross the line in the same frame are placed by their recorded time.
      const finished = lanes.filter(entry => !entry.done && recordedTime >= entry.row.seconds)
        .sort((a, b) => a.row.seconds - b.row.seconds);
      for (const entry of finished) {
        entry.done = true;
        place += 1;
        entry.lane.dataset.place = place;
        entry.result.textContent = '#' + place + ' · ' + formatTime(entry.row.seconds) + ' · ' +
          (reference.seconds / entry.row.seconds).toFixed(2) + '×';
      }
      raceFrame = elapsed < RACE_MS ? requestAnimationFrame(tick) : null;
    };
    raceFrame = requestAnimationFrame(tick);
  }

  function renderLadder(bodies) {
    const { ladder, reference, plain, most } = ladderAt(bodies);
    if (!ladder.length || !reference) {
      showNothing('The ladder needs a sequential baseline at this body count.');
      return;
    }
    const fastest = ladder.reduce((best, row) => row.seconds < best.seconds ? row : best);
    const changed = show({
      kind: 'ladder',
      key: ['ladder', bodies],
      summary: 'Fastest: ' + fastest.kernel + ' with ' + workerLabel(fastest.workers) + ', ' +
        (reference.seconds / fastest.seconds).toFixed(2) + '× the best sequential kernel' +
        (plain ? ' and ' + (plain.seconds / fastest.seconds).toFixed(1) + '× plain seq.' : '.'),
      note: 'Sequential kernels on one worker, parallel kernels on ' + workerLabel(most) +
        '. Speedup is against ' + reference.kernel + ' (' + formatTime(reference.seconds) +
        ' per step); total gain is against seq.'
    });
    if (!changed) return;

    heading(['Kernel', 'Time per step', 'Workers', 'Speedup', 'Total gain']);
    const slowest = Math.max(...ladder.map(row => row.seconds));
    const fragment = document.createDocumentFragment();
    for (const row of ladder) {
      const element = document.createElement('tr');
      element.toggleAttribute('data-fastest', row === fastest);
      rowHeader(element, row.kernel);
      timingCell(element, row.seconds, slowest);
      element.insertCell().textContent = row.workers;
      element.insertCell().textContent = (reference.seconds / row.seconds).toFixed(2) + '×';
      element.insertCell().textContent = plain ? (plain.seconds / row.seconds).toFixed(1) + '×' : '—';
      fragment.append(element);
    }
    tableRows.replaceChildren(fragment);
    chart.hidden = true;
  }

  function renderRecorded() {
    if (!recorded) return;
    const ladder = recordedView.value === 'ladder';
    recordedKernel.disabled = recordedBasis.disabled = ladder;
    const bodies = Number(recordedBodies.value);
    const kernel = recordedKernel.value;
    const basis = recordedBasis.value;
    if (ladder) return renderLadder(bodies);
    if (kernel === ALL) return renderAllKernels(bodies, basis);
    const rows = recordedAt(bodies).filter(row => row.kernel === kernel);
    const reference = bestSequential(recordedAt(bodies));
    const single = rows.find(row => row.workers === 1);
    const baseline = basis === 'best'
      ? reference && { seconds: reference.seconds,
        label: 'the best sequential kernel, ' + reference.kernel + ' at ' + formatTime(reference.seconds) + ' per step' }
      : single && { seconds: single.seconds,
        label: kernel + ' on one worker (' + formatTime(single.seconds) + ' per step)' };
    renderScaling(kernel, rows, baseline, { physical: physicalCores() });
  }

  function selectRecordedSize() {
    stopRace();
    if (!recorded) {
      showNothing();
      return;
    }
    const matchingSize = recordedAt(Number(recordedBodies.value));
    const kernels = recorded.kernels.filter(kernel => matchingSize.some(row => row.kernel === kernel));
    const selectedKernel = recordedKernel.value;
    const defaultKernel = kernels.includes('n3_simd') ? 'n3_simd' : kernels[0];
    setOptions(recordedKernel, [ALL, ...kernels],
      [ALL, ...kernels].includes(selectedKernel) ? selectedKernel : defaultKernel,
      value => value === ALL ? 'All parallel kernels' : value);
    renderRecorded();
  }

  async function loadRecorded() {
    if (recorded || loadingRecorded) return;
    loadingRecorded = true;
    setStatus(empty, 'Loading recorded results…');
    try {
      recorded = await read('/benchmarks/recorded');
      const sizes = [...new Set(recorded.rows.map(row => row.bodies))];
      setOptions(recordedBodies, sizes, sizes.includes(100000) ? 100000 : sizes[0]);
      recordedView.disabled = recordedBodies.disabled = recordedKernel.disabled = recordedBasis.disabled =
        raceButton.disabled = false;
      const initial = recorded.initialCondition === 'plummer' ? 'Plummer sphere' : recorded.initialCondition;
      setStatus(recordedNote, recorded.cpu + '. ' + initial + ' with ' + recorded.steps +
        ' steps per repeat. Median of ' + recorded.repeats + ' repeats.');
      recordedNote.hidden = false;
      if (localPanel.hidden) selectRecordedSize();
      else if (local) {
        shownView = '';
        renderLocal(local);
      }
    } catch (failure) {
      if (localPanel.hidden) setStatus(empty, failure.message);
    } finally {
      loadingRecorded = false;
    }
  }

  // The recorded campaign's curve for the same kernel and size, against its own one-worker time,
  // so it compares like with like with the local sweep.
  function recordedOverlay(kernel, bodies) {
    const rows = recordedAt(bodies).filter(row => row.kernel === kernel);
    const single = rows.find(row => row.workers === 1);
    if (!single || rows.length < 2) return null;
    return {
      label: 'Recorded ' + (recorded.cpu.match(/Ryzen \S+ \S+/)?.[0] || 'campaign'),
      colour: 1, dashed: true,
      points: rows.map(row => ({
        workers: row.workers, speedup: single.seconds / row.seconds,
        title: `Recorded ${kernel}, ${workerLabel(row.workers)}: ${formatTime(row.seconds)}, ` +
          `${(single.seconds / row.seconds).toFixed(2)}×`
      }))
    };
  }

  function renderLocal(state) {
    local = state;
    if (!localBodies.options.length) setOptions(localBodies, state.bodyChoices, state.bodies);
    const running = state.phase === 'running';
    if (running) localBodies.value = state.bodies;
    localBodies.disabled = running || pending || !state.available;
    start.disabled = running || pending || !state.available || state.simulationRunning;
    stop.disabled = !running || pending;
    phase.dataset.phase = !state.available ? 'error' : state.phase;
    const status = {
      ready: 'Ready', finished: 'Benchmark complete', stopped: 'Stopped', error: 'Benchmark failed'
    };
    const runningLabel = state.worker ? 'Timing ' + state.worker + ' of ' + state.maxWorkers + ' worker counts' : 'Starting';
    const idleLabel = !state.available ? 'Unavailable' : status[state.phase];
    setStatus(phase, running ? runningLabel : state.simulationRunning ? 'Simulation running' : idleLabel);
    const timedSteps = state.steps === 1 ? 'one timed step' : state.steps + ' timed steps';
    setStatus(localNote, state.available
      ? state.kernel + ' on a Plummer sphere. Median of ' + state.repeats + ' repeats of ' + timedSteps +
        ' per worker count.'
      : 'Build the galaxysim_bench target in the same build as galaxysim_cli to enable local runs.');
    progress.hidden = !running;
    progress.max = state.maxWorkers;
    progress.value = state.rows.length;
    localResultNote.hidden = state.bodies === null;
    if (state.bodies !== null) {
      setStatus(localResultNote, state.rows.length + ' of ' + state.maxWorkers +
        ' worker counts completed at ' + state.bodies.toLocaleString() + ' bodies.');
    }
    if (!localPanel.hidden && !panel.hidden) {
      const single = state.rows.find(row => row.workers === 1);
      const overlay = recorded && state.bodies !== null ? recordedOverlay(state.kernel, state.bodies) : null;
      const note = state.bodies === null ? ''
        : overlay ? 'The dashed line is the recorded campaign at the same size, also against its own one-worker time.'
        : recorded ? 'The recorded campaign has no ' + state.kernel + ' timings at ' +
          state.bodies.toLocaleString() + ' bodies to compare with.' : '';
      renderScaling(state.kernel, state.rows, single && {
        seconds: single.seconds,
        label: state.kernel + ' on one worker on this computer (' + formatTime(single.seconds) + ' per step)'
      }, { overlay, note });
      if (!state.rows.length) {
        setStatus(empty, running ? 'Waiting for the first timing…'
          : state.simulationRunning ? 'Stop the simulation to run a local benchmark.'
          : !state.available ? 'The local benchmark executable is unavailable.'
          : 'Run a benchmark to compare timings on this computer.');
      }
      showError(state.error);
    }
  }

  async function poll() {
    if (panel.hidden || localPanel.hidden || pending || polling) return;
    polling = true;
    const observed = revision;
    try {
      const state = await read('/benchmarks/state');
      if (observed === revision) renderLocal(state);
    } catch (failure) {
      if (observed === revision && !panel.hidden && !localPanel.hidden) showError(failure.message);
    } finally {
      polling = false;
    }
  }

  async function act(action, data) {
    pending = true;
    revision++;
    localBodies.disabled = start.disabled = stop.disabled = true;
    showError('');
    try {
      const state = await read('/benchmarks/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      pending = false;
      renderLocal(state);
    } catch (failure) {
      pending = false;
      if (local) renderLocal(local);
      if (!panel.hidden && !localPanel.hidden) showError(failure.message);
    }
  }

  function selectSource() {
    const useLocal = source.querySelector('input:checked').value === 'local';
    localPanel.hidden = !useLocal;
    recordedPanel.hidden = useLocal;
    shownView = '';
    showError('');
    if (useLocal) stopRace();
    if (useLocal) {
      if (local) renderLocal(local);
      else showNothing('Connecting to the local benchmark…');
      poll();
    } else {
      selectRecordedSize();
    }
    loadRecorded();
  }

  function selectPanel() {
    const showBenchmarks = location.hash === '#benchmarks';
    simulation.hidden = showBenchmarks;
    panel.hidden = !showBenchmarks;
    const active = showBenchmarks ? benchmarkNav : simulationNav;
    const inactive = showBenchmarks ? simulationNav : benchmarkNav;
    active.setAttribute('aria-current', 'page');
    inactive.removeAttribute('aria-current');
    if (showBenchmarks) selectSource();
  }

  source.addEventListener('change', selectSource);
  recordedView.addEventListener('change', renderRecorded);
  recordedBodies.addEventListener('change', selectRecordedSize);
  recordedKernel.addEventListener('change', renderRecorded);
  recordedBasis.addEventListener('change', renderRecorded);
  raceButton.addEventListener('click', startRace);
  start.addEventListener('click', () => act('start', { bodies: Number(localBodies.value) }));
  stop.addEventListener('click', () => act('stop', {}));
  window.addEventListener('hashchange', selectPanel);
  selectPanel();
  setInterval(poll, 750);
})();
