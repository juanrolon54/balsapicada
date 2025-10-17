import * as THREE from 'three'
import type {World} from './World'
import {GLTFLoader} from 'three/examples/jsm/Addons.js'
import {blockRotationToQuaternion, extractRotationFlags, normalToRotationFlags, patchUserMaterial, quaternionToBlockRotationFlags} from './utils'
import {blocksMaterial} from './shaderMaterial'
import {lerp} from 'three/src/math/MathUtils.js'
import {detached} from './detached'
import {DetachedGrid} from './DetachedGrid'
import {Grid} from './Grid'
import {workerPool} from './threading/WorkerPool'
import {BLOCK_UNIT_WIDTH_SHRINKAGE, MIN_LIGHT_LEVEL, SharedBody, SharedPlayer} from './constants'
import {Inventory} from './Inventory'
import {Block, IS_FLUID, IS_NON_COLLIDABLE, IS_PLACEABLE, IS_SLAB} from './item'

// import {getGlobalSkyLightStrength} from './shaderMaterial'

function lerpAnimation(animation: THREE.AnimationAction, target: number, speed: number) {
    const currentWeight = animation.getEffectiveWeight()
    const newWeight = currentWeight + (target - currentWeight) * speed
    animation.setEffectiveWeight(newWeight).play()
}

const PLAYER_MODEL = await new GLTFLoader().loadAsync('/player_model.gltf')
const CAMERA_HOLDER_OFFSET = new THREE.Vector3(0, 0.25, 0)

export class Player extends THREE.Object3D {
    public world: World
    public declare rigidbodyHandle: number
    public declare sharedPhysics: Float64Array<SharedArrayBuffer>
    private cameraHolder: THREE.Group
    private model: THREE.Object3D<THREE.Object3DEventMap>
    private modelHead: THREE.Object3D<THREE.Object3DEventMap>
    private animationMixer: THREE.AnimationMixer
    private animationActions: Record<string, THREE.AnimationAction>
    public lightLevelUniform = {value: 1}
    public inventory = new Inventory(8, 4)
    public selectedSlot = 0
    public showingInventory = false
    public selectedInventorySlotLimit = 7

    constructor(name: string, camera: THREE.PerspectiveCamera | null = null, world: World) {
        super()
        this.world = world
        this.name = name
        this.world.players.set(name, this)

        const model = PLAYER_MODEL.scene.clone()
        this.model = model

        this.animationMixer = new THREE.AnimationMixer(this.model)

        model.position.set(0, -1, 0)

        this.add(model)
        model.traverse(obj => {
            if ((obj as THREE.Mesh).isMesh) {
                const mesh = obj as THREE.Mesh
                const material = mesh.material

                if (Array.isArray(material)) {
                    mesh.material = material.map(material => patchUserMaterial(material, this.lightLevelUniform))
                } else {
                    mesh.material = patchUserMaterial(material, this.lightLevelUniform)
                }
                mesh.castShadow = this.world.renderer.shadowMap.enabled
                mesh.receiveShadow = this.world.renderer.shadowMap.enabled
            }

            if (obj.name.toLowerCase().includes('layer')) {
                obj.visible = false
            }
        })

        const newAnimations: Record<string, THREE.AnimationAction> = {}
        for (const clip of PLAYER_MODEL.animations) {
            const action = this.animationMixer.clipAction(clip)

            newAnimations[clip.name] = action
        }
        this.animationActions = newAnimations

        const head = this.model.getObjectByName('Head')!
        this.modelHead = head
        this.cameraHolder = new THREE.Group()

        this.cameraHolder.position.copy(CAMERA_HOLDER_OFFSET)

        if (camera) {
            this.cameraHolder.add(camera)
            this.cameraHolder.rotateY(Math.PI)
        }
        this.modelHead.add(this.cameraHolder)

        const headMesh = this.modelHead.getObjectByName('Head_1')! as THREE.Mesh<any, any, any>

        headMesh.material.side = THREE.FrontSide
        this.world.scene.add(this)

        this.position.set(0, 78, 0)
        // this.position.set(148, 78, -344)
        // this.position.set(148, 120, -344) // air

        // this.position.set(136, 56, -396) // cave
        // this.position.set(44, 128, -64)
        // this.position.set(0, 50, 0)
        // this.position.set(32, 64, -347) // water

        const pointLight = new THREE.PointLight(0xffde21, 0, 16)
        this.pointLight = pointLight

        // this.modelHead.add(pointLight)
        this.world.scene.add(pointLight)
        this.world.pointLights.push(pointLight)
        // this.cameraHolder.add(spotLight.target)
        // spotLight.target.position.set(0, 0.5, 1)

        this.world.physics
            .run({
                task: 'create_player_rigidbody',
                translation: this.position.toArray(),
                rotation: this.quaternion.toArray(),
                linvel: [0, 0, 0],
                angvel: [0, 0, 0],
            })
            .then(data => {
                this.rigidbodyHandle = data.handle!
                this.sharedPhysics = new Float64Array(data.shared!)
            })

        const box = new THREE.BoxGeometry(1.008, 1.008, 1.008)
        const edges = new THREE.EdgesGeometry(box)

        this.selector = new THREE.LineSegments(
            edges,
            new THREE.LineBasicMaterial({
                color: 0x000000,
                linewidth: 2,
            })
        )
        this.world.scene.add(this.selector)
        this.selector.visible = false

        this.rightArmWrapper = this.model.getObjectByName('Right_Arm_Wrapper')
        this.leftArmWrapper = this.model.getObjectByName('Left_Arm_Wrapper')
    }

