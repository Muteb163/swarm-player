# Swarm: personal P2P player

A web app (PWA) for streaming movies and series from torrents **you add yourself**. Video plays while it downloads, using [WebTorrent](https://webtorrent.io) in the browser. No catalog, index or search of copyrighted content is included.

## Features
- Add a **magnet link** or a **.torrent file**
- Library split into **Movies** and **Series** (seasons and episodes detected from names like `S01E02` or `1x02`, editable before saving)
- **Streams while downloading** through a service worker, so it works with the native iPhone player
- **Resume playback** and a *Continue watching* row (series jump to the next episode when one is finished)
- **Subtitles**: `.srt`/`.vtt` files inside the torrent load automatically, or load one from your phone
- Installable: in Safari tap **Share → Add to Home Screen**
- **Browse**: thousands of free public domain titles from the Internet Archive (classic films, classic TV series, cartoons, film noir, sci-fi, silent films), streamed over P2P with archive.org as web seed and direct play as fallback
- Demo titles: Blender Foundation open movies (Creative Commons), via webtorrent.io

## Limits worth knowing
- A browser can only connect to **WebRTC peers** (other WebTorrent users) and **web seeds** (HTTP mirrors). Most torrents only have classic TCP/UDP peers, so a browser can't download them. For those, a desktop client that bridges both kinds of peers (for example WebTorrent Desktop) must be seeding.
- iPhone plays **MP4 (H.264/HEVC)**. MKV and AVI files usually won't play.
- iOS suspends web apps in the background, so keep the app open while watching.
- Your library and progress are saved in this browser only.

## Run locally
Any static web server works (it must be served over HTTPS or localhost for the service worker):
```
npx serve .
```

## Files
- `index.html`, `styles.css`, `app.js`: the app (no build step)
- `sw.js`: service worker (WebTorrent streaming + offline app shell)
- `vendor/`: WebTorrent 3.0.21 browser build (MIT)
