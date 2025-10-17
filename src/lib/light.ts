import {TERRAIN_CHUNK_HEIGHT, TERRAIN_CHUNK_WIDTH, LIGHT_DECAY, SharedBBox} from './constants'
import {getBlock, isNotAir, isNotTransparent} from './cull'
import {IS_SLAB, IS_TRANSPARENT} from './item'
import {AA_DIRS, wrapIndex, flat, GRID_9_OFFSETS, neighborIndexTall, Queue} from './utils'

const queueCapacity = TERRAIN_CHUNK_WIDTH * TERRAIN_CHUNK_WIDTH * TERRAIN_CHUNK_HEIGHT * 2
const queue = new Queue(queueCapacity)
// const backPropagateQueue = new Queue(queueCapacity)

export function light(blocks: (Uint32Array | null)[], lightMaps: (Uint8Array | null)[], chunkWidth: number, chunkHeight: number) {
    // const start = performance.now()
    const centralLightMap = lightMaps[13]!
    if (!centralLightMap) return
    centralLightMap.fill(0)

    let maxHeight = blocks[13]?.[blocks[13]!.length - SharedBBox.maxY] || 0
    for (let i = 9; i <= 17; i++) {
        const height = blocks[i]?.[blocks[i]!.length - SharedBBox.maxY] || 0
        if (height + 1 >= chunkHeight) continue
        if (height > maxHeight) maxHeight = height
    }
    //TODO:
    // I'd be cool for sunlight propagate through water, but we decrease intensity. Why? Because that way we could have underwater caves (the entrance would be sunlit) and and glass bridge that moves water doesn't inmediatly block sunlight!
    for (let x = 0; x < chunkWidth; x++) {
        for (let z = 0; z < chunkWidth; z++) {
            let propagatingSunLight = true

            for (let y = maxHeight; y >= 0; y--) {
                if (propagatingSunLight && isNotAir(blocks, x, y, z, chunkWidth, chunkHeight)) {
                    propagatingSunLight = false
                }
                if (propagatingSunLight) {
                    centralLightMap[flat(x, y, z, chunkWidth)] = 255

                    queue.push3D(x, y, z)
                }

                if (x - 1 < 0 && !isNotTransparent(blocks, x - 1, y, z, chunkWidth, chunkHeight)) queue.push3D(x - 1, y, z)
                if (z - 1 < 0 && !isNotTransparent(blocks, x, y, z - 1, chunkWidth, chunkHeight)) queue.push3D(x, y, z - 1)
                if (x + 1 >= chunkWidth && !isNotTransparent(blocks, x + 1, y, z, chunkWidth, chunkHeight)) queue.push3D(x + 1, y, z)
                if (z + 1 >= chunkWidth && !isNotTransparent(blocks, x, y, z + 1, chunkWidth, chunkHeight)) queue.push3D(x, y, z + 1)
            }
        }
    }
    propagateQueue(queue, blocks, lightMaps, chunkWidth, chunkHeight)
    // const end = performance.now()
    // console.log('lighting', end - start)
}

const secondaryQueue = new Queue(queueCapacity)

