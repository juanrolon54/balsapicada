import * as THREE from 'three'
import type {World} from './World'
import {Chunk} from './Chunk'
import {quantizeIndex, wrapIndex, decodeSentinelValues, flat, wrapFlat, GRID_27_OFFSETS, GRID_9_OFFSETS, key, decodeSentinelValue} from './utils'
import {blocksMaterial, waterMaterial} from './shaderMaterial'
import {workerPool} from './threading/WorkerPool'
import {SharedBBox, TERRAIN_CHUNK_HEIGHT} from './constants'
import {IS_TRANSPARENT} from './item'

export class Grid extends THREE.Group {
    public world: World
    public chunks: Map<string, Chunk> = new Map()
    public lod = 1

    constructor(public chunkWidth: number, public chunkHeight: number, world: World) {
        super()

        this.world = world
        this.world.scene.add(this)
    }

    public chunksToUpdate = new Set<Chunk>()

    public setBlock(x: number, y: number, z: number, block: number) {
        let chunk = this.getOrMakeChunk(x, y, z)
        const yAbove = Math.abs(y % this.chunkHeight)
        if (yAbove < this.chunkHeight && yAbove > chunk.blocks[chunk.blocks.length - SharedBBox.maxY]) chunk.blocks[chunk.blocks.length - SharedBBox.maxY] = yAbove

        this.chunksToUpdate.add(chunk)
        chunk.blocks[wrapFlat(x, y, z, this.chunkWidth, this.chunkHeight)] = block
    }

    public getBlock(x: number, y: number, z: number) {
        let chunk = this.getChunk(x, y, z)

        return chunk?.blocks[wrapFlat(x, y, z, this.chunkWidth, this.chunkHeight)]
    }

    public getLightLevel(x: number, y: number, z: number, singleBlock = false) {
        let chunk = this.getChunk(Math.floor(x), Math.floor(y), Math.floor(z))
        if (!chunk) return null
        if (y >= chunk.blocks[chunk.blocks.length - SharedBBox.maxY]) return 255
        if (singleBlock) {
            const [lx, ly, lz] = wrapIndex(Math.floor(x), Math.floor(y), Math.floor(z), this.chunkWidth, this.chunkHeight)
            const lightLevel = chunk.lightMap![flat(lx, ly, lz, this.chunkWidth)]
            return lightLevel
        } else {
            let sum = 0
            let cnt = 0
            for (let dx = -1; dx <= 1; dx++)
                for (let dz = -1; dz <= 1; dz++) {
                    const [lx, ly, lz] = wrapIndex(Math.round(x + dx), Math.round(y), Math.round(z + dz), this.chunkWidth, this.chunkHeight)

                    const block = chunk.blocks[flat(lx, ly, lz, this.chunkWidth)]
                    if (block !== 0 && !(block & IS_TRANSPARENT)) continue
                    sum += chunk!.lightMap![flat(lx, ly, lz, this.chunkWidth)]
                    cnt++
                }
            if (cnt === 0) return 0
            return Math.floor(sum / cnt)
        }
    }

    public getChunk(x: number, y: number, z: number) {
        const [cx, cy, cz] = quantizeIndex(x, y, z, this.chunkWidth, this.chunkHeight)

        let chunk = this.chunks.get(key(cx, cy, cz))

        return chunk
    }

    public getOrMakeChunk(x: number, y: number, z: number) {
        const [cx, cy, cz] = quantizeIndex(x, y, z, this.chunkWidth, this.chunkHeight)

        let chunk = this.chunks.get(key(cx, cy, cz))

        if (!chunk) {
            chunk = new Chunk(cx, cy, cz, this)
        }

        return chunk
    }

