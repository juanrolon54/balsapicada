import {MIN_LIGHT_LEVEL, SharedBBox} from './constants'
import {IS_FLUID, IS_SLAB, IS_TRANSPARENT} from './item'

import {clamp, encodeSentinelValue, encodeSentinelValues, flat, GRID_27_OFFSETS, GRID_8_OFFSETS, neighborIndexTall, pseudoRandom3D, rotationToIndex} from './utils'

// Calculate vertex AO based on 0FPS method
function vertexAO(side1: boolean, side2: boolean, corner: boolean): number {
    // side1 && side2 ? 0 : 3 - (side1 + side2 + corner)
    // Without branching, we can convert booleans to numbers (0 or 1):
    const s1 = +side1
    const s2 = +side2
    const c = +corner

    // When both side1 and side2 are true, result should be 0.
    // Otherwise, result = 3 - (s1 + s2 + c).

    // Using arithmetic trick:
    // 0 when s1 & s2 == 1 (both true)
    // else 3 - sum

    // We can use multiplication:
    // (1 - s1 * s2) * (3 - (s1 + s2 + c))

    return (1 - s1 * s2) * (3 - (s1 + s2 + c))
}

export function getBlock(blocks: (Uint32Array<ArrayBufferLike> | null)[], x: number, y: number, z: number, chunkWidth: number, chunkHeight: number) {
    const [ci, bx, by, bz] = neighborIndexTall(x, y, z, chunkWidth, chunkHeight)

    const blockIndex = flat(bx, by, bz, chunkWidth)
    if (blocks[ci] && blocks[13]!.length !== blocks[ci]?.length) return undefined
    const block = blocks?.[ci]?.[blockIndex]
    return block
}

export function isNotAir(blocks: (Uint32Array<ArrayBufferLike> | null)[], x: number, y: number, z: number, chunkWidth: number, chunkHeight: number) {
    const block = getBlock(blocks, x, y, z, chunkWidth, chunkHeight)
    return !!block
}

export function isNotTransparent(blocks: (Uint32Array<ArrayBufferLike> | null)[], x: number, y: number, z: number, chunkWidth: number, chunkHeight: number) {
    const block = getBlock(blocks, x, y, z, chunkWidth, chunkHeight)
    return !!block && !(block & IS_TRANSPARENT)
}

function checkerBoard3D(rotationIndex: number, x: number, y: number, z: number) {
    switch (rotationIndex) {
        case 0:
            return (x + y) % 2
        case 1:
            return (x + y) % 2
        case 2:
            return (x + z) % 2
        case 3:
            return (x + z) % 2
        case 4:
            return (x + z) % 2 // Fixed: was duplicate case 2
        case 5:
            return (x + z) % 2
        default:
            return 0
    }
}

const aoLevel = [207, 223, 244, 255]
// const aoLevel = [183, 207, 231, 255]
// const aoLevel = [160, 192, 224, 255]
// const aoLevel = [220, 230, 240, 255]
Object.freeze(aoLevel)

// Pack data into two 32-bit uints per vertex
const packVertexDataReturnBuffer = new Uint32Array(2)
function packVertexData(px: number, py: number, pz: number, nx: number, ny: number, nz: number, u: number, v: number, light: number) {
    // First uint32: Position (10+10+10 bits) + 2 spare bits
    // X: 10 bits (0-1023), Y: 10 bits (0-1023), Z: 10 bits (0-1023)
    packVertexDataReturnBuffer[0] =
        (Math.floor(px) & 0x3ff) | // X: bits 0-9
        ((Math.floor(py) & 0x3ff) << 10) | // Y: bits 10-19
        ((Math.floor(pz) & 0x3ff) << 20) // Z: bits 20-29
    // bits 30-31 unused

    // U: 8 bits, V: 8 bits, Normal: 4, Light: 8 bits
    const normalEncoded = encodeNormal(nx, ny, nz) // 0-5 for face direction

    packVertexDataReturnBuffer[1] =
        (Math.floor(u) & 0x1ff) | // U: bits 0-8 (9 bits, 0-511)
        ((Math.floor(v) & 0x1ff) << 9) | // V: bits 9-17 (9 bits, 0-511)
        ((normalEncoded & 0xf) << 18) | // Normal: bits 18-21 (4 bits)
        ((light & 0x3ff) << 22) // Light: bits 22-31 (10 bits, 0-1023)
    return packVertexDataReturnBuffer
}

