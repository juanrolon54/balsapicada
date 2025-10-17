import * as THREE from 'three'
import {MIN_LIGHT_LEVEL, TERRAIN_CHUNK_WIDTH} from './constants'

export const map = await new THREE.TextureLoader().loadAsync('/blocks.png')
map.magFilter = THREE.NearestFilter
map.minFilter = THREE.NearestFilter
map.wrapS = THREE.RepeatWrapping
map.wrapT = THREE.RepeatWrapping
map.needsUpdate = true

const vertexShader = /*glsl*/ `
precision lowp float;

in uvec2 packed;
uniform float uTransform;

// Trilinear interpolation uniforms
uniform float uCubeLightLevels[8]; // 8 corner light levels
uniform vec3 uCubeSize; // Size of the cube (e.g., 16.0 for 16x16x16)
uniform vec3 uCubeSizeOffset; // Offset of size of the cube

out vec2 vUv;
out float vLight;
out vec3 vWorldPosition;
out vec3 vNormal;
out vec3 vLocalPosition; // Add this for trilinear interpolation
out float vTrilinearLight; // Add this varying

float trilinearInterpolation(vec3 position, vec3 cubeSize, float lightLevels[8]) {
    vec3 t = (position-uCubeSizeOffset) / cubeSize;
    t = clamp(t, 0.0, 1.0);

    float c00 = mix(lightLevels[0], lightLevels[1], t.x);
    float c01 = mix(lightLevels[4], lightLevels[5], t.x);
    float c10 = mix(lightLevels[2], lightLevels[3], t.x);
    float c11 = mix(lightLevels[6], lightLevels[7], t.x);

    float c0 = mix(c00, c10, t.y);
    float c1 = mix(c01, c11, t.y);

    return mix(c0, c1, t.z);
}

vec3 decodeNormal(uint encoded) {
    if (encoded == 0u) return vec3(1.0, 0.0, 0.0);
    if (encoded == 1u) return vec3(-1.0, 0.0, 0.0);
    if (encoded == 2u) return vec3(0.0, 1.0, 0.0);
    if (encoded == 3u) return vec3(0.0, -1.0, 0.0);
    if (encoded == 4u) return vec3(0.0, 0.0, 1.0);
    if (encoded == 5u) return vec3(0.0, 0.0, -1.0);
    return vec3(0.0, 1.0, 0.0);
}

void main() {
    uint uint1 = packed.x;
    float px = float(uint1 & 0x3FFu);
    float py = float((uint1 >> 10u) & 0x3FFu);
    float pz = float((uint1 >> 20u) & 0x3FFu);
    
    vec3 position = vec3(px, py, pz);
    
    uint uint2 = packed.y;
    float u = float(uint2 & 0x1FFu);           // Extract 9 bits (0-511)
    float v = float((uint2 >> 9u) & 0x1FFu);   // Extract 9 bits (0-511)
    uint normalEncoded = (uint2 >> 18u) & 0xFu; // Extract 4 bits
    uint light = (uint2 >> 22u) & 0x3FFu;      // Extract 10 bits (0-1023)
    
    vec3 normal = decodeNormal(normalEncoded);
    vNormal = normal;
    
    vec3 transformed = position * uTransform;
    
    vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
    vWorldPosition = worldPosition.xyz;
    
    // Pass the local position for trilinear interpolation
    vLocalPosition = transformed;

    // Trilinear light calculation
    vTrilinearLight = trilinearInterpolation(transformed, uCubeSize, uCubeLightLevels);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
    
    float tileSize = 16.0;
    float atlasSize = 1024.0;
    float tileUVSize = tileSize / atlasSize;
    
    vec2 tileCoords = vec2(u, v + 1.0);

    vUv = tileCoords * tileUVSize;
    
    // Detect which axis has the slab (odd position value)
    bool isSlabY = mod(position.y, 2.0) == 1.0;
    bool isSlabX = mod(position.x, 2.0) == 1.0;
    bool isSlabZ = mod(position.z, 2.0) == 1.0;

    // Adjust UV based on which face we're rendering
    // If the face normal is perpendicular to the slab axis, it's a thin face
    if (abs(normal.y) < 0.1 && isSlabY) {
        // Y-axis slab, rendering side face (thin face)
        vUv.y -= tileUVSize * 0.5;
    }
    if (abs(normal.x) < 0.1 && isSlabX) {
        // X-axis slab, rendering YZ face (thin face)
        vUv.y -= tileUVSize * 0.5;
    }
    if (abs(normal.z) < 0.1 && isSlabZ) {
        // Z-axis slab, rendering XY face (thin face)
        vUv.y -= tileUVSize * 0.5;
    }

    
    vLight = float(light) / 255.0;
}`

