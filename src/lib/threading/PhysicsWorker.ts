import RAPIER from '@dimforge/rapier3d-simd'
import {clamp, flat, rotationToIndex, wrapFlat} from '../utils'
import {BLOCK_UNIT_WIDTH_SHRINKAGE, MAX_PLAYER_GRAB_FORCE, SharedBBox, SharedBody, SharedBodySize, SharedJoint, SharedPlayer, SharedPlayerSize, TERRAIN_CHUNK_HEIGHT, TERRAIN_CHUNK_WIDTH} from '../constants'
import {Vector3} from 'three'
import {IS_EXTRA_BUOYANT, IS_FLUID, IS_HEAVY, IS_INSTANCED_GEOMETRY, IS_NON_COLLIDABLE, IS_SLAB} from '../item'

const mainSharedBuffer = new SharedArrayBuffer(Float32Array.BYTES_PER_ELEMENT * 1)
const mainSharedArray = new Float32Array(mainSharedBuffer)
self.postMessage({type: 'init', mainSharedBuffer})

const TICK_RATE = 60
const STEP_TIME = 1 / TICK_RATE


const world = new RAPIER.World({x: 0, y: 0, z: 0})

world.timestep = STEP_TIME

const rigidbodies = new Map<number, {instance: RAPIER.RigidBody; shared: Float32Array | Float64Array}>()
const players = new Map<number, {instance: RAPIER.RigidBody; shared: Float64Array}>()
// const joints = new Map<number, {instance: RAPIER.ImpulseJoint; shared: Float64Array; body1: RAPIER.RigidBody; body2: RAPIER.RigidBody}>()
const blocksViaCollider = new Map<number, Uint32Array>()
const fluidColliders = new Map<number, RAPIER.Collider>()
const lazyLoadedColliders = new Map<number, {instance: RAPIER.Collider; translation: [number, number, number]}>()

