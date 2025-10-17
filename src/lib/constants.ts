export const TERRAIN_CHUNK_WIDTH = 16
export const TERRAIN_CHUNK_HEIGHT = 128
export const TEXTURE_TILE_SIZE = 16
export const TEXTURE_SIZE = 1024 //4096
export const TILE_UV_SIZE = TEXTURE_TILE_SIZE / TEXTURE_SIZE
export const LIGHT_DECAY = 16
export const MIN_LIGHT_LEVEL = 16
export const GRAVITY_Y = -16
export const DETACHMENT_CHECK_LIMIT = TERRAIN_CHUNK_WIDTH * TERRAIN_CHUNK_WIDTH * TERRAIN_CHUNK_HEIGHT * 9
export const MAX_PLAYER_GRAB_FORCE = 1000
export const BLOCK_UNIT_WIDTH_SHRINKAGE = 1 / 8 + 1 / 8

export const enum SharedBody {
    translationX,
    translationY,
    translationZ,
    rotationX,
    rotationY,
    rotationZ,
    rotationW,
    linvelX,
    linvelY,
    linvelZ,
    angvelX,
    angvelY,
    angvelZ,
}
export const SharedBodySize = 13

export const enum SharedPlayer {
    userMovementX = 13,
    userMovementY,
    userMovementZ,
    raycastOriginX,
    raycastOriginY,
    raycastOriginZ,
    raycastDirX,
    raycastDirY,
    raycastDirZ,
    raycastHitFlag,
    raycastHitPointX,
    raycastHitPointY,
    raycastHitPointZ,
    raycastHitNormalX,
    raycastHitNormalY,
    raycastHitNormalZ,
    raycastHitRigidbdoyFlag,
    raycastHitRigidbdoyHandle,
    pickupShapecastFlag,
    pickupShapecastRigidbodyHandle,
}
export const SharedPlayerSize = 33

export const enum SharedJoint {
    anchor1X,
    anchor1Y,
    anchor1Z,
    anchor2X,
    anchor2Y,
    anchor2Z,
}

export const enum SharedBBox {
    minX = 1,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
}

export const MAX_STACKABLE_ITEM_AMOUNT = 64