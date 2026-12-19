// Swarm: a personal P2P movie and series player.
// Streams video from torrents you add yourself (magnet links or .torrent files)
// using WebTorrent in the browser. No catalog or index is bundled.
import WebTorrent from './vendor/webtorrent.min.js'

// ---------- constants ----------
const TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.files.fm:7073/announce'
]
const VIDEO_RE = /\.(mp4|m4v|webm|mov|mkv|ogv)$/i
const SUB_RE = /\.(srt|vtt)$/i
const PLAYABLE_RE = /\.(mp4|m4v|webm|mov|ogv)$/i // mkv usually won't play on iOS
const LIB_KEY = 'swarm.library.v1'
const PROG_KEY = 'swarm.progress.v1'
const SEEDED_KEY = 'swarm.demosSeeded.v1'

// Public domain / Creative Commons demo titles (Blender Foundation open movies),
// served by webtorrent.io with WebRTC trackers and an HTTP web seed.
const WT = '&tr=wss%3A%2F%2Ftracker.btorrent.xyz&tr=wss%3A%2F%2Ftracker.fastcast.nz&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F'
const demoMagnet = (hash, dn, xs) =>
  `magnet:?xt=urn:btih:${hash}&dn=${dn}${WT}&xs=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F${xs}.torrent`
const DEMOS = {
  sintel: demoMagnet('08ada5a7a6183aae1e09d831df6748d566095a10', 'Sintel', 'sintel'),
  bbb: demoMagnet('dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c', 'Big+Buck+Bunny', 'big-buck-bunny'),
  tos: demoMagnet('209c8226b299b308beaf2b9cd3fb49212dbd13ec', 'Tears+of+Steel', 'tears-of-steel'),
  cosmos: demoMagnet('c9e15763f722f23e98a29decdfae341b98d53056', 'Cosmos+Laundromat', 'cosmos-laundromat')
}
function demoLibrary () {
  const now = Date.now()
  return [
    { id: uid(), kind: 'movie', title: 'Sintel', year: '2010', hue: 12, addedAt: now, demo: true, src: { magnet: DEMOS.sintel } },
    { id: uid(), kind: 'movie', title: 'Tears of Steel', year: '2012', hue: 200, addedAt: now - 1, demo: true, src: { magnet: DEMOS.tos } },
    {
      id: uid(), kind: 'series', title: 'Blender Open Movies', year: '2008–2015', hue: 280, addedAt: now - 2, demo: true,
      episodes: [
        { id: uid(), s: 1, e: 1, title: 'Big Buck Bunny', src: { magnet: DEMOS.bbb } },
        { id: uid(), s: 1, e: 2, title: 'Sintel', src: { magnet: DEMOS.sintel } },
        { id: uid(), s: 1, e: 3, title: 'Tears of Steel', src: { magnet: DEMOS.tos } },
        { id: uid(), s: 2, e: 1, title: 'Cosmos Laundromat', src: { magnet: DEMOS.cosmos } }
      ]
    }
  ]
}

