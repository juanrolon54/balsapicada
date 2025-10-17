import {cull} from '../cull'
import {light, recomputeLight} from '../light'
import {terrainate} from '../terrainate'

import type {Task} from './WorkerPool'

interface CullParameters {
    task: 'cull'
    blocks: (SharedArrayBuffer | null)[]
    packed: SharedArrayBuffer
    indices: SharedArrayBuffer
    lightMaps: (SharedArrayBuffer | null)[]
    chunkWidth: number
    chunkHeight: number
}

type ComputeLightMapParameters = {
    task: 'light'
    lightMaps: (SharedArrayBuffer | null)[]
    blocks: (SharedArrayBuffer | null)[]
    chunkWidth: number
    chunkHeight: number
} & ({x: number; y: number; z: number; flags: SharedArrayBuffer} | {})

interface TerrainateParameters {
    task: 'terrainate'
    x: number
    y: number
    z: number
    blocks: SharedArrayBuffer
    seed: number
    chunkWidth: number
    chunkHeight: number
    lod: number
}

export type TaskParameters = CullParameters | TerrainateParameters | ComputeLightMapParameters

self.onmessage = (e: MessageEvent) => {
    const task = e.data as Task
    // Do heavy computation
    handleTask(task)
    postMessage({taskId: task.taskId})
}

function handleTask(task: Task) {
    const {data} = task
    if (data.task === 'terrainate') {
        terrainate(data.x, data.y, data.z, new Uint32Array(data.blocks), data.seed, data.chunkWidth, data.chunkHeight, data.lod)
        return
    }

    if (data.task === 'light') {
        if ('x' in data) {
            recomputeLight(
                data.x,
                data.y,
                data.z,
                data.blocks.map((buffer) => (buffer ? new Uint32Array(buffer) : null)),
                data.lightMaps.map((buffer) => (buffer ? new Uint8Array(buffer) : null)),
                new Uint8Array(data.flags),
                data.chunkWidth,
                data.chunkHeight
            )
        } else {
            light(
                data.blocks.map((buffer) => (buffer ? new Uint32Array(buffer) : null)),
                data.lightMaps.map((buffer) => (buffer ? new Uint8Array(buffer) : null)),
                data.chunkWidth,
                data.chunkHeight
            )
        }
        return
    }

    if (data.task === 'cull') {
        cull(
            data.blocks.map((buffer) => (buffer ? new Uint32Array(buffer) : null)),
            data.lightMaps.map((buffer) => (buffer ? new Uint8Array(buffer) : null)),
            new Uint32Array(data.packed),
            new Uint16Array(data.indices),
            data.chunkWidth,
            data.chunkHeight
        )
        return
    }
}

export default {} // Needed so Vite treats this as a module
