'use strict';

const one = (selector) => document.querySelector(selector);
const all = (selector) => Array.from(document.querySelectorAll(selector));

// The browser's native lazy threshold can include two cargo cards while the
// visitor is still in the hero. Give that bandwidth to the first moving frames.
function loadNearbyPhotos() {
  const sources = new Map();
  function reveal(container) {
    const {image, url} = sources.get(container);
    image.src = url;
    sources.delete(container);
  }
  const observer = 'IntersectionObserver' in window && new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      reveal(entry.target);
    }
  }, {rootMargin:'320px 0px'});
  for (const fallback of all('noscript.near-photo')) {
    const template = document.createElement('template');
    template.innerHTML = fallback.textContent;
    const image = template.content.querySelector('img');
    const container = fallback.parentElement;
    sources.set(container, {image, url:image.getAttribute('src')});
    image.removeAttribute('src');
    image.decoding = 'async';
    fallback.replaceWith(image);
    if (observer) observer.observe(container);
    else reveal(container);
  }
}
loadNearbyPhotos();

const menu = one('#hlavni-menu');
const menuButton = one('.menu-toggle');
const masthead = one('.masthead');
const narrow = matchMedia('(max-width: 740px)');
let navPivot = window.scrollY;
let navFrame = 0;
const hideDistance = 32;
const revealDistance = 5;

function showNavigation() {
  masthead.removeAttribute('data-away');
  navPivot = Math.max(0, window.scrollY);
}
function trackNavigation() {
  navFrame = 0;
  const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - innerHeight));
  if (y <= 8 || masthead.hasAttribute('data-menu-open') || masthead.querySelector(':focus-visible')) {
    showNavigation();
    return;
  }
  if (masthead.hasAttribute('data-away')) {
    navPivot = Math.max(navPivot, y);
    if (navPivot - y >= revealDistance) showNavigation();
  } else {
    navPivot = Math.min(navPivot, y);
    if (y - navPivot >= hideDistance) {
      masthead.setAttribute('data-away', '');
      navPivot = y;
    }
  }
}
window.addEventListener('scroll', () => {
  if (!navFrame) navFrame = requestAnimationFrame(trackNavigation);
}, {passive:true});
window.addEventListener('pageshow', showNavigation);
window.addEventListener('hashchange', showNavigation);
masthead.addEventListener('focusin', showNavigation);

function setMenu(open) {
  menu.hidden = narrow.matches && !open;
  menuButton.hidden = !narrow.matches;
  menuButton.setAttribute('aria-expanded', String(narrow.matches && open));
  masthead.toggleAttribute('data-menu-open', narrow.matches && open);
  if (open) showNavigation();
}
setMenu(false);
masthead.setAttribute('data-nav-ready', '');
one('.head-inner').addEventListener('focusin', (event) => {
  if (event.target.matches(':focus-visible')) {
    one('.head-inner').getAnimations().forEach((animation) => animation.finish());
  }
});
narrow.addEventListener('change', () => setMenu(false));
menuButton.addEventListener('click', () => setMenu(menu.hidden));
menu.addEventListener('click', (event) => {
  if (event.target.closest('a')) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && narrow.matches && !menu.hidden) {
    setMenu(false);
    menuButton.focus();
  }
});

// Move keyboard focus with in-page navigation, including links inside the mobile menu.
all('a[href^="#"]').forEach((link) => link.addEventListener('click', () => {
  const target = document.getElementById(link.hash.slice(1));
  if (target) {
    target.tabIndex = -1;
    target.focus({preventScroll: true});
    requestAnimationFrame(showNavigation);
  }
}));

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const hero = one('.hero');
const heroStage = one('.hero-stage');
let scrollFrame = 0;
let heroInView = true;