const fragmentShader = /*glsl*/ `
precision lowp float;

uniform sampler2D map;
uniform float uSkyLightStrength;

// Point light uniforms
uniform vec3 uPointLightPositions[64];
uniform vec3 uPointLightColors[64];
uniform float uPointLightIntensities[64];
uniform float uPointLightRanges[64];
uniform int uPointLightCount;

uniform float uUseTrilinear; // 0.0 = use vertex light, 1.0 = use trilinear
uniform float uMinLight;

// Input from vertex shader
in vec2 vUv;
in float vLight;
in vec3 vWorldPosition;
in vec3 vLocalPosition;

in float vTrilinearLight;

float manhattanDistance(vec3 a) {
    return abs(a.x) + abs(a.y) + abs(a.z);
}

void main() {
    vec4 diffuseColor = texture(map, vUv);
    
    // Calculate the final light level
    float finalLight;
    if (uUseTrilinear > 0.5) {
        finalLight = max(uMinLight, vTrilinearLight * vLight) /255.0 ;
    } else {
        finalLight = vLight;
    }
    
    // Add point light contributions
    vec3 pointLightContribution = vec3(0.0);
    
    // Change this in the future
    for (int i = 0; i < 1; i++) {
        if (i >= uPointLightCount) break;

        vec3 lightPos = uPointLightPositions[i];
        vec3 lightColor = uPointLightColors[i];
        float lightIntensity = uPointLightIntensities[i];
        float lightRange = uPointLightRanges[i];
        
        vec3 delta = lightPos - vWorldPosition;

        // Blend between Euclidean and Manhattan
        float distance = mix(
            length(delta),                            // rounded
            abs(delta.x) + abs(delta.y) + abs(delta.z), // diamond
            0.7                                       // tweak this blend factor
        );

        if (distance > lightRange) continue;

        float falloff = 1.0 - (distance / lightRange);
        falloff = max(falloff, 0.0);

        float attenuation = falloff * falloff * lightIntensity;

        pointLightContribution += lightColor * attenuation;
    }

    // Calculate base lighting
    vec3 baseLighting = max(pointLightContribution, max(uMinLight/255.0, finalLight * uSkyLightStrength));
    
    // Get world-space normal for directional shading
    vec3 dFdxPos = dFdx(vWorldPosition);
    vec3 dFdyPos = dFdy(vWorldPosition);
    vec3 worldNormal = normalize(cross(dFdxPos, dFdyPos));
    
    // Apply smooth directional shading to all geometry
    float directionalFactor = 1.0;
    
    // Calculate lighting strength to fade out directional shading in dark areas
    float lightingStrength = max(pointLightContribution.r, max(pointLightContribution.g, max(pointLightContribution.b, max(uMinLight/255.0, finalLight * uSkyLightStrength))));
    float directionalStrength = smoothstep(0.0, 0.3, lightingStrength); // Fade out between 0.0 and 0.3 lighting
    
    // Apply darkening based on how much the normal points in each direction
    // Y- (downward): darken the most
    float downwardFactor = max(0.0, -worldNormal.y);
    directionalFactor *= (1.0 - downwardFactor * 0.24 * directionalStrength); // 0.24 strength for bottom darkening
    
    // X+ and X- (sides): darken slightly
    float sideFactor = abs(worldNormal.x);
    directionalFactor *= (1.0 - sideFactor * 0.1 * directionalStrength); // 0.1 strength for side darkening
    
    // Z+ and Z- (front/back): darken slightly  
    float frontBackFactor = abs(worldNormal.z);
    directionalFactor *= (1.0 - frontBackFactor * 0.17 * directionalStrength); // 0.17 strength for front/back darkening
    
    vec3 finalColor = diffuseColor.rgb * baseLighting * directionalFactor;
    
    // Handle different transparency types
    float finalAlpha = diffuseColor.a;
 
    pc_fragColor = vec4(finalColor, finalAlpha);
}`

