import Stats from 'three/examples/jsm/libs/stats.module.js'
// import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js'
import {SMAAPass} from 'three/examples/jsm/postprocessing/SMAAPass.js'

import * as THREE from 'three'
import {BufferGeometryPool} from './BufferGeometryPool'
import {Grid} from './Grid'
import {GRAVITY_Y, SharedBody, TERRAIN_CHUNK_HEIGHT, TERRAIN_CHUNK_WIDTH} from './constants'
import {workerPool} from './threading/WorkerPool'
import {key, unkey} from './utils'
import {Physics} from './threading/Phsyics'
import {Player} from './Player'
import {blocksMaterial, updateAllMaterials, waterMaterial} from './shaderMaterial'
import {createSkybox, updateSkyTime} from './skyShader'
import type {DetachedGrid} from './DetachedGrid'
import {UnderwaterPass} from './shaderEffects'
// import {SAOPass, ShaderPass, HueSaturationShader, SSAOPass} from 'three/examples/jsm/Addons.js'
import {generateIcons} from './icons'
import {Block} from './item'
import {TypedArrayPool} from './TypedArrayPool'

const debug = 'debug' in localStorage

export const stats = new Stats()
stats.showPanel(0)

const frameTimePanel = new Stats.Panel('ms frame time', '#f20', '#002')
stats.addPanel(frameTimePanel)

const drawcallPanel = new Stats.Panel('draw calls', '#f20', '#002')
stats.addPanel(drawcallPanel)

const physicsPanel = new Stats.Panel('ms physics', '#f20', '#002')
stats.addPanel(physicsPanel)

const rigidbodiesPanel = new Stats.Panel('bodies', '#f20', '#002')
stats.addPanel(rigidbodiesPanel)

// function updateFXAA() {
//     FXAAShader.uniforms.resolution.value.x = 1 / (window.innerWidth * window.devicePixelRatio)
//     FXAAShader.uniforms.resolution.value.y = 1 / (window.innerHeight * window.devicePixelRatio)
// }

const isMobile = /Mobi|Android/i.test(navigator.userAgent)

export class World {
    public container: HTMLElement
    public renderer: THREE.WebGLRenderer
    public clock = new THREE.Clock()
    public composer: EffectComposer
    public aaPass: SMAAPass
    // public ssaoPass: SSAOPass
    private renderPass: RenderPass
    public underwaterPass: UnderwaterPass
    public lastFrameTime = 0

    public scene: THREE.Scene
    // public fog = new THREE.Fog(0xffffff, 16, 128)
    // public light = new THREE.HemisphereLight(0xffffff, 0x999999, 0.0075)
    public light = new THREE.AmbientLight(0xffffff, 1)
    public pointLights: THREE.PointLight[] = []
    public declare directionalLight: THREE.DirectionalLight

    private camera: THREE.PerspectiveCamera

    public bufferGeometryPool: BufferGeometryPool
    public typedArrayPool: TypedArrayPool

    public grid: Grid
    /**
     * A map that maps .id to instances.
     */
    public detachedGrids = new Map<number, DetachedGrid>()
    // public orbitControls: OrbitControls | null = null

    public callbackQueue: (() => void | number)[] = []

    public physics: Physics

    public players: Map<string, Player> = new Map()
    public mainPlayer: Player | null = null

    public sky
    public shouldRenderTransparency = true
    public shouldReadLightMapData = true

