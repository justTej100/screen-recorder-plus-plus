// Fast export. Edits never change the picture, so the video is copied as it is and only the sound is rebuilt.
// Anything this can't handle throws, and the editor falls back to playing the recording in real time.
import * as MB from './vendor/mediabunny.js';
const RATE = 48000, BLOCK = RATE / 2, FADE = RATE * .003;

// ---- H.264 settings (SPS and PPS). A video can only be cut at a key frame, so the frames between the trim point and
// the next key frame are re-encoded. They have their own settings, so the copied part has to carry the original ones.
function settingsOf(avcC) {
  const b = new Uint8Array(ArrayBuffer.isView(avcC) ? avcC.buffer.slice(avcC.byteOffset, avcC.byteOffset + avcC.byteLength) : avcC), out = [];
  if (b[0] !== 1 || (b[4] & 3) !== 3) throw new Error('unexpected H.264 layout');
  let p = 6;
  const take = n => { while (n--) { const len = b[p] << 8 | b[p + 1]; out.push(0, 0, b[p], b[p + 1], ...b.subarray(p + 2, p + 2 + len)); p += 2 + len; } };
  take(b[5] & 31); take(b[p++]);
  return new Uint8Array(out);
}
const hasSettings = d => { const v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (let p = 0; p + 4 < d.length; p += 4 + v.getUint32(p)) if ((d[p + 4] & 31) === 7) return true; return false; };

async function encodeHead(track, config, a, end) {
  const packets = []; let head, failed;
  const enc = new VideoEncoder({ output: (c, m) => { head ??= m?.decoderConfig; packets.push(MB.EncodedPacket.fromEncodedChunk(c)); }, error: e => { failed = e; } });
  const set = { codec: config.codec, width: config.codedWidth, height: config.codedHeight, bitrate: 12e6, framerate: 30, avc: { format: 'avc' } };
  if (!(await VideoEncoder.isConfigSupported(set)).supported) throw new Error('no H.264 encoder');
  enc.configure(set);
  try {
    let first = true;
    for await (const s of new MB.VideoSampleSink(track).samples(a, end)) {
      const f = s.toVideoFrame(), at = new VideoFrame(f, { timestamp: Math.round(Math.max(0, s.timestamp - a) * 1e6), duration: Math.round(s.duration * 1e6) });
      enc.encode(at, { keyFrame: first }); first = false; at.close(); f.close(); s.close();
      while (enc.encodeQueueSize > 8 && !failed) await new Promise(r => { enc.addEventListener('dequeue', r, { once: true }); setTimeout(r, 500); });
    }
    await enc.flush();
  } finally { if (enc.state !== 'closed') enc.close(); }
  if (failed) throw failed;
  if (!head?.description || !packets.length) throw new Error('the start could not be re-encoded');
  return { packets, config: head };
}

// Packets of the kept part, starting at time 0
async function* videoPackets(track, a, b) {
  const sink = new MB.EncodedPacketSink(track), config = await track.getDecoderConfig();
  if (track.codec !== 'avc' || !config?.description) throw new Error('not an H.264 recording');
  let from = await sink.getKeyPacket(a, { verifyKeyPackets: true }) ?? await sink.getFirstKeyPacket({ verifyKeyPackets: true }), use = config, settings = null;
  if (from.timestamp < a - .001) {
    const next = await sink.getNextKeyPacket(from, { verifyKeyPackets: true }), end = Math.min(b, next?.timestamp ?? b);
    const head = await encodeHead(track, config, a, end);
    use = head.config; settings = settingsOf(config.description);
    for (const p of head.packets) yield [p, use];
    if (!next || next.timestamp >= b) return;
    from = next;
  }
  let last = -1, first = !settings;
  for await (const p of sink.packets(from)) {
    if (p.timestamp <= last) throw new Error('frames are out of order');
    last = p.timestamp; if (p.timestamp >= b) return;
    let data = p.data;
    if (settings && p.type === 'key' && !hasSettings(data)) { data = new Uint8Array(settings.length + p.data.length); data.set(settings); data.set(p.data, settings.length); }
    const t = first ? 0 : Math.max(0, p.timestamp - a), end = Math.min(p.timestamp + p.duration, b) - a; first = false;
    yield [p.clone({ data, timestamp: t, duration: Math.max(0, end - t) }), use];
  }
}

