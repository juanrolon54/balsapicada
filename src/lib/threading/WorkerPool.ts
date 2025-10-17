import {type TaskParameters} from './ChunkWorker'
import Worker from './ChunkWorker?worker'

// src/workerPool.ts
export type Task = {
    taskId: number
    data: TaskParameters
    resolve: (result: any) => void
    reject: (err: any) => void
}

export class WorkerPool {
    private workers: Worker[] = []
    public queue: Task[] = []
    private nextWorkerIndex = 0
    private taskIdCounter = 0
    private activeTasks = new Map<number, Task>()

    private idleWorkers: Worker[] = []
    private busyWorkers: Worker[] = []

    constructor(workerFactory: () => Worker, public size = Math.max(navigator.hardwareConcurrency - 2, 1)) {
        for (let i = 0; i < size; i++) {
            const worker = workerFactory()
            worker.onmessage = (e: MessageEvent) => {
                const {taskId, result} = e.data
                const task = this.activeTasks.get(taskId)
                if (task) {
                    task.resolve(result)
                    this.activeTasks.delete(taskId)
                    this.dispatch() // next task
                }
                this.busyWorkers.splice(this.busyWorkers.indexOf(worker), 1)
                if (this.idleWorkers.indexOf(worker) < 0) this.idleWorkers.push(worker)
            }
            worker.onerror = (err) => {
                console.error('Worker error:', err)
            }
            this.workers.push(worker)
            this.idleWorkers.push(worker)
        }
    }

    private shouldDispatch() {
        return this.activeTasks.size <= this.size
    }

    public run(data: Task['data'], unshift = false): Promise<any> {
        const taskId = ++this.taskIdCounter

        return new Promise((resolve, reject) => {
            if (unshift) {
                this.queue.unshift({taskId, data, resolve, reject})
            } else {
                this.queue.push({taskId, data, resolve, reject})
            }
            if (this.shouldDispatch()) this.dispatch()
        })
    }

    private dispatch() {
        if (this.queue.length === 0) return
        const task = this.queue.shift()
        if (!task) return

        // const worker = this.workers[this.nextWorkerIndex]
        // this.nextWorkerIndex = (this.nextWorkerIndex + 1) % this.workers.length

        let worker = this.idleWorkers.shift() || this.busyWorkers.shift()!

        this.activeTasks.set(task.taskId, task)
        worker.postMessage({taskId: task.taskId, data: task.data})
        this.busyWorkers.push(worker)
    }

    public erase() {
        this.workers.forEach((w) => w.terminate())
        this.workers = []
    }
}

export const workerPool = new WorkerPool(() => new Worker())