self.onmessage = async e => {
    const data: PhysicsWorkerParam & {taskId: number} = e.data

    if (data.task === 'create_voxel_collider') {
        const start = performance.now()

        const blocks = new Uint32Array(data.voxels)
        const isUnit = data.chunkWidth === 1 && data.chunkHeight === 1

        const voxelsSet: number[][] = []
        let indicesSet: number[] = []
        for (let i = 0; i < VOXEL_COLLIDER_TYPE_COUNT; i++) {
            voxelsSet[i] = []
            indicesSet[i] = 0
        }

        let minX = TERRAIN_CHUNK_HEIGHT
        let maxX = 0
        let minY = TERRAIN_CHUNK_HEIGHT
        let maxY = 0
        let minZ = TERRAIN_CHUNK_HEIGHT
        let maxZ = 0

        const maxHeight = Math.min(blocks[blocks!.length - SharedBBox.maxY] + 1, data.chunkHeight)

        for (let y = 0; y < maxHeight; y++)
            for (let z = 0; z < data.chunkWidth; z++)
                for (let x = 0; x < data.chunkWidth; x++) {
                    const block = blocks[flat(x, y, z, data.chunkWidth)]

                    if (block === 0) continue

                    if (minX > x) minX = x
                    if (minY > y) minY = y
                    if (minZ > z) minZ = z
                    if (maxX < x) maxX = x
                    if (maxY < y + 1) maxY = Math.min(y + 1, data.chunkHeight - 1)
                    if (maxZ < z) maxZ = z

                    let material = VoxelMaterial.LIGHT_SOLID
                    let shape = VoxelShape.BLOCK

                    if (block & IS_HEAVY) material = VoxelMaterial.HEAVY_SOLID
                    if (block & IS_NON_COLLIDABLE) material = VoxelMaterial.NON_COLLIDABLE
                    if (block & IS_FLUID) material = VoxelMaterial.FLUID

                    let ox = x
                    let oy = y
                    let oz = z

                    if (block & IS_SLAB) {
                        const rotationIndex = rotationToIndex(block)

                        switch (rotationIndex) {
                            case 0:
                            case 1:
                                shape = VoxelShape.TOP_SLAB
                                oy *= 2
                                if (rotationIndex % 2 !== 0) oy += 1
                                break

                            case 2:
                            case 3:
                                shape = VoxelShape.RIGHT_SLAB
                                ox *= 2
                                if (rotationIndex % 2 !== 0) ox += 1
                                break

                            case 4:
                            case 5:
                                shape = VoxelShape.FRONT_SLAB
                                oz *= 2
                                if (rotationIndex % 2 !== 0) oz += 1
                                break

                            default:
                                break
                        }
                    }

                    const colliderIndex = encodeVoxelCollider(material, shape)
                    const voxels = voxelsSet[colliderIndex]
                    const index = indicesSet[colliderIndex]
                    voxels[index + 0] = ox
                    voxels[index + 1] = oy
                    voxels[index + 2] = oz
                    indicesSet[colliderIndex] += 3
                }

        blocks[blocks.length - SharedBBox.minX] = minX
        blocks[blocks.length - SharedBBox.maxX] = maxX
        blocks[blocks.length - SharedBBox.minY] = minY
        blocks[blocks.length - SharedBBox.maxY] = maxY
        blocks[blocks.length - SharedBBox.minZ] = minZ
        blocks[blocks.length - SharedBBox.maxZ] = maxZ

        const colliderSet = []
        const parent = data.parent ? world.getRigidBody(data.parent) : null
        for (let i = 0; i < voxelsSet.length; i++) {
            let voxels = voxelsSet[i]

            if (voxels.length === 0) {
                colliderSet[i] = null
                continue
            }
            const [material, shape] = decodeVoxelCollider(i)
            // if (voxels.length === 0) continue
            const voxelSize = new RAPIER.Vector3(1, 1, 1)
            switch (shape) {
                case VoxelShape.BLOCK:
                    break
                case VoxelShape.TOP_SLAB:
                    voxelSize.y = 0.5
                    break
                case VoxelShape.RIGHT_SLAB:
                    voxelSize.x = 0.5
                    break
                case VoxelShape.FRONT_SLAB:
                    voxelSize.z = 0.5
                    break
            }

            if (isUnit) 
            switch (shape) {
                case VoxelShape.BLOCK:
                    voxelSize.x -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    voxelSize.y -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    voxelSize.z -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    break
                case VoxelShape.TOP_SLAB:
                    voxelSize.x -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    voxelSize.y -= BLOCK_UNIT_WIDTH_SHRINKAGE/2
                    voxelSize.z -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    break
                case VoxelShape.RIGHT_SLAB:
                    voxelSize.x -= BLOCK_UNIT_WIDTH_SHRINKAGE/2
                    voxelSize.y -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    voxelSize.z -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    break
                case VoxelShape.FRONT_SLAB:
                    voxelSize.x -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    voxelSize.y -= BLOCK_UNIT_WIDTH_SHRINKAGE
                    voxelSize.z -= BLOCK_UNIT_WIDTH_SHRINKAGE/2
                    break

            }

            //@ts-ignore
            const colliderDesc = RAPIER.ColliderDesc.voxels(Int32Array.from(voxels), voxelSize)
            const translation = data.translation

            if (isUnit) {
                translation[0] += BLOCK_UNIT_WIDTH_SHRINKAGE / 2
                translation[1] += BLOCK_UNIT_WIDTH_SHRINKAGE / 2
                translation[2] += BLOCK_UNIT_WIDTH_SHRINKAGE / 2
            }
            colliderDesc.setTranslation(...translation)

            switch (material) {
                case VoxelMaterial.FLUID:
                    colliderDesc.setSensor(true)
                    colliderDesc.setActiveHooks(RAPIER.ActiveHooks.FILTER_INTERSECTION_PAIRS)
                    break

                case VoxelMaterial.HEAVY_SOLID:
                    colliderDesc.setDensity(5)
                    break

                case VoxelMaterial.NON_COLLIDABLE:
                    //TODO
                    break
            }

            let collider: RAPIER.Collider
            if (parent) {
                // if (!parent) {
                //     console.warn('how did this happen?')
                //     self.postMessage({taskId: data.taskId, handle: null})
                //     continue
                // }
                collider = world.createCollider(colliderDesc, parent)
            } else {
                collider = world.createCollider(colliderDesc)
            }

            if (isFluidIndex(i)) {
                fluidColliders.set(collider.handle, collider)
            }

            colliderSet[i] = collider.handle
            blocksViaCollider.set(collider.handle, blocks)
        }

        if (parent) parent.recomputeMassPropertiesFromColliders()

        self.postMessage({taskId: data.taskId, handleSet: colliderSet})
        const end = performance.now()

        timeOutsideLoop += end - start

        return
    }

    if (data.task === 'register_lazy_voxel_collider') {
        const {chunkHeight, chunkWidth} = data

        const cuboidDesc = RAPIER.ColliderDesc.cuboid(chunkWidth, chunkHeight, chunkWidth)

        cuboidDesc.setTranslation(data.translation[0] + chunkWidth / 2, data.translation[1] + chunkHeight, data.translation[2] + chunkWidth / 2)
        cuboidDesc.setSensor(true)

        const collider = world.createCollider(cuboidDesc)

        lazyLoadedColliders.set(collider.handle, {instance: collider, translation: data.translation})

        self.postMessage({taskId: data.taskId, handleSet: [collider.handle]})
        return
    }

    if (data.task === 'free_voxel_collider') {
        for (let i = 0; i < data.handleSet.length; i++) {
            const handle = data.handleSet[i]

            if (handle === undefined || handle === null) continue

            const collider = world.getCollider(handle)

            if (collider && collider.isValid()) {
                world.removeCollider(collider, true)

                blocksViaCollider.delete(handle)
                lazyLoadedColliders.delete(handle)
                fluidColliders.delete(handle)
            }
        }

        self.postMessage({taskId: data.taskId})
        return
    }

    if (data.task === 'create_detachedgrid_rigidbody') {
        const rigidbody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic())
        rigidbody.setTranslation(new RAPIER.Vector3(...data.translation), false)
        rigidbody.setRotation(new RAPIER.Quaternion(...data.rotation), false)
        rigidbody.setLinvel(new RAPIER.Vector3(...data.linvel), false)
        rigidbody.setAngvel(new RAPIER.Vector3(...data.angvel), false)

        // console.warn('remove next fucking line')
        // rigidbody.lockRotations(true, false)

        // 3 for translation, 4 for rotation
        const sharedArray = new SharedArrayBuffer(Float32Array.BYTES_PER_ELEMENT * SharedBodySize)
        const array = new Float32Array(sharedArray)

        array[SharedBody.translationX] = data.translation[0]
        array[SharedBody.translationY] = data.translation[1]
        array[SharedBody.translationZ] = data.translation[2]
        array[SharedBody.rotationX] = data.rotation[0]
        array[SharedBody.rotationY] = data.rotation[1]
        array[SharedBody.rotationZ] = data.rotation[2]
        array[SharedBody.rotationW] = data.rotation[3]

        array[SharedBody.linvelX] = data.linvel[0]
        array[SharedBody.linvelY] = data.linvel[1]
        array[SharedBody.linvelZ] = data.linvel[2]
        array[SharedBody.angvelX] = data.angvel[0]
        array[SharedBody.angvelY] = data.angvel[1]
        array[SharedBody.angvelZ] = data.angvel[2]

        rigidbody.setLinearDamping(0)

        rigidbodies.set(rigidbody.handle, {instance: rigidbody, shared: array})

        self.postMessage({taskId: data.taskId, handle: rigidbody.handle, shared: sharedArray})
    }

    if (data.task === 'create_player_rigidbody') {
        const rigidbody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic())
        rigidbody.setTranslation(new RAPIER.Vector3(...data.translation), false)
        rigidbody.setRotation(new RAPIER.Quaternion(...data.rotation), false)
        rigidbody.setLinvel(new RAPIER.Vector3(...data.linvel), false)

        rigidbody.lockRotations(true, false)

        const sharedArray = new SharedArrayBuffer(Float64Array.BYTES_PER_ELEMENT * SharedPlayerSize)
        const array = new Float64Array(sharedArray)

        array[SharedBody.translationX] = data.translation[0]
        array[SharedBody.translationY] = data.translation[1]
        array[SharedBody.translationZ] = data.translation[2]
        array[SharedBody.rotationX] = data.rotation[0]
        array[SharedBody.rotationY] = data.rotation[1]
        array[SharedBody.rotationZ] = data.rotation[2]
        array[SharedBody.rotationW] = data.rotation[3]
        array[SharedBody.linvelX] = data.linvel[0]
        array[SharedBody.linvelY] = data.linvel[1]
        array[SharedBody.linvelZ] = data.linvel[2]
        array[SharedBody.angvelX] = data.angvel[0]
        array[SharedBody.angvelY] = data.angvel[1]
        array[SharedBody.angvelZ] = data.angvel[2]

        const collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.3), rigidbody)
        collider.setDensity(6)
        collider.setFriction(2)
        collider.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)

        rigidbody.enableCcd(true)
        rigidbody.setLinearDamping(0)

        rigidbodies.set(rigidbody.handle, {instance: rigidbody, shared: array})
        players.set(rigidbody.handle, {instance: rigidbody, shared: array})

        self.postMessage({taskId: data.taskId, handle: rigidbody.handle, shared: sharedArray})
        return
    }

    if (data.task === 'free_rigidbody') {
        const rigidbody = world.getRigidBody(data.handle)
        if (!rigidbody.isValid()) {
            self.postMessage({taskId: data.taskId})
            return
        }
        const numColliders = rigidbody.numColliders()

        for (let i = 0; i < numColliders; i++) {
            const collider = rigidbody.collider(i)
            blocksViaCollider.delete(collider.handle)
        }
        world.removeRigidBody(rigidbody)
        rigidbodies.delete(data.handle)

        self.postMessage({taskId: data.taskId})
        return
    }

    if (data.task === 'apply_impulse') {
        if (!rigidbodies.has(data.rigidbody)) {
            self.postMessage({taskId: data.taskId})
            return
        }
        const {instance, shared} = rigidbodies.get(data.rigidbody)!
        if (data.at) {
            instance.applyImpulseAtPoint(new RAPIER.Vector3(...data.impulse), new RAPIER.Vector3(...data.at), true)
        } else {
            instance.applyImpulse(new RAPIER.Vector3(...data.impulse), true)
        }

        self.postMessage({taskId: data.taskId})
        return
    }

    if (data.task === 'update_gravity') {
        world.gravity = data.gravity
        world.forEachRigidBody(rb => {
            rb.wakeUp()
        })
        self.postMessage({taskId: data.taskId})
        return
    }

    // if (data.task === 'free_joint') {
    //     const joint = joints.get(data.handle)
    //     console.log('ungrabbing')
    //     if (!joint) {
    //         self.postMessage({taskId: data.taskId})
    //         return
    //     }

    //     world.removeImpulseJoint(world.getImpulseJoint(data.handle), true)

    //     joints.delete(data.handle)

    //     self.postMessage({taskId: data.taskId})
    //     return
    // }
}


