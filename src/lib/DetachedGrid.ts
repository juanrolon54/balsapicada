import {MIN_LIGHT_LEVEL, SharedBBox, SharedBody, TERRAIN_CHUNK_HEIGHT, TERRAIN_CHUNK_WIDTH} from './constants'
import {Chunk} from './Chunk'
import {Grid} from './Grid'
import type {BoundarySet} from './detached'
import {decode3, encode3, stripRotation} from './utils'
import * as THREE from 'three'
import {blocksMaterial, createNewBlocksMaterial, waterMaterial} from './shaderMaterial'
import {lerp} from 'three/src/math/MathUtils.js'
import {IS_FLUID} from './item'
import {Player} from './Player'

const pointVector = new THREE.Vector3()

const chunkPosition = new THREE.Vector3()
const rotatedVector = new THREE.Vector3()
const neighborChunkVector = new THREE.Vector3()
const updatedSize = new THREE.Vector3()
const updatedSizeOffset = new THREE.Vector3()
const singlePointArray = [new THREE.Vector3()]
const pointsArray: THREE.Vector3[] = Array.from({length: TERRAIN_CHUNK_WIDTH * TERRAIN_CHUNK_WIDTH * TERRAIN_CHUNK_WIDTH}).map((_, i) => new THREE.Vector3())
const dynamicPointsArray: THREE.Vector3[] = []

const CHUNK_LIGHT_PROBE_OFFSETS = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
]

function getClosestNeighborCornerIndex(ox: number, oy: number, oz: number, cornerIndex: number): number {
    const corner = CHUNK_LIGHT_PROBE_OFFSETS[cornerIndex]
    const x = ox !== 0 ? 1 - corner[0] : corner[0]
    const y = oy !== 0 ? 1 - corner[1] : corner[1]
    const z = oz !== 0 ? 1 - corner[2] : corner[2]

    // Convert coordinates back to index using the ordering pattern
    // Index = x + y*2 + z*4
    return x + y * 2 + z * 4
}

export class DetachedGrid extends Grid {
    public declare rigidbodyHandle: number
    public declare sharedPhysics: Float32Array<SharedArrayBuffer>

    constructor(grid: Grid, isUnit = false) {
        if (isUnit) {
            super(1, 1, grid.world)
        } else {
            super(TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_WIDTH, grid.world)
        }
        this.position.copy(grid.position)
        this.quaternion.copy(grid.quaternion)
    }

    private preloadedPhysics: number[] | null = null
    public copyVelocities(other: {sharedPhysics: Float32Array | Float64Array}) {
        if (!this.preloadedPhysics) this.preloadedPhysics = []
        this.preloadedPhysics[SharedBody.linvelX] = other.sharedPhysics[SharedBody.linvelX]
        this.preloadedPhysics[SharedBody.linvelY] = other.sharedPhysics[SharedBody.linvelY]
        this.preloadedPhysics[SharedBody.linvelZ] = other.sharedPhysics[SharedBody.linvelZ]
        this.preloadedPhysics[SharedBody.angvelX] = other.sharedPhysics[SharedBody.angvelX]
        this.preloadedPhysics[SharedBody.angvelY] = other.sharedPhysics[SharedBody.angvelY]
        this.preloadedPhysics[SharedBody.angvelZ] = other.sharedPhysics[SharedBody.angvelZ]
    }

    public static async fromUnit(unit: DetachedGrid) {
        const chunk = unit.chunks.values().toArray()[0]
        const block = chunk.blocks[0]
        const position = chunk.position.toArray()

        const instance = new DetachedGrid(unit, false)
        instance.setBlock(position[0], position[1], position[2], block)
        instance.copyVelocities(unit)

        return [
            instance,
            async () => {
                unit.erase()
                await instance.attachToNewRigidbody()
                return instance
            },
        ] as const
    }

    public unitItemCount = 1

    public isUnit() {
        return this.chunkWidth === 1 && this.chunkHeight === 1
    }

    public getUnitBlock() {
        const chunk = this.chunks.values().toArray()[0]
        const block = chunk.blocks[0]
        return stripRotation(block)
    }

