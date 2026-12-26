import {
  Data3DTexture,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  Vector3,
  type Mesh,
} from "three";

/**
 * Curly wool as a repeating block of texels. The colour channels hold the slope of the
 * curls, for light and shadow, and alpha holds their height.
 */
export function curlTexture(size = 64, cells = 7) {
  let state = 9;

  const random = () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;

    return state / 4_294_967_296;
  };

  const seeds = Array.from({ length: cells ** 3 }, () => ({
    x: 0.22 + random() * 0.56,
    y: 0.22 + random() * 0.56,
    z: 0.22 + random() * 0.56,
    phase: random() * Math.PI * 2,
    axis: Math.floor(random() * 3),
    turn: random() < 0.5 ? 1 : -1,
  }));

  const wrap = (value: number) => (value + cells) % cells;
  const heights = new Float32Array(size ** 3);

  for (let k = 0; k < size; k++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = (i / size) * cells;
        const y = (j / size) * cells;
        const z = (k / size) * cells;
        const cx = Math.floor(x - 0.5);
        const cy = Math.floor(y - 0.5);
        const cz = Math.floor(z - 0.5);
        let height = 0;

        for (let corner = 0; corner < 8; corner++) {
          const gx = cx + (corner & 1);
          const gy = cy + ((corner >> 1) & 1);
          const gz = cz + (corner >> 2);
          const seed = seeds[wrap(gx) + cells * (wrap(gy) + cells * wrap(gz))]!;
          const dx = x - gx - seed.x;
          const dy = y - gy - seed.y;
          const dz = z - gz - seed.z;
          const square = dx * dx + dy * dy + dz * dz;
          const dome = 1 - square * 1.25;

          if (dome <= height) continue;
          const [u, v] = seed.axis === 0 ? [dy, dz] : seed.axis === 1 ? [dz, dx] : [dx, dy];
          // Each lock winds around its own middle.

          const swirl = Math.sin(
            Math.atan2(v, u) * seed.turn + Math.sqrt(square) * 11 + seed.phase,
          );

          height = Math.max(height, dome * (0.8 + 0.2 * swirl));
        }

        heights[i + size * (j + size * k)] = height;
      }

  const data = new Uint8Array(size ** 3 * 4);
  const mask = size - 1;

  const at = (i: number, j: number, k: number) =>
    heights[(i & mask) + size * ((j & mask) + size * (k & mask))]!;

  const slope = (value: number) => Math.max(0, Math.min(255, 127.5 + value * 420));

  for (let k = 0; k < size; k++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const offset = 4 * (i + size * (j + size * k));
        data[offset] = slope(at(i + 1, j, k) - at(i - 1, j, k));
        data[offset + 1] = slope(at(i, j + 1, k) - at(i, j - 1, k));
        data[offset + 2] = slope(at(i, j, k + 1) - at(i, j, k - 1));
        data[offset + 3] = Math.min(255, at(i, j, k) * 255);
      }

  const texture = new Data3DTexture(data, size, size, size);
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  return texture;
}

const softRim = /* glsl */ `
  float rim = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );
  outgoingLight += diffuseColor.rgb * rim * rim * rim * 0.22;
  #include <opaque_fragment>`;

/** Skin, short hair, eyes, horns, hooves and clothes. */
export function bodyMaterial(curls: Data3DTexture) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.curls = { value: curls };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float gloss;
        varying float vGloss;
        varying vec3 vRest;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vGloss = gloss;
        vRest = position;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform highp sampler3D curls;
        varying float vGloss;
        varying vec3 vRest;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        // Short hair lies along the body, so its pattern is stretched.
        float hair = texture( curls, vRest * vec3( 21.0, 21.0, 7.0 ) ).a;
        diffuseColor.rgb *= mix( 0.94 + 0.1 * hair, 1.0, step( 0.05, vGloss ) );`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor, 0.12, vGloss );`,
      )
      .replace("#include <opaque_fragment>", softRim);
  };

  return material;
}

export type FleeceStyle = {
  /** Number of layers; must match the instance count of the geometry. */
  layers: number;
  /** Curls per unit along each axis: small numbers make long locks. */
  density: readonly [number, number, number];
  /** How far the tips hang down, as a share of the length. */
  droop: number;
  /** Light between the curls; from afar a dark gap would make white wool look grey. */
  depth: number;
  /** How strongly curls catch the light. */
  relief: number;
  /** For meshes without bones. */
  rigid?: boolean;
};

/**
 * Copies share their geometry, so the number of layers is set right before each is drawn.
 * Leaving out the outer ones looks like a shorter fleece.
 */
export function wearLayers(mesh: Mesh, coat: () => number) {
  const { geometry } = mesh;

  if (!(geometry instanceof InstancedBufferGeometry)) return;
  const layers = geometry.instanceCount;

  mesh.onBeforeRender = () => {
    geometry.instanceCount = Math.max(1, Math.round(layers * (0.3 + 0.7 * coat())));
  };

  mesh.onAfterRender = () => {
    geometry.instanceCount = layers;
  };
}

/** Layers of wool over the skin; every layer keeps only the curls that reach it. */
export function fleeceMaterial(curls: Data3DTexture, style: FleeceStyle) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    // Blends the edges of the layers, which would flicker otherwise.
    transparent: true,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.curls = { value: curls };
    shader.uniforms.layers = { value: style.layers };
    shader.uniforms.density = { value: new Vector3(...style.density) };
    shader.uniforms.droop = { value: style.droop };
    shader.uniforms.depth = { value: style.depth };
    shader.uniforms.relief = { value: style.relief };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float wool;
        uniform float layers;
        uniform float droop;
        varying float vLayer;
        varying float vWool;
        varying vec3 vRest;
        varying mat3 vTurn;`,
      )
      .replace(
        "#include <skinnormal_vertex>",
        `#include <skinnormal_vertex>
        vTurn = normalMatrix${style.rigid ? "" : " * mat3( skinMatrix )"};`,
      )
      .replace(
        "#include <begin_vertex>",
        `vLayer = ( float( gl_InstanceID ) + 1.0 ) / layers;
        vWool = wool;
        vRest = position;
        vec3 transformed = position + normal * ( wool * vLayer );
        transformed.y -= droop * wool * vLayer * vLayer;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform highp sampler3D curls;
        uniform vec3 density;
        uniform float relief;
        uniform float depth;
        varying float vLayer;
        varying float vWool;
        varying vec3 vRest;
        varying mat3 vTurn;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec4 curl = texture( curls, vRest * density );
        // The same pattern again, smaller and stretched, gives the locks their strands.
        vec4 strand = texture( curls, vRest * density * vec3( 4.3, 3.1, 4.3 ) + curl.rgb * 0.35 );
        curl.a *= 0.84 + 0.2 * strand.a;
        curl.rgb = mix( curl.rgb, strand.rgb, 0.36 );
        float reach = curl.a * smoothstep( 0.0, 0.03, vWool ) - vLayer * 0.93;
        diffuseColor.a = saturate( reach / max( fwidth( curl.a ), 0.02 ) + 0.5 );
        if ( diffuseColor.a < 0.05 ) discard;
        diffuseColor.rgb *= mix( depth, 1.08, smoothstep( 0.1, 0.85, vLayer * 0.6 + curl.a * 0.4 ) );`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        normal = normalize( normal - vTurn * ( curl.rgb * 2.0 - 1.0 ) * relief );`,
      )
      .replace("#include <opaque_fragment>", softRim);
  };

  return material;
}