// ---------- small helpers ----------
function uid () { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4) }
const $ = (sel, root = document) => root.querySelector(sel)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
function fmtBytes (n) {
  if (!n) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`
}
function fmtTime (s) {
  s = Math.max(0, Math.floor(s || 0))
  const h = Math.floor(s / 3600); const m = Math.floor(s % 3600 / 60); const sec = s % 60
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0')
}
function toast (msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show')
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms)
}
function cleanTitle (name) {
  return name
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .replace(/[._]+/g, ' ')
    .replace(/\b(S\d{1,2}(E\d{1,3})?|Season \d+)\b.*$/i, '')
    .replace(/\b(19|20)\d{2}\b.*$/, '')
    .replace(/\b(2160p|1080p|720p|480p|x26[45]|h\.?26[45]|hevc|web[- ]?dl|webrip|bluray|brrip|hdrip)\b.*$/i, '')
    .replace(/[[(].*$/, '')
    .replace(/\s+/g, ' ').trim() || name
}
function guessYear (name) { const m = name.match(/\b(19[2-9]\d|20[0-4]\d)\b/); return m ? m[1] : '' }
// Parse season/episode numbers out of a file path: S01E02, 1x02, "Season 1/Episode 2", "E02".
function parseEpisode (path) {
  const p = path.replace(/[._]/g, ' ')
  let m = p.match(/\bS(\d{1,2})\s?E(\d{1,3})\b/i) || p.match(/\b(\d{1,2})x(\d{1,3})\b/)
  if (m) return { s: +m[1], e: +m[2] }
  const sm = p.match(/\bSeason\s?(\d{1,2})\b/i)
  const em = p.match(/\b(?:Episode|Ep|E)\s?(\d{1,3})\b/i)
  if (em) return { s: sm ? +sm[1] : 1, e: +em[1] }
  return null
}
function hueFor (s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
function posterStyle (item) {
  if (item.poster) return `background-image:url('${esc(item.poster)}')`
  const h = item.hue ?? hueFor(item.title)
  return `background-image:linear-gradient(150deg,hsl(${h} 70% 45%),hsl(${(h + 50) % 360} 60% 18%))`
}

// ---------- storage ----------
const store = {
  lib () { try { return JSON.parse(localStorage.getItem(LIB_KEY)) || [] } catch { return [] } },
  saveLib (lib) { localStorage.setItem(LIB_KEY, JSON.stringify(lib)) },
  prog () { try { return JSON.parse(localStorage.getItem(PROG_KEY)) || {} } catch { return {} } },
  saveProg (p) { localStorage.setItem(PROG_KEY, JSON.stringify(p)) }
}
let library = store.lib()
if (!localStorage.getItem(SEEDED_KEY)) {
  library = [...library, ...demoLibrary()]
  store.saveLib(library)
  localStorage.setItem(SEEDED_KEY, '1')
}
// Items opened from Browse but not saved to the library yet.
const TEMP_KEY = 'swarm.browseItems.v1'
const tempItems = (() => { try { return JSON.parse(localStorage.getItem(TEMP_KEY)) || {} } catch { return {} } })()
function rememberTemp (item) {
  tempItems[item.id] = item
  const keys = Object.keys(tempItems); if (keys.length > 60) delete tempItems[keys[0]]
  localStorage.setItem(TEMP_KEY, JSON.stringify(tempItems))
}
const findItem = id => library.find(i => i.id === id) || tempItems[id]
const progKey = (itemId, epId) => epId ? `${itemId}:${epId}` : itemId
function getProg (itemId, epId) { return store.prog()[progKey(itemId, epId)] }
function setProg (itemId, epId, t, d) {
  const p = store.prog()
  p[progKey(itemId, epId)] = { t, d, at: Date.now(), done: d > 0 && t / d > 0.93 }
  store.saveProg(p)
}

// Cache .torrent metadata in IndexedDB so reopening a magnet doesn't have to
// fetch metadata from peers again (much faster on mobile).
const idb = {
  _db: null,
  open () {
    if (this._db) return this._db
    this._db = new Promise((resolve, reject) => {
      const r = indexedDB.open('swarm', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('torrents')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    return this._db
  },
  async get (k) {
    const db = await this.open()
    return new Promise(resolve => {
      const r = db.transaction('torrents').objectStore('torrents').get(k)
      r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(undefined)
    })
  },
  async set (k, v) {
    const db = await this.open()
    return new Promise(resolve => {
      const tx = db.transaction('torrents', 'readwrite'); tx.objectStore('torrents').put(v, k)
      tx.oncomplete = resolve; tx.onerror = resolve
    })
  }
}
function infoHashOf (src) {
  if (src.infoHash) return src.infoHash.toLowerCase()
  const m = (src.magnet || '').match(/btih:([a-f0-9]{40})/i)
  return m ? m[1].toLowerCase() : null
}

// ---------- WebTorrent client + service worker ----------
let client = null
let swReady = null
function getClient () {
  if (client) return client
  client = new WebTorrent()
  client.on('error', err => { console.error(err); toast('Torrent error: ' + (err.message || err)) })
  return client
}
function ensureServer () {
  if (swReady) return swReady
  swReady = (async () => {
    if (!('serviceWorker' in navigator)) throw new Error('This browser has no service worker support, so streaming is unavailable.')
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' })
    await navigator.serviceWorker.ready
    const worker = reg.active || reg.waiting || reg.installing
    if (worker && worker.state !== 'activated') {
      await new Promise(resolve => worker.addEventListener('statechange', function h () {
        if (worker.state === 'activated') { worker.removeEventListener('statechange', h); resolve() }
      }))
    }
    getClient().createServer({ controller: reg })
    return reg
  })()
  swReady.catch(() => { swReady = null })
  return swReady
}

// Add (or reuse) a torrent and resolve once metadata is ready.
async function openTorrent (src, { deselect = true } = {}) {
  const c = getClient()
  const hash = infoHashOf(src)
  let existing = hash && await c.get(hash)
  if (existing) {
    if (!existing.metadata && !existing.ready) await new Promise(r => existing.once('metadata', r))
    return existing
  }
  let torrentId = src.magnet || src.torrentUrl
  if (src.torrent) torrentId = new Uint8Array(src.torrent)
  else {
    const cached = (hash && await idb.get(hash)) || (src.torrentUrl && await idb.get('url:' + src.torrentUrl))
    if (cached) torrentId = new Uint8Array(cached)
  }
  return new Promise((resolve, reject) => {
    let t
    try {
      t = c.add(torrentId, { announce: TRACKERS, deselect }, torrent => resolve(torrent))
    } catch (err) { return reject(err) }
    t.once('error', reject)
    t.once('metadata', () => {
      if (!t.torrentFile) return
      const buf = t.torrentFile.buffer.slice(t.torrentFile.byteOffset, t.torrentFile.byteOffset + t.torrentFile.byteLength)
      idb.set(t.infoHash, buf)
      if (src.torrentUrl) idb.set('url:' + src.torrentUrl, buf)
    })
  })
}
// Pause other torrents so bandwidth goes to what you're watching.
function focusTorrent (torrent) {
  for (const t of client?.torrents || []) {
    if (t !== torrent) { t.files.forEach(f => f.deselect()); t.pause() }
  }
  torrent.resume()
}

function pickMainVideo (files) {
  const vids = files.filter(f => VIDEO_RE.test(f.name) && !/sample/i.test(f.name))
  const pool = vids.length ? vids : files.filter(f => VIDEO_RE.test(f.name))
  const playable = pool.filter(f => PLAYABLE_RE.test(f.name))
  return (playable.length ? playable : pool).sort((a, b) => b.length - a.length)[0]
}
function subtitleFilesFor (files, videoFile) {
  const subs = files.filter(f => SUB_RE.test(f.name))
  const dir = videoFile.path.replace(/[^/\\]*$/, '')
  const base = videoFile.name.replace(/\.[^.]+$/, '').toLowerCase()
  // Prefer subs that share the video's base name or folder; otherwise all of them.
  const near = subs.filter(f => f.name.toLowerCase().startsWith(base) || f.path.startsWith(dir + 'Sub') || f.path.startsWith(dir))
  return (near.length ? near : subs).slice(0, 40)
}
function subLabel (name, videoName) {
  const base = videoName.replace(/\.[^.]+$/, '')
  let label = name.replace(/\.(srt|vtt)$/i, '')
  if (label.startsWith(base)) label = label.slice(base.length).replace(/^[ ._-]+/, '')
  return label || 'Subtitles'
}
function srtToVtt (text) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (/^WEBVTT/.test(text)) return text
  return 'WEBVTT\n\n' + text
    .replace(/^\d+\n(?=\d{2}:\d{2})/gm, '')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
}
function langCode (label) {
  const m = label.toLowerCase().match(/\b([a-z]{2})(?:[-_][a-z]{2})?\b/)
  return m ? m[1] : 'und'
}

// ---------- routing ----------
const view = $('#view')
let cleanup = null
function route () {
  if (cleanup) { try { cleanup() } catch (e) { console.error(e) } cleanup = null }
  const [, page, a, b] = location.hash.split('/')
  document.querySelectorAll('.tabs a').forEach(el => el.classList.toggle('active', el.dataset.tab === (page || 'home')))
  window.scrollTo(0, 0)
  if (page === 'movies') return renderGrid('movie')
  if (page === 'series' && a) return renderSeries(a)
  if (page === 'series') return renderGrid('series')
  if (page === 'watch') return renderPlayer(a, b)
  if (page === 'browse') return renderBrowse(decodeURIComponent(a || ''), decodeURIComponent(b || ''))
  if (page === 'ia' && a) return renderIAItem(decodeURIComponent(a))
  return renderHome()
}
window.addEventListener('hashchange', route)

// ---------- views ----------
function itemCard (item, { wide = false, sub = '', progress = null, href = null } = {}) {
  const link = href || (item.kind === 'series' ? `#/series/${item.id}` : `#/watch/${item.id}`)
  const count = item.kind === 'series' ? `${item.episodes.length} ep` : ''
  return `<a class="card" href="${link}">
    <div class="poster ${wide ? 'wide' : ''}" style="${posterStyle(item)}">
      <span class="badge">${item.kind === 'series' ? 'Series' : 'Movie'}${item.demo ? ' · demo' : ''}</span>
      <span class="ptitle">${esc(item.title)}</span>
      ${progress != null ? `<div class="bar"><i style="width:${Math.min(100, progress * 100).toFixed(1)}%"></i></div>` : ''}
    </div>
    <div class="meta">${esc(sub || [item.year, count].filter(Boolean).join(' · ') || ' ')}</div>
  </a>`
}

