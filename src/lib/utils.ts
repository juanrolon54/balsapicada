import * as THREE from 'three'

/**
 * Returns a string that represents a 3d position.
 */
export function key(x: number, y: number, z: number): string
export function key(a: THREE.Vector3Like | number, b?: number, c?: number): string {
   
    return `${a}_${b!}_${c!}`
}

/**
 * Unwraps a 3d key. Must destructure.
 */
const unkeyBuffer = [0, 0, 0]
export function unkey(key: string) {
    const [x, y, z] = key.split('_').map(Number)
    unkeyBuffer[0] = x
    unkeyBuffer[1] = y
    unkeyBuffer[2] = z
    return unkeyBuffer as [number, number, number]
}

/**
 * Takes a 3d position and encodes it into an indexing key for 1 dimensional flat 3d arrays.
 */
export function flat(x: number, y: number, z: number, width: number): number {
    return x + z * width + y * width * width
}

/**
 * Wraps `flat(x,y,z)` arguments with modulo operators, considering `CHUNK_HEIGHT`.
 */
export function wrapFlat(x: number, y: number, z: number, width: number, height: number): number {
    return flat(
        x & (width - 1), // Fast path (power of 2)
        ((y % height) + height) % height, // Safe modulo
        z & (width - 1), // Fast path,
        width
    )
}

// /**
//  * Wraps `flat(x,y,z)` arguments with modulo operators.
//  */
// export function moduloFlat(x: number, y: number, z: number, width: number): number {
//     return flat(x & (width - 1), y & (width - 1), z & (width - 1), width)
// }

const neighborFlatTallBuffer = new Float32Array(4)
export function neighborIndexTall(x: number, y: number, z: number, width: number, height: number) {
    // Bitwise operations for faster modulo and division
    const ox = x < 0 ? -1 : x >= width ? 1 : 0
    const oy = y < 0 ? -1 : y >= height ? 1 : 0
    const oz = z < 0 ? -1 : z >= width ? 1 : 0

    x = x & (width - 1)
    z = z & (width - 1)
    y = y < 0 ? y + height : y >= height ? y - height : y

    // Pre-calculate offset for better readability and potentially better JIT optimization
    const index = (ox + 1) * 9 + (oy + 1) * 3 + (oz + 1)

    neighborFlatTallBuffer[0] = index
    neighborFlatTallBuffer[1] = x
    neighborFlatTallBuffer[2] = y
    neighborFlatTallBuffer[3] = z

    return neighborFlatTallBuffer
}

const neighborFlatBuffer = new Float32Array(4)
export function neighborIndex(x: number, y: number, z: number, width: number, height: number) {
    const ox = x < 0 ? -1 : x >= width ? 1 : 0
    const oy = y < 0 ? -1 : y >= height ? 1 : 0
    const oz = z < 0 ? -1 : z >= width ? 1 : 0

    x = x & (width - 1)
    z = z & (width - 1)
    y = y & (width - 1)

    // Pre-calculate offset for better readability and potentially better JIT optimization
    const index = (ox + 1) * 9 + (oy + 1) * 3 + (oz + 1)

    neighborFlatBuffer[0] = index
    neighborFlatBuffer[1] = x
    neighborFlatBuffer[2] = y
    neighborFlatBuffer[3] = z

    return neighborFlatBuffer
}

/**
 * Given an arbitrary position returns the chunk position that would contain it.
 */
const chunkIndexBuffer = new Float32Array(3)
export function quantizeIndex(x: number, y: number, z: number, width: number, height: number) {
    chunkIndexBuffer[0] = Math.floor(x / width) * width
    chunkIndexBuffer[1] = Math.floor(y / height) * height
    chunkIndexBuffer[2] = Math.floor(z / width) * width
    return chunkIndexBuffer
}

/**
 * Returns the local (in-chunk) position of a global position.
 * Handles negative coordinates correctly using wrapped modulo.
 */
const chunkModuloBuffer = new Float32Array(3)
const modChunkwidth = (n: number, width: number) => ((n % width) + width) % width
const modChunkHeight = (n: number, height: number) => ((n % height) + height) % height

