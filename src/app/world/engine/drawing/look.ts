/**
 * One look for everything. The world's things come from four places (shapes built here, parts
 * modelled in Blender, the KayKit packs, photographed textures) and each arrives with a surface of
 * its own: bare colour, a toy's bright palette, a photograph. This teaches three.js's standard
 * material a single hand-painted finish, so that whatever is lit belongs to the same picture:
 *
 * - bare surfaces get brushwork: patches of warmer and cooler paint, fine strokes, a little relief;
 * - everything is lighter above and darker below, as if painted that way;
 * - colours keep within one range: none as loud as plastic, none pitch black;
 * - nothing shines like wet plastic or a mirror, unless it says so (`ownLook`);
 * - edges catch a little of the sky.
 *
 * It is written into three.js's shared shader code, so no material has to ask for it, and things
 * made later (a new weapon, a new resident) have it too. Import this before anything is drawn.
 */
import * as THREE from 'three';

const chunk = THREE.ShaderChunk as Record<string, string>;
const add = (name: string, code: string) => {
  chunk[name] += `\n#ifdef STANDARD\n#ifndef OWN_LOOK\n${code}\n#endif\n#endif\n`;
};

add('common', 'varying vec3 vPaint;\nvarying vec3 vUpward;');

// Where on the thing we are, in metres, so that paint sticks to it as it moves and never stretches.
add(
  'project_vertex',
  `{
    mat3 pm = mat3(modelMatrix);
    #ifdef USE_INSTANCING
      pm = pm * mat3(instanceMatrix);
    #endif
    #ifdef USE_BATCHING
      pm = pm * mat3(batchingMatrix);
    #endif
    vPaint = position * vec3(length(pm[0]), length(pm[1]), length(pm[2]));
    #ifdef USE_INSTANCING
      vPaint += fract(float(gl_InstanceID) * vec3(0.754877, 0.569840, 0.362437)) * 7.0;
    #endif
    #ifdef USE_BATCHING
      vPaint += fract(vTold.w * vec3(0.754877, 0.569840, 0.362437)) * 7.0;
    #endif
    vUpward = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  }`,
);

chunk['metalnessmap_pars_fragment'] += `
#ifdef STANDARD
#ifndef OWN_LOOK
  float paintHeight = 0.0;
  float paintHash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float paintNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(paintHash(i), paintHash(i + vec3(1, 0, 0)), f.x), mix(paintHash(i + vec3(0, 1, 0)), paintHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(paintHash(i + vec3(0, 0, 1)), paintHash(i + vec3(1, 0, 1)), f.x), mix(paintHash(i + vec3(0, 1, 1)), paintHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
#endif
#endif
`;

add(
  'metalnessmap_fragment',
  `{
    #ifndef OWN_SURFACE
      float metre = max(length(dFdx(vPaint)), length(dFdy(vPaint)));
      // Strokes narrower than a pixel would only shimmer.
      float fine = 1.0 - smoothstep(0.012, 0.035, metre);
      float mid = 1.0 - smoothstep(0.05, 0.16, metre);
      float broad = paintNoise(vPaint * 1.7 + 11.0) - 0.5;
      float patchy = mid > 0.0 ? (paintNoise(vPaint * 6.5) - 0.5) * mid : 0.0;
      float stroke = fine > 0.0 ? (paintNoise(vPaint * vec3(46.0, 11.0, 46.0)) - 0.5) * fine : 0.0;
      paintHeight = patchy * 0.012 + stroke * 0.006;
      diffuseColor.rgb *= 1.0 + broad * 0.26 + patchy * 0.3 + stroke * 0.24;
      diffuseColor.rgb *= mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 1.0, 1.06), clamp(broad + patchy * 0.6 + 0.5, 0.0, 1.0));
      roughnessFactor += patchy * 0.18;
    #endif
    #ifdef FLOCK
      vec3 facing = facingOf(vViewPosition, vNormal);
    #elif defined(FLAT_SHADED)
      vec3 facing = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    #else
      vec3 facing = normalize(vNormal);
      #ifdef DOUBLE_SIDED
        facing *= gl_FrontFacing ? 1.0 : -1.0;
      #endif
    #endif
    float up = dot(facing, normalize(vUpward));
    diffuseColor.rgb *= 1.0 + 0.13 * up;
    // One range of colour: the loudest are calmed, the darkest lifted, the lightest held back.
    float most = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
    float least = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
    float loud = (most - least) / max(most, 1e-4) * smoothstep(0.02, 0.2, most);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), 0.17 * smoothstep(0.55, 1.0, loud));
    diffuseColor.rgb = (diffuseColor.rgb + 0.012 * (1.0 - smoothstep(0.0, 0.25, most))) / (1.0 + 0.3 * max(0.0, most - 0.45));
    roughnessFactor = clamp(roughnessFactor, 0.48, 1.0);
    metalnessFactor = min(metalnessFactor, 0.7);
  }`,
);

add(
  'normal_fragment_maps',
  `#ifndef OWN_SURFACE
  {
    // The brush leaves ridges.
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    vec3 r1 = cross(py, normal), r2 = cross(normal, px);
    float det = dot(px, r1);
    normal = normalize(abs(det) * normal - sign(det) * (dFdx(paintHeight) * r1 + dFdy(paintHeight) * r2));
  }
  #endif`,
);

add(
  'lights_fragment_end',
  `#if NUM_HEMI_LIGHTS > 0
  {
    float edge = 1.0 - saturate(dot(geometryNormal, geometryViewDir));
    reflectedLight.indirectDiffuse += diffuseColor.rgb * hemisphereLights[0].skyColor * edge * edge * edge * 0.16 * (0.5 + 0.5 * dot(geometryNormal, normalize(vUpward)));
  }
  #endif`,
);

type Lit = THREE.MeshStandardMaterial;
const mark = <T extends Lit>(mat: T, name: string): T => {
  mat.defines = { ...mat.defines, [name]: '' };
  return mat;
};

/** For materials that bring their own detail (stone, planks, fur, leaves): only light and colour are matched. */
export const ownSurface = <T extends Lit>(mat: T): T => mark(mat, 'OWN_SURFACE');

/** For things that must stay as they are: the ground everything is matched to, grass, mirrors, ice. */
export const ownLook = <T extends Lit>(mat: T): T => mark(mat, 'OWN_LOOK');