    private selector
    public pointLight
    private selectedBlock = 0
    private placingPosition = new THREE.Vector3()
    private breakingPosition = new THREE.Vector3()
    private selectedGrid: null | Grid = null
    private selectionNormal = new THREE.Vector3()

    public getRaycastHitpoint() {
        const hitpoint = new THREE.Vector3(this.sharedPhysics[SharedPlayer.raycastHitPointX], this.sharedPhysics[SharedPlayer.raycastHitPointY], this.sharedPhysics[SharedPlayer.raycastHitPointZ])
        const hitnormal = new THREE.Vector3(this.sharedPhysics[SharedPlayer.raycastHitNormalX], this.sharedPhysics[SharedPlayer.raycastHitNormalY], this.sharedPhysics[SharedPlayer.raycastHitNormalZ])
        return [hitpoint, hitnormal] as [hitpoint: THREE.Vector3, hitnormal: THREE.Vector3]
    }

    private rightArmWrapper
    private leftArmWrapper

    public update(dT: number) {
        if (this.rigidbodyHandle !== undefined) {
            const position = new THREE.Vector3(this.sharedPhysics[SharedBody.translationX], this.sharedPhysics[SharedBody.translationY], this.sharedPhysics[SharedBody.translationZ])
            const quaternion = new THREE.Quaternion(this.sharedPhysics[SharedBody.rotationX], this.sharedPhysics[SharedBody.rotationY], this.sharedPhysics[SharedBody.rotationZ], this.sharedPhysics[SharedBody.rotationW])
            this.position.lerp(position, 0.8)
            this.quaternion.slerp(quaternion, 0.8)

            const cameraHolderTranlsation = new THREE.Vector3()
            this.cameraHolder.getWorldPosition(cameraHolderTranlsation)
            this.sharedPhysics[SharedPlayer.raycastOriginX] = cameraHolderTranlsation.x
            this.sharedPhysics[SharedPlayer.raycastOriginY] = cameraHolderTranlsation.y
            this.sharedPhysics[SharedPlayer.raycastOriginZ] = cameraHolderTranlsation.z

            const cameraHolderQuaternion = new THREE.Quaternion()
            this.cameraHolder.getWorldQuaternion(cameraHolderQuaternion)
            const cameraHolderDirection = new THREE.Vector3(0, 0, 1)
            cameraHolderDirection.applyQuaternion(cameraHolderQuaternion)

            this.sharedPhysics[SharedPlayer.raycastDirX] = cameraHolderDirection.x
            this.sharedPhysics[SharedPlayer.raycastDirY] = cameraHolderDirection.y
            this.sharedPhysics[SharedPlayer.raycastDirZ] = cameraHolderDirection.z

            if (this.canChangeTheWorld && this.sharedPhysics[SharedPlayer.raycastHitFlag]) {
                const [hitpoint, hitnormal] = this.getRaycastHitpoint()

                if (this.sharedPhysics[SharedPlayer.raycastHitRigidbdoyFlag]) {
                    const grid = this.world.physics.detachedGrids.get(this.sharedPhysics[SharedPlayer.raycastHitRigidbdoyHandle])

                    this.selectedGrid = grid ?? null
                } else {
                    this.selectedGrid = this.world.grid
                }
                let initialParent = this.selector.parent

                if (this.selectedGrid instanceof DetachedGrid) {
                    this.selectedGrid.worldToLocal(hitpoint)
                    hitnormal.applyQuaternion(this.selectedGrid.quaternion.clone().invert())

                    this.selector.parent = this.selectedGrid
                    // this.selector.quaternion.copy(this.selectedDetachedGrid.quaternion)
                } else {
                    this.selector.parent = null
                    // this.selector.quaternion.copy(this.world.grid.quaternion)
                }

                this.selectionNormal.copy(hitnormal)

                this.breakingPosition.copy(hitpoint)
                this.placingPosition.copy(hitpoint)

                this.breakingPosition.sub(hitnormal.clone().multiplyScalar(1 / 4)).floor()
                this.placingPosition.add(hitnormal.clone().multiplyScalar(1 / 4)).floor()

                let changedParents = initialParent !== this.selector.parent

                const selectorPosition = this.breakingPosition.clone().addScalar(0.5)

                // if (this.selectedDetachedGrid) {
                //     this.selectedDetachedGrid.worldToLocal(selectorPosition)
                // }

                let lerpSpeed = 0.5

                if (this.selector.visible && !changedParents) {
                    this.selector.position.lerp(selectorPosition, lerpSpeed)
                } else {
                    this.selector.position.copy(selectorPosition)
                }
                this.selector.visible = true

                if (this.selectedGrid) {
                    const block = this.selectedGrid.getBlock(this.breakingPosition.x, this.breakingPosition.y, this.breakingPosition.z)
                    if (block) this.selectedBlock = block
                } else {
                    this.selectedBlock = 0
                }

                if (this.selectedBlock & IS_SLAB) {
                    const offset = new THREE.Vector3(0, -0.125, 0)
                    this.selector.scale.y = 0.5
                    this.selector.quaternion.identity()
                    const quaternion = blockRotationToQuaternion(this.selectedBlock)
                    this.selector.quaternion.multiply(quaternion)
                    offset.applyQuaternion(quaternion)
                    this.selector.position.add(offset)
                } else {
                    this.selector.quaternion.identity()
                    this.selector.scale.y = 1
                }

                this.onCursorChange({
                    type: 'something',
                })
            } else {
                this.selector.visible = false
                this.onCursorChange({
                    type: 'nothing',
                })
            }

            const globalQuaternion = new THREE.Quaternion()
            this.modelHead.getWorldQuaternion(globalQuaternion)
            const lever = new THREE.Vector3(0, 1, -2).applyQuaternion(globalQuaternion)

            this.pointLight.position.copy(this.cameraHolder.position.clone().add(this.position).add(lever))
        }

        if (this.selector.visible) {
            this.selector.visible = !this.showingInventory
        }

        // if (this.sharedPhysics && this.sharedJoint) {
        //     const rigidbodyPosition = new THREE.Vector3(this.sharedPhysics[SharedBody.translationX], this.sharedPhysics[SharedBody.translationY], this.sharedPhysics[SharedBody.translationZ])
        //     const raycastOrigin = new THREE.Vector3(this.sharedPhysics[SharedPlayer.raycastOriginX], this.sharedPhysics[SharedPlayer.raycastOriginY], this.sharedPhysics[SharedPlayer.raycastOriginZ])

        //     const raycastAndRigidbodyOffset = raycastOrigin.clone().sub(rigidbodyPosition)

        //     // Get current camera rotation
        //     const currentCameraQuaternion = new THREE.Quaternion()
        //     this.cameraHolder.getWorldQuaternion(currentCameraQuaternion)

        //     // Calculate the delta rotation from initial to current
        //     const deltaRotation = currentCameraQuaternion.clone().multiply(this.initialGrabAnchorCameraRotation.clone().invert())

        //     this.initialGrabAnchor.sub(raycastAndRigidbodyOffset)
        //     this.initialGrabAnchor.setLength(lerp(this.initialGrabAnchor.length(), 2, 0.1))
        //     this.initialGrabAnchor.add(raycastAndRigidbodyOffset)
        //     // Apply delta rotation to original anchor
        //     const relativeAnchor = this.initialGrabAnchor.clone().sub(raycastAndRigidbodyOffset)

        //     relativeAnchor.applyQuaternion(deltaRotation)
        //     // relativeAnchor.setLength(lerp(relativeAnchor.length(), 2, 0.1))
        //     const newPlayerAnchor = relativeAnchor.add(raycastAndRigidbodyOffset)
        //     // const currentPlayerAnchor = new THREE.Vector3(this.sharedJoint[SharedJoint.anchor1X], this.sharedJoint[SharedJoint.anchor1Y], this.sharedJoint[SharedJoint.anchor1Z])
        //     // currentPlayerAnchor.lerp(newPlayerAnchor, 0.1)
        //     this.sharedJoint[SharedJoint.anchor1X] = newPlayerAnchor.x
        //     this.sharedJoint[SharedJoint.anchor1Y] = newPlayerAnchor.y
        //     this.sharedJoint[SharedJoint.anchor1Z] = newPlayerAnchor.z

        //     const currentGrabbedAnchor = new THREE.Vector3(this.sharedJoint[SharedJoint.anchor2X], this.sharedJoint[SharedJoint.anchor2Y], this.sharedJoint[SharedJoint.anchor2Z])
        // }

        const light = this.world.grid.getLightLevel(this.position.x, this.position.y, this.position.z)

        if (light !== null) {
            this.lightLevelUniform.value = lerp(this.lightLevelUniform.value, Math.max((MIN_LIGHT_LEVEL * 0.25) / 255.0, (light / 255) * blocksMaterial.uniforms.uSkyLightStrength.value), 0.5)
        }

        if (this.rigidbodyHandle !== undefined) {
            // console.log() // x:0, y:0
            // console.log(this.cameraHolder.quaternion)
            const newCameraEuler = new THREE.Euler(0, Math.PI, this.intendedPlayerMovement.x * 0.04)

            const newQuaternion = new THREE.Quaternion().setFromEuler(newCameraEuler)
            this.cameraHolder.quaternion.slerp(newQuaternion, 0.1)
            const newCameraPosition = new THREE.Vector3(0, this.intendedPlayerMovement.length() * Math.sin(performance.now() * 0.02) * 0.08, 0).add(CAMERA_HOLDER_OFFSET)
            this.cameraHolder.position.lerp(newCameraPosition, 0.1)
        }

        const globalCameraPosition = new THREE.Vector3()
        this.cameraHolder.getWorldPosition(globalCameraPosition)

        const blockAtCameraAbove = this.world.grid.getBlock(Math.floor(globalCameraPosition.x), Math.floor(globalCameraPosition.y) + 1, Math.floor(globalCameraPosition.z))
        if (blockAtCameraAbove === 0) globalCameraPosition.y += 0.5
        const blockAtCamera = this.world.grid.getBlock(Math.floor(globalCameraPosition.x), Math.floor(globalCameraPosition.y), Math.floor(globalCameraPosition.z))

        this.world.underwaterPass.setUnderwater(blockAtCamera === Block.WATER)

        const euler = new THREE.Euler().setFromQuaternion(this.intendedPlayerRotation, 'YXZ')
        this.model.rotation.y = euler.y
        this.modelHead.rotation.x = euler.x

        this.animationMixer.update(dT)
        if (this.intendedPlayerMovement.length() > 0) {
            lerpAnimation(this.animationActions.sprint, 1, 0.5)
            lerpAnimation(this.animationActions.idle, 0, 0.5)
        } else {
            lerpAnimation(this.animationActions.sprint, 0, 0.5)
            lerpAnimation(this.animationActions.idle, 1, 0.5)
        }

        const rightArmWrapper = this.rightArmWrapper
        const leftArmWrapper = this.leftArmWrapper
        // Convert quaternion to THREE.Euler angles

        if (rightArmWrapper && leftArmWrapper) {
            const euler = new THREE.Euler().setFromQuaternion(this.modelHead.quaternion)

            const limitedX = euler.x + 0.3

            const newEuler = new THREE.Euler(limitedX, euler.y, euler.z)

            // Convert the new THREE.Euler angles back to a quaternion
            const targetRotation = new THREE.Quaternion().setFromEuler(newEuler)

            // if (this.dragJoint) {
            //     this.animactions.grab.setLoop(THREE.LoopOnce, 1)
            //     this.animactions.grab.clampWhenFinished = true
            //     lerpAnimation(this.animactions.grab, 10, 0.05)
            // } else {
            //     lerpAnimation(this.animactions.grab, 0, 0.5)
            // }

            // if (this.dragJoint || this.animactions.punch.isRunning()) {
            if (this.animationActions.punch.isRunning()) {
                rightArmWrapper?.quaternion?.slerp(targetRotation, 0.4)
            }
            // if (this.dragJoint) {
            //     leftArmWrapper?.quaternion?.slerp(targetRotation, 0.4)
            // }

            // if (!this.dragJoint && !this.animactions.punch.isRunning()) {
            if (!this.animationActions.punch.isRunning()) {
                rightArmWrapper?.quaternion?.slerp(new THREE.Quaternion().identity(), 0.4)
                leftArmWrapper?.quaternion?.slerp(new THREE.Quaternion().identity(), 0.4)
            }
        }

        if (this.rigidbodyHandle !== undefined && this.sharedPhysics?.[SharedPlayer.pickupShapecastFlag] === 1) {
            const pickedDetachedGrid = this.world.physics.detachedGrids.get(this.sharedPhysics[SharedPlayer.pickupShapecastRigidbodyHandle])
            if (pickedDetachedGrid && pickedDetachedGrid.isUnit()) {
                const chunk = pickedDetachedGrid.chunks.values().toArray()[0]
                const worldBlockPosition = new THREE.Vector3()
                const worldBlockQuaternion = new THREE.Quaternion()

                chunk.getWorldPosition(worldBlockPosition)
                chunk.getWorldQuaternion(worldBlockQuaternion)

                const block = pickedDetachedGrid.getUnitBlock()

                const remaining = this.inventory.push(block, pickedDetachedGrid.unitItemCount)
                if (remaining === 0) {
                    if (chunk.mesh) {
                        const mesh = new THREE.Mesh(chunk.mesh?.geometry.clone(), chunk.mesh.material)
                        this.world.scene.add(mesh)
                        mesh.position.copy(worldBlockPosition)
                        mesh.quaternion.copy(worldBlockQuaternion)
                        this.pickupAnimationMeshes.add(mesh)
                    }
                    pickedDetachedGrid.erase()
                    this.onInventoryChange(this.inventory)
                } else {
                    pickedDetachedGrid.unitItemCount = remaining
                }
            }
        }

        for (const mesh of this.pickupAnimationMeshes) {
            mesh.quaternion.slerp(this.quaternion, 0.2)
            mesh.scale.lerp({x: 0, y: 0, z: 0}, 0.1)
            mesh.position.lerp(this.position.clone().addScalar(-mesh.scale.x * 0.5), Math.min(1 - mesh.scale.x, 1))
            if (mesh.scale.x < 0.1) {
                this.pickupAnimationMeshes.delete(mesh)
                mesh.geometry.dispose()
                mesh.material.forEach(m => m.dispose())
                mesh.removeFromParent()
            }
        }

        for (const unit of this.dropAnimationUnits) {
            if (!this.world.detachedGrids.has(unit.id)) {
                this.dropAnimationUnits.delete(unit)
                continue
            }
            const chunk = unit.chunks.values().next().value
            if (!chunk) {
                this.dropAnimationUnits.delete(unit)
                continue
            }
            const mesh = chunk.mesh
            if (!mesh) continue
            if (mesh.scale.x === 1) {
                mesh.scale.setScalar(0.3)
            }
            mesh.scale.lerp({x: 1, y: 1, z: 1}, 0.1)

            if (mesh.scale.x > 0.99) {
                mesh.scale.setScalar(1)
                this.dropAnimationUnits.delete(unit)
            }
        }

        this.onUpdateFunction(this)
    }

