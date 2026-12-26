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
const BLAST = 'Blast. Blow up and throw everything near it outward, including you.';
const WEAPONS = [
  { id: 'timebomb', name: 'Time bomb', title: 'Four cards make a time bomb', text: 'A trigger says when. An effect says what. Wire them together and the weapon does it.',
    clip: 'A yellow fighter throws a knife at a blue one. Two seconds later it explodes and throws the blue one over the yellow one.',
    cards: [
      { img: 'knife', at: 0, alt: 'Knife. Swing slash.' },
      { img: 'thrown', at: .63, alt: "When it's thrown. Your next card fires once per throw." },
      { img: 'after2s', at: .9, alt: 'After 2 seconds. Your next card fires 2 seconds after it is armed.' },
      { img: 'blast', at: 2.63, alt: BLAST }] },
  { id: 'switcheroo', name: 'Switcheroo', title: 'Three cards make a switcheroo',
    clip: 'A teal fighter shoots a pink one and they trade places.',
    cards: [
      { img: 'whenyoutakeahit', at: .47, alt: 'When you take a hit. Your next card fires every time a blow hurts you.' },
      { img: 'atmostoncein4s', at: .5, alt: 'At most. Lets one trigger through every 4 seconds.' },
      { img: 'swap', at: .54, alt: 'Swap. Trade places with what it reaches, or go to where this lands.' }] },
  { id: 'popfly', name: 'Pop fly', title: 'Five cards make a pop fly',
    clip: 'A red fighter bats a blue one high into the air. The blue one explodes on landing.',
    cards: [
      { img: 'bat', at: .3, alt: 'Bat. Swing slash.' },
      { img: 'whenyoulandahit', at: .63, alt: 'When you strike. Your next card fires every time one of your attacks gets through to someone.' },
      { img: 'lashup', at: .9, alt: 'Lash. Lash what it reaches up.' },
      { img: 'nexttimetheyland', at: 2.7, alt: 'Next time they land. Your next card fires once from the one you hit, the next time they land.' },
      { img: 'blast', at: 3.71, alt: BLAST }] },
  { id: 'freezetag', name: 'Freeze tag', title: 'Two cards make freeze tag',
    clip: 'A blue fighter shoots a red one in mid-jump. The red one hangs frozen in the air, then drops.',
    cards: [
      { img: 'pistol', at: .87, alt: 'Pistol. Shoot bullet.' },
      { img: 'stasis', at: 1.07, alt: 'Stasis. Freeze what it reaches for 1 second.' }] },
  { id: 'blackhole', name: 'Black hole', title: 'Four cards make a black hole',
    clip: 'A purple fighter charges between two others, lets go, and drags both in.',
    cards: [
      { img: 'secondbuttoncharge', at: .2, alt: 'When you let go after holding. Runs the card under it when you let go of a long hold.' },
      { img: 'tension', at: 1.2, alt: 'Tension. Hold the charge longer and what it starts reaches further.' },
      { img: 'within3m', at: 2.27, alt: 'Within 3 metres. Hits everyone in range.' },
      { img: 'yank', at: 2.9, alt: 'Lash. Lash what it reaches toward you.' }] },
  { id: 'boomerangbomb', name: 'Boomerang bomb', title: 'Three cards make a boomerang bomb',
    clip: 'A green fighter throws a knife. It explodes beside a red one, then flies back to the green one.',
    cards: [
      { img: 'knife', at: .5, alt: 'Knife. Swing slash.' },
      { img: 'blast', at: 1.6, alt: BLAST },
      { img: 'throwback', at: 2.5, alt: 'Lash. Lash this toward you and put it back in your hand.' }] },
];
const FIRST = .1, LAST = .7, END = .96;   // where along a scene its first and last card act, and its clip ends
const clamp = x => Math.min(1, Math.max(0, x));