function updateFilm() {
  scrollFrame = 0;
  const travel = hero.offsetHeight - heroStage.offsetHeight || heroStage.offsetHeight * 0.75;
  const header = parseFloat(getComputedStyle(hero).getPropertyValue('--header-height'));
  const position = reducedMotion.matches ? 0 : (header - hero.getBoundingClientRect().top) / travel;
  const progress = Math.max(0, Math.min(1, position));
  const mix = Math.max(0, Math.min(1, (progress - 0.1) / 0.8));
  hero.style.setProperty('--progress', progress.toFixed(4));
  hero.style.setProperty('--mix', mix.toFixed(4));
  hero.style.setProperty('--light', Math.sin(progress * Math.PI).toFixed(4));
}
function queueFilm() {
  if (!scrollFrame && heroInView) scrollFrame = requestAnimationFrame(updateFilm);
}
hero.classList.add('film-ready');
updateFilm();
new IntersectionObserver(([entry]) => {
  heroInView = entry.isIntersecting;
  if (heroInView) queueFilm();
}).observe(hero);
window.addEventListener('scroll', queueFilm, {passive: true});
window.addEventListener('resize', queueFilm);
window.addEventListener('pageshow', updateFilm);

// One accessible heading, with the printed letters individually available for the wave.
const title = one('#hero-title');
title.setAttribute('aria-label', 'V rytmu silnice.');
for (const line of title.children) {
  const characters = Array.from(line.textContent);
  line.setAttribute('aria-hidden', 'true');
  line.replaceChildren(...characters.map((character) => {
    if (character === ' ') return document.createTextNode(' ');
    const glyph = document.createElement('span');
    glyph.className = 'glyph';
    glyph.textContent = character;
    return glyph;
  }));
}
const openingEase = 'cubic-bezier(.22,1,.36,1)';

function playIntro() {
  if (reducedMotion.matches) return;
  const letters = all('.glyph');
  for (const [index, letter] of letters.entries()) {
    const distance = Math.min(index, letters.length - 1 - index);
    letter.animate([
      {opacity: 0, color: '#FE7F2D'},
      {opacity: 1, color: getComputedStyle(letter).color}
    ], {id: 'pismeno', delay: 14 * distance, duration: 245,
      easing: 'cubic-bezier(.6,-.28,.735,.045)', fill: 'backwards'});
  }
}
playIntro();

const fieldObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    fieldObserver.unobserve(entry.target);
    if (reducedMotion.matches || entry.target.contains(document.activeElement)) continue;
    entry.target.querySelectorAll('.field:not(.wide)').forEach((field, index) => {
      field.animate([{opacity:.85,transform:'translateY(8px)'},{opacity:1,transform:'none'}], {id: 'pole', duration: 210, delay: 30 * index,
        easing: openingEase, fill: 'backwards'});
    });
  }
}, {threshold: 0.15});
fieldObserver.observe(one('.fields'));
one('.fields').addEventListener('focusin', (event) => {
  event.target.closest('.field')?.getAnimations().forEach((animation) => animation.cancel());
});
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) document.getAnimations().forEach((animation) => animation.cancel());
  updateFilm();
});

// Reveal measured chapter entrances once. The unclipped text and controls remain in document order.
function revealChapter(selector, targetSelector, threshold, keyframes, timing, startClass) {
  const section = one(selector);
  const target = targetSelector ? section.querySelector(targetSelector) : section;
  target.classList.add(startClass);
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting || entry.intersectionRatio + 0.000001 < threshold) return;
    observer.disconnect();
    target.classList.remove(startClass);
    if (!reducedMotion.matches) target.animate(keyframes, timing);
  }, {threshold});
  observer.observe(section);
}

const chapterHeadingFrames = [
  {opacity:.82, transform:'translateX(-15px)', easing:'cubic-bezier(.25,.46,.45,.94)'},
  {opacity:1, transform:'translateX(0)'}
];
for (const heading of ['#fleet-title', '#map-title']) {
  revealChapter(heading, null, .25, chapterHeadingFrames,
    {id:'kapitola', duration:240}, 'before-heading');
}
revealChapter('#kariera', '.career-image', .15,
  [{translate:'0px -7%'}, {translate:'0px 0px'}],
  {id:'kabina', duration:245, easing:'cubic-bezier(.625,.05,0,1)', fill:'forwards'}, 'before-photo');