    private pickupAnimationMeshes = new Set<THREE.Mesh<THREE.BufferGeometry<THREE.NormalBufferAttributes>, [THREE.ShaderMaterial, THREE.ShaderMaterial], THREE.Object3DEventMap>>()
    private dropAnimationUnits = new Set<DetachedGrid>()

    private intendedPlayerMovement = new THREE.Vector2()

    public move(x: number, y: number) {
        const movement = new THREE.Vector2(x, y).clampLength(0, 1)
        this.intendedPlayerMovement.x = movement.x
        this.intendedPlayerMovement.y = movement.y

        const transformedDirection = new THREE.Vector3(this.intendedPlayerMovement.x, 0, this.intendedPlayerMovement.y)
        const directionEuler = new THREE.Euler().setFromQuaternion(this.intendedPlayerRotation, 'YXZ')
        directionEuler.x = 0
        transformedDirection.applyEuler(directionEuler)
        this.sharedPhysics[SharedPlayer.userMovementX] = transformedDirection.x
        this.sharedPhysics[SharedPlayer.userMovementZ] = transformedDirection.z
    }

    public intendedPlayerRotation = new THREE.Quaternion()

    public look(x: number, y: number) {
        const sensitivity = 0.002 // Adjust sensitivity as needed
        // const previousCameraRotation = this.cameraHolder.quaternion.clone()

        const euler = new THREE.Euler().setFromQuaternion(this.intendedPlayerRotation, 'YXZ')

        euler.y -= x * sensitivity

        euler.x -= y * sensitivity
        euler.x = THREE.MathUtils.clamp(euler.x, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01) // Slight buffer to prevent gimbal lock

        const newPlayerRotation = new THREE.Quaternion().setFromEuler(euler)
        this.intendedPlayerRotation.copy(newPlayerRotation)

        const transformedDirection = new THREE.Vector3(this.intendedPlayerMovement.x, 0, this.intendedPlayerMovement.y)
        const directionEuler = new THREE.Euler().setFromQuaternion(this.intendedPlayerRotation, 'YXZ')
        directionEuler.x = 0
        transformedDirection.applyEuler(directionEuler)

        this.sharedPhysics[SharedPlayer.userMovementX] = transformedDirection.x
        this.sharedPhysics[SharedPlayer.userMovementZ] = transformedDirection.z
    }

