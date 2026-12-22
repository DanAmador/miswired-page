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

const play = () => {
  $('top').scrollIntoView();
  if (phone || frame) return;
  frame = document.createElement('iframe');
  frame.src = GAME;
  frame.title = 'Mis-Wired, the playable demo';
  frame.allow = 'autoplay; fullscreen *; gamepad; cross-origin-isolated';
  film.pause();
  $('stage').append(frame);
  $('top').classList.add('on');
  $('full').hidden = $('quit').hidden = false; $('hear').hidden = true;
  note.textContent = 'The first load can take a minute. When the controls appear, click the game and press any key.';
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

// ── clips load and run only while on screen; reduced motion gets controls instead ──
if (still) {
  film.removeAttribute('autoplay'); film.pause();
  document.querySelectorAll('video').forEach(v => { if (v.dataset.src) v.src = v.dataset.src; v.preload = 'none'; v.controls = true; });
} else {
  const seen = new IntersectionObserver(es => es.forEach(({ target: v, isIntersecting }) => {
    if (!isIntersecting) return v.pause();
    if (!v.src) v.src = v.dataset.src;
    if (v !== film || !frame) v.play().catch(() => {});
  }), { rootMargin: '120px' });
  document.querySelectorAll('video').forEach(v => seen.observe(v));
}

// ── the film's own sound ──
const hear = $('hear');
hear.onclick = () => {
  film.muted = !film.muted;
  hear.setAttribute('aria-pressed', String(!film.muted));
  hear.textContent = film.muted ? 'Turn sound on' : 'Turn sound off';
  film.play().catch(() => {});
};

// ── the card graph: wires drawn between the cards, lit on the frame each card acts ──
const bomb = $('bomb'), cards = [...$('chain').children], from = cards.map(c => +c.dataset.from), wires = $('wires');
let lit = -1;
wires.innerHTML = '<path pathLength="1"/>'.repeat(cards.length - 1);
const wire = () => {
  const o = $('graph').getBoundingClientRect(), at = cards.map(c => c.getBoundingClientRect());
  [...wires.children].forEach((p, i) => {
    const a = at[i], b = at[i + 1], y = r => r.top + r.height / 2 - o.top;
    if (b.left > a.right) {
      const x1 = a.right - o.left, x2 = b.left - o.left, m = (x1 + x2) / 2;
      p.setAttribute('d', `M${x1} ${y(a)}C${m} ${y(a)} ${m} ${y(b)} ${x2} ${y(b)}`);
    } else {
      const x1 = a.left + a.width / 2 - o.left, x2 = b.left + b.width / 2 - o.left, y1 = a.bottom - o.top, y2 = b.top - o.top, m = (y1 + y2) / 2;
      p.setAttribute('d', `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${y2}`);
    }
  });
};
const light = () => {
  const now = from.findLastIndex(t => bomb.currentTime >= t);
  if (now === lit) return;
  lit = now;
  cards.forEach((c, i) => c.classList.toggle('lit', i <= now));
  // A wire fills for as long as the next card waits, so the two seconds before the blast are seen on it.
  [...wires.children].forEach((p, i) => { p.style.setProperty('--for', from[i + 1] - from[i] + 's'); p.classList.toggle('hot', i <= now); });
};
const watch = () => { light(); if (!bomb.paused) requestAnimationFrame(watch); };
bomb.addEventListener('play', watch);
bomb.addEventListener('seeked', light);
new ResizeObserver(wire).observe($('graph'));
light();
}
