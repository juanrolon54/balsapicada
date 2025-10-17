import * as THREE from 'three'
import {MIN_LIGHT_LEVEL} from './constants'
import {clamp} from './utils'

// Vertex shader - simple setup for skybox
const skyVertexShader = `
varying vec3 vWorldPosition;
varying vec3 vDirection;

void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    vDirection = normalize(position);
    
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z = gl_Position.w; // Force to far plane
}
`

// Fragment shader - dramatic day/night cycle with visible sun and rotating stars
const skyFragmentShader = `
uniform float uTime; // 0.0 to 1.0 day cycle
uniform vec3 uSunPosition;
uniform float uSunSize;
uniform vec3 uSunColor;
uniform vec3 uMoonColor;
uniform float uMoonSize;
uniform float uStarRotation; // Star field rotation angle

// Sky colors for different times
uniform vec3 uDayTopColor;
uniform vec3 uDayBottomColor;
uniform vec3 uSunsetTopColor;
uniform vec3 uSunsetBottomColor;
uniform vec3 uNightTopColor;
uniform vec3 uNightBottomColor;

varying vec3 vWorldPosition;
varying vec3 vDirection;

// Simple noise for stars
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// Rotate a 2D point around the origin
vec2 rotate2D(vec2 p, float angle) {
    float s = sin(angle);
    float c = cos(angle);
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

vec3 getSkyColor(float time, float height) {
    vec3 topColor, bottomColor;
    
    if (time < 0.23) {
        // Night (0.0 - 0.23) - much longer night
        topColor = uNightTopColor;
        bottomColor = uNightBottomColor;
    } else if (time < 0.25) {
        // Dawn transition (0.23 - 0.25) - very short dawn
        float t = (time - 0.23) / 0.005;
        topColor = mix(uNightTopColor, uSunsetTopColor, smoothstep(0.0, 1.0, t));
        bottomColor = mix(uNightBottomColor, uSunsetBottomColor, smoothstep(0.0, 1.0, t));
    } else if (time < 0.27) {
        // Sunrise (0.25 - 0.27) - very short sunrise
        float t = (time - 0.25) / 0.005;
        topColor = mix(uSunsetTopColor, uDayTopColor, smoothstep(0.0, 1.0, t));
        bottomColor = mix(uSunsetBottomColor, uDayBottomColor, smoothstep(0.0, 1.0, t));
    } else if (time < 0.73) {
        // Day (0.27 - 0.73) - longer day
        topColor = uDayTopColor;
        bottomColor = uDayBottomColor;
    } else if (time < 0.75) {
        // Sunset start (0.73 - 0.75) - very short sunset start
        float t = (time - 0.73) / 0.005;
        topColor = mix(uDayTopColor, uSunsetTopColor, smoothstep(0.0, 1.0, t));
        bottomColor = mix(uDayBottomColor, uSunsetBottomColor, smoothstep(0.0, 1.0, t));
    } else if (time < 0.755) {
        // Sunset (0.75 - 0.77) - very short sunset
        topColor = uSunsetTopColor;
        bottomColor = uSunsetBottomColor;
    } else {
        // Dusk to night (0.77 - 1.0) - longer night transition
        float t = (time - 0.77) / 0.005;
        topColor = mix(uSunsetTopColor, uNightTopColor, smoothstep(0.0, 1.0, t));
        bottomColor = mix(uSunsetBottomColor, uNightBottomColor, smoothstep(0.0, 1.0, t));
    }
    
    // Create gradient from bottom to top
    float gradient = clamp((height + 0.2) * 1.2, 0.0, 1.0);
    return mix(bottomColor, topColor, gradient);
}

void main() {
    vec3 direction = normalize(vDirection);
    float height = direction.y;
    
    // Get base sky color
    vec3 skyColor = getSkyColor(uTime, height);
    
    // Calculate sun position and visibility
    vec3 sunDir = normalize(uSunPosition);
    
    // Fixed square sun - use angular distance instead of screen projection
    vec3 sunRight = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)));
    vec3 sunUp = normalize(cross(sunRight, sunDir));
    
    float sunDotX = abs(dot(direction - sunDir, sunRight));
    float sunDotY = abs(dot(direction - sunDir, sunUp));
    float sunMask = step(sunDotX, uSunSize) * step(sunDotY, uSunSize);
    
    // Only show sun when it's above horizon and during day times
    float sunAboveHorizon = step(0.0, sunDir.y);
    
    // Sun visibility: gradual fade in/out over longer periods
    float sunVisibility = 0.0;
    if (uTime >= 0.15 && uTime <= 0.85) {
        sunVisibility = sunAboveHorizon;
        // Much longer, smoother fade periods
        if (uTime < 0.35) {
            // Fade in from 0.15 to 0.35 (longer sunrise period)
            sunVisibility *= smoothstep(0.15, 0.35, uTime);
        } else if (uTime > 0.65) {
            // Fade out from 0.65 to 0.85 (longer sunset period)
            sunVisibility *= smoothstep(0.85, 0.65, uTime);
        }
        
        // Additional smooth fade based on sun height above horizon
        float horizonFade = smoothstep(-0.1, 0.1, sunDir.y);
        sunVisibility *= horizonFade;
    }
    
    // Sun glow effect (only when sun is visible and above horizon)
    float sunDistance = distance(direction, sunDir);
    float sunGlow = (1.0 - smoothstep(0.0, 0.4, sunDistance)) * sunAboveHorizon;
    sunGlow = pow(sunGlow, 3.0);
    
    // Moon position (opposite of sun)
    vec3 moonDir = -sunDir;
    
    // Fixed square moon - same technique as sun
    vec3 moonRight = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
    vec3 moonUp = normalize(cross(moonRight, moonDir));
    
    float moonDotX = abs(dot(direction - moonDir, moonRight));
    float moonDotY = abs(dot(direction - moonDir, moonUp));
    float moonMask = step(moonDotX, uMoonSize) * step(moonDotY, uMoonSize);
    
    // Only show moon when it's above horizon and during night
    float moonAboveHorizon = step(0.0, moonDir.y);
    
    // Moon visibility: gradual fade in/out over longer periods
    float moonVisibility = 0.0;
    if (uTime <= 0.35 || uTime >= 0.65) {
        moonVisibility = moonAboveHorizon;
        // Much smoother, longer fade periods
        if (uTime <= 0.35 && uTime >= 0.15) {
            // Fade out from 0.15 to 0.35 (dawn period)
            moonVisibility *= smoothstep(0.35, 0.15, uTime);
        } else if (uTime >= 0.65 && uTime <= 0.85) {
            // Fade in from 0.65 to 0.85 (dusk period)
            moonVisibility *= smoothstep(0.65, 0.85, uTime);
        } else if (uTime <= 0.15 || uTime >= 0.85) {
            // Fully visible during deep night
            moonVisibility *= 1.0;
        }
        
        // Additional smooth fade based on moon height above horizon
        float horizonFade = smoothstep(-0.1, 0.1, moonDir.y);
        moonVisibility *= horizonFade;
    }
    
    // Add rotating stars during night
    vec3 finalColor = skyColor;
    if (uTime < 0.3 || uTime > 0.7) {
        // Use the same UV mapping approach as Godot for proper star distribution
        // Project the sky direction onto a 2D plane (like Godot's EYEDIR.xz / sqrt(EYEDIR.y))
        vec2 skyUV = direction.xz / sqrt(abs(direction.y) + 0.01);
        
        // Rotate the UV coordinates using the same method as Godot
        float cosR = cos(uStarRotation);
        float sinR = sin(uStarRotation);
        
        vec2 rotatedStarUV = vec2(
            skyUV.x * cosR - skyUV.y * sinR,
            skyUV.x * sinR + skyUV.y * cosR
        );
        
        // Scale for star density
        rotatedStarUV *= 50.0;
        
        // Use the 2D hash on the rotated UV coordinates
        float starField = hash(floor(rotatedStarUV));
        float starBrightness = 0.0;
        
        if (uTime < 0.25 || uTime > 0.75) {
            starBrightness = 1.0;
        } else if (uTime < 0.3) {
            starBrightness = smoothstep(0.3, 0.25, uTime);
        } else if (uTime > 0.7) {
            starBrightness = smoothstep(0.7, 0.75, uTime);
        }
        
        // Only show stars above horizon and not too close to sun/moon
        if (starField > 0.998 && direction.y > 0.1) {
            // Dim stars near sun and moon (using original direction for proximity)
            float sunProximity = 1.0 - smoothstep(0.1, 0.3, distance(direction, sunDir));
            float moonProximity = 1.0 - smoothstep(0.1, 0.3, distance(direction, moonDir));
            float celestialDimming = 1.0 - max(sunProximity * sunVisibility, moonProximity * moonVisibility);
            
            finalColor += vec3(1.0) * starBrightness * 0.8 * celestialDimming;
        }
    }
    
    // Apply sun glow (warm orange during sunset)
    if (sunVisibility > 0.0) {
        vec3 glowColor = uSunColor;
        if (uTime > 0.6 && uTime < 0.8) {
            // Extra warm during sunset
            glowColor = mix(uSunColor, vec3(1.0, 0.4, 0.1), 0.7);
        }
        finalColor = mix(finalColor, glowColor, sunGlow * sunVisibility * 0.3);
    }
    
    // Add sun disk
    finalColor = mix(finalColor, uSunColor, sunMask * sunVisibility);
    
    // Add moon
    finalColor = mix(finalColor, uMoonColor, moonMask * moonVisibility);
    
    // Boost contrast and saturation
    finalColor = pow(finalColor, vec3(0.9));
    
    gl_FragColor = vec4(finalColor, 1.0);
}
`

