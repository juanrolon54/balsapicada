import {SharedBBox} from './constants'
import {Block} from './item'
import SimplexNoise from './SimplexNoise'
import {Tree} from './templates/Tree'
import {flat} from './utils'
import withinDot from './withinDot'

export function terrainate(ox: number, oy: number, oz: number, blocks: Uint32Array, seed: number, chunkWidth: number, chunkHeight: number, lod: number) {
    let maxY = 0
    const start = performance.now()

    // const landMassNoise = makeNoise2D(seed)
    // const antiLandMassNoise = makeNoise2D(seed * 2)
    // const terrainNoise = makeNoise2D(seed * 3)
    // const caveNoise = makeNoise3D(seed * 4)
    // const antiCaveNoise = makeNoise3D(seed * 5)
    const landMassNoise = (x: number, y: number) => new SimplexNoise(seed).noise2D(x, y)
    const antiLandMassNoise = (x: number, y: number) => new SimplexNoise(seed * 2).noise2D(x, y)
    const terrainNoise = (x: number, y: number) => new SimplexNoise(seed * 3).noise2D(x, y)
    const caveNoise = (x: number, y: number, z: number) => new SimplexNoise(seed * 4).noise3D(x, y, z)
    const antiCaveNoise = (x: number, y: number, z: number) => new SimplexNoise(seed * 5).noise3D(x, y, z)

    let surfaceDecorations = []

    for (let lx = 0; lx < chunkWidth; lx += lod)
        for (let lz = 0; lz < chunkWidth; lz += lod) {
            const x = lx + ox
            const z = lz + oz + 128

            const landHeightNoise = landMassNoise(x / 1200, z / 1200) * 0.5 + 0.5
            const antiLandHeightNoise = antiLandMassNoise(z / 2400, x / 2400) * 0.5 + 0.5
            const baseHeightNoise = terrainNoise(x / 32, z / 32) * 0.5 + 0.5

            let baseHeight =
                landHeightNoise * (128 - 32) - //
                Math.abs(antiLandHeightNoise * 16) +
                baseHeightNoise * 12 * antiLandHeightNoise +
                16

            const height = Math.floor(baseHeight + (Math.max(0, baseHeight - 83) * 0.1) ** 3)

            for (let ly = 0; ly < Math.max(chunkHeight, 63); ly += lod) {
                const y = ly + oy
                let block: number

                const depth = height - y - 8

                if (depth < 0) {
                    block = Block.AIR
                } else if (depth === 0) {
                    block = Block.GRASS
                } else if (depth <= 12 - Math.min(12, Math.max(0, height - 70) * 0.4)) {
                    block = Block.DIRT
                } else if (depth <= 13 - Math.min(12, Math.max(0, height - 70) * 0.4)) {
                    block = Block.DIRTY_LIMESTONE
                } else {
                    block = Block.LIMESTONE
                }

                const treeGenPad = 2
                if (depth === 1 && ly > 72 && ly < 90 && lx > treeGenPad && lx < chunkWidth - treeGenPad && lz > treeGenPad && lz < chunkWidth - treeGenPad) {
                    const tree = withinDot(x, z, 3)
                    if (tree && surfaceDecorations.length < 6)
                        surfaceDecorations.push({
                            x: lx + 1,
                            y: ly,
                            z: lz + 1,
                            type: 'tree',
                        })
                }

                const distanceFromSurface = y - height

                if (!block && y < 64) {
                    block = Block.WATER
                }

                if (depth <= 13 && block && block !== Block.WATER && y < 67 + 3 && height < 73 + 3) {
                    block = Block.SAND
                }

                if (depth >= 0) {
                    let caveNoiseValue

                    let caveThreshold = 0.48

                    if (depth < 16) {
                        caveNoiseValue = caveNoise(x / 15, y / 15 / 8, z / 15) * 0.5 + 0.5

                        // The next line makes it less likely for caves to form on the surface, making entrances to caves rarer.
                        caveNoiseValue = caveNoiseValue - caveNoiseValue / 4
                        caveThreshold -= depth * 0.003
                    } else {
                        caveNoiseValue = caveNoise(x / (20 + depth * 2), (y / (20 + depth * 2)) * 4, z / (20 + depth * 2)) * 0.5 + 0.5
                    }

                    // New logic: make caves less likely near the bottom (from y = 32 to y = 0)
                    const bottomFalloffStart = 4
                    if (y < bottomFalloffStart) {
                        const bottomFactor = y / bottomFalloffStart // 1 at y=32, 0 at y=0
                        caveNoiseValue *= bottomFactor
                    }

                    let antiCaveNoiseValue
                    // if (depth < 24) {
                    //     antiCaveNoiseValue = Math.abs(antiCaveNoise(x / 80, y / 80, z / 80))
                    // } else {
                    antiCaveNoiseValue = Math.abs(antiCaveNoise(z / 30, y / 30, x / 30) * 0.7)
                    // }

                    if (y === 0) {
                        block = Block.LIMESTONE // should develop bedrock or something
                    } else if (caveNoiseValue > caveThreshold + antiCaveNoiseValue) {
                        block = Block.AIR
                    }
                }

                if (x == 0 && z == 0 && y < 128 - 32 && y > 32) {
                    block = Block.LIMESTONE
                }

                // if (block !== 0) {
                //     block = Block.DEBUG
                // }

                if (block && ly / lod > maxY) maxY = ly / lod
                blocks[flat(lx / lod, ly / lod, lz / lod, chunkWidth / lod)] = block
            }
        }

    if (surfaceDecorations.length) {
        for (let {x, y, z} of surfaceDecorations) {
            // Replace Math.random() with deterministic pseudorandom based on coordinates
            const seed1 = (x * 73 + z * 37 + seed) & 0x7fffffff
            const seed2 = (x * 113 + z * 59 + seed * 2) & 0x7fffffff

            x += Math.floor(seed1 % 3) - 1
            z += Math.floor(seed2 % 3) - 1

            if (!blocks[flat(x / lod, y / lod - 1, z / lod, chunkWidth / lod)]) continue

            const tree = new Tree(
                {
                    x,
                    y,
                    z,
                },
                {
                    height: Math.floor((seed1 % 16) + 6), // Deterministic height between 5-12
                }
            )
            let idx = 0
            for (let {
                position: {x, y, z},
                type,
            } of tree.blocks) {
                if (type !== 0 && y / lod > maxY) maxY = y / lod
                // if (type !== 0 && idx % 2 == 0) {
                //     type = Block.DEBUG
                // } else {
                //     type = 0
                // }
                idx++
                if (x < 0 || x >= chunkWidth || z < 0 || z >= chunkWidth) continue

                blocks[flat(x / lod, y / lod, z / lod, chunkWidth / lod)] = type
            }
        }
    }

    blocks[blocks.length - SharedBBox.maxY] = Math.min(chunkHeight, maxY + 2)
    let end = performance.now()
    // console.log(end - start)
}