const uniforms = {
    uSkyLightStrength: {value: 1.0},
    uTransform: {value: 0.5},

    // Point light uniforms
    uPointLightPositions: {value: new Array(64).fill(null).map(() => new THREE.Vector3())},
    uPointLightColors: {value: new Array(64).fill(null).map(() => new THREE.Vector3(1, 1, 1))},
    uPointLightIntensities: {value: new Array(64).fill(0)},
    uPointLightRanges: {value: new Array(64).fill(16)},
    uPointLightCount: {value: 0},
    uMinLight: {value: MIN_LIGHT_LEVEL},

    // Trilinear interpolation uniforms
    uCubeLightLevels: {value: new Array(8).fill(255)}, // Default to max uint8 value
    uCubeSize: {value: new THREE.Vector3(TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_WIDTH)}, // Default cube size (16x16x16)
    uCubeSizeOffset: {value: new THREE.Vector3(0, 0, 0)}, // Default cube size (16x16x16)
    uUseTrilinear: {value: 0.0}, // Default to vertex lighting
}

export const blocksMaterial = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
        map: {value: map},
        ...uniforms,
    },
    // glslVersion: THREE.GLSL3,
    transparent: false,
    side: THREE.FrontSide,
})

// Water material - same shader but with transparency for water blocks
export const waterMaterial = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
        map: {value: map},
        ...uniforms,
    },
    // glslVersion: THREE.GLSL3,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
}) as THREE.ShaderMaterial 

// Helper function to update point lights for both materials
const worldPosition = new THREE.Vector3()
export function updatePointLights(material: THREE.ShaderMaterial, pointLights: THREE.PointLight[]): void {
    const maxLights = 64
    const count = Math.min(pointLights.length, maxLights)

    // Update count
    material.uniforms.uPointLightCount.value = count

    // Update each light's data
    for (let i = 0; i < count; i++) {
        const light = pointLights[i]

        // Get world position (handles parented lights automatically)
        light.updateMatrixWorld(true)
        light.getWorldPosition(worldPosition)

        // Make sure we're setting the values correctly
        material.uniforms.uPointLightPositions.value[i].set(worldPosition.x, worldPosition.y, worldPosition.z)

        // Color
        material.uniforms.uPointLightColors.value[i].set(light.color.r, light.color.g, light.color.b)

        // Intensity
        material.uniforms.uPointLightIntensities.value[i] = light.intensity

        // Range/Distance (Three.js uses 'distance' property, default to 16 if 0)
        const range = light.distance > 0 ? light.distance : 16
        material.uniforms.uPointLightRanges.value[i] = range
    }

    // Clear unused slots
    for (let i = count; i < maxLights; i++) {
        material.uniforms.uPointLightIntensities.value[i] = 0
    }

    // Mark uniforms as needing update
    //@ts-ignore
    material.uniforms.uPointLightPositions.needsUpdate = true
    //@ts-ignore
    material.uniforms.uPointLightColors.needsUpdate = true
    //@ts-ignore
    material.uniforms.uPointLightIntensities.needsUpdate = true
    //@ts-ignore
    material.uniforms.uPointLightRanges.needsUpdate = true
    //@ts-ignore
    material.uniforms.uPointLightCount.needsUpdate = true
}

// Helper function to update both materials at once
export function updateAllMaterials(pointLights: THREE.PointLight[]): void {
    updatePointLights(blocksMaterial, pointLights)
    updatePointLights(waterMaterial, pointLights)
}

export function createNewBlocksMaterial() {
    return new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
            map: {value: map},
            ...uniforms,
        },
        transparent: false,
        side: THREE.FrontSide,
    })
}
// Example usage:
/*
// Create some point lights
const pointLight1: THREE.PointLight = new THREE.PointLight(0xff4444, 2, 12);
pointLight1.position.set(10, 5, 10);

const pointLight2: THREE.PointLight = new THREE.PointLight(0x4444ff, 1.5, 8);
pointLight2.position.set(-5, 3, -5);

const pointLights: THREE.PointLight[] = [pointLight1, pointLight2];

// Update the shader with your lights (call this each frame or when lights change)
updatePointLights(blocksMaterial, pointLights);
*/
