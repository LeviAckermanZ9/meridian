"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, useTexture } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { CATALOG } from "@/lib/catalog";
import { geoToVec, visualRadius } from "@/lib/geo";
import { GROUP_COLOR } from "@/lib/palette";
import { propagateState } from "@/lib/propagate";
import type { SimClock } from "@/lib/sim-clock";
import { STATIONS } from "@/lib/stations";
import { subsolar } from "@/lib/sun";
import type { CatalogObject } from "@/lib/types";

type EarthViewProps = {
  clock: React.RefObject<SimClock | null>;
  objects: CatalogObject[];
  selectedId: number | null;
  secondaryId: number | null;
  stationId: string;
  onSelectObject: (id: number) => void;
  onSelectStation: (id: string) => void;
  onHover: (id: number | null) => void;
};

const globeVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const globeFragment = /* glsl */ `
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform vec3 sunDirection;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  void main() {
    vec3 normal = normalize(vWorldNormal);
    float sun = dot(normal, normalize(sunDirection));
    float day = smoothstep(-0.12, 0.22, sun);
    vec3 dayColor = texture2D(dayMap, vUv).rgb;
    vec3 nightColor = texture2D(nightMap, vUv).rgb * 1.35;
    vec3 color = mix(nightColor, dayColor, day);
    color *= mix(0.72, 1.0, day);
    gl_FragColor = vec4(color, 1.0);
  }
`;

const airVertex = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const airFragment = /* glsl */ `
  uniform vec3 sunDirection;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec3 normal = normalize(vWorldNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.5);
    float sun = clamp(dot(normal, normalize(sunDirection)), 0.0, 1.0);
    vec3 color = mix(vec3(0.28, 0.48, 0.78), vec3(0.95, 0.72, 0.42), pow(sun, 1.6));
    gl_FragColor = vec4(color, fresnel * 0.9);
  }
`;

function Graticule() {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const push = (lat: number, lon: number) => {
      positions.push(...geoToVec(lat, lon, 1.004));
    };
    for (let lat = -60; lat <= 60; lat += 30) {
      for (let lon = -180; lon < 180; lon += 4) {
        push(lat, lon);
        push(lat, Math.min(180, lon + 4));
      }
    }
    for (let lon = -150; lon <= 180; lon += 30) {
      for (let lat = -86; lat < 86; lat += 4) {
        push(lat, lon);
        push(lat + 4, lon);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, []);

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#b7c6d6" transparent opacity={0.16} />
    </lineSegments>
  );
}

