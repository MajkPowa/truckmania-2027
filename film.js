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
  const openingSamples = [...templates.querySelectorAll('[data-opening]')].map(node=>({
    node, frame:Number(node.dataset.opening), profile:node.dataset.profile, image:null, ready:false, failed:false
  })).sort((a,b)=>a.frame-b.frame);
  let openingPending=null;
  const strip = new Image();
  const tiles = [...templates.querySelectorAll('[data-film-tile]')];
  const nativeModes = {};
  for (const mode of ['desktop', 'mobil']) {
    nativeModes[mode] = {
      movie:templates.querySelector('[data-size="'+mode+'"]'),
      clips:[...templates.querySelectorAll('[data-clip-size="'+mode+'"]')]
        .map(node=>({node,start:Number(node.dataset.start)}))
        .sort((a,b)=>b.start-a.start)
    };
  }
  const nativeSupported = !!source.canPlayType('video/mp4; codecs="avc1.640028"');
  const failedNative = new WeakSet();
  const atlas = cueSheet.dataset.atlas ? JSON.parse(cueSheet.dataset.atlas) : null;
  const decoded = new Map();
  let playhead = null;
  let previousTime = 0;
  let lastScroll = -1000;
  let settleTimer = 0;
  let nativeNode = null;
  let nativePositioned = false;
  let scheduled = 0;
  let requested = 0;
  let appliedReduction;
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
  let hdLatency = Infinity;
  const atlasRegion = document.querySelector('.world-art');
  const atlasCanvas = atlasRegion.querySelector('canvas');

  function releaseHD() {
    if (!hdCache.size && !hdPending) return;
    hdEpoch++;
    for (const entry of hdCache.values()) if (!entry.ready) entry.image.removeAttribute('src');
    hdCache.clear();
  }

  function warmHD(center, direction, moving) {
    const ahead = mobile.matches ? 8 : 13;
    const behind = mobile.matches ? 3 : 5;
    const remaining = requested - center;
    const coast = Math.abs(remaining) > 4;
    // During a fling the next paint may be many frames away. Predict those
    // positions before filling the local neighbourhood, also in reverse.
    const priority = [0];
    const nearby = [...hdCache].some(([i,entry])=>entry.ready && Math.abs(i-center)<=ahead);
    const previous = Number(atlasCanvas.dataset.frame);
    const quick = hdLatency<75 && Number.isFinite(previous);
    if (coast && !nearby) priority.push(remaining);
    if (moving && (nearby || quick) && coast) {
      for (const time of [17, 34, 52, 74, 100]) {
        priority.push(Math.round(remaining * (1 - Math.exp(-time / 76))));
      }
    }
    if (nearby) priority.push(direction, -direction);
    for (const [index, entry] of hdCache) {
      const offset = (index - center) * direction;
      const useful = offset >= -(coast ? 42 : behind) && offset <= Math.max(ahead + 2, Math.abs(remaining));
      // On a slow link an in-flight frame can arrive behind the playhead
      // but still advance what the reader actually sees.
      const advances = moving && Number.isFinite(previous) && (index-previous)*direction>0 && offset<=0;
      const distant = Math.abs(index-center)>90 && Math.abs(index-requested)>90;
      if (!useful && !advances && (entry.ready || distant)) {
        hdCache.delete(index);
        if (!entry.ready) entry.image.removeAttribute('src');
      }
    }
    const runway=moving ? ahead : (quick?8:2);
    for (let step = 2; nearby && step <= runway; step++) {
      priority.push(direction * step);
      if (step <= behind) priority.push(-direction * step);
    }
    for (const offset of priority) {
      if (hdPending >= (moving ? (mobile.matches?3:5) : 1)) break;
      const index = center + offset;
      if (index < hdStart || index > hdEnd || hdCache.has(index) || hdFailed.has(index)) continue;
      const entry = {image: new Image(), ready: false};
      const epoch = hdEpoch;
      const started = performance.now();
      hdCache.set(index, entry);
      hdPending++;
      entry.image.decoding = 'async';
      entry.image.fetchPriority = offset===0 ? 'high' : 'low';
      entry.image.src = hdNodes[index - hdStart].getAttribute('src');
      entry.image.decode().then(() => {
        entry.ready = true;
        if (epoch===hdEpoch) {
          const elapsed=performance.now()-started;
          hdLatency=Number.isFinite(hdLatency)?hdLatency*.6+elapsed*.4:elapsed;
        }
      }, () => {
        if (epoch === hdEpoch && hdCache.get(index)===entry) hdFailed.add(index);
      }).finally(() => {
        hdPending--;
        if (epoch !== hdEpoch && hdCache.get(index) === entry) hdCache.delete(index);
        queue();
      });
    }
  }

  function drawHD(frame, direction, moving) {
    if (!hdNodes.length || frame < hdStart || frame > hdEnd) return false;
    if (!visible.has(atlasRegion)) return false;
    const compact = mobile.matches && atlas
      && Math.max(atlasRegion.clientWidth, atlasRegion.clientHeight * 16 / 9)
          * Math.min(devicePixelRatio, 1.8) <= atlas.tileWidth;
    // On a phone the local strip already exceeds this canvas's physical size.
    // It loads twelve consecutive sharp frames per request instead of one large JPEG.
    if (compact) {
      if (paintSequence(frame, direction, moving, 'atlas-mobil')) return true;
      const current = decoded.get(Math.floor(frame / (atlas.columns * atlas.rows)));
      if (!current?.failed) return true;
    }
    warmHD(frame, direction, moving);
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
    if (chosen !== null && (moving || distance <= Math.max(15, Math.abs(requested - frame) + 2))) {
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
    if (!strip.getAttribute('src')) strip.src=templates.querySelector('img:not([data-opening]):not([data-film-tile]):not([data-hd-frame])').getAttribute('src');
    if (!strip.complete || !strip.naturalWidth) return;
    let closest = 0;
    for (let i=1; i<sheet.indices.length; i++) {
      if (Math.abs(sheet.indices[i]-frame)<Math.abs(sheet.indices[closest]-frame)) closest=i;
    }
    const x = (closest % sheet.columns)*sheet.tileWidth;
    const y = Math.floor(closest/sheet.columns)*sheet.tileHeight;
    paint(strip,x,y,sheet.tileWidth,sheet.tileHeight,sheet.indices[closest],'pas',frame);
  }

  function firstPictures() {
    if (!visible.has(windowNodes[0]) || document.hidden) return [];
    const profile=mobile.matches?'mobil':'desktop';
    return openingSamples.filter(s=>s.profile===profile);
  }

  function loadOpening(sample) {
    if (!sample || openingPending || sample.image || sample.failed) return;
    const image=new Image();
    openingPending=sample;
    sample.image=image;
    image.decoding='async';
    image.fetchPriority='high';
    image.src=sample.node.getAttribute('src');
    image.decode().then(()=>{
      if (sample.image===image) sample.ready=true;
    },()=>{
      if (sample.image===image) sample.failed=true;
    }).finally(()=>{
      if (sample.image===image) openingPending=null;
      queue();
    });
  }

  function releaseOpening() {
    if (!openingPending) return;
    openingPending.image.removeAttribute('src');
    openingPending.image=null;
    openingPending=null;
  }

  function bridgeOpening(samples) {
    const shown=Number(windowNodes[0].querySelector('canvas').dataset.frame)||0;
    const dir=Math.sign(requested-shown);
    const candidates=samples.filter(s=>(s.frame-shown)*dir>0 && (requested-s.frame)*dir>=0)
      .sort((a,b)=>Math.abs(a.frame-requested)-Math.abs(b.frame-requested));
    const best=candidates.find(s=>s.ready);
    if (best) {
      paint(best.image,0,0,best.image.naturalWidth,best.image.naturalHeight,best.frame,'uvodni-detail');
      if ((best.frame-playhead)*dir>0) playhead=best.frame;
    }
    if (candidates[0]!==best) loadOpening(candidates.find(s=>!s.failed));
  }

  function releaseNative() {
    nativeNode=null;
    if (!source.hasAttribute('src')) return;
    source.removeAttribute('src');
    source.load();
  }

  function nativeStill(frame) {
    if (!nativeSupported) return false;
    const mode=nativeModes[mobile.matches?'mobil':'desktop'];
    const clip=mode.clips.find(c=>c.start<=frame);
    const useClip=clip && !failedNative.has(clip.node);
    const node=useClip ? clip.node : mode.movie;
    if (!node || failedNative.has(node)) return false;
    if (node!==nativeNode) {
      nativeNode=node;
      nativePositioned=false;
      source.preload='metadata';
      source.src=node.getAttribute('src');
      source.load();
      return false;
    }
    if (source.seeking || source.readyState<1 || !Number.isFinite(source.duration)) return false;
    const time=Math.min((frame-(useClip?clip.start:0)+.10)/fps,source.duration-.4/fps);
    if (!nativePositioned || Math.abs(source.currentTime-time)>=.48/fps) {
      // Even at the first keyframe, wait for an explicit decoder seek before
      // reading the surface. Some decoders briefly expose a black frame at t=0.
      try { source.currentTime=time; nativePositioned=true; } catch { return false; }
    } else if (source.readyState>=2 && source.videoWidth) {
      paint(source,0,0,source.videoWidth,source.videoHeight,frame,'video');
      return true;
    } else if (source.preload!=='auto') {
      source.preload='auto';
    }
    return false;
  }

  // Read only a small moving window of complete image pages. These pictures are
  // independently decodable, so forward and reverse cost the same. The native
  // video only seeks for the higher-resolution still once scrolling settles.
  function tilePage(index, priority='low') {
    if (index<0 || index>=tiles.length) return null;
    if (decoded.has(index)) return decoded.get(index);
    const entry = {image:new Image(), ready:false};
    decoded.set(index,entry);
    entry.image.decoding='async';
    entry.image.fetchPriority=priority;
    entry.image.src=tiles[index].getAttribute('src');
    entry.image.decode().then(()=>{entry.ready=true;queue()},()=>{entry.failed=true;queue()});
    return entry;
  }

  function trimPages(page,radius) {
    for (const [key,old] of decoded) {
      if (Math.abs(key-page)<=radius) continue;
      decoded.delete(key);
      if (!old.ready) old.image.removeAttribute('src');
    }
  }

  function paintSequence(frame, direction, moving, mode = 'sekvence') {
    if (!atlas || !tiles.length) return false;
    const perPage=atlas.columns*atlas.rows;
    const page=Math.floor(frame/perPage);
    const entry=tilePage(page,'high');
    const maxAhead=mobile.matches ? 2 : 3;
    trimPages(page,maxAhead);
    if (!entry?.ready) return false;
    const pos=frame%perPage;
    const x=(pos%atlas.columns)*atlas.tileWidth;
    const y=Math.floor(pos/atlas.columns)*atlas.tileHeight;
    paint(entry.image,x,y,atlas.tileWidth,atlas.tileHeight,frame,mode);
    if (moving) {
      for (let distance=1; distance<=maxAhead; distance++) {
        if (!tilePage(page+direction*distance)?.ready) break;
      }
    }
    return true;
  }

  function render(timestamp) {
    scheduled = 0;
    if (reduce.matches || document.hidden || !visible.size || !stops.length) return;
    requested = targetFrame();
    if (requested === 0 && (playhead === null || playhead <= 1 || scrollY === 0)) {
      // The decoded opening still matches frame zero. Some hardware decoders
      // expose metadata before the first presentation surface contains pixels.
      playhead = 0;
      if (openingPicture.complete && openingPicture.naturalWidth) {
        const [first]=firstPictures();
        loadOpening(first);
        const page=atlas && visible.has(windowNodes[0]) && (!first || first.ready || first.failed) && tilePage(0);
        if (page?.ready && atlas.tileWidth>openingPicture.naturalWidth) {
          paintSequence(0,1,false,'uvod');
        } else {
          paint(openingPicture, 0, 0, openingPicture.naturalWidth, openingPicture.naturalHeight, 0, 'uvod');
        }
      }
      return;
    }
    const delta=Math.min(48,Math.max(1,timestamp-previousTime));
    previousTime=timestamp;
    const withinAtlas = requested >= hdStart && requested <= hdEnd;
    if (playhead === null || Math.abs(requested - playhead) > fps * (withinAtlas ? 3.5 : 1.4)) playhead = requested;
    const direction=requested>=playhead ? 1 : -1;
    playhead+=(requested-playhead)*(1-Math.exp(-delta/(withinAtlas ? 76 : 43)));
    if (Math.abs(requested-playhead)<(withinAtlas ? .78 : .40)) playhead=requested;
    const frame=Math.round(playhead);
    const moving=timestamp-lastScroll<125 || playhead!==requested;

    if (frame >= hdStart && frame <= hdEnd && drawHD(frame, direction, moving)) {
      if (atlas) trimPages(Math.floor(frame/(atlas.columns*atlas.rows)),3);
      if (playhead !== requested) queue();
      return;
    }
    if ((frame < hdStart - 24 || frame > hdEnd + 24) && hdCache.size) releaseHD();

    const opening = requested<=fps && visible.has(windowNodes[0]) ? firstPictures() : [];
    const first = opening[0];
    if (first && requested>=first.frame && !first.ready && !first.failed && !decoded.get(0)?.ready) {
      // On a very slow first visit a single full-size picture can show the
      // first scroll step before a twelve-frame page or a native clip arrives.
      loadOpening(first);
      return;
    }
    if ((!moving || !atlas) && nativeStill(requested)) return;
    if (!paintSequence(frame,direction,moving)) {
      if (opening.length) bridgeOpening(opening);
      const current=atlas && decoded.get(Math.floor(frame/(atlas.columns*atlas.rows)));
      // The poster/last sharp picture stays in place during a normal decode.
      // Download the contact sheet only when the exact image page fails.
      if (!current || current.failed) nearestFrame(frame);
    }
    if(playhead!==requested) queue();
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
      for (const entry of decoded.values()) if (!entry.ready) entry.image.removeAttribute('src');
      decoded.clear();
      releaseOpening();
      releaseHD();
      playhead=null;
      source.pause();
      releaseNative();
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
      if(entry.isIntersecting && entry.intersectionRect.width>0 && entry.intersectionRect.height>0) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    if (!visible.has(windowNodes[0])) releaseOpening();
    queue();
  },{threshold:[0,.001]});
  windowNodes.forEach(region=>observer.observe(region));
  source.addEventListener('loadedmetadata',queue);
  source.addEventListener('loadeddata',queue);
  source.addEventListener('seeked',queue);
  source.addEventListener('error',()=>{
    if (!source.error || !nativeNode) return;
    failedNative.add(nativeNode);
    releaseNative();
    queue();
  });
  strip.onload=queue;
  openingPicture.addEventListener('load',queue);
  reduce.addEventListener('change',configure);
  mobile.addEventListener('change',()=>{releaseNative();releaseHD();releaseOpening();queue()});
  document.addEventListener('visibilitychange',queue);
  addEventListener('pageshow',measure);
  addEventListener('resize',measure);
  addEventListener('scroll',scrollInput,{passive:true});
  if (window.ResizeObserver) new ResizeObserver(measure).observe(document.body);
  document.fonts.ready.then(measure);
  configure();
})();
