/**
 * Is a block, not a tool or material. Can form part of chunk.blocks, basically.
 * */
export const IS_PLACEABLE = 1 << (0 + 16)

// BLOCK FLAGS

/**
 * Has higher collider density, thus is heavier and also will sink.
 */
export const IS_HEAVY = 1 << (1 + 16)

/**
 * Doesn't mean it wont sink, but rather it floats better.
 */
export const IS_EXTRA_BUOYANT = 1 << (2 + 16)

/*
 Example:

 IS_HEAVY IS_EXTRA_BUOYANT MATERIAL

 YES      NO               STONE,  sinks fast.
 YES      YES              DIRT,   sinks slowly.
 NO       NO               LEAVES, floats poorly, you wouldn't make a boat out of leaves.
 NO       YES              WOOD,   you would absolutely make a boat out of wood.
*/

/**
 * Is a slab, half a block.
 */
export const IS_SLAB = 1 << (3 + 16)

/**
 * Is a fluid, thus expands. And also has a sensor collider.
 */
export const IS_FLUID = 1 << (4 + 16)

/**
 * Lets light trough. Like water or glass. Also is rendered with double side mesh.
 */
export const IS_TRANSPARENT = 1 << (5 + 16)

/**
 * Doesn't generate contact events, only intersections. Thus is suitable for grass or decorative blocks.
 */
export const IS_NON_COLLIDABLE = 1 << (6 + 16)

/**
 * Requries special handling via instanced meshes. Useful for decoration blocks.
 */
export const IS_INSTANCED_GEOMETRY = 1 << (7 + 16)

/*
 ________________ Up to 5 Bit Rotations ________________
*/

export const ROTATION_BIT_1 = 1 << (8 + 16)
export const ROTATION_BIT_2 = 1 << (9 + 16)
export const ROTATION_BIT_3 = 1 << (10 + 16)
export const ROTATION_BIT_4 = 1 << (11 + 16)
export const ROTATION_BIT_5 = 1 << (12 + 16)

// Sequential bit rotation
export const LOOKING_UP = 0
export const LOOKING_DOWN = ROTATION_BIT_1  
export const LOOKING_RIGHT = ROTATION_BIT_2 
export const LOOKING_LEFT = ROTATION_BIT_1 | ROTATION_BIT_2  
export const LOOKING_FRONT = ROTATION_BIT_3  
export const LOOKING_BACK = ROTATION_BIT_1 | ROTATION_BIT_3 

/**
 * An enum containing default block definitions.
 */
export enum Block {
    /**
     * Does't account for rendering, physics, absolutely nothing. Is not really air, is void.
     */
    AIR = 0,
    GRASS = 1 | IS_PLACEABLE | IS_HEAVY | IS_EXTRA_BUOYANT,
    DIRT = 2 | IS_PLACEABLE | IS_HEAVY | IS_EXTRA_BUOYANT,
    LIMESTONE = 3 | IS_PLACEABLE | IS_HEAVY,
    WATER = 4 | IS_FLUID | IS_TRANSPARENT,
    SAND = 5 | IS_PLACEABLE | IS_HEAVY | IS_EXTRA_BUOYANT,
    OAK_LOG = 6 | IS_PLACEABLE | IS_EXTRA_BUOYANT,
    OAK_PLANKS = 7 | IS_PLACEABLE | IS_EXTRA_BUOYANT | IS_SLAB,
    OAK_LEAVES = 8 | IS_PLACEABLE,
    DIRTY_LIMESTONE = 9 | IS_PLACEABLE | IS_HEAVY,
    DEBUG = 63 | IS_PLACEABLE,
}
