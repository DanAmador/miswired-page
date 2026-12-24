'use strict';
{
const $ = id => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;

// ── the game: itch.io's own player, loaded only when someone asks to play ──
const GAME = 'https://itch.io/embed-upload/19282438?color=0b0b0c';
const film = $('film'), note = $('note'), noteText = note.textContent;
let frame = null;
// The build draws at a fixed 960x600 with a bar under it, so the player is scaled whole to fill the stage.
const fit = () => {
  const { clientWidth: w, clientHeight: h } = $('stage');
  if (frame) frame.style.transform = `translate(-50%, -50%) scale(${Math.min(w / 980, h / 664)})`;
};
new ResizeObserver(fit).observe($('stage'));
if (phone) note.textContent = 'The demo needs a computer with a keyboard or controllers. Open this page there to play.';

// The build draws with WebGPU and falls back to WebGL 2. A browser can name WebGPU and still hand out no adapter, so ask for one.
const gpu = Promise.resolve(navigator.gpu?.requestAdapter()).catch(() => null);
const play = async () => {
  $('top').scrollIntoView();
  if (phone || frame) return;
  const full = await gpu;
  if (frame) return;
  if (!full && !document.createElement('canvas').getContext('webgl2')) {
    note.textContent = 'This browser cannot draw the demo. Open this page in Chrome on a computer.';
    return;
  }
  frame = document.createElement('iframe');
  frame.src = GAME;
  frame.title = 'Mis-Wired, the playable demo';
  frame.allow = 'autoplay; fullscreen *; gamepad; cross-origin-isolated';
  countEvent('miswired-play');
  film.pause();
  $('stage').append(frame);
  $('top').classList.add('on');
  $('full').hidden = $('quit').hidden = false; $('hear').hidden = true;
  note.textContent = (full ? '' : 'This browser has no WebGPU, so the demo runs in a simpler mode. Chrome runs it best. ')
    + 'The first load can take a minute. When the controls appear, click the game and press any key.';
  fit();
  frame.focus();
};
$('play').onclick = $('again').onclick = play;
$('full').onclick = () => { $('stage').requestFullscreen(); frame.focus(); };
$('quit').onclick = () => {
  frame.remove(); frame = null;
  $('top').classList.remove('on');
  $('full').hidden = $('quit').hidden = true; $('hear').hidden = false;
  note.textContent = noteText;
  if (!still) film.play().catch(() => {});
  $('play').focus();
};

// ── the opening film runs only while on screen; reduced motion gets controls instead ──
if (still) { film.removeAttribute('autoplay'); film.pause(); film.controls = true; }
else new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) film.pause(); else if (!frame) film.play().catch(() => {});
}).observe(film);

// ── the film's own sound ──
const hear = $('hear');
hear.onclick = () => {
  film.muted = !film.muted;
  hear.setAttribute('aria-pressed', String(!film.muted));
  hear.textContent = film.muted ? 'Turn sound on' : 'Turn sound off';
  film.play().catch(() => {});
};

// ── the weapons: one scroll scene each. `at` is the second of the clip the card acts, read from the take's data.json ──
const WEAPONS = [
  { id: 'timebomb', name: 'Time bomb', title: 'Four cards make a time bomb', text: 'A trigger says when. An effect says what. Wire them together and the weapon does it.',
    clip: 'A fighter throws a knife past another. Two seconds later it explodes and throws them into the air.',
    cards: [
      { img: 'knife', at: 0, alt: 'Knife. Swing slash.' },
      { img: 'thrown', at: 1.47, alt: "When it's thrown. Your next card fires once per throw." },
      { img: 'after2s', at: 1.7, alt: 'After 2 seconds. Your next card fires 2 seconds after it is armed.' },
      { img: 'blast', at: 3.47, alt: 'Blast. Blow up and throw everything near it outward, including you.' }] },
  { id: 'swap', name: 'Swap pistol', title: 'Two cards trade your places',
    clip: 'A blue fighter shoots a red one and they trade places.',
    cards: [{ img: 'pistol', at: 0.3, alt: 'Pistol. Shoot bullet.' }, { img: 'swap', at: 0.8, alt: 'Swap. Trade places with what it reaches, or go to where this lands.' }] },
];
const FIRST = .1, LAST = .7, END = .96;   // where along a scene its first and last card act, and its clip ends
const clamp = x => Math.min(1, Math.max(0, x));