    public async computeGeometry(chunk: Chunk, asap?: boolean): Promise<void>
    public async computeGeometry(x: number, y: number, z: number, asap?: boolean): Promise<void>
    public async computeGeometry(a: Chunk | number, b?: number | boolean, c?: number, d?: boolean) {
        let chunk: Chunk
        let asap: boolean
        if (a instanceof Chunk) {
            chunk = a
            asap = b as boolean
        } else {
            const [x, y, z] = quantizeIndex(a, b as number, c!, this.chunkWidth, this.chunkHeight)
            chunk = this.chunks.get(key(x, y, z))!
            asap = d as boolean
        }
        if (!chunk) throw new Error('Chunk not found.')

        const packed = chunk.buffer.getAttribute('packed') as THREE.BufferAttribute
        const indices = chunk.buffer.index!

        const chunks: (Chunk | undefined)[] = []

        for (let x = -1; x <= 1; x++)
            for (let y = -1; y <= 1; y++)
                for (let z = -1; z <= 1; z++) {
                    const c = this.getChunk(
                        chunk.position.x + this.chunkWidth * x, //
                        chunk.position.y + this.chunkHeight * y,
                        chunk.position.z + this.chunkWidth * z
                    )
                    if (!c || c.lod !== this.lod) {
                        chunks.push(undefined)
                    } else {
                        chunks.push(c)
                    }
                }

        await workerPool.run(
            {
                task: 'cull',
                blocks: chunks.map(chunk => chunk?.blocks.buffer ?? null) as (SharedArrayBuffer | null)[],
                packed: packed.array.buffer as SharedArrayBuffer,
                indices: indices.array.buffer as SharedArrayBuffer,
                lightMaps: chunks.map(chunk => chunk?.lightMap?.buffer ?? null) as (SharedArrayBuffer | null)[],
                chunkWidth: this.chunkWidth / this.lod,
                chunkHeight: this.chunkHeight / this.lod,
            },
            asap
        )

        const [opaqueIndexCount, translucidIndexCount] = decodeSentinelValues(indices.array as Uint32Array, 2)
        const indexCount = opaqueIndexCount + translucidIndexCount
        const vertexCount = decodeSentinelValue(packed.array as Uint32Array)

        const shouldRenderTransparency = this.world.shouldRenderTransparency && translucidIndexCount > 0

        if (!chunk?.buffer) return

        chunk.buffer.clearGroups()
        if (shouldRenderTransparency) {
            chunk.buffer.addGroup(0, opaqueIndexCount, 0)
            chunk.buffer.addGroup(opaqueIndexCount, translucidIndexCount, 1)
        } else {
            chunk.buffer.addGroup(0, indexCount, 0)
        }

        packed.clearUpdateRanges()
        packed.addUpdateRange(0, vertexCount * packed.itemSize) // because of two values per vertex!
        indices.clearUpdateRanges()
        indices.addUpdateRange(0, indexCount)
        chunk.buffer.setDrawRange(0, indexCount)

        packed.needsUpdate = true
        indices.needsUpdate = true

        chunk.buffer.computeBoundingBox = () => {}
        chunk.buffer.computeBoundingSphere = () => {}

        chunk.buffer.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(this.chunkWidth, this.chunkHeight, this.chunkWidth))
        chunk.buffer.boundingSphere = new THREE.Sphere()
        chunk.buffer.boundingBox.getBoundingSphere(chunk.buffer.boundingSphere)

        let firstMaterial = blocksMaterial
        if (chunk && chunk.mesh && chunk.mesh.material[0].uniforms.uUseTrilinear.value > 0.5) {
            firstMaterial = chunk.mesh.material[0]
        }

        const mesh = new THREE.Mesh(chunk.buffer, shouldRenderTransparency ? [firstMaterial, waterMaterial] : [firstMaterial])
        mesh.scale.setScalar(this.lod)

        mesh.castShadow = this.world.renderer.shadowMap.enabled
        mesh.receiveShadow = this.world.renderer.shadowMap.enabled

