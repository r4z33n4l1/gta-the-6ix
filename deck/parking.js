import { place } from "./location.js";
import { mobile } from "./mobile.js";
import { surfaceHeight } from "./spatial.js";
import * as T from "./three.js";
import { canvasMap } from "./surfaces.js";
import { modelLoader } from "./models.js";

export function loadCars() {
  const loader = modelLoader();
  return Promise.all(
    ["realistic-modern-car", "red-crossover-suv"].map(async (name) => {
      const path = (mobile ? "mobile/" : "") + name + ".glb";
      const { scene } = await loader.loadAsync(new URL(path, import.meta.url).href);
      const mesh = scene.getObjectByName("Mesh");
      mesh.geometry.computeBoundingBox();
      mesh.material.roughness = 0.75;
      mesh.material.envMapIntensity = 1.6;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    }),
  );
}

// a moving contact patch is independent of the city's cached sunlight pass.
function parkedShadow() {
  const map = canvasMap(144, 288, (ctx, w, h) => {
    ctx.filter = "blur(9px)";
    ctx.fillStyle = "#000b";
    ctx.beginPath();
    ctx.roundRect(27, 44, w - 54, h - 88, 25);
    ctx.fill();
    ctx.filter = "blur(4px)";
    ctx.fillStyle = "#000d";
    ctx.beginPath();
    ctx.roundRect(35, 59, w - 70, h - 118, 19);
    ctx.fill();
    ctx.filter = "blur(2px)";
    for (const x of [35, 109]) {
      for (const y of [83, 211]) ctx.fillRect(x - 7, y - 12, 14, 24);
    }
  });
  map.flipY = true;
  return new T.Mesh(
    new T.PlaneGeometry(3.05, 6.1).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
}

function parkedModel(source, suv, licence, light, shade) {
  const group = new T.Object3D();
  const car = source.clone();
  // never bake a movable body into the district's static shadow map.
  car.castShadow = false;
  car.scale.setScalar(suv ? 2.16 : 2.39);
  car.position.y = 0.018 - car.geometry.boundingBox.min.y * car.scale.y;
  const shadow = shade.clone();
  shadow.position.y = 0.034;
  if (suv) shadow.scale.z = 0.91;
  const plate = licence.clone();
  plate.position.set(0, suv ? 0.99 : 0.59, suv ? -1.99 : -2.274);
  plate.rotation.y = Math.PI;
  group.add(car, shadow, plate);

  // follow the tailgate curve of the two source models in metres.
  const shape = new T.PlaneGeometry(1, 1, 8, 1);
  const points = shape.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const t = points.getX(i) + 0.5;
    const x = suv ? 0.46 + 0.32 * t : 0.35 + 0.365 * t;
    const y = (suv ? 1.035 : 0.923) + 0.04 * t + points.getY(i) * (0.073 + 0.04 * t);
    const depth = suv
      ? 1.958 - 0.056 * t - 0.08 * t * t
      : 2.156 - 0.04 * t - 0.08 * t * t - 0.15 * (y - 0.918);
    points.setXYZ(i, -x, y, -depth);
  }
  shape.computeVertexNormals();
  for (const side of [-1, 1]) {
    const lamp = new T.Mesh(shape, light);
    lamp.scale.x = side;
    group.add(lamp);
  }
  return group;
}