// ---- Sound. Sources add themselves to stereo blocks, addressed by sample number from the trim point.
async function trackSource(file, a, b) {
  const input = new MB.Input({ source: new MB.BlobSource(file), formats: [MB.MP4] }), track = await input.getPrimaryAudioTrack();
  if (!track) { input.dispose(); return null; }
  if (!await track.canDecode() || track.sampleRate !== RATE) { input.dispose(); throw new Error('this sound format can’t be read quickly'); }
  const it = new MB.AudioSampleSink(track).samples(a, b); let held = [], end = null, over = false;
  return {
    async add(from, n, out) {
      while (!over && (!held.length || held.at(-1).at + held.at(-1).n < from + n)) {
        const { value: s, done } = await it.next(); if (done) { over = true; break; }
        let at = Math.round((s.timestamp - a) * RATE); if (end !== null && Math.abs(at - end) < 240) at = end;   // rounding, not a real gap
        const ch = [0, Math.min(1, s.numberOfChannels - 1)].map(planeIndex => { const d = new Float32Array(s.numberOfFrames); s.copyTo(d, { planeIndex, format: 'f32-planar' }); return d; });
        held.push({ at, n: s.numberOfFrames, ch }); end = at + s.numberOfFrames; s.close();
      }
      for (const h of held) mixIn(h, from, n, out);
      held = held.filter(h => h.at + h.n > from + n);
    },
    async close() { await it.return?.(); input.dispose(); }
  };
}
function mixIn({ at, n: len, ch }, from, n, out) {
  const s = Math.max(from, at), e = Math.min(from + n, at + len);
  for (let c = 0; c < 2; c++) for (let i = s; i < e; i++) out[c * n + i - from] += ch[c][i - at];
}
// Silence the muted ranges, with a 3 ms fade just outside them so the cut doesn't click
function silence(mutes, from, n, out) {
  for (const { s, e } of mutes) for (let i = Math.max(from, Math.ceil(s - FADE)); i < Math.min(from + n, e + FADE); i++) {
    const g = i < s ? (s - i) / FADE : i >= e ? (i - e) / FADE : 0; out[i - from] *= g; out[n + i - from] *= g;
  }
}
async function voiceover(mu, a) {
  const d = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await mu.vo.arrayBuffer()), n = Math.min(d.length, Math.round((mu.e - mu.s) * RATE));
  return { at: Math.round((mu.s - a) * RATE), n, ch: [0, Math.min(1, d.numberOfChannels - 1)].map(c => d.getChannelData(c)) };
}

// files: { main, mic, sys, mix } as Files. open(kind) returns a writer. Resolves once everything is written.
export async function fastExport({ files, a, b, mutes, open, progress, signal }) {
  const closers = [], outputs = [];
  try {
    const codec = await MB.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 }) ? 'aac' : 'opus';
    if (!await MB.canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 })) throw new Error('no sound encoder');
    const input = new MB.Input({ source: new MB.BlobSource(files.main), formats: [MB.MP4] }); closers.push(() => input.dispose());
    const track = await input.getPrimaryVideoTrack(); if (!track) throw new Error('no picture');
    const source = async f => { const s = f && await trackSource(f, a, b); if (s) closers.push(() => s.close()); return s; };
    const mic = await source(files.mic), sys = await source(files.sys), mix = await source(files.mix);
    const vos = await Promise.all(mutes.filter(m => m.vo).map(m => voiceover(m, a))), cuts = mutes.map(m => ({ s: (m.s - a) * RATE, e: (m.e - a) * RATE }));

    const make = async (kind, video) => {
      const w = open(kind), output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: false }), target: new MB.StreamTarget(new WritableStream({ write: c => w.writeAt(c.data.slice().buffer, c.position) }), { chunked: true, chunkSize: 4 << 20 }) });
      outputs.push(output);
      const audio = new MB.AudioSampleSource({ codec, bitrate: 192000 }), pic = video && new MB.EncodedVideoPacketSource('avc');
      if (pic) output.addVideoTrack(pic); output.addAudioTrack(audio); await output.start();
      return { audio, pic };
    };
    const main = await make('main', true), voiceOut = files.mic || vos.length ? await make('mic') : null, sysOut = files.sys ? await make('sys') : null;
    const emit = (o, data, from) => { const s = new MB.AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: RATE, timestamp: from / RATE }); return o.audio.add(s).finally(() => s.close()); };

    // Sound and picture move forward together, half a second at a time, so little is held in memory
    const video = videoPackets(track, a, b); closers.push(() => video.return()); let next = await video.next();
    const total = Math.max(1, Math.round((b - a) * RATE));
    for (let from = 0; from < total; from += BLOCK) {
      signal.throwIfAborted();
      const n = Math.min(BLOCK, total - from), voice = new Float32Array(n * 2), rest = new Float32Array(n * 2), jobs = [];
      await Promise.all([mic?.add(from, n, voice), sys?.add(from, n, rest)]);
      silence(cuts, from, n, voice); vos.forEach(v => mixIn(v, from, n, voice));
      if (voiceOut) jobs.push(emit(voiceOut, voice.slice(), from));
      if (sysOut) jobs.push(emit(sysOut, rest.slice(), from));
      await mix?.add(from, n, rest);
      for (let i = 0; i < rest.length; i++) rest[i] += voice[i];
      jobs.push(emit(main, rest, from)); await Promise.all(jobs);
      for (const until = from + n >= total ? Infinity : (from + n) / RATE; !next.done && next.value[0].timestamp < until; next = await video.next()) await main.pic.add(next.value[0], { decoderConfig: next.value[1] });
      progress(Math.min(b - a, (from + n) / RATE));
    }
    signal.throwIfAborted();
    await Promise.all(outputs.map(o => o.finalize()));
  } catch (e) {
    await Promise.all(outputs.map(o => o.cancel().catch(() => {}))); throw e;
  } finally { for (const c of closers) await Promise.resolve().then(c).catch(() => {}); }
}