export function wrapIndex(x: number, y: number, z: number, width: number, height: number): Float32Array {
    chunkModuloBuffer[0] = modChunkwidth(x, width)
    chunkModuloBuffer[1] = modChunkHeight(y, height)
    chunkModuloBuffer[2] = modChunkwidth(z, width)

    return chunkModuloBuffer
}

export function patchUserMaterial(material: THREE.Material, uniform: {value: number}) {
    // if (!(material instanceof THREE.MeshStandardMaterial)) return

    // const lambert = new THREE.MeshLambertMaterial()
    const lambert = new THREE.MeshLambertMaterial()
    lambert.copy(material)
    lambert.onBeforeCompile = (shader) => {
        shader.uniforms.uSkyLightStrength = uniform

        shader.fragmentShader =
            `
            uniform float uSkyLightStrength;
        ` + shader.fragmentShader

        // Boost indirectDiffuse using uSkyLightStrength
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <lights_fragment_begin>',
            `
            #include <lights_fragment_begin>

            reflectedLight.indirectDiffuse += diffuseColor.rgb * uSkyLightStrength;
        `
        )

        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <lights_fragment_end>',
            `
            #include <lights_fragment_end>

            // Add extra non-physical point light boost (like your custom shader)
            reflectedLight.indirectDiffuse += reflectedLight.directDiffuse * 0.5;
            
            // Boost direct lighting from point lights
            reflectedLight.directDiffuse *= 10.0;
        `
        )
    }

    lambert.needsUpdate = true

    return lambert
}

export const GRID_27_OFFSETS = [
    [-1, -1, -1],
    [-1, -1, 0],
    [-1, -1, 1],
    [-1, 0, -1],
    [-1, 0, 0],
    [-1, 0, 1],
    [-1, 1, -1],
    [-1, 1, 0],
    [-1, 1, 1],
    [0, -1, -1],
    [0, -1, 0],
    [0, -1, 1],
    [0, 0, -1],
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, -1],
    [0, 1, 0],
    [0, 1, 1],
    [1, -1, -1],
    [1, -1, 0],
    [1, -1, 1],
    [1, 0, -1],
    [1, 0, 0],
    [1, 0, 1],
    [1, 1, -1],
    [1, 1, 0],
    [1, 1, 1],
] as [number, number, number][]
Object.freeze(GRID_27_OFFSETS)

export const GRID_9_OFFSETS = [
    [0, 0, 0],
    [-1, 0, 0],
    [0, 0, -1],
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, -1],
    [-1, 0, 1],
    [1, 0, -1],
    [1, 0, 1],
] as [number, number, number][]
Object.freeze(GRID_9_OFFSETS)

export const GRID_8_OFFSETS = [
    [0, 1, 1],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, 0],
    [1, 1, 1],
    [1, 1, 0],
    [1, 0, 1],
    [1, 0, 0],
] as [number, number, number][]
Object.freeze(GRID_8_OFFSETS)

export const AA_DIRS = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
] as const
Object.freeze(AA_DIRS)

export const AA_DIRS_MINUS_UP = [
    [1, -1, 0],
    [-1, -1, 0],
    [0, -1, 0],
    [0, -1, 1],
    [0, -1, -1],
] as const
Object.freeze(AA_DIRS_MINUS_UP)

export const AA_DIRS_DOWN_FIRST = [
    [0, -1, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, -1],
] as const
Object.freeze(AA_DIRS_DOWN_FIRST)

export const AA_DIRS_DOWN_LAST = [
    [0, 1, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
    [0, 0, -1],
    [0, -1, 0],
] as const
Object.freeze(AA_DIRS_DOWN_FIRST)

export const AA_DIRS_MINUS_DOWN = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, -1],
] as const
Object.freeze(AA_DIRS_DOWN_FIRST)

// Helper function to determine elements needed per value for each array type
function getElementsPerValue(array: Uint8Array | Uint16Array | Int8Array | Uint32Array): number {
    if (array instanceof Uint32Array) {
        return 1
    } else if (array instanceof Uint16Array) {
        return 2 // Each Uint16 is 2 bytes, so we need 2 elements for 4 bytes
    } else {
        return 4 // Each Uint8/Int8 is 1 byte, so we need 4 elements for 4 bytes
    }
}

