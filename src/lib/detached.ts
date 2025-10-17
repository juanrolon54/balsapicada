import {DETACHMENT_CHECK_LIMIT} from './constants'
import type {Grid} from './Grid'
import {IS_FLUID} from './item'
import {AA_DIRS_DOWN_FIRST, AA_DIRS_DOWN_LAST, encode3, Queue} from './utils'

const queueCapacity = DETACHMENT_CHECK_LIMIT
const queue = new Queue(queueCapacity)
const visited = new Set<number>()

// please note taht both queue and visited handle positions in a relative fashion,
// we query the grid by adding the starting positions.

export type BoundarySet = {
    set: Set<number>
    max: [number, number, number]
    min: [number, number, number]
    origin: [number, number, number]
}

export type Limit = {
    limit: 'grounded' | 'nothing'
}

export function detached(x: number, y: number, z: number, grid: Grid): BoundarySet[] {
    const sets: BoundarySet[] = []
    const limits: Limit['limit'][] = []
    for (const [ox, oy, oz] of AA_DIRS_DOWN_FIRST) {
        const detached = getDetachedGeometry(x, y, z, ox, oy, oz, grid, sets)
        if ('set' in detached) sets.push(detached)
        if ('limit' in detached) limits.push(detached.limit)
    }

    const toProcess = [...sets] // Copy of sets to process
    const mergedSets: BoundarySet[] = []

    while (toProcess.length > 0) {
        const current = toProcess.pop()!
        let foundOverlap = false

        // Check if current overlaps with any in merged
        for (let i = 0; i < mergedSets.length; i++) {
            const existing = mergedSets[i]

            // Use isDisjointFrom() for overlap check (flip the result)
            if (!current.set.isDisjointFrom(existing.set)) {
                // Merge current into existing using union()
                const mergedSet = existing.set.union(current.set)

                // Remove the old set and put the merged set back to process
                toProcess.push(
                    (mergedSets.splice(i, 1)[0] = {
                        set: mergedSet,
                        max: [Math.max(current.max[0], existing.max[0]), Math.max(current.max[1], existing.max[1]), Math.max(current.max[2], existing.max[2])],
                        min: [Math.min(current.min[0], existing.min[0]), Math.min(current.min[1], existing.min[1]), Math.min(current.min[2], existing.min[2])],
                    } as BoundarySet)
                )
                foundOverlap = true
                break
            }
        }

        if (!foundOverlap) {
            mergedSets.push(current)
        }
    }

    const origin = [x, y, z] as [number, number, number]
    for (const merged of mergedSets) {
        merged.origin = origin
    }

    return mergedSets
}

export function getDetachedGeometry(x: number, y: number, z: number, sx: number, sy: number, sz: number, grid: Grid, availableSets: BoundarySet[]): BoundarySet | Limit {
    queue.clear()
    visited.clear()

    queue.push3D(sx, sy, sz)
    visited.add(encode3(sx, sy, sz))

    let iterations = 0

    let max = [0, 0, 0]
    let min = [0, 0, 0]

    const startingBlock = grid.getBlock(sx + x, sy + y, sz + z)
    if (startingBlock == 0 || startingBlock == undefined || startingBlock & IS_FLUID || visited.has(encode3(sx + x, sy + y, sz + z))) {
        return {
            limit: 'nothing',
        }
    }
    while (queue.isNotEmpty()) {
        const [qx, qy, qz] = queue.pop3D()

        if (
            iterations >=
            // 512) {
            DETACHMENT_CHECK_LIMIT
        ) {
            console.warn('algo se rompió')
            return {
                limit: 'grounded',
            }
        }
        for (const [ox, oy, oz] of AA_DIRS_DOWN_LAST) {
            const rx = qx + ox
            const ry = qy + oy
            const rz = qz + oz

            const ax = x + rx
            const ay = y + ry
            const az = z + rz

            if (ay == 0)
                return {
                    limit: 'grounded',
                }
            const block = grid.getBlock(ax, ay, az)
            if (block == 0 || block == undefined || block & IS_FLUID || visited.has(encode3(rx, ry, rz))) continue
            visited.add(encode3(rx, ry, rz))

            if (rx > max[0]) max[0] = rx
            if (ry > max[1]) max[1] = ry
            if (rz > max[2]) max[2] = rz

            if (rx < min[0]) min[0] = rx
            if (ry < min[1]) min[1] = ry
            if (rz < min[2]) min[2] = rz

            queue.push3D(rx, ry, rz)
        }
        iterations++
    }

    return {
        set: new Set<number>(visited),
        max,
        min,
    } as BoundarySet
}