function continueWatching () {
  const prog = store.prog()
  const out = []
  for (const item of library) {
    if (item.kind === 'movie') {
      const p = prog[item.id]
      if (p && !p.done && p.t > 5) out.push({ item, p, href: `#/watch/${item.id}`, sub: `${fmtTime(p.t)} of ${fmtTime(p.d)}` })
    } else {
      // Latest-watched episode; if finished, suggest the next one.
      let best = null
      const eps = sortedEpisodes(item)
      eps.forEach((ep, idx) => {
        const p = prog[progKey(item.id, ep.id)]
        if (p && (!best || p.at > best.p.at)) best = { ep, p, idx }
      })
      if (!best) continue
      let { ep, p } = best
      if (p.done) {
        const next = eps[best.idx + 1]
        if (!next) continue
        ep = next; p = { t: 0, d: 0, at: p.at }
      } else if (p.t <= 5) continue
      out.push({ item, p, href: `#/watch/${item.id}/${ep.id}`, sub: `S${ep.s} E${ep.e} · ${ep.title || ''}` })
    }
  }
  return out.sort((x, y) => y.p.at - x.p.at)
}

function renderHome () {
  const cw = continueWatching()
  const movies = library.filter(i => i.kind === 'movie').sort((a, b) => b.addedAt - a.addedAt)
  const series = library.filter(i => i.kind === 'series').sort((a, b) => b.addedAt - a.addedAt)
  view.innerHTML = `
    ${cw.length ? `<h2>Continue watching</h2><div class="rowscroll">${cw.map(c => itemCard(c.item, { wide: true, sub: c.sub, progress: c.p.d ? c.p.t / c.p.d : 0, href: c.href })).join('')}</div>` : ''}
    <h2>Movies</h2>
    ${movies.length ? `<div class="rowscroll">${movies.map(m => itemCard(m, { progress: progressOf(m) })).join('')}</div>` : emptyBox('No movies yet.')}
    <h2>Series</h2>
    ${series.length ? `<div class="rowscroll">${series.map(s => itemCard(s)).join('')}</div>` : emptyBox('No series yet.')}
    <h2>Free classics <a href="#/browse" class="muted small" style="font-weight:400">See all ›</a></h2>
    <div class="rowscroll" id="homeIA"><div class="muted small">Loading…</div></div>
    <h2>Classic TV <a href="#/browse/tv" class="muted small" style="font-weight:400">See all ›</a></h2>
    <div class="rowscroll" id="homeTV"><div class="muted small">Loading…</div></div>
    <div class="note">Add your own torrents with <b>＋ Add</b>. Video streams while it downloads. In a browser, Swarm can only reach peers that support WebRTC (WebTorrent peers) or torrents that include a web seed. The demo titles are Blender Foundation open movies (Creative Commons).</div>
  `
  fillHomeRow('#homeIA', 'films')
  fillHomeRow('#homeTV', 'tv')
}
function iaCard (d) {
  return `<a class="card" href="#/ia/${encodeURIComponent(d.identifier)}">
    <div class="poster" style="background-image:url('${iaThumb(d.identifier)}'),linear-gradient(150deg,hsl(${hueFor(d.identifier)} 50% 35%),#111)"><span class="ptitle">${esc(iaTitle(d))}</span></div>
    <div class="meta">${esc(iaYear(d) || ' ')}</div></a>`
}
async function fillHomeRow (sel, catId) {
  try {
    const { docs } = await iaSearch(IA_CATS.find(c => c.id === catId), '', 1)
    const el = $(sel); if (el) el.innerHTML = docs.slice(0, 18).map(iaCard).join('')
  } catch { const el = $(sel); if (el) el.innerHTML = '<div class="muted small">Offline: can\'t reach the Internet Archive.</div>' }
}
function progressOf (item) { const p = getProg(item.id); return p && p.d ? p.t / p.d : null }
function emptyBox (msg) {
  return `<div class="empty"><b>${esc(msg)}</b><p>Paste a magnet link or pick a .torrent file.</p><button class="btn primary" onclick="document.getElementById('addBtn').click()">＋ Add</button></div>`
}
function renderGrid (kind) {
  const items = library.filter(i => i.kind === kind).sort((a, b) => a.title.localeCompare(b.title))
  view.innerHTML = `<h1>${kind === 'movie' ? 'Movies' : 'Series'}</h1>
    ${items.length ? `<div class="grid">${items.map(i => itemCard(i, { progress: kind === 'movie' ? progressOf(i) : null })).join('')}</div>` : emptyBox(`No ${kind === 'movie' ? 'movies' : 'series'} yet.`)}`
}
function sortedEpisodes (item) { return [...item.episodes].sort((a, b) => a.s - b.s || a.e - b.e) }