const stagedLayout = matchMedia('(min-height:500px) and (prefers-reduced-motion:no-preference)');
const cargoStories = one('.cargo-stories');
// A backwards Tab can reach a card under the next sticky card.
cargoStories.addEventListener('focusin', (event) => {
  const link = event.target.closest('.cargo-choice');
  if (!link || !link.matches(':focus-visible')) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== link) return;
    const card = link.closest('.cargo-story');
    const cardStyle = getComputedStyle(card);
    const box = link.getClientRects()[0];
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    if (link.contains(document.elementFromPoint(x, y))) return;
    if (cardStyle.position !== 'sticky') {
      link.scrollIntoView({block:'center', behavior:'instant'});
      return;
    }
    const cards = Array.from(cargoStories.children);
    const before = cards.slice(0, cards.indexOf(card));
    const gap = parseFloat(getComputedStyle(cargoStories).rowGap);
    const distance = before.reduce((sum, previous) => sum + previous.offsetHeight + gap, 0);
    window.scrollTo({top:window.scrollY + cargoStories.getBoundingClientRect().top + distance - parseFloat(cardStyle.top), behavior:'instant'});
  });
});
const trust = one('#duvera');
const trustRail = one('.trust-list');
const trustWindow = one('.trust-window');
const trustStage = one('.trust-stage');
const railSpeed = 1.5191;
let railDistance = 0;
let chapterFrame = 0;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function paintChapters() {
  chapterFrame = 0;
  if (!railDistance) return;
  const offset = clamp(-trust.getBoundingClientRect().top * railSpeed, 0, railDistance);
  trustRail.style.transform = 'translateX(' + -offset + 'px)';
}

function queueChapters() {
  if (!chapterFrame && railDistance) chapterFrame = requestAnimationFrame(paintChapters);
}

function sizeChapters() {
  const viewport = window.visualViewport;
  const canPin = stagedLayout.matches && (!viewport || viewport.scale <= 1.01);
  trust.classList.toggle('rail-ready', canPin);
  // Enlarged text must remain readable even when a pinned card no longer fits.
  const fits = canPin && trustStage.offsetHeight <= Math.ceil(viewport?.height || innerHeight) + 1;
  railDistance = fits ? Math.max(0, trustRail.scrollWidth - trustWindow.clientWidth) : 0;
  if (!railDistance) {
    trust.classList.remove('rail-ready');
    trustRail.style.removeProperty('transform');
  }
  trust.style.setProperty('--trust-travel', (railDistance / railSpeed) + 'px');
  queueChapters();
}
stagedLayout.addEventListener('change', sizeChapters);
window.addEventListener('resize', sizeChapters);
window.visualViewport?.addEventListener('resize', sizeChapters);
window.addEventListener('pageshow', sizeChapters);
window.addEventListener('scroll', queueChapters, {passive:true});
document.fonts.ready.then(sizeChapters);
sizeChapters();

function initFleetCatalogue() {
  const catalogue = one('.fleet-layout');
  const cards = Array.from(catalogue.querySelectorAll('.fleet-card'));
  const playback = catalogue.querySelector('.fleet-playback');
  if (!('IntersectionObserver' in window) || cards.length < 2) return;

  let current = 0;
  let visible = false;
  let paused = false;
  let frozen = false;
  let readingWithPointer = false;
  let readingWithKeyboard = false;
  let timer;
  const dwell = 6000;

  function displayCard() {
    const staticMode = reducedMotion.matches;
    const focusCard = staticMode && document.activeElement === playback;
    catalogue.classList.toggle('is-cycling', !staticMode);
    playback.hidden = staticMode;
    playback.toggleAttribute('data-paused', paused);
    playback.textContent = paused ? 'Obnovit střídání' : 'Pozastavit střídání';
    cards.forEach((card, index) => card.classList.toggle('is-current', index === current));
    if (focusCard) {
      const heading = cards[current].querySelector('h4');
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!visible || paused || frozen || readingWithPointer || readingWithKeyboard || reducedMotion.matches || document.hidden) return;
    timer = setTimeout(() => {
      if (document.hidden || frozen) return;
      current = (current + 1) % cards.length;
      displayCard();
      schedule();
    }, dwell);
  }

  playback.addEventListener('click', () => {
    paused = !paused;
    if (!paused) {
      // An explicit restart takes effect while the same pointer or focus remains inside.
      readingWithPointer = false;
      readingWithKeyboard = false;
    }
    displayCard();
    schedule();
  });
  catalogue.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    readingWithPointer = true;
    schedule();
  });
  catalogue.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'mouse') return;
    readingWithPointer = false;
    schedule();
  });
  catalogue.addEventListener('focusin', (event) => {
    if (catalogue.contains(event.relatedTarget) || !event.target.matches(':focus-visible')) return;
    readingWithKeyboard = true;
    schedule();
  });
  catalogue.addEventListener('focusout', (event) => {
    if (catalogue.contains(event.relatedTarget)) return;
    readingWithKeyboard = false;
    schedule();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= .35;
    schedule();
  }, {threshold:[0, .35]}).observe(catalogue);
  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('freeze', () => {
    frozen = true;
    clearTimeout(timer);
  });
  document.addEventListener('resume', () => {
    frozen = false;
    schedule();
  });
  window.addEventListener('pagehide', () => clearTimeout(timer));
  window.addEventListener('pageshow', schedule);
  reducedMotion.addEventListener('change', () => {
    const leavingCard = !reducedMotion.matches && cards.some(card => card.contains(document.activeElement));
    if (leavingCard) paused = true;
    displayCard();
    if (leavingCard) playback.focus({preventScroll:true});
    schedule();
  });
  displayCard();
}
initFleetCatalogue();

