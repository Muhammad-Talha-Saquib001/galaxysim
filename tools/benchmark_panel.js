(() => {
  const find = id => document.getElementById(id);
  const simulation = find('simulation-panel');
  const panel = find('benchmark-panel');
  const simulationNav = find('simulation-nav');
  const benchmarkNav = find('benchmark-nav');
  const source = find('benchmark-source');
  const recordedPanel = find('recorded-panel');
  const recordedBodies = find('recorded-bodies');
  const recordedKernel = find('recorded-kernel');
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
  const empty = find('benchmark-empty');
  const summary = find('benchmark-summary');
  const tableRows = find('benchmark-rows');
  const baselineNote = find('benchmark-baseline');
  const error = find('benchmark-error');
  let recorded = null;
  let local = null;
  let loadingRecorded = false;
  let polling = false;
  let pending = false;
  let revision = 0;
  let shownRows = '';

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

  function renderRows(rows) {
    results.hidden = baselineNote.hidden = summary.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    if (rows.length === 0) return;
    const key = JSON.stringify(rows);
    if (key === shownRows) return;
    shownRows = key;

    const slowest = Math.max(...rows.map(row => row.seconds));
    const fastest = rows.reduce((best, row) => row.seconds < best.seconds ? row : best);
    summary.textContent = 'Lowest median was ' + formatTime(fastest.seconds) + ' per step with ' +
      fastest.workers + (fastest.workers === 1 ? ' worker.' : ' workers.');
    const baseline = rows.find(row => row.workers === 1)?.seconds;
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const element = document.createElement('tr');
      element.toggleAttribute('data-fastest', row === fastest);
      const worker = document.createElement('th');
      worker.scope = 'row';
      worker.textContent = row.workers;
      element.append(worker);

      const timing = element.insertCell();
      const layout = document.createElement('div');
      layout.className = 'timing';
      const time = document.createElement('span');
      time.textContent = formatTime(row.seconds);
      const track = document.createElement('span');
      track.className = 'timing-track';
      track.setAttribute('aria-hidden', 'true');
      const bar = document.createElement('span');
      bar.className = 'timing-bar';
      bar.style.width = 100 * row.seconds / slowest + '%';
      track.append(bar);
      layout.append(time, track);
      timing.append(layout);

      const speedup = baseline ? baseline / row.seconds : null;
      element.insertCell().textContent = speedup === null ? '—' : speedup.toFixed(2) + '×';
      element.insertCell().textContent = speedup === null ? '—' : (100 * speedup / row.workers).toFixed(1) + '%';
      fragment.append(element);
    }
    tableRows.replaceChildren(fragment);
    baselineNote.textContent = baseline
      ? 'Speedup compares with one worker on the same kernel. Efficiency is speedup divided by worker count.'
      : 'Speedup and efficiency require a one-worker timing for this kernel and body count.';
  }

  function renderRecorded() {
    renderRows(recorded.rows.filter(row =>
      row.bodies === Number(recordedBodies.value) && row.kernel === recordedKernel.value
    ));
  }

  function selectRecordedSize() {
    if (!recorded) {
      renderRows([]);
      return;
    }
    const matchingSize = recorded.rows.filter(row => row.bodies === Number(recordedBodies.value));
    const kernels = recorded.kernels.filter(kernel => matchingSize.some(row => row.kernel === kernel));
    const selectedKernel = recordedKernel.value;
    const defaultKernel = kernels.includes('n3_simd') ? 'n3_simd' : kernels[0];
    setOptions(recordedKernel, kernels, kernels.includes(selectedKernel) ? selectedKernel : defaultKernel);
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
      recordedBodies.disabled = recordedKernel.disabled = false;
      const initial = recorded.initialCondition === 'plummer' ? 'Plummer sphere' : recorded.initialCondition;
      setStatus(recordedNote, recorded.cpu + '. ' + initial + ' with ' + recorded.steps +
        ' steps per repeat. Median of ' + recorded.repeats + ' repeats.');
      recordedNote.hidden = false;
      if (localPanel.hidden) selectRecordedSize();
    } catch (failure) {
      if (localPanel.hidden) setStatus(empty, failure.message);
    } finally {
      loadingRecorded = false;
    }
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
      renderRows(state.rows);
      setStatus(empty, running ? 'Waiting for the first timing…'
        : state.simulationRunning ? 'Stop the simulation to run a local benchmark.'
        : !state.available ? 'The local benchmark executable is unavailable.'
        : 'Run a benchmark to compare timings on this computer.');
      showError(state.error);
    }
  }

  async function poll() {
    if (document.body.dataset.closed) return;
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
    showError('');
    if (useLocal) {
      if (local) renderLocal(local);
      else {
        renderRows([]);
        setStatus(empty, 'Connecting to the local benchmark…');
      }
      poll();
    } else {
      selectRecordedSize();
      loadRecorded();
    }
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
  recordedBodies.addEventListener('change', selectRecordedSize);
  recordedKernel.addEventListener('change', renderRecorded);
  start.addEventListener('click', () => act('start', { bodies: Number(localBodies.value) }));
  stop.addEventListener('click', () => act('stop', {}));
  window.addEventListener('hashchange', selectPanel);
  selectPanel();
  setInterval(poll, 750);
})();