    static async fromBoundarySet(boundary: BoundarySet, parent: Grid) {
        const isUnit = boundary.set.size === 1
        const instance = new DetachedGrid(parent, isUnit)
        const [ox, oy, oz] = boundary.origin

        for (const encodedPosition of boundary.set) {
            const [lx, ly, lz] = decode3(encodedPosition)

            const x = lx + ox,
                y = ly + oy,
                z = lz + oz

            const block = parent.getBlock(x, y, z)!
            instance.setBlock(x, y, z, block)
            parent.setBlock(x, y, z, 0)
        }

        instance.sampleAllLightLevels()
        if (parent instanceof DetachedGrid) {
            instance.copyVelocities(parent)
        }

        await Promise.all(instance.chunks.values().map(chunk => instance.computeGeometry(chunk)))

        return async () => {
            await instance.attachToNewRigidbody()
            return instance
        }
    }

    public static async makeUnit(position: THREE.Vector3Tuple, parent: Grid, block: number, player?: Player) {
        const instance = new DetachedGrid(parent, true)
        const [x, y, z] = position

        // const block = parent.getBlock(x, y, z)!
        instance.setBlock(x, y, z, block)
        // parent.setBlock(x, y, z, 0)

        instance.sampleAllLightLevels()

        await Promise.all(instance.chunks.values().map(chunk => instance.computeGeometry(chunk)))

        if (player) {
            instance.copyVelocities(player)
        } else if (parent instanceof DetachedGrid) {
            instance.copyVelocities(parent)
        }

        return [
            instance,
            async () => {
                if (!instance.rigidbodyHandle) {
                    await instance.attachToNewRigidbody()
                }
                return instance
            },
        ] as const
    }

    public async attachToNewRigidbody(): Promise<void> {
        const linvel = [0, 0, 0] as THREE.Vector3Tuple
        const angvel = [0, 0, 0] as THREE.Vector3Tuple
        if (this.preloadedPhysics) {
            linvel[0] = this.preloadedPhysics[SharedBody.linvelX]
            linvel[1] = this.preloadedPhysics[SharedBody.linvelY]
            linvel[2] = this.preloadedPhysics[SharedBody.linvelZ]
            angvel[0] = this.preloadedPhysics[SharedBody.angvelX]
            angvel[1] = this.preloadedPhysics[SharedBody.angvelY]
            angvel[2] = this.preloadedPhysics[SharedBody.angvelZ]
        }

        // for (const chunk of chunksToLoad) instance.computeCollider(chunk)
        const {handle, shared} = await this.world.physics.run({
            task: 'create_detachedgrid_rigidbody',
            translation: this.getWorldPosition(new THREE.Vector3()).toArray(),
            rotation: this.getWorldQuaternion(new THREE.Quaternion()).toArray(),
            linvel,
            angvel,
        })

        this.rigidbodyHandle = handle!
        this.sharedPhysics = new Float32Array(shared!)

        await Promise.all(this.chunks.values().map(chunk => this.computeCollider(chunk)))

        this.world.detachedGrids.set(this.id, this)
        this.world.physics.detachedGrids.set(handle!, this)
    }

    private lastCheckedChunkIndex = 0

    public sampleLightLevels() {
        if (this.chunks.size === 0) {
            console.warn('tried to sample light at empty detached grid!')
            return
        }

        let index = 0
        let selectedChunk: Chunk | null = null

        // Efficient round-robin iteration without allocating an array
        for (const chunk of this.chunks.values()) {
            if (index === this.lastCheckedChunkIndex) {
                selectedChunk = chunk
                break
            }
            index++
        }

        // If we didn’t find the chunk (e.g. index out of bounds), fallback to first
        if (!selectedChunk) {
            this.lastCheckedChunkIndex = 0
            const iter = this.chunks.values().next()
            if (iter.done) return
            selectedChunk = iter.value
        }

        // Advance for next frame
        this.lastCheckedChunkIndex = (this.lastCheckedChunkIndex + 1) % this.chunks.size

        const chunk = selectedChunk

        this.sampleLightLevelAt(chunk)
    }

