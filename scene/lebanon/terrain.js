import * as T from "./three.js";

// local x points south, z west. the atlas starts in the northwest.
const tile = 128;
let cells, stride, step, column, span, north, west, bounds;
const uv = (x, z) => [(west - z) / (column*cells), (x - north) / span];
const clamp = (x, top) => Math.max(0, Math.min(top, x));
let samples;
let street = false;

function height(row, col) {
  const h = samples[row * stride + col];
  if (!street) return h;
  // sink the low resolution terrain beneath the street mesh. ease out along the suburbs.
  const x = north + row * step,
    z = west - col * step;
  const d = Math.max(-2700 - x, x - 3750, -4000 - z, z - 3500);
  const t = clamp((d - 260) / 2500, 1);
  return -1.4 + (h + 1.4) * t * t * (3 - 2 * t);
}

export function terrainHeight(x, z) {
  if (!samples) return 0;
  const i = clamp((x - north) / step, cells),
    j = clamp((west - z) / column, cells);
  const row = Math.min(cells - 1, Math.floor(i)),
    col = Math.min(cells - 1, Math.floor(j));
  const a = i - row,
    b = j - col,
    s = height(row + 1, col),
    e = height(row, col + 1);
  // use the same diagonal as the nearest detail level, including near cliffs.
  return a + b <= 1
    ? (1 - a - b) * height(row, col) + a * s + b * e
    : (a + b - 1) * height(row + 1, col + 1) + (1 - a) * e + (1 - b) * s;
}

// even a distant tile keeps every edge vertex. a triangle fan along the rim
// stitches it to any neighboring resolution without skirts or visible gaps.
function topology(skip) {
  const ids = new Map(),
    offsets = [],
    indices = [];
  function vertex(row, col) {
    const key = row * (tile + 1) + col;
    if (!ids.has(key)) {
      ids.set(key, offsets.length);
      offsets.push([row, col]);
    }
    return ids.get(key);
  }
  for (let i = 0; i < tile; i += skip)
    for (let j = 0; j < tile; j += skip) {
      const r = i + skip,
        c = j + skip;
      const corners = [
        [i, j],
        [r, j],
        [r, c],
        [i, c],
      ];
      if (skip === 1 || (i && j && r < tile && c < tile)) {
        const [a, b, d, e] = corners.map(([x, z]) => vertex(x, z));
        indices.push(a, b, e, b, d, e);
        continue;
      }
      const middle = vertex(i + skip / 2, j + skip / 2);
      for (let k = 0; k < 4; k++) {
        const [x, z] = corners[k],
          [u, v] = corners[(k + 1) % 4];
        const border = (x === u && (x === 0 || x === tile)) || (z === v && (z === 0 || z === tile));
        const n = border ? skip : 1;
        let prev = vertex(x, z);
        for (let m = 1; m <= n; m++) {
          const id = vertex(x + ((u - x) * m) / n, z + ((v - z) * m) / n);
          indices.push(middle, prev, id);
          prev = id;
        }
      }
    }
  return { offsets, index: indices };
}

async function asset(name) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error("Unable to load " + name);
  return response;
}

// the national texture doubles as the chart. a second satellite pass covers
// greater beirut at 12 m per pixel and fades out across a 3 km perimeter.
function coastalDetail(material) {
  const detailNorth = -30720,
    detailWest = 9600,
    width = 4096 * 12;
  const westOffset = (detailWest - west).toFixed(1);
  const northOffset = (detailNorth - north).toFixed(1);
  const base = material.map;
  const localMap = { value: base },
    strength = { value: 0 };
  let wanted = false,
    pending = false,
    failed = false,
    loadedAt = 0;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.coastMap = localMap;
    shader.uniforms.coastStrength = strength;
    shader.fragmentShader =
      `
      uniform sampler2D coastMap;
      uniform float coastStrength;
      ` +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `
        vec4 surface = texture2D(map, vMapUv);
        if (coastStrength > 0.0) {
          vec2 metres = (vMapUv - vec2(0.0,1.0)) * ${span.toFixed(1)};
          vec2 offset = vec2(${westOffset}, ${northOffset});
          vec2 localUv = vec2(0.0,1.0) + (metres + offset) / ${width.toFixed(1)};
          vec2 edge = min(localUv, 1.0 - localUv);
          float feather = smoothstep(0.0, 0.0625, min(edge.x,edge.y));
          if (feather > 0.0) {
            surface = mix(surface, texture2D(coastMap, localUv), feather * coastStrength);
          }
        }
        diffuseColor *= surface;
      `,
        )
        .replace(
          "#include <fog_fragment>",
          `
        #if defined(USE_FOG) && defined(FOG_EXP2)
          // keep the mountains visible in clear air. in thick weather the
          // terrain and street meshes must fade into the same bank of fog.
          float density = mix(.000033, fogDensity, smoothstep(.00018,.000275,fogDensity));
          float haze = 1.0 - exp(-density * density * vFogDepth * vFogDepth);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, haze);
        #endif`,
        );
  };
  function release() {
    wanted = false;
    if (localMap.value !== base) localMap.value.dispose();
    localMap.value = base;
    strength.value = 0;
  }
  function update(x, z) {
    // hysteresis avoids repeatedly loading a texture at the edge of visibility.
    const distance = Math.max(Math.abs(x - detailNorth - width / 2), Math.abs(z - detailWest + width / 2));
    if (distance > (wanted ? 94000 : 80000)) {
      if (wanted) release();
      return;
    }
    wanted = true;
    if (localMap.value !== base) {
      strength.value = clamp((performance.now() - loadedAt) / 440, 1);
      return;
    }
    if (pending || failed) return;
    pending = true;
    new T.TextureLoader()
      .loadAsync(new URL("beirut-color.webp", import.meta.url).href)
      .then((map) => {
        if (!wanted) return map.dispose();
        map.colorSpace = T.SRGBColorSpace;
        map.anisotropy = 8;
        localMap.value = map;
        loadedAt = performance.now();
      })
      .catch((error) => {
        failed = true;
        console.warn("Using national imagery for Beirut", error);
      })
      .finally(() => {
        pending = false;
      });
  }
  return { update, release };
}

