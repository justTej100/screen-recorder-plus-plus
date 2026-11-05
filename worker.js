// Tick: drives canvas drawing while the tab is hidden. Writer: appends chunks to an OPFS file (crash-safe).
// A failed write (for example a full disk) is reported once and later writes are dropped, so what was saved stays playable.
const files = {};
let q = Promise.resolve();
onmessage = e => { const d = e.data; q = q.then(() => handle(d)).catch(err => fail(d.name, err)); };
function fail(name, err) {
  const f = files[name] ??= { pos: 0 };
  if (f.error) return;
  f.error = err?.name === 'QuotaExceededError' ? 'your disk or browser storage is full' : String(err?.message || err);
  try { f.h?.truncate(f.pos); } catch {}   // drop a half-written chunk
  postMessage({ t: 'error', error: f.error });
}
async function handle(d) {
  if (d.t === 'tick') setInterval(() => postMessage(0), 33);
  if (d.t === 'open') {
    const root = await navigator.storage.getDirectory();
    const h = await (await root.getFileHandle(d.name, { create: true })).createSyncAccessHandle();
    files[d.name] = { h, pos: 0 };
  }
  if (d.t === 'w') {
    const f = files[d.name]; if (f.error) return;
    const at = d.at ?? f.pos, data = new Uint8Array(d.buf), n = f.h.write(data, { at });
    if (n < data.length) throw new DOMException('Short write', 'QuotaExceededError');
    f.pos = Math.max(f.pos, at + n);
    if (d.at === undefined) f.h.flush(); else postMessage({ t: 'ok' });   // exports write by position and wait for each write
  }
  if (d.t === 'close') {   // always answers, whatever went wrong before
    const f = files[d.name]; try { f?.h?.close(); } catch {}
    delete files[d.name]; postMessage({ t: 'closed', error: f?.error });
  }
}