// Single-value encoding
export function encodeSentinelValue(value: number, array: Uint8Array | Uint16Array | Int8Array | Uint32Array): number {
    const elementsPerValue = getElementsPerValue(array)
    const startIndex = array.length - elementsPerValue

    // Create a view over the array's buffer at the right position
    const byteOffset = startIndex * (array instanceof Uint32Array ? 4 : array instanceof Uint16Array ? 2 : 1)
    const view = new DataView(array.buffer, array.byteOffset + byteOffset, 4)

    // Write the Float32 value
    view.setFloat32(0, value, true) // true = little endian

    return startIndex
}

// Single-value decoding
export function decodeSentinelValue(array: Uint8Array | Uint16Array | Int8Array | Uint32Array, startIndex?: number): number {
    const elementsPerValue = getElementsPerValue(array)
    // If startIndex not provided, assume it's at the end
    const actualStartIndex = startIndex !== undefined ? startIndex : array.length - elementsPerValue

    // Create a view starting at the given index
    const byteOffset = actualStartIndex * (array instanceof Uint32Array ? 4 : array instanceof Uint16Array ? 2 : 1)
    const view = new DataView(array.buffer, array.byteOffset + byteOffset, 4)

    // Read the Float32 value
    return view.getFloat32(0, true) // true = little endian
}

// Multi-value encoding
export function encodeSentinelValues(values: number[], array: Uint8Array | Uint16Array | Int8Array | Uint32Array): number[] {
    const elementsPerValue = getElementsPerValue(array)
    const startIndices: number[] = []
    let currentIndex = array.length - values.length * elementsPerValue

    // Process each value and store at fixed positions
    for (let i = 0; i < values.length; i++) {
        // Save the starting index
        startIndices.push(currentIndex)

        // Create a view for this value
        const byteOffset = currentIndex * (array instanceof Uint32Array ? 4 : array instanceof Uint16Array ? 2 : 1)
        const view = new DataView(array.buffer, array.byteOffset + byteOffset, 4)

        // Write the Float32 value
        view.setFloat32(0, values[i], true) // true = little endian

        // Move to the next position
        currentIndex += elementsPerValue
    }

    return startIndices
}

// Multi-value decoding with count parameter
export function decodeSentinelValues(array: Uint8Array | Uint16Array | Int8Array | Uint32Array, count: number): number[] {
    const elementsPerValue = getElementsPerValue(array)
    const values: number[] = []
    const startIndex = array.length - count * elementsPerValue

    for (let i = 0; i < count; i++) {
        const valueIndex = startIndex + i * elementsPerValue
        const byteOffset = valueIndex * (array instanceof Uint32Array ? 4 : array instanceof Uint16Array ? 2 : 1)
        const view = new DataView(array.buffer, array.byteOffset + byteOffset, 4)
        values.push(view.getFloat32(0, true)) // true = little endian
    }

    return values
}

export function rotateVector2(v: THREE.Vector2, angleRad: number): THREE.Vector2 {
    const cos = Math.cos(angleRad)
    const sin = Math.sin(angleRad)
    return new THREE.Vector2(v.x * cos - v.y * sin, v.x * sin + v.y * cos)
}

export function clamp(min: number, value: number, max: number): number {
    return Math.max(min, Math.min(value, max))
}

export class Queue {
    private buffer: Uint32Array
    private head = 0
    private tail = 0
    private capacity: number
    private size = 0

    constructor(capacity: number) {
        this.capacity = capacity
        this.buffer = new Uint32Array(capacity)
    }

    push3D(x: number, y: number, z: number): void {
        this.buffer[this.tail] = encode3(x, y, z)
        this.tail = (this.tail + 1) % this.capacity
        this.size++
    }

    shift3D(): Int16Array {
        const value = this.buffer[this.head]
        this.head = (this.head + 1) % this.capacity
        this.size--
        return decode3(value)
    }

    unshift3D(x: number, y: number, z: number): void {
        this.head = (this.head - 1 + this.capacity) % this.capacity
        this.buffer[this.head] = encode3(x, y, z)
        this.size++
    }