// Create the sky material with dramatic colors
export const skyMaterial = new THREE.ShaderMaterial({
    vertexShader: skyVertexShader,
    fragmentShader: skyFragmentShader,
    uniforms: {
        uTime: {value: 0.5}, // Start at noon
        uSunPosition: {value: new THREE.Vector3(0, 1, 0)},
        uSunSize: {value: 0.08}, // Bigger for pixelated square effect
        uMoonSize: {value: 0.06}, // Bigger moon too
        uStarRotation: {value: 0.0}, // Star field rotation

        // Dramatic color palette
        uSunColor: {value: new THREE.Color('#FFF8DC')},
        uMoonColor: {value: new THREE.Color('#E6E6FA')},

        // Day colors (bright blue sky)
        uDayTopColor: {value: new THREE.Color('#4A90E2')}, // Bright blue
        uDayBottomColor: {value: new THREE.Color('#87CEEB')}, // Light sky blue

        // Sunset colors (orange/pink)
        uSunsetTopColor: {value: new THREE.Color('#FF6B35')}, // Orange
        uSunsetBottomColor: {value: new THREE.Color('#FFE135')}, // Yellow

        // Night colors (very dark)
        uNightTopColor: {value: new THREE.Color('#0B1426')}, // Dark navy
        uNightBottomColor: {value: new THREE.Color('#1a1a2e')}, // Slightly lighter dark
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
})

// Create sky geometry
const skyGeometry = new THREE.SphereGeometry(1000, 32, 32)

// TypeScript types
interface SkyMesh extends THREE.Mesh {
    material: THREE.ShaderMaterial
}

// Create the skybox
export function createSkybox(scene: THREE.Scene): SkyMesh {
    const skyMesh = new THREE.Mesh(skyGeometry, skyMaterial) as SkyMesh
    skyMesh.renderOrder = -1000
    scene.add(skyMesh)
    return skyMesh
}

// Helper function to update time with dramatic changes and rotating stars
export function updateSkyTime(timeS: number, skyMesh: SkyMesh): number {
    const DAY_MS = 60 * 60 * 24
    const timeOfDay = (timeS % DAY_MS) / DAY_MS

    // Calculate sun position - proper arc that matches visibility windows
    // 0.0 = midnight, 0.25 = 6am (sunrise), 0.5 = noon, 0.75 = 6pm (sunset), 1.0 = midnight
    const sunAngle = timeOfDay * Math.PI * 2 - Math.PI // -π to π

    // Sun follows realistic arc: rises in east, peaks at south, sets in west
    const sunHeight = Math.cos(sunAngle) // +1 at noon, -1 at midnight
    const sunX = Math.sin(sunAngle) // 0 at noon, +1 at 6pm, -1 at 6am
    const sunZ = 0.2 // Slight south bias

    const sunPosition = new THREE.Vector3(sunX, sunHeight, sunZ).normalize()

    // Calculate star rotation - stars follow the same celestial rotation as sun/moon
    // The star field rotates with the celestial sphere, not just around Y-axis
    const starRotation = timeOfDay * Math.PI * 2 // Same rotation as celestial bodies

    // Update shader uniforms
    skyMaterial.uniforms.uTime.value = timeOfDay
    skyMaterial.uniforms.uSunPosition.value.copy(sunPosition)
    skyMaterial.uniforms.uStarRotation.value = starRotation

    // Calculate light strength - only bright when sun is above horizon
    let lightStrength = 0.05 // Night base light

    if (sunHeight > 0) {
        // Sun is above horizon - scale light with sun height
        lightStrength = 0.1 + sunHeight * 0.9 // 0.1 at horizon, 1.0 at zenith
    }

    // Extra bright during true day hours (10am - 2pm roughly)
    if (timeOfDay > 0.5 && timeOfDay < 0.6) {
        lightStrength = Math.max(lightStrength, 0.8)
    }

    
    return clamp(0, lightStrength, 1)
}

// Convenience functions for customization
export function setSkyColors(dayTop: string | number, dayBottom: string | number, sunsetTop: string | number, sunsetBottom: string | number, nightTop: string | number, nightBottom: string | number): void {
    skyMaterial.uniforms.uDayTopColor.value.set(dayTop)
    skyMaterial.uniforms.uDayBottomColor.value.set(dayBottom)
    skyMaterial.uniforms.uSunsetTopColor.value.set(sunsetTop)
    skyMaterial.uniforms.uSunsetBottomColor.value.set(sunsetBottom)
    skyMaterial.uniforms.uNightTopColor.value.set(nightTop)
    skyMaterial.uniforms.uNightBottomColor.value.set(nightBottom)
}

export function setSunMoon(sunColor: string | number, moonColor: string | number, sunSize: number, moonSize: number): void {
    skyMaterial.uniforms.uSunColor.value.set(sunColor)
    skyMaterial.uniforms.uMoonColor.value.set(moonColor)
    skyMaterial.uniforms.uSunSize.value = sunSize
    skyMaterial.uniforms.uMoonSize.value = moonSize
}

// New function to control star rotation speed
export function setStarRotationSpeed(speed: number): void {
    // This would require modifying the updateSkyTime function to use this value
    // For now, you can adjust the starRotationSpeed variable directly in updateSkyTime
}

// Usage example:
/*
// In your scene setup:
const skyMesh = createSkybox(scene)

// In your game loop:
const lightStrength = updateSkyTime(timeS, skyMesh)

// Test different times:
// updateSkyTime(0, skyMesh)      // Midnight - dark with moon and rotating stars
// updateSkyTime(21600, skyMesh)  // 6 AM - sunrise 
// updateSkyTime(43200, skyMesh)  // Noon - bright day with sun
// updateSkyTime(64800, skyMesh)  // 6 PM - sunset
// updateSkyTime(86400, skyMesh)  // Midnight again

// Customize colors:
setSkyColors(
    '#4A90E2', '#87CEEB',  // Day: bright blue
    '#FF4500', '#FFD700',  // Sunset: orange/gold
    '#0B1426', '#1a1a2e'   // Night: very dark
)

// Customize sun/moon:
setSunMoon('#FFFF00', '#E6E6FA', 0.04, 0.025)
*/

setSkyColors(
    '#73bed3',
    '#ebede9', // Day: bright blue
    '#de9e41',
    '#cf573c', // Sunset: orange/gold
    '#172038',
    '#090a14' // Night: very dark
)

setSunMoon('#e7d5b3', '#c7cfcc', 0.04, 0.025)