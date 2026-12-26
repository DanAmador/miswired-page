#!/usr/bin/env node
// Checks site/ in headless Google Chrome at 390 and 1280 px wide, verifies media,
// layout and the Play button, and with --parts verifies packed Build/ parts
// against the source build/web. Uses only Node built-ins and installed Chrome.

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
let widths = [390, 1280];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
};

function parseArgs(argv) {
  const opts = { parts: false, from: null, shots: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--parts') {
      opts.parts = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('-')) opts.from = argv[++i];
    } else if (a.startsWith('--parts=')) {
      opts.parts = true;
      opts.from = a.slice('--parts='.length) || null;
    } else if (a === '--from' && argv[i + 1]) {
      opts.from = argv[++i];
    } else if (a.startsWith('--from=')) {
      opts.from = a.slice('--from='.length);
    } else if (a === '--width' && argv[i + 1]) {
      widths = [Number(argv[++i])];
    } else if (a === '--shots' && argv[i + 1]) {
      opts.shots = argv[++i];
    } else if (a.startsWith('--shots=')) {
      opts.shots = a.slice('--shots='.length);
    } else if (a === '-h' || a === '--help') {
      console.log('Usage: node site/check.mjs [--parts [build-dir]] [--shots <dir>] [--width 390|1280]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

function findChrome() {
  const candidates = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Google Chrome not found; set CHROME=/path/to/chrome');
}

function startServer(rootDir) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    requests.push(pathname);

    let rel = pathname.replace(/^\/+/, '');
    let filePath = path.resolve(rootDir, rel);
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const stat = fs.statSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const range = req.headers.range;

    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
        if (start <= end && start < stat.size) {
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
          });
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
      }
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': stat.size,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise(r => { server.close(r); server.closeAllConnections(); }),
      });
    });
  });
}