export async function createTerrain(scene, profile) {
  cells = profile?.cells ?? 2048;
  stride = cells + 1;
  bounds = profile?.imageBounds ?? [-184320,-230400,184320,138240];
  north = bounds[0];
  west = bounds[3];
  span = bounds[2] - north;
  step = span / cells;
  column = (west - bounds[1]) / cells;
  const [data, texture, border] = await Promise.all([
    asset(profile ? "world.bin" : "lebanon-height.bin").then((r) => r.arrayBuffer()),
    // decode the atlas off the main thread now; its first upload would
    // otherwise decode it there, a long stall on a slow machine.
    new T.TextureLoader()
      .loadAsync(new URL(profile ? "world.webp" : "lebanon-color.webp", import.meta.url).href)
      .then((texture) => Promise.resolve(texture.image?.decode?.()).catch(() => {}).then(() => texture)),
    profile ? null : asset("lebanon-border.json").then((r) => r.json()),
  ]);
  if (data.byteLength !== stride * stride * 2) throw new Error("Invalid elevation grid");
  samples = new Int16Array(data);
  street = false;
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const group = new T.Group();
  group.name = "Regional terrain";
  // the atlas already includes slope shading and a satellite-based natural light pass.
  const material = new T.MeshBasicMaterial({ map: texture, toneMapped: false });
  const detail = cells === 2048 ? coastalDetail(material) : {update(){},release(){}};
  const chunks = [],
    levels = new Map();
  function rebuild(chunk, skip) {
    if (!levels.has(skip)) levels.set(skip, topology(skip));
    const { index, offsets } = levels.get(skip);
    const positions = new Float32Array(offsets.length * 3);
    const coords = new Float32Array(offsets.length * 2);
    for (let k = 0; k < offsets.length; k++) {
      const i = chunk.i + offsets[k][0],
        j = chunk.j + offsets[k][1];
      positions[k * 3] = north + i * step;
      positions[k * 3 + 1] = height(i, j) - (profile ? 0.22 : 0);
      positions[k * 3 + 2] = west - j * column;
      coords[2 * k] = j / cells;
      coords[2 * k + 1] = 1 - i / cells;
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(coords, 2));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    if (chunk.mesh) {
      chunk.mesh.geometry.dispose();
      chunk.mesh.geometry = geometry;
    } else {
      chunk.mesh = new T.Mesh(geometry, material);
      chunk.mesh.matrixAutoUpdate = false;
      group.add(chunk.mesh);
    }
    chunk.skip = skip;
  }
  for (let i = 0; i < cells; i += tile)
    for (let j = 0; j < cells; j += tile) {
      chunks.push({ i, j, x: north + (i + tile / 2) * step, z: west - (j + tile / 2) * column });
    }
  const half = (tile * Math.max(step,column)) / 2;
  const gap = (chunk, x, z) =>
    Math.hypot(Math.max(0, Math.abs(chunk.x - x) - half), Math.max(0, Math.abs(chunk.z - z) - half));
  function updateTiles(x, z) {
    for (const chunk of chunks) {
      const d = gap(chunk, x, z);
      const skip = d < 13000 ? 1 : d < 30000 ? 2 : d < 62000 ? 4 : d < 110000 ? 8 : 16;
      if (chunk.skip !== skip) rebuild(chunk, skip);
    }
  }
  function update(camera, light = 1) {
    material.color.setScalar(light);
    if (!group.visible) return;
    const { x, z } = camera.position;
    if (!street) detail.update(x, z);
    updateTiles(x, z);
  }
  function setStreetMode(enabled) {
    if (street === enabled) return;
    street = enabled;
    if (street) detail.release();
    for (const chunk of chunks) if (gap(chunk, 0, 0) < 10000) rebuild(chunk, chunk.skip);
  }
  function dispose() {
    detail.release();
    group.removeFromParent();
    for (const chunk of chunks) chunk.mesh.geometry.dispose();
    texture.dispose();
    material.dispose();
    if (samples?.buffer === data) samples = undefined;
  }
  updateTiles(0, 0);
  scene.add(group);
  return { group, bounds, uv, image: texture.image, border, update, setStreetMode, dispose };
}