function renderSeries (id) {
  const item = findItem(id)
  if (!item) { view.innerHTML = '<p class="muted">Not found.</p>'; return }
  const eps = sortedEpisodes(item)
  const seasons = [...new Set(eps.map(e => e.s))]
  const prog = store.prog()
  let current = +(sessionStorage.getItem('season:' + id)) || seasons[0]
  if (!seasons.includes(current)) current = seasons[0]
  const draw = () => {
    view.innerHTML = `
      <div class="series-head">
        <div class="poster" style="${posterStyle(item)}"><span class="ptitle">${esc(item.title)}</span></div>
        <div><h1>${esc(item.title)}</h1><div class="muted">${esc([item.year, `${seasons.length} season${seasons.length > 1 ? 's' : ''}`, `${eps.length} episodes`].filter(Boolean).join(' · '))}</div>
        <div class="controls"><button class="btn small" id="editItem">Edit</button><button class="btn small" id="addEps">＋ Episodes</button></div></div>
      </div>
      <div class="season-tabs">${seasons.map(s => `<button data-s="${s}" class="${s === current ? 'active' : ''}">Season ${s}</button>`).join('')}</div>
      <div>${eps.filter(e => e.s === current).map(ep => {
        const p = prog[progKey(id, ep.id)]
        return `<a class="ep ${p?.done ? 'watched' : ''}" href="#/watch/${id}/${ep.id}">
          <div class="num">${p?.done ? '✓' : ep.e}</div>
          <div class="info"><div class="t">${esc(ep.title || `Episode ${ep.e}`)}</div>
            <div class="muted small">S${ep.s} E${ep.e}${p && !p.done && p.t > 5 ? ` · ${fmtTime(p.t)} watched` : ''}</div>
            ${p && p.d ? `<div class="bar"><i style="width:${Math.min(100, p.t / p.d * 100)}%"></i></div>` : ''}</div>
        </a>`
      }).join('')}</div>`
    view.querySelectorAll('.season-tabs button').forEach(b => b.onclick = () => { current = +b.dataset.s; sessionStorage.setItem('season:' + id, current); draw() })
    $('#editItem').onclick = () => openEdit(item)
    $('#addEps').onclick = () => openAdd({ seriesId: item.id })
  }
  draw()
}

