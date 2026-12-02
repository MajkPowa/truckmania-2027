'use strict';

// One playhead spans the document. Each visible window presents the same
// source frame, so scrolling backwards does not start another clip or timer.
(() => {
  const cueSheet = document.getElementById('film-timeline');
  if (!cueSheet) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width: 700px)');
  const templates = document.getElementById('film-files').content;
  const source = document.createElement('video');
  source.className = 'film-decoder';
  source.muted = true;
  source.playsInline = true;
  source.preload = 'none';
  source.tabIndex = -1;
  source.setAttribute('aria-hidden', 'true');
  document.body.append(source);
  const frames = JSON.parse(cueSheet.dataset.chapters);
  const sheet = JSON.parse(cueSheet.dataset.sheet);
  const fps = Number(cueSheet.dataset.fps);
  const last = frames.vykladka[1] - 1;
  const windowNodes = [...document.querySelectorAll('[data-film-window]')];
  const visible = new Set();
  const openingPicture = windowNodes[0].querySelector('img');
  const strip = new Image();
  const tiles = [...templates.querySelectorAll('[data-film-tile]')];
  const atlas = cueSheet.dataset.atlas ? JSON.parse(cueSheet.dataset.atlas) : null;
  const decoded = new Map();
  let playhead = null;
  let previousTime = 0;
  let lastScroll = -1000;
  let settleTimer = 0;
  let activeMode = '';
  let scheduled = 0;
  let requested = 0;
  let appliedReduction;
  let posterOnly = false;
  let requestedNativeData = false;
  let stops = [];

  // Decode individual full-HD pictures near the playhead. Keep a short runway
  // on either side for wheel reversals; never replace the Atlas with a contact-sheet thumbnail.
  const hdNodes = [...templates.querySelectorAll('[data-hd-frame]')];
  const hdStart = Number(hdNodes[0]?.dataset.hdFrame);
  const hdEnd = hdStart + hdNodes.length - 1;
  const hdCache = new Map();
  const hdFailed = new Set();
  let hdPending = 0;
  let hdEpoch = 0;
  const atlasRegion = document.querySelector('.world-art');

  function releaseHD() {
    if (!hdCache.size && !hdPending) return;
    hdEpoch++;
    hdCache.clear();
  }

  function warmHD(center, direction) {
    const ahead = mobile.matches ? 8 : 13;
    const behind = mobile.matches ? 3 : 5;
    const remaining = requested - center;
    const coast = Math.abs(remaining) > 4;
    // During a fling the next paint may be many frames away. Predict those
    // positions before filling the local neighbourhood, also in reverse.
    const priority = [0];
    if (coast) {
      for (const time of [17, 34, 52, 74, 100]) {
        priority.push(Math.round(remaining * (1 - Math.exp(-time / 76))));
      }
    }
    priority.push(direction, -direction);
    for (const [index, entry] of hdCache) {
      const offset = (index - center) * direction;
      const useful = offset >= -(coast ? 42 : behind) && offset <= Math.max(ahead + 2, Math.abs(remaining));
      if (entry.ready && !useful) hdCache.delete(index);
    }
    for (let step = 2; step <= ahead; step++) {
      priority.push(direction * step);
      if (step <= behind) priority.push(-direction * step);
    }
    for (const offset of priority) {
      if (hdPending >= (mobile.matches ? 3 : 5)) break;
      const index = center + offset;
      if (index < hdStart || index > hdEnd || hdCache.has(index) || hdFailed.has(index)) continue;
      const entry = {image: new Image(), ready: false};
      const epoch = hdEpoch;
      hdCache.set(index, entry);
      hdPending++;
      entry.image.decoding = 'async';
      entry.image.src = hdNodes[index - hdStart].getAttribute('src');
      entry.image.decode().then(() => { entry.ready = true; }, () => {
        if (epoch === hdEpoch) hdFailed.add(index);
      }).finally(() => {
        hdPending--;
        if (epoch !== hdEpoch && hdCache.get(index) === entry) hdCache.delete(index);
        queue();
      });
    }
  }

  function drawHD(frame, direction) {
    if (!hdNodes.length || frame < hdStart || frame > hdEnd) return false;
    if (!visible.has(atlasRegion)) return false;
    const compact = mobile.matches && atlas
      && Math.max(atlasRegion.clientWidth, atlasRegion.clientHeight * 16 / 9)
          * Math.min(devicePixelRatio, 1.8) <= atlas.tileWidth;
    // On a phone the local strip already exceeds this canvas's physical size.
    // It loads twelve consecutive sharp frames per request instead of one large JPEG.
    if (compact) {
      if (paintSequence(frame, direction, 'atlas-mobil')) return true;
      const current = decoded.get(Math.floor(frame / (atlas.columns * atlas.rows)));
      if (!current?.failed) return true;
    }
    warmHD(frame, direction);
    const canvas = atlasRegion.querySelector('canvas');
    const previous = Number(canvas.dataset.frame);
    let chosen = null;
    let distance = Infinity;
    for (const [index, entry] of hdCache) {
      if (!entry.ready) continue;
      if (Number.isFinite(previous) && (index < Math.min(frame, previous) || index > Math.max(frame, previous))) continue;
      const gap = Math.abs(index - frame);
      if (gap < distance) { chosen = index; distance = gap; }
    }
    if (chosen !== null && distance <= Math.max(15, Math.abs(requested - frame) + 2)) {
      const image = hdCache.get(chosen).image;
      paint(image, 0, 0, image.naturalWidth, image.naturalHeight, chosen, 'atlas-hd');
      return true;
    }
    // A cold seek holds the last sharp frame (or the chapter poster). If the
    // requested local file fails, the general image sequence remains usable.
    return !hdFailed.has(frame);
  }

  function boundary(selector) {
    return Math.max(0, document.querySelector(selector).getBoundingClientRect().top + scrollY -
      document.querySelector('.masthead').offsetHeight);
  }

  function point(name, fraction) {
    const [start, end] = frames[name];
    return Math.round(start + (end - start - 1) * fraction);
  }

  function measure() {
    const bottom = document.documentElement.scrollHeight - innerHeight;
    const stage = boundary('.world-flight');
    const catalogue = boundary('.catalogue-wrap');
    const shortAtlas = matchMedia('(max-width: 650px) and (orientation: portrait)').matches;
    const loadingStops = shortAtlas
      ? [[stage - innerHeight * .67, point('nakladka', .025)],
         [stage, point('nakladka', .49)], [catalogue + innerHeight * .14, point('nakladka', 1)]]
      : [[stage, point('nakladka', .07)], [catalogue, point('nakladka', 1)]];
    stops = [
      [0, 0],
      [boundary('#sluzby'), point('uvod', .98)],
      ...loadingStops,
      [boundary('#mapa'), point('cesta', .02)],
      [boundary('#duvera'), point('cesta', .52)],
      [boundary('#kariera'), point('cesta', .76)],
      [boundary('#poptavka'), point('vykladka', .13)],
      [bottom, last]
    ];
    queue();
  }

  function targetFrame() {
    const y = Math.max(0, scrollY);
    for (let i=1; i<stops.length; i++) {
      const [end, b] = stops[i];
      if (y <= end) {
        const [start, a] = stops[i-1];
        const fraction = Math.min(1,Math.max(0,(y-start)/Math.max(1,end-start)));
        return Math.round(a + (b-a)*fraction);
      }
    }
    return last;
  }

  function paint(media, x, y, w, h, frame, mode, fallbackTarget = null) {
    for (const region of visible) {
      const canvas = region.querySelector('canvas');
      if (fallbackTarget !== null && region.classList.contains('is-painted')) {
        const previous = Number(canvas.dataset.frame);
        // Keep the last clear picture until a sample inside this scroll step is ready.
        if (frame < Math.min(previous, fallbackTarget) || frame > Math.max(previous, fallbackTarget)) continue;
      }
      const widthForCover = Math.max(region.clientWidth, region.clientHeight * w / h);
      const targetWidth = Math.min(w, Math.max(200, Math.ceil(widthForCover * Math.min(devicePixelRatio, 1.8))));
      const targetHeight = Math.round(targetWidth * h / w);
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }
      if (canvas.dataset.mode===mode && Number(canvas.dataset.frame)===frame &&
          region.classList.contains('is-painted') && canvas.dataset.drawWidth===String(targetWidth)) continue;
      const context = canvas.getContext('2d',{alpha:false});
      if (!context) continue;
      context.drawImage(media,x,y,w,h,0,0,targetWidth,targetHeight);
      canvas.dataset.frame = String(frame);
      canvas.dataset.drawWidth = String(targetWidth);
      canvas.dataset.mode = mode;
      region.classList.add('is-painted');
    }
  }

  function nearestFrame(frame) {
    if (!strip.complete || !strip.naturalWidth) return;
    let closest = 0;
    for (let i=1; i<sheet.indices.length; i++) {
      if (Math.abs(sheet.indices[i]-frame)<Math.abs(sheet.indices[closest]-frame)) closest=i;
    }
    const x = (closest % sheet.columns)*sheet.tileWidth;
    const y = Math.floor(closest/sheet.columns)*sheet.tileHeight;
    paint(strip,x,y,sheet.tileWidth,sheet.tileHeight,sheet.indices[closest],'pas',frame);
  }

  function connect() {
    const mode = mobile.matches ? 'mobil' : 'desktop';
    if (mode === activeMode) return;
    activeMode = mode;
    requestedNativeData = false;
    posterOnly = !source.canPlayType('video/mp4; codecs="avc1.640028"');
    if (!strip.getAttribute('src')) strip.src=templates.querySelector('img').getAttribute('src');
    if (!posterOnly) {
      source.src = templates.querySelector('[data-size="'+mode+'"]').getAttribute('src');
      source.preload = 'metadata';
      source.load();
    }
  }

  // Read only a small moving window of complete image pages. These pictures are
  // independently decodable, so forward and reverse cost the same. The native
  // video only seeks for the higher-resolution still once scrolling settles.
  function tilePage(index) {
    if (index<0 || index>=tiles.length) return null;
    if (decoded.has(index)) return decoded.get(index);
    const entry = {image:new Image(), ready:false};
    decoded.set(index,entry);
    entry.image.decoding='async';
    entry.image.src=tiles[index].getAttribute('src');
    entry.image.decode().then(()=>{entry.ready=true;queue()},()=>{entry.failed=true});
    return entry;
  }

  function paintSequence(frame, direction, mode = 'sekvence') {
    if (!atlas || !tiles.length) return false;
    const perPage=atlas.columns*atlas.rows;
    const page=Math.floor(frame/perPage);
    const entry=tilePage(page);
    const maxAhead=mobile.matches ? 2 : 3;
    for (let distance=1; distance<=maxAhead; distance++) tilePage(page+direction*distance);
    tilePage(page-direction);
    for(const key of decoded.keys()) {
      if(Math.abs(key-page)>maxAhead) decoded.delete(key);
    }
    if (!entry?.ready) return false;
    const pos=frame%perPage;
    const x=(pos%atlas.columns)*atlas.tileWidth;
    const y=Math.floor(pos/atlas.columns)*atlas.tileHeight;
    paint(entry.image,x,y,atlas.tileWidth,atlas.tileHeight,frame,mode);
    return true;
  }

  function render(timestamp) {
    scheduled = 0;
    if (reduce.matches || !visible.size || !stops.length) return;
    requested = targetFrame();
    if (requested === 0 && (playhead === null || playhead <= 1 || scrollY === 0)) {
      // The decoded opening still matches frame zero. Some hardware decoders
      // expose metadata before the first presentation surface contains pixels.
      playhead = 0;
      if (openingPicture.complete && openingPicture.naturalWidth) {
        paint(openingPicture, 0, 0, openingPicture.naturalWidth, openingPicture.naturalHeight, 0, 'uvod');
      }
      return;
    }
    connect();
    const delta=Math.min(48,Math.max(1,timestamp-previousTime));
    previousTime=timestamp;
    const withinAtlas = requested >= hdStart && requested <= hdEnd;
    if (playhead === null || Math.abs(requested - playhead) > fps * (withinAtlas ? 3.5 : 1.4)) playhead = requested;
    const direction=requested>=playhead ? 1 : -1;
    playhead+=(requested-playhead)*(1-Math.exp(-delta/(withinAtlas ? 76 : 43)));
    if (Math.abs(requested-playhead)<(withinAtlas ? .78 : .40)) playhead=requested;
    const frame=Math.round(playhead);
    const moving=timestamp-lastScroll<125 || playhead!==requested;

    if (frame >= hdStart && frame <= hdEnd && drawHD(frame, direction)) {
      if (playhead !== requested) queue();
      return;
    }
    if ((frame < hdStart - 24 || frame > hdEnd + 24) && hdCache.size) releaseHD();

    if (!moving && !posterOnly && source.readyState === 1 && !requestedNativeData) {
      requestedNativeData = true;
      source.preload = 'auto';
      source.currentTime = Math.min(requested / fps + .001, source.duration - .5 / fps);
    }
    if ((moving && atlas) || posterOnly || source.readyState<2) {
      if (!paintSequence(frame,direction)) nearestFrame(frame);
      if (playhead!==requested) queue();
      return;
    }
    const time=Math.min(requested/fps, source.duration-.5/fps);
    if(!Number.isFinite(time)) return;
    if(!source.seeking && Math.abs(source.currentTime-time)<.48/fps && source.videoWidth) {
      paint(source,0,0,source.videoWidth,source.videoHeight,requested,'video');
    } else {
      if (!paintSequence(requested,direction)) nearestFrame(requested);
      if (!source.seeking) {
        try { source.currentTime=time; } catch { nearestFrame(requested); }
      }
    }
  }

  function scrollInput() {
    lastScroll=performance.now();
    clearTimeout(settleTimer);
    settleTimer=setTimeout(queue,155);
    queue();
  }

  function queue() {
    if (appliedReduction !== reduce.matches) {
      configure();
      return;
    }
    if (!scheduled && !reduce.matches && visible.size) scheduled=requestAnimationFrame(render);
  }

  function configure() {
    appliedReduction = reduce.matches;
    document.querySelector('.world-flight').classList.toggle('is-scrubbed',!reduce.matches);
    if (reduce.matches) {
      if (scheduled) cancelAnimationFrame(scheduled);
      scheduled=0;
      clearTimeout(settleTimer);
      decoded.clear();
      releaseHD();
      playhead=null;
      source.pause();
      if (source.hasAttribute('src')) {
        source.removeAttribute('src');
        source.load();
      }
      activeMode='';
      windowNodes.forEach(region=>{
        region.classList.remove('is-painted');
        const canvas=region.querySelector('canvas');
        canvas.removeAttribute('data-frame');
        canvas.removeAttribute('data-mode');
      });
    }
    measure();
  }
  const observer = new IntersectionObserver(entries=>{
    for(const entry of entries) {
      if(entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    queue();
  },{rootMargin:'16% 0px'});
  windowNodes.forEach(region=>observer.observe(region));
  source.addEventListener('loadedmetadata',queue);
  source.addEventListener('loadeddata',queue);
  source.addEventListener('seeked',queue);
  source.addEventListener('error',()=>{if(source.hasAttribute('src')){posterOnly=true;queue()}});
  strip.onload=queue;
  openingPicture.addEventListener('load',queue);
  reduce.addEventListener('change',configure);
  mobile.addEventListener('change',queue);
  addEventListener('pageshow',measure);
  addEventListener('resize',measure);
  addEventListener('scroll',scrollInput,{passive:true});
  if (window.ResizeObserver) new ResizeObserver(measure).observe(document.body);
  document.fonts.ready.then(measure);
  configure();
})();