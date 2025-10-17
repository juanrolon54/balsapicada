/**
 * High-performance Simplex Noise implementation without lookup tables
 * Uses hash-based gradient generation for truly random, artifact-free noise
 */

class SimplexNoise {
    private seed: number

    // Skewing and unskewing factors for 2D
    private readonly F2 = 0.5 * (Math.sqrt(3.0) - 1.0)
    private readonly G2 = (3.0 - Math.sqrt(3.0)) / 6.0

    // Gradient vectors for 2D (no lookup table)
    private readonly grad2 = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
    ]

    constructor(seed: number = Math.random() * 2147483647) {
        this.seed = seed | 0
    }

    /**
     * Fast hash function - replaces permutation table
     * Uses multiple mixing operations for better distribution
     */
    private hash(x: number, y: number): number {
        let h = this.seed + x * 374761393 + y * 668265263
        h = (h ^ (h >>> 13)) * 1274126177
        h = h ^ (h >>> 16)
        return h >>> 0
    }

    /**
     * Get gradient vector using hash instead of lookup
     */
    private getGradient(x: number, y: number): [number, number] {
        const h = this.hash(x, y)
        const idx = h & 7 // Use only lower 3 bits for 8 gradients
        return this.grad2[idx] as [number, number]
    }

    /**
     * 2D Simplex Noise
     * Returns value in range [-1, 1]
     */
    noise2D(xin: number, yin: number): number {
        let n0, n1, n2

        // Skew input space to determine which simplex cell we're in
        const s = (xin + yin) * this.F2
        const i = Math.floor(xin + s)
        const j = Math.floor(yin + s)

        const t = (i + j) * this.G2
        const X0 = i - t
        const Y0 = j - t
        const x0 = xin - X0
        const y0 = yin - Y0

        // Determine which simplex we're in
        let i1, j1
        if (x0 > y0) {
            i1 = 1
            j1 = 0
        } else {
            i1 = 0
            j1 = 1
        }

        // Offsets for middle corner
        const x1 = x0 - i1 + this.G2
        const y1 = y0 - j1 + this.G2

        // Offsets for last corner
        const x2 = x0 - 1.0 + 2.0 * this.G2
        const y2 = y0 - 1.0 + 2.0 * this.G2

        // Calculate contribution from three corners
        let t0 = 0.5 - x0 * x0 - y0 * y0
        if (t0 < 0) {
            n0 = 0.0
        } else {
            const grad0 = this.getGradient(i, j)
            t0 *= t0
            n0 = t0 * t0 * (grad0[0] * x0 + grad0[1] * y0)
        }

        let t1 = 0.5 - x1 * x1 - y1 * y1
        if (t1 < 0) {
            n1 = 0.0
        } else {
            const grad1 = this.getGradient(i + i1, j + j1)
            t1 *= t1
            n1 = t1 * t1 * (grad1[0] * x1 + grad1[1] * y1)
        }

        let t2 = 0.5 - x2 * x2 - y2 * y2
        if (t2 < 0) {
            n2 = 0.0
        } else {
            const grad2 = this.getGradient(i + 1, j + 1)
            t2 *= t2
            n2 = t2 * t2 * (grad2[0] * x2 + grad2[1] * y2)
        }

        // Add contributions and scale to [-1, 1]
        return 70.0 * (n0 + n1 + n2)
    }

    /**
     * 3D Simplex Noise
     * Returns value in range [-1, 1]
     */
    noise3D(xin: number, yin: number, zin: number): number {
        const F3 = 1.0 / 3.0
        const G3 = 1.0 / 6.0

        let n0, n1, n2, n3

        // Skew input space
        const s = (xin + yin + zin) * F3
        const i = Math.floor(xin + s)
        const j = Math.floor(yin + s)
        const k = Math.floor(zin + s)

        const t = (i + j + k) * G3
        const X0 = i - t
        const Y0 = j - t
        const Z0 = k - t
        const x0 = xin - X0
        const y0 = yin - Y0
        const z0 = zin - Z0

        // Determine simplex
        let i1, j1, k1, i2, j2, k2
        if (x0 >= y0) {
            if (y0 >= z0) {
                i1 = 1
                j1 = 0
                k1 = 0
                i2 = 1
                j2 = 1
                k2 = 0
            } else if (x0 >= z0) {
                i1 = 1
                j1 = 0
                k1 = 0
                i2 = 1
                j2 = 0
                k2 = 1
            } else {
                i1 = 0
                j1 = 0
                k1 = 1
                i2 = 1
                j2 = 0
                k2 = 1
            }
        } else {
            if (y0 < z0) {
                i1 = 0
                j1 = 0
                k1 = 1
                i2 = 0
                j2 = 1
                k2 = 1
            } else if (x0 < z0) {
                i1 = 0
                j1 = 1
                k1 = 0
                i2 = 0
                j2 = 1
                k2 = 1
            } else {
                i1 = 0
                j1 = 1
                k1 = 0
                i2 = 1
                j2 = 1
                k2 = 0
            }
        }

        const x1 = x0 - i1 + G3
        const y1 = y0 - j1 + G3
        const z1 = z0 - k1 + G3
        const x2 = x0 - i2 + 2.0 * G3
        const y2 = y0 - j2 + 2.0 * G3
        const z2 = z0 - k2 + 2.0 * G3
        const x3 = x0 - 1.0 + 3.0 * G3
        const y3 = y0 - 1.0 + 3.0 * G3
        const z3 = z0 - 1.0 + 3.0 * G3

        // Calculate contributions
        const grad3 = (ix: number, iy: number, iz: number): [number, number, number] => {
            const h = this.hash3D(ix, iy, iz)
            const idx = h & 15
            const u = idx < 8 ? 1 : -1
            const v = idx < 4 ? 1 : -1
            const w = idx & 1 ? 1 : -1
            return [idx & 8 ? u * (idx & 1 ? 1 : 0) : u, idx & 4 ? v * ((idx >> 1) & 1 ? 1 : 0) : v, w * ((idx >> 2) & 1 ? 1 : 0)]
        }

        let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0
        if (t0 < 0) n0 = 0.0
        else {
            const g0 = grad3(i, j, k)
            t0 *= t0
            n0 = t0 * t0 * (g0[0] * x0 + g0[1] * y0 + g0[2] * z0)
        }

        let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1
        if (t1 < 0) n1 = 0.0
        else {
            const g1 = grad3(i + i1, j + j1, k + k1)
            t1 *= t1
            n1 = t1 * t1 * (g1[0] * x1 + g1[1] * y1 + g1[2] * z1)
        }

        let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2
        if (t2 < 0) n2 = 0.0
        else {
            const g2 = grad3(i + i2, j + j2, k + k2)
            t2 *= t2
            n2 = t2 * t2 * (g2[0] * x2 + g2[1] * y2 + g2[2] * z2)
        }

        let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3
        if (t3 < 0) n3 = 0.0
        else {
            const g3 = grad3(i + 1, j + 1, k + 1)
            t3 *= t3
            n3 = t3 * t3 * (g3[0] * x3 + g3[1] * y3 + g3[2] * z3)
        }

        return 32.0 * (n0 + n1 + n2 + n3)
    }

    private hash3D(x: number, y: number, z: number): number {
        let h = this.seed + x * 374761393 + y * 668265263 + z * 1274126177
        h = (h ^ (h >>> 13)) * 1664525
        h = h ^ (h >>> 16)
        return h >>> 0
    }

    /**
     * Fractional Brownian Motion (fBm) for more natural-looking noise
     * Combines multiple octaves of noise
     */
    fbm2D(x: number, y: number, octaves: number = 4, persistence: number = 0.5): number {
        let total = 0
        let frequency = 1
        let amplitude = 1
        let maxValue = 0

        for (let i = 0; i < octaves; i++) {
            total += this.noise2D(x * frequency, y * frequency) * amplitude
            maxValue += amplitude
            amplitude *= persistence
            frequency *= 2
        }

        return total / maxValue
    }
}

export default SimplexNoise
