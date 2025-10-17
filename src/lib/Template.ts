import * as THREE from 'three'

export class Template {
    private currentMaterial: number = 0
    private relative: boolean = true
    private position: THREE.Vector3Like = {x: 0, y: 0, z: 0}

    public blocks: {position: THREE.Vector3Like; type: number}[] = []
    public bounds = {
        min: {x: Infinity, y: Infinity, z: Infinity},
        max: {x: -Infinity, y: -Infinity, z: -Infinity},
    }

    public material(material: number) {
        this.currentMaterial = material
        return this
    }

    public mode(mode: 'relative' | 'absolute') {
        this.relative = mode === 'relative'
        return this
    }

    private getTargetPosition(x: number, y: number, z: number): THREE.Vector3Like {
        return this.relative ? {x: this.position.x + x, y: this.position.y + y, z: this.position.z + z} : {x, y, z}
    }

    public goto(x: number, y: number, z: number) {
        this.position = this.getTargetPosition(x, y, z)
        return this
    }

    public line(x: number, y: number, z: number) {
        const target = this.getTargetPosition(x, y, z)

        // Bresenham's 3D line algorithm to interpolate the path
        const dx = Math.abs(target.x - this.position.x)
        const dy = Math.abs(target.y - this.position.y)
        const dz = Math.abs(target.z - this.position.z)
        const sx = this.position.x < target.x ? 1 : -1
        const sy = this.position.y < target.y ? 1 : -1
        const sz = this.position.z < target.z ? 1 : -1
        let err1, err2

        let x0 = this.position.x
        let y0 = this.position.y
        let z0 = this.position.z

        if (dx >= dy && dx >= dz) {
            err1 = dy - dx / 2
            err2 = dz - dx / 2
            while (x0 !== target.x) {
                this.blocks.push({position: {x: x0, y: y0, z: z0}, type: this.currentMaterial})
                if (err1 > 0) {
                    y0 += sy
                    err1 -= dx
                }
                if (err2 > 0) {
                    z0 += sz
                    err2 -= dx
                }
                err1 += dy
                err2 += dz
                x0 += sx
            }
        } else if (dy >= dx && dy >= dz) {
            err1 = dx - dy / 2
            err2 = dz - dy / 2
            while (y0 !== target.y) {
                this.blocks.push({position: {x: x0, y: y0, z: z0}, type: this.currentMaterial})
                if (err1 > 0) {
                    x0 += sx
                    err1 -= dy
                }
                if (err2 > 0) {
                    z0 += sz
                    err2 -= dy
                }
                err1 += dx
                err2 += dz
                y0 += sy
            }
        } else {
            err1 = dx - dz / 2
            err2 = dy - dz / 2
            while (z0 !== target.z) {
                this.blocks.push({position: {x: x0, y: y0, z: z0}, type: this.currentMaterial})
                if (err1 > 0) {
                    x0 += sx
                    err1 -= dz
                }
                if (err2 > 0) {
                    y0 += sy
                    err2 -= dz
                }
                err1 += dx
                err2 += dy
                z0 += sz
            }
        }

        this.blocks.push({position: {x: target.x, y: target.y, z: target.z}, type: this.currentMaterial})
        this.position = target

        return this
    }

    public box(x: number, y: number, z: number) {
        const target = this.getTargetPosition(x, y, z)
        const minX = Math.min(this.position.x, target.x)
        const maxX = Math.max(this.position.x, target.x)
        const minY = Math.min(this.position.y, target.y)
        const maxY = Math.max(this.position.y, target.y)
        const minZ = Math.min(this.position.z, target.z)
        const maxZ = Math.max(this.position.z, target.z)

        for (let i = minX; i <= maxX; i++) {
            for (let j = minY; j <= maxY; j++) {
                for (let k = minZ; k <= maxZ; k++) {
                    this.blocks.push({position: {x: i, y: j, z: k}, type: this.currentMaterial})
                }
            }
        }

        this.position = target
        return this
    }

    public recompute() {
        if (this.blocks.length === 0) {
            this.bounds = {
                min: {x: 0, y: 0, z: 0},
                max: {x: 0, y: 0, z: 0},
            }
            return this
        }

        this.bounds = this.blocks.reduce(
            (acc, {position}) => {
                acc.min.x = Math.min(acc.min.x, position.x)
                acc.min.y = Math.min(acc.min.y, position.y)
                acc.min.z = Math.min(acc.min.z, position.z)

                acc.max.x = Math.max(acc.max.x, position.x)
                acc.max.y = Math.max(acc.max.y, position.y)
                acc.max.z = Math.max(acc.max.z, position.z)

                return acc
            },
            {
                min: {x: Infinity, y: Infinity, z: Infinity},
                max: {x: -Infinity, y: -Infinity, z: -Infinity},
            }
        )

        return this
    }
}