    constructor(container: HTMLElement, public seed = 20) {
        this.container = container

        // Renderer
        this.renderer = new THREE.WebGLRenderer({
            antialias: false, // Disable built-in antialiasing since we're using SMAA
            precision: 'highp',
            powerPreference: 'high-performance',
        })
        this.renderer.info.autoReset = false

        const pixelRatio = 1
        this.renderer.setPixelRatio(window.devicePixelRatio * pixelRatio)
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping
        this.renderer.setSize(window.innerWidth, window.innerHeight)
        container.replaceChildren(this.renderer.domElement)

        // Scene
        this.scene = new THREE.Scene()
        // this.scene.fog = this.fog

        this.scene.add(this.light)

        // Sky
        this.sky = createSkybox(this.scene)

        // Camera
        this.camera = new THREE.PerspectiveCamera(100, container.clientWidth / container.clientHeight, 0, 2000)
        this.camera.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0)))

        // Post-processing setup
        this.composer = new EffectComposer(this.renderer)
        this.composer.setPixelRatio(window.devicePixelRatio * pixelRatio)
        this.renderPass = new RenderPass(this.scene, this.camera)
        this.composer.addPass(this.renderPass)

        this.aaPass = new SMAAPass()
        this.composer.addPass(this.aaPass)

        // ACESFilmicToneMappingShader.uniforms.exposure.value = 0.7
        // const toneMappingPass = new ShaderPass(ACESFilmicToneMappingShader)
        // this.composer.addPass(toneMappingPass)

        this.underwaterPass = new UnderwaterPass()
        this.composer.addPass(this.underwaterPass)

        // Shadows
        // this.renderer.shadowMap.enabled = true
        // this.renderer.shadowMap.type = THREE.BasicShadowMap

        // const directionalLight = new THREE.DirectionalLight(0xffffff, 3)
        // directionalLight.position.set(-16, 128, 0)
        // directionalLight.target.position.set(64, 0, 0)
        // directionalLight.castShadow = true

        // directionalLight.shadow.bias = 0.00001

        // directionalLight.shadow.mapSize.width = 2048 // Higher = better quality
        // directionalLight.shadow.mapSize.height = 2048
        // directionalLight.shadow.camera.near = 0.1
        // directionalLight.shadow.camera.far = 64
        // directionalLight.shadow.camera.left = -64 // Adjust for your scene size
        // directionalLight.shadow.camera.right = 64
        // directionalLight.shadow.camera.top = 64
        // directionalLight.shadow.camera.bottom = -64

        // this.directionalLight = directionalLight
        // this.scene.add(directionalLight)

        // Stats
        if (debug) container.appendChild(stats.dom)

        // Buffer Geometry Pool
        this.bufferGeometryPool = new BufferGeometryPool()

        // Typed Array Pool
        this.typedArrayPool = new TypedArrayPool()

        // Grid
        this.grid = new Grid(TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_HEIGHT, this)

        // Start physics
        this.physics = new Physics(this)

        // Start update loop
        // requestAnimationFrame(() => this.update())
        this.renderer.setAnimationLoop(() => this.update())

        window.addEventListener('resize', () => {
            const width = window.innerWidth
            const height = window.innerHeight

            this.camera.aspect = width / height
            this.camera.updateProjectionMatrix()

            this.renderer.setSize(width, height)
            this.composer.setSize(width, height)
        })

        window.addEventListener('beforeunload', () => {
            this.scene.clear()
            this.renderer.forceContextLoss()
            this.bufferGeometryPool.erase()
            this.grid.chunks.forEach(chunk => {
                chunk.erase()
            })
            workerPool.erase()

            //@ts-ignore
            this.bufferGeometryPool = null
        })

        const items = Object.keys(Block).filter(Number)

        for (let i = 0; i < items.length; i++) {
            this.itemIcons.set(+items[i], null)
        }
    }

    public async generateIcons() {
        await generateIcons(this.itemIcons, this)
    }

    public renderDistance = 9
    public generationHeight = 1

    public isGeneratingTerrain = false

    public joinAs(name: string) {
        const player = new Player(name, this.camera, this)
        this.mainPlayer = player
        // player.add(this.directionalLight)

        this.players.set(name, player)
        return player
    }

    public addPlayer(name: string) {
        const player = new Player(name, null, this)
        // player.add(this.directionalLight)

        this.players.set(name, player)
        return player
    }

    public async reloadTerrain() {
        const playerPosition = this.mainPlayer?.position || new THREE.Vector3(0, 0, 0)
        await this.generateTerrainAt(
            Math.floor((playerPosition.x - TERRAIN_CHUNK_WIDTH / 2) / TERRAIN_CHUNK_WIDTH), //
            Math.floor(playerPosition.y / TERRAIN_CHUNK_HEIGHT),
            Math.floor((playerPosition.z - TERRAIN_CHUNK_WIDTH / 2) / TERRAIN_CHUNK_WIDTH)
        )
    }

    private lastGenerationSize = 2
    private canEnableGravity = false
    private lastGenerationPosition = new THREE.Vector3()
    private currentGenerationPosition = new THREE.Vector3()

    public async generateTerrainAt(x: number, y: number, z: number) {
        this.currentGenerationPosition.set(x, y, z)
        
        if (this.isGeneratingTerrain || this.lastGenerationPosition.equals(this.currentGenerationPosition)) {
            // console.warn('Already rendering terrain, skipping')
            return
        }

        this.isGeneratingTerrain = true
        this.grid.lod = 1

        const targetSize = this.renderDistance
        this.camera.near = 0.001
        this.camera.far = targetSize * TERRAIN_CHUNK_WIDTH
        this.camera.updateProjectionMatrix()

        for (let size = this.lastGenerationSize; size <= targetSize; size += 1) {
            const unusedChunks = new Set(this.grid.chunks.keys())

            if (!this.lastGenerationPosition.equals(this.currentGenerationPosition)) {
                const differenceVector = new THREE.Vector3().copy(this.lastGenerationPosition).sub(this.currentGenerationPosition)
                const difference = Math.abs(differenceVector.length())
                this.lastGenerationPosition.copy(this.currentGenerationPosition)
                size = Math.max(Math.ceil(size - difference * 2), 2)
            }

            this.renderDistance = size
            const {x: cx, y: cy, z: cz} = this.currentGenerationPosition

            await this.actualTerrainGenerationFunction(cx, cy, cz)

            const generationRadius = Math.ceil(targetSize / 2) + 1
            for (let ox = -generationRadius; ox <= generationRadius; ox++)
                for (let oz = -generationRadius; oz <= generationRadius; oz++) {
                    const x = (cx + ox) * TERRAIN_CHUNK_WIDTH
                    const y = cy * TERRAIN_CHUNK_HEIGHT
                    const z = (cz + oz) * TERRAIN_CHUNK_WIDTH

                    const chunkKey = key(x, y, z)
                    unusedChunks.delete(chunkKey)
                }

            await Promise.all(
                unusedChunks.entries().map(key => {
                    return this.grid.chunks.get(key[0])?.erase()
                })
            )


            if (size > 1 && !this.canEnableGravity) {
                this.physics.run({
                    task: 'update_gravity',
                    gravity: {x: 0, y: GRAVITY_Y, z: 0},
                })
            }
            this.canEnableGravity = true
        }

        this.lastGenerationPosition.set(x, y, z)

        this.lastGenerationSize = targetSize

        this.grid.lod = 1
        this.isGeneratingTerrain = false
    }

    private async actualTerrainGenerationFunction(sx: number, sy: number, sz: number) {
        const size = this.renderDistance

        const sphereRadius = (size * TERRAIN_CHUNK_WIDTH) / 2
        const generationRadius = Math.ceil(sphereRadius / TERRAIN_CHUNK_WIDTH) + 1
        const unusedChunks = new Set(this.grid.chunks.keys())
        let generationPromises: Promise<any>[] = []

        let lightRenderingPromises: (() => Promise<any>)[] = []
        let colliderPromises: Promise<any>[] = []

        try {
            if (generationRadius > 0)
                for (let ox = -generationRadius; ox <= generationRadius; ox++)
                    for (let oz = -generationRadius; oz <= generationRadius; oz++) {
                        const x = (sx + ox) * TERRAIN_CHUNK_WIDTH
                        const y = sy * TERRAIN_CHUNK_HEIGHT
                        const z = (sz + oz) * TERRAIN_CHUNK_WIDTH

                        unusedChunks.delete(key(x, y, z))

                        if (this.grid.getChunk(x, y, z)) continue
                        generationPromises.push(
                            workerPool.run({
                                task: 'terrainate',
                                x,
                                y,
                                z,
                                blocks: this.grid.getOrMakeChunk(x, y, z).blocks.buffer,
                                seed: this.seed,
                                chunkWidth: this.grid.chunkWidth,
                                chunkHeight: this.grid.chunkHeight,
                                lod: this.grid.lod,
                            })
                        )
                        colliderPromises.push(this.grid.registerLazyCollider(x, y, z))
                        lightRenderingPromises.push(() => this.grid.computeLight(x, y, z))
                    }
        } catch (e) {
            if (e instanceof RangeError) {
                console.error(e)
                alert('Nos quedamos sin ram!')
                location.reload()
            }
            // this.isGeneratingTerrain = false
        }

        await Promise.all(generationPromises)
        await Promise.all(colliderPromises)
        await Promise.all(lightRenderingPromises.map(cb => cb()))

        const geometryCallbacks: (()=>Promise<void>)[] = []

        const renderingRadius = Math.ceil(sphereRadius / TERRAIN_CHUNK_WIDTH)
        for (let ox = -renderingRadius; ox <= renderingRadius; ox++) {
            for (let oz = -renderingRadius; oz <= renderingRadius; oz++) {
                const x = (sx + ox) * TERRAIN_CHUNK_WIDTH
                const y = sy * TERRAIN_CHUNK_HEIGHT
                const z = (sz + oz) * TERRAIN_CHUNK_WIDTH

                if (this.grid.getChunk(x, y, z)?.mesh) continue

                geometryCallbacks.push(async () => {
                    await Promise.all([this.grid.computeGeometry(x, y, z), this.grid.registerLazyCollider(x, y, z)])
                })
            }
        }

        let computePromises: Promise<any>[] = []

        let computeChunkingSize = 1

        for (let i = 0; i < geometryCallbacks.length; i += computeChunkingSize) {
            const callbacks = geometryCallbacks.slice(i, i + computeChunkingSize)
            computePromises.push(
                new Promise(res => {
                    this.callbackQueue.push(() => {
                    // requestIdleCallback(() => {
                    Promise.all(callbacks.map(cb => cb())).then(res)
                    // })
                    // Promise.allSettled(callbacks.map((cb) => cb())).then(() => res(undefined))
                    })
                })
            )
        }

        await Promise.all(computePromises)
    }

    // private async generateTerrainColliders(sx: number, sy: number, sz: number, size = 3) {
    //     const colliderPromises: Promise<any>[] = []

    //     if (!this.mainPlayer) {
    //         console.warn('We should only enable colliders when there is a main player. So far i do not believe in authoritative servers')
    //         return
    //     }

    //     if (size !== 1 && size % 3 !== 0) {
    //         console.error('Size must be multiple of 3 or 1.')
    //         return
    //     }
    //     if (size === 1) {
    //         let x, y, z

    //         x = sx * TERRAIN_CHUNK_WIDTH
    //         y = sy * TERRAIN_CHUNK_HEIGHT
    //         z = sz * TERRAIN_CHUNK_WIDTH
    //         if (this.grid.getChunk(x, y, z)?.colliderSet) return
    //         colliderPromises.push(this.grid.registerLazyCollider(x, y, z))
    //     } else {
    //         const s = size - 2
    //         for (let ox = -s; ox <= s; ox++) {
    //             for (let oz = -s; oz <= s; oz++) {
    //                 let x, y, z

    //                 x = (sx + ox) * TERRAIN_CHUNK_WIDTH
    //                 y = sy * TERRAIN_CHUNK_HEIGHT
    //                 z = (sz + oz) * TERRAIN_CHUNK_WIDTH

    //                 if (this.grid.getChunk(x, y, z)?.colliderSet) continue
    //                 colliderPromises.push(this.grid.registerLazyCollider(x, y, z))
    //             }
    //         }
    //     }
    //     await Promise.all(colliderPromises)
    // }

    public timeOffset = 0
    public timeSpeed = 1

    private lastSampledLightLevelGridIndex = 0

    private detachedGridLoopVector3 = new THREE.Vector3()
    private detachedGridLoopQuaternion = new THREE.Quaternion()

    private update() {
        const start = performance.now()

        if (this.mainPlayer) this.sky.position.copy(this.mainPlayer.position)

        const dT = this.clock.getDelta()
        const elapsedTime = this.clock.getElapsedTime()

        const realSeconds = new Date().getTime() / 1000
        const REAL_DAY_SECONDS = 24 * 60 * 60 // 86,400 seconds in a real day
        const GAME_DAY_SECONDS = 20 * 60 // 1,200 seconds in your game day (20 minutes)

        // Speed multiplier: how much faster than real time
        const speedMultiplier = (REAL_DAY_SECONDS / GAME_DAY_SECONDS) * this.timeSpeed // 72x faster

        this.setDayTime(realSeconds * speedMultiplier + this.timeOffset)
        this.underwaterPass.setTime(elapsedTime)

        updateAllMaterials(this.pointLights)

        let movingGridCount = 0
        let currentMovingGridIndex = 0
        let selectedMovingGrid = null

        // First pass: count moving grids and update their positions
        for (const grid of this.detachedGrids.values()) {
            if (!grid || grid.chunks.size === 0) continue

            const position = this.detachedGridLoopVector3.set(grid.sharedPhysics![SharedBody.translationX], grid.sharedPhysics![SharedBody.translationY], grid.sharedPhysics![SharedBody.translationZ])
            const quaternion = this.detachedGridLoopQuaternion.set(grid.sharedPhysics![SharedBody.rotationX], grid.sharedPhysics![SharedBody.rotationY], grid.sharedPhysics![SharedBody.rotationZ], grid.sharedPhysics![SharedBody.rotationW])

            // Check if the grid is moving
            const isMoving = !position.equals(grid.position) || !quaternion.equals(grid.quaternion)

            if (isMoving) {
                // Update position and rotation for moving grids
                grid.quaternion.copy(quaternion)
                grid.position.copy(position)

                // Check if this is the grid we should sample this frame
                if (currentMovingGridIndex === this.lastSampledLightLevelGridIndex) {
                    selectedMovingGrid = grid
                }
                currentMovingGridIndex++
                movingGridCount++
            }
        }

        // Update round-robin index and sample if we have moving grids
        if (movingGridCount > 0) {
            if (this.lastSampledLightLevelGridIndex >= movingGridCount) this.lastSampledLightLevelGridIndex = 0
            this.lastSampledLightLevelGridIndex = (this.lastSampledLightLevelGridIndex + 1) % movingGridCount
            if (selectedMovingGrid) selectedMovingGrid.sampleLightLevels()
        } else {
            this.lastSampledLightLevelGridIndex = 0
        }

        for (const player of this.players.values()) {
            player.update(dT)
        }
        if (this.mainPlayer) {
            if (this.renderer.shadowMap.enabled) this.directionalLight.position.copy(this.mainPlayer.position)
            const chunkFit = this.mainPlayer?.position.clone().divide({x: TERRAIN_CHUNK_WIDTH, y: TERRAIN_CHUNK_HEIGHT, z: TERRAIN_CHUNK_WIDTH}).floor()
            chunkFit.y = 0
            this.generateTerrainAt(chunkFit.x, chunkFit.y, chunkFit.z)
        }
        // Use the effect composer instead of direct renderer
        this.composer.render()
        // this.renderer.render(this.scene, this.camera)
        this.callbackQueue.shift()?.()

        const end = performance.now()
        const frameTime = end - start
        this.lastFrameTime = frameTime

        // requestAnimationFrame(() => this.update())
        // setTimeout(() => this.update(), Math.max(1, 16 - frameTime))

        if (debug) {
            physicsPanel.update(this.physics?.getCurrentStepTime() ?? 0, 24)
            drawcallPanel.update(this.renderer.info.render.calls ?? 0, 64 * 64)
            rigidbodiesPanel.update(this.physics.detachedGrids.size, 1200)
            stats.update()
            frameTimePanel.update(frameTime, 20)
            this.renderer.info.reset()
        }
        this.updateFrametimeAverage()
    }

    private frametimeHistory = new Float32Array(60) // 60 frames @ 60fps = 1 second history
    private historyIndex = 0
    private historyFilled = false

    private updateFrametimeAverage() {
        // Write current frametime to circular buffer (zero allocation)
        this.frametimeHistory[this.historyIndex] = this.lastFrameTime
        this.historyIndex = (this.historyIndex + 1) % this.frametimeHistory.length

        if (this.historyIndex === 0) {
            this.historyFilled = true
        }
    }

    public getFrameTime(): number {
        const length = this.historyFilled ? this.frametimeHistory.length : this.historyIndex
        if (length === 0) return 0

        let sum = 0
        let weightSum = 0

        for (let i = 0; i < length; i++) {
            // Newer frames (toward current) get exponentially higher weight
            // This makes spikes shoot up fast, but old values decay slowly
            const age = (length - 1 - i) / length
            const weight = Math.exp(age * 4) // Adjust multiplier (4) for spike sensitivity

            sum += this.frametimeHistory[i] * weight
            weightSum += weight
        }

        return sum / weightSum
    }

    public itemIcons = new Map<number, string | null>()

    public setDayTime(timeS: number) {
        const lightStrength = updateSkyTime(timeS, this.sky)

        // Update your materials
        blocksMaterial.uniforms.uSkyLightStrength.value = lightStrength
        waterMaterial.uniforms.uSkyLightStrength.value = lightStrength
    }

    public async loadWorld(name: string) {}
}