const scenes = WEAPONS.map(w => {
  const el = document.createElement('section'), n = w.cards.length;
  el.className = 'scene'; el.id = w.id; el.style.setProperty('--n', n);
  el.innerHTML = `<div class="pin">
    <video poster="media/${w.id}.jpg" muted playsinline preload="none" aria-label="${w.clip}"></video>
    <div class="say"><h2>${w.title}</h2>${w.text ? `<p>${w.text}</p>` : ''}</div>
    <svg aria-hidden="true">${'<path pathLength="1"/><path class="hot" pathLength="1"/>'.repeat(n - 1)}</svg>
    <ol>${w.cards.map(c => `<li><button type="button"><img src="media/c-${c.img}.jpg" width="600" height="840" alt="${c.alt}"></button></li>`).join('')}</ol>
    <nav aria-label="Weapons">${WEAPONS.map(o => `<a href="#${o.id}"${o === w ? ' aria-current="true"' : ''}>${o.name}</a>`).join('')}<button type="button">Play</button></nav>
  </div>`;
  $('scenes').append(el);
  const s = { el, w, video: el.querySelector('video'), pin: el.firstElementChild, items: [...el.querySelectorAll('li')], svg: el.querySelector('svg'), now: null };
  s.stops = w.cards.map((_, i) => n > 1 ? FIRST + (LAST - FIRST) * i / (n - 1) : FIRST);
  el.querySelector('nav button').onclick = play;
  s.items.forEach((li, i) => { li.firstElementChild.onclick = () => act(s, i); });
  return s;
});

const load = s => {
  if (s.video.src) return;
  // The second of the frame the screen really shows; the clip's own clock can run ahead of it.
  if (s.video.requestVideoFrameCallback) {
    const saw = (_, f) => { s.video.shown = f.mediaTime; s.video.requestVideoFrameCallback(saw); };
    s.video.requestVideoFrameCallback(saw);
  }
  s.video.preload = 'auto'; s.video.src = `media/${s.w.id}.mp4`;
  // A phone draws no frame of a video that has never been played.
  if (!still) s.video.play().then(() => s.video.pause()).catch(() => {});
};
const length = s => s.video.duration || s.w.cards.at(-1).at + 1.5;
// How far along the scene is, and the second of the clip that belongs there: each card's stop shows its own moment.
const along = s => clamp(-s.el.getBoundingClientRect().top / (s.el.offsetHeight - innerHeight));
const points = s => [[0, 0], ...s.stops.map((p, i) => [p, s.w.cards[i].at]), [END, length(s) - .05]];
const second = (s, p) => {
  const k = points(s), i = Math.max(0, k.findLastIndex(q => p >= q[0]));
  if (i === k.length - 1) return k[i][1];
  return k[i][1] + (k[i + 1][1] - k[i][1]) * (p - k[i][0]) / (k[i + 1][0] - k[i][0]);
};

// Wires are drawn between where the cards rest, not where they are while they fly in.
const wire = s => {
  const at = s.items.map(li => ({ l: li.offsetLeft + li.parentElement.offsetLeft, t: li.offsetTop + li.parentElement.offsetTop, w: li.offsetWidth, h: li.offsetHeight }));
  at.slice(1).forEach((b, i) => {
    const a = at[i];
    let d;
    if (b.l > a.l + a.w) {
      const x1 = a.l + a.w, y1 = a.t + a.h / 2, x2 = b.l, y2 = b.t + b.h / 2, m = (x1 + x2) / 2;
      d = `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`;
    } else {
      const x1 = a.l + a.w / 2, y1 = a.t + a.h, x2 = b.l + b.w / 2, y2 = b.t, m = (y1 + y2) / 2;
      d = `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${y2}`;
    }
    s.svg.children[i * 2].setAttribute('d', d); s.svg.children[i * 2 + 1].setAttribute('d', d);
  });
};

const show = (s, p) => {
  s.items.forEach((li, i) => {
    // A card flies in ahead of its moment; on the moment it lights up.
    const from = i ? s.stops[i - 1] + .02 : -.12, k = clamp((p - from) / (s.stops[i] - .02 - from) * 1.5), out = (1 - k) ** 3;
    li.style.transform = `translate(${out * (i % 2 ? 60 : -60)}px, ${out * 90}vh) rotate(${out * (i % 2 ? 38 : -38)}deg)`;
    li.classList.toggle('lit', p >= s.stops[i]);
    li.classList.toggle('now', p >= s.stops[i] && !(p >= s.stops[i + 1]));
    if (!i) return;
    s.svg.children[i * 2 - 2].style.opacity = k;
    s.svg.children[i * 2 - 1].style.strokeDashoffset = 1 - clamp((p - s.stops[i - 1]) / (s.stops[i] - s.stops[i - 1]));
  });
};