// Encode normal direction to 0-5 (faces of cube)
function encodeNormal(x: number, y: number, z: number): number {
    // Convert boolean checks to numbers (0 or 1)
    const px = +(x === 1)
    const nx = +(x === -1)
    const py = +(y === 1)
    const ny = +(y === -1)
    const pz = +(z === 1)
    const nz = +(z === -1)

    // Each face has a unique index 0..5
    // So sum all weighted indices:
    return px * 0 + nx * 1 + py * 2 + ny * 3 + pz * 4 + nz * 5
}

let aoValues = new Uint32Array(4)
let translucidIndices = new Uint32Array(1)

export function cull(blocks: (Uint32Array | null)[], lightMaps: (Uint8Array | null)[], packed: Uint32Array, indices: Uint16Array, chunkWidth: number, chunkHeight: number) {
    // const start = performance.now()
    let packedIndex = 0 // Index into packed array (2 uint32s per vertex)
    let translucidIndicesIndex = 0
    let indicesIndex = 0
    let vertexCount = 0 // Actual vertex count for indices

    if (translucidIndices.length < indices.length) translucidIndices = new Uint32Array(indices.length)

    let maxHeight = blocks[13]?.[blocks[13]!.length - SharedBBox.maxY] || 0
    for (let i = 9; i <= 17; i++) {
        const height = blocks[i]?.[blocks[i]!.length - SharedBBox.maxY] || 0
        // if (height + 1 >= chunkHeight) continue
        if (height > maxHeight) maxHeight = height
    }
    maxHeight = Math.min(maxHeight + 1, chunkHeight)

    for (let y = 0; y < maxHeight; y++) {
        for (let z = 0; z < chunkWidth; z++) {
            for (let x = 0; x < chunkWidth; x++) {
                const block = blocks[13]![flat(x, y, z, chunkWidth)]
                if (!block) continue

                let rotationIndex = rotationToIndex(block)

                for (let f = rotationIndex * 6; f < rotationIndex * 6 + 6; f++) {
                    const {dir, corners, uvRow, aoOffsets} = faces[f]
                    const dx = x + dir[0],
                        dy = y + dir[1],
                        dz = z + dir[2]
                    const neighbor = getBlock(blocks, dx, dy, dz, chunkWidth, chunkHeight)

                    const isFluidAndNeighborIsFluidSlab =
                        block & IS_FLUID && neighbor && dir[1] === 0 && neighbor & IS_FLUID && getBlock(blocks, x, y + 1, z, chunkWidth, chunkHeight)! & IS_FLUID && !(getBlock(blocks, dx, dy + 1, dz, chunkWidth, chunkHeight)! & IS_FLUID)

                    let renderedBecauseOfSlab = false
                    if (neighbor) {
                        if (neighbor & IS_TRANSPARENT && !(block & IS_TRANSPARENT)) {
                            //render
                        } else if (neighbor & IS_SLAB) {
                            // render

                            // TODO: Handle between-slabs culling (not hard, just lazy)
                            renderedBecauseOfSlab = true
                        } else if (block & IS_SLAB) {
                            // render
                        } else if (block & IS_FLUID && (!neighbor || (dir[1] === 1 && !(neighbor & IS_TRANSPARENT)) || isFluidAndNeighborIsFluidSlab)) {
                            // render
                        } else continue
                    }

                    const quadStartVertex = vertexCount

                    // Process all 4 vertices of the quad
                    for (let i = 0; i < corners.length; i++) {
                        const {pos, uv} = corners[i]

                        // World position
                        const px = pos[0] + x,
                            py = pos[1] + y,
                            pz = pos[2] + z

                        // Vertex position
                        let vx = px * 2,
                            vy = py * 2,
                            vz = pz * 2

                        // Handle fluid offset
                        if (block & IS_FLUID) {
                            if (pos[1] && !(neighbor! & IS_FLUID) && !(getBlock(blocks, x, y + 1, z, chunkWidth, chunkHeight)! & IS_FLUID)) {
                                vy -= 1
                            }
                            if (isFluidAndNeighborIsFluidSlab && dir[1] === 0) {
                                if (dir[2] === 0 && (i === 1 || i === 3)) {
                                    vy += 1
                                }
                                if (dir[0] === 0 && (i === 0 || i === 1)) {
                                    vy += 1
                                }
                            }
                        }

                        if (block & IS_SLAB) {
                            switch (rotationIndex) {
                                case 0: // UP
                                    if (pos[1]) vy -= 1
                                    break
                                case 1: // BOTTOM
                                    if (pos[1] === 0) vy += 1
                                    break
                                case 2: // RIGHT
                                    if (pos[0]) vx -= 1
                                    break
                                case 3: // LEFT
                                    if (pos[0] === 0) vx += 1
                                    break
                                case 4: // FRONT
                                    if (pos[2]) vz -= 1
                                    break
                                case 5: // BACK
                                    if (pos[2] === 0) vz += 1
                                    break
                            }
                        }

                        // Calculate UV with randomization (your existing logic)
                        const offset = checkerBoard3D(rotationIndex, x + f, y + f, z + f)
                        const rand = pseudoRandom3D(x + f, y + f, z + f)
                        let randomU = offset,
                            randomV = 0

                        // if (rand < 0.5) {
                        // } else
                        if (rand < 0.3) {
                            // randomU += 1
                            randomV += 1
                        }

                        const u = block * 2 + uv[0] + randomU
                        const v = 255 - (uvRow * 2 + uv[1] + randomV)

                        // Calculate AO (your existing logic)
                        // const aoOffset = aoOffsets[i]
                        // const side1 = isNotTransparent(blocks, dx + aoOffset.side1[0], dy + aoOffset.side1[1], dz + aoOffset.side1[2], chunkWidth, chunkHeight)
                        // const side2 = isNotTransparent(blocks, dx + aoOffset.side2[0], dy + aoOffset.side2[1], dz + aoOffset.side2[2], chunkWidth, chunkHeight)
                        // const corner = isNotTransparent(blocks, dx + aoOffset.side1[0] + aoOffset.side2[0], dy + aoOffset.side1[1] + aoOffset.side2[1], dz + aoOffset.side1[2] + aoOffset.side2[2], chunkWidth, chunkHeight)
                        // const ao = vertexAO(side1, side2, corner)
                        // aoValues[i] = ao
                        // needs to account for light

                        // Calculate lighting (simplified version of your logic)

                        let sum = 0,
                            cnt = 0

                        if (chunkWidth === 1) {
                            // Detached grid case
                            sum = 255
                            cnt = 1
                            if (
                                chunkWidth === 1 &&
                                ((f === 0 && i === 0) || //
                                    (f === 2 && i === 0) ||
                                    (f === 3 && i === 2) ||
                                    (f === 4 && i === 3) ||
                                    (f === 5 && i === 1) ||
                                    (f === 1 && i === 1))
                            ) {
                                sum = 255 - 16
                            }
                            sum -= ((f + 1) % 3) * 16
                        } else if (chunkWidth === chunkHeight) {
                            sum = 255
                            cnt = 1
                        } else {
                            for (const [sx, sy, sz] of GRID_8_OFFSETS) {
                                const nx = Math.floor(px - sx * 0.5)
                                const ny = Math.floor(py - sy * 0.5)
                                const nz = Math.floor(pz - sz * 0.5)

                                if (isNotTransparent(blocks, nx, ny, nz, chunkWidth, chunkHeight)) continue
                                const [chunki, cx, cy, cz] = neighborIndexTall(nx, ny, nz, chunkWidth, chunkHeight)
                                const lightMap = lightMaps[chunki]
                                if (!lightMap) continue

                                let light = lightMap[flat(cx, cy, cz, chunkWidth)]
                                // if (light + LIGHT_DECAY === 255) light = 255
                                sum += light
                                cnt++
                            }
                        }

                        // I have no idea how i came to this blending. Like just fiddled around and got this.
                        // let lightValue = Math.max(Math.floor(sum / cnt) + 4 - ao, MIN_LIGHT_LEVEL)
                        let lightValue = Math.max(Math.floor(sum / cnt), MIN_LIGHT_LEVEL)
                        // lightValue = lightValue * 0.5 * ((renderedBecauseOfSlab ? 3 : ao + 1) / 4) + lightValue * 0.5
                        if (lightValue < 255 - 16) lightValue = Math.min(lightValue, 255 - 32)
                        lightValue = clamp(0, lightValue, 255)

                        aoValues[i] = lightValue

                        // Pack vertex data into two uint32s
                        const [uint1, uint2] = packVertexData(
                            vx, //
                            vy,
                            vz,
                            dir[0],
                            dir[1],
                            dir[2],
                            u,
                            v,
                            Math.floor(lightValue)
                        )

                        // Store in packed array
                        packed[packedIndex] = uint1
                        packed[packedIndex + 1] = uint2
                        packedIndex += 2
                        vertexCount++
                    }

                    // Generate indices with AO-based quad flipping
                    const aoSum1 = aoValues[0] + aoValues[3] // diagonal 1
                    const aoSum2 = aoValues[1] + aoValues[2] // diagonal 2

                    if (block & IS_TRANSPARENT) {
                        if (aoSum1 > aoSum2) {
                            // Standard triangulation
                            translucidIndices[translucidIndicesIndex] = quadStartVertex
                            translucidIndices[translucidIndicesIndex + 1] = quadStartVertex + 1
                            translucidIndices[translucidIndicesIndex + 2] = quadStartVertex + 2
                            translucidIndices[translucidIndicesIndex + 3] = quadStartVertex + 2
                            translucidIndices[translucidIndicesIndex + 4] = quadStartVertex + 1
                            translucidIndices[translucidIndicesIndex + 5] = quadStartVertex + 3
                        } else {
                            // Flipped triangulation
                            translucidIndices[translucidIndicesIndex] = quadStartVertex
                            translucidIndices[translucidIndicesIndex + 1] = quadStartVertex + 1
                            translucidIndices[translucidIndicesIndex + 2] = quadStartVertex + 3
                            translucidIndices[translucidIndicesIndex + 3] = quadStartVertex
                            translucidIndices[translucidIndicesIndex + 4] = quadStartVertex + 3
                            translucidIndices[translucidIndicesIndex + 5] = quadStartVertex + 2
                        }
                        translucidIndicesIndex += 6
                    } else {
                        if (aoSum1 > aoSum2) {
                            // Standard triangulation
                            indices[indicesIndex] = quadStartVertex
                            indices[indicesIndex + 1] = quadStartVertex + 1
                            indices[indicesIndex + 2] = quadStartVertex + 2
                            indices[indicesIndex + 3] = quadStartVertex + 2
                            indices[indicesIndex + 4] = quadStartVertex + 1
                            indices[indicesIndex + 5] = quadStartVertex + 3
                        } else {
                            // Flipped triangulation
                            indices[indicesIndex] = quadStartVertex
                            indices[indicesIndex + 1] = quadStartVertex + 1
                            indices[indicesIndex + 2] = quadStartVertex + 3
                            indices[indicesIndex + 3] = quadStartVertex
                            indices[indicesIndex + 4] = quadStartVertex + 3
                            indices[indicesIndex + 5] = quadStartVertex + 2
                        }
                        indicesIndex += 6
                    }
                }
            }
        }
    }

    try {
        indices.set(translucidIndices.subarray(0, translucidIndicesIndex), indicesIndex)
    } catch (e) {
        console.log('ERROR', translucidIndicesIndex, indicesIndex)
    }
    encodeSentinelValue(vertexCount, packed)
    encodeSentinelValues([indicesIndex, translucidIndicesIndex], indices)
}