    private canChangeTheWorld = true

    public async break() {
        // if (this.isGrabbing) return
        this.animationActions.punch.setLoop(THREE.LoopOnce, 1).setEffectiveWeight(100).reset().play()
        if (!this.selector.visible || !this.selectedGrid || !this.canChangeTheWorld || !this.selectedGrid.chunks) return
        const existingBlock = this.selectedGrid.getBlock(this.breakingPosition.x, this.breakingPosition.y, this.breakingPosition.z)
        if (!existingBlock) return

        this.canChangeTheWorld = false
        // this.selectedGrid.setBlock(...this.breakingPosition.toArray(), 0)
        const gridsToImpulse: DetachedGrid[] = []
        let impulseAmount = 3

        if (this.selectedGrid instanceof DetachedGrid && this.selectedGrid.isUnit()) {
            gridsToImpulse.push(this.selectedGrid)
        } else {
            // const start = performance.now()
            this.selectedGrid.setBlock(...this.breakingPosition.toArray(), 0)
            const [_, unitCallback] = await DetachedGrid.makeUnit(this.breakingPosition.toArray(), this.selectedGrid, existingBlock)
            const detachment = detached(...this.breakingPosition.toArray(), this.selectedGrid)
            const callbacks: (() => Promise<DetachedGrid>)[] = []

            if (this.selectedGrid instanceof DetachedGrid && (detachment.length > 1 || (detachment[0] ? detachment[0].set.size === 1 : false))) {
                const promises: Promise<void>[] = []
                for (const detached of detachment)
                    promises.push(
                        DetachedGrid.fromBoundarySet(detached, this.selectedGrid).then(cb => {
                            callbacks.push(cb)
                        })
                    )
                await Promise.all(promises)

                await this.selectedGrid.erase()
                this.selectedGrid = null
                this.sharedPhysics[29] = 0
            } else if (!(this.selectedGrid instanceof DetachedGrid) && detachment.length > 0) {
                for (const detached of detachment) {
                    callbacks.push(await DetachedGrid.fromBoundarySet(detached, this.selectedGrid))
                }
                await this.selectedGrid.recomputeFromPoint(this.breakingPosition.x, this.breakingPosition.y, this.breakingPosition.z, true, true)
            } else {
                await this.selectedGrid.recomputeFromPoint(this.breakingPosition.x, this.breakingPosition.y, this.breakingPosition.z, true)
                if (this.selectedGrid?.id && this.world.detachedGrids.has(this.selectedGrid.id)) gridsToImpulse.push(this.selectedGrid as DetachedGrid)
            }

            const unit = await unitCallback()
            gridsToImpulse.push(unit)
            await Promise.all(callbacks.map(cb => cb().then(grid => gridsToImpulse.push(grid))))
        }

        if (gridsToImpulse.length) {
            const [at, normal] = this.getRaycastHitpoint()
            const impulse = new THREE.Vector3(-this.intendedPlayerMovement.x, 0, -this.intendedPlayerMovement.y)
            const quaternion = new THREE.Quaternion()
            // if (impulseMustBeNormal) {
            //     impulse.add(normal.clone().multiplyScalar(-this.intendedPlayerMovement.length()))
            // } else {
            this.cameraHolder.getWorldQuaternion(quaternion)
            impulse.applyQuaternion(quaternion)
            impulse.lerp(new THREE.Vector3(this.sharedPhysics[SharedBody.linvelX], this.sharedPhysics[SharedBody.linvelY], this.sharedPhysics[SharedBody.linvelZ]).normalize(), 0.5)
            impulse.multiplyScalar(impulseAmount)
            for (const grid of gridsToImpulse) {
                await this.world.physics.run({
                    task: 'apply_impulse',
                    rigidbody: grid.rigidbodyHandle,
                    impulse: impulse.toArray(),
                    at: at.toArray(),
                })
            }
        }
        // const end = performance.now()
        // console.log(`that sync task took: ${end - start}ms`)

        this.canChangeTheWorld = true
    }