// ── scrolling moves the clip; a short glide smooths the wheel's steps ──
let ticking = 0;
// At rest, a clip whose drawn frame is not the one asked for is asked again, a hair earlier so it counts as a new seek.
const settle = (s, t, left = 4) => {
  clearTimeout(s.rest);
  if (s.video.shown === undefined) return;
  s.rest = setTimeout(() => {
    if (Math.abs(s.video.shown - t) < .07 || Math.abs(s.video.currentTime - t) > .05) return;
    s.video.currentTime = t - .002 * left;
    if (left > 1) settle(s, t, left - 1);
  }, 120);
};
const tick = () => {
  ticking = 0;
  let more = false;
  for (const s of scenes) {
    const r = s.el.getBoundingClientRect();
    if (r.top < innerHeight * 2 && r.bottom > -innerHeight) load(s);
    if (r.top > innerHeight || r.bottom < 0) { s.now = null; continue; }
    const p = along(s);
    s.now = s.now === null ? p : s.now + (p - s.now) * .22;
    if (Math.abs(p - s.now) < .0004) s.now = p; else more = true;
    show(s, s.now);
    const t = second(s, s.now);
    // One seek at a time: a new one before the last has drawn would leave the picture standing.
    if (s.video.readyState > 1 && Math.abs(s.video.currentTime - t) > .012) { more = true; if (!s.video.seeking) s.video.currentTime = t; }
    else if (!more) settle(s, t);
  }
  if (more) wake();
};
const wake = () => { if (!still && !ticking) ticking = requestAnimationFrame(tick); };

// ── a click on a card plays its moment, by scrolling the page through it at the clip's own speed ──
let run = 0;
const stop = () => { run++; };
const act = (s, i) => {
  if (still) { load(s); s.video.currentTime = s.w.cards[i].at; s.video.play(); return; }
  const mine = ++run, last = i === s.stops.length - 1, p1 = last ? END : s.stops[i + 1], p0 = Math.max(0, s.stops[i] - .03);
  const top = s.el.getBoundingClientRect().top + scrollY, room = s.el.offsetHeight - innerHeight;
  const time = Math.max(.9, second(s, p1) - second(s, p0)) * 1000, began = performance.now();
  const step = t => {
    if (mine !== run) return;
    const k = clamp((t - began) / time);
    scrollTo({ top: top + room * (p0 + (p1 - p0) * k), behavior: 'instant' });
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};
for (const e of ['wheel', 'touchstart', 'keydown']) addEventListener(e, stop, { passive: true });

const lay = () => { scenes.forEach(wire); wake(); };
if (still) {
  document.body.classList.add('still');
  scenes.forEach(s => { s.video.controls = true; s.video.src = `media/${s.w.id}.mp4`; show(s, 1); });
} else addEventListener('scroll', wake, { passive: true });
new ResizeObserver(lay).observe($('scenes'));
addEventListener('resize', lay);
lay();

// ── a click on the empty ground leaves paint, in the next player's colour ──
const SEATS = ['#e0284f', '#3b82f6', '#e2a93b', '#7db33f'];
let seat = 0;
const paint = $('paint'), ink = paint.getContext('2d');
const size = () => { const { width, height } = $('pitch').getBoundingClientRect(); paint.width = width; paint.height = height; };
size();
new ResizeObserver(() => { if (Math.abs(paint.width - $('pitch').clientWidth) > 1) size(); }).observe($('pitch'));
$('pitch').addEventListener('click', e => {
  if (e.target.closest('button')) return;
  const r = paint.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, big = 26 + Math.random() * 26;
  ink.fillStyle = SEATS[seat++ % 4];
  const dot = (dx, dy, rad) => { ink.beginPath(); ink.arc(x + dx, y + dy, rad, 0, 7); ink.fill(); };
  dot(0, 0, big);
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * 7, d = big * (.7 + Math.random() ** 2 * 2.6);
    dot(Math.cos(a) * d, Math.sin(a) * d * .8, big * Math.max(.06, .5 - d / big * .16));
  }
});
}
