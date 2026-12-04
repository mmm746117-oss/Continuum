const FORMAT = 'terrain-2048-t128-i16le-v1';
export function req(r) { return new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
function done(t) { return new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error ?? Error('transaction aborted')); t.onerror = () => { }; }); }
export async function open(name) { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('tiles'); }; return req(r); }
function write(db) { const t = db.transaction(['meta', 'tiles'], 'readwrite', { durability: 'strict' }); if (t.durability !== 'strict') {
    t.abort();
    throw Error('strict IndexedDB durability option unavailable');
} return t; }
export async function getState(db) { return req(db.transaction('meta').objectStore('meta').get('state')); }
export async function claim(db, edit) { const t = write(db), d = done(t), m = t.objectStore('meta'); let s; try {
    s = await req(m.get('state')) ?? { format: FORMAT, epoch: 0, generation: 0, stage: 0, cursor: 0, sealed: false, root: null };
    if (s.format !== FORMAT)
        throw Error('input/operator identity mismatch');
    if (edit && s.generation === 0) {
        if (s.root !== 0)
            throw Error('finish base before editing');
        s = { ...s, generation: 1, stage: 0, cursor: 0, sealed: false };
    }
    s.epoch++;
    m.put(s, 'state');
}
catch (e) {
    t.abort();
    await d.catch(() => { });
    throw e;
} await d; return s; }
export async function getTile(db, k) { const a = await req(db.transaction('tiles').objectStore('tiles').get(k)); if (!a)
    throw Error(`missing tile ${k}`); return a; }
// Bytes and recovery cursor, or publication pointer, share one transaction.
export async function commit(db, old, next, entry, abort = false) { const t = write(db), d = done(t), m = t.objectStore('meta'); try {
    const live = await req(m.get('state'));
    if (live.epoch !== old.epoch || live.generation !== old.generation || live.cursor !== old.cursor || live.stage !== old.stage || live.sealed !== old.sealed || live.root !== old.root)
        throw Error('stale writer/frontier');
    if (entry)
        t.objectStore('tiles').add(entry.tile, entry.key);
    m.put(next, 'state');
    if (abort)
        t.abort();
}
catch (e) {
    try {
        t.abort();
    }
    catch { }
    await d.catch(() => { });
    throw e;
} await d; }
