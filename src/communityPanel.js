import * as THREE from 'three';
import { community } from './community.js';
import { CAR_BODIES } from './car.js';

/* Community screens: browse posted tracks, open one for its stats and
   leaderboard, race it, and post your own circuit from the drawing board. */

const SCENERY_NAMES = { normal: 'Parkland', daytona: 'Daytona stands', mountain: 'Mountain cliff' };

const fmt = (t) => {
  if (!Number.isFinite(t)) return '--:--.---';
  // work in whole milliseconds so 26.912 never prints as 26.911
  const total = Math.round(t * 1000);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const ms = total % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
};

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ms).toLocaleDateString();
}

const carName = (id) => (CAR_BODIES.find((b) => b.id === id) || { name: id || '—' }).name;

/* Draw a circuit outline into a canvas: smooth loop, start line and placed items.
   opts: { jumps, hills, boosts, sectors, pad } */
export function drawTrackThumb(canvas, pts, opts = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!pts || pts.length < 3) return;

  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, 0, p.z)), true, 'catmullrom', 0.5);
  const dense = curve.getSpacedPoints(240);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of dense) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const pad = opts.pad ?? 14;
  const k = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1));
  const ox = (w - (maxX - minX) * k) / 2;
  const oy = (h - (maxZ - minZ) * k) / 2;
  const P = dense.map((p) => ({ x: (p.x - minX) * k + ox, y: (p.z - minZ) * k + oy }));
  const at = (u) => P[Math.floor((((u % 1) + 1) % 1) * (P.length - 1))];

  const line = (from, to) => {
    g.beginPath();
    for (let i = from; i <= to; i++) {
      const p = P[i];
      if (i === from) g.moveTo(p.x, p.y);
      else g.lineTo(p.x, p.y);
    }
  };
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = 7;
  line(0, P.length - 1);
  g.stroke();
  if (opts.sectors) {
    const colors = ['#ff8a4a', '#e9e6df', '#7fc8ff'];
    for (let s = 0; s < 3; s++) {
      g.strokeStyle = colors[s];
      g.lineWidth = 3.2;
      line(Math.floor((s * (P.length - 1)) / 3), Math.floor(((s + 1) * (P.length - 1)) / 3));
      g.stroke();
    }
  } else {
    g.strokeStyle = '#e9e6df';
    g.lineWidth = 3;
    line(0, P.length - 1);
    g.stroke();
  }

  for (const u of opts.jumps || []) {
    const p = at(u);
    g.fillStyle = '#f2c230';
    g.fillRect(p.x - 2.5, p.y - 2.5, 5, 5);
  }
  for (const u of opts.boosts || []) {
    const p = at(u);
    g.fillStyle = '#5ef0ff';
    g.beginPath();
    g.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
    g.fill();
  }
  for (const hl of opts.hills || []) {
    const p = at(hl.u);
    const s = 3 + hl.h * 0.22;
    g.fillStyle = '#d9b77a';
    g.beginPath();
    g.moveTo(p.x - s, p.y + s * 0.6);
    g.lineTo(p.x, p.y - s);
    g.lineTo(p.x + s, p.y + s * 0.6);
    g.closePath();
    g.fill();
  }
  const s0 = P[0];
  g.fillStyle = '#ff5a1f';
  g.fillRect(s0.x - 3.5, s0.y - 3.5, 7, 7);
}

/* A track link is the address of the game with #track=<id> at the end. */
const trackLink = (id) => `${window.location.origin}${window.location.pathname}#track=${id}`;
export const linkedTrack = () => /^#track=([a-z0-9_-]{4,40})$/i.exec(window.location.hash)?.[1] || null;

