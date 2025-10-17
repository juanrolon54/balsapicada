import {Block} from '../item'
import {Template} from '../Template'
import {pseudoRandom3D} from '../utils'

export const tree = new Template()
    .mode('relative')

    .material(6) // log
    .line(0, 10, 0) // tree trunk

    .material(8) // leaves
    .goto(-2, 0, -2) // start from outside
    .box(5, 3, 5) // la copa del arbol (nose ingles)
    .goto(-4, 0, -4)
    .box(3, 3, 3)

    .recompute() // compuciona cosas

const values1 = [-3, -2, -1, 1, 2]
export class Tree extends Template {
    constructor(position: {x: number; y: number; z: number}, options?: {height?: number}) {
        options ??= {}
        const height = options.height ?? 8
        super()

        this.mode('relative')
            .goto(position.x, position.y, position.z)
            .goto(0, height - 2, 0)
            .material(Block.OAK_LEAVES)
            .goto(-2, 0, -2) // start from outside
            .box(4, 1, 4) // la copa del arbol (nose ingles)
            .goto(-3, 0, -3)
            .box(2, 2, 2)

        const leaves = this.blocks.filter((block) => block.position.z !== position.z && block.position.x !== position.x)
        const leavesUp = leaves.filter((block) => block.position.y === position.y + height + 1)
        const leavesMiddle = leaves.filter((block) => block.position.y === position.y + height - 1)
        const leavesDown = leaves.filter((block) => block.position.y === position.y + height - 2)

        leavesUp[Math.floor(pseudoRandom3D(position.x, position.y, position.z) * leavesUp.length)].type = 0
        leavesUp[Math.floor(pseudoRandom3D(position.x, position.y, position.z) * leavesUp.length)].type = 0
        leavesMiddle[Math.floor(pseudoRandom3D(position.x, position.y, position.z) * leavesMiddle.length)].type = 0
        leavesMiddle[Math.floor(pseudoRandom3D(position.x, position.y, position.z) * leavesMiddle.length)].type = 0
        leavesDown[Math.floor(pseudoRandom3D(position.x, position.y, position.z) * leavesDown.length)].type = 0

        this.mode('absolute')
            .goto(position.x, position.y, position.z)
            .mode('relative')
            .material(Block.OAK_LOG)
            .line(0, height, 0) // tree trunk

            .mode('absolute')
            .goto(position.x, position.y, position.z)
            .mode('relative')
            .material(Block.DIRT)
            .box(0, 0, 0)

            .recompute() // compuciona cosas
    }
}
