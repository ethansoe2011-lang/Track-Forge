import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/* Final picture. The scene is drawn once into one multisampled target; a small chain of
   shrinking copies makes the glow; one last pass adds the glow, tone maps and scales to
   the canvas. The scene target can be smaller than the canvas, which is how the game
   keeps its frame rate on slow machines. */

const LEVELS = 6;

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
});

export function createPost(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: false });
  const small = new THREE.WebGLRenderTarget(32, 8, { type: THREE.HalfFloatType });
  const mips = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType, depthBuffer: false,
  }));

  // bright parts only, straight to a quarter of the size
  const bright = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tMap;
    uniform vec2 uTexel;
    uniform float uThreshold;
    vec3 over( vec2 o ) {
      vec3 c = min( texture2D( tMap, vUv + o * uTexel ).rgb, vec3( 40.0 ) );
      return c * smoothstep( uThreshold, uThreshold + 0.01, dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) );
    }
    void main() {
      gl_FragColor = vec4( ( over( vec2( -1.0 ) ) + over( vec2( 1.0, -1.0 ) ) + over( vec2( -1.0, 1.0 ) ) + over( vec2( 1.0 ) ) ) * 0.25, 1.0 );
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 } });

  const down = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tMap;
    uniform vec2 uTexel;
    void main() {
      vec3 c = texture2D( tMap, vUv ).rgb * 0.5;
      c += texture2D( tMap, vUv + uTexel * vec2( -1.0, -1.0 ) ).rgb * 0.125;
      c += texture2D( tMap, vUv + uTexel * vec2( 1.0, -1.0 ) ).rgb * 0.125;
      c += texture2D( tMap, vUv + uTexel * vec2( -1.0, 1.0 ) ).rgb * 0.125;
      c += texture2D( tMap, vUv + uTexel * vec2( 1.0, 1.0 ) ).rgb * 0.125;
      gl_FragColor = vec4( c, 1.0 );
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });

  // each small copy is spread and added onto the next larger one
  const up = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tMap;
    uniform vec2 uTexel;
    void main() {
      vec3 c = texture2D( tMap, vUv ).rgb * 4.0;
      c += ( texture2D( tMap, vUv + vec2( uTexel.x, 0.0 ) ).rgb + texture2D( tMap, vUv - vec2( uTexel.x, 0.0 ) ).rgb
        + texture2D( tMap, vUv + vec2( 0.0, uTexel.y ) ).rgb + texture2D( tMap, vUv - vec2( 0.0, uTexel.y ) ).rgb ) * 2.0;
      c += texture2D( tMap, vUv + uTexel ).rgb + texture2D( tMap, vUv - uTexel ).rgb
        + texture2D( tMap, vUv + vec2( uTexel.x, -uTexel.y ) ).rgb + texture2D( tMap, vUv + vec2( -uTexel.x, uTexel.y ) ).rgb;
      gl_FragColor = vec4( c / 16.0, 1.0 );
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } }, { transparent: true, blending: THREE.AdditiveBlending });

  const final = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tMap;
    uniform sampler2D tGlow;
    uniform float uGlow;
    void main() {
      vec3 c = texture2D( tMap, vUv ).rgb;
      if ( uGlow > 0.0 ) c += texture2D( tGlow, vUv ).rgb * uGlow;
      gl_FragColor = vec4( c, 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // a trace of noise hides steps in dark skies
      gl_FragColor.rgb += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
    }`, { tMap: { value: null }, tGlow: { value: null }, uGlow: { value: 0 } }, { toneMapped: true });

  const quad = new FullScreenQuad();
  const bloom = { enabled: true, strength: 0.1, threshold: 1.15 };

  const draw = (material, source, w, h, to) => {
    material.uniforms.tMap.value = source;
    material.uniforms.uTexel?.value.set(1 / w, 1 / h);
    quad.material = material;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  };

  return {
    bloom,
    setSize(w, h, samples) {
      if (target.samples !== samples) {
        target.samples = samples;
        target.dispose();
      }
      target.setSize(w, h);
      mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2))));
    },
    // shaders depend on the target they draw into, so compile with the scene target set
    async warm(object) {
      renderer.setRenderTarget(target);
      const done = renderer.compileAsync(object, camera, scene);
      renderer.setRenderTarget(null);
      await done;
    },
    compile(object) {
      renderer.setRenderTarget(target);
      renderer.compile(object, camera, scene);
      renderer.setRenderTarget(null);
    },
    // for the reflections, which are pictures of a scene of their own
    compileFor(other) { this.intoTexture(() => renderer.compile(other, camera)); },
    intoTexture(compile) {
      renderer.setRenderTarget(small);
      compile();
      renderer.setRenderTarget(null);
    },
    // the passes of render()
    compilePasses() {
      for (const material of bloom.enabled ? [final, bright, down, up] : [final]) {
        quad.material = material;
        renderer.setRenderTarget(material === final ? null : mips[0]);
        renderer.compile(quad._mesh, camera);
      }
      renderer.setRenderTarget(null);
    },
    // one frame that never reaches the screen
    rehearse() {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    // the same for the car mirrors, which have a plainer kind of picture
    rehearseMirror() {
      renderer.setRenderTarget(small);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    get size() { return [target.width, target.height, target.samples]; },
    render() {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);

      const auto = renderer.autoClear;
      renderer.autoClear = false;
      const glow = bloom.enabled && bloom.strength > 0.001;
      if (glow) {
        bright.uniforms.uThreshold.value = bloom.threshold;
        draw(bright, target.texture, target.width, target.height, mips[0]);
        for (let i = 1; i < LEVELS; i++) draw(down, mips[i - 1].texture, mips[i - 1].width, mips[i - 1].height, mips[i]);
        for (let i = LEVELS - 1; i > 0; i--) draw(up, mips[i].texture, mips[i].width, mips[i].height, mips[i - 1]);
      }
      final.uniforms.tGlow.value = mips[0].texture;
      final.uniforms.uGlow.value = glow ? bloom.strength * 0.5 : 0;
      draw(final, target.texture, target.width, target.height, null);
      renderer.autoClear = auto;
    },
  };
}
