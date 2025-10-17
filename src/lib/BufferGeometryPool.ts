import * as THREE from 'three'

export class BufferGeometryPool {
    public bufferLists: Map<number, THREE.BufferGeometry[]> = new Map()
    public totalBuffers: THREE.BufferGeometry[] = []
    constructor() {}

    public getBuffer(size: number) {
        let bufferList = this.bufferLists.get(size)
        if (!bufferList) {
            bufferList = []
            this.bufferLists.set(size, bufferList)
        }
        let buffer = bufferList.pop()
        if (!buffer) {
            // The current max faces values is a reasonable estimate for sparse worlds.
            // It should theoretically be 1.5 for a checkerboard pattern, but is actually imposible in this engine.
            // If you wanted to render every single block, it should be 3.
            buffer = new THREE.BufferGeometry()

            const packedSAB = new SharedArrayBuffer(
                Uint32Array.BYTES_PER_ELEMENT * Math.floor(size * 1.2)
                // * 2
            )
            const packed = new Uint32Array(packedSAB)

            // const indicesSAB = new SharedArrayBuffer(Uint32Array.BYTES_PER_ELEMENT * size)
            // const indices = new Uint32Array(indicesSAB)
            const indicesSAB = new SharedArrayBuffer(Uint16Array.BYTES_PER_ELEMENT * size)
            const indices = new Uint16Array(indicesSAB)

            const packedAttribute = new THREE.BufferAttribute(packed, 2) // 8 Bytes total
            const indicesAttribute = new THREE.BufferAttribute(indices, 1) // 4 Byte
            // Total of 4 + 8 bytes per vertex, previously 4 + 14 bytes!

            packedAttribute.usage = THREE.DynamicDrawUsage
            indicesAttribute.usage = THREE.DynamicDrawUsage

            buffer.setAttribute('packed', packedAttribute)
            //@ts-ignore
            packedAttribute.integer = true
            packedAttribute.gpuType = THREE.IntType
            packedAttribute.normalized = false

            buffer.setIndex(indicesAttribute)
            this.totalBuffers.push(buffer)
        }
        return buffer
    }

    public free(buffer: THREE.BufferGeometry) {
        const size = buffer.index!.array.length
        const bufferList = this.bufferLists.get(size)!

        bufferList.push(buffer)
    }
    public erase() {
        for (let i = 0; i < this.totalBuffers.length; i++) {
            const buffer = this.totalBuffers[i]
            buffer.dispose()
        }
    }
}
