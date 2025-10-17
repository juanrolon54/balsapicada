import * as THREE from 'three'

/**
 * A resizable InstancedMesh that grows capacity when needed.
 * Handles matrix updates efficiently with dirty tracking.
 */
export class GrowableInstancedMesh {
    private mesh: THREE.InstancedMesh
    private capacity: number
    private count: number = 0
    private matrices: THREE.Matrix4[]
    private dirty: Set<number>
    private initialCapacity: number
    private growthFactor: number

    constructor(geometry: THREE.BufferGeometry, material: THREE.Material, initialCapacity: number = 128, growthFactor: number = 1.5) {
        this.initialCapacity = initialCapacity
        this.growthFactor = growthFactor
        this.capacity = initialCapacity
        this.matrices = []
        this.dirty = new Set()

        this.mesh = new THREE.InstancedMesh(geometry, material, initialCapacity)
        this.mesh.count = 0

        // Pre-allocate matrix array
        for (let i = 0; i < initialCapacity; i++) {
            this.matrices.push(new THREE.Matrix4())
        }
    }

    /**
     * Add an instance at the end
     */
    add(position: THREE.Vector3, quaternion: THREE.Quaternion, scale: THREE.Vector3): number {
        const index = this.count

        if (index >= this.capacity) {
            this.grow()
        }

        this.setInstance(index, position, quaternion, scale)
        this.count++
        return index
    }

    /**
     * Update an existing instance
     */
    set(index: number, position: THREE.Vector3, quaternion: THREE.Quaternion, scale: THREE.Vector3): void {
        if (index >= this.count) {
            throw new Error(`Index ${index} out of bounds (count: ${this.count})`)
        }

        this.setInstance(index, position, quaternion, scale)
    }

    /**
     * Remove an instance by swapping with the last one
     */
    remove(index: number): void {
        if (index >= this.count) {
            throw new Error(`Index ${index} out of bounds (count: ${this.count})`)
        }

        this.count--

        if (index !== this.count) {
            // Swap with last
            const lastMatrix = this.matrices[this.count]
            this.matrices[index].copy(lastMatrix)
            this.mesh.setMatrixAt(index, this.matrices[index])
            this.dirty.add(index)
        }

        this.mesh.count = this.count
        this.dirty.delete(this.count)
    }

    /**
     * Update all dirty instances on GPU
     */
    update(): void {
        if (this.dirty.size === 0) return

        for (const index of this.dirty) {
            this.mesh.setMatrixAt(index, this.matrices[index])
        }

        this.mesh.instanceMatrix.needsUpdate = true
        this.dirty.clear()
    }

    /**
     * Get the Three.js mesh for rendering
     */
    getMesh(): THREE.InstancedMesh {
        return this.mesh
    }

    /**
     * Get current instance count
     */
    getCount(): number {
        return this.count
    }

    /**
     * Get current capacity
     */
    getCapacity(): number {
        return this.capacity
    }

    /**
     * Get the matrix for an instance (useful for reading)
     */
    getMatrix(index: number): THREE.Matrix4 {
        if (index >= this.count) {
            throw new Error(`Index ${index} out of bounds (count: ${this.count})`)
        }
        return this.matrices[index]
    }

    /**
     * Dispose of the mesh
     */
    dispose(): void {
        this.mesh.geometry.dispose()
        if (Array.isArray(this.mesh.material)) {
            this.mesh.material.forEach(m => m.dispose())
        } else {
            this.mesh.material.dispose()
        }
        this.mesh.dispose()
    }

    // Private helpers

    private setInstance(index: number, position: THREE.Vector3, quaternion: THREE.Quaternion, scale: THREE.Vector3): void {
        const matrix = this.matrices[index]
        matrix.compose(position, quaternion, scale)
        this.dirty.add(index)
    }

    private grow(): void {
        const newCapacity = Math.ceil(this.capacity * this.growthFactor)

        // Create new mesh with larger capacity
        const oldMesh = this.mesh
        this.mesh = new THREE.InstancedMesh(oldMesh.geometry, oldMesh.material, newCapacity)
        this.mesh.count = this.count

        // Copy old matrices to new mesh
        for (let i = 0; i < this.count; i++) {
            this.mesh.setMatrixAt(i, this.matrices[i])
        }

        // Extend matrix array
        for (let i = this.capacity; i < newCapacity; i++) {
            this.matrices.push(new THREE.Matrix4())
        }

        this.capacity = newCapacity

        // Mark everything as clean (already on GPU in new mesh)
        this.dirty.clear()

        // Dispose old mesh
        oldMesh.dispose()
    }
}

/**
 * Example usage:
 *
 * const geometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
 * const material = new THREE.MeshStandardMaterial({ color: 0x00ff00 });
 * const growable = new GrowableInstancedMesh(geometry, material, 1000, 1.5);
 *
 * scene.add(growable.getMesh());
 *
 * // Add instances
 * for (let i = 0; i < 500; i++) {
 *   growable.add(
 *     new THREE.Vector3(Math.random() * 100, 0, Math.random() * 100),
 *     new THREE.Quaternion(),
 *     new THREE.Vector3(1, 1, 1)
 *   );
 * }
 * growable.update();
 *
 * // Later, if you exceed capacity, it grows automatically
 * for (let i = 0; i < 600; i++) {
 *   growable.add(
 *     new THREE.Vector3(Math.random() * 100, 5, Math.random() * 100),
 *     new THREE.Quaternion(),
 *     new THREE.Vector3(1, 1, 1)
 *   );
 * }
 * growable.update();
 *
 * // In your animation loop
 * function animate() {
 *   growable.update();
 *   renderer.render(scene, camera);
 * }
 */