async function launchChrome(chromePath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk4te-site-check-'));
  const proc = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  // However this script ends, the browser it started ends with it.
  process.on('exit', () => proc.kill('SIGKILL'));

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error(`Chrome startup timed out:\n${stderr}`)); }, 40000);
    proc.stderr.on('data', chunk => {
      stderr += chunk.toString();
      const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}):\n${stderr}`));
    });
  });

  const port = new URL(wsUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) throw new Error('No page target found in headless Chrome');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();

  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      const fns = listeners.get(msg.method);
      if (fns) for (const fn of fns) fn(msg.params);
    }
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, new Set());
    listeners.get(method).add(fn);
    return () => listeners.get(method)?.delete(fn);
  };

  const close = async () => {
    try { ws.close(); } catch {}
    proc.kill('SIGTERM');
    await new Promise(r => {
      const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} r(); }, 2000);
      proc.once('exit', () => { clearTimeout(t); r(); });
    });
    // A Chrome helper can outlive the browser and hold its error output open, which keeps this script running.
    proc.stderr.destroy();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };

  return { send, on, close };
}

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
    throw new Error(`Page eval error: ${text}`);
  }
  return res.result?.value;
}

// The first scene: a weapon card and an effect card, wired together, play that pair's clip.
const PAIRS = ['knife', 'pistol'].flatMap(w => ['swap', 'blast', 'stasis'].map(e => [w, e]));

async function checkPairs(cdp, baseUrl, width, shotsDir) {
  const failures = [], wait = ms => new Promise(r => setTimeout(r, ms)), touch = width < 600;
  const open = async (query) => {
    const loaded = new Promise(resolve => { const off = cdp.on('Page.loadEventFired', () => { off(); resolve(); }); });
    await cdp.send('Page.navigate', { url: `${baseUrl}/?${query}` });
    await loaded;
    await evalJs(cdp, `document.fonts.ready.then(() => scrollTo({ top: document.getElementById('mix').offsetTop, behavior: 'instant' }))`);
    await wait(900);
  };
  // What the page shows, read from its boxes and pictures and not from its own idea of the pair.
  const look = () => evalJs(cdp, `(() => {
    const mix = document.getElementById('mix'), pin = mix.querySelector('.pin').getBoundingClientRect(), hot = mix.querySelector('.hot');
    const name = li => li.querySelector('img').getAttribute('src').replace(/^media\\/c-|\\.jpg$/g, '');
    const items = [...mix.querySelectorAll('li')], ends = [hot.getPointAtLength(0), hot.getPointAtLength(hot.getTotalLength())];
    // Measured on the list item, which rests where it is while its picked card is drawn a tenth larger.
    const touched = ends.map(q => items.filter(li => { const b = li.getBoundingClientRect(), x = q.x + pin.left, y = q.y + pin.top;
      return Math.abs(x - (b.left + b.right) / 2) < 4 && (Math.abs(y - b.top) < 4 || Math.abs(y - b.bottom) < 4); }).map(name).join('+'));
    const shown = [...mix.querySelectorAll('video')].filter(v => getComputedStyle(v).visibility === 'visible');
    return { clips: shown.map(v => v.currentSrc.split('/').pop()), posters: shown.map(v => v.poster.split('/').pop()), t: shown[0]?.currentTime,
      moving: shown.length === 1 && !shown[0].paused && shown[0].readyState > 1,
      others: [...mix.querySelectorAll('video')].filter(v => !shown.includes(v) && !v.paused).length,
      lit: items.filter(li => getComputedStyle(li.querySelector('img')).filter === 'none').map(name),
      pressed: items.filter(li => li.firstElementChild.getAttribute('aria-pressed') === 'true').map(name),
      wire: touched, drawn: Math.abs(parseFloat(getComputedStyle(hot).strokeDashoffset)) < .01, text: mix.querySelector('.say p').textContent,
      inside: items.every(li => { const b = li.firstElementChild.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; }) };
  })()`);
  const judge = (how, [w, e], got, moving = true) => {
    const bad = [];
    if (got.clips.join() !== `${w}${e}.mp4` || got.posters.join() !== `${w}${e}.jpg`) bad.push(`clip ${got.clips.join() || 'none'}`);
    if (moving && !got.moving) bad.push('its clip does not play');
    if (got.others) bad.push(`${got.others} other clips play`);
    if (got.wire.join('>') !== `${w}>${e}` || !got.drawn) bad.push(`wire ${got.wire.join('>')}${got.drawn ? '' : ', not drawn'}`);
    if (got.lit.join() !== `${w},${e}` || got.pressed.join() !== `${w},${e}`) bad.push(`lit cards ${got.lit.join()}, pressed ${got.pressed.join()}`);
    if (!got.inside) bad.push('a card is off screen');
    if (bad.length) failures.push(`${how}, ${w} and ${e}: ${bad.join('; ')}`);
  };
  const press = async (card, how) => {
    const { x, y } = await evalJs(cdp, `(() => { const b = document.querySelector('#mix img[src="media/c-${card}.jpg"]').closest('button');
      if ('${how}' === 'keys') b.focus({ preventScroll: true });
      const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (how === 'keys') {
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    } else if (how === 'touch') {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  // Takes the shown clip near its end, so a check need not sit through it.
  const finish = () => evalJs(cdp, `(() => { const v = [...document.querySelectorAll('#mix video')].find(v => getComputedStyle(v).visibility === 'visible'); if (v.duration) v.currentTime = v.duration - .25; })()`);

  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: touch });
  try {
    await open('pairs');
    judge('on arrival', PAIRS[0], await look());
    for (const e of ['blast', 'stasis', 'swap']) {
      await finish(); await wait(1300);
      judge('by itself after a clip', ['knife', e], await look());
    }
    const texts = new Set();
    for (const how of [touch ? 'touch' : 'mouse', 'keys']) for (const pair of PAIRS) {
      // A card under the pointer lights up too, so the pointer leaves before the keys take over.
      if (how === 'keys') await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
      for (const card of pair) await press(card, how);
      await wait(900);
      const got = await look();
      judge(`picked by ${how}`, pair, got);
      texts.add(got.text);
      if (shotsDir && how !== 'keys') {
        await wait(400);
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
        fs.writeFileSync(path.join(shotsDir, `mix-${pair.join('')}-${width}.jpg`), Buffer.from(data, 'base64'));
      }
    }
    if (texts.size !== PAIRS.length) failures.push(`the six pairs have ${texts.size} different lines of text`);
    await finish(); await wait(1300);
    judge('left alone after a pick', PAIRS.at(-1), await look());

    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await open('still');
    const before = await look();
    await wait(1200);
    const after = await look();
    judge('reduced motion', PAIRS[0], after, false);
    if (after.moving || after.t !== before.t) failures.push('reduced motion: a clip plays by itself');
    await press('blast', touch ? 'touch' : 'mouse'); await wait(500);
    judge('reduced motion, picked', PAIRS[1], await look());
    await finish(); await wait(900);
    judge('reduced motion, clip over', PAIRS[1], await look(), false);
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  }
  return failures;
}