function wireDialog(trigger, dialog) {
  trigger.addEventListener('click', () => dialog.showModal());
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => trigger.focus({preventScroll: true}));
}
wireDialog(one('#career-open'), one('#career-dialog'));

const form = one('#inquiry-form');
const success = one('#success');
const requiredFields = Array.from(form.querySelectorAll('[required]'));
const statusMessage = one('#form-status');
const rentalFields = one('#rental-fields');
const rentalStart = one('#rental-start');
const rentalEnd = one('#rental-end');
const requestGuide = one('#inquiry-guide');
const notes = one('#notes');
const transportGuide = requestGuide.textContent;
const transportHint = notes.placeholder;
const noteDrafts = {transport: '', rental: ''};
const czechDate = new Intl.DateTimeFormat('cs-CZ', {day:'numeric', month:'numeric', year:'numeric', timeZone:'UTC'});
const missingMessages = {
  origin: 'Doplňte místo nakládky.',
  destination: 'Doplňte místo vykládky.',
  cargo: 'Vyberte druh nákladu.',
  'vehicle-kind': 'Popište požadovaný typ vozidla.',
  'rental-start': 'Zadejte datum začátku pronájmu.',
  'rental-end': 'Zadejte datum konce pronájmu.',
  email: 'Doplňte kontaktní e-mail.'
};

function updateDateLimits() {
  const now = new Date();
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  rentalStart.min = today;
  rentalEnd.min = rentalStart.value && !rentalStart.validity.rangeUnderflow ? rentalStart.value : today;
}

