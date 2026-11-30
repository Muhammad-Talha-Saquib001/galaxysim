(() => {
  const find = id => document.getElementById(id);
  const simulation = find('simulation-panel');
  const panel = find('benchmark-panel');
  const simulationNav = find('simulation-nav');
  const benchmarkNav = find('benchmark-nav');
  const machine = find('bench-machine');
  const sizePicker = find('size-picker');
  const keyResults = find('key-results');
  const howToRead = find('how-to-read');
  const tabs = ['overview', 'scaling', 'size', 'local'].map(name => ({ name, tab: find('tab-' + name), pane: find('pane-' + name) }));
  const raceButton = find('race-start');
  const raceTitle = find('race-title');
  const raceClock = find('race-clock');
  const raceLanes = find('race-lanes');
  const localBodies = find('local-bodies');
  const localNote = find('local-note');
  const localResultNote = find('local-result-note');
  const start = find('benchmark-start');
  const stop = find('benchmark-stop');
  const phase = find('benchmark-phase');
  const progress = find('benchmark-progress');
  const error = find('benchmark-error');
  const localEmpty = find('local-empty');
  const localTable = find('local-table');
  const localBaseline = find('local-baseline');
  const SVG = 'http://www.w3.org/2000/svg';
  // The same split as tools/campaign_data.py: speedup is measured against the fastest of these.
  const SEQUENTIAL = ['seq', 'seq_n3', 'seq_simd'];
  const NAMES = {
    seq: 'Plain loop', seq_n3: 'Each pair once', seq_simd: 'Vectorised loop',
    omp_basic: 'Threads', tiled: 'Threads + cache tiles', simd: 'Threads + vectors', tiled_simd: 'Threads + tiles + vectors',
    n3_atomic: 'Pair once + atomic updates', n3_buffers: 'Pair once + private buffers',
    n3_reduction: 'Pair once + OpenMP reduction', n3_simd: 'Pair once + buffers + vectors'
  };
  const DEFAULT_METHODS = ['omp_basic', 'simd', 'n3_simd'];
  const RACE_MS = 8000;
  let recorded = null;
  let local = null;
  let bodies = 100000;
  let activeTab = 'overview';
  let selected = new Set(DEFAULT_METHODS);
  let basis = 'best';
  let raceFrame = null;
  let polling = false;
  let pending = false;
  let revision = 0;

  const name = kernel => NAMES[kernel] || kernel;
  const workerLabel = count => count + (count === 1 ? ' worker' : ' workers');
  const formatTime = seconds => seconds.toFixed(seconds < 0.1 ? 4 : seconds < 10 ? 3 : 2) + ' s';
  const formatTimes = value => value.toFixed(value < 10 ? 2 : 1) + '×';
  const shortSize = count => count >= 1000 ? count / 1000 + 'k' : String(count);

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function swatch(kernel) {
    const node = element('span', 'swatch series-' + kernel);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  // A method's friendly name with its code name underneath.
  function methodCell(kernel) {
    const cell = element('th', 'method');
    cell.scope = 'row';
    const text = element('span', 'method-text');
    text.append(element('span', 'method-name', name(kernel)), element('code', 'method-code', kernel));
    cell.append(swatch(kernel), text);
    return cell;
  }

  function info(label, text) {
    const wrap = element('span', 'with-info', label);
    const icon = element('span', 'info', 'i');
    icon.tabIndex = 0;
    icon.title = text;
    icon.setAttribute('role', 'note');
    icon.setAttribute('aria-label', label + ': ' + text);
    wrap.append(' ', icon);
    return wrap;
  }

  function heading(target, labels) {
    const row = document.createElement('tr');
    for (const label of labels) {
      const cell = element('th');
      cell.scope = 'col';
      cell.append(label);
      row.append(cell);
    }
    target.replaceChildren(row);
  }

  function timingCell(row, seconds, slowest) {
    const layout = element('div', 'timing');
    const track = element('span', 'timing-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = element('span', 'timing-bar');
    bar.style.width = 100 * seconds / slowest + '%';
    track.append(bar);
    layout.append(element('span', '', formatTime(seconds)), track);
    row.insertCell().append(layout);
  }

  // ---- Data -----------------------------------------------------------------------------------

  function physicalCores() {
    const match = /(\d+)-Core/i.exec(recorded?.cpu || '');
    return match ? Number(match[1]) : null;
  }

  function rowsAt(count) {
    return (recorded?.rows || []).filter(row => row.bodies === count);
  }

  function pick(rows, kernel, workers) {
    return rows.find(row => row.kernel === kernel && row.workers === workers) || null;
  }

  function bestSequential(rows) {
    return rows.filter(row => SEQUENTIAL.includes(row.kernel) && row.workers === 1)
      .reduce((best, row) => !best || row.seconds < best.seconds ? row : best, null);
  }

  function parallelKernels() {
    return (recorded?.kernels || []).filter(kernel => !SEQUENTIAL.includes(kernel));
  }

  function sizes() {
    return [...new Set((recorded?.rows || []).map(row => row.bodies))].sort((a, b) => a - b);
  }

  // Every method at one size: single-core ones on one worker, parallel ones on the most workers.
  function ladderAt(count) {
    const rows = rowsAt(count);
    const reference = bestSequential(rows);
    const plain = pick(rows, 'seq', 1);
    const most = Math.max(...rows.filter(row => !SEQUENTIAL.includes(row.kernel)).map(row => row.workers));
    const ladder = (recorded?.kernels || []).map(kernel =>
      pick(rows, kernel, SEQUENTIAL.includes(kernel) ? 1 : most)).filter(Boolean);
    return { rows, ladder, reference, plain, most };
  }

  function speedup(rows, row, how = basis) {
    const base = how === 'best' ? bestSequential(rows)?.seconds : pick(rows, row.kernel, 1)?.seconds;
    return base ? base / row.seconds : null;
  }

  // ---- Charts ---------------------------------------------------------------------------------

  function svg(tag, attributes, parent) {
    const node = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    parent?.append(node);
    return node;
  }

  function niceStep(range) {
    const raw = range / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map(factor => factor * power).find(step => step >= raw);
  }

  // series: [{ kernel, label, dashed, points: [{ x, y, title }] }]. xs: the x values, spaced evenly.
  function drawChart(figure, series, { xs, xLabel, xFormat = String, ideal = false, physical = null, labels = false, description }) {
    const plot = figure.querySelector('.chart-plot');
    const legend = figure.querySelector('.chart-legend');
    const lines = series.filter(line => line.points.length);
    if (xs.length < 2 || !lines.length) {
      figure.hidden = true;
      return;
    }
    figure.hidden = false;
    const width = 640, height = 300, left = 62, right = 24, top = 18, bottom = 46;
    // Rough text width, enough to keep labels inside the chart.
    const textWidth = (text, size = 12) => 0.6 * size * String(text).length;
    const highest = Math.max(1, ...lines.flatMap(line => line.points.map(point => point.y)));
    const step = niceStep(highest * 1.12);
    const yMax = Math.ceil(highest * 1.12 / step) * step;
    const position = new Map(xs.map((value, index) => [value, index]));
    const x = value => left + position.get(value) / (xs.length - 1) * (width - left - right);
    const y = value => height - bottom - value / yMax * (height - top - bottom);
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': description });
    for (let value = 0; value <= yMax + 1e-9; value += step) {
      svg('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), class: 'chart-grid' }, root);
      svg('text', { x: left - 8, y: y(value) + 4, class: 'chart-tick', 'text-anchor': 'end' }, root)
        .textContent = Number(value.toFixed(2)) + '×';
    }
    for (const value of xs) {
      // The outermost labels are anchored inwards so they cannot cross the chart's edges.
      const label = xFormat(value);
      const anchor = x(value) - textWidth(label) / 2 < 2 ? 'start' : x(value) + textWidth(label) / 2 > width - 2 ? 'end' : 'middle';
      svg('text', { x: x(value), y: height - bottom + 18, class: 'chart-tick', 'text-anchor': anchor }, root)
        .textContent = label;
    }
    svg('text', { x: (left + width - right) / 2, y: height - 6, class: 'chart-axis', 'text-anchor': 'middle' }, root)
      .textContent = xLabel;
    svg('text', { x: 14, y: (top + height - bottom) / 2, class: 'chart-axis', 'text-anchor': 'middle',
      transform: `rotate(-90 14 ${(top + height - bottom) / 2})` }, root).textContent = 'Times faster';
    const cores = physical && position.has(physical) && physical !== xs.at(-1);
    if (cores) {
      svg('line', { x1: x(physical), x2: x(physical), y1: top, y2: height - bottom, class: 'chart-cores' }, root);
      const label = physical + ' cores';
      const roomRight = x(physical) + 6 + textWidth(label) < width - right;
      svg('text', { x: x(physical) + (roomRight ? 6 : -6), y: top + 12, class: 'chart-tick',
        'text-anchor': roomRight ? 'start' : 'end' }, root).textContent = label;
    }
    if (ideal) {
      // Perfect scaling: the speedup equals the worker count.
      const points = xs.filter(value => value <= yMax).map(value => `${x(value)},${y(value)}`);
      if (points.length > 1) svg('polyline', { points: points.join(' '), class: 'chart-ideal' }, root);
    }
    for (const line of lines) {
      const group = svg('g', { class: `series series-${line.kernel}${line.dashed ? ' dashed' : ''}` }, root);
      svg('polyline', { points: line.points.map(point => `${x(point.x)},${y(point.y)}`).join(' '), class: 'series-line' }, group);
      for (const point of line.points) {
        const dot = svg('circle', { cx: x(point.x), cy: y(point.y), r: 4.5, class: 'series-dot' }, group);
        svg('title', {}, dot).textContent = point.title;
        if (labels) {
          // Above the point, or below it when the top of the chart is too close.
          const above = y(point.y) - 10 - 12 > 0;
          const label = formatTimes(point.y);
          const anchor = x(point.x) - textWidth(label, 11.5) / 2 < 2 ? 'start'
            : x(point.x) + textWidth(label, 11.5) / 2 > width - 2 ? 'end' : 'middle';
          svg('text', { x: x(point.x), y: y(point.y) + (above ? -10 : 20), class: 'chart-label', 'text-anchor': anchor }, group)
            .textContent = label;
        }
      }
    }
    plot.replaceChildren(root);
    const keys = lines.map(line => element('span', `key series-${line.kernel}${line.dashed ? ' dashed' : ''}`, line.label));
    if (ideal) keys.push(element('span', 'key ideal', 'Perfect scaling'));
    if (cores) keys.push(element('span', 'key cores', 'Dotted line: all ' + physical + ' cores busy; beyond it, two workers share a core'));
    legend.replaceChildren(...keys);
  }

  // ---- Key results ----------------------------------------------------------------------------

  function card(label, value, caption, tip) {
    const box = element('article', 'key-card');
    const title = info(label, tip);
    title.classList.add('key-label');
    box.append(title, element('strong', 'key-value', value), element('p', 'key-caption', caption));
    return box;
  }

  function renderKeyResults() {
    const { rows, reference, plain } = ladderAt(bodies);
    if (!rows.length || !reference) {
      keyResults.replaceChildren();
      return;
    }
    const fastest = rows.reduce((best, row) => row.seconds < best.seconds ? row : best);
    const cores = physicalCores() ?? Math.max(...rows.map(row => row.workers));
    const bestUse = rows.filter(row => row.workers === cores && !SEQUENTIAL.includes(row.kernel))
      .map(row => ({ row, value: reference.seconds / row.seconds / cores }))
      .reduce((best, item) => !best || item.value > best.value ? item : best, null);
    const cards = [
      card('Fastest step', formatTime(fastest.seconds),
        name(fastest.kernel) + ' on ' + workerLabel(fastest.workers) + '.',
        'The lowest time per step recorded at this size, over every method and worker count.'),
      card('Speedup', formatTimes(reference.seconds / fastest.seconds),
        'faster than the best single-core code (' + name(reference.kernel) + ', ' + formatTime(reference.seconds) + ' per step).',
        'Best single-core time divided by the fastest time: what running in parallel adds.')
    ];
    if (plain) {
      cards.push(card('Total gain', formatTimes(plain.seconds / fastest.seconds),
        'faster than the plain loop (' + formatTime(plain.seconds) + ' per step).',
        'The plain one-core loop divided by the fastest time: every optimization together.'));
    }
    if (bestUse) {
      cards.push(card('Use of the cores', Math.round(100 * bestUse.value) + '%',
        name(bestUse.row.kernel) + ' on all ' + cores + ' cores. 100% means every core pulls its full weight.',
        'Efficiency: speedup divided by workers. It can pass 100% when a method also does less work.'));
    }
    keyResults.replaceChildren(...cards);
  }

  // ---- Overview: race and ladder ---------------------------------------------------------------

  function stopRace() {
    if (raceFrame) cancelAnimationFrame(raceFrame);
    raceFrame = null;
    raceButton.textContent = 'Race one step';
  }

  function raceLane(row) {
    const lane = element('li', 'lane');
    const label = element('span', 'lane-name');
    label.append(swatch(row.kernel), name(row.kernel) + (row.workers > 1 ? ' · ' + row.workers : ''));
    label.title = row.kernel;
    const track = element('span', 'lane-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = element('span', 'lane-bar series-' + row.kernel);
    track.append(bar);
    const result = element('span', 'lane-result', formatTime(row.seconds));
    lane.append(label, track, result);
    return { row, lane, bar, result, done: false };
  }

  function prepareRace() {
    stopRace();
    const lanes = ladderAt(bodies).ladder.map(raceLane);
    raceLanes.replaceChildren(...lanes.map(entry => entry.lane));
    setText(raceTitle, 'Press Race one step to watch every method compute one step');
    setText(raceClock, '');
    return lanes;
  }

  function startRace() {
    const lanes = prepareRace();
    const { reference } = ladderAt(bodies);
    if (!lanes.length || !reference) return;
    const slowest = Math.max(...lanes.map(entry => entry.row.seconds));
    setText(raceTitle, 'One step at ' + bodies.toLocaleString() + ' bodies, slowed so the slowest takes ' + RACE_MS / 1000 + ' s');
    raceButton.textContent = 'Restart race';
    const reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const begun = performance.now();
    let place = 0;
    const tick = now => {
      const elapsed = reduced ? RACE_MS : Math.min(RACE_MS, now - begun);
      const recordedTime = elapsed / RACE_MS * slowest;
      setText(raceClock, recordedTime.toFixed(2) + ' s of real computing time');
      for (const entry of lanes) entry.bar.style.width = 100 * Math.min(1, recordedTime / entry.row.seconds) + '%';
      // Methods that cross the line in the same frame are placed by their recorded time.
      const finished = lanes.filter(entry => !entry.done && recordedTime >= entry.row.seconds)
        .sort((a, b) => a.row.seconds - b.row.seconds);
      for (const entry of finished) {
        entry.done = true;
        place += 1;
        entry.lane.dataset.place = place;
        entry.result.textContent = '#' + place + ' · ' + formatTime(entry.row.seconds) + ' · ' +
          formatTimes(reference.seconds / entry.row.seconds);
      }
      raceFrame = elapsed < RACE_MS ? requestAnimationFrame(tick) : null;
      if (!raceFrame) raceButton.textContent = 'Race again';
    };
    raceFrame = requestAnimationFrame(tick);
  }

  function renderLadder() {
    const { ladder, reference, plain } = ladderAt(bodies);
    const body = find('ladder-rows');
    if (!ladder.length || !reference) {
      body.replaceChildren();
      return;
    }
    heading(find('ladder-head'), ['Method', 'Time per step', info('Workers', 'OpenMP threads used. 12 means two per core.'),
      info('Speedup', 'Times faster than the best single-core code at this size.'),
      info('Total gain', 'Times faster than the plain one-core loop.')]);
    const sorted = [...ladder].sort((a, b) => a.seconds - b.seconds);
    const slowest = sorted.at(-1).seconds;
    body.replaceChildren(...sorted.map((row, index) => {
      const line = document.createElement('tr');
      line.toggleAttribute('data-fastest', index === 0);
      line.append(methodCell(row.kernel));
      timingCell(line, row.seconds, slowest);
      line.insertCell().textContent = row.workers;
      line.insertCell().textContent = formatTimes(reference.seconds / row.seconds);
      line.insertCell().textContent = plain ? formatTimes(plain.seconds / row.seconds) : '—';
      return line;
    }));
  }

  // ---- Method chips (shared by the two chart tabs) -----------------------------------------------

  function renderChips() {
    for (const holder of [find('scaling-methods'), find('size-methods')]) {
      const chips = parallelKernels().map(kernel => {
        const chip = element('button', 'chip');
        chip.type = 'button';
        chip.setAttribute('aria-pressed', String(selected.has(kernel)));
        chip.append(swatch(kernel), name(kernel));
        chip.title = kernel;
        chip.addEventListener('click', () => {
          if (selected.has(kernel) && selected.size > 1) selected.delete(kernel);
          else selected.add(kernel);
          renderAll();
        });
        return chip;
      });
      const all = element('button', 'chip shortcut', 'All');
      all.type = 'button';
      all.addEventListener('click', () => { selected = new Set(parallelKernels()); renderAll(); });
      const report = element('button', 'chip shortcut', 'Report three');
      report.type = 'button';
      report.title = 'The three methods in the report figure';
      report.addEventListener('click', () => { selected = new Set(DEFAULT_METHODS); renderAll(); });
      holder.replaceChildren(...chips, all, report);
    }
  }

  function chosen() {
    return parallelKernels().filter(kernel => selected.has(kernel));
  }

  function insightList(target, lines) {
    target.replaceChildren(...lines.filter(Boolean).map(text => element('li', '', text)));
    target.hidden = !target.children.length;
  }

  // ---- Adding workers ----------------------------------------------------------------------------

  function renderScaling() {
    const rows = rowsAt(bodies);
    const kernels = chosen();
    const workers = [...new Set(rows.filter(row => !SEQUENTIAL.includes(row.kernel)).map(row => row.workers))].sort((a, b) => a - b);
    const physical = physicalCores();
    drawChart(find('scaling-chart'), kernels.map(kernel => ({
      kernel, label: name(kernel),
      points: rows.filter(row => row.kernel === kernel).map(row => ({ row, value: speedup(rows, row) }))
        .filter(item => item.value).map(({ row, value }) => ({
          x: row.workers, y: value,
          title: `${name(row.kernel)} (${row.kernel}), ${workerLabel(row.workers)}: ${formatTime(row.seconds)} per step, ${formatTimes(value)}`
        }))
    })), {
      xs: workers, xLabel: 'Workers', ideal: basis === 'self', physical, labels: kernels.length === 1,
      description: 'Speedup by number of workers at ' + bodies.toLocaleString() + ' bodies'
    });

    heading(find('scaling-head'), ['Method', ...workers.map(workerLabel)]);
    find('scaling-rows').replaceChildren(...kernels.map(kernel => {
      const line = document.createElement('tr');
      line.append(methodCell(kernel));
      for (const count of workers) {
        const row = pick(rows, kernel, count);
        const value = row && speedup(rows, row);
        const cell = line.insertCell();
        if (!value) {
          cell.textContent = '—';
          continue;
        }
        cell.append(element('span', 'cell-main', formatTimes(value)),
          element('span', 'cell-sub', Math.round(100 * value / count) + '% efficient'));
      }
      return line;
    }));

    const reference = bestSequential(rows);
    const lines = [];
    const most = workers.at(-1);
    if (physical && workers.includes(physical) && most > physical) {
      const best = kernels.map(kernel => [kernel, pick(rows, kernel, physical), pick(rows, kernel, most)])
        .filter(([, a, b]) => a && b).sort((a, b) => a[2].seconds - b[2].seconds)[0];
      if (best) {
        const gain = best[1].seconds / best[2].seconds - 1;
        lines.push(`Using two threads per core (${physical} → ${most} workers) made ${name(best[0])} ` +
          (gain >= 0 ? `${Math.round(100 * gain)}% faster, not twice as fast: the two threads share one core's arithmetic units.`
            : `${Math.round(-100 * gain)}% slower: the extra threads compete for the same core and cache.`));
      }
    }
    const atomic1 = pick(rows, 'n3_atomic', 1), atomic2 = pick(rows, 'n3_atomic', 2);
    if (selected.has('n3_atomic') && atomic1 && atomic2 && atomic2.seconds > atomic1.seconds) {
      lines.push(`Pair once + atomic updates was slower on 2 workers (${formatTime(atomic2.seconds)}) than on 1 ` +
        `(${formatTime(atomic1.seconds)}): the workers keep updating the same memory and wait for each other.`);
    }
    const over = kernels.map(kernel => pick(rows, kernel, 1)).filter(row => row && reference && row.seconds < reference.seconds);
    if (basis === 'best' && over.length) {
      lines.push(`${over.map(row => name(row.kernel)).join(', ')} beats the best single-core code even on 1 worker, ` +
        'because computing each pair once halves the arithmetic. That is also why its efficiency can pass 100%.');
    }
    insightList(find('scaling-insights'), lines);
  }

  // ---- Problem size -----------------------------------------------------------------------------

  function renderSize() {
    const all = sizes();
    const kernels = chosen();
    // The worker count measured at every size (the campaign's largest).
    const shared = Math.max(...[...new Set((recorded?.rows || []).map(row => row.workers))]
      .filter(count => all.every(size => rowsAt(size).some(row => row.workers === count))));
    drawChart(find('size-chart'), kernels.map(kernel => ({
      kernel, label: name(kernel),
      points: all.map(size => {
        const rows = rowsAt(size);
        const row = pick(rows, kernel, shared);
        const value = row && speedup(rows, row, 'best');
        return value && { x: size, y: value,
          title: `${name(kernel)}, ${size.toLocaleString()} bodies, ${workerLabel(shared)}: ${formatTime(row.seconds)} per step, ${formatTimes(value)}` };
      }).filter(Boolean)
    })), {
      xs: all, xLabel: 'Bodies (each with ' + workerLabel(shared) + ')', xFormat: shortSize,
      description: 'Speedup by number of bodies with ' + workerLabel(shared)
    });

    heading(find('size-head'), ['Method', ...all.map(size => size.toLocaleString() + ' bodies')]);
    find('size-rows').replaceChildren(...kernels.map(kernel => {
      const line = document.createElement('tr');
      line.append(methodCell(kernel));
      for (const size of all) {
        const rows = rowsAt(size);
        const row = pick(rows, kernel, shared);
        const cell = line.insertCell();
        if (!row) {
          cell.textContent = '—';
          continue;
        }
        cell.append(element('span', 'cell-main', formatTime(row.seconds)),
          element('span', 'cell-sub', formatTimes(speedup(rows, row, 'best')) + ' speedup'));
      }
      return line;
    }));

    const lines = [];
    const winners = all.map(size => rowsAt(size).filter(row => row.workers === shared && !SEQUENTIAL.includes(row.kernel))
      .reduce((best, row) => !best || row.seconds < best.seconds ? row : best, null));
    for (let index = 1; index < winners.length; index++) {
      const before = winners[index - 1], after = winners[index];
      if (before && after && before.kernel !== after.kernel) {
        lines.push(`At ${all[index].toLocaleString()} bodies, ${name(after.kernel)} overtakes ${name(before.kernel)}, ` +
          `which was fastest at ${all[index - 1].toLocaleString()}.` +
          (before.kernel.startsWith('n3_') ? ' The pair-once methods keep a private copy of every force per worker, and at this size those copies no longer fit in the CPU cache.' : ''));
      }
    }
    const ratios = all.slice(1).map((size, index) => {
      const a = pick(rowsAt(all[index]), 'simd', shared), b = pick(rowsAt(size), 'simd', shared);
      return a && b && size === 2 * all[index] ? b.seconds / a.seconds : null;
    }).filter(Boolean);
    if (ratios.length) {
      const average = ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
      lines.push(`Doubling the bodies made a step about ${average.toFixed(1)}× slower, because every body interacts with every other: the work grows with the square of the count.`);
    }
    insightList(find('size-insights'), lines);
  }

  // ---- This computer --------------------------------------------------------------------------

  function recordedOverlay(kernel, count) {
    const rows = rowsAt(count).filter(row => row.kernel === kernel);
    const single = rows.find(row => row.workers === 1);
    if (!single || rows.length < 2) return null;
    return {
      kernel: 'recorded', label: 'Recorded ' + (recorded.cpu.match(/Ryzen \S+ \S+/)?.[0] || 'campaign'), dashed: true,
      points: rows.map(row => ({ x: row.workers, y: single.seconds / row.seconds,
        title: `Recorded, ${workerLabel(row.workers)}: ${formatTime(row.seconds)}, ${formatTimes(single.seconds / row.seconds)}` }))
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
    const status = { ready: 'Ready', finished: 'Benchmark complete', stopped: 'Stopped', error: 'Benchmark failed' };
    const runningLabel = state.worker ? 'Timing ' + workerLabel(state.worker) + ' of ' + state.maxWorkers : 'Starting';
    setText(phase, running ? runningLabel : state.simulationRunning ? 'A simulation is running'
      : !state.available ? 'Unavailable' : status[state.phase]);
    setText(localNote, state.available
      ? 'Each worker count is timed ' + state.repeats + ' times over ' + (state.steps === 1 ? 'one step' : state.steps + ' steps') + ' after a warm-up; the median is shown.'
      : 'Build the native preset (galaxysim_bench) to time this computer.');
    progress.hidden = !running;
    progress.max = state.maxWorkers;
    progress.value = state.rows.length;
    localResultNote.hidden = state.bodies === null;
    if (state.bodies !== null) {
      setText(localResultNote, state.rows.length + ' of ' + state.maxWorkers + ' worker counts done at ' +
        state.bodies.toLocaleString() + ' bodies.');
    }
    error.hidden = !state.error;
    setText(error, state.error || '');

    const rows = state.rows;
    const single = rows.find(row => row.workers === 1);
    localEmpty.hidden = rows.length > 0;
    localTable.hidden = rows.length === 0;
    setText(localEmpty, running ? 'Waiting for the first timing…'
      : state.simulationRunning ? 'Stop the simulation to time this computer.'
      : !state.available ? 'The benchmark program is not built.' : 'Run a benchmark to time this computer.');
    const overlay = recorded && state.bodies !== null ? recordedOverlay(state.kernel, state.bodies) : null;
    const series = single ? [{
      kernel: state.kernel, label: 'This computer',
      points: rows.map(row => ({ x: row.workers, y: single.seconds / row.seconds,
        title: `This computer, ${workerLabel(row.workers)}: ${formatTime(row.seconds)}, ${formatTimes(single.seconds / row.seconds)}` }))
    }] : [];
    if (overlay && series.length) series.push(overlay);
    const xs = [...new Set(series.flatMap(line => line.points.map(point => point.x)))].sort((a, b) => a - b);
    drawChart(find('local-chart'), series, {
      xs, xLabel: 'Workers', ideal: true, labels: true, description: 'Speedup on this computer by worker count'
    });
    heading(find('local-head'), ['Workers', 'Time per step', info('Speedup', 'Times faster than this computer on 1 worker.'),
      info('Efficiency', 'Speedup divided by workers.')]);
    const slowest = Math.max(...rows.map(row => row.seconds), 0);
    find('local-rows').replaceChildren(...rows.map(row => {
      const line = document.createElement('tr');
      const head = element('th', '', String(row.workers));
      head.scope = 'row';
      line.append(head);
      timingCell(line, row.seconds, slowest);
      const value = single ? single.seconds / row.seconds : null;
      line.insertCell().textContent = value ? formatTimes(value) : '—';
      line.insertCell().textContent = value ? Math.round(100 * value / row.workers) + '%' : '—';
      return line;
    }));
    setText(localBaseline, state.bodies === null ? ''
      : overlay ? 'Speedup here is against this computer on 1 worker; the dashed line is the recorded campaign at the same size, against its own 1-worker time.'
      : recorded ? 'The recorded campaign has no ' + state.bodies.toLocaleString() + '-body timings to compare with; it covers 25,000 to 200,000.' : '');
  }

  async function poll() {
    if (document.body?.dataset.closed) return;
    if (panel.hidden || activeTab !== 'local' || pending || polling) return;
    polling = true;
    const observed = revision;
    try {
      const state = await read('/benchmarks/state');
      if (observed === revision) renderLocal(state);
    } catch (failure) {
      if (observed === revision) {
        error.hidden = false;
        setText(error, failure.message);
      }
    } finally {
      polling = false;
    }
  }

  async function act(action, data) {
    pending = true;
    revision++;
    localBodies.disabled = start.disabled = stop.disabled = true;
    try {
      const state = await read('/benchmarks/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      pending = false;
      renderLocal(state);
    } catch (failure) {
      pending = false;
      if (local) renderLocal(local);
      error.hidden = false;
      setText(error, failure.message);
    }
  }

  // ---- Layout -------------------------------------------------------------------------------------

  function renderSizePicker() {
    const buttons = sizes().map(size => {
      const button = element('button', 'size', size.toLocaleString());
      button.type = 'button';
      button.setAttribute('aria-pressed', String(size === bodies));
      button.addEventListener('click', () => {
        bodies = size;
        renderAll();
      });
      return button;
    });
    sizePicker.replaceChildren(element('span', 'size-label', 'Bodies'), ...buttons);
  }

  function showPerSize() {
    // The size picker and key results describe one recorded size; they step aside where that does not apply.
    sizePicker.hidden = keyResults.hidden = activeTab === 'size' || activeTab === 'local';
  }

  function renderAll() {
    if (!recorded) return;
    renderSizePicker();
    renderKeyResults();
    renderChips();
    prepareRace();
    renderLadder();
    renderScaling();
    renderSize();
    if (local) renderLocal(local);
    showPerSize();
  }

  function selectTab(tabName) {
    activeTab = tabName;
    for (const item of tabs) {
      item.tab.setAttribute('aria-selected', String(item.name === tabName));
      item.tab.tabIndex = item.name === tabName ? 0 : -1;
      item.pane.hidden = item.name !== tabName;
    }
    if (tabName !== 'overview') stopRace();
    showPerSize();
    if (tabName === 'local') poll();
  }

  async function loadRecorded() {
    if (recorded) return;
    try {
      recorded = await read('/benchmarks/recorded');
      const all = sizes();
      bodies = all.includes(100000) ? 100000 : all.at(-1);
      const cores = physicalCores();
      const initial = recorded.initialCondition === 'plummer' ? 'a Plummer star cluster' : recorded.initialCondition;
      setText(machine, 'Recorded on an ' + recorded.cpu + (cores ? ' (' + cores + ' cores, ' + 2 * cores + ' threads)' : '') +
        ', simulating ' + initial + '. Each time is the median of ' + recorded.repeats + ' repeats of ' +
        recorded.steps + ' steps.');
      raceButton.disabled = false;
      renderAll();
    } catch (failure) {
      setText(machine, failure.message);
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
    if (showBenchmarks) {
      loadRecorded();
      if (activeTab === 'local') poll();
    } else {
      stopRace();
    }
  }

  // "How to read" starts open the first time and then remembers the viewer's choice.
  try {
    howToRead.open = localStorage.getItem('galaxysim.howToRead') !== 'closed';
  } catch {
    howToRead.open = true;
  }
  howToRead.addEventListener('toggle', () => {
    try {
      localStorage.setItem('galaxysim.howToRead', howToRead.open ? 'open' : 'closed');
    } catch {
      // Storage can be unavailable (private windows); the panel still works.
    }
  });
  for (const item of tabs) {
    item.tab.addEventListener('click', () => selectTab(item.name));
    item.tab.addEventListener('keydown', event => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const target = tabs[(tabs.indexOf(item) + step + tabs.length) % tabs.length];
      selectTab(target.name);
      target.tab.focus();
    });
  }
  for (const input of document.querySelectorAll('#pane-scaling input[name="basis"]')) {
    input.addEventListener('change', () => {
      basis = input.value;
      renderScaling();
    });
  }
  raceButton.addEventListener('click', startRace);
  start.addEventListener('click', () => act('start', { bodies: Number(localBodies.value) }));
  stop.addEventListener('click', () => act('stop', {}));
  window.addEventListener('hashchange', selectPanel);
  selectTab('overview');
  selectPanel();
  setInterval(poll, 750);
})();
