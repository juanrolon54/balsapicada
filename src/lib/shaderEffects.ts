import * as THREE from 'three'
import {Pass, FullScreenQuad} from 'three/examples/jsm/postprocessing/Pass.js'

// Underwater shader
const UnderwaterShader = {
    uniforms: {
        tDiffuse: {value: null},
        time: {value: 0.0},
        intensity: {value: 1.0},
        distortion: {value: 0.02},
        tint: {value: new THREE.Color(0x006994)},
        causticIntensity: {value: 0.3},
        enabled: {value: false},
    },

    vertexShader: `
        varying vec2 vUv;
        
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,

    fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time;
        uniform float intensity;
        uniform float distortion;
        uniform vec3 tint;
        uniform float causticIntensity;
        uniform bool enabled;
        varying vec2 vUv;

        void main() {
            vec2 uv = vUv;
            
            if (enabled) {
                // Water distortion effect
                float wave1 = sin(uv.x * 2.0 + time * 1.0) * distortion;
                float wave2 = cos(uv.y * 0.5 + time * 0.5) * distortion;
                float wave3 = sin((uv.x + uv.y) * 1.0 + time * 0.5) * distortion * 0.5;
                
                uv.x += wave1 + wave3;
                uv.y += wave2 + wave3;
            }
            
            vec4 color = texture2D(tDiffuse, uv);
            
            if (enabled) {
                // Apply underwater tint
                color.rgb = mix(color.rgb, color.rgb * tint, intensity * 0.7);
                
                // Slight vignette for depth feeling
                float vignette = 1.0 - length(vUv - 0.5) * 0.5;
                color.rgb *= vignette;
            }
            
            gl_FragColor = color;
        }
    `,
}

// Custom underwater pass for EffectComposer
export class UnderwaterPass extends Pass {
    private material: THREE.ShaderMaterial
    private fsQuad: FullScreenQuad

    constructor() {
        super()

        this.material = new THREE.ShaderMaterial(UnderwaterShader)
        this.fsQuad = new FullScreenQuad(this.material)
    }

    render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
        this.material.uniforms['tDiffuse'].value = readBuffer.texture

        if (this.renderToScreen) {
            renderer.setRenderTarget(null)
            this.fsQuad.render(renderer)
        } else {
            renderer.setRenderTarget(writeBuffer)
            if (this.clear) renderer.clear()
            this.fsQuad.render(renderer)
        }
    }

    // Control methods
    setUnderwater(enabled: boolean) {
        this.material.uniforms['enabled'].value = enabled
    }

    setTime(time: number) {
        this.material.uniforms['time'].value = time
    }

    setIntensity(intensity: number) {
        this.material.uniforms['intensity'].value = intensity
    }

    setDistortion(distortion: number) {
        this.material.uniforms['distortion'].value = distortion
    }

    setTint(color: THREE.Color) {
        this.material.uniforms['tint'].value = color
    }

    setCausticIntensity(intensity: number) {
        this.material.uniforms['causticIntensity'].value = intensity
    }

    dispose() {
        this.material.dispose()
        this.fsQuad.dispose()
    }
}