export function recomputeLight(px: number, py: number, pz: number, blocks: (Uint32Array | null)[], lightMaps: (Uint8Array | null)[], dirtyFlags: Uint8Array, chunkWidth: number, chunkHeight: number) {
    const [sx, sy, sz] = wrapIndex(px, py, pz, chunkWidth, chunkHeight)
    const centralLightMap = lightMaps[13]!
    if (!centralLightMap) return
    dirtyFlags[13] = 1

    const isPlacingABlock = isNotAir(blocks, sx, sy, sz, chunkWidth, chunkHeight)
    let interferesWithSunlight = false

    const maxHeight = Math.min(
        Math.max(
            blocks[9]?.[blocks[9]!.length - SharedBBox.maxY] || 0,
            blocks[10]?.[blocks[10]!.length - SharedBBox.maxY] || 0,
            blocks[11]?.[blocks[11]!.length - SharedBBox.maxY] || 0,
            blocks[12]?.[blocks[12]!.length - SharedBBox.maxY] || 0,
            blocks[13]?.[blocks[13]!.length - SharedBBox.maxY] || 0,
            blocks[14]?.[blocks[14]!.length - SharedBBox.maxY] || 0,
            blocks[15]?.[blocks[15]!.length - SharedBBox.maxY] || 0,
            blocks[16]?.[blocks[16]!.length - SharedBBox.maxY] || 0,
            blocks[17]?.[blocks[17]!.length - SharedBBox.maxY] || 0
        ) + 1,
        chunkHeight
    )

    // Check if it interferes with sunlight
    for (let y = maxHeight; y >= 0; y--) {
        if (isNotAir(blocks, sx, y, sz, chunkWidth, chunkHeight)) {
            interferesWithSunlight = y <= sy
            break
        }
    }
    if (interferesWithSunlight)
        for (const [ox, _, oz] of GRID_9_OFFSETS)
            for (let y = maxHeight; y >= 0; y--) {
                const nx = ox + sx
                const nz = oz + sz
                if (isNotAir(blocks, nx, y, nz, chunkWidth, chunkHeight)) break
                const [ci, cx, cy, cz] = neighborIndexTall(nx, y, nz, chunkWidth, chunkHeight)
                const lightMap = lightMaps[ci]
                if (!lightMap) continue

                lightMap[flat(cx, cy, cz, chunkWidth)] = 255
            }

    if (isPlacingABlock) {
        centralLightMap[flat(sx, sy, sz, chunkWidth)] = 0
        for (let d = 0; d < 6; d++) {
            const dir = AA_DIRS[d]
            const nx = sx + dir[0]
            const ny = sy + dir[1]
            const nz = sz + dir[2]
            secondaryQueue.push3D(nx, ny, nz)
        }

        const neighborsLights = new Float32Array(6)

        if (interferesWithSunlight) {
            for (let y = sy - 1; y >= 0; y--) {
                if (isNotAir(blocks, sx, y, sz, chunkWidth, chunkHeight)) break
                centralLightMap[flat(sx, y, sz, chunkWidth)] = 0

                for (const [ox, oz] of [
                    [-1, 0],
                    [1, 0],
                    [0, -1],
                    [0, 1],
                ]) {
                    secondaryQueue.push3D(ox + sx, y, oz + sz)
                    queue.push3D(ox + sx, y, oz + sz)
                }
            }
        }

        while (secondaryQueue.isNotEmpty()) {
            const [x, y, z] = secondaryQueue.shift3D()

            // const block = getBlock(blocks, x, y, z)

            const [ci, cx, cy, cz] = neighborIndexTall(x, y, z, chunkWidth, chunkHeight)
            const lightMap = lightMaps[ci]
            if (!lightMap) continue
            const li = flat(cx, cy, cz, chunkWidth)
            const currentLight = lightMap[li]
            if (currentLight <= LIGHT_DECAY) continue

            // We should eventually handle water, somehow
            // const newLight = currentLight - (block === 4 ? LIGHT_DECAY * 3 : LIGHT_DECAY)

            // Process all 6 directions with minimal branching
            let weAreGood = false
            for (let d = 0; d < AA_DIRS.length; d++) {
                neighborsLights[d] = 0
                const dir = AA_DIRS[d]
                const nx = x + dir[0]
                const ny = y + dir[1]
                const nz = z + dir[2]

                if (isNotTransparent(blocks, nx, ny, nz, chunkWidth, chunkHeight)) continue

                // Get neighbor chunk info
                const [nci, ncx, ncy, ncz] = neighborIndexTall(nx, ny, nz, chunkWidth, chunkHeight)
                const nextLightMap = lightMaps[nci]
                dirtyFlags[nci] = 1

                if (!nextLightMap) continue
                const neighborLight = nextLightMap[flat(ncx, ncy, ncz, chunkWidth)]
                neighborsLights[d] = neighborLight

                if (neighborLight === 255 || neighborLight > currentLight) weAreGood = true
            }
            if (weAreGood) continue

            let brightest = neighborsLights[0]

            for (let d = 0; d < AA_DIRS.length; d++) {
                const neighborLight = neighborsLights[d]

                const dir = AA_DIRS[d]
                const nx = x + dir[0]
                const ny = y + dir[1]
                const nz = z + dir[2]

                secondaryQueue.push3D(nx, ny, nz)

                if (neighborLight > brightest) brightest = neighborLight
            }

            lightMap[li] = Math.max(0, brightest - LIGHT_DECAY * 2)
        }
    } else {
        queue.push3D(sx, sy, sz)

        for (let d = 0; d < 6; d++) {
            const dir = AA_DIRS[d]
            const nx = sx + dir[0]
            const ny = sy + dir[1]
            const nz = sz + dir[2]

            const [ci] = neighborIndexTall(nx, ny, nz, chunkWidth, chunkHeight)
            dirtyFlags[ci] = 1
            if (isNotTransparent(blocks, nx, ny, nz, chunkWidth, chunkHeight)) continue
            queue.push3D(nx, ny, nz)
        }
    }
    propagateQueue(queue, blocks, lightMaps, chunkWidth, chunkHeight, dirtyFlags)
}

function propagateQueue(queue: Queue, blocks: (Uint32Array | null)[], lightMaps: (Uint8Array | null)[], chunkWidth: number, chunkHeight: number, dirtyFlags?: Uint8Array) {
    while (queue.isNotEmpty()) {
        const [x, y, z] = queue.shift3D()

        const block = getBlock(blocks, x, y, z, chunkWidth, chunkHeight)

        const [ci, cx, cy, cz] = neighborIndexTall(x, y, z, chunkWidth, chunkHeight)
        const lightMap = lightMaps[ci]
        if (!lightMap) continue
        if (dirtyFlags) dirtyFlags[ci] = 1

        const currentLight = lightMap[flat(cx, cy, cz, chunkWidth)]
        if (currentLight <= LIGHT_DECAY) continue

        //We make water fallof 4 times more
        const newLight = currentLight - (block! & IS_TRANSPARENT ? LIGHT_DECAY * 4 : LIGHT_DECAY)

        // Process all 6 directions with minimal branching
        for (let d = 0; d < AA_DIRS.length; d++) {
            const dir = AA_DIRS[d]
            const nx = x + dir[0]
            const ny = y + dir[1]
            const nz = z + dir[2]

            if (isNotTransparent(blocks, nx, ny, nz, chunkWidth, chunkHeight)) continue

            // Get neighbor chunk info
            const [nci, ncx, ncy, ncz] = neighborIndexTall(nx, ny, nz, chunkWidth, chunkHeight)
            const nextLightMap = lightMaps[nci]
            if (!nextLightMap) continue

            const ni = flat(ncx, ncy, ncz, chunkWidth)
            const neighborLight = nextLightMap[ni]

            if (newLight <= neighborLight) continue

            nextLightMap[ni] = newLight
            queue.push3D(nx, ny, nz)
        }
    }
}
