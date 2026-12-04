// Independent direct-from-coordinate oracle: no calls to the tiled reducer or fixture generator.
// The contract intentionally duplicates constants/formula to detect implementation errors.
export function expected(level, tx, ty, edited) {
    const side = 2048 / (1 << level), w = Math.min(128, side - tx * 128), h = Math.min(128, side - ty * 128), scale = 1 << level;
    const out = new Uint8Array(w * h * 4);
    const view = new DataView(out.buffer);
    for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
            let low = 32767, high = -32768;
            const ox = (tx * 128 + i) * scale, oy = (ty * 128 + j) * scale;
            for (let y = oy; y < oy + scale; y++)
                for (let x = ox; x < ox + scale; x++) {
                    const n = edited && x >= 384 && x < 512 && y >= 640 && y < 768 ? -32768 : ((257 * x + 911 * y + 31 * (x ^ y)) % 65536) - 32768;
                    if (n < low)
                        low = n;
                    if (n > high)
                        high = n;
                }
            const p = (j * w + i) * 4;
            view.setInt16(p, low, true);
            view.setInt16(p + 2, high, true);
        }
    return out;
}
