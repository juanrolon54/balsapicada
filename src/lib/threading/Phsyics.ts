import Worker from './PhysicsWorker?worker'
import type {PhysicsWorkerParam} from './PhysicsWorker'
import type {DetachedGrid} from '../DetachedGrid'
import type {World} from '../World'

const physicsWorker = new Worker()
let mainSharedArray: Float32Array | null = null

export class Physics {
    private worker
    private taskIdCounter = 0

    private tasks: Map<number, (i: any) => any>

    /**
     * A map of DetachedGrids indexed by their rigidbody handle.
     */
    public detachedGrids = new Map<number, DetachedGrid>()

    constructor(public world: World) {
        this.worker = physicsWorker
        this.tasks = new Map()

        this.worker.onmessage = e => {
            if ('type' in e.data) {
                if (e.data.type === 'lazy_loaded_collider') {
                    // console.log('lazy loade')
                    const [x, y, z] = e.data.translation as [number, number, number]
                    const chunk = world.grid.getChunk(x, y, z)

                    //  Generally colliderSets of lazyLoaded colliders have a length of one.
                    if (chunk && chunk.colliderSet !== null) {
                        world.grid.computeCollider(x, y, z)
                    }
                }
            } else {
                const {taskId} = e.data
                delete e.data.taskId
                this.tasks?.get(taskId)?.(e.data)
                this.tasks.delete(taskId)
            }
        }
    }

    private dispatch(data: Record<string, any>, res?: (i: any) => void) {
        data.taskId = ++this.taskIdCounter
        if (res) {
            this.tasks.set(data.taskId, i => res(i))
        }
        this.worker.postMessage(data)
    }

    public async run(data: PhysicsWorkerParam) {
        return new Promise(res => {
            this.dispatch(data, res)
        }) as Promise<{handle?: number; handleSet: number[]; shared?: SharedArrayBuffer}>
    }

    public erase() {
        this.worker.terminate()
    }

    public getCurrentStepTime() {
        return mainSharedArray?.[0] ?? 0
    }
}

await new Promise(res => {
    physicsWorker.onmessage = e => {
        const {type, mainSharedBuffer} = e.data
        if (type === 'init') {
            console.log('physics engine started')
            res(null)
            mainSharedArray = new Float32Array(mainSharedBuffer)
        }
    }
})
