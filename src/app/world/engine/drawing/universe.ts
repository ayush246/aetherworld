import * as THREE from 'three';
import type { Route, Way } from '../land/land';
import type { Realm } from '../land/realm';

/** A road or sea lane between two realms' gates. */
export interface Bridge {
  a: Realm;
  b: Realm;
  curve: THREE.CatmullRomCurve3;
  length: number;
  /** How the stretch at `u` (0…1 along the curve) is travelled. */
  wayAt(u: number): Way;
}

/** The sky over the world, and the network of ways between the realms. */
export class Universe {
  readonly bridges: Bridge[] = [];
  private readonly uTime = { value: 0 };
  private readonly uDay = { value: 1 };
  private readonly uSun = { value: new THREE.Vector3(0.45, 0.8, 0.3) };
  /** Colour of the mist, and how thick it is per metre. */
  private readonly uFog = { value: new THREE.Color(0x060914) };
  private readonly uMist = { value: 0 };
  sky!: THREE.Mesh;

  /** Daylight (0…1), sun direction and mist for the sky. */
  setDay(daylight: number, sunDir: THREE.Vector3, fog: THREE.Scene['fog'] = null): void {
    this.uDay.value = daylight;
    this.uSun.value.copy(sunDir);
    if (fog instanceof THREE.FogExp2) {
      this.uFog.value.copy(fog.color);
      this.uMist.value = fog.density;
    }
  }

  constructor(private readonly scene: THREE.Scene) {
    this.buildSky();
  }

  private buildSky(): void {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.uTime, uDay: this.uDay, uSun: this.uSun, uFog: this.uFog, uMist: this.uMist },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uDay; uniform vec3 uSun; uniform vec3 uFog; uniform float uMist; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
        float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float n1 = fbm(d * 2.2 + vec3(0.0, uTime * 0.004, 0.0));
          float n2 = fbm(d * 4.5 + 7.0);
          vec3 base = mix(vec3(0.01, 0.012, 0.03), vec3(0.02, 0.01, 0.05), d.y * 0.5 + 0.5);
          vec3 neb = vec3(0.35, 0.08, 0.55) * pow(n1, 3.0) * 1.4 + vec3(0.02, 0.35, 0.5) * pow(n2, 4.0) * 1.6;
          vec3 col = base + neb * (0.55 - uDay * 0.25);
          // Daytime: brightest toward the sun, warm when it is low.
          float sunUp = clamp(uSun.y * 3.0 + 0.4, 0.0, 1.0);
          vec3 dayTop = vec3(0.03, 0.12, 0.26);
          vec3 dayHorizon = mix(vec3(0.35, 0.16, 0.12), vec3(0.08, 0.26, 0.4), clamp(uSun.y * 2.5, 0.0, 1.0));
          vec3 daySky = mix(dayHorizon, dayTop, smoothstep(-0.1, 0.6, d.y));
          col = mix(col, daySky + neb * 0.12, uDay);
          float toSun = max(0.0, dot(d, normalize(uSun)));
          vec3 sunCol = mix(vec3(1.0, 0.55, 0.3), vec3(1.0, 0.95, 0.85), clamp(uSun.y * 2.0, 0.0, 1.0));
          col += sunCol * (pow(toSun, 900.0) * 18.0 + pow(toSun, 60.0) * 0.9 + pow(toSun, 6.0) * 0.18) * sunUp;
          // Stars fade out by day.
          vec3 sp = d * 420.0;
          vec3 cell = floor(sp);
          float h = hash(cell);
          float star = step(0.9965, h) * smoothstep(0.55, 0.0, length(fract(sp) - 0.5));
          float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 4.0) + h * 50.0);
          col += vec3(0.8, 0.9, 1.0) * star * tw * 2.5 * (1.0 - uDay * 0.92) * smoothstep(0.0, 0.12, d.y);
          // Drifting clouds, thinning toward the horizon.
          if (d.y > 0.02) {
            vec2 uv = d.xz / (d.y + 0.12);
            vec3 q = vec3(uv * 1.15 + uTime * 0.0045, uTime * 0.0025);
            // Bent by a slower noise into billows, with fine wisps at the edges (not far off, where they would shimmer).
            vec3 bent = q + vec3(noise(q * 1.7 + 3.0), noise(q * 1.7 + 9.0), 0.0) * 0.55;
            float c = fbm(bent);
            float fine = smoothstep(0.05, 0.35, d.y);
            c += ((noise(bent * 13.0) - 0.5) * 0.07 + (noise(bent * 29.0) - 0.5) * 0.035) * fine;
            float cover = smoothstep(0.5, 0.66, c) * smoothstep(0.02, 0.2, d.y);
            // Lit on the side toward the sun: thinner that way means bright.
            vec2 way = uSun.xz / (abs(uSun.y) + 0.35);
            vec3 on = bent + vec3((way - uv * 0.3) * 0.16, 0.0);
            float lit = clamp((c - (noise(on) * 0.5 + noise(on * 2.03) * 0.25 + noise(on * 4.12) * 0.125 + 0.04)) * 3.2 + 0.45, 0.0, 1.0);
            vec3 cloud = mix(vec3(0.03, 0.035, 0.06), mix(vec3(0.75, 0.42, 0.32), vec3(0.62, 0.7, 0.78), clamp(uSun.y * 2.5, 0.0, 1.0)), uDay);
            cloud *= (0.62 + 0.5 * lit) * (1.08 - 0.3 * smoothstep(0.6, 0.85, c));
            col = mix(col, cloud + sunCol * pow(toSun, 12.0) * 0.4 * sunUp, cover * 0.86);
          }
          // The mist lies low: through it the far land and the foot of the sky melt into one another.
          float thick = uMist * 110.0 / max(d.y, 0.004);
          col = mix(uFog, col, exp(-thick * thick));
          gl_FragColor = vec4(col, 1.0);
        }`,
      side: THREE.BackSide,
      // At the far end of the depth range and drawn last, so only where nothing stands before it.
      depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
    sky.renderOrder = 10;
    sky.frustumCulled = false;
    this.scene.add(sky);
    this.sky = sky;
  }

  /** Open the way between two realms along a route worked out by land.ts. */
  connect(a: Realm, b: Realm, route: Route): Bridge {
    const pts = route.points;
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)), false, 'centripetal');
    curve.arcLengthDivisions = pts.length * 3;
    const last = pts.length - 1;
    const bridge: Bridge = { a, b, curve, length: curve.getLength(), wayAt: (u) => pts[Math.min(last, Math.max(0, Math.round(u * last)))].way };
    this.bridges.push(bridge);
    return bridge;
  }

  bridgeBetween(a: Realm, b: Realm): { bridge: Bridge; reversed: boolean } | null {
    for (const br of this.bridges) {
      if (br.a === a && br.b === b) return { bridge: br, reversed: false };
      if (br.a === b && br.b === a) return { bridge: br, reversed: true };
    }
    return null;
  }

  update(t: number, camera: THREE.Camera): void {
    this.uTime.value = t;
    this.sky.position.copy(camera.position);
  }
}