const scenes = WEAPONS.map(w => {
  const el = document.createElement('section'), n = w.cards.length;
  el.className = 'scene'; el.id = w.id; el.style.setProperty('--n', n); el.dataset.n = n;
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
const points = s => [[0, 0], ...s.stops.map((p, i) => [p, s.w.cards[i].at]), [END, Math.max(length(s) - .05, s.w.cards.at(-1).at)]];
const second = (s, p) => {
  const k = points(s), i = Math.max(0, k.findLastIndex(q => p >= q[0]));
  if (i === k.length - 1) return k[i][1];
  return k[i][1] + (k[i + 1][1] - k[i][1]) * (p - k[i][0]) / (k[i + 1][0] - k[i][0]);
};

// The other way round: where along the scene a second of the clip is shown.
const place = (s, t) => {
  const k = points(s), i = Math.min(k.length - 2, Math.max(0, k.findLastIndex(q => t >= q[1])));
  return k[i][0] + (k[i + 1][0] - k[i][0]) * clamp((t - k[i][1]) / (k[i + 1][1] - k[i][1] || 1));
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
    // A scroll lands on a whole pixel, which can be a hair short of a stop.
    li.classList.toggle('lit', p >= s.stops[i] - .001);
    li.classList.toggle('now', p >= s.stops[i] - .001 && !(p >= s.stops[i + 1] - .001));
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
  const mine = ++run, cards = s.w.cards, t1 = i < cards.length - 1 ? cards[i + 1].at : second(s, END);
  // A card that acts at the clip's end, or just before the next one, starts early enough to be seen acting.
  const t0 = Math.max(0, Math.min(cards[i].at - .2, t1 - 1.6));
  const top = s.el.getBoundingClientRect().top + scrollY, room = s.el.offsetHeight - innerHeight;
  const time = Math.max(.9, t1 - t0) * 1000, began = performance.now();
  // Straight to the start, without the glide back to it.
  scrollTo({ top: top + room * place(s, t0), behavior: 'instant' }); s.now = null;
  const step = t => {
    if (mine !== run) return;
    const k = clamp((t - began) / time);
    scrollTo({ top: top + room * place(s, t0 + (t1 - t0) * k), behavior: 'instant' });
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

// ── the first scene: one weapon, one effect, and the clip of that pair. It tries the effects by itself until someone picks ──
const HANDS = [
  { knife: 'Knife. Swing slash.', pistol: 'Pistol. Shoot bullet.' },
  { swap: 'Swap. Trade places with what it reaches, or go to where this lands.', blast: BLAST, stasis: 'Stasis. Freeze what it reaches for 1 second.' },
];
const PAIRS = {
  knifeswap: ['Throw the knife and trade places with whoever it hits.', 'A blue fighter throws a knife at a red one and they trade places.'],
  knifeblast: ['Throw the knife and it blows up on whoever it hits.', 'A blue fighter throws a knife at a red one. It explodes and throws the red one away.'],
  knifestasis: ['Throw the knife and whoever it hits freezes for a second.', 'A blue fighter throws a knife at a red one in mid-jump. The red one freezes, then drops.'],
  pistolswap: ['Shoot someone and trade places with them.', 'A blue fighter shoots a red one and they trade places.'],
  pistolblast: ['The bullet blows up on whoever it hits.', 'A blue fighter shoots a red one. The bullet explodes and throws the red one away.'],
  pistolstasis: ['Shoot someone and they freeze for a second.', 'A blue fighter shoots a red one in mid-jump. The red one freezes, then drops.'],
};
const mix = document.createElement('section');
mix.className = 'mix'; mix.id = 'mix';
mix.innerHTML = `<div class="pin">
  ${Object.entries(PAIRS).map(([id, [, clip]]) => `<video data-pair="${id}" src="media/${id}.mp4" poster="media/${id}.jpg" muted playsinline preload="none" aria-label="${clip}"></video>`).join('')}
  <div class="say"><h2>Pick a weapon. Pick a card.</h2><p></p></div>
  <svg aria-hidden="true"><path pathLength="1"/><path class="hot" pathLength="1"/></svg>
  <div class="hand">${HANDS.map((h, i) => `<ul aria-label="${i ? 'Cards' : 'Weapons'}">${Object.entries(h).map(([card, alt]) =>
    `<li data-card="${card}"><button type="button"><img src="media/c-${card}.jpg" width="600" height="840" alt="${alt}"></button></li>`).join('')}</ul>`).join('')}</div>
</div>`;
$('scenes').before(mix);
{
  const picked = ['knife', 'swap'], effects = Object.keys(HANDS[1]), hot = mix.querySelector('.hot');
  const video = pair => mix.querySelector(`[data-pair="${pair}"]`), item = card => mix.querySelector(`[data-card="${card}"]`);
  let auto = !still, seen = false;
  const rest = li => ({ l: li.offsetLeft + li.offsetParent.offsetLeft, t: li.offsetTop + li.offsetParent.offsetTop, w: li.offsetWidth, h: li.offsetHeight });
  // Side by side, the wire goes over the cards between the two; on a phone it drops from one row to the next.
  const join = () => {
    const [a, b] = picked.map(c => rest(item(c))), x1 = a.l + a.w / 2, x2 = b.l + b.w / 2;
    const under = b.t > a.t + a.h, y1 = under ? a.t + a.h : a.t, m = under ? (y1 + b.t) / 2 : Math.min(a.t, b.t) - 90;
    for (const p of [hot.previousElementSibling, hot]) p.setAttribute('d', `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${b.t}`);
  };
  const start = () => { const v = video(picked.join('')); v.currentTime = 0; v.play().catch(() => {}); };
  const pick = () => {
    const pair = picked.join('');
    mix.dataset.pair = pair;
    mix.querySelectorAll('video').forEach(v => { const on = v.dataset.pair === pair; v.classList.toggle('on', on); v.loop = on && !auto && !still; if (!on) v.pause(); });
    mix.querySelectorAll('li').forEach(li => {
      const on = picked.includes(li.dataset.card);
      li.classList.toggle('lit', on); li.classList.toggle('now', on);
      li.firstElementChild.setAttribute('aria-pressed', on);
    });
    mix.querySelector('p').textContent = PAIRS[pair][0];
    join();
    hot.style.transition = 'none'; hot.style.strokeDashoffset = 1; hot.getBoundingClientRect();
    hot.style.transition = ''; hot.style.strokeDashoffset = 0;
  };
  const next = () => effects[(effects.indexOf(picked[1]) + 1) % effects.length];
  HANDS.forEach((h, i) => Object.keys(h).forEach(card => {
    item(card).firstElementChild.onclick = () => {
      auto = false;
      // Read out what a visitor picked, never what the page tried by itself.
      mix.querySelector('p').setAttribute('aria-live', 'polite');
      picked[i] = card; pick(); start();
    };
  }));
  mix.querySelectorAll('video').forEach(v => {
    v.onended = () => { if (auto && seen && v.classList.contains('on')) { picked[1] = next(); pick(); start(); } };
    v.onplaying = () => { if (auto) video(picked[0] + next()).preload = 'auto'; };
  });
  pick();
  if (!still) new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    const v = video(picked.join(''));
    if (!seen) v.pause(); else v.play().catch(() => {});
  }, { threshold: .5 }).observe(mix);
  new ResizeObserver(join).observe(mix.querySelector('.hand'));
  addEventListener('resize', join);
}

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