function validate(field) {
  let message = '';
  if (!field.value.trim()) message = missingMessages[field.id];
  else if (field.type === 'email' && field.validity.typeMismatch) message = 'E-mail zadejte například jako ukazka@example.com.';
  else if (field === rentalStart && field.validity.rangeUnderflow) message = 'Začátek pronájmu zvolte dnes nebo později.';
  else if (field === rentalEnd && field.validity.rangeUnderflow) message = 'Konec pronájmu zvolte nejdříve v den začátku a nejdříve dnes.';
  field.setAttribute('aria-invalid', String(Boolean(message)));
  document.getElementById(field.id + '-error').textContent = message;
  return !message;
}
requiredFields.forEach((field) => {
  field.addEventListener('input', () => {
    if (field === rentalStart) {
      updateDateLimits();
      if (rentalEnd.hasAttribute('aria-invalid')) validate(rentalEnd);
    }
    if (field.hasAttribute('aria-invalid')) validate(field);
    statusMessage.textContent = '';
  });
});
function clearErrors() {
  statusMessage.textContent = '';
  requiredFields.forEach((field) => {
    field.removeAttribute('aria-invalid');
    document.getElementById(field.id + '-error').textContent = '';
  });
}
function setRequestMode(mode) {
  const previous = form.dataset.mode;
  if (previous && previous !== mode) {
    noteDrafts[previous] = notes.value;
    notes.value = noteDrafts[mode];
  }
  const rental = mode === 'rental';
  form.dataset.mode = mode;
  one('#request-' + mode).checked = true;
  rentalFields.hidden = !rental;
  rentalFields.querySelectorAll('input').forEach((field) => { field.disabled = !rental; });
  form.querySelectorAll('[data-transport-field]').forEach((row) => {
    row.hidden = rental;
    row.querySelector('input, select').disabled = rental;
  });
  one('#form-title em').textContent = rental ? 'pronájem.' : 'přepravu.';
  requestGuide.textContent = rental ? 'Uveďte požadovaný typ vozidla a termín pronájmu. Dostupnost, sazby a podmínky vyžadují potvrzení. Zkušební zadání se po obnovení stránky smaže.' : transportGuide;
  notes.placeholder = rental ? 'Například požadavek na výbavu nebo místo převzetí' : transportHint;
  updateDateLimits();
  clearErrors();
}
function showForm() {
  form.hidden = false;
  success.hidden = true;
}
setRequestMode(one('input[name="request-mode"]:checked').value);
form.querySelectorAll('input[name="request-mode"]').forEach((radio) => {
  radio.addEventListener('change', () => setRequestMode(radio.value));
});
all('[data-rental-entry]').forEach((link) => link.addEventListener('click', () => {
  showForm();
  setRequestMode('rental');
}));
one('.hero-actions .primary[href="#poptavka"]').addEventListener('click', () => {
  showForm();
  setRequestMode('transport');
});
all('[data-cargo]').forEach((link) => link.addEventListener('click', () => {
  showForm();
  setRequestMode('transport');
  const cargo = one('#cargo');
  cargo.value = link.dataset.cargo;
  cargo.dispatchEvent(new Event('input'));
}));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  updateDateLimits();
  const invalidFields = requiredFields.filter((field) => !field.disabled && !validate(field));
  if (invalidFields.length) {
    statusMessage.textContent = 'Zkontrolujte označená pole.';
    invalidFields[0].focus();
    return;
  }
  statusMessage.textContent = '';
  const recap = form.dataset.mode === 'rental'
    ? ['Pronájem vozidla', one('#vehicle-kind').value.trim(), czechDate.format(rentalStart.valueAsDate) + ' – ' + czechDate.format(rentalEnd.valueAsDate)]
    : ['Přeprava', one('#origin').value.trim() + ' → ' + one('#destination').value.trim(), one('#cargo').value];
  recap.push(one('#email').value.trim());
  if (notes.value.trim()) recap.push(notes.value.trim());
  one('#recap').textContent = recap.join(' · ');
  success.hidden = false;
  form.hidden = true;
  one('#success-title').focus();
});
one('#edit-request').addEventListener('click', () => {
  showForm();
  one(form.dataset.mode === 'rental' ? '#vehicle-kind' : '#origin').focus();
});
one('#new-request').addEventListener('click', () => {
  form.reset();
  noteDrafts.rental = '';
  noteDrafts.transport = '';
  setRequestMode('transport');
  one('#recap').textContent = '';
  showForm();
  one('#origin').focus();
});



// Scroll Craft supplies the section progress used by the paper and road transitions.
let score;
function setJourneyMotion() {
  score?.destroy();
  score = reducedMotion.matches ? undefined : window.ScrollCraft?.mount(document.body, {lerp:1});
}
setJourneyMotion();
reducedMotion.addEventListener('change', setJourneyMotion);
if (window.ResizeObserver) new ResizeObserver(() => score?.layout()).observe(document.body);

