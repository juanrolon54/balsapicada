import * as THREE from 'three'
import type {Grid} from './Grid'
import {key} from './utils'
import type {blocksMaterial, waterMaterial} from './shaderMaterial'
import {SharedBBox} from './constants'

type ChunkMesh = THREE.Mesh<THREE.BufferGeometry<THREE.NormalBufferAttributes>, [typeof blocksMaterial, typeof waterMaterial], THREE.Object3DEventMap>

export class Chunk extends THREE.Group {
    public blocks
    public lightMap
    public grid
    public buffer: THREE.BufferGeometry
    public key: string
    public mesh: ChunkMesh | null = null
    public colliderSet: (number | null)[] | null = null

    public readonly lod

    constructor(x: number, y: number, z: number, grid: Grid) {
        super()
        this.key = key(x, y, z)
        this.grid = grid
        this.grid.chunks.set(this.key, this)
        this.grid.add(this)

        this.position.set(x, y, z)
        this.updateMatrix()
        this.updateMatrixWorld(true)
        this.lod = this.grid.lod
        const size = (this.grid.chunkWidth / this.grid.lod) * (this.grid.chunkHeight / this.grid.lod) * (this.grid.chunkWidth / this.grid.lod)

        const blockSize = size + 6
        let lightMapSize = size

        if (grid.chunkHeight === grid.chunkWidth) {
            this.lightMap = null
        } else {
            this.lightMap = this.grid.world.typedArrayPool.getArray(Uint8Array, lightMapSize)
        }
        this.blocks = this.grid.world.typedArrayPool.getArray(Uint32Array, blockSize)

        const minBufferSize = 3 * 2 * 2 * 6
        this.buffer = this.grid.world.bufferGeometryPool.getBuffer(Math.max(size * 3, minBufferSize))

        this.blocks[this.blocks.length - SharedBBox.maxX] = this.grid.chunkWidth - 1
        this.blocks[this.blocks.length - SharedBBox.maxY] = this.grid.chunkHeight - 1
        this.blocks[this.blocks.length - SharedBBox.maxZ] = this.grid.chunkWidth - 1

        this.blocks[this.blocks.length - SharedBBox.minX] = 0
        this.blocks[this.blocks.length - SharedBBox.minY] = 0
        this.blocks[this.blocks.length - SharedBBox.minZ] = 0
    }

    // public debugShapes: THREE.Mesh[] = []

    public async erase() {
        this.grid.world.typedArrayPool.free(this.blocks)
        if (this.lightMap) this.grid.world.typedArrayPool.free(this.lightMap)
        // THREE cleanup
        this.grid.world.bufferGeometryPool.free(this.buffer)
        this.mesh = null
        this.clear()
        this.grid.remove(this)
        //@ts-ignore
        this.buffer = null
        //@ts-ignore
        this.blocks = null
        //@ts-ignore
        this.lightMap = null
        //@ts-ignore
        this.boundingBox = null

        this.grid.chunks.delete(this.key)
        //@ts-ignore
        this.key = null
        this.grid.chunksToUpdate.delete(this)

        // for (const shape of this.debugShapes) {
        //     this.grid.world.scene.remove(shape)
        // }
        // //@ts-ignore
        // this.debugShapes = null

        if (this.colliderSet)
            await this.grid.world.physics.run({
                task: 'free_voxel_collider',
                handleSet: this.colliderSet,
            })

        //@ts-ignore
        this.grid = null
    }
}
