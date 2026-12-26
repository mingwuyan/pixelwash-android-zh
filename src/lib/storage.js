// 应用私有存储：安卓端用 Capacitor Filesystem（Directory.Data，持久、无需权限），
// 网页端用 IndexedDB。统一按 path 存二进制与 JSON，供蒙版库与分段任务使用。

import { isNative } from '../ui/common.js';

const CH = 2 * 1024 * 1024; // 分片写入，降低安卓桥单次传输压力

function b64ToBytes(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

let fs = null, dir = null;
async function nativeFs() {
  if (!fs) {
    const mod = await import('@capacitor/filesystem');
    fs = mod.Filesystem; dir = mod.Directory.Data;
  }
  return { fs, dir };
}

let dbp = null;
function webDb() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open('pixelwash-files', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('files')) r.result.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function webPut(path, blob) {
  const db = await webDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(blob, path);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
async function webGet(path) {
  const db = await webDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', 'readonly');
    const r = tx.objectStore('files').get(path);
    r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error);
  });
}
async function webDel(path) {
  const db = await webDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(path);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
async function webKeys(prefix) {
  const db = await webDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', 'readonly');
    const r = tx.objectStore('files').getAllKeys();
    r.onsuccess = () => res((r.result || []).filter(k => typeof k === 'string' && k.startsWith(prefix)));
    r.onerror = () => rej(r.error);
  });
}

export async function writeFile(path, data) {
  const u8 = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data)
    : typeof data === 'string' ? new TextEncoder().encode(data)
      : new Uint8Array(await data.arrayBuffer());
  if (!isNative()) { await webPut(path, new Blob([u8])); return; }
  const { fs, dir } = await nativeFs();
  const p = path.split('/'); const name = p.pop(), folder = p.join('/');
  const opts = { path, directory: dir, recursive: true };
  for (let off = 0; off < u8.length; off += CH) {
    const b64 = bytesToB64(u8.subarray(off, off + CH));
    if (off === 0) await fs.writeFile({ ...opts, data: b64 });
    else await fs.appendFile({ path, directory: dir, data: b64 });
  }
  if (!u8.length) await fs.writeFile({ ...opts, data: '' });
}
export async function readBytes(path) {
  if (!isNative()) {
    const b = await webGet(path);
    return b ? new Uint8Array(await b.arrayBuffer()) : null;
  }
  const { fs, dir } = await nativeFs();
  try { const r = await fs.readFile({ path, directory: dir }); return b64ToBytes(typeof r.data === 'string' ? r.data : ''); }
  catch { return null; }
}
export async function readBlob(path, mime = 'video/mp4') {
  if (!isNative()) return await webGet(path);
  const b = await readBytes(path);
  return b ? new Blob([b], { type: mime }) : null;
}
export async function removeFile(path) {
  if (!isNative()) return webDel(path);
  const { fs, dir } = await nativeFs();
  try { await fs.deleteFile({ path, directory: dir }); } catch { /* 已不存在 */ }
}
export async function removeDir(path) {
  if (!isNative()) {
    for (const k of await webKeys(path + '/')) await webDel(k);
    return;
  }
  const { fs, dir } = await nativeFs();
  try { await fs.rmdir({ path, directory: dir, recursive: true }); } catch { /* 已不存在 */ }
}
export async function listFiles(prefix) {
  if (!isNative()) return await webKeys(prefix);
  const { fs, dir } = await nativeFs();
  const folder = prefix.replace(/\/[^/]*$/, '');
  try {
    const r = await fs.readdir({ path: folder, directory: dir });
    return (r.files || []).map(f => (folder ? folder + '/' : '') + f).filter(p => p.startsWith(prefix));
  } catch { return []; }
}
export async function writeJson(path, obj) { await writeFile(path, JSON.stringify(obj)); }
export async function readJson(path) {
  const b = await readBytes(path);
  if (!b) return null;
  try { return JSON.parse(new TextDecoder().decode(b)); } catch { return null; }
}
export async function renameFile(from, to) {
  if (!isNative()) {
    const b = await webGet(from);
    if (b) { await webPut(to, b); await webDel(from); }
    return;
  }
  const { fs, dir } = await nativeFs();
  try { await fs.rename({ from, to, directory: dir }); }
  catch { const b = await readBytes(from); if (b) { await writeFile(to, b); await removeFile(from); } }
}