const enum VoxelMaterial {
    LIGHT_SOLID = 0,
    HEAVY_SOLID = 1,
    NON_COLLIDABLE = 2,
    FLUID = 3,
}

const enum VoxelShape {
    BLOCK = 0,
    TOP_SLAB = 1,
    RIGHT_SLAB = 2,
    FRONT_SLAB = 3,
}

const VOXEL_MATERIAL_COUNT = 4
const VOXEL_SHAPE_COUNT = 4
const VOXEL_SOLID_MATERIAL_COUNT = 3 // Excluding FLUID
const VOXEL_COLLIDER_TYPE_COUNT = VOXEL_SOLID_MATERIAL_COUNT * VOXEL_SHAPE_COUNT + 1 // 13 total
const MAX_PLAYER_SPEED =  6.0 // Maximum desired speed
const PLAYER_FORCE_MULTIPLIER = 12.0 * 3 // Base force strength
const PLAYER_CORRECTION_MULTIPLIER = 1.5 // Extra force when correcting direction

/**
 * Encodes a voxel collider into a single index.
 * Fluids ignore shape (always treated as BLOCK).
 * Index layout: material + shape * VOXEL_MATERIAL_COUNT
 *
 * Total indices: 13 (3 materials × 4 shapes + 1 fluid)
 */