/* The address follows the open track, without a new step for the browser's Back button. */
function setAddress(id) {
  if (!id && !linkedTrack()) return;
  const { pathname, search } = window.location;
  window.history.replaceState(null, '', `${pathname}${search}${id ? `#track=${id}` : ''}`);
}

export function createCommunityPanel({ onRace, getDriverName, setDriverName, onClose = () => {} }) {
  const $ = (id) => document.getElementById(id);
  const panel = $('communityPanel');
  const panelCard = panel.querySelector('.party-card');
  const listView = $('communityList');
  const detailView = $('communityDetail');
  const titleEl = $('communityTitle');
  const eyebrowEl = $('communityEyebrow');
  const sortSeg = $('communitySort');
  const searchEl = $('communitySearch');
  const statusEl = $('communityStatus');
  const grid = $('trackGrid');
  const ownerForm = $('ownerForm');
  const ownerKey = $('ownerKey');
  const ownerRow = $('ownerRow');
  const uploadRow = $('communityUpload');
  const uploadText = uploadRow.querySelector('span');
  const btnUpload = uploadRow.querySelector('button');
  const postPanel = $('postPanel');
  const postForm = $('postForm');
  const postName = $('postName');
  const postDriver = $('postDriver');
  const postMsg = $('postMsg');
  const postNote = $('postNote');
  const btnPostSubmit = $('btnPostSubmit');
  const postPreview = $('postPreview');

  let sort = 'new';
  let searchTimer = 0;
  let loadToken = 0;
  let pending = null; // the layout waiting to be posted

  function setStatus(text, kind = '') {
    statusEl.textContent = text;
    statusEl.className = `form-msg${kind ? ` is-${kind}` : ''}`;
  }

  function modeNote() {
    return community.mode === 'local'
      ? 'No game server answered, so tracks and times are saved on this device only.'
      : '';
  }

  /* ── Track list ───────────────────────────────────────── */

  async function loadList() {
    const token = ++loadToken;
    setStatus('Loading tracks…');
    try {
      const { tracks, owner } = await community.list(sort, searchEl.value.trim());
      if (token !== loadToken) return;
      ownerRow.hidden = !owner;
      if (owner) ownerForm.hidden = true;
      renderList(tracks);
      showWaiting();
      const note = modeNote();
      if (!tracks.length) {
        setStatus(sort === 'mine'
          ? 'You have not posted a track yet. Draw one, then press Post track on the board.'
          : `No tracks yet. Be the first: draw a circuit and press Post track. ${note}`.trim());
      } else {
        setStatus(note, note ? 'warn' : '');
      }
    } catch (err) {
      if (token !== loadToken) return;
      grid.innerHTML = '';
      setStatus(`Could not load tracks: ${err.message}`, 'bad');
    }
  }

  ownerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await community.ownerSignIn(ownerKey.value);
      ownerKey.value = '';
      await loadList();
    } catch (err) {
      setStatus(err.message, 'bad');
    }
  });
  ownerRow.querySelector('button').addEventListener('click', async () => {
    await community.ownerSignOut().catch((err) => setStatus(err.message, 'bad'));
    loadList();
  });

  function showWaiting() {
    const n = community.waiting();
    uploadRow.hidden = !n;
    uploadText.textContent = n === 1
      ? 'One track you posted before is only on this device.'
      : `${n} tracks you posted before are only on this device.`;
    btnUpload.textContent = n === 1 ? 'Share it with everyone' : 'Share them with everyone';
  }

  btnUpload.addEventListener('click', async () => {
    btnUpload.disabled = true;
    let problem = '';
    try {
      await community.uploadWaiting();
    } catch (err) {
      problem = err.message;
    }
    btnUpload.disabled = false;
    await loadList();
    if (problem) setStatus(`Could not share every track: ${problem}`, 'bad');
  });

  function renderList(tracks) {
    grid.innerHTML = '';
    for (const t of tracks) {
      const li = document.createElement('li');
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'track-card';
      const thumb = document.createElement('canvas');
      thumb.className = 'track-thumb';
      const items = [
        t.counts.hills ? `${t.counts.hills} hill${t.counts.hills > 1 ? 's' : ''}` : '',
        t.counts.jumps ? `${t.counts.jumps} jump${t.counts.jumps > 1 ? 's' : ''}` : '',
        t.counts.boosts ? `${t.counts.boosts} boost${t.counts.boosts > 1 ? 's' : ''}` : '',
      ].filter(Boolean).join(' · ');
      const info = document.createElement('div');
      info.className = 'track-info';
      info.innerHTML = `
        <b>${esc(t.name)}</b>
        <span class="by">by ${esc(t.author)} · ${ago(t.createdAt)}</span>
        <span class="tags"><i>${esc(SCENERY_NAMES[t.scenery] || t.scenery)}</i>${t.lapLen ? `<i>${(t.lapLen / 1000).toFixed(2)} km</i>` : ''}${items ? `<i>${esc(items)}</i>` : ''}</span>
        <span class="track-best">${t.bestLap ? `<em>Best</em> ${fmt(t.bestLap)} <small>${esc(t.bestDriver)}</small>` : '<em>No times yet</em>'}</span>
        <span class="track-runs">${t.runs} run${t.runs === 1 ? '' : 's'} · ${t.drivers} driver${t.drivers === 1 ? '' : 's'}</span>`;
      card.append(thumb, info);
      card.addEventListener('click', () => openTrack(t.id));
      li.appendChild(card);
      grid.appendChild(li);
      requestAnimationFrame(() => drawTrackThumb(thumb, t.pts, { pad: 10 }));
    }
  }

  sortSeg.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => {
      sort = b.dataset.sort;
      sortSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('is-active', x === b));
      loadList();
    });
  });
  searchEl.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadList, 220);
  });

  /* ── Track page ───────────────────────────────────────── */

  async function openTrack(id) {
    panel.hidden = false;
    listView.hidden = true;
    detailView.hidden = false;
    eyebrowEl.textContent = 'Community track';
    titleEl.textContent = 'Loading…';
    detailView.innerHTML = '<p class="form-msg">Loading track…</p>';
    const token = ++loadToken;
    try {
      const data = await community.get(id);
      if (token !== loadToken) return;
      // a track that is only on this device has no link for other drivers
      setAddress(community.mode === 'online' ? data.track.id : null);
      renderDetail(data);
    } catch (err) {
      if (token !== loadToken) return;
      titleEl.textContent = 'Track';
      detailView.innerHTML = `<p class="form-msg is-bad">Could not load the track: ${esc(err.message)}</p>`;
      addBack();
    }
  }

  function addBack() {
    const back = document.createElement('button');
    back.className = 'btn ghost small-btn detail-back';
    back.textContent = 'All tracks';
    back.addEventListener('click', showList);
    detailView.prepend(back);
  }

  /* A removal cannot be undone, so the button asks once more before it acts. */
  function removeButton(label, question, act) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small-btn remove-btn';
    btn.textContent = label;
    let timer = 0;
    const calm = () => {
      clearTimeout(timer);
      timer = 0;
      btn.textContent = label;
      btn.classList.remove('is-sure');
    };
    btn.addEventListener('click', async () => {
      if (!timer) {
        btn.textContent = question;
        btn.classList.add('is-sure');
        timer = setTimeout(calm, 4000);
        return;
      }
      calm();
      btn.disabled = true;
      try {
        await act();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = err.message;
        setTimeout(calm, 4000);
      }
    });
    return btn;
  }

  function shareButton(id) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn share-btn';
    btn.textContent = 'Copy link';
    let timer = 0;
    btn.addEventListener('click', async () => {
      const link = trackLink(id);
      try {
        await navigator.clipboard.writeText(link);
        btn.textContent = 'Link copied';
        clearTimeout(timer);
        timer = setTimeout(() => { btn.textContent = 'Copy link'; }, 2000);
      } catch {
        // the browser does not let the page copy: show the link so the driver can
        const field = document.createElement('input');
        field.className = 'share-link';
        field.readOnly = true;
        field.value = link;
        field.setAttribute('aria-label', 'Link to this track');
        btn.parentElement.after(field);
        btn.remove();
        field.select();
      }
    });
    return btn;
  }

  function renderDetail({ track, stats, leaderboard, recent, owner }) {
    titleEl.textContent = track.name;
    const ideal = stats.bestSectors.every((t) => t != null) ? stats.bestSectors.reduce((a, b) => a + b, 0) : null;
    const lead = leaderboard[0]?.best;
    const rows = leaderboard.map((r, i) => `
      <tr class="${r.mine ? 'is-me' : ''}">
        <td class="rank">${i + 1}</td>
        <td class="drv">${esc(r.driver)}${r.mine ? ' <small>you</small>' : ''}</td>
        <td>${esc(carName(r.car))}</td>
        <td class="time">${fmt(r.best)}</td>
        ${[0, 1, 2].map((k) => {
          const t = r.sectors?.[k];
          const top = t != null && t === stats.bestSectors[k];
          return `<td class="sec${top ? ' is-purple' : ''}">${t == null ? '—' : t.toFixed(3)}</td>`;
        }).join('')}
        <td class="gap">${i === 0 ? '—' : `+${(r.best - lead).toFixed(3)}`}</td>
        ${owner ? `<td data-run="${esc(r.id)}"></td>` : ''}
      </tr>`).join('');
    const recentRows = recent.map((r) => `
      <li><b>${esc(r.driver)}</b><span>${esc(carName(r.car))}</span><em>${fmt(r.best)}</em><i>${ago(r.createdAt)}</i>${owner ? `<u data-run="${esc(r.id)}"></u>` : ''}</li>`).join('');

    detailView.innerHTML = `
      <div class="detail-top">
        <canvas class="detail-thumb"></canvas>
        <div class="detail-meta">
          <p class="by">by <b>${esc(track.author)}</b> · posted ${ago(track.createdAt)}</p>
          <p class="tags"><i>${esc(SCENERY_NAMES[track.scenery] || track.scenery)}</i>${track.lapLen ? `<i>${(track.lapLen / 1000).toFixed(2)} km lap</i>` : ''}<i>${track.counts.hills} hills</i><i>${track.counts.jumps} jumps</i><i>${track.counts.boosts} boosts</i></p>
          <p class="legend"><i class="s1"></i>Sector 1 <i class="s2"></i>Sector 2 <i class="s3"></i>Sector 3</p>
          <div class="detail-actions"><button type="button" class="btn primary race-btn">Race this track</button></div>
        </div>
      </div>
      <div class="stat-tiles">
        <div><span>Runs</span><b>${stats.runs}</b></div>
        <div><span>Drivers</span><b>${stats.drivers}</b></div>
        <div><span>Lap record</span><b>${fmt(stats.bestLap)}</b><small>${esc(stats.bestDriver || '')}</small></div>
        <div><span>Average best</span><b>${fmt(stats.avgBest)}</b></div>
        <div><span>Best 3-lap race</span><b>${fmt(stats.bestRace)}</b></div>
        <div><span>Top speed</span><b>${stats.topSpeed ? `${stats.topSpeed}<small> km/h</small>` : '—'}</b></div>
      </div>
      <p class="eyebrow">Best sectors (ideal lap ${fmt(ideal)})</p>
      <div class="sector-tiles">
        ${[0, 1, 2].map((k) => `<div class="is-purple"><span>S${k + 1}</span><b>${stats.bestSectors[k] == null ? '--.---' : stats.bestSectors[k].toFixed(3)}</b></div>`).join('')}
      </div>
      <p class="eyebrow">Leaderboard</p>
      ${leaderboard.length ? `<div class="board-wrap"><table class="leaderboard">
        <thead><tr><th>#</th><th>Driver</th><th>Car</th><th>Best lap</th><th>S1</th><th>S2</th><th>S3</th><th>Gap</th>${owner ? '<th></th>' : ''}</tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<p class="party-note">No times yet. Race it to set the first lap record.</p>'}
      ${recent.length ? `<p class="eyebrow">Recent runs</p><ul class="recent-runs${owner ? ' has-remove' : ''}">${recentRows}</ul>` : ''}
      <p class="party-note">${esc(modeNote())}</p>`;
    addBack();
    detailView.querySelector('.race-btn').addEventListener('click', () => {
      close(false);
      onRace(track);
    });
    if (community.mode === 'online') detailView.querySelector('.detail-actions').append(shareButton(track.id));
    if (track.mine || owner) {
      detailView.querySelector('.detail-meta').append(removeButton('Delete track', 'Delete it for everyone?', async () => {
        await community.removeTrack(track.id);
        showList();
      }));
    }
    for (const cell of detailView.querySelectorAll('[data-run]')) {
      cell.append(removeButton('Remove', 'Sure?', async () => {
        await community.removeRun(track.id, cell.dataset.run);
        const top = panelCard.scrollTop;
        await openTrack(track.id);
        panelCard.scrollTop = top;
      }));
    }
    const thumb = detailView.querySelector('.detail-thumb');
    requestAnimationFrame(() => drawTrackThumb(thumb, track.layout.pts, {
      jumps: track.layout.jumps, hills: track.layout.hills, boosts: track.layout.boosts, sectors: true, pad: 16,
    }));
  }

  function showList() {
    setAddress(null);
    listView.hidden = false;
    detailView.hidden = true;
    eyebrowEl.textContent = '';
    titleEl.textContent = 'Community tracks';
    loadList();
  }

  function open() {
    panel.hidden = false;
    showList();
  }

  /* The owner opens the page with #owner at the end of the address. */
  function openOwner() {
    open();
    ownerForm.hidden = false;
    ownerKey.focus();
  }

  function close(notify = true) {
    panel.hidden = true;
    setAddress(null);
    loadToken++;
    if (notify) onClose();
  }

  $('btnCommunityClose').addEventListener('click', () => {
    if (!detailView.hidden) showList();
    else close();
  });

  /* ── Posting ──────────────────────────────────────────── */

  function openPost(layout, lapLen, onPosted) {
    pending = { layout, lapLen, onPosted };
    postPanel.hidden = false;
    postMsg.textContent = '';
    postMsg.className = 'form-msg';
    postName.value = '';
    postDriver.value = getDriverName() || '';
    btnPostSubmit.disabled = false;
    postNote.textContent = 'Other drivers can race it and their lap times show on its page.';
    community.probe().then(() => {
      const note = modeNote();
      if (note) postNote.textContent = note;
    });
    requestAnimationFrame(() => {
      drawTrackThumb(postPreview, layout.pts, { jumps: layout.jumps, hills: layout.hills, boosts: layout.boosts, sectors: true });
      postName.focus();
    });
  }

  function closePost() {
    postPanel.hidden = true;
    pending = null;
  }

  postForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pending) return;
    const name = postName.value.trim();
    const author = postDriver.value.trim();
    if (name.length < 2) {
      postMsg.textContent = 'Give the track a name (2 letters or more).';
      postMsg.className = 'form-msg';
      return;
    }
    if (!author) {
      postMsg.textContent = 'Enter a driver name.';
      postMsg.className = 'form-msg';
      return;
    }
    btnPostSubmit.disabled = true;
    postMsg.textContent = 'Posting…';
    postMsg.className = 'form-msg';
    try {
      setDriverName(author);
      const { track } = await community.post({ name, author, layout: pending.layout, lapLen: pending.lapLen });
      const done = pending.onPosted;
      closePost();
      done?.(track);
    } catch (err) {
      postMsg.textContent = err.message || 'Could not post the track.';
      btnPostSubmit.disabled = false;
    }
  });
  $('btnPostClose').addEventListener('click', closePost);

  return {
    open,
    openOwner,
    close,
    openTrack,
    openPost,
    closePost,
    get isOpen() { return !panel.hidden; },
    get isPostOpen() { return !postPanel.hidden; },
    get inDetail() { return !panel.hidden && !detailView.hidden; },
    showList,
  };
}