function GuideRing({ radius, color }: { radius: number; color: string }) {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const segments = 160;
    for (let i = 0; i < segments; i += 1) {
      const a = (i / segments) * Math.PI * 2;
      const b = ((i + 1) / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      positions.push(Math.cos(b) * radius, 0, Math.sin(b) * radius);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, [radius]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color={color} transparent opacity={0.45} />
    </lineSegments>
  );
}

function splitTrack(points: [number, number, number][], lons: number[]) {
  const segments: [number, number, number][] = [];
  for (let i = 1; i < points.length; i += 1) {
    if (Math.abs(lons[i] - lons[i - 1]) > 180) continue;
    segments.push(points[i - 1], points[i]);
  }
  return segments;
}

function Scene({
  clock,
  objects,
  selectedId,
  secondaryId,
  stationId,
  onSelectObject,
  onSelectStation,
  onHover,
}: EarthViewProps) {
  const [daySource, nightSource] = useTexture(["/textures/earth-day.jpg", "/textures/earth-night.jpg"]);
  const dayMap = useMemo(() => {
    const texture = daySource.clone();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }, [daySource]);
  const nightMap = useMemo(() => {
    const texture = nightSource.clone();
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }, [nightSource]);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const secondaryHaloRef = useRef<THREE.Mesh>(null);
  const stemRef = useRef<THREE.BufferGeometry>(null);
  const linkRef = useRef<THREE.BufferGeometry>(null);
  const trackRef = useRef<THREE.BufferGeometry>(null);
  const ids = useRef<number[]>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const sunUniform = useMemo(() => ({ value: new THREE.Vector3(1, 0, 0) }), []);
  const trackKey = useRef("");

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const color = new THREE.Color("#ffffff");
    for (let i = 0; i < objects.length; i += 1) {
      mesh.setColorAt(i, color.set(GROUP_COLOR[objects[i].group]));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [objects]);

  useFrame(() => {
    const simMs = clock.current?.simMs ?? Date.now();
    const date = new Date(simMs);
    const sun = subsolar(date);
    const sunVec = geoToVec(sun.lat, sun.lon, 1);
    sunUniform.value.set(sunVec[0], sunVec[1], sunVec[2]);

    const mesh = meshRef.current;
    if (!mesh) return;
    const nextIds: number[] = [];
    const focusPoints: {
      selected: THREE.Vector3 | null;
      secondary: THREE.Vector3 | null;
      ground: THREE.Vector3 | null;
    } = { selected: null, secondary: null, ground: null };

    objects.forEach((object, index) => {
      const state = propagateState(object, date);
      if (!state) return;
      const radius = visualRadius(state.geodetic.altKm, object.regime);
      const [x, y, z] = geoToVec(state.geodetic.lat, state.geodetic.lon, radius);
      const focus = object.noradId === selectedId || object.noradId === secondaryId;
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(focus ? 2.3 : 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      nextIds[index] = object.noradId;
      if (object.noradId === selectedId) {
        focusPoints.selected = new THREE.Vector3(x, y, z);
        const ground = geoToVec(state.geodetic.lat, state.geodetic.lon, 1.01);
        focusPoints.ground = new THREE.Vector3(...ground);
      }
      if (object.noradId === secondaryId) focusPoints.secondary = new THREE.Vector3(x, y, z);
    });
    const selectedPos = focusPoints.selected;
    const secondaryPos = focusPoints.secondary;
    const selectedGround = focusPoints.ground;
    ids.current = nextIds;
    mesh.count = objects.length;
    mesh.instanceMatrix.needsUpdate = true;

    if (haloRef.current) {
      haloRef.current.visible = Boolean(selectedPos);
      if (selectedPos) haloRef.current.position.copy(selectedPos);
    }
    if (secondaryHaloRef.current) {
      secondaryHaloRef.current.visible = Boolean(secondaryPos);
      if (secondaryPos) secondaryHaloRef.current.position.copy(secondaryPos);
    }
    const stem = stemRef.current;
    if (stem && selectedPos && selectedGround) {
      const position = stem.getAttribute("position") as THREE.BufferAttribute;
      position.setXYZ(0, selectedGround.x, selectedGround.y, selectedGround.z);
      position.setXYZ(1, selectedPos.x, selectedPos.y, selectedPos.z);
      position.needsUpdate = true;
    }
    const link = linkRef.current;
    if (link) {
      const position = link.getAttribute("position") as THREE.BufferAttribute;
      if (selectedPos && secondaryPos) {
        position.setXYZ(0, selectedPos.x, selectedPos.y, selectedPos.z);
        position.setXYZ(1, secondaryPos.x, secondaryPos.y, secondaryPos.z);
        link.setDrawRange(0, 2);
      } else {
        link.setDrawRange(0, 0);
      }
      position.needsUpdate = true;
    }

    const selected = objects.find((object) => object.noradId === selectedId);
    if (selected && trackRef.current) {
      const key = `${selected.noradId}:${Math.floor(simMs / 120_000)}`;
      if (key !== trackKey.current) {
        trackKey.current = key;
        const periodMin = 1440 / selected.omm.MEAN_MOTION;
        const samples = selected.regime === "LEO" ? 220 : 140;
        const step = (periodMin * 60 * 1000) / samples;
        const points: [number, number, number][] = [];
        const lons: number[] = [];
        for (let i = 0; i <= samples; i += 1) {
          const state = propagateState(selected, new Date(simMs + i * step));
          if (!state) continue;
          const radius = visualRadius(state.geodetic.altKm, selected.regime) * 0.995;
          points.push(geoToVec(state.geodetic.lat, state.geodetic.lon, Math.max(1.02, radius)));
          lons.push(state.geodetic.lon);
        }
        const segments = splitTrack(points, lons);
        const flat = new Float32Array(segments.length * 3);
        segments.forEach((point, index) => {
          flat[index * 3] = point[0];
          flat[index * 3 + 1] = point[1];
          flat[index * 3 + 2] = point[2];
        });
        trackRef.current.setAttribute("position", new THREE.BufferAttribute(flat, 3));
        trackRef.current.setDrawRange(0, segments.length);
        trackRef.current.computeBoundingSphere();
      }
    }
  });

  return (
    <>
      <mesh>
        <sphereGeometry args={[1, 96, 96]} />
        <shaderMaterial
          vertexShader={globeVertex}
          fragmentShader={globeFragment}
          uniforms={{
            dayMap: { value: dayMap },
            nightMap: { value: nightMap },
            sunDirection: sunUniform,
          }}
        />
      </mesh>
      <mesh scale={1.025}>
        <sphereGeometry args={[1, 64, 64]} />
        <shaderMaterial
          vertexShader={airVertex}
          fragmentShader={airFragment}
          uniforms={{ sunDirection: sunUniform }}
          transparent
          depthWrite={false}
          side={THREE.BackSide}
        />
      </mesh>
      <Graticule />
      <GuideRing radius={1.46} color="#e6c36a" />
      <GuideRing radius={1.78} color="#8eb6ff" />
      <instancedMesh
        ref={meshRef}
        args={[undefined, undefined, CATALOG.objects.length]}
        onClick={(event) => {
          event.stopPropagation();
          const id = ids.current[event.instanceId ?? -1];
          if (id) onSelectObject(id);
        }}
        onPointerMove={(event) => {
          event.stopPropagation();
          const id = ids.current[event.instanceId ?? -1];
          if (id) onHover(id);
        }}
        onPointerOut={() => onHover(null)}
      >
        <sphereGeometry args={[0.014, 12, 12]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <mesh ref={haloRef} visible={false}>
        <sphereGeometry args={[0.034, 16, 16]} />
        <meshBasicMaterial color="#f4f7fb" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <mesh ref={secondaryHaloRef} visible={false}>
        <sphereGeometry args={[0.03, 16, 16]} />
        <meshBasicMaterial color="#ffb15a" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <lineSegments>
        <bufferGeometry ref={stemRef}>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(6), 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#f4f7fb" transparent opacity={0.55} />
      </lineSegments>
      <lineSegments>
        <bufferGeometry ref={linkRef}>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(6), 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#ffb15a" transparent opacity={0.85} />
      </lineSegments>
      <lineSegments>
        <bufferGeometry ref={trackRef}>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(6), 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#7ee0d6" transparent opacity={0.7} />
      </lineSegments>
      {STATIONS.map((station) => {
        const [x, y, z] = geoToVec(station.lat, station.lon, 1.012);
        const active = station.id === stationId;
        return (
          <mesh
            key={station.id}
            position={[x, y, z]}
            onClick={(event) => {
              event.stopPropagation();
              onSelectStation(station.id);
            }}
          >
            <sphereGeometry args={[active ? 0.016 : 0.01, 10, 10]} />
            <meshBasicMaterial color={active ? "#f0b45a" : "#d7e2ee"} />
          </mesh>
        );
      })}
    </>
  );
}

function EarthView(props: EarthViewProps) {
  const controls = useRef<OrbitControlsImpl>(null);
  const initial = useMemo(() => geoToVec(16, 82, 3.15), []);

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: initial, fov: 34, near: 0.01, far: 40 }}
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true }}
        onPointerMissed={() => props.onHover(null)}
      >
        <Scene {...props} />
        <OrbitControls
          ref={controls}
          enablePan={false}
          enableDamping
          dampingFactor={0.08}
          rotateSpeed={0.55}
          zoomSpeed={0.7}
          minDistance={1.35}
          maxDistance={8}
        />
      </Canvas>
      <button
        type="button"
        className="absolute right-3 bottom-3 rounded-md border border-border/80 bg-background/80 px-2.5 py-1 font-mono text-[10px] tracking-wide text-muted-foreground uppercase backdrop-blur hover:text-foreground"
        onClick={() => controls.current?.reset()}
      >
        Frame India
      </button>
    </div>
  );
}

export { EarthView };