function initRouteJourney() {
  const track = one('.route-scroll');
  const stage = track.querySelector('.route-stage');
  const path = track.querySelector('#route-ink');
  const truck = track.querySelector('#route-truck');
  if (!path || !truck) return;
  path.setAttribute('pathLength', '1');
  const length = path.getTotalLength();
  const facings = [...truck.querySelectorAll('[data-route-facing]')];
  const notes = [...track.querySelectorAll('.route-notes li')];
  const layers = [...track.querySelectorAll('[data-iso-stop]')];
  const shell = track.querySelector('svg[data-iso-pending]');
  let staticOnly = false;
  if (shell) {
    const showStaticMap = () => {
      if (!shell.hasAttribute('data-iso-pending')) return;
      const image = new Image(960, 600);
      image.alt = '';
      image.src = 'aktiva/cesta-izometrie.svg';
      shell.parentElement.append(image);
      staticOnly = true;
      sizeJourney();
    };
    const nearMap = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      nearMap.disconnect();
      const drawing = document.createElement('script');
      drawing.src = 'studie/izometrie/krajina.js';
      drawing.async = true;
      drawing.addEventListener('load', showStaticMap, {once:true});
      drawing.addEventListener('error', showStaticMap, {once:true});
      document.head.append(drawing);
    }, {rootMargin:'125% 0px'});
    nearMap.observe(track);
  }
  const canPin = matchMedia('(prefers-reduced-motion: no-preference) and (min-height: 555px)');
  let visible = false;
  let queued = 0;
  let lastProgress = -1;

  function paintJourney() {
    queued = 0;
    const active = track.classList.contains('is-directed');
    const space = Math.max(1, track.offsetHeight - stage.offsetHeight);
    const progress = active ? clamp(-track.getBoundingClientRect().top / space, 0, 1) : 1;
    if (progress === lastProgress) return;
    lastProgress = progress;
    const phase = progress < .32 ? 0 : progress < .76 ? 1 : 2;
    track.dataset.step = String(phase);
    path.style.strokeDasharray = '1';
    path.style.strokeDashoffset = String(1 - progress);
    const point = path.getPointAtLength(length * progress);
    truck.setAttribute('transform', 'translate(' + point.x + ' ' + point.y + ')');
    const ahead = path.getPointAtLength(Math.min(length, length * progress + 1));
    const behind = path.getPointAtLength(Math.max(0, length * progress - 1));
    const facing = ahead.y < behind.y ? 'ne' : 'se';
    facings.forEach(side => { side.setAttribute('display', side.dataset.routeFacing === facing ? 'inline' : 'none'); });
    notes.forEach((note, i) => note.classList.toggle('is-current', i === phase));
    for (const layer of layers) {
      const index = Number(layer.dataset.isoStop);
      const start = [0,.17,.60][index];
      const reveal = !active || index === 0 ? 1 : clamp((progress-start)/.19,0,1);
      const eased = 1 - (1 - reveal) ** 2;
      layer.style.opacity = String(eased);
      layer.style.translate = '0 ' + (1 - eased) * -12 + 'px';
    }
  }

  function queueJourney() {
    if (visible && !queued) queued = requestAnimationFrame(paintJourney);
  }
  function sizeJourney() {
    // At high text zoom the three captions return to the ordinary document flow.
    track.classList.toggle('is-directed', canPin.matches && !staticOnly);
    if (stage.offsetHeight > innerHeight + 2) track.classList.remove('is-directed');
    lastProgress = -1;
    paintJourney();
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    queueJourney();
  }, {rootMargin:'15% 0px'}).observe(track);
  canPin.addEventListener('change', sizeJourney);
  window.addEventListener('scroll', queueJourney, {passive:true});
  window.addEventListener('resize', sizeJourney);
  window.addEventListener('pageshow', sizeJourney);
  document.fonts.ready.then(sizeJourney);
  sizeJourney();
}
initRouteJourney();

const terminal = one('.terminus');
let edgeFrame = 0;

function resolveEdges() {
  edgeFrame = 0;
  if (reducedMotion.matches) return;
  const footer = terminal.getBoundingClientRect();
  const end = document.documentElement.scrollHeight - innerHeight;
  const start = scrollY + footer.top - innerHeight;
  terminal.style.setProperty('--finish', clamp((scrollY - start) / Math.max(1, end - start), 0, 1));

}

function scheduleEdges() {
  if (!edgeFrame && !reducedMotion.matches) edgeFrame = requestAnimationFrame(resolveEdges);
}
window.addEventListener('scroll', scheduleEdges, {passive:true});
window.addEventListener('resize', scheduleEdges);
window.addEventListener('pageshow', scheduleEdges);
reducedMotion.addEventListener('change', scheduleEdges);
if (window.ResizeObserver) new ResizeObserver(scheduleEdges).observe(document.body);
scheduleEdges();