    public async place() {
        // if (this.isGrabbing) return
        if (!this.selector.visible || !this.selectedGrid || !this.canChangeTheWorld || !this.selectedGrid.chunks) return
        const [item, amount] = this.inventory.peek(this.selectedSlot, 0)
        if (amount <= 0 || !(item & IS_PLACEABLE)) return
        const existingBlock = this.selectedGrid.getBlock(this.placingPosition.x, this.placingPosition.y, this.placingPosition.z)!

        if (existingBlock && !(existingBlock & IS_FLUID) && !(existingBlock & IS_NON_COLLIDABLE)) return
        this.inventory.pop(this.selectedSlot, 0)
        this.onInventoryChange(this.inventory)
        this.canChangeTheWorld = false

        // const chunk = this.selectedGrid.getChunk(...this.placingPosition.toArray())
        // if (chunk) console.log(chunk.blocks.slice(chunk.blocks.length - 6, chunk.blocks.length))
        let cb: null | (() => Promise<any>) = null
        if (this.selectedGrid instanceof DetachedGrid) {
            if (this.selectedGrid.isUnit()) {
                const [newGrid, callback] = await DetachedGrid.fromUnit(this.selectedGrid)
                this.selectedGrid = newGrid
                cb = callback
            }
        }

        let blockToPlace = item
        if (blockToPlace & IS_SLAB && this.selectedBlock && this.selectedBlock & IS_SLAB) {
            blockToPlace |= extractRotationFlags(this.selectedBlock)
        } else {
            const quaternion = this.cameraHolder.getWorldQuaternion(new THREE.Quaternion())
            if (this.selectedGrid instanceof DetachedGrid) {
                quaternion.copy(this.selectedGrid.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(quaternion))
            }
            blockToPlace |= quaternionToBlockRotationFlags(quaternion)
        }

        this.selectedGrid.setBlock(this.placingPosition.x, this.placingPosition.y, this.placingPosition.z, blockToPlace)
        this.animationActions.punch.setLoop(THREE.LoopOnce, 1).setEffectiveWeight(100).reset().play()

        await this.selectedGrid.recomputeFromPoint(this.placingPosition.x, this.placingPosition.y, this.placingPosition.z, true)

        if (cb) await cb()
        if (this.world.detachedGrids.has(this.selectedGrid.id)) {
            const [at] = this.getRaycastHitpoint()
            const impulse = new THREE.Vector3(0, 0, -1)
            const quaternion = new THREE.Quaternion()
            this.cameraHolder.getWorldQuaternion(quaternion)
            impulse.applyQuaternion(quaternion)
            impulse.multiplyScalar(2)

            this.world.physics.run({
                task: 'apply_impulse',
                rigidbody: (this.selectedGrid as DetachedGrid).rigidbodyHandle,
                impulse: impulse.toArray(),
                at: at.toArray(),
            })
        }

        this.canChangeTheWorld = true
    }