const aoData = {
    // left face (-X)
    left: [
        {side1: [0, 1, 0], side2: [0, 0, -1]}, // top-back
        {side1: [0, -1, 0], side2: [0, 0, -1]}, // bottom-back
        {side1: [0, 1, 0], side2: [0, 0, 1]}, // top-front
        {side1: [0, -1, 0], side2: [0, 0, 1]}, // bottom-front
    ],
    // right face (+X)
    right: [
        {side1: [0, 1, 0], side2: [0, 0, 1]}, // top-front
        {side1: [0, -1, 0], side2: [0, 0, 1]}, // bottom-front
        {side1: [0, 1, 0], side2: [0, 0, -1]}, // top-back
        {side1: [0, -1, 0], side2: [0, 0, -1]}, // bottom-back
    ],
    // bottom face (-Y)
    bottom: [
        {side1: [0, 0, 1], side2: [1, 0, 0]}, // front-right
        {side1: [0, 0, 1], side2: [-1, 0, 0]}, // front-left
        {side1: [0, 0, -1], side2: [1, 0, 0]}, // back-right
        {side1: [0, 0, -1], side2: [-1, 0, 0]}, // back-left
    ],
    // top face (+Y)
    top: [
        {side1: [0, 0, 1], side2: [-1, 0, 0]}, // front-left
        {side1: [0, 0, 1], side2: [1, 0, 0]}, // front-right
        {side1: [0, 0, -1], side2: [-1, 0, 0]}, // back-left
        {side1: [0, 0, -1], side2: [1, 0, 0]}, // back-right
    ],
    // back face (-Z)
    back: [
        {side1: [1, 0, 0], side2: [0, -1, 0]}, // right-bottom
        {side1: [-1, 0, 0], side2: [0, -1, 0]}, // left-bottom
        {side1: [1, 0, 0], side2: [0, 1, 0]}, // right-top
        {side1: [-1, 0, 0], side2: [0, 1, 0]}, // left-top
    ],
    // front face (+Z)
    front: [
        {side1: [-1, 0, 0], side2: [0, -1, 0]}, // left-bottom
        {side1: [1, 0, 0], side2: [0, -1, 0]}, // right-bottom
        {side1: [-1, 0, 0], side2: [0, 1, 0]}, // left-top
        {side1: [1, 0, 0], side2: [0, 1, 0]}, // right-top
    ],
}