    public sampleAllLightLevels() {
        for (const chunk of this.chunks.values()) {
            this.sampleLightLevelAt(chunk)
        }
    }

    private sampleLightLevelAt(chunk: Chunk) {
        chunk.getWorldPosition(chunkPosition)

        let neverMeshedChunk = false
        if (!chunk.mesh) {
            chunk.mesh = new THREE.Mesh(undefined, [blocksMaterial, waterMaterial])
            neverMeshedChunk = true
        }
        if (chunk.mesh.material[0] === blocksMaterial) {
            chunk.mesh.material[0] = createNewBlocksMaterial()
        }

        //@ts-ignore
        const material = chunk.mesh.material[0]
        const uniforms = material.uniforms

        if (uniforms.uUseTrilinear === blocksMaterial.uniforms.uUseTrilinear) {
            uniforms.uUseTrilinear = {value: 1.0}
        } else {
            uniforms.uUseTrilinear.value = 1.0
        }

        if (uniforms.uCubeLightLevels === blocksMaterial.uniforms.uCubeLightLevels) {
            uniforms.uCubeLightLevels = {value: []}
        }

        if (uniforms.uCubeSize === blocksMaterial.uniforms.uCubeSize) {
            uniforms.uCubeSize = {value: new THREE.Vector3()}
        }
        if (uniforms.uCubeSizeOffset === blocksMaterial.uniforms.uCubeSizeOffset) {
            uniforms.uCubeSizeOffset = {value: new THREE.Vector3()}
        }

        const bb = this.getChunkBoundingBox(chunk)

        bb.getSize(updatedSize)
        updatedSize.addScalar(1)
        uniforms.uCubeSize.value.copy(updatedSize)

        updatedSizeOffset.copy(bb.min)
        uniforms.uCubeSizeOffset.value.copy(updatedSizeOffset)

        const lightUniform = uniforms.uCubeLightLevels.value

        if (neverMeshedChunk) {
            // TODO:
            // The ideal (and pretty cool) way to do this, would be
            // go to the "detached(...)" algorithm, and while we find
            // the bottom of the world, we could also randomly probe
            // the air (whenever we find it), and store the max and mins of
            // that light probed. That way is guaranteed we are contiguosly
            // checking the bounds of our objects, without this AABB shit.

            const light = this.world.mainPlayer?.lightLevelUniform.value || 0

            for (let i = 0; i < CHUNK_LIGHT_PROBE_OFFSETS.length; i++) {
                lightUniform[i] = light * 255
            }
            return
        }
        const bbPad = 0.26

        for (let i = 0; i < CHUNK_LIGHT_PROBE_OFFSETS.length; i++) {
            const offset = CHUNK_LIGHT_PROBE_OFFSETS[i]

            const ox = offset[0],
                oy = offset[1],
                oz = offset[2]

            // let sum = 0
            // let cnt = 0
            // for (let i = 0; i < 3; i++) {
            //     neighborChunkVector.copy(chunk.position)
            //     neighborChunkVector.setComponent(i, neighborChunkVector.getComponent(i) + (offset[i] > 0 ? 1 : -1) * this.chunkWidth)
            //     let neighborChunk = this.getChunk(neighborChunkVector.x, neighborChunkVector.y, neighborChunkVector.z)
            //     if (!neighborChunk || !neighborChunk.mesh || !neighborChunk.mesh.material?.[0]?.uniforms?.uCubeLightLevels?.value) continue
            //     const neighborLightUniform = neighborChunk.mesh.material?.[0]?.uniforms?.uCubeLightLevels?.value
            //     neighborChunkVector.set(0, 0, 0)
            //     neighborChunkVector.setComponent(i, offset[i] > 0 ? 1 : -1)
            //     const closestCornerIndex = getClosestNeighborCornerIndex(neighborChunkVector.x, neighborChunkVector.y, neighborChunkVector.z, i)
            //     sum += neighborLightUniform[closestCornerIndex]
            //     cnt++
            // }

            // let neighborLight = Math.floor(sum / cnt)

            rotatedVector.set(
                ox > 0 ? bb.max.x + bbPad : bb.min.x - bbPad, //
                oy > 0 ? bb.max.y + bbPad : bb.min.y - bbPad,
                oz > 0 ? bb.max.z + bbPad : bb.min.z - bbPad
            )
            rotatedVector.addScalar(0.5)

            rotatedVector.applyQuaternion(this.quaternion)
            rotatedVector.add(chunkPosition)

            rotatedVector.floor()
            const terrainBlock = this.world.grid.getBlock(rotatedVector.x, rotatedVector.y, rotatedVector.z)

            // chunk.debugShapes[i].position.copy(rotatedVector)

            if (terrainBlock !== 0 && !(terrainBlock! & IS_FLUID)) {
                lightUniform[i] = null
                continue
            }
            const light = this.world.grid.getLightLevel(rotatedVector.x, rotatedVector.y, rotatedVector.z)

            if (light !== null) {
                // lightUniform[i] =  light
                lightUniform[i] = lerp(lightUniform[i] || 0, light, 0.8)
            }
        }

        let sum = 0
        let cnt = 0
        for (let i = 0; i < lightUniform.length; i++) {
            if (lightUniform[i] === null) continue
            sum += lightUniform[i]
            cnt++
        }
        const avg = Math.max(sum / Math.max(1, cnt), MIN_LIGHT_LEVEL)
        for (let i = 0; i < lightUniform.length; i++) {
            if (lightUniform[i] === null) lightUniform[i] = avg
        }
    }