        chunk.mesh = mesh as typeof chunk.mesh
        chunk.clear()
        chunk.add(mesh)
    }

    public async computeCollider(chunk: Chunk): Promise<void>
    public async computeCollider(x: number, y: number, z: number): Promise<void>
    public async computeCollider(a: Chunk | number, b?: number, c?: number) {
        let chunk: Chunk
        if (a instanceof Chunk) {
            chunk = a
        } else {
            const [x, y, z] = quantizeIndex(a, b!, c!, this.chunkWidth, this.chunkHeight)
            chunk = this.chunks.get(key(x, y, z))!
        }
        if (!chunk) throw new Error('Chunk not found.')

        if (chunk.colliderSet) {
            const chunkColliderSet = chunk.colliderSet
            chunk.colliderSet = null

            const [{handleSet}] = await Promise.all([
                this.world.physics.run({
                    task: 'create_voxel_collider',
                    parent: 'rigidbodyHandle' in this ? (this.rigidbodyHandle as number) : undefined,
                    voxels: chunk.blocks.buffer as SharedArrayBuffer,
                    translation: chunk.position.toArray(),
                    chunkWidth: this.chunkWidth,
                    chunkHeight: this.chunkHeight,
                }),
                this.world.physics.run({
                    task: 'free_voxel_collider',
                    handleSet: chunkColliderSet,
                }),
            ])

            chunk.colliderSet = handleSet

            if (chunk.blocks[chunk.blocks.length - SharedBBox.maxY] === 0) {
                chunk.erase()
            }
        } else {
            const {handleSet} = await this.world.physics.run({
                task: 'create_voxel_collider',
                parent: 'rigidbodyHandle' in this ? (this.rigidbodyHandle as number) : undefined,
                voxels: chunk.blocks.buffer as SharedArrayBuffer,
                translation: chunk.position.toArray(),
                chunkWidth: this.chunkWidth,
                chunkHeight: this.chunkHeight,
            })
            chunk.colliderSet = handleSet
        }
    }

    public async registerLazyCollider(chunk: Chunk): Promise<void>
    public async registerLazyCollider(x: number, y: number, z: number): Promise<void>
    public async registerLazyCollider(a: Chunk | number, b?: number, c?: number) {
        let chunk: Chunk
        if (a instanceof Chunk) {
            chunk = a
        } else {
            const [x, y, z] = quantizeIndex(a, b!, c!, this.chunkWidth, this.chunkHeight)
            chunk = this.chunks.get(key(x, y, z))!
        }
        if (!chunk) throw new Error('Chunk not found.')

        if (chunk.colliderSet) {
            // Well, is already loaded, so no big deal.
        } else {
            const {handleSet} = await this.world.physics.run({
                task: 'register_lazy_voxel_collider',
                translation: chunk.position.toArray(),
                chunkWidth: this.chunkWidth,
                chunkHeight: this.chunkHeight,
            })
            chunk.colliderSet = handleSet
        }
    }

    public async computeLight(a: Chunk, asap?: boolean): Promise<void>
    public async computeLight(a: number, b: number, c: number): Promise<void>
    public async computeLight(a: Chunk | number, b?: number | boolean, c?: number, d = false) {
        let x: number, y: number, z: number
        let asap: boolean
        if (a instanceof Chunk) {
            x = a.position.x
            y = a.position.y
            z = a.position.z
            asap = (b as boolean) ?? false
        } else {
            x = a
            y = (b as number)!
            z = c!
            asap = d
        }

        const chunks: (Chunk | undefined)[] = GRID_27_OFFSETS.map(([ox, oy, oz]) => this.getChunk(x + ox * this.chunkWidth, y + oy * this.chunkHeight, z + oz * this.chunkWidth))

        await workerPool.run(
            {
                task: 'light',
                blocks: chunks.map(chunk => chunk?.blocks.buffer ?? null),
                lightMaps: chunks.map(chunk => chunk?.lightMap!.buffer ?? null),
                chunkWidth: this.chunkWidth / this.lod,
                chunkHeight: this.chunkHeight / this.lod,
            },
            asap
        )
    }

    public recomputeLightIncrementallyAt(x: number, y: number, z: number, asap = false) {
        let [cx, cy, cz] = quantizeIndex(x, y, z, this.chunkWidth, this.chunkHeight)

        const chunks: (Chunk | undefined)[] = GRID_27_OFFSETS.map(([ox, oy, oz]) => this.getChunk(cx + ox * this.chunkWidth, cy + oy * this.chunkHeight, cz + oz * this.chunkWidth))

        const flags = new Uint8Array(new SharedArrayBuffer(27 * Uint8Array.BYTES_PER_ELEMENT))

        return [
            flags,
            workerPool.run(
                {
                    task: 'light',
                    blocks: chunks.map(chunk => chunk?.blocks.buffer ?? null),
                    lightMaps: chunks.map(chunk => chunk?.lightMap!.buffer ?? null),
                    x,
                    y,
                    z,
                    flags: flags.buffer,
                    chunkWidth: this.chunkWidth / this.lod,
                    chunkHeight: this.chunkHeight / this.lod,
                },
                asap
            ),
        ] as const
    }

    public async recomputeFromPoint(x: number, y: number, z: number, asap = false, recomputeTheWholeLight = false) {
        const [chunkX, chunkY, chunkZ] = quantizeIndex(x, y, z, this.chunkWidth, this.chunkHeight)

        let chunks: (Chunk | null | undefined)[] = []

        if (this.chunkHeight === TERRAIN_CHUNK_HEIGHT) {
            for (const [dx, dy, dz] of GRID_27_OFFSETS) {
                const chunk = this.getChunk(chunkX + dx * this.chunkWidth, chunkY + dy * this.chunkHeight, chunkZ + dz * this.chunkWidth)
                chunks.push(chunk ?? null)
            }

            const [flags, lightPromise] = this.recomputeLightIncrementallyAt(x, y, z, asap)
            await lightPromise

            chunks.map(async (chunk, index) => {
                if (!chunk || flags[index] === 0) return null
                this.chunksToUpdate.add(chunk)
            })
        } else {
            const [mx, my, mz] = wrapIndex(x, y, z, this.chunkWidth, this.chunkHeight)
            if (mx === 0) {
                const chunk = this.getChunk(x - this.chunkWidth, y, z)
                if (chunk && !this.chunksToUpdate.has(chunk)) chunks.push(chunk)
            }
            if (mx === this.chunkWidth - 1) {
                const chunk = this.getChunk(x + this.chunkWidth, y, z)
                if (chunk && !this.chunksToUpdate.has(chunk)) chunks.push(chunk)
            }

            if (my === 0) {
                const chunk = this.getChunk(x, y - this.chunkHeight, z)
                if (chunk && !this.chunksToUpdate.has(chunk)) chunks.push(chunk)
            }
            if (my === this.chunkHeight - 1) {
                const chunk = this.getChunk(x, y + this.chunkHeight, z)
                if (chunk && !this.chunksToUpdate.has(chunk)) chunks.push(chunk)
            }

            if (mz === 0) {
                const chunk = this.getChunk(x, y, z - this.chunkWidth)
                if (chunk && !this.chunksToUpdate.has(chunk)) chunks.push(chunk)
            }
            if (mz === this.chunkWidth - 1) {
                const chunk = this.getChunk(x, y, z + this.chunkWidth)
                if (chunk && !this.chunksToUpdate.has(chunk)) chunks.push(chunk)
            }

            chunks.map(async chunk => {
                if (!chunk) return null
                this.chunksToUpdate.add(chunk)
            })
        }

        // const start = performance.now()

        if (recomputeTheWholeLight)
            await Promise.all(
                Array.from(this.chunksToUpdate.values()).map(async chunk => {
                    //We shouldn't do this on the detached Grids
                    await this.computeLight(chunk, asap)
                })
            )

        await Promise.all(
            Array.from(this.chunksToUpdate.values()).map(async chunk => {
                await Promise.all([this.computeGeometry(chunk, asap), this.computeCollider(chunk)])
            })
        )
        // if (this.chunksToUpdate.size > 1) console.log('Updated [', this.chunksToUpdate.size, '] chunks.')
        this.chunksToUpdate.clear()

        if (this.chunks.size === 0) {
            await this.erase()
        }
        // console.log('chunk updates', updates)

        // const end = performance.now()
        // console.log('that took', end - start)
    }

    public erase() {
        if (!this.chunks) return
        for (const chunk of this.chunks.values()) {
            chunk.erase()
        }
        //@ts-ignore
        this.chunks = null
    }
}
