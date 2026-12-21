// Gilbert Darisse, Theme and Variations. All rights reserved.
(() => {
  'use strict';

  const el = id => document.getElementById(id);
  const sound = el('sound');
  const rail = el('seek');
  const viewport = el('paper');
  const rows = el('rows');
  const tabs = [...document.querySelectorAll('[data-piece]')];
  const recordings = [...document.querySelectorAll('[data-recording]')];
  const mode = el('mode');
  const rate = el('speed');
  const lead = el('lead');
  const passage = el('line');
  const pulses = [...el('beats').children];
  const source = name => window.embeddedFiles?.[name] ?? name;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const inOrder = [0, 1, 2, 3, 0, 1, 2, 4];
  const total = inOrder.length * 4;
  const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
  const written = bar => inOrder[Math.floor(bar / 4)] * 4 + bar % 4 + 1;
  const labelFor = i => passage.options[Math.floor(i / 4)].textContent.split(' · ')[0];
  const rangeMs = () => song.beat * 3;
  const start = i => i * rangeMs();
  const barAt = t => clamp(Math.floor(t / rangeMs()), 0, total - 1);
  const lineAt = t => Math.floor(barAt(t) / 4);
  const time = t => Math.floor(t / 60000) + ':' + String(Math.floor(t / 1000) % 60).padStart(2, '0');

  let part = 0, song = pieces[0], selectedBar = -1, loopStart = 0;
  let recording = new URLSearchParams(location.search).get('recording') === 'strings' ? 'strings' : 'piano';
  let lines = [], measures = [], width = 4, visible = 2, firstRow = -1;
  let animation = 0, countTimer = 0, counter = 0, clock, beatGroup;
  let pendingSeek = null, token = 0;
  const current = () => pendingSeek ?? Math.round(sound.currentTime * 1000);
  const playing = () => !sound.paused || !!countTimer;

  function svgNode(tag, attrs, parent) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  }

  // Use the handwritten spacing, including the offset between the two hands.
  function anchors(heads, right, duration) {
    const points = [];
    for (const [x, , onset] of heads) {
      const last = points[points.length - 1];
      if (last && last.t === onset) {
        last.x += (x - last.x) / ++last.n;
      } else {
        points.push({t: onset, x, n: 1});
      }
    }
    points.push({t: duration, x: right - 3});
    return points;
  }

  function cursorX(points, t) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (t < b.t) {
        const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
        return a.x + (b.x - a.x) * (reduced.matches ? 0 : u);
      }
    }
    return points[points.length - 1].x;
  }

  function addRow(offset) {
    const row = song.rows[inOrder[Math.floor(offset / 4)]];
    const column = offset % 4;
    const [left, top, full, height] = row.box;
    const a = column ? row.edges[column] - 5 : left;
    const b = column + width === 4 ? left + full : row.edges[column + width] + 5;
    const percent = x => (x - a) / (b - a) * 100 + '%';
    const item = document.createElement('div');
    item.className = 'line';
    item.setAttribute('role', 'group');
    item.setAttribute('aria-label', labelFor(offset) + ', bars ' + written(offset) + '–' + written(offset + width - 1));
    const fragment = document.createElement('div');
    fragment.className = 'fragment';
    fragment.style.aspectRatio = (b - a) + ' / ' + height;
    const image = document.createElement('img');
    image.src = source(row.image);
    image.alt = song.title + ', manuscript bars ' + written(offset) + '–' + written(offset + width - 1);
    image.style.left = percent(left);
    image.style.width = full / (b - a) * 100 + '%';
    image.draggable = false;
    fragment.append(image);
    item.append(fragment);
    const overlay = svgNode('svg', {
      viewBox: [a, top, b - a, height].join(' '), class: 'ink', 'aria-hidden': 'true',
      preserveAspectRatio: 'none'
    }, fragment);
    const beam = svgNode('g', {visibility: 'hidden'}, overlay);
    svgNode('line', {x1: 0, x2: 0, y1: top + 7, y2: top + height - 4, class: 'beam'}, beam);
    svgNode('path', {d: 'M-7 ' + (top + 1) + 'h14l-7 10Z', class: 'flag'}, beam);
    for (let i = 0; i < width; i++) {
      const index = offset + i;
      const n = column + i;
      const x1 = row.edges[n], x2 = row.edges[n + 1];
      const button = document.createElement('button');
      button.className = 'measure';
      const number = document.createElement('span');
      number.textContent = written(index);
      button.append(number);
      button.style.left = percent(x1);
      button.style.width = (x2 - x1) / (b - a) * 100 + '%';
      button.setAttribute('aria-label', 'Bar ' + written(index) + ', ' + labelFor(index));
      button.title = 'Start at bar ' + written(index);
      button.onclick = () => go(start(index));
      item.append(button);
      const heads = row.bars[n];
      const marks = heads.map(([x, y, begin, end, tied]) => {
        const node = svgNode('ellipse', {
          cx: x, cy: y, rx: 16, ry: 12, class: 'halo',
          transform: 'rotate(-15 ' + x + ' ' + y + ')', visibility: 'hidden'
        }, overlay);
        return {node, begin, end, tied, lit: false};
      });
      const duration = index === total - 1 ? song.final[3] : rangeMs();
      measures.push({button, beam, marks, points: anchors(heads, x2, duration), duration});
    }
    lines.push(item);
    rows.append(item);
  }

  function frameRows(top, instant) {
    if (!instant && firstRow === top) return;
    firstRow = top;
    viewport.classList.toggle('moving', !instant && !reduced.matches);
    const bottom = lines[top + visible - 1];
    const y = lines[top].offsetTop;
    rows.style.transform = 'translateY(' + (-y) + 'px)';
    viewport.style.height = (bottom.offsetTop + bottom.offsetHeight - y) + 'px';
    lines.forEach((line, i) => { line.inert = i < top || i >= top + visible; });
  }

  function layout() {
    const across = matchMedia('(max-width: 640px) and (orientation: portrait), (max-width: 540px)').matches ? 2 : 4;
    if (!lines.length || across !== width) {
      width = across;
      measures = [];
      lines = [];
      rows.replaceChildren();
      for (let i = 0; i < total; i += width) addRow(i);
      selectedBar = -1;
    }
    // Allow for each system's own height, including the high and low ledger lines.
    // Keep the same number of rows in view through the repeat and both endings.
    const available = innerHeight - (viewport.getBoundingClientRect().top + scrollY) - 10;
    const heights = lines.map(line => line.offsetHeight);
    visible = 1;
    for (let n = 2; n <= 4; n++) {
      const fits = heights.slice(n - 1).every((_, i) =>
        heights.slice(i, i + n).reduce((sum, h) => sum + h, 0) <= available);
      if (!fits) break;
      visible = n;
    }
    firstRow = -1;
    update(current(), true);
  }

  function lit(mark, show) {
    if (mark.lit === show) return;
    mark.lit = show;
    mark.node.setAttribute('visibility', show ? 'visible' : 'hidden');
  }

  function beat(number, preparing = false) {
    el('beats').classList.toggle('preparing', preparing);
    pulses.forEach((pulse, i) => pulse.classList.toggle('on', i === number));
  }

  function update(t = current(), instant = false) {
    const bar = barAt(t), local = t - start(bar), section = Math.floor(bar / 4);
    const active = measures[bar];
    if (selectedBar !== bar || instant) {
      const previous = measures[selectedBar];
      if (previous) {
        previous.button.classList.remove('current');
        previous.button.removeAttribute('aria-current');
        previous.beam.setAttribute('visibility', 'hidden');
        previous.marks.forEach(m => lit(m, false));
      }
      selectedBar = bar;
      const top = Math.min(Math.floor(bar / width), lines.length - visible);
      frameRows(top, instant);
      active.button.classList.add('current');
      active.button.setAttribute('aria-current', 'true');
      passage.value = section;
      el('prev').disabled = section === 0;
      el('nextLine').disabled = section === 7;
    }
    const duration = isFinite(sound.duration) && sound.duration > 0 ? Math.round(sound.duration * 1000) : song.duration;
    const progress = clamp(t / duration, 0, 1);
    el('progress').style.width = 100 * progress + '%';
    rail.max = duration;
    rail.value = t;
    const stamp = time(t);
    if (el('now').textContent !== stamp || instant) {
      el('now').textContent = stamp;
      rail.setAttribute('aria-valuetext', stamp + ' of ' + time(duration));
    }
    if (el('length').textContent !== time(duration)) el('length').textContent = time(duration);
    if (countTimer) return;
    const name = 'Bar ' + written(bar);
    if (el('bar').textContent !== name) el('bar').textContent = name;
    const on = local < active.duration;
    const boundaries = bar === total - 1 ? song.final : [0, song.beat, 2 * song.beat];
    beat(on ? (local < boundaries[1] ? 0 : local < boundaries[2] ? 1 : 2) : -1);
    active.marks.forEach(m => lit(m, local >= m.begin && local < m.end));
    active.beam.setAttribute('visibility', on ? 'visible' : 'hidden');
    active.beam.setAttribute('transform', 'translate(' + cursorX(active.points, local) + ' 0)');
  }

  function refreshPlay() {
    const active = playing();
    el('play').querySelector('span').textContent = active ? 'Pause' : 'Play';
    el('play').querySelector('path').setAttribute('d', active ? 'M2 1h4v14H2ZM10 1h4v14h-4Z' : 'M3 1L15 8 3 15Z');
  }

  function stopCount() {
    clearTimeout(countTimer);
    countTimer = 0;
    if (beatGroup) beatGroup.disconnect();
    beatGroup = null;
  }

  function pause() {
    token++;
    stopCount();
    sound.pause();
    cancelAnimationFrame(animation);
    refreshPlay();
    update();
  }

  function go(t) {
    if (countTimer) pause();
    loopStart = lineAt(t);
    // While the decoder is seeking, keep only the latest scrub position.
    // The score can update immediately even on a slow connection.
    pendingSeek = t;
    applySeek();
    update(t, true);
  }

  function applySeek() {
    if (pendingSeek === null || sound.readyState < 1 || sound.seeking) return;
    const target = pendingSeek / 1000;
    pendingSeek = null;
    if (Math.abs(sound.currentTime - target) > .0005) sound.currentTime = target;
  }

  function sync() {
    if (!measures.length || countTimer || pendingSeek !== null) return;
    const t = current();
    if (mode.value === 'line' && !sound.paused && loopStart < 7 && t >= start((loopStart + 1) * 4)) {
      go(start(loopStart * 4));
    } else update(t);
  }

  function animate() {
    sync();
    if (!sound.paused && !countTimer) animation = requestAnimationFrame(animate);
  }

  function begin() {
    const request = ++token;
    stopCount();
    el('error').hidden = true;
    sound.playbackRate = +rate.value;
    const promise = sound.play();
    refreshPlay();
    promise.catch(e => {
      if (request !== token || e.name === 'AbortError') return;
      el('error').textContent = 'Playback could not start. Press Play to try again.';
      el('error').hidden = false;
      refreshPlay();
    });
  }

  function countIn() {
    // Keep the count out of the actual recording and follow the selected speed.
    if (!window.AudioContext && !window.webkitAudioContext) return begin();
    clock ??= new (window.AudioContext || window.webkitAudioContext)();
    clock.resume();
    beatGroup = clock.createGain();
    beatGroup.connect(clock.destination);
    const spacing = song.beat / +rate.value;
    const origin = performance.now();
    const startAt = clock.currentTime + .012;
    for (let i = 0; i < 3; i++) {
      const click = clock.createOscillator(), gain = clock.createGain();
      const at = startAt + i * spacing / 1000;
      click.frequency.value = i ? 760 : 1040;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(.12, at + .003);
      gain.gain.exponentialRampToValueAtTime(.0001, at + .076);
      click.connect(gain).connect(beatGroup);
      click.start(at);
      click.stop(at + .08);
    }
    counter = 0;
    function step() {
      if (counter === 3) return begin();
      beat(counter, true);
      el('bar').textContent = 'In ' + (3 - counter);
      countTimer = setTimeout(step, Math.max(0, origin + ++counter * spacing - performance.now()));
      refreshPlay();
    }
    step();
  }

  function toggle() {
    if (playing()) return pause();
    if (sound.ended || current() >= song.duration - 1) {
      if (mode.value === 'all' && part === pieces.length - 1) selectPiece(0, false);
      else go(mode.value === 'line' ? loopStart * 4 * rangeMs() : 0);
    }
    if (lead.getAttribute('aria-pressed') === 'true') countIn();
    else begin();
  }

  function loadRecording(position) {
    recordings.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.recording === recording));
    });
    el('error').hidden = true;
    pendingSeek = position;
    sound.src = source(song.audio[recording]);
    sound.defaultPlaybackRate = +rate.value;
    sound.playbackRate = +rate.value;
    sound.preservesPitch = true;
  }

  function selectRecording(next) {
    if (next === recording) return;
    // Both recordings share the score clock. Leave the loop and any count-in running.
    const position = current(), resume = !sound.paused;
    token++;
    sound.pause();
    recording = next;
    loadRecording(position);
    if (resume) begin();

    const url = new URL(location.href);
    if (recording === 'piano') url.searchParams.delete('recording');
    else url.searchParams.set('recording', recording);
    history.replaceState(history.state, '', url);
  }

  function selectPiece(index, resume) {
    if (lines.length) pause();
    part = index;
    song = pieces[part];
    tabs.forEach((button, i) => button.setAttribute('aria-pressed', String(i === part)));
    el('meter').textContent = song.meter;
    loopStart = 0;
    lines = [];
    loadRecording(0);
    layout();
    if (resume) begin();
    else refreshPlay();
  }

  sound.onloadedmetadata = () => {
    applySeek();
    sound.playbackRate = +rate.value;
    update();
  };
  sound.onplay = () => {
    cancelAnimationFrame(animation);
    refreshPlay();
    animation = requestAnimationFrame(animate);
  };
  sound.onpause = () => {
    if (sound.paused) cancelAnimationFrame(animation);
    refreshPlay();
  };
  sound.ontimeupdate = sync;
  sound.onseeked = () => {
    applySeek();
    sync();
  };
  sound.onerror = () => {
    pause();
    el('error').textContent = 'The recording could not load. Reopen the player to try again.';
    el('error').hidden = false;
  };
  sound.onended = () => {
    if (mode.value === 'piece' || mode.value === 'line') {
      go(mode.value === 'piece' ? 0 : start(loopStart * 4));
      begin();
    } else if (mode.value === 'all' && part < pieces.length - 1) {
      selectPiece(part + 1, true);
    } else pause();
  };

  tabs.forEach((button, index) => {
    button.onclick = () => { if (index !== part) selectPiece(index, playing()); };
  });
  recordings.forEach(button => {
    button.onclick = () => selectRecording(button.dataset.recording);
  });
  el('play').onclick = toggle;
  el('restart').onclick = () => go(0);
  el('prev').onclick = () => go(start(Math.max(0, lineAt(current()) - 1) * 4));
  el('nextLine').onclick = () => go(start(Math.min(7, lineAt(current()) + 1) * 4));
  passage.onchange = () => go(start(+passage.value * 4));
  rail.oninput = () => go(+rail.value);
  mode.onchange = () => {
    loopStart = lineAt(current());
    mode.parentNode.classList.toggle('repeating', ['piece', 'line'].includes(mode.value));
    if (mode.value === 'line') go(start(loopStart * 4));
  };
  rate.onchange = () => {
    sound.defaultPlaybackRate = +rate.value;
    sound.playbackRate = +rate.value;
    if (countTimer) { stopCount(); countIn(); }
  };
  lead.onclick = () => {
    lead.setAttribute('aria-pressed', String(lead.getAttribute('aria-pressed') !== 'true'));
    if (countTimer) begin();
  };
  const full = el('full');
  if (document.fullscreenEnabled) {
    full.hidden = false;
    full.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch { full.hidden = true; }
    };
    document.onfullscreenchange = () => {
      const inside = !!document.fullscreenElement;
      full.title = inside ? 'Exit full screen' : 'Full screen';
      full.setAttribute('aria-label', full.title);
      full.querySelector('use').setAttribute('href', inside ? '#shrink' : '#expand');
      layout();
    };
  }
  window.addEventListener('resize', layout);
  document.addEventListener('visibilitychange', sync);
  // After a mouse seek, Space should play from the new position. Keep keyboard
  // activation on focused buttons and inputs intact for keyboard navigation.
  document.addEventListener('click', e => {
    if (e.detail && e.target.closest('.measure, nav button, [data-recording], #prev, #nextLine, #restart, #lead')) {
      e.target.closest('button').blur();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.matches('select, input')) return;
    if (e.code === 'Space' && !e.target.matches('button')) {
      e.preventDefault();
      if (!e.repeat) toggle();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      go(start(clamp(barAt(current()) + (e.key === 'ArrowRight' ? 1 : -1), 0, total - 1)));
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(0);
    }
  });
  selectPiece(0, false);
})();
