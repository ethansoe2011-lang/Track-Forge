import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/* Final picture. The scene is drawn once into one multisampled target; a small chain of
   shrinking copies makes the glow; one last pass adds the glow, tone maps and scales to
   the canvas. The scene target can be smaller than the canvas, which is how the game
   keeps its frame rate on slow machines.

   Two more passes run only where a scene asks for them (see setEffects). Wet surfaces mirror
   what is on the screen: they say how much in the alpha of the scene picture, 1 for not at
   all. And sunlight in misty air is added up along each line of sight, read from the same
   shadow maps that shade the road, so every shaft ends in a patch of sun on the ground. */

const LEVELS = 6;

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
});

// where a pixel of the picture is, in front of the camera
const PLACE_GLSL = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform mat4 uProj;
  uniform vec2 uRange;
  float placeZ( vec2 uv ) {
    return uRange.x * uRange.y / ( ( uRange.y - uRange.x ) * texture2D( tDepth, uv ).r - uRange.y );
  }
  vec3 place( vec2 uv ) {
    float z = placeZ( uv );
    return vec3( - z * ( uv * 2.0 - 1.0 + uProj[ 2 ].xy ) / vec2( uProj[ 0 ][ 0 ], uProj[ 1 ][ 1 ] ), z );
  }
  float speckle( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
`;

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

  const half = () => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
  const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const placeUniforms = () => ({
    tMap: { value: null },
    tDepth: { value: depth },
    uProj: { value: camera.projectionMatrix },
    uRange: { value: new THREE.Vector2(camera.near, camera.far) },
    uSteps: { value: 28 },
  });

  /* Reflections: follow the mirrored line of sight across the picture until it goes behind
     something. What is out of the picture keeps the sky and tree line of the environment map. */
  const mirror = pass(/* glsl */ `
    ${PLACE_GLSL}
    uniform sampler2D tMap;
    uniform vec2 uTexel;
    uniform vec3 uUp;
    uniform int uSteps;
    void main() {
      float wet = 1.0 - texture2D( tMap, vUv ).a;
      gl_FragColor = vec4( 0.0 );
      if ( wet < 0.02 ) return;
      vec3 P = place( vUv );
      // the slope of the road, measured over a few pixels
      vec3 N = normalize( cross( place( vUv + vec2( 2.0, 0.0 ) * uTexel ) - place( vUv - vec2( 2.0, 0.0 ) * uTexel ),
        place( vUv + vec2( 0.0, 2.0 ) * uTexel ) - place( vUv - vec2( 0.0, 2.0 ) * uTexel ) ) );
      N = normalize( mix( uUp, N, step( 0.85, dot( N, uUp ) ) ) );
      vec3 V = normalize( P );
      float noise = speckle( gl_FragCoord.xy );
      // rough stone between the puddles scatters the picture up and down
      N = normalize( N + uUp.yzx * ( noise - 0.5 ) * 0.035 * ( 1.0 - wet ) );
      vec3 R = reflect( V, N );
      float reach = 70.0;
      if ( R.z > 0.0 ) reach = min( reach, ( - P.z - uRange.x * 2.0 ) / R.z );
      vec4 a = uProj * vec4( P, 1.0 );
      vec4 b = uProj * vec4( P + R * reach, 1.0 );
      vec2 ua = a.xy / a.w * 0.5 + 0.5;
      vec2 ub = b.xy / b.w * 0.5 + 0.5;
      vec2 d = ub - ua;
      // stop at the edge of the picture
      vec2 room = ( step( 0.0, d ) - ua ) / ( d + ( step( 0.0, d ) * 2.0 - 1.0 ) * 1e-6 );
      float most = min( 1.0, min( room.x, room.y ) );
      float ka = 1.0 / a.w;
      float kb = 1.0 / b.w;
      float t = 0.0;
      float was = 0.0;
      float found = 0.0;
      for ( int i = 0; i < 40; i ++ ) {
        if ( i >= uSteps ) break;
        float f = ( float( i ) + 0.35 + noise * 0.65 ) / float( uSteps );
        t = most * f * ( 0.35 + 0.65 * f );
        float rz = 1.0 / mix( ka, kb, t );
        float behind = rz + placeZ( ua + d * t );
        if ( behind > 0.04 + rz * 0.004 && behind < 1.1 + rz * 0.1 ) { found = 1.0; break; }
        was = t;
      }
      if ( found > 0.5 ) {
        for ( int i = 0; i < 5; i ++ ) {
          float m = ( was + t ) * 0.5;
          if ( 1.0 / mix( ka, kb, m ) + placeZ( ua + d * m ) > 0.03 ) t = m; else was = m;
        }
      } else t = most * 0.999;
      vec2 at = ua + d * t;
      // no hit: fine for the far forest and the sky, wrong for things close by
      float trust = found > 0.5 ? 1.0 : 0.85 * step( 1.0 / mix( ka, kb, t ), - placeZ( at ) );
      vec2 rim = min( at, 1.0 - at );
      trust *= smoothstep( 0.0, 0.07, rim.x ) * smoothstep( 0.0, 0.12, rim.y );
      float fres = 0.1 + 0.9 * pow( 1.0 - max( dot( - V, N ), 0.0 ), 2.9 );
      float k = clamp( wet * fres * trust, 0.0, 0.95 ) * smoothstep( 190.0, 70.0, - P.z );
      gl_FragColor = vec4( min( texture2D( tMap, at ).rgb, vec3( 9.0 ) ) * k, k );
    }`, { ...placeUniforms(), uTexel: { value: new THREE.Vector2() }, uUp: { value: new THREE.Vector3() } });

  /* Light in the air: how much of each line of sight the sun reaches. */
  const rays = pass(/* glsl */ `
    ${PLACE_GLSL}
    uniform sampler2DShadow tNear;
    uniform sampler2DShadow tWide;
    uniform mat4 uNear;
    uniform mat4 uWide;
    uniform mat4 uWorld;
    uniform vec3 uSun;
    uniform float uFloor;
    uniform int uSteps;
    float lit( vec3 w ) {
      vec3 a = ( uNear * vec4( w, 1.0 ) ).xyz;
      vec3 e = abs( a - 0.5 );
      if ( max( e.x, e.y ) < 0.495 ) return texture( tNear, vec3( a.xy, a.z - 0.0004 ) );
      a = ( uWide * vec4( w, 1.0 ) ).xyz;
      e = abs( a - 0.5 );
      return max( e.x, e.y ) < 0.495 ? texture( tWide, vec3( a.xy, a.z - 0.001 ) ) : 0.3;
    }
    void main() {
      vec3 P = place( vUv );
      float far = min( length( P ), 85.0 );
      vec3 eye = uWorld[ 3 ].xyz;
      vec3 dir = mat3( uWorld ) * normalize( P );
      float noise = speckle( gl_FragCoord.xy );
      float sum = 0.0;
      for ( int i = 0; i < 40; i ++ ) {
        if ( i >= uSteps ) break;
        float s = ( float( i ) + noise ) / float( uSteps ) * far;
        vec3 w = eye + dir * s;
        // mist lies low under the trees
        float mist = exp( - max( w.y - uFloor, 0.0 ) * 0.075 );
        // clear air round the camera, so cars close by keep their contrast
        sum += lit( w ) * mist * exp( - s * 0.014 ) * smoothstep( 1.0, 22.0, s );
      }
      float c = dot( dir, uSun );
      // most light goes on nearly straight, so shafts glow when you look toward the sun
      float phase = 0.25 + 0.34 * pow( max( 0.0, 0.5 + 0.5 * c ), 5.0 );
      gl_FragColor = vec4( vec3( sum / float( uSteps ) * far * phase ), 1.0 );
    }`, {
    ...placeUniforms(),
    tNear: { value: null }, tWide: { value: null },
    uNear: { value: new THREE.Matrix4() }, uWide: { value: new THREE.Matrix4() },
    uWorld: { value: camera.matrixWorld }, uSun: { value: new THREE.Vector3() }, uFloor: { value: 0 },
  });

  const soften = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tMap;
    uniform vec2 uTexel;
    uniform vec2 uDir;
    void main() {
      vec2 o = uTexel * uDir;
      vec4 c = texture2D( tMap, vUv ) * 0.2;
      c += ( texture2D( tMap, vUv + o ) + texture2D( tMap, vUv - o ) ) * 0.17;
      c += ( texture2D( tMap, vUv + o * 2.0 ) + texture2D( tMap, vUv - o * 2.0 ) ) * 0.12;
      c += ( texture2D( tMap, vUv + o * 3.2 ) + texture2D( tMap, vUv - o * 3.2 ) ) * 0.075;
      c += ( texture2D( tMap, vUv + o * 4.6 ) + texture2D( tMap, vUv - o * 4.6 ) ) * 0.035;
      gl_FragColor = c;
    }`, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uDir: { value: new THREE.Vector2() } });

  const wetA = half();
  const wetB = half();
  const airA = half();
  const airB = half();
  // reflect: wet surfaces are mirrors; rays: the sun's shadows and the colour of the shafts
  const effects = { reflect: false, rays: null, steps: 1 };

  const final = pass(/* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tMap;
    uniform sampler2D tGlow;
    uniform float uGlow;
    uniform sampler2D tWet;
    uniform float uWet;
    uniform sampler2D tAir;
    uniform vec3 uAir;
    void main() {
      vec4 pic = texture2D( tMap, vUv );
      vec3 c = pic.rgb;
      if ( uWet > 0.0 ) {
        vec4 r = texture2D( tWet, vUv );
        c = mix( c, c * ( 1.0 - r.a ) + r.rgb, smoothstep( 0.0, 0.12, 1.0 - pic.a ) );
      }
      if ( uAir.r > 0.0 ) c += uAir * texture2D( tAir, vUv ).r;
      if ( uGlow > 0.0 ) c += texture2D( tGlow, vUv ).rgb * uGlow;
      gl_FragColor = vec4( c, 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // a trace of noise hides steps in dark skies
      gl_FragColor.rgb += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
    }`, { tMap: { value: null }, tGlow: { value: null }, uGlow: { value: 0 }, tWet: { value: wetA.texture }, uWet: { value: 0 }, tAir: { value: airA.texture }, uAir: { value: new THREE.Color(0, 0, 0) } }, { toneMapped: true });

  const quad = new FullScreenQuad();
  const bloom = { enabled: true, strength: 0.1, threshold: 1.15 };

  const draw = (material, source, w, h, to) => {
    material.uniforms.tMap.value = source;
    material.uniforms.uTexel?.value.set(1 / w, 1 / h);
    quad.material = material;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  };

  /* The scene picture only keeps its depth for the passes that read it. */
  function setEffects({ reflect = false, rays: sunRays = null, steps = 1 }) {
    Object.assign(effects, { reflect, rays: sunRays, steps });
    const want = reflect || sunRays ? depth : null;
    if (target.depthTexture !== want) {
      target.dispose();
      target.depthTexture = want;
    }
  }

  const blur = (from, to, x, y) => {
    soften.uniforms.uDir.value.set(x, y);
    draw(soften, from.texture, from.width, from.height, to);
  };

  function drawReflections() {
    const u = mirror.uniforms;
    u.uUp.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    u.uSteps.value = Math.round(24 * effects.steps);
    draw(mirror, target.texture, target.width, target.height, wetA);
    // a wet road smears what it mirrors toward you
    blur(wetA, wetB, 0, 1.15);
    blur(wetB, wetA, 0.55, 0);
  }

  function drawRays() {
    const u = rays.uniforms;
    const { sun, wide, direction, floor } = effects.rays;
    u.tNear.value = sun.shadow.map.depthTexture;
    u.tWide.value = wide.shadow.map.depthTexture;
    u.uNear.value.copy(sun.shadow.matrix);
    u.uWide.value.copy(wide.shadow.matrix);
    u.uSun.value.copy(direction);
    u.uFloor.value = floor();
    u.uSteps.value = Math.round(24 * effects.steps);
    draw(rays, null, 1, 1, airA);
    blur(airA, airB, 0.9, 0);
    blur(airB, airA, 0, 0.9);
  }

  return {
    bloom,
    setEffects,
    setSize(w, h, samples) {
      if (target.samples !== samples) {
        target.samples = samples;
        target.dispose();
      }
      target.setSize(w, h);
      const s = effects.steps < 1 ? 3 : 2;
      for (const t of [wetA, wetB]) t.setSize(Math.max(2, Math.ceil(w / s)), Math.max(2, Math.ceil(h / s)));
      for (const t of [airA, airB]) t.setSize(Math.max(2, Math.ceil(w / 3)), Math.max(2, Math.ceil(h / 3)));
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
      const list = [final];
      if (bloom.enabled) list.push(bright, down, up);
      if (effects.reflect) list.push(mirror, soften);
      if (effects.rays) list.push(rays, soften);
      for (const material of new Set(list)) {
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
      if (effects.reflect) drawReflections();
      const shafts = effects.rays?.sun.shadow.map && effects.rays.wide.shadow.map;
      if (shafts) drawRays();
      final.uniforms.uWet.value = effects.reflect ? 1 : 0;
      if (shafts) final.uniforms.uAir.value.copy(effects.rays.color);
      else final.uniforms.uAir.value.setScalar(0);
      final.uniforms.tGlow.value = mips[0].texture;
      final.uniforms.uGlow.value = glow ? bloom.strength * 0.5 : 0;
      draw(final, target.texture, target.width, target.height, null);
      renderer.autoClear = auto;
    },
  };
}
