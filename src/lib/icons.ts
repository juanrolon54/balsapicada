import * as THREE from 'three'
import {Block, IS_PLACEABLE, IS_SLAB, LOOKING_RIGHT} from './item'
import {Grid} from './Grid'
import {type World} from './World'

interface RenderOptions {
    autoFrame?: boolean
    cameraPosition?: [number, number, number] | null
    lookAt?: [number, number, number] | null
    format?: string
    quality?: number
}

export class IconRenderer {
    private renderer: THREE.WebGLRenderer
    private scene: THREE.Scene
    private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera
    private readonly width: number
    private readonly height: number
    private readonly isIsometric: boolean

    constructor(width: number = 512, height: number = 512, useIsometric: boolean = false) {
        // Create reusable renderer
        this.renderer = new THREE.WebGLRenderer({
            preserveDrawingBuffer: true,
            alpha: true,
            antialias: false,
        })
        this.renderer.setSize(width, height)
        this.renderer.setClearColor(0x000000, 0) // Transparent background

        // Create reusable scene and camera
        this.scene = new THREE.Scene()

        if (useIsometric) {
            const aspect = width / height
            const size = 10
            this.camera = new THREE.OrthographicCamera(-size * aspect, size * aspect, size, -size, 0.1, 100)
        } else {
            this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 20)
            this.camera.position.z = 5
        }

        // Add basic lighting
        const ambientLight = new THREE.AmbientLight(0x404040, 0.6)
        const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8)
        directionalLight.position.set(1, 1, 1)
        this.scene.add(ambientLight, directionalLight)

        this.width = width
        this.height = height
        this.isIsometric = useIsometric
    }

    // Auto-frame mesh with isometric view
    private autoFrameMesh(mesh: THREE.Mesh): void {
        // Calculate bounding box
        mesh.quaternion.identity()
        mesh.position.set(0, 0.86, 0)
        // mesh.scale.set(10, 10, 10)
        const box = new THREE.Box3().setFromObject(mesh)
        const center = box.getCenter(new THREE.Vector3())
        const size = box.getSize(new THREE.Vector3())

        if (this.isIsometric && this.camera instanceof THREE.OrthographicCamera) {
            // Standard isometric angle (45° rotation around Y, ~35.26° around X)
            const distance = Math.max(size.x, size.y, size.z) * 2
            this.camera.position.set(distance, distance, distance)
            this.camera.lookAt(center)

            // Adjust orthographic camera size to fit mesh
            const maxDim = Math.max(size.x, size.y, size.z) * 1.0 // 20% padding
            const aspect = this.width / this.height
            this.camera.left = -maxDim * aspect
            this.camera.right = maxDim * aspect
            this.camera.top = maxDim
            this.camera.bottom = -maxDim
            this.camera.updateProjectionMatrix()
        } else if (this.camera instanceof THREE.PerspectiveCamera) {
            // Perspective camera auto-framing
            const maxDim = Math.max(size.x, size.y, size.z)
            const fov = this.camera.fov * (Math.PI / 180)
            const distance = (maxDim / 2 / Math.tan(fov / 2)) * 1.5 // 50% padding

            this.camera.position.copy(center)
            this.camera.position.z += distance
            this.camera.lookAt(center)
        }
    }

    async renderToImage(mesh: THREE.Mesh): Promise<string> {
        this.scene.children = this.scene.children.filter((child) => child.type === 'AmbientLight' || child.type === 'DirectionalLight')

        this.scene.add(mesh)

        this.autoFrameMesh(mesh)

        this.renderer.render(this.scene, this.camera)

        const canvas = this.renderer.domElement
        const blob = await new Promise<Blob>((res) => {
            canvas.toBlob((blob) => {
                if (blob === null) throw new Error(`For some fucking reason rendering this icon returned null. Weird.`)
                res(blob)
            })
        })
        const dataURL = URL.createObjectURL(blob)

        // Remove mesh from scene
        this.scene.remove(mesh)

        return dataURL
    }

    dispose(): void {
        this.renderer.dispose()
        this.scene.clear()
    }
}

export async function generateIcons(itemsToIconMap: Map<number, string | null>, world: World) {
    let mesh: null | THREE.Mesh = null
    let grid = new Grid(1, 1, world)
    const iconRenderer = new IconRenderer(32, 32, true)
    for (const [item, img] of itemsToIconMap.entries()) {
        if (img) continue
        if (item & IS_PLACEABLE) {
            if (item & IS_SLAB) {
                grid.setBlock(0, 0, 0, item | LOOKING_RIGHT)
            } else {
                grid.setBlock(0, 0, 0, item)
            }
            const chunk = grid.getChunk(0, 0, 0)!
            // chunk.lightMap[0] = 255

            await grid.computeGeometry(chunk, true)
            if (!chunk.mesh) continue
            if (!mesh) {
                const materials = chunk.mesh.material.map(material => {
                    const clone = material.clone()
                    clone.uniforms.uSkyLightStrength = {value: 1}
                    return clone
                })
                mesh = new THREE.Mesh(chunk.mesh.geometry.clone(), materials)
            } else {
                mesh.geometry.copy(chunk.mesh.geometry)
            }
            const image = await iconRenderer.renderToImage(mesh)
            itemsToIconMap.set(item, image)
        }
    }
    iconRenderer.dispose()
}