    public async drop(x: number, y: number, amount = 1) {
        const [poppedItem, poppedAmount] = this.inventory.pop(x, y, amount)
        if (poppedItem & IS_PLACEABLE) {
            const instancePosition = this.cameraHolder.getWorldPosition(new THREE.Vector3())
            const flooredInstancePosition = instancePosition.clone().floor()
            const [unit, unitCallback] = await DetachedGrid.makeUnit(flooredInstancePosition.toArray(), this.world.grid, poppedItem, this)
            unit.position.copy(instancePosition).sub(flooredInstancePosition).addScalar(-0.5)

            unit.unitItemCount = poppedAmount

            const impulse = new THREE.Vector3(0, 0, 1)
            const cameraQuaternion = new THREE.Quaternion()

            this.cameraHolder.getWorldQuaternion(cameraQuaternion)
            unit.position.add(new THREE.Vector3(-0.25, 0.25, 0.25).applyQuaternion(cameraQuaternion))
            impulse.applyQuaternion(cameraQuaternion)

            await unitCallback()

            impulse.multiplyScalar(3)

            this.dropAnimationUnits.add(unit)

            if (!this.animationActions.punch.isRunning()) this.animationActions.punch.setLoop(THREE.LoopOnce, 1).setEffectiveWeight(100).reset().play()
            await this.world.physics.run({
                task: 'apply_impulse',
                rigidbody: unit.rigidbodyHandle,
                impulse: impulse.toArray(),
                at: instancePosition.toArray(),
            })
        }
    }