    private chunkBoundingBox = new THREE.Box3()
    private getChunkBoundingBox(chunk: Chunk) {
        const maxX = chunk.blocks[chunk.blocks.length - SharedBBox.maxX]
        const maxY = chunk.blocks[chunk.blocks.length - SharedBBox.maxY]
        const maxZ = chunk.blocks[chunk.blocks.length - SharedBBox.maxZ]
        const minX = chunk.blocks[chunk.blocks.length - SharedBBox.minX]
        const minY = chunk.blocks[chunk.blocks.length - SharedBBox.minY]
        const minZ = chunk.blocks[chunk.blocks.length - SharedBBox.minZ]

        this.chunkBoundingBox.max.x = maxX
        this.chunkBoundingBox.max.y = maxY
        this.chunkBoundingBox.max.z = maxZ
        this.chunkBoundingBox.min.x = minX
        this.chunkBoundingBox.min.y = minY
        this.chunkBoundingBox.min.z = minZ

        return this.chunkBoundingBox
    }

    // /**
    //  * VERY EXPENSIVE! Don't use it unless for debugging
    //  */
    // public computeBoundingBox(chunk: Chunk) {
    //     console.warn("this shit is expensive don't use it!")
    //     let i = 0
    //     dynamicPointsArray.length = 0
    //     for (let y = 0; y < this.chunkHeight; y++)
    //         for (let z = 0; z < this.chunkWidth; z++)
    //             for (let x = 0; x < this.chunkWidth; x++) {
    //                 const block = chunk.blocks[flat(x, y, z, this.chunkWidth)]
    //                 if (block !== 0) {
    //                     dynamicPointsArray[i] = pointsArray[i].set(x, y, z)
    //                     i++
    //                 }
    //             }
    //     this.chunkBoundingBox.setFromPoints(dynamicPointsArray)
    //     return this.chunkBoundingBox
    // }

    public override async erase() {
        if (this.chunks) {
            for (const chunk of this.chunks.values()) {
                chunk.colliderSet = null
                chunk.erase()
            }
        }
        //@ts-ignore
        this.chunks = null
        this.world.detachedGrids.delete(this.id)
        this.world.scene.remove(this)

        // if (this.rigidbodyHandle) {
        this.world.physics.detachedGrids.delete(this.rigidbodyHandle)
        await this.world.physics.run({
            task: 'free_rigidbody',
            handle: this.rigidbodyHandle,
        })
        //@ts-ignore
        this.sharedPhysics = null
        // }
    }
}
