import * as THREE from 'three'

// Type definition for TypedArray constructors
type TypedArrayConstructor =
    | Int8ArrayConstructor
    | Uint8ArrayConstructor
    | Uint8ClampedArrayConstructor
    | Int16ArrayConstructor
    | Uint16ArrayConstructor
    | Int32ArrayConstructor
    | Uint32ArrayConstructor
    | Float32ArrayConstructor
    | Float64ArrayConstructor
    | BigInt64ArrayConstructor
    | BigUint64ArrayConstructor

export class TypedArrayPool {
    // Map structure: size -> constructor type -> arrays
    private arrayList: Map<number, Map<TypedArrayConstructor, THREE.TypedArray[]>> = new Map()
    public totalArray: THREE.TypedArray[] = []

    constructor() {}

    public getArray<T extends Uint32Array<SharedArrayBuffer> | Uint16Array<SharedArrayBuffer> | Uint8Array<SharedArrayBuffer>>(ArrayConstructor: new (buffer: ArrayBufferLike) => T, size: number): T {
        // Get or create size map
        let sizeMap = this.arrayList.get(size)
        if (!sizeMap) {
            sizeMap = new Map()
            this.arrayList.set(size, sizeMap)
        }

        // Get or create constructor array list
        let bufferList = sizeMap.get(ArrayConstructor as unknown as TypedArrayConstructor)
        if (!bufferList) {
            bufferList = []
            sizeMap.set(ArrayConstructor as unknown as TypedArrayConstructor, bufferList)
        }

        // Try to reuse existing buffer
        let buffer = bufferList.pop() as (T & {buffer: SharedArrayBuffer}) | undefined
        if (!buffer) {
            // Create new buffer with correct byte size
            const bytesPerElement = this.getBytesPerElement(ArrayConstructor as unknown as TypedArrayConstructor)
            const sharedBuffer = new SharedArrayBuffer(bytesPerElement * size)
            buffer = new ArrayConstructor(sharedBuffer) as T & {buffer: SharedArrayBuffer}
            this.totalArray.push(buffer)
        }

        return buffer
    }

    public free(array: THREE.TypedArray): void {
        const size = array.length
        const constructor = array.constructor as unknown as TypedArrayConstructor

        const sizeMap = this.arrayList.get(size)
        if (!sizeMap) {
            console.warn('Attempting to free array with unknown size')
            return
        }

        const arrayList = sizeMap.get(constructor)
        if (!arrayList) {
            console.warn('Attempting to free array with unknown constructor type')
            return
        }

        arrayList.push(array)
    }

    public erase(): void {
        this.arrayList.clear()
        this.totalArray.length = 0
    }

    private getBytesPerElement(constructor: TypedArrayConstructor): number {
        switch (constructor) {
            case Int8Array:
            case Uint8Array:
            case Uint8ClampedArray:
                return 1
            case Int16Array:
            case Uint16Array:
                return 2
            case Int32Array:
            case Uint32Array:
            case Float32Array:
                return 4
            case Float64Array:
            case BigInt64Array:
            case BigUint64Array:
                return 8
            default:
                throw new Error('Unknown TypedArray constructor')
        }
    }
}

// Usage examples:
/*
const pool = new ChunkPool()

// Get different types of arrays
const uint32Array = pool.getArray(Uint32Array, 1000)
const float32Array = pool.getArray(Float32Array, 500)
const int16Array = pool.getArray(Int16Array, 2000)
const bigUint64Array = pool.getArray(BigUint64Array, 100)

// Use the arrays...
uint32Array[0] = 42
float32Array[0] = 3.14
int16Array[0] = -1000
bigUint64Array[0] = 123n

// Return them to the pool when done
pool.free(uint32Array)
pool.free(float32Array)
pool.free(int16Array)
pool.free(bigUint64Array)
*/