    // private sharedJoint: null | Float64Array = null
    // private jointHandle: null | number = null
    // public canGrab = true
    // private wantsToDestroyGrabJoint = false
    // private wantsToCreateDragJoint = false
    // private initialGrabAnchor = new THREE.Vector3()
    // private initialGrabAnchorCameraRotation = new THREE.Quaternion()

    // public async grab() {
    //     if (!this.canGrab || this.isGrabbing) {
    //         this.wantsToCreateDragJoint = true
    //         return
    //     }
    //     this.canGrab = false
    //     this.wantsToDestroyGrabJoint = false

    //     const res = await this.world.physics.run({
    //         task: 'create_player_grab_joint',
    //         handle: this.rigidbodyHandle,
    //     })

    //     if (res.shared === undefined || res.shared === null || res.handle === undefined || res.handle === undefined) {
    //         this.canGrab = true
    //         //console.log('cannot grab nothin')
    //         return
    //     }

    //     this.sharedJoint = new Float64Array(res.shared)
    //     this.jointHandle = res.handle

    //     this.initialGrabAnchor.set(this.sharedJoint[SharedJoint.anchor1X], this.sharedJoint[SharedJoint.anchor1Y], this.sharedJoint[SharedJoint.anchor1Z])
    //     this.cameraHolder.getWorldQuaternion(this.initialGrabAnchorCameraRotation)