function encodeVoxelCollider(material: VoxelMaterial, shape: VoxelShape): number {
    // Fluids are always shapeless (index 12)
    if (material === VoxelMaterial.FLUID) {
        return VOXEL_SOLID_MATERIAL_COUNT * VOXEL_SHAPE_COUNT
    }

    // Solids: material + shape * material_count
    return material + shape * VOXEL_SOLID_MATERIAL_COUNT
}

/**
 * Decodes an index back into material and shape.
 */
const _decodeVoxelColliderReturnTuple: [material: VoxelMaterial, shape: VoxelShape] = [0, 0]
function decodeVoxelCollider(index: number) {
    const fluidIndex = VOXEL_SOLID_MATERIAL_COUNT * VOXEL_SHAPE_COUNT

    // Check if it's a fluid
    if (index === fluidIndex) {
        _decodeVoxelColliderReturnTuple[0] = VoxelMaterial.FLUID
        _decodeVoxelColliderReturnTuple[1] = VoxelShape.BLOCK
        return _decodeVoxelColliderReturnTuple
    }

    // Decode solid types
    const shape = Math.floor(index / VOXEL_SOLID_MATERIAL_COUNT)
    const material = index % VOXEL_SOLID_MATERIAL_COUNT
    _decodeVoxelColliderReturnTuple[0] = material
    _decodeVoxelColliderReturnTuple[1] = shape
    return _decodeVoxelColliderReturnTuple
}

