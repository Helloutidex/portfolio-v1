/* admin-video.js — shrinks MP4 / MOV / WebM clips in the browser before they are published.
   Re-encodes to H.264 MP4 (web-optimised, so it starts playing before it has fully downloaded),
   scales anything wider than 1920px down, and makes a poster picture so the page shows something instantly.
   Exposes window.VideoPack = { supported(), compress(file, opts, onProgress), poster(file) } */
(function(){
  const MUX_SRC = 'assets/vendor/mp4-muxer.js?v=1';
  let muxLoad;
  function loadMuxer(){
    if (window.Mp4Muxer) return Promise.resolve();
    return muxLoad || (muxLoad = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = MUX_SRC; s.onload = res; s.onerror = () => rej(new Error('Could not load the video tool'));
      document.head.appendChild(s);
    }));
  }
  const supported = () => !!(window.VideoEncoder && window.VideoFrame && window.isSecureContext !== false);
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  const BPP = { small: 0.045, balanced: 0.065, best: 0.095 };   // bits per pixel per frame: the quality dial

  function openVideo(file){
    const url = URL.createObjectURL(file), v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('This video could not be read here')), 15000);
      v.onloadeddata = () => { clearTimeout(t); res({ v, url }); };
      v.onerror = () => { clearTimeout(t); URL.revokeObjectURL(url); rej(new Error('This browser cannot open that video format')); };
      v.src = url;
    });
  }
  const seek = (v, t) => new Promise((res, rej) => {
    const to = setTimeout(() => { v.onseeked = null; rej(new Error('Seeking timed out')); }, 8000);
    v.onseeked = () => { clearTimeout(to); v.onseeked = null; res(); };
    v.currentTime = t;
  });
  async function probeFps(v){
    if (!v.requestVideoFrameCallback) return 30;
    try {
      const times = [];
      await new Promise(res => {
        let n = 0; const stop = setTimeout(res, 1500);
        const cb = (now, meta) => { times.push(meta.mediaTime); if (++n < 14 && !v.ended) v.requestVideoFrameCallback(cb); else { clearTimeout(stop); res(); } };
        v.requestVideoFrameCallback(cb); v.currentTime = 0; v.play().catch(() => res());
      });
      v.pause(); v.currentTime = 0;
      let min = Infinity; for (let i = 1; i < times.length; i++) { const d = times[i] - times[i - 1]; if (d > 0.004 && d < min) min = d; }
      const fps = min < Infinity ? 1 / min : 30;
      return [24, 25, 30, 50, 60].reduce((a, b) => Math.abs(b - fps) < Math.abs(a - fps) ? b : a);
    } catch (e) { return 30; }
  }
  const posterOf = (canvas, maxW) => {
    const w = Math.min(maxW, canvas.width), h = Math.round(canvas.height * w / canvas.width);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(canvas, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.8);
  };

  // just a poster picture (used when a clip is uploaded without compressing)
  async function poster(file){
    const { v, url } = await openVideo(file);
    try {
      await seek(v, Math.min(0.5, (v.duration || 1) / 2));
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
      return { poster: posterOf(c, 1280), w: v.videoWidth, h: v.videoHeight };
    } finally { URL.revokeObjectURL(url); }
  }

  async function decodeAudio(file){
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    const ctx = new AC();
    try { return await ctx.decodeAudioData(await file.arrayBuffer()); }
    catch (e) { return null; }          // no sound track (or unreadable) → silent clip
    finally { ctx.close && ctx.close(); }
  }

  async function compress(file, opts, onProgress){
    opts = opts || {}; const progress = onProgress || (() => {});
    await loadMuxer();
    const { v, url } = await openVideo(file);
    let encoder, aEncoder;
    try {
      const vw = v.videoWidth, vh = v.videoHeight, dur = v.duration;
      if (!vw || !vh || !isFinite(dur) || dur <= 0) throw new Error('Unreadable video');
      const maxW = opts.maxWidth || 1920, scale = Math.min(1, maxW / vw);
      const w = even(vw * scale), h = even(vh * scale);
      const fps = Math.min(opts.maxFps || 30, await probeFps(v));
      const bitrate = Math.round(Math.min(10e6, Math.max(350e3, w * h * fps * (BPP[opts.quality] || BPP.balanced))));
      const area = w * h, level = area <= 921600 ? '1f' : area <= 2088960 ? '28' : '32';
      const cfgBase = { width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } };
      let cfg = null;
      for (const codec of ['avc1.6400' + level, 'avc1.4d00' + level, 'avc1.4200' + level]) {
        const c = { ...cfgBase, codec };
        try { const s = await VideoEncoder.isConfigSupported(c); if (s && s.supported) { cfg = s.config || c; break; } } catch (e) {}
      }
      if (!cfg) throw new Error('This browser cannot encode H.264 video');

      let audioBuf = null;
      if (opts.keepSound) {
        if (!window.AudioEncoder) throw new Error('This browser cannot keep sound while compressing');
        audioBuf = await decodeAudio(file);
      }
      const ch = audioBuf ? Math.min(2, audioBuf.numberOfChannels) : 0;
      const target = new Mp4Muxer.ArrayBufferTarget();
      const muxer = new Mp4Muxer.Muxer({
        target, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
        video: { codec: 'avc', width: w, height: h, frameRate: fps },
        ...(audioBuf ? { audio: { codec: 'aac', numberOfChannels: ch, sampleRate: audioBuf.sampleRate } } : {})
      });
      let encErr = null;
      encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { encErr = e; } });
      encoder.configure(cfg);

      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const g = canvas.getContext('2d', { alpha: false });
      const total = Math.max(1, Math.floor(dur * fps)), posterAt = Math.min(total - 1, Math.round(fps * 0.5));
      const keyEvery = Math.round(fps * 2); let posterURL = '';
      for (let i = 0; i < total; i++) {
        if (encErr) throw encErr;
        await seek(v, Math.min(dur - 0.001, (i + 0.5) / fps));
        g.drawImage(v, 0, 0, w, h);
        if (i === posterAt) posterURL = posterOf(canvas, 1280);
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % keyEvery === 0 }); frame.close();
        while (encoder.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 4));
        if (i % 4 === 0) progress(i / total * (audioBuf ? 0.92 : 0.98));
      }
      await encoder.flush(); encoder.close(); encoder = null;
      if (encErr) throw encErr;

      if (audioBuf) {                                   // sound: AAC at 128 kbps
        aEncoder = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: e => { encErr = e; } });
        aEncoder.configure({ codec: 'mp4a.40.2', sampleRate: audioBuf.sampleRate, numberOfChannels: ch, bitrate: 128000 });
        const step = audioBuf.sampleRate;               // one second per chunk
        for (let off = 0; off < audioBuf.length; off += step) {
          const n = Math.min(step, audioBuf.length - off), data = new Float32Array(n * ch);
          for (let c = 0; c < ch; c++) data.set(audioBuf.getChannelData(c).subarray(off, off + n), c * n);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: audioBuf.sampleRate, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round(off * 1e6 / audioBuf.sampleRate), data });
          aEncoder.encode(ad); ad.close();
        }
        await aEncoder.flush(); aEncoder.close(); aEncoder = null;
        if (encErr) throw encErr;
      }
      muxer.finalize(); progress(1);
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      // never make a file bigger: if the original was already lean, keep it
      if (/mp4/i.test(file.type) && blob.size >= file.size * 0.95 && !audioBuf) return { blob: file, poster: posterURL, w: vw, h: vh, compressed: false };
      return { blob, poster: posterURL, w, h, compressed: true };
    } finally {
      try { encoder && encoder.close(); } catch (e) {}
      try { aEncoder && aEncoder.close(); } catch (e) {}
      URL.revokeObjectURL(url);
    }
  }
  window.VideoPack = { supported, compress, poster };
})();