    pop3D(): Int16Array {
        this.tail = (this.tail - 1 + this.capacity) % this.capacity
        const value = this.buffer[this.tail]
        this.size--
        return decode3(value)
    }

    get length(): number {
        return this.size
    }

    isEmpty(): boolean {
        return this.size === 0
    }
    isNotEmpty(): boolean {
        return this.size !== 0
    }

    clear() {
        this.size = 0
        this.head = 0
        this.tail = 0
    }
}
// Encode 3 signed values (-512 to 511) and a boolean flag into 31-bit packed number
// Precomputed constants to avoid repeated arithmetic
const OFFSET = 512
const MASK = 0x3ff

export function encode3(a: number, b: number, c: number): number {
    return ((a + OFFSET) << 21) | ((b + OFFSET) << 11) | ((c + OFFSET) << 1)
}

const decode3Buffer = new Int16Array(3)

// Decode packed number into [x, y, z], store flag bit in buffer[3]
export function decode3(packed: number): Int16Array {
    decode3Buffer[0] = (packed >>> 21) - OFFSET
    decode3Buffer[1] = ((packed >>> 11) & MASK) - OFFSET
    decode3Buffer[2] = ((packed >>> 1) & MASK) - OFFSET

    return decode3Buffer
}

import {makeNoise3D} from 'open-simplex-noise'
import {IS_PLACEABLE, LOOKING_BACK, LOOKING_DOWN, LOOKING_FRONT, LOOKING_LEFT, LOOKING_RIGHT, LOOKING_UP, ROTATION_BIT_1, ROTATION_BIT_2, ROTATION_BIT_3, ROTATION_BIT_4, ROTATION_BIT_5} from './item'

const noise3d = makeNoise3D(0)
const randomArray = new Float32Array(256 * 16 * 16)
for (let y = 0; y < 256; y++)
    for (let z = 0; z < 16; z++)
        for (let x = 0; x < 16; x++) {
            const key = x + z * 16 + y * 16 * 16
            const random = ((noise3d(x * 16, y * 16, z * 16) + 1) * 0.5 * 1.4) ** 4
            randomArray[key] = random
        }
export {randomArray}

export class ExtendedSet extends Set<number> {
    public maxX = 1
    public maxY = 1
    public maxZ = 1

    public minX = 1
    public minY = 1
    public minZ = 1

    public add3D(x: number, y: number, z: number) {
        super.add(encode3(x, y, z))
        if (x > this.maxX) this.maxX = x
        if (y > this.maxY) this.maxY = y
        if (z > this.maxZ) this.maxZ = z

        if (x < this.minX) this.minX = x
        if (y < this.minY) this.minY = y
        if (z < this.minZ) this.minZ = z
        return this
    }
}
/**
 * Creates a lightweight awaitable control mechanism.
 *
 * This utility returns a tuple with:
 *   1. A function that returns a `Promise<void>` that can be awaited.
 *   2. A `step` function that resolves the current promise and prepares a new one.
 *
 * This pattern is useful when you want to pause execution (e.g. inside a loop)
 * until an external event occurs, and then continue on command.
 *
 * *Example*
 * ```ts
 * const [wait, step] = createAwaitable();
 *
 * async function runner() {
 *   while (true) {
 *     await wait(); // Wait until `step()` is called
 *     console.log('Step triggered');
 *   }
 * }
 *
 * runner();
 *
 * // Somewhere else, step through:
 * step(); // Triggers one iteration
 * step(); // Triggers the next
 * ```
 *
 * @returns {[() => Promise<void>, () => void]} A tuple:
 *   - `wait`: a function that returns the current unresolved promise.
 *   - `step`: a function that resolves the current promise and resets it.
 */
export function createAwaitable() {
    let resolveFn: (value: void) => void
    let promise = new Promise<void>((resolve) => {
        resolveFn = resolve
    })

    function step() {
        resolveFn()
        promise = new Promise<void>((resolve) => {
            resolveFn = resolve
        })
    }

    return [() => promise, step] as [() => Promise<void>, () => void]
}

/**
 * Takes an item, if its not placeable returns the item, if it's placeable returns the block without rotation.
 */
