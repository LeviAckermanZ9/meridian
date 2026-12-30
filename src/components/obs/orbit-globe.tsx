"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { gmst, observer, periodSec, position, siteEcef, sunVec, toScene, unit, type Elements, type Vec } from "@/lib/orbit/model";

export type GlobeOrbit = { id: string; el: Elements; tref: number; color: string; opacity?: number };
export type GlobeSighting = { id: string; t: number; lat: number; lon: number; el: Elements; tref: number; color: string; active?: boolean };
export type GlobeSite = { id: number; lat: number; lon: number; active?: boolean };
export type GlobeSwarm = { el: Elements; tref: number; color: string; from?: number; to?: number }[];
export type GlobeProps = {
  clock: React.RefObject<number>;
  orbits?: GlobeOrbit[];
  focus?: GlobeOrbit | null;
  ghosts?: GlobeOrbit[];
  sightings?: GlobeSighting[];
  sites?: GlobeSite[];
  swarm?: GlobeSwarm;
  look?: Vec | null;
  onPick?: (id: string) => void;
};

const STRETCH = 2.2;
const S = (v: Vec) => toScene(v, STRETCH);

const vert = `varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;
const frag = `uniform sampler2D dayMap; uniform sampler2D nightMap; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){ vec3 n=normalize(vN); float s=dot(n,sun); float d=smoothstep(-.15,.3,s);
vec3 day=texture2D(dayMap,vUv).rgb; day=mix(vec3(dot(day,vec3(.33))),day,.75)*.85;
vec3 nt=texture2D(nightMap,vUv).rgb; float l=dot(nt,vec3(.5,.4,.1)); vec3 night=vec3(1.,.78,.5)*smoothstep(.12,.7,l)*.9+nt*vec3(.25,.3,.45)+vec3(.01,.016,.03);
vec3 c=mix(night,day,d); float rim=pow(1.-max(dot(n,normalize(cameraPosition-vP)),0.),3.);
c+=vec3(.25,.45,.8)*rim*(.25+.6*d); gl_FragColor=vec4(c,1.); }`;
const air = `uniform vec3 sun; varying vec3 vN; varying vec3 vP;
void main(){ vec3 n=normalize(vN);
float g=clamp(-dot(n,normalize(cameraPosition-vP))*3.2,0.,1.); float s=.35+.65*smoothstep(-.4,.6,dot(n,sun));
gl_FragColor=vec4(vec3(.3,.55,1.)*(g*g)*s*.8,1.); }`;

function ring(el: Elements, dt: number, n = 180) {
  const T = periodSec(el);
  const a = new Float32Array((n + 1) * 3);
  for (let i = 0; i <= n; i++) a.set(S(position(el, dt + (T * i) / n)), i * 3);
  return a;
}

function useDot() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.25, "rgba(255,255,255,.9)");
    r.addColorStop(0.5, "rgba(255,255,255,.25)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);
}

function Earth({ clock }: { clock: React.RefObject<number> }) {
  const [d0, n0] = useTexture(["/textures/earth-day.jpg", "/textures/earth-night.jpg"]);
  const ref = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(() => {
    const prep = (t: THREE.Texture) => {
      const c = t.clone();
      c.anisotropy = 8;
      c.needsUpdate = true;
      return c;
    };
    return { dayMap: { value: prep(d0) }, nightMap: { value: prep(n0) }, sun: { value: new THREE.Vector3(1, 0, 0) } };
  }, [d0, n0]);
  useFrame(() => {
    const t = clock.current;
    if (ref.current) ref.current.rotation.y = gmst(t);
    uniforms.sun.value.set(...toScene(sunVec(t).map((x) => x * 6378.137) as Vec));
  });
  return (
    <>
      <mesh ref={ref}>
        <sphereGeometry args={[1, 96, 64]} />
        <shaderMaterial vertexShader={vert} fragmentShader={frag} uniforms={uniforms} />
      </mesh>
      <mesh scale={1.045}>
        <sphereGeometry args={[1, 64, 48]} />
        <shaderMaterial vertexShader={vert} fragmentShader={air} uniforms={uniforms} side={THREE.BackSide} blending={THREE.AdditiveBlending} transparent depthWrite={false} />
      </mesh>
    </>
  );
}

function Stars() {
  const geo = useMemo(() => {
    const a = new Float32Array(2400 * 3);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2400; i++) {
      const z = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      a.set([r * Math.cos(th) * 40, z * 40, r * Math.sin(th) * 40], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(a, 3));
    return g;
  }, []);
  return (
    <points geometry={geo}>
      <pointsMaterial size={0.09} color="#9fb2c8" transparent opacity={0.55} depthWrite={false} />
    </points>
  );
}

function Lines({ orbits, at, opacity }: { orbits: GlobeOrbit[]; at: number; opacity: number }) {
  const obj = useMemo(() => {
    const n = orbits.length > 60 ? 90 : 160;
    const P = new Float32Array(orbits.length * n * 6);
    const Cc = new Float32Array(orbits.length * n * 6);
    const col = new THREE.Color();
    orbits.forEach((o, k) => {
      const r = ring(o.el, at - o.tref, n);
      col.set(o.color).multiplyScalar(o.opacity ?? 1);
      for (let i = 0; i < n; i++) {
        const j = (k * n + i) * 6;
        P.set(r.subarray(i * 3, i * 3 + 6), j);
        Cc.set([col.r, col.g, col.b, col.r, col.g, col.b], j);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("color", new THREE.BufferAttribute(Cc, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  }, [orbits, at, opacity]);
  useEffect(() => () => {
    obj.geometry.dispose();
    (obj.material as THREE.Material).dispose();
  }, [obj]);
  return <primitive object={obj} />;
}

function Swarm({ items, clock, onPick, ids }: { items: GlobeSwarm; clock: React.RefObject<number>; onPick?: (id: string) => void; ids?: string[] }) {
  const dot = useDot();
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(items.length * 3), 3));
    const c = new Float32Array(items.length * 3);
    const col = new THREE.Color();
    items.forEach((it, i) => {
      col.set(it.color);
      c.set([col.r, col.g, col.b], i * 3);
    });
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    return g;
  }, [items]);
  useEffect(() => () => geo.dispose(), [geo]);
  const tmp = useMemo<Vec>(() => [0, 0, 0], []);
  useFrame(() => {
    const t = clock.current;
    const arr = geo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if ((it.from !== undefined && t < it.from) || (it.to !== undefined && t > it.to)) {
        arr.setXYZ(i, 0, 0, 0);
        continue;
      }
      const p = S(position(it.el, t - it.tref, tmp));
      arr.setXYZ(i, p[0], p[1], p[2]);
    }
    arr.needsUpdate = true;
  });
  return (
    <points
      geometry={geo}
      frustumCulled={false}
      onClick={onPick && ids ? (e) => {
        if (e.index !== undefined && e.delta < 5) {
          e.stopPropagation();
          onPick(ids[e.index]);
        }
      } : undefined}
    >
      <pointsMaterial map={dot} size={items.length > 300 ? 0.045 : 0.07} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
}

function Focus({ o, clock }: { o: GlobeOrbit; clock: React.RefObject<number> }) {
  const dot = useDot();
  const sprite = useRef<THREE.Sprite>(null);
  const N = 200;
  const obj = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((N + 1) * 3), 3));
    const c = new Float32Array((N + 1) * 3);
    const col = new THREE.Color(o.color);
    for (let i = 0; i <= N; i++) {
      const k = 0.18 + 0.82 * (i / N) ** 2.2;
      c.set([col.r * k, col.g * k, col.b * k], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    return new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  }, [o.color]);
  useFrame(() => {
    const dt = clock.current - o.tref;
    const T = periodSec(o.el);
    const arr = obj.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i <= N; i++) {
      const p = S(position(o.el, dt - T * (1 - i / N)));
      arr.setXYZ(i, p[0], p[1], p[2]);
    }
    arr.needsUpdate = true;
    sprite.current?.position.set(...S(position(o.el, dt)));
  });
  return (
    <>
      <primitive object={obj} frustumCulled={false} />
      <sprite ref={sprite} scale={0.16}>
        <spriteMaterial map={dot} color={o.color} blending={THREE.AdditiveBlending} depthWrite={false} transparent />
      </sprite>
    </>
  );
}

function Sightings({ items }: { items: GlobeSighting[] }) {
  const obj = useMemo(() => {
    const P: number[] = [];
    const Cc: number[] = [];
    const col = new THREE.Color();
    for (const s of items) {
      const g = toScene(observer(siteEcef(s.lat, s.lon), s.t).r);
      const p = S(position(s.el, s.t - s.tref));
      col.set(s.color).multiplyScalar(s.active ? 1 : 0.45);
      P.push(...g, ...p);
      Cc.push(col.r, col.g, col.b, col.r, col.g, col.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(Cc, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  }, [items]);
  return (
    <>
      <primitive object={obj} />
      {items.map((s) => (
        <mesh key={s.id} position={S(position(s.el, s.t - s.tref))}>
          <sphereGeometry args={[s.active ? 0.022 : 0.013, 12, 12]} />
          <meshBasicMaterial color={s.active ? "#ffffff" : s.color} />
        </mesh>
      ))}
    </>
  );
}

function Sites({ sites, clock }: { sites: GlobeSite[]; clock: React.RefObject<number> }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = gmst(clock.current);
  });
  return (
    <group ref={ref}>
      {sites.map((s) => (
        <mesh key={s.id} position={toScene(unit(siteEcef(s.lat, s.lon)).map((x) => x * 6378.137 * 1.006) as Vec)}>
          <sphereGeometry args={[s.active ? 0.016 : 0.01, 10, 10]} />
          <meshBasicMaterial color={s.active ? "#ffffff" : "#6fdccf"} />
        </mesh>
      ))}
    </group>
  );
}

function Rig({ look }: { look?: Vec | null }) {
  const camera = useThree((s) => s.camera);
  const goal = useRef<THREE.Vector3 | null>(null);
  useEffect(() => {
    if (!look) return;
    const v = new THREE.Vector3(...toScene(look)).normalize();
    v.y = Math.max(-0.5, Math.min(0.75, v.y * 0.8));
    goal.current = v.normalize();
  }, [look]);
  useFrame((_, dt) => {
    if (!goal.current) return;
    const d = camera.position.length();
    const cur = camera.position.clone().normalize();
    cur.lerp(goal.current, 1 - Math.exp(-dt * 3)).normalize();
    camera.position.copy(cur.multiplyScalar(d));
    camera.lookAt(0, 0, 0);
    if (cur.normalize().distanceTo(goal.current) < 0.003) goal.current = null;
  });
  return <OrbitControls enablePan={false} enableDamping dampingFactor={0.08} rotateSpeed={0.5} minDistance={1.5} maxDistance={9} onStart={() => (goal.current = null)} />;
}

export default function OrbitGlobe({ clock, orbits, focus, ghosts, sightings, sites, swarm, look, onPick }: GlobeProps) {
  const at = useMemo(() => (orbits?.length ? orbits[0].tref : 0), [orbits]);
  const ghostAt = useMemo(() => (ghosts?.length ? ghosts[0].tref : 0), [ghosts]);
  const swarmItems = useMemo(() => swarm ?? orbits?.map((o) => ({ el: o.el, tref: o.tref, color: o.color })) ?? [], [swarm, orbits]);
  const ids = useMemo(() => (swarm ? undefined : orbits?.map((o) => o.id)), [swarm, orbits]);
  return (
    <Canvas camera={{ position: [2.6, 2.2, 3.2], fov: 38, near: 0.05, far: 100 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }} raycaster={{ params: { Points: { threshold: 0.04 } } as THREE.RaycasterParameters }}>
      <Stars />
      <Earth clock={clock} />
      {orbits && orbits.length > 0 && <Lines orbits={orbits} at={at} opacity={orbits.length > 60 ? 0.16 : 0.3} />}
      {ghosts && ghosts.length > 0 && <Lines orbits={ghosts} at={ghostAt} opacity={0.12} />}
      {swarmItems.length > 0 && <Swarm items={swarmItems} clock={clock} onPick={onPick} ids={ids} />}
      {focus && <Focus o={focus} clock={clock} />}
      {sightings && sightings.length > 0 && <Sightings items={sightings} />}
      {sites && <Sites sites={sites} clock={clock} />}
      <Rig look={look} />
    </Canvas>
  );
}
