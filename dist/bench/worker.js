import { source, outputs, editOutputs, affected, fixture, children, reduce, key, storageKey, hash, shape } from './terrain.js';
import { expected } from './oracle.js';
import { open, claim, getState, getTile, commit } from './store.js';
const ctx = self;
let busy = false;
const say = (type, data = {}) => ctx.postMessage({ type, ...data });
const byteSize = (c) => { const [w, h] = shape(c); return w * h * (c.level ? 4 : 2); };
class Ledger {
    limit;
    peak = 0;
    live = 0;
    constructor(limit) {
        this.limit = limit;
        if (!Number.isFinite(limit) || limit <= 0)
            throw Error("invalid managed budget");
    }
    reserve(n) { if (this.live || n > this.limit)
        throw Error(`managed reservation rejected: ${n} / ${this.limit}`); this.live = n; this.peak = Math.max(n, this.peak); return () => { this.live = 0; }; }
}
async function verifyTile(db, g, c) { const t = await getTile(db, storageKey(g, c)); if (t.bytes.length !== byteSize(c) || await hash(t.bytes) !== t.digest)
    throw Error('tile integrity failure ' + key(c)); return t.bytes; }
ctx.onmessage = async (e) => {
    if (busy) {
        say('error', { message: 'worker busy' });
        return;
    }
    busy = true;
    let db;
    try {
        const { name = 'continuum-m0', action = 'run', edit = false, budgetMiB = 8, fault = '', at = 3 } = e.data;
        db = await open(name);
        if (action === 'inspect') {
            say('done', { state: await getState(db) });
            return;
        }
        if (action === 'verify') {
            const state = await getState(db);
            if (state?.root == null)
                throw Error('no published root');
            const g = state.root;
            let bytes = 0;
            for (const c of outputs) {
                const a = await verifyTile(db, g, c), b = expected(c.level, c.x, c.y, g === 1);
                if (a.length !== b.length || a.some((v, i) => v !== b[i]))
                    throw Error('oracle mismatch ' + key(c));
                bytes += a.length;
            }
            say('done', { verified: outputs.length, bytes, generation: g });
            return;
        }
        const ledger = new Ledger(budgetMiB * 1048576), start = performance.now();
        let s = await claim(db, edit), staged = 0, computed = 0;
        const initial = s.cursor;
        const inputs = s.generation ? source.filter(affected) : source, work = s.generation ? editOutputs : outputs;
        const notify = () => say('progress', { state: s, staged, computed, peak: ledger.peak, total: work.length });
        const finish = () => say('done', { state: s, staged, computed, initial, peakManagedBytes: ledger.peak, budgetBytes: ledger.limit, elapsedMs: performance.now() - start, durability: 'strict' });
        if (s.root === s.generation) {
            finish();
            return;
        }
        while (!s.sealed) {
            if (s.stage === inputs.length) {
                const next = { ...s, sealed: true };
                await commit(db, s, next);
                s = next;
                break;
            }
            const c = inputs[s.stage], release = ledger.reserve(byteSize(c) * 4 + 4096);
            try {
                const bytes = fixture(c, s.generation === 1), digest = await hash(bytes), next = { ...s, stage: s.stage + 1 };
                await commit(db, s, next, { key: storageKey(s.generation, c), tile: { bytes, digest } });
                s = next;
                staged++;
            }
            finally {
                release();
            }
            if (staged % 16 === 0)
                notify();
        }
        while (s.cursor < work.length) {
            const c = work[s.cursor];
            const kids = children(c);
            const release = ledger.reserve(4 * (kids.reduce((n, k) => n + byteSize(k), 0) + byteSize(c)) + 4096);
            try {
                const map = new Map();
                for (const child of kids)
                    map.set(key(child), await verifyTile(db, s.generation, child));
                const bytes = reduce(c, map), digest = await hash(bytes), next = { ...s, cursor: s.cursor + 1 };
                computed++;
                if (fault === 'before' && s.cursor === at) {
                    say('fault', { kind: fault, state: s, computed });
                    ctx.close();
                    return;
                }
                const entry = { key: storageKey(s.generation, c), tile: { bytes, digest } };
                if (fault === 'abort' && s.cursor === at) {
                    try {
                        await commit(db, s, next, entry, true);
                        throw Error('unexpected commit');
                    }
                    catch (err) {
                        if (!(err instanceof Error) || err.message !== 'transaction aborted' && err.name !== 'AbortError')
                            throw err;
                        say('fault', { kind: fault, state: s, computed });
                        ctx.close();
                        return;
                    }
                }
                await commit(db, s, next, entry);
                s = next;
                if (fault === 'after' && s.cursor - 1 === at) {
                    say('fault', { kind: fault, state: s, computed });
                    ctx.close();
                    return;
                }
            }
            finally {
                release();
            }
            notify();
        }
        // Verify committed bytes before moving logical publication pointer; no partially built root visible.
        for (const c of outputs) {
            const release = ledger.reserve(byteSize(c) * 3 + 4096);
            try {
                await verifyTile(db, s.generation, c);
            }
            finally {
                release();
            }
        }
        const next = { ...s, root: s.generation };
        await commit(db, s, next);
        s = next;
        finish();
    }
    catch (err) {
        say('error', { message: String(err) });
    }
    finally {
        db?.close();
        busy = false;
    }
};
