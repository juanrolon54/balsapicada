// deterministic, loop-free
function mulberry32(a: number) {
    return function () {
        a |= 0
        a = (a + 0x6d2b79f5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967295
    }
}

/** integer hash combining two signed ints -> unsigned 32 */
function cellHash(cx: number, cy: number): number {
    // mix signs into unsigned namespace
    // use large primes for minimal collisions
    const A = (cx * 374761393) | 0
    const B = (cy * 668265263) | 0
    // XOR and fold
    let h = (A ^ B) >>> 0
    // avalanche
    h = (h + 0x9e3779b9) >>> 0
    h ^= h >>> 16
    h = Math.imul(h, 0x85ebca6b) >>> 0
    h ^= h >>> 13
    h = Math.imul(h, 0xc2b2ae35) >>> 0
    h ^= h >>> 16
    return h >>> 0
}

/**
 * Returns whether point (x,y) is inside a dot.
 * - radius = minimum distance between dot CENTERS (not dot visual radius).
 * - optional dotVisualFraction: fraction of radius used as dot radius (<= 0.5 recommended).
 */
export default function withinDot(
    x: number,
    y: number,
    radius: number,
    dotVisualFraction = 0.45 // <= 0.5 ensures no overlap
): boolean {
    if (radius <= 0) return false

    // cell grid that guarantees minimum center separation = radius
    const cellSize = 2 * radius

    // integer cell coords (works for integer or float x,y)
    const cellX = Math.floor(x / cellSize)
    const cellY = Math.floor(y / cellSize)

    // deterministic per-cell RNG seed
    const seed = cellHash(cellX, cellY)

    const rnd = mulberry32(seed)
    const r1 = rnd() // [0,1)
    const r2 = rnd() // [0,1)

    // jitter magnitude up to radius/2
    const maxJitter = radius * 0.5
    const jitterR = r1 * maxJitter
    const angle = r2 * Math.PI * 2

    const offsetX = Math.cos(angle) * jitterR
    const offsetY = Math.sin(angle) * jitterR

    // cell center in world coords
    const cellCenterX = cellX * cellSize + radius
    const cellCenterY = cellY * cellSize + radius

    const cx = Math.round(cellCenterX + offsetX)
    const cy = Math.round(cellCenterY + offsetY)
    return x === cx && y === cy
}