    //     if (this.wantsToDestroyGrabJoint) {
    //         await this.notGrab()
    //     }
    // }

    // public async notGrab() {
    //     //console.log('notGrab called')
    //     if (!this.isGrabbing) {
    //         //console.log("There's nothing to not grab but will wait!")
    //         this.wantsToDestroyGrabJoint = true
    //         return
    //     }
    //     this.wantsToCreateDragJoint = false
    //     await this.world.physics.run({
    //         task: 'free_joint',
    //         handle: this.jointHandle!,
    //     })
    //     this.wantsToDestroyGrabJoint = false
    //     this.sharedJoint = null
    //     this.jointHandle = null
    //     this.canGrab = true
    //     if (this.wantsToCreateDragJoint) this.grab()
    // }

    // public get isGrabbing(): boolean {
    //     return this.sharedJoint !== null && this.jointHandle !== null
    // }

    public jump() {
        this.sharedPhysics[SharedPlayer.userMovementY] = 12
    }

    public notJump() {
        this.sharedPhysics[SharedPlayer.userMovementY] = 0
    }

    public onCursorChange(e: {type: 'nothing' | 'something'}): void {}
    public onInventoryChange(e: Inventory): void {}

    public erase() {
        this.world.players.delete(this.name)
        this.world.scene.remove(this)
    }

    public onUpdate(callback: (player: this) => void) {
        this.onUpdateFunction = callback
    }
    private onUpdateFunction(player: this) {}
}