// ---------- player ----------
async function renderPlayer (itemId, epId) {
  const item = findItem(itemId)
  if (!item) { view.innerHTML = '<p class="muted">Not found.</p>'; return }
  const eps = item.kind === 'series' ? sortedEpisodes(item) : []
  const ep = epId ? eps.find(e => e.id === epId) : null
  const src = ep ? ep.src : item.src
  const title = ep ? (ep.title || `Episode ${ep.e}`) : item.title
  const subtitle = ep ? `${item.title} · S${ep.s} E${ep.e}` : (item.year || '')
  const nextEp = ep ? eps[eps.indexOf(ep) + 1] : null

  view.innerHTML = `
    <div class="player-wrap">
      <video id="video" controls playsinline preload="auto"></video>
      <div class="overlay-msg" id="overlay"><div><div class="spinner"></div><div id="overlayText">Connecting to peers…</div></div></div>
    </div>
    <div class="player-info">
      <div class="muted small"><a href="${item.kind === 'series' ? `#/series/${item.id}` : '#/'}">‹ Back</a></div>
      <h1>${esc(title)}</h1>
      <div class="muted">${esc(subtitle)}</div>
      <div class="stats" id="stats"></div>
      <div class="bar" id="dlbar"><i style="width:0%"></i></div>
      <div class="controls">
        <select id="subSelect" aria-label="Subtitles"><option value="">Subtitles: off</option></select>
        <label class="btn small" style="cursor:pointer">Load .srt/.vtt<input type="file" id="subFile" accept=".srt,.vtt,text/vtt" hidden></label>
        <select id="fileSelect" aria-label="Video file" hidden></select>
        ${nextEp ? `<a class="btn small" href="#/watch/${item.id}/${nextEp.id}">Next: S${nextEp.s} E${nextEp.e} ›</a>` : ''}
        ${item.kind === 'movie' ? '<button class="btn small" id="editItem">Edit</button>' : ''}
      </div>
    </div>`
  const video = $('#video')
  const overlay = $('#overlay')
  const overlayText = $('#overlayText')
  const stats = $('#stats')
  const dlbar = $('#dlbar > i')
  if ($('#editItem')) $('#editItem').onclick = () => openEdit(item)
  let alive = true
  let statTimer = null
  let saveTimer = null
  const subUrls = []
  cleanup = () => {
    alive = false
    clearInterval(statTimer); clearInterval(saveTimer)
    if (video.currentTime > 0 && video.duration) setProg(item.id, ep?.id, video.currentTime, video.duration)
    video.pause(); video.removeAttribute('src'); video.load()
    subUrls.forEach(u => URL.revokeObjectURL(u))
  }

  // Local subtitle file (works without the torrent too).
  $('#subFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return
    addTrack(f.name.replace(/\.(srt|vtt)$/i, ''), await f.text(), true)
  }
  const subSelect = $('#subSelect')
  const trackList = []
  function addTrack (label, text, show) {
    const url = URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' }))
    subUrls.push(url)
    const tr = document.createElement('track')
    tr.kind = 'subtitles'; tr.label = label; tr.srclang = langCode(label); tr.src = url
    video.appendChild(tr)
    trackList.push(tr)
    const opt = new Option(label, String(trackList.length - 1)); subSelect.add(opt)
    if (show) { subSelect.value = opt.value; applySub() }
  }
  function applySub () {
    const v = subSelect.value
    for (let i = 0; i < video.textTracks.length; i++) video.textTracks[i].mode = 'disabled'
    if (v !== '') {
      const tr = trackList[+v]
      // textTracks order matches <track> order
      const idx = [...video.querySelectorAll('track')].indexOf(tr)
      if (video.textTracks[idx]) video.textTracks[idx].mode = 'showing'
      localStorage.setItem('swarm.subLang', tr.label)
    } else localStorage.setItem('swarm.subLang', '')
  }
  subSelect.onchange = applySub

  // Shared video events (torrent or direct playback).
  let fileExt = (src.file || src.direct || '').split('.').pop()
  let usingDirect = false
  const resume = getProg(item.id, ep?.id)
  const applyResume = () => {
    if (resume && !resume.done && resume.t > 5 && resume.t < video.duration - 10) {
      video.currentTime = resume.t
      toast(`Resuming at ${fmtTime(resume.t)}`)
    }
  }
  video.addEventListener('loadedmetadata', () => applyResume())
  video.addEventListener('playing', () => { overlay.hidden = true })
  video.addEventListener('waiting', () => { overlay.hidden = false; overlayText.textContent = 'Buffering…' })
  video.addEventListener('canplay', () => { overlay.hidden = true })
  video.addEventListener('seeked', () => { if (video.readyState >= 3) overlay.hidden = true })
  video.addEventListener('timeupdate', () => { if (!video.paused && video.readyState >= 3) overlay.hidden = true })
  video.addEventListener('error', () => {
    if (!video.getAttribute('src')) return
    if (!usingDirect && src.direct) return playDirect('torrent stream failed')
    overlay.hidden = false
    overlayText.textContent = `This video can't play in this browser (${fileExt}). Try an MP4 file.`
  })
  video.addEventListener('pause', () => { if (video.currentTime > 0 && video.duration) setProg(item.id, ep?.id, video.currentTime, video.duration) })
  video.addEventListener('ended', () => {
    setProg(item.id, ep?.id, video.duration, video.duration)
    if (nextEp) { toast('Up next…'); setTimeout(() => { if (alive) location.hash = `#/watch/${item.id}/${nextEp.id}` }, 2500) }
  })
  saveTimer = setInterval(() => {
    if (!video.paused && video.duration) setProg(item.id, ep?.id, video.currentTime, video.duration)
  }, 5000)

  // Fallback for Browse titles: play the same file over plain HTTPS from the archive.
  let activeTorrent = null
  function playDirect (reason) {
    if (!alive || usingDirect || !src.direct) return
    usingDirect = true
    clearInterval(statTimer)
    if (activeTorrent) { activeTorrent.files.forEach(f => f.deselect()); activeTorrent.pause() }
    toast(`No peers yet, so playing directly from the Internet Archive (${reason}).`, 5000)
    stats.innerHTML = '<span>Direct stream from archive.org</span>'
    dlbar.parentElement.hidden = true
    overlay.hidden = false; overlayText.textContent = 'Buffering…'
    video.src = src.direct
    video.play().catch(() => { overlay.hidden = true })
  }
  if (src.direct) {
    const db = document.createElement('button')
    db.className = 'btn small'; db.textContent = 'Play directly'
    db.onclick = () => playDirect('you chose direct play')
    $('.controls').appendChild(db)
  }

  try {
    overlayText.textContent = 'Starting streaming engine…'
    await ensureServer()
    if (!alive) return
    overlayText.textContent = 'Fetching torrent info…'
    const metaTimeout = new Promise((_, rej) => setTimeout(() => rej(new Error('no torrent info after 20s')), src.direct ? 20000 : 1e9))
    const torrent = await Promise.race([openTorrent(src), metaTimeout])
    activeTorrent = torrent
    if (!alive || usingDirect) return
    focusTorrent(torrent)

    // Remember the torrent's infoHash so we can find cached metadata later.
    if (!src.infoHash) { src.infoHash = torrent.infoHash; store.saveLib(library) }

    let file = src.file ? torrent.files.find(f => f.path === src.file || f.name === src.file.split('/').pop()) : null
    if (!file && src.direct) throw new Error('file not in torrent')
    if (!file) file = pickMainVideo(torrent.files)
    if (!file) throw new Error('No video file found in this torrent.')
    fileExt = file.name.split('.').pop()

    // Let the user switch file if the torrent has several videos (for movies).
    const videos = torrent.files.filter(f => VIDEO_RE.test(f.name))
    if (videos.length > 1 && item.kind === 'movie' && !src.direct) {
      const fs = $('#fileSelect'); fs.hidden = false
      videos.forEach(v => fs.add(new Option(`${v.name} (${fmtBytes(v.length)})`, v.path, false, v === file)))
      fs.onchange = () => { item.src.file = fs.value; store.saveLib(library); route() }
    }
    if (!PLAYABLE_RE.test(file.name)) toast(`${fileExt.toUpperCase()} files may not play in this browser. MP4 works best on iPhone.`, 6000)

    file.select()
    // Torrent subtitles: fetch small files right away.
    const subs = subtitleFilesFor(torrent.files, file)
    const preferred = localStorage.getItem('swarm.subLang')
    for (const sf of subs) {
      sf.select()
      sf.blob().then(b => b.text()).then(text => {
        if (!alive) return
        const label = subLabel(sf.name, file.name)
        addTrack(label, text, preferred && label === preferred)
      }).catch(console.error)
    }

    overlayText.textContent = 'Buffering…'
    file.streamTo(video)
    video.play().catch(() => { overlay.hidden = true }) // autoplay may be blocked; controls are there

    const started = Date.now()
    const updateStats = () => {
      const pct = file.progress * 100
      dlbar.style.width = pct.toFixed(1) + '%'
      stats.innerHTML = `<span>${pct.toFixed(1)}% of ${fmtBytes(file.length)}</span>
        <span>↓ ${fmtBytes(torrent.downloadSpeed)}/s</span><span>↑ ${fmtBytes(torrent.uploadSpeed)}/s</span>
        <span>${torrent.numPeers} peer${torrent.numPeers === 1 ? '' : 's'}</span>`
      if (!overlay.hidden && torrent.numPeers === 0 && file.progress === 0) overlayText.textContent = 'Waiting for peers… (browsers can only connect to WebRTC peers and web seeds)'
      // Browse titles: if nothing has arrived after 15s, switch to direct play.
      if (src.direct && video.readyState < 2 && Date.now() - started > 15000 && torrent.downloadSpeed < 50000) playDirect('torrent too slow')
    }
    updateStats(); statTimer = setInterval(updateStats, 1000)
  } catch (err) {
    console.error(err)
    if (!alive) return
    if (src.direct) return playDirect(err.message || 'torrent unavailable')
    overlay.hidden = false
    overlayText.textContent = 'Could not start: ' + (err.message || err)
  }
}