export function parkCars(scene, cars, positions) {
  const shade = parkedShadow();
  const rows = Math.max(1, Math.ceil(positions.length / 4));
  const plate = canvasMap(1024, 128 * rows, (ctx) => {
    for (let i = 0; i < positions.length; i++) {
      ctx.save();
      ctx.translate((i % 4) * 256, Math.floor(i / 4) * 128);
      const w = 256,
        h = 128;
      ctx.fillStyle = "#172735";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#f2f0e4";
      ctx.fillRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = "#22457b";
      ctx.font = "bold 22px Arial";
      ctx.textAlign = "center";
      ctx.fillText(place.plate, 128, 30);
      ctx.font = "bold 60px Arial";
      const prefix = place.prefixes[i % place.prefixes.length];
      ctx.fillText(prefix + "  " + (100 + ((316 + 173 * i) % 900)), 128, 97, 226);
      ctx.restore();
    }
  });
  plate.flipY = true;
  const licence = new T.Mesh(new T.PlaneGeometry(0.32, 0.16), new T.MeshStandardMaterial({ map: plate }));
  const lens = canvasMap(256, 64, (ctx, w, h) => {
    ctx.fillStyle = "#390712";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#96111c";
    ctx.fillRect(4, 5, 248, 54);
    ctx.fillStyle = "#ed2431";
    ctx.fillRect(7, 8, 239, 9);
    ctx.fillRect(7, 46, 239, 9);
    ctx.fillRect(235, 15, 11, 32);
    ctx.fillStyle = "#47121a";
    ctx.fillRect(12, 22, 207, 18);
    ctx.fillStyle = "#c4b8b6";
    ctx.fillRect(13, 23, 67, 16);
  });
  const light = new T.MeshStandardMaterial({
    map: lens,
    emissiveMap: lens,
    emissive: 0xffffff,
    emissiveIntensity: 0.2,
    roughness: 0.22,
  });
  const models = cars.map((car, i) => parkedModel(car, i === 1, licence, light, shade));
  const colours = [0xf5f7ff, 0x53687a, 0xffffff, 0x1f2b37, 0xbac2c5, 0xeddfcc];
  const groundAt = surfaceHeight(scene);
  const circles = [];
  const fleet = positions.map(([x, z, angle], id) => {
    const suv = id % 4 === 0;
    const group = models[suv ? 1 : 0].clone();
    group.name = "parked-" + id;
    if (!suv) {
      const car = group.children[0];
      car.material = car.material.clone();
      car.material.color.setHex(colours[id % colours.length]);
    }
    // one texture atlas keeps distinct plates on all parked cars.
    const tag = group.children[2];
    tag.geometry = tag.geometry.clone();
    const uv = tag.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, ((id % 4) + uv.getX(i)) / 4, 1 - (Math.floor(id / 4) + 1 - uv.getY(i)) / rows);
    }
    scene.add(group);
    const spine = [
      [0, 0, 0.99],
      [0, 0, 0.99],
      [0, 0, 0.99],
    ];
    circles.push(...spine);
    let groundX = x,
      groundZ = z;
    function move(u, v, heading) {
      if (Math.hypot(u - groundX, v - groundZ) > 0.25) {
        groundX = u;
        groundZ = v;
        group.position.y = groundAt(u, v, 0.25);
      }
      group.position.x = u;
      group.position.z = v;
      group.rotation.y = Math.PI - heading;
      for (let i = 0; i < 3; i++) {
        const d = (i - 1) * 1.27;
        spine[i][0] = u + Math.sin(heading) * d;
        spine[i][1] = v - Math.cos(heading) * d;
      }
    }
    function restore() {
      groundX = x;
      groundZ = z;
      group.position.y = 0;
      move(x, z, -angle);
    }
    restore();
    return { group, move, restore };
  });

  // render from the current position, including after a collision or during replay.
  // the camera and simulation keep all obstacle discs even for distant cars.
  function detail(eye) {
    for (const { group } of fleet) {
      const d2 = group.position.distanceToSquared(eye);
      group.visible = d2 < 240 ** 2;
      if (!group.visible) continue;
      const [, shadow, plate, left, right] = group.children;
      shadow.visible = d2 < 120 ** 2;
      plate.visible = left.visible = right.visible = d2 < 55 ** 2;
    }
  }

  // the exported snapshot contains all displaced cars, including those at rest.
  let previous = "",
    displaced = new Set();
  function sync(parked) {
    if (parked === previous) return;
    previous = parked;
    const next = new Set();
    if (parked) {
      for (const row of parked.split(";")) {
        const [id, x, z, heading] = row.split(",").map(Number);
        if (!fleet[id] || !Number.isFinite(x + z + heading)) continue;
        fleet[id].move(x, z, heading);
        next.add(id);
      }
    }
    for (const id of displaced) if (!next.has(id)) fleet[id].restore();
    displaced = next;
  }

  // swap only the original three discs per parked car for live references.
  function cameraObstacles(obstacles) {
    const fixed = obstacles.filter(
      ([x, z, r]) => r !== 0.99 || !positions.some(([u, v]) => Math.hypot(x - u, z - v) < 1.29),
    );
    return { fixed, moving: circles };
  }
  return { sync, detail, cameraObstacles };
}

// curved front panel in vehicle space so the reflections turn with the car
export function driverHood() {
  const mesh = new T.PlaneGeometry(1, 1, 112, 32);
  const points = mesh.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const t = points.getX(i) * 2;
    const s = points.getY(i) + 0.5;
    const edge = Math.abs(t);
    const crease = Math.exp(-((edge - 0.62 - 0.18 * s) ** 2) / 0.007);
    const arch = Math.exp(-((edge - 0.89) ** 2) / 0.009);
    const forward = 0.65 + s * (1.41 - 0.28 * edge ** 4);
    const height =
      0.91 -
      0.068 * s -
      0.127 * s ** 5 -
      0.09 * edge ** 4 +
      0.021 * crease +
      0.058 * arch -
      0.167 * edge ** 30;
    points.setXYZ(i, 0.26 + t * (0.97 - 0.06 * s), height, -forward);
  }
  mesh.computeVertexNormals();
  const paint = new T.MeshStandardMaterial({
    color: 0x3d566a,
    metalness: 0.86,
    roughness: 0.122,
    envMapIntensity: 1.36,
  });
  const hood = new T.Mesh(mesh, paint);
  hood.receiveShadow = true;
  return hood;
}