const faces = [
    // UP, DEFAULT
    {
        // left
        uvRow: 3,
        dir: [-1, 0, 0],
        corners: [
            {pos: [0, 1, 0], uv: [0, 0]},
            {pos: [0, 0, 0], uv: [0, 1]},
            {pos: [0, 1, 1], uv: [1, 0]},
            {pos: [0, 0, 1], uv: [1, 1]},
        ],
        aoOffsets: aoData.left,
    },
    {
        // right
        uvRow: 2,
        dir: [1, 0, 0],
        corners: [
            {pos: [1, 1, 1], uv: [0, 0]},
            {pos: [1, 0, 1], uv: [0, 1]},
            {pos: [1, 1, 0], uv: [1, 0]},
            {pos: [1, 0, 0], uv: [1, 1]},
        ],
        aoOffsets: aoData.right,
    },
    {
        // bottom
        uvRow: 5,
        dir: [0, -1, 0],
        corners: [
            {pos: [1, 0, 1], uv: [1, 0]},
            {pos: [0, 0, 1], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [1, 1]},
            {pos: [0, 0, 0], uv: [0, 1]},
        ],
        aoOffsets: aoData.bottom,
    },
    {
        // top
        uvRow: 0,
        dir: [0, 1, 0],
        corners: [
            {pos: [0, 1, 1], uv: [0, 1]},
            {pos: [1, 1, 1], uv: [1, 1]},
            {pos: [0, 1, 0], uv: [0, 0]},
            {pos: [1, 1, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.top,
    },
    {
        // back
        uvRow: 4,
        dir: [0, 0, -1],
        corners: [
            {pos: [1, 0, 0], uv: [0, 1]},
            {pos: [0, 0, 0], uv: [1, 1]},
            {pos: [1, 1, 0], uv: [0, 0]},
            {pos: [0, 1, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.back,
    },
    {
        // front
        uvRow: 1,
        dir: [0, 0, 1],
        corners: [
            {pos: [0, 0, 1], uv: [0, 1]},
            {pos: [1, 0, 1], uv: [1, 1]},
            {pos: [0, 1, 1], uv: [0, 0]},
            {pos: [1, 1, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.front,
    },

    // DOWN
    {
        // left
        uvRow: 3,
        dir: [-1, 0, 0],
        corners: [
            {pos: [0, 0, 1], uv: [0, 0]},
            {pos: [0, 1, 1], uv: [0, 1]},
            {pos: [0, 0, 0], uv: [1, 0]},
            {pos: [0, 1, 0], uv: [1, 1]},
        ],
        aoOffsets: aoData.left,
    },
    {
        // right
        uvRow: 2,
        dir: [1, 0, 0],
        corners: [
            {pos: [1, 0, 0], uv: [0, 0]},
            {pos: [1, 1, 0], uv: [0, 1]},
            {pos: [1, 0, 1], uv: [1, 0]},
            {pos: [1, 1, 1], uv: [1, 1]},
        ],
        aoOffsets: aoData.right,
    },
    {
        // bottom
        uvRow: 0,
        dir: [0, -1, 0],
        corners: [
            {pos: [1, 0, 1], uv: [1, 0]},
            {pos: [0, 0, 1], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [1, 1]},
            {pos: [0, 0, 0], uv: [0, 1]},
        ],
        aoOffsets: aoData.bottom,
    },
    {
        // top
        uvRow: 5,
        dir: [0, 1, 0],
        corners: [
            {pos: [0, 1, 1], uv: [0, 1]},
            {pos: [1, 1, 1], uv: [1, 1]},
            {pos: [0, 1, 0], uv: [0, 0]},
            {pos: [1, 1, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.top,
    },
    {
        // back
        uvRow: 1,
        dir: [0, 0, -1],
        corners: [
            {pos: [0, 1, 0], uv: [0, 1]},
            {pos: [1, 1, 0], uv: [1, 1]},
            {pos: [0, 0, 0], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.back,
    },
    {
        // front
        uvRow: 4,
        dir: [0, 0, 1],
        corners: [
            {pos: [1, 1, 1], uv: [0, 1]},
            {pos: [0, 1, 1], uv: [1, 1]},
            {pos: [1, 0, 1], uv: [0, 0]},
            {pos: [0, 0, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.front,
    },

    // RIGHT
    {
        // left
        uvRow: 5,
        dir: [-1, 0, 0],
        corners: [
            {pos: [0, 0, 1], uv: [0, 0]},
            {pos: [0, 1, 1], uv: [0, 1]},
            {pos: [0, 0, 0], uv: [1, 0]},
            {pos: [0, 1, 0], uv: [1, 1]},
        ],
        aoOffsets: aoData.left,
    },
    {
        // right
        uvRow: 0,
        dir: [1, 0, 0],
        corners: [
            {pos: [1, 1, 1], uv: [0, 0]},
            {pos: [1, 0, 1], uv: [0, 1]},
            {pos: [1, 1, 0], uv: [1, 0]},
            {pos: [1, 0, 0], uv: [1, 1]},
        ],
        aoOffsets: aoData.right,
    },
    {
        // bottom
        uvRow: 1,
        dir: [0, -1, 0],
        corners: [
            {pos: [1, 0, 0], uv: [1, 0]},
            {pos: [1, 0, 1], uv: [0, 0]},
            {pos: [0, 0, 0], uv: [1, 1]},
            {pos: [0, 0, 1], uv: [0, 1]},
        ],
        aoOffsets: aoData.bottom,
    },
    {
        // top
        uvRow: 4,
        dir: [0, 1, 0],
        corners: [
            {pos: [0, 1, 0], uv: [0, 1]},
            {pos: [0, 1, 1], uv: [1, 1]},
            {pos: [1, 1, 0], uv: [0, 0]},
            {pos: [1, 1, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.top,
    },
    {
        // back
        uvRow: 2,
        dir: [0, 0, -1],
        corners: [
            {pos: [0, 0, 0], uv: [0, 1]},
            {pos: [0, 1, 0], uv: [1, 1]},
            {pos: [1, 0, 0], uv: [0, 0]},
            {pos: [1, 1, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.back,
    },
    {
        // front
        uvRow: 3,
        dir: [0, 0, 1],
        corners: [
            {pos: [0, 1, 1], uv: [0, 1]},
            {pos: [0, 0, 1], uv: [1, 1]},
            {pos: [1, 1, 1], uv: [0, 0]},
            {pos: [1, 0, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.front,
    },

    // LEFT
    {
        // left
        uvRow: 0,
        dir: [-1, 0, 0],
        corners: [
            {pos: [0, 1, 0], uv: [0, 0]},
            {pos: [0, 0, 0], uv: [0, 1]},
            {pos: [0, 1, 1], uv: [1, 0]},
            {pos: [0, 0, 1], uv: [1, 1]},
        ],
        aoOffsets: aoData.left,
    },
    {
        // right
        uvRow: 5,
        dir: [1, 0, 0],
        corners: [
            {pos: [1, 0, 0], uv: [0, 0]},
            {pos: [1, 1, 0], uv: [0, 1]},
            {pos: [1, 0, 1], uv: [1, 0]},
            {pos: [1, 1, 1], uv: [1, 1]},
        ],
        aoOffsets: aoData.right,
    },
    {
        // bottom
        uvRow: 1,
        dir: [0, -1, 0],
        corners: [
            {pos: [0, 0, 1], uv: [1, 0]},
            {pos: [0, 0, 0], uv: [0, 0]},
            {pos: [1, 0, 1], uv: [1, 1]},
            {pos: [1, 0, 0], uv: [0, 1]},
        ],
        aoOffsets: aoData.bottom,
    },
    {
        // top
        uvRow: 4,
        dir: [0, 1, 0],
        corners: [
            {pos: [1, 1, 1], uv: [0, 1]},
            {pos: [1, 1, 0], uv: [1, 1]},
            {pos: [0, 1, 1], uv: [0, 0]},
            {pos: [0, 1, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.top,
    },
    {
        // back
        uvRow: 3,
        dir: [0, 0, -1],
        corners: [
            {pos: [1, 1, 0], uv: [0, 1]},
            {pos: [1, 0, 0], uv: [1, 1]},
            {pos: [0, 1, 0], uv: [0, 0]},
            {pos: [0, 0, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.back,
    },
    {
        // front
        uvRow: 2,
        dir: [0, 0, 1],
        corners: [
            {pos: [1, 0, 1], uv: [0, 1]},
            {pos: [1, 1, 1], uv: [1, 1]},
            {pos: [0, 0, 1], uv: [0, 0]},
            {pos: [0, 1, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.front,
    },

    // FRONT
    {
        // left
        uvRow: 3,
        dir: [-1, 0, 0],
        corners: [
            {pos: [0, 1, 1], uv: [0, 0]},
            {pos: [0, 1, 0], uv: [0, 1]},
            {pos: [0, 0, 1], uv: [1, 0]},
            {pos: [0, 0, 0], uv: [1, 1]},
        ],
        aoOffsets: aoData.left,
    },
    {
        // right
        uvRow: 2,
        dir: [1, 0, 0],
        corners: [
            {pos: [1, 0, 1], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [0, 1]},
            {pos: [1, 1, 1], uv: [1, 0]},
            {pos: [1, 1, 0], uv: [1, 1]},
        ],
        aoOffsets: aoData.right,
    },
    {
        // bottom
        uvRow: 1,
        dir: [0, -1, 0],
        corners: [
            {pos: [1, 0, 1], uv: [1, 0]},
            {pos: [0, 0, 1], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [1, 1]},
            {pos: [0, 0, 0], uv: [0, 1]},
        ],
        aoOffsets: aoData.bottom,
    },
    {
        // top
        uvRow: 4,
        dir: [0, 1, 0],
        corners: [
            {pos: [1, 1, 0], uv: [0, 1]},
            {pos: [0, 1, 0], uv: [1, 1]},
            {pos: [1, 1, 1], uv: [0, 0]},
            {pos: [0, 1, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.top,
    },
    {
        // back
        uvRow: 5,
        dir: [0, 0, -1],
        corners: [
            {pos: [0, 1, 0], uv: [0, 1]},
            {pos: [1, 1, 0], uv: [1, 1]},
            {pos: [0, 0, 0], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.back,
    },
    {
        // front
        uvRow: 0,
        dir: [0, 0, 1],
        corners: [
            {pos: [0, 0, 1], uv: [0, 1]},
            {pos: [1, 0, 1], uv: [1, 1]},
            {pos: [0, 1, 1], uv: [0, 0]},
            {pos: [1, 1, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.front,
    },

    // BACK
    {
        // left
        uvRow: 3,
        dir: [-1, 0, 0],
        corners: [
            {pos: [0, 0, 0], uv: [0, 0]},
            {pos: [0, 0, 1], uv: [0, 1]},
            {pos: [0, 1, 0], uv: [1, 0]},
            {pos: [0, 1, 1], uv: [1, 1]},
        ],
        aoOffsets: aoData.left,
    },
    {
        // right
        uvRow: 2,
        dir: [1, 0, 0],
        corners: [
            {pos: [1, 1, 0], uv: [0, 0]},
            {pos: [1, 1, 1], uv: [0, 1]},
            {pos: [1, 0, 0], uv: [1, 0]},
            {pos: [1, 0, 1], uv: [1, 1]},
        ],
        aoOffsets: aoData.right,
    },
    {
        // bottom
        uvRow: 4,
        dir: [0, -1, 0],
        corners: [
            {pos: [0, 0, 0], uv: [1, 0]},
            {pos: [1, 0, 0], uv: [0, 0]},
            {pos: [0, 0, 1], uv: [1, 1]},
            {pos: [1, 0, 1], uv: [0, 1]},
        ],
        aoOffsets: aoData.bottom,
    },
    {
        // top
        uvRow: 1,
        dir: [0, 1, 0],
        corners: [
            {pos: [0, 1, 1], uv: [0, 1]},
            {pos: [1, 1, 1], uv: [1, 1]},
            {pos: [0, 1, 0], uv: [0, 0]},
            {pos: [1, 1, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.top,
    },
    {
        // back
        uvRow: 0,
        dir: [0, 0, -1],
        corners: [
            {pos: [0, 1, 0], uv: [0, 1]},
            {pos: [1, 1, 0], uv: [1, 1]},
            {pos: [0, 0, 0], uv: [0, 0]},
            {pos: [1, 0, 0], uv: [1, 0]},
        ],
        aoOffsets: aoData.back,
    },
    {
        // front
        uvRow: 5,
        dir: [0, 0, 1],
        corners: [
            {pos: [0, 0, 1], uv: [0, 1]},
            {pos: [1, 0, 1], uv: [1, 1]},
            {pos: [0, 1, 1], uv: [0, 0]},
            {pos: [1, 1, 1], uv: [1, 0]},
        ],
        aoOffsets: aoData.front,
    },
] as const