export function stripRotation(item: number) {
    if (!(item & IS_PLACEABLE)) return item

    // Create mask to clear the rotation flags
    // ROTATE_X_90 is at bit position (8 + 16) = 24
    // ROTATE_Z_90 is at bit position (9 + 16) = 25
    // ROTATE_WITH_AXIAL_FLIP is at bit position (10 + 16) = 26
    const ROTATION_FLAGS_MASK = ~(ROTATION_BIT_1 | ROTATION_BIT_2 | ROTATION_BIT_3)

    return item & ROTATION_FLAGS_MASK
}

/**
 * Takes a block, returns rotation flags.
 */
export function extractRotationFlags(block: number): number {
    // Extract only the rotation flags
    // ROTATE_X_90 is at bit position (8 + 16) = 24
    // ROTATE_Z_90 is at bit position (9 + 16) = 25
    // ROTATE_WITH_AXIAL_FLIP is at bit position (10 + 16) = 26
    const ROTATION_FLAGS_MASK = ROTATION_BIT_1 | ROTATION_BIT_2 | ROTATION_BIT_3

    return block & ROTATION_FLAGS_MASK
}

export const BLOCK_ROTATIONS = [
    {quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0), flags: LOOKING_UP}, // UP (no rotation)
    {quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI), flags: LOOKING_DOWN}, // DOWN (180° around X)
    {quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2), flags: LOOKING_RIGHT}, // RIGHT (90° around Z)
    {quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), flags: LOOKING_LEFT}, // LEFT (-90° around Z)
    {quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), flags: LOOKING_FRONT}, // FRONT (90° around X)
    {quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), flags: LOOKING_BACK}, // BACK (-90° around X)
]
for (const {quaternion} of BLOCK_ROTATIONS) {
    Object.freeze(quaternion)
}
Object.freeze(BLOCK_ROTATIONS)

/** Takes a quaternion and returns the flags closest to that quaternion */
export function quaternionToBlockRotationFlags(quaternion: THREE.Quaternion): number {
    // Transform the up vector [0, 0, -1] by the quaternion
    // TODO: Make a more generic approach to this
    const upVector = new THREE.Vector3(0, 0, -1)
    upVector.applyQuaternion(quaternion)

    // Round to nearest axis-aligned direction
    const x = Math.round(upVector.x)
    const y = Math.round(upVector.y)
    const z = Math.round(upVector.z)

    return normalToRotationFlags([x, y, z])
}

export function rotationToIndex(rotation: number): number {
    const bits = (rotation >> 24) & 0b111 // Extract 3 bits starting at position 24
    // bits pattern: 000=0, 001=1, 010=2, 011=3, 100=4, 101=5
    return bits
}

export function blockRotationToQuaternion(blockRotationFlags: number): THREE.Quaternion {
    return BLOCK_ROTATIONS[rotationToIndex(blockRotationFlags)].quaternion
}

export function normalToRotationFlags(dir: [number, number, number]): number {
    const [x, y, z] = dir

    // Encode as: axis (2 bits) + sign (1 bit)
    // y-axis (up/down): bits = 0xx
    // x-axis (right/left): bits = 1xx
    // z-axis (front/back): bits = 10x

    if (y !== 0) return y > 0 ? 0 : ROTATION_BIT_1 // up : down
    if (x !== 0) return x > 0 ? ROTATION_BIT_2 : ROTATION_BIT_1 | ROTATION_BIT_2 // right : left
    return z > 0 ? ROTATION_BIT_3 : ROTATION_BIT_1 | ROTATION_BIT_3 // front : back
}

export function pseudoRandom3D(x: number, y: number, z: number) {
    x = x & 15 // x wraps at 16 (0-15)
    y = y & 15 // y wraps at 16 (0-15)
    z = z & 15 // z wraps at 16 (0-15)
    // Simple 3D hash using large primes
    let seed = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791)

    // Mix bits (Murmur-inspired)
    seed = (seed ^ (seed >>> 13)) * 0x5bd1e995
    seed = (seed ^ (seed >>> 15)) >>> 0

    // Scale to [0, 1]
    return seed / 0xffffffff
}