// ---------- Browse: free, legal titles from the Internet Archive ----------
// Curated public domain / openly licensed collections. Each archive.org item
// ships a .torrent with HTTP web seeds, so it streams over WebTorrent, with
// direct HTTPS playback as a fallback.
const IA = 'https://archive.org'
const OLD_OR_OPEN = '(licenseurl:(*publicdomain* OR *creativecommons*) OR year:[1900 TO 1965])'
const IA_CATS = [
  { id: 'films', label: 'Classic films', q: 'collection:(feature_films)' },
  { id: 'tv', label: 'Classic TV', q: `collection:(classic_tv) AND ${OLD_OR_OPEN}`, series: true },
  { id: 'cartoons', label: 'Cartoons', q: 'collection:(classic_cartoons)' },
  { id: 'noir', label: 'Film noir', q: 'collection:(Film_Noir)' },
  { id: 'scifi', label: 'Sci-fi & horror', q: 'collection:(SciFi_Horror)' },
  { id: 'comedy', label: 'Comedy', q: 'collection:(comedy_films)' },
  { id: 'silent', label: 'Silent films', q: 'collection:(silent_films)' }
]
const iaThumb = id => `${IA}/services/img/${encodeURIComponent(id)}`
const iaCache = new Map()
async function iaJSON (url) {
  if (iaCache.has(url)) return iaCache.get(url)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`archive.org answered ${res.status}`)
  const data = await res.json()
  iaCache.set(url, data)
  return data
}
async function iaSearch (cat, query, page) {
  let q = `(${cat.q}) AND mediatype:(movies)`
  if (query) q = `(${query.replace(/[():"]/g, ' ')}) AND ${q}`
  const params = new URLSearchParams({ q, rows: '36', page: String(page), output: 'json' })
  ;['identifier', 'title', 'year', 'downloads'].forEach(f => params.append('fl[]', f))
  if (!query) params.append('sort[]', 'downloads desc')
  const data = await iaJSON(`${IA}/advancedsearch.php?${params}`)
  return { docs: data.response?.docs || [], total: data.response?.numFound || 0 }
}
const iaTitle = d => Array.isArray(d.title) ? d.title[0] : (d.title || d.identifier)
const iaYear = d => String(Array.isArray(d.year) ? d.year[0] : (d.year || '')).slice(0, 4)

function renderBrowse (catId, query) {
  const cat = IA_CATS.find(c => c.id === catId) || IA_CATS[0]
  view.innerHTML = `
    <h1>Browse</h1>
    <form id="browseSearch" class="searchbar">
      <input type="search" id="browseQ" placeholder="Search ${esc(cat.label.toLowerCase())}…" value="${esc(query)}" enterkeyhint="search">
    </form>
    <div class="season-tabs">${IA_CATS.map(c => `<button data-c="${c.id}" class="${c === cat ? 'active' : ''}">${esc(c.label)}</button>`).join('')}</div>
    <div id="browseGrid" class="grid"></div>
    <div class="row" style="justify-content:center"><button class="btn" id="moreBtn" hidden>Load more</button></div>
    <p class="muted small" id="browseStatus">Loading…</p>
    <div class="note">Free public domain and openly licensed titles from the <a href="https://archive.org" target="_blank" rel="noopener"><u>Internet Archive</u></a>. They stream over P2P with the archive's servers as web seeds, and fall back to direct play if needed.</div>`
  view.querySelectorAll('.season-tabs button').forEach(b => b.onclick = () => { location.hash = `#/browse/${b.dataset.c}` })
  $('#browseSearch').onsubmit = e => {
    e.preventDefault()
    location.hash = `#/browse/${cat.id}/${encodeURIComponent($('#browseQ').value.trim())}`
  }
  let page = 1; let shown = 0; let alive = true
  cleanup = () => { alive = false }
  const load = async () => {
    $('#moreBtn').hidden = true
    $('#browseStatus').textContent = 'Loading…'
    try {
      const { docs, total } = await iaSearch(cat, query, page)
      if (!alive) return
      shown += docs.length
      $('#browseGrid').insertAdjacentHTML('beforeend', docs.map(d => `
        <a class="card" href="#/ia/${encodeURIComponent(d.identifier)}">
          <div class="poster" style="background-image:url('${iaThumb(d.identifier)}'),linear-gradient(150deg,hsl(${hueFor(d.identifier)} 50% 35%),#111)">
            <span class="ptitle">${esc(iaTitle(d))}</span>
          </div>
          <div class="meta">${esc([iaYear(d), d.downloads ? `${Number(d.downloads).toLocaleString()} views` : ''].filter(Boolean).join(' · ') || ' ')}</div>
        </a>`).join(''))
      $('#browseStatus').textContent = shown ? `${shown.toLocaleString()} of ${total.toLocaleString()} titles` : 'No titles found.'
      $('#moreBtn').hidden = shown >= total
    } catch (err) {
      if (alive) $('#browseStatus').textContent = 'Could not reach the Internet Archive: ' + err.message
    }
  }
  $('#moreBtn').onclick = () => { page++; load() }
  load()
}

// Pick the playable video files of an archive.org item, one per title
// (items often hold the same video in several formats).
const IA_FORMAT_RANK = ['h.264', 'h.264 ia', 'mpeg4', '512kb mpeg4', 'h.264 hd']
function iaVideos (files) {
  const vids = files.filter(f => /\.(mp4|m4v)$/i.test(f.name) && !/thumb|sample|trailer/i.test(f.name))
  const groups = new Map()
  for (const f of vids) {
    const key = f.name.replace(/\.[^.]+$/, '').replace(/[._-]?(512kb|h264|ia|hd|720p|1080p|480p)$/i, '').toLowerCase()
    const rank = r => { const i = IA_FORMAT_RANK.indexOf(String(r.format || '').toLowerCase()); return i < 0 ? 9 : i }
    const cur = groups.get(key)
    if (!cur || rank(f) < rank(cur)) groups.set(key, f)
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

async function renderIAItem (identifier) {
  view.innerHTML = '<p class="muted">Loading…</p>'
  let alive = true
  cleanup = () => { alive = false }
  try {
    const data = await iaJSON(`${IA}/metadata/${encodeURIComponent(identifier)}`)
    if (!alive) return
    if (!data.files) throw new Error('This title is not available.')
    const md = data.metadata || {}
    const title = (Array.isArray(md.title) ? md.title[0] : md.title) || identifier
    const year = String(md.year || md.date || '').slice(0, 4)
    const desc = String(Array.isArray(md.description) ? md.description[0] : (md.description || '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    const vids = iaVideos(data.files)
    const torrentFile = data.files.find(f => /_archive\.torrent$/.test(f.name))
    const subsInItem = data.files.filter(f => SUB_RE.test(f.name)).length
    const torrentUrl = torrentFile ? `${IA}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(torrentFile.name)}` : null
    const srcFor = f => ({
      torrentUrl,
      file: `${identifier}/${f.name}`,
      direct: `${IA}/download/${encodeURIComponent(identifier)}/${f.name.split('/').map(encodeURIComponent).join('/')}`
    })
    const id = 'ia-' + identifier
    const isSeries = vids.length > 1
    const build = () => {
      const base = { id, title, year, poster: iaThumb(identifier), addedAt: Date.now(), source: 'archive.org', iaId: identifier }
      if (!isSeries) return { ...base, kind: 'movie', src: srcFor(vids[0]) }
      let n = 0
      return {
        ...base,
        kind: 'series',
        episodes: vids.map(f => {
          const pe = parseEpisode(f.name) || { s: 1, e: ++n }
          if (pe.e > n) n = pe.e
          return { id: 'e' + hueFor(f.name) + '-' + pe.s + '-' + pe.e, s: pe.s, e: pe.e, title: cleanEpisodeTitle(f.name, title), src: srcFor(f) }
        })
      }
    }
    const inLib = library.some(i => i.id === id)
    view.innerHTML = `
      <div class="series-head">
        <div class="poster" style="background-image:url('${iaThumb(identifier)}')"></div>
        <div><h1>${esc(title)}</h1>
          <div class="muted">${esc([year, isSeries ? `${vids.length} videos` : '', subsInItem ? 'subtitles' : ''].filter(Boolean).join(' · '))}</div>
          <div class="controls">
            ${vids.length ? `<button class="btn primary" id="iaPlay">▶ Play${isSeries ? ' first' : ''}</button>` : ''}
            ${vids.length ? `<button class="btn" id="iaSave" ${inLib ? 'disabled' : ''}>${inLib ? '✓ In library' : '＋ Library'}</button>` : ''}
          </div>
        </div>
      </div>
      ${vids.length ? '' : '<p class="muted">No MP4 video in this item, so it can\'t play here.</p>'}
      <p class="muted small" style="white-space:pre-line">${esc(desc.slice(0, 600))}${desc.length > 600 ? '…' : ''}</p>
      ${isSeries ? `<h2>Videos</h2><div id="iaEps"></div>` : ''}
      <p class="small"><a class="muted" href="https://archive.org/details/${encodeURIComponent(identifier)}" target="_blank" rel="noopener"><u>View on archive.org</u></a></p>`
    if (!vids.length) return
    const item = build()
    if (isSeries) {
      $('#iaEps').innerHTML = sortedEpisodes(item).map(ep => `<a class="ep" href="#/watch/${item.id}/${ep.id}">
        <div class="num">${ep.e}</div><div class="info"><div class="t">${esc(ep.title)}</div><div class="muted small">S${ep.s} E${ep.e}</div></div></a>`).join('')
      $('#iaEps').onclick = () => { if (!library.some(i => i.id === id)) rememberTemp(item) }
    }
    $('#iaPlay').onclick = () => {
      if (!library.some(i => i.id === id)) rememberTemp(item)
      location.hash = isSeries ? `#/watch/${item.id}/${sortedEpisodes(item)[0].id}` : `#/watch/${item.id}`
    }
    $('#iaSave').onclick = () => {
      if (library.some(i => i.id === id)) return
      library.push(item); store.saveLib(library)
      $('#iaSave').textContent = '✓ In library'; $('#iaSave').disabled = true
      toast('Added to library')
    }
  } catch (err) {
    if (alive) view.innerHTML = `<p class="muted">Could not load this title: ${esc(err.message)}</p>`
  }
}
function cleanEpisodeTitle (fileName, showTitle) {
  let t = fileName.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').replace(/\b(512kb|h264|ia)\b/gi, '').trim()
  t = t.replace(/^.*?\bS\d{1,2}\s?E\d{1,3}\b\s*-?\s*/i, '') || t
  return t || showTitle
}

// ---------- add dialog ----------
const addDialog = $('#addDialog')
let pending = null // { torrent, src, files }
function openAdd ({ seriesId = null } = {}) {
  $('#addForm').reset()
  $('#addStep2').hidden = true
  $('#addStatus').textContent = ''
  $('#readTorrentBtn').disabled = false
  pending = { seriesId }
  addDialog.showModal()
}
$('#addBtn').onclick = () => openAdd()
$('#addCancel').onclick = () => { addDialog.close(); if (pending?.torrent && !library.some(usesTorrent(pending.torrent.infoHash))) pending.torrent.destroy(); pending = null }
const usesTorrent = hash => item => {
  const srcs = item.kind === 'movie' ? [item.src] : item.episodes.map(e => e.src)
  return srcs.some(s => infoHashOf(s) === hash)
}

$('#readTorrentBtn').onclick = async () => {
  const status = $('#addStatus')
  const magnet = $('#magnetInput').value.trim()
  const tfile = $('#torrentFileInput').files[0]
  let src
  if (tfile) src = { torrent: Array.from(new Uint8Array(await tfile.arrayBuffer())) }
  else if (/^magnet:\?/i.test(magnet)) src = { magnet }
  else if (/^[a-f0-9]{40}$/i.test(magnet)) src = { magnet: `magnet:?xt=urn:btih:${magnet}` }
  else { status.textContent = 'Paste a magnet link or choose a .torrent file.'; return }

  $('#readTorrentBtn').disabled = true
  status.textContent = 'Reading torrent info… (with a magnet link this needs at least one WebRTC peer)'
  try {
    await ensureServer().catch(() => {})
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out waiting for peers. The torrent may have no WebRTC peers. Try the .torrent file instead.')), 60000))
    const torrent = await Promise.race([openTorrent(src), timeout])
    // For .torrent uploads keep the bytes in IndexedDB instead of localStorage.
    if (src.torrent) { await idb.set(torrent.infoHash, new Uint8Array(src.torrent).buffer); src = { magnet: torrent.magnetURI, infoHash: torrent.infoHash } } else src.infoHash = torrent.infoHash
    pending = { ...pending, torrent, src }
    showStep2(torrent)
    status.textContent = `${torrent.name} · ${torrent.files.length} files · ${fmtBytes(torrent.length)}`
  } catch (err) {
    status.textContent = err.message || String(err)
    $('#readTorrentBtn').disabled = false
  }
}

function showStep2 (torrent) {
  const vids = torrent.files.filter(f => VIDEO_RE.test(f.name) && !/sample/i.test(f.name))
  const episodes = vids.map(f => ({ f, ep: parseEpisode(f.path) }))
  const looksSeries = episodes.filter(x => x.ep).length >= 2
  const seriesList = library.filter(i => i.kind === 'series')
  const form = $('#addForm')
  form.kind.value = pending.seriesId || looksSeries ? 'series' : 'movie'
  $('#titleInput').value = cleanTitle(torrent.name)
  const sel = $('#seriesSelect')
  sel.innerHTML = '<option value="">New series</option>' + seriesList.map(s => `<option value="${s.id}">${esc(s.title)}</option>`).join('')
  if (pending.seriesId) sel.value = pending.seriesId
  const draw = () => {
    const kind = form.kind.value
    $('#seriesPick').hidden = kind !== 'series'
    $('#titleInput').closest('.field').hidden = kind === 'series' && sel.value
    const list = $('#fileList')
    if (kind === 'movie') {
      const main = pickMainVideo(torrent.files)
      list.innerHTML = vids.length
        ? vids.map(f => `<label class="f"><input type="radio" name="moviefile" value="${esc(f.path)}" ${f === main ? 'checked' : ''}><span class="name">${esc(f.name)}</span><span class="tag">${fmtBytes(f.length)}</span></label>`).join('')
        : '<div class="f muted">No video files found in this torrent.</div>'
    } else {
      let nextE = 1
      list.innerHTML = episodes.length
        ? episodes.sort((a, b) => (a.ep?.s ?? 99) - (b.ep?.s ?? 99) || (a.ep?.e ?? 999) - (b.ep?.e ?? 999) || a.f.path.localeCompare(b.f.path))
          .map(({ f, ep }) => {
            const s = ep?.s ?? 1; const e = ep?.e ?? nextE; nextE = e + 1
            return `<div class="f" data-path="${esc(f.path)}"><input type="checkbox" checked aria-label="Include">
            <span class="name">${esc(f.name)}</span>
            S<input type="number" min="0" class="s" value="${s}" aria-label="Season"> E<input type="number" min="0" class="e" value="${e}" aria-label="Episode"></div>`
          }).join('')
        : '<div class="f muted">No video files found in this torrent.</div>'
    }
  }
  form.querySelectorAll('input[name=kind]').forEach(r => r.onchange = draw)
  sel.onchange = draw
  draw()
  $('#addStep2').hidden = false
}

$('#saveBtn').onclick = () => {
  if (!pending?.torrent) return
  const form = $('#addForm')
  const kind = form.kind.value
  const torrent = pending.torrent
  const baseSrc = { magnet: pending.src.magnet || torrent.magnetURI, infoHash: torrent.infoHash }
  const title = $('#titleInput').value.trim() || cleanTitle(torrent.name)
  if (kind === 'movie') {
    const path = form.moviefile?.value || form.querySelector('input[name=moviefile]:checked')?.value
    if (!path) { toast('No video file to add.'); return }
    library.push({ id: uid(), kind: 'movie', title, year: guessYear(torrent.name), addedAt: Date.now(), src: { ...baseSrc, file: path } })
  } else {
    const rows = [...$('#fileList').querySelectorAll('.f[data-path]')].filter(r => r.querySelector('input[type=checkbox]').checked)
    if (!rows.length) { toast('Pick at least one episode.'); return }
    const newEps = rows.map(r => {
      const path = r.dataset.path
      const name = path.split('/').pop()
      const s = +r.querySelector('.s').value || 1; const e = +r.querySelector('.e').value || 1
      const epTitle = name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ').replace(/^.*?\bS\d{1,2}\s?E\d{1,3}\b\s*-?\s*/i, '').replace(/\b(2160p|1080p|720p|480p|x26[45]|web|hdtv|bluray)\b.*$/i, '').trim()
      return { id: uid(), s, e, title: epTitle && !/^\d+$/.test(epTitle) ? epTitle : `Episode ${e}`, src: { ...baseSrc, file: path } }
    })
    const existing = $('#seriesSelect').value && findItem($('#seriesSelect').value)
    if (existing) {
      // Replace episodes with the same S/E number, add the rest.
      for (const ne of newEps) {
        const i = existing.episodes.findIndex(x => x.s === ne.s && x.e === ne.e)
        if (i >= 0) existing.episodes[i] = { ...ne, id: existing.episodes[i].id }; else existing.episodes.push(ne)
      }
    } else {
      library.push({ id: uid(), kind: 'series', title, year: guessYear(torrent.name), addedAt: Date.now(), episodes: newEps })
    }
  }
  store.saveLib(library)
  torrent.files.forEach(f => f.deselect()); torrent.pause()
  addDialog.close()
  pending = null
  toast('Added to library')
  route()
}

// ---------- edit dialog ----------
const editDialog = $('#editDialog')
let editing = null
function openEdit (item) {
  editing = item
  $('#editTitle').value = item.title
  $('#editYear').value = item.year || ''
  $('#editPoster').value = item.poster || ''
  editDialog.showModal()
}
$('#editCancel').onclick = () => editDialog.close()
$('#editSave').onclick = () => {
  editing.title = $('#editTitle').value.trim() || editing.title
  editing.year = $('#editYear').value.trim()
  editing.poster = $('#editPoster').value.trim() || undefined
  store.saveLib(library); editDialog.close(); route()
}
$('#editDelete').onclick = () => {
  if (!confirm(`Delete "${editing.title}" from your library?`)) return
  library = library.filter(i => i !== editing)
  store.saveLib(library); editDialog.close()
  location.hash = '#/'
  route()
}

// ---------- boot ----------
route()
// Register the service worker early so the app also works as an installed PWA.
ensureServer().catch(err => console.warn(err))
// Ask the browser to keep our data (library, progress) around.
navigator.storage?.persist?.().catch(() => {})