async function checkWidth(cdp, baseUrl, serverRequests, width, shotsDir) {
  const height = width < 600 ? 844 : 900;
  const errors = [];
  const failedUrls = [];

  const offConsole = cdp.on('Runtime.consoleAPICalled', p => {
    if (p.type === 'error') {
      const text = (p.args || []).map(a => a.value ?? a.description ?? '').join(' ');
      errors.push(`console.error: ${text}`);
    }
  });
  const offException = cdp.on('Runtime.exceptionThrown', p => {
    const text = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'uncaught exception';
    errors.push(`exception: ${text}`);
  });
  const offLog = cdp.on('Log.entryAdded', p => {
    if (p.entry?.level === 'error') {
      errors.push(`log.error: ${p.entry.text} (${p.entry.url || ''})`);
    }
  });
  const offResponse = cdp.on('Network.responseReceived', p => {
    if (p.response.url.startsWith(baseUrl) && p.response.status >= 400) {
      failedUrls.push(`${p.response.status} ${p.response.url}`);
    }
  });
  const offFailed = cdp.on('Network.loadingFailed', p => {
    if (!p.canceled && p.errorText) {
      failedUrls.push(`load failed: ${p.errorText}`);
    }
  });

  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 600,
    });
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

    const loaded = new Promise(resolve => {
      const off = cdp.on('Page.loadEventFired', () => { off(); resolve(); });
    });
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await loaded;

    // Wait for fonts and scroll through the page so lazy images and IntersectionObserver videos load.
    const report = await evalJs(cdp, `(async () => {
      await document.fonts.ready;
      const step = Math.max(200, Math.floor(window.innerHeight * 0.6));
      for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
        window.scrollTo({ top: y, behavior: 'instant' });
        await new Promise(r => setTimeout(r, 120));
      }
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      await new Promise(r => setTimeout(r, 200));
      window.scrollTo({ top: 0, behavior: 'instant' });
      await new Promise(r => setTimeout(r, 150));

      // Wait for all images to finish loading
      const imgs = [...document.querySelectorAll('img')];
      await Promise.all(imgs.map(img => img.complete ? Promise.resolve() : new Promise(r => {
        const t = setTimeout(r, 5000);
        img.addEventListener('load', () => { clearTimeout(t); r(); }, { once: true });
        img.addEventListener('error', () => { clearTimeout(t); r(); }, { once: true });
      })));

      // Wait for all videos to have metadata
      const videos = [...document.querySelectorAll('video')];
      await Promise.all(videos.map(v => {
        if (!v.src && v.dataset.src) v.src = v.dataset.src;
        if (v.readyState >= 1) return Promise.resolve();
        v.load();
        return new Promise(r => {
          const t = setTimeout(r, 5000);
          v.addEventListener('loadedmetadata', () => { clearTimeout(t); r(); }, { once: true });
          v.addEventListener('error', () => { clearTimeout(t); r(); }, { once: true });
        });
      }));

      // Verify poster images actually resolve
      const posterResults = await Promise.all(videos.filter(v => v.poster).map(async v => {
        const r = await fetch(v.poster);
        return { poster: v.poster, ok: r.ok, status: r.status };
      }));

      const missingImgs = imgs
        .filter(i => !i.complete || i.naturalWidth === 0)
        .map(i => i.getAttribute('src') || '(no src)');
      const distortedImgs = imgs
        .filter(i => {
          if (!i.complete || i.naturalWidth === 0 || i.naturalHeight === 0) return false;
          const r = { width: i.offsetWidth, height: i.offsetHeight };
          if (r.width === 0 || r.height === 0) return false;
          const fit = getComputedStyle(i).objectFit;
          if (fit === 'cover' || fit === 'contain') return false;
          const nat = i.naturalWidth / i.naturalHeight;
          const ren = r.width / r.height;
          return Math.abs(nat - ren) / nat > 0.05;
        })
        .map(i => i.getAttribute('src') || '(no src)');
      const missingVideos = videos
        .filter(v => !v.src || v.error || v.readyState < 1 || v.videoWidth === 0)
        .map(v => v.getAttribute('src') || v.dataset.src || '(no src)');
      const missingPosters = posterResults
        .filter(p => !p.ok)
        .map(p => p.poster + ' (' + p.status + ')');

      const docScrollW = document.documentElement.scrollWidth;
      const docClientW = document.documentElement.clientWidth;
      const bodyScrollW = document.body.scrollWidth;
      const overflowEls = [];
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('.pin li')) continue; // a card in flight turns and leaves the picture; each scene is checked with its cards at rest
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > docClientW + 1 || rect.left < -1) {
          overflowEls.push({
            tag: el.tagName.toLowerCase(),
            id: el.id || '',
            cls: typeof el.className === 'string' ? el.className : '',
            left: Math.round(rect.left),
            right: Math.round(rect.right),
          });
        }
      }

      return {
        docScrollW,
        docClientW,
        bodyScrollW,
        scrollHeight: document.documentElement.scrollHeight,
        imgCount: imgs.length,
        videoCount: videos.length,
        missingImgs,
        distortedImgs,
        missingVideos,
        missingPosters,
        overflowEls: overflowEls.slice(0, 10),
      };
    })()`);

    if (shotsDir) {
      fs.mkdirSync(shotsDir, { recursive: true });
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: { x: 0, y: 0, width, height: report.scrollHeight, scale: 1 },
      });
      fs.writeFileSync(path.join(shotsDir, `site-${width}.png`), Buffer.from(data, 'base64'));
    }

    const failures = [];
    if (report.docScrollW > report.docClientW || report.bodyScrollW > report.docClientW) {
      failures.push(`sideways scroll: scrollWidth=${Math.max(report.docScrollW, report.bodyScrollW)} > clientWidth=${report.docClientW}`);
    }
    if (report.overflowEls.length > 0) {
      const desc = report.overflowEls.map(e => `${e.tag}${e.id ? '#' + e.id : ''}[${e.left}..${e.right}]`).join(', ');
      failures.push(`elements outside ${report.docClientW}px viewport: ${desc}`);
    }
    if (report.missingImgs.length > 0) failures.push(`missing images: ${report.missingImgs.join(', ')}`);
    if (report.distortedImgs.length > 0) failures.push(`distorted images: ${report.distortedImgs.join(', ')}`);
    if (report.missingVideos.length > 0) failures.push(`missing clips: ${report.missingVideos.join(', ')}`);
    if (report.missingPosters.length > 0) failures.push(`missing posters: ${report.missingPosters.join(', ')}`);
    if (errors.length > 0) failures.push(`console/page errors: ${errors.join('; ')}`);
    if (failedUrls.length > 0) failures.push(`failed requests: ${failedUrls.join('; ')}`);

    // Each weapon's scene: scrolling plays its clip and deals its cards, scrolling back takes them away again.
    const ids = await evalJs(cdp, `[...document.querySelectorAll('.scene')].map(s => s.id)`);
    if (ids.length === 0) failures.push('no weapon scenes on the page');
    for (const id of ids) {
      const at = async (p) => {
        await evalJs(cdp, `(() => { const s = document.getElementById('${id}');
          scrollTo({ top: s.offsetTop + (s.offsetHeight - innerHeight) * ${p}, behavior: 'instant' }); })()`);
        await new Promise(r => setTimeout(r, 1100));
        return evalJs(cdp, `(() => { const s = document.getElementById('${id}'), v = s.querySelector('video');
          const cards = [...s.querySelectorAll('li')], pin = s.querySelector('.pin').getBoundingClientRect();
          return { t: v.currentTime, shown: v.shown, seeking: v.seeking, d: v.duration, lit: cards.filter(c => c.classList.contains('lit')).length, n: cards.length,
            pinned: Math.abs(pin.top) < 2,
            inside: cards.every(c => { const r = c.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }),
            wires: [...s.querySelectorAll('.hot')].every(w => w.getAttribute('d') && Math.abs(parseFloat(w.style.strokeDashoffset)) < .01) }; })()`);
      };
      const shoot = async (name) => {
        if (!shotsDir) return;
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
        fs.writeFileSync(path.join(shotsDir, `${id}-${name}-${width}.jpg`), Buffer.from(data, 'base64'));
      };
      const end = await at(1); await shoot('end');
      if (end.lit !== end.n || !end.wires || !end.inside || !end.pinned) failures.push(`${id}: at its end not every card and wire is lit and on screen: ${JSON.stringify(end)}`);
      if (Math.abs(end.shown - end.t) > .1) failures.push(`${id}: the screen shows second ${end.shown} of the clip, not ${end.t}`);
      if (end.seeking) failures.push(`${id}: the clip was still catching up a second after the scroll stopped`);
      if (!(end.t > end.d - .3)) failures.push(`${id}: the clip is at ${end.t} of ${end.d} at the scene's end`);
      const mid = await at(.45); await shoot('mid');
      if (!(mid.lit < mid.n && mid.t < end.t - .3)) failures.push(`${id}: scrolling back did not take the clip and cards back: ${JSON.stringify(mid)}`);
      const start = await at(0);
      if (start.lit !== 0 || start.t > .2) failures.push(`${id}: the scene does not start empty: ${JSON.stringify(start)}`);
      // A click on the last card plays its moment by itself.
      await at(1);
      const before = await evalJs(cdp, `(() => { document.querySelector('#${id} li:last-child button').click(); return document.querySelector('#${id} video').currentTime; })()`);
      await new Promise(r => setTimeout(r, 450));
      const during = await evalJs(cdp, `document.querySelector('#${id} video').currentTime`);
      await new Promise(r => setTimeout(r, 4500));
      const after = await evalJs(cdp, `document.querySelector('#${id} video').currentTime`);
      if (!(during < before - .3 && after > during + .3)) failures.push(`${id}: a click on its last card did not play it (${before} > ${during} > ${after})`);
    }
    await evalJs(cdp, `scrollTo({ top: 0, behavior: 'instant' })`);
    await new Promise(r => setTimeout(r, 300));
    const splat = await evalJs(cdp, `(() => { const c = document.getElementById('paint'), p = document.getElementById('pitch').getBoundingClientRect();
      const sum = () => c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v);
      const was = sum();
      document.getElementById('pitch').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: p.left + p.width / 2, clientY: p.top + p.height / 2 }));
      return !was && sum(); })()`);
    if (!splat) failures.push('a click beside the title left no paint');
    if (shotsDir) {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
      fs.writeFileSync(path.join(shotsDir, `top-${width}.jpg`), Buffer.from(data, 'base64'));
    }

    const quiet = errors.length;
    failures.push(...await checkPairs(cdp, baseUrl, width, shotsDir));
    if (errors.length > quiet) failures.push(`errors while picking pairs: ${errors.slice(quiet).join('; ')}`);
    const fresh = new Promise(resolve => { const off = cdp.on('Page.loadEventFired', () => { off(); resolve(); }); });
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await fresh;

    let playStatus = '';
    if (width === 1280 && failures.length === 0) {
      // The game is itch.io's page inside ours, so its own console is not this page's to judge.
      offConsole(); offException(); offLog(); offResponse(); offFailed();

      let itchStatus = 0;
      const offItch = cdp.on('Network.responseReceived', p => {
        if (p.response.url.startsWith('https://itch.io/embed-upload/')) itchStatus = p.response.status;
      });
      await evalJs(cdp, `(() => {
        const btn = document.getElementById('play');
        if (!btn) throw new Error('Play button #play not found');
        btn.click();
      })()`);

      const deadline = Date.now() + 15000;
      let frameOk = false;
      while (Date.now() < deadline && !(frameOk && itchStatus)) {
        frameOk = await evalJs(cdp, `(() => {
          const f = document.querySelector('#stage iframe');
          if (!f || !f.src.startsWith('https://itch.io/embed-upload/')) return false;
          const r = f.getBoundingClientRect();
          return r.width >= 960 && r.height >= 540;
        })()`);
        await new Promise(r => setTimeout(r, 100));
      }
      offItch();
      if (!frameOk) failures.push('Play did not open the itch.io player at 960x540 or more in #stage');
      if (itchStatus !== 200) failures.push(`the itch.io player answered ${itchStatus || 'nothing'}`);
      const closed = await evalJs(cdp, `(() => {
        document.getElementById('quit').click();
        return !document.querySelector('#stage iframe') && !document.getElementById('play').closest('[hidden]');
      })()`);
      if (!closed) failures.push('Close did not take the player away');

      // Browsers without WebGPU are told so; one that cannot draw at all gets no player.
      for (const [name, gl2, words, opens] of [['no WebGPU', true, 'has no WebGPU', true], ['no WebGPU or WebGL 2', false, 'cannot draw', false]]) {
        const { identifier } = (await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (navigator.gpu) navigator.gpu.requestAdapter = async () => null;
          if (!${gl2}) HTMLCanvasElement.prototype.getContext = (get => function (type, ...a) { return type === 'webgl2' ? null : get.call(this, type, ...a); })(HTMLCanvasElement.prototype.getContext);` }));
        const again = new Promise(resolve => { const off = cdp.on('Page.loadEventFired', () => { off(); resolve(); }); });
        await cdp.send('Page.navigate', { url: `${baseUrl}/?${gl2}` });
        await again;
        const got = await evalJs(cdp, `(async () => { document.getElementById('play').click(); await new Promise(r => setTimeout(r, 600));
          return { note: document.getElementById('note').textContent, open: !!document.querySelector('#stage iframe') }; })()`);
        if (!got.note.includes(words) || got.open !== opens) failures.push(`${name}: ${JSON.stringify(got)}`);
        await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      }
      playStatus = ', play ok (itch.io player opens and closes, browsers without WebGPU are told)';
    }

    if (failures.length > 0) {
      throw new Error(`${width}px failed:\n  - ${failures.join('\n  - ')}`);
    }

    console.log(`${width}px: ok (${PAIRS.length} pairs, ${report.imgCount} images, ${report.videoCount} clips, scrollWidth=${report.docScrollW}/${report.docClientW}${playStatus})`);
  } finally {
    offConsole(); offException(); offLog(); offResponse(); offFailed();
  }
}

function resolveBuildDir(explicitFrom) {
  const candidates = [];
  if (explicitFrom) {
    const resolved = path.resolve(explicitFrom);
    candidates.push(path.join(resolved, 'Build'), resolved);
  } else {
    candidates.push(path.resolve(siteDir, '../build/web/Build'));
    try {
      const common = execFileSync('git', ['rev-parse', '--git-common-dir'], {
        cwd: siteDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      const repoRoot = path.resolve(siteDir, common, '..');
      candidates.push(path.join(repoRoot, 'build/web/Build'));
    } catch {}
  }

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'web.data')) && fs.existsSync(path.join(dir, 'web.wasm'))) {
      return dir;
    }
  }
  throw new Error(`Could not find source build/web/Build (tried: ${candidates.join(', ')})`);
}

async function sha256File(filePath) {
  const hash = createHash('sha256');
  let bytes = 0;
  const src = fs.createReadStream(filePath);
  src.on('data', chunk => { bytes += chunk.length; });
  await pipeline(src, hash);
  return { sha256: hash.digest('hex'), bytes };
}

async function sha256GunzippedParts(partsDir, partNames) {
  async function* concatParts() {
    for (const name of partNames) {
      const p = path.join(partsDir, name);
      if (!fs.existsSync(p)) throw new Error(`Missing part file: ${p}`);
      for await (const chunk of fs.createReadStream(p)) {
        yield chunk;
      }
    }
  }
  const hash = createHash('sha256');
  let bytes = 0;
  const gunzip = zlib.createGunzip();
  gunzip.on('data', chunk => { bytes += chunk.length; });
  await pipeline(Readable.from(concatParts()), gunzip, hash);
  return { sha256: hash.digest('hex'), bytes };
}

async function checkParts(explicitFrom) {
  const partsDir = path.join(siteDir, 'play', 'Build');
  const manifestPath = path.join(partsDir, 'parts.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing ${manifestPath}; run site/pack first`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const buildDir = resolveBuildDir(explicitFrom);

  for (const required of ['web.data', 'web.wasm']) {
    if (!manifest.files || !manifest.files[required]) {
      throw new Error(`parts.json is missing required entry: ${required}`);
    }
  }

  for (const [name, entry] of Object.entries(manifest.files)) {
    let packedBytes = 0;
    for (const part of entry.parts) {
      const p = path.join(partsDir, part);
      if (!fs.existsSync(p)) throw new Error(`Missing part: ${p}`);
      packedBytes += fs.statSync(p).size;
    }
    if (packedBytes !== entry.bytes) {
      throw new Error(`${name}: parts.json bytes (${entry.bytes}) != actual sum (${packedBytes})`);
    }

    const srcPath = path.join(buildDir, name);
    if (!fs.existsSync(srcPath)) throw new Error(`Source file missing: ${srcPath}`);

    const [unpacked, source] = await Promise.all([
      sha256GunzippedParts(partsDir, entry.parts),
      sha256File(srcPath),
    ]);

    if (unpacked.sha256 !== source.sha256 || unpacked.bytes !== source.bytes) {
      throw new Error(
        `${name} mismatch:\n  unpacked: sha256=${unpacked.sha256} (${unpacked.bytes} bytes)\n  source:   sha256=${source.sha256} (${source.bytes} bytes)`
      );
    }
    console.log(`parts ${name}: ok sha256=${unpacked.sha256} (${unpacked.bytes} bytes, ${entry.parts.length} parts)`);
  }

  for (const helper of ['web.loader.js', 'web.framework.js']) {
    const packed = path.join(partsDir, helper);
    const src = path.join(buildDir, helper);
    if (!fs.existsSync(packed)) throw new Error(`Missing ${packed}`);
    if (fs.existsSync(src)) {
      const [a, b] = await Promise.all([sha256File(packed), sha256File(src)]);
      if (a.sha256 !== b.sha256) throw new Error(`${helper} checksum mismatch with ${src}`);
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromePath = findChrome();
  const server = await startServer(siteDir);
  const cdp = await launchChrome(chromePath);

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Network.enable');

    for (const width of widths) {
      await checkWidth(cdp, server.url, server.requests, width, opts.shots);
    }
  } finally {
    await cdp.close();
    await server.close();
  }

  if (opts.parts) {
    await checkParts(opts.from);
  }
}

main().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