/**
 * Helper to check if an index represents a fluid
 */
function isFluidIndex(index: number): boolean {
    return index === VOXEL_SOLID_MATERIAL_COUNT * VOXEL_SHAPE_COUNT
}

/**
 * Helper to check if an index represents a solid with shape
 */
function isSolid(index: number): boolean {
    return index < VOXEL_SOLID_MATERIAL_COUNT * VOXEL_SHAPE_COUNT
}

let timeOutsideLoop = 0

function step() {
    const start = performance.now()

    world.step()

    for (const {shared, instance} of players.values()) {
        if (!instance.isValid()) {
            players.delete(instance.handle)
            continue
        }
        const translation = instance.translation()
        const linvel = instance.linvel()

        const userX = shared[SharedPlayer.userMovementX]
        const userY = shared[SharedPlayer.userMovementY]
        const userZ = shared[SharedPlayer.userMovementZ]

        let shouldFrictionBeZero = false
        const feetHit = world.castShape(
            translation, //
            {x: 0, y: 0, z: 0, w: 0},
            {x: 0, y: -1, z: 0},
            new RAPIER.Ball(0.28),
            0,
            1.2,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
            undefined,
            instance.collider(0),
            instance
        )
        const headHit = world.castShape(
            translation, //
            {x: 0, y: 0, z: 0, w: 0},
            {x: 0, y: 1, z: 0},
            new RAPIER.Ball(0.28),
            0,
            1.2,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
            undefined,
            instance.collider(0),
            instance
        )
        const feetHitSensor = world.castShape(
            {x: translation.x, y: translation.y , z: translation.z}, //
            {x: 0, y: 0, z: 0, w: 0},
            {x: 0, y: -1, z: 0},
            new RAPIER.Ball(0.28),
            0,
            0.1,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SOLIDS,
            undefined,
            instance.collider(0),
            instance
        )
        const feetHitParent = feetHit?.collider.parent()
        const feetHitLinvel = feetHitParent?.linvel()
        if (feetHit) {
            if (userY !== 0 && !headHit) {
                instance.setLinvel(new RAPIER.Vector3(linvel.x, feetHitLinvel?.y || 0, linvel.z), true)
                instance.applyImpulse(new RAPIER.Vector3(0, userY, 0), true)
                shouldFrictionBeZero = true
            }
        }
        if (userY !== 0 && feetHitSensor) {
            instance.applyImpulse(new RAPIER.Vector3(0, userY * 0.05, 0), true)
            shouldFrictionBeZero = true
        }
        if (userX !== 0 || userZ !== 0) {
            // Desired velocity based on input
            const targetVelX = (feetHitLinvel?.x || 0) + userX * MAX_PLAYER_SPEED
            const targetVelZ = (feetHitLinvel?.z || 0) + userZ * MAX_PLAYER_SPEED

            // Calculate velocity difference (what we need to achieve)
            const velDiffX = targetVelX - linvel.x
            const velDiffZ = targetVelZ - linvel.z

            // Only apply force if we need to change velocity significantly
            const MIN_VEL_DIFF = 0.1
            let impulseX = 0
            let impulseZ = 0

            if (Math.abs(velDiffX) > MIN_VEL_DIFF) {
                impulseX = velDiffX * PLAYER_FORCE_MULTIPLIER

                // If current velocity is opposite to desired direction, add correction force
                if (Math.sign(targetVelX) !== Math.sign(linvel.x) && Math.sign(targetVelX) !== 0) {
                    impulseX *= PLAYER_CORRECTION_MULTIPLIER
                }
            }

            if (Math.abs(velDiffZ) > MIN_VEL_DIFF) {
                impulseZ = velDiffZ * PLAYER_FORCE_MULTIPLIER

                // If current velocity is opposite to desired direction, add correction force
                if (Math.sign(targetVelZ) !== Math.sign(linvel.z) && Math.sign(targetVelZ) !== 0) {
                    impulseZ *= PLAYER_CORRECTION_MULTIPLIER
                }
            }

            // Apply the impulse if needed
            if (impulseX !== 0 || impulseZ !== 0) {
                const impulse = new RAPIER.Vector3(impulseX * STEP_TIME, 0, impulseZ * STEP_TIME) // Scale by delta time approximation
                instance.applyImpulse(impulse, true)
                shouldFrictionBeZero = true
            }
        }

        raycastPlayerCamera(instance, shared)

        if (shouldFrictionBeZero) {
            instance.collider(0).setFriction(0)
            instance.collider(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
        } else {
            instance.collider(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
            instance.collider(0).setFriction(2)
        }

        const pickupShapecast = world.castShape(
            {x: translation.x, y: translation.y - 0.6, z: translation.z}, //
            {x: 0, y: 0, z: 0, w: 0},
            {x: 0, y: -1, z: 0},
            new RAPIER.Capsule(0.3, 0.3 * 2),
            0,
            0.1,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SENSORS | RAPIER.QueryFilterFlags.EXCLUDE_FIXED,
            undefined,
            instance.collider(0),
            instance,
            collider => {
                const blocks = blocksViaCollider.get(collider.handle)

                return blocks?.length === 7
            }
        )
        if (pickupShapecast) {
            const pickedCollider = pickupShapecast.collider
            const pickedParent = pickedCollider.parent()
            if (pickedParent) {
                shared[SharedPlayer.pickupShapecastFlag] = 1
                shared[SharedPlayer.pickupShapecastRigidbodyHandle] = pickedParent.handle
            } else {
                shared[SharedPlayer.pickupShapecastFlag] = 0
            }
        } else {
            shared[SharedPlayer.pickupShapecastFlag] = 0
        }
    }

    for (const {shared, instance} of rigidbodies.values()) {
        if (!instance.isValid()) {
            rigidbodies.delete(instance.handle)
            continue
        }
        instance.setLinearDamping(0)
        instance.setAngularDamping(0)

        const translation = instance.translation()
        const rotation = instance.rotation()
        const linvel = instance.linvel()
        const angvel = instance.angvel()

        shared[SharedBody.translationX] = translation.x
        shared[SharedBody.translationY] = translation.y
        shared[SharedBody.translationZ] = translation.z
        shared[SharedBody.rotationX] = rotation.x
        shared[SharedBody.rotationY] = rotation.y
        shared[SharedBody.rotationZ] = rotation.z
        shared[SharedBody.rotationW] = rotation.w
        shared[SharedBody.linvelX] = linvel.x
        shared[SharedBody.linvelY] = linvel.y
        shared[SharedBody.linvelZ] = linvel.z
        shared[SharedBody.angvelX] = angvel.x
        shared[SharedBody.angvelY] = angvel.y
        shared[SharedBody.angvelZ] = angvel.z
    }

    // for (const {shared, instance, body1, body2} of joints.values()) {
    //     instance.setAnchor1({
    //         x: shared[SharedJoint.anchor1X],
    //         y: shared[SharedJoint.anchor1Y],
    //         z: shared[SharedJoint.anchor1Z],
    //     })

    //     instance.setAnchor2({
    //         x: shared[SharedJoint.anchor2X],
    //         y: shared[SharedJoint.anchor2Y],
    //         z: shared[SharedJoint.anchor2Z],
    //     })
    // }

    for (const [fluidHandle, fluidCollider] of fluidColliders.entries()) {
        if (!fluidCollider.isValid()) {
            fluidColliders.delete(fluidHandle)
            continue
        }
        world.intersectionPairsWith(fluidCollider, collider => {
            const parent = collider.parent()
            if (!parent || !parent.isValid() || parent.isSleeping()) return

            const fluidBlocks = blocksViaCollider.get(fluidCollider?.handle)

            if (!collider || !fluidBlocks) return

            let dampAmount = 0

            const avg = new Vector3(0, 0, 0)
            if (collider.shape.type === RAPIER.ShapeType.Voxels) {
                const colliderBlocks = blocksViaCollider.get(collider?.handle)
                if (!colliderBlocks) return
                const voxels = (collider.shape as RAPIER.Voxels).data as Int32Array
                const voxelSize = (collider.shape as RAPIER.Voxels).voxelSize
                const vx = voxelSize.x
                const vy = voxelSize.y
                const vz = voxelSize.z
                const point = new Vector3(0, 0, 0)
                const colliderOffset = collider.translation()
                const rotationOffset = parent.rotation()
                const totalCount = voxels.length / 3
                let submergedCount = 0

                for (let i = 0; i < voxels.length; i += 3) {
                    point.x = voxels[i + 0] * vx + 0.5
                    point.y = voxels[i + 1] * vy + 0.5
                    point.z = voxels[i + 2] * vz + 0.5
                    point.applyQuaternion(rotationOffset)
                    point.add(colliderOffset)
                    const blockAbove = fluidBlocks[wrapFlat(Math.floor(point.x + 1), Math.floor(point.y + 1), Math.floor(point.z + 1), TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_HEIGHT)]
                    if (blockAbove === 0) point.y += 0.25
                    const fluidBlock = fluidBlocks[wrapFlat(Math.floor(point.x), Math.floor(point.y), Math.floor(point.z), TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_HEIGHT)]
                    const colliderBlock = colliderBlocks[wrapFlat(voxels[i + 0], voxels[i + 1], voxels[i + 2], TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_HEIGHT)]
                    if (!(fluidBlock & IS_FLUID)) continue

                    let weight = colliderBlock & IS_EXTRA_BUOYANT ? 2.5 : 1.0
                    submergedCount += weight
                    avg.x += (point.x - avg.x) * (weight / submergedCount)
                    avg.y += (point.y - avg.y) * (weight / submergedCount)
                    avg.z += (point.z - avg.z) * (weight / submergedCount)
                }
                if (submergedCount <= 0) return

                // pushToDeferredBuoyancy(parent.handle, {x: 0, y: submergedCount * 0.17 * multiplier, z: 0}, avg)
                parent.applyImpulseAtPoint({x: 0, y: submergedCount * 0.2, z: 0}, avg, false)
                dampAmount = submergedCount / totalCount
            } else {
                if (fluidCollider.containsPoint(parent.worldCom())) {
                    parent.applyImpulse({x: 0, y: 0.3, z: 0}, false)
                    dampAmount = 1
                }
            }
            if (dampAmount > 0) {
                tryToSleep(parent)
                parent.setLinearDamping(2)
                parent.setAngularDamping(4)
            }
        })
    }

    for (const [lazyColliderHandle, {instance: lazyCollider, translation}] of lazyLoadedColliders.entries()) {
        if (!lazyCollider.isValid()) {
            lazyLoadedColliders.delete(lazyColliderHandle)
            continue
        }
        world.intersectionPairsWith(lazyCollider, collider => {
            const parent = collider.parent()
            if (!parent || !parent.isValid()) return

            self.postMessage({type: 'lazy_loaded_collider', translation})
            lazyLoadedColliders.delete(lazyColliderHandle)
        })
    }

    const end = performance.now()

    const stepTime = end - start

    mainSharedArray[0] = stepTime + timeOutsideLoop
    timeOutsideLoop = 0

    setTimeout(step, Math.max(1, 1000 / TICK_RATE - stepTime))
}

function raycastPlayerCamera(instance: RAPIER.RigidBody, shared: Float64Array) {
    const cameraX = shared[SharedPlayer.raycastOriginX],
        cameraY = shared[SharedPlayer.raycastOriginY],
        cameraZ = shared[SharedPlayer.raycastOriginZ]
    const cameraDirX = shared[SharedPlayer.raycastDirX],
        cameraDirY = shared[SharedPlayer.raycastDirY],
        cameraDirZ = shared[SharedPlayer.raycastDirZ]

    const cameraRay = new RAPIER.Ray(new RAPIER.Vector3(cameraX, cameraY, cameraZ), new RAPIER.Vector3(cameraDirX, cameraDirY, cameraDirZ))

    const cameraHit = world.castRayAndGetNormal(
        cameraRay, //
        6,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        instance.collider(0),
        instance,
        undefined
    )

    if (cameraHit) {
        const point = cameraRay.pointAt(cameraHit.timeOfImpact)

        shared[SharedPlayer.raycastHitFlag] = 1
        shared[SharedPlayer.raycastHitPointX] = point.x
        shared[SharedPlayer.raycastHitPointY] = point.y
        shared[SharedPlayer.raycastHitPointZ] = point.z
        shared[SharedPlayer.raycastHitNormalX] = cameraHit.normal.x
        shared[SharedPlayer.raycastHitNormalY] = cameraHit.normal.y
        shared[SharedPlayer.raycastHitNormalZ] = cameraHit.normal.z
        const hitRigidbody = cameraHit.collider.parent()

        if (hitRigidbody) {
            shared[SharedPlayer.raycastHitRigidbdoyFlag] = 1
            shared[SharedPlayer.raycastHitRigidbdoyHandle] = hitRigidbody.handle
        } else {
            shared[SharedPlayer.raycastHitRigidbdoyFlag] = 0
        }
    } else {
        shared[22] = 0
    }
}

function tryToSleep(parent: RAPIER.RigidBody): void {
    const linvel = parent.linvel()
    const angvel = parent.angvel()

    // More accurate velocity magnitude calculation
    const linearSpeed = Math.sqrt(linvel.x * linvel.x + linvel.y * linvel.y + linvel.z * linvel.z)
    const angularSpeed = Math.sqrt(angvel.x * angvel.x + angvel.y * angvel.y + angvel.z * angvel.z)

    // Better sleep threshold based on kinetic energy
    const mass = parent.mass()
    const linearKineticEnergy = 0.5 * mass * linearSpeed * linearSpeed
    const angularKineticEnergy = 0.5 * angularSpeed * angularSpeed // Simplified inertia
    const totalKineticEnergy = linearKineticEnergy + angularKineticEnergy

    if (totalKineticEnergy < 0.005) parent.sleep()
}

step()

interface CreateVoxelCollider {
    task: 'create_voxel_collider'
    parent?: number
    voxels: SharedArrayBuffer
    translation: [number, number, number]
    chunkWidth: number
    chunkHeight: number
}

interface FreeVoxelCollider {
    task: 'free_voxel_collider'
    handleSet: (number | null)[]
}

interface CreateDetachedGridRigidbody {
    task: 'create_detachedgrid_rigidbody'
    translation: [number, number, number]
    rotation: [number, number, number, number]
    linvel: [number, number, number]
    angvel: [number, number, number]
}

interface RegisterLazyVoxelCollider {
    task: 'register_lazy_voxel_collider'
    translation: [number, number, number]
    chunkWidth: number
    chunkHeight: number
}

interface PlayerRigidbody {
    task: 'create_player_rigidbody'
    translation: [number, number, number]
    rotation: [number, number, number, number]
    linvel: [number, number, number]
    angvel: [number, number, number]
}

interface FreeRigidbody {
    task: 'free_rigidbody'
    handle: number
}

interface ApplyImpulse {
    task: 'apply_impulse'
    rigidbody: number
    impulse: [number, number, number]
    at?: [number, number, number]
}

interface UpdateGravity {
    task: 'update_gravity'
    gravity: RAPIER.Vector3
}

// interface CreatePlayerGrabJoint {
//     task: 'create_player_grab_joint'
//     handle: number
// }
interface FreeJoint {
    task: 'free_joint'
    handle: number
}

export type PhysicsWorkerParam = PlayerRigidbody | CreateVoxelCollider | FreeVoxelCollider | UpdateGravity | CreateDetachedGridRigidbody | FreeRigidbody | ApplyImpulse | FreeJoint | RegisterLazyVoxelCollider