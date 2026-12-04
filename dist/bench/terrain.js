// Provisional small fixture; not the absent preregistered protocol.
export const SIZE = 2048, TILE = 128, LEVELS = 6, EDIT_X = 3, EDIT_Y = 5;
export const key = (c) => `${c.level}/${c.x}/${c.y}`;
export const width = (level) => SIZE >> level;
export const shape = (c) => [Math.min(TILE, width(c.level) - c.x * TILE), Math.min(TILE, width(c.level) - c.y * TILE)];
export function coords(level) { const n = Math.ceil(width(level) / TILE); return Array.from({ length: n * n }, (_, i) => ({ level, x: i % n, y: Math.floor(i / n) })); }
export const source = coords(0), outputs = Array.from({ length: LEVELS }, (_, i) => coords(i + 1)).flat();
export const affected = (c) => c.x === Math.floor(EDIT_X / 2 ** c.level) && c.y === Math.floor(EDIT_Y / 2 ** c.level);
export const editOutputs = outputs.filter(affected);
export const storageKey = (generation, c) => `${generation === 1 && affected(c) ? 1 : 0}:${key(c)}`;
export function fixture(c, edit) { const [w, h] = shape(c); const b = new Uint8Array(w * h * 2), v = new DataView(b.buffer); for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
        const gx = x + c.x * TILE, gy = y + c.y * TILE;
        let z = ((gx * 257 + gy * 911 + ((gx ^ gy) * 31)) & 65535) - 32768;
        if (edit)
            z = -32768;
        v.setInt16((y * w + x) * 2, z, true);
    } return b; }
export function children(c) { const n = Math.ceil(width(c.level - 1) / TILE); const a = []; for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
        const x = c.x * 2 + dx, y = c.y * 2 + dy;
        if (x < n && y < n)
            a.push({ level: c.level - 1, x, y });
    } return a; }
export function reduce(c, inputs) { const [w, h] = shape(c), b = new Uint8Array(w * h * 4), v = new DataView(b.buffer); const childViews = new Map([...inputs].map(([k, a]) => [k, new DataView(a.buffer, a.byteOffset, a.byteLength)])); for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
        let min = 32767, max = -32768;
        for (let dy = 0; dy < 2; dy++)
            for (let dx = 0; dx < 2; dx++) {
                const sx = (c.x * TILE + x) * 2 + dx, sy = (c.y * TILE + y) * 2 + dy;
                const child = { level: c.level - 1, x: Math.floor(sx / TILE), y: Math.floor(sy / TILE) };
                const [cw] = shape(child);
                const view = childViews.get(key(child));
                if (!view)
                    throw Error('missing child');
                const offset = ((sy % TILE) * cw + sx % TILE) * (child.level ? 4 : 2);
                min = Math.min(min, view.getInt16(offset, true));
                max = Math.max(max, view.getInt16(offset + (child.level ? 2 : 0), true));
            }
        v.setInt16((y * w + x) * 4, min, true);
        v.setInt16((y * w + x) * 4 + 2, max, true);
    } return b; }
export async function hash(bytes) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), v => v.toString(16).padStart(2, '0')).join(''); }
