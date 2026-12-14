import * as T from "./three.js";
import { mobile } from "./mobile.js";
import { randomStream, canvasMap } from "./surfaces.js";
import { place } from "./location.js";

// each crown is a collection of angled sprays built from a photographed branch
export function plantTrees(scene, positions, maps) {
  const random = randomStream(327);
  const vector = (x, y, z) => new T.Vector3(x, y, z);
  const up = vector(0, 1, 0);
  const points = [],
    coords = [],
    colours = [],
    indices = [],
    normals = [];
  const limbs = [];
  const forks = [];
  const origin = vector(0, 0, 0);
  const fork = vector(-0.08, 2.63, 0.12);
  function branch(from, to, radius, main = false) {
    const transform = new T.Object3D();
    transform.position.lerpVectors(from, to, 0.5);
    transform.quaternion.setFromUnitVectors(up, to.clone().sub(from).normalize());
    transform.scale.set(radius, to.distanceTo(from), radius);
    transform.updateMatrix();
    limbs.push(transform.matrix);
    if (main) forks.push(transform.matrix);
  }
  branch(origin, fork, 0.205, true);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4,
      reach = 2.38 - i * 0.16;
    const centre = vector(Math.sin(a) * reach, 4.7 + i * 0.25 + random() * 1.31, Math.cos(a) * reach);
    const elbow = centre.clone().lerp(fork, 0.54).addScaledVector(up, 0.43);
    elbow.x += random() * 0.6 - 0.3;
    elbow.z += random() * 0.6 - 0.3;
    branch(fork, elbow, 0.085 - i * 0.003, true);
    branch(elbow, centre, 0.041);
    branch(elbow, centre.clone().add(vector(0.7 * Math.sin(a + 1.6), -0.15, 0.7 * Math.cos(a + 1.6))), 0.032);
    for (let j = 0; j < 68; j++) {
      const axis = vector(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
      const p = centre.clone().addScaledVector(axis, random() ** 0.43 * 1.27);
      const size = 0.36 + random() * 0.38;
      const u = vector(Math.cos(j), random() - 0.5, Math.sin(j)).multiplyScalar(size * 0.67);
      const v = vector(random() - 0.5, random() * 0.9 + 0.16, random() - 0.5)
        .normalize()
        .multiplyScalar(size);
      const normal = p.clone().sub(centre).normalize().addScaledVector(up, 0.65).normalize();
      const brightness = 0.72 + random() * 0.75;
      const k = points.length / 3;
      for (const [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        points.push(...p.clone().addScaledVector(u, x).addScaledVector(v, y).toArray());
        colours.push(brightness, brightness * 1.09, brightness * 0.86);
        coords.push(x === -1 ? 0.005 : 0.46, y === -1 ? 0.94 : 0.02);
        normals.push(...normal.toArray());
      }
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const crown = new T.BufferGeometry();
  for (const [key, array, size] of [
    ["position", points, 3],
    ["normal", normals, 3],
    ["uv", coords, 2],
    ["color", colours, 3],
  ]) {
    crown.setAttribute(key, new T.Float32BufferAttribute(array, size));
  }
  crown.setIndex(indices);
  const foliage = new T.MeshStandardMaterial({
    map: maps.leaves,
    alphaMap: maps.opacity,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: T.DoubleSide,
    vertexColors: true,
    roughness: 0.94,
    emissive: 0x0b1005,
  });
  const bark = new T.MeshStandardMaterial({ map: maps.bark, color: 0x93816b });
  // bake the common branch transforms once on phones. each tree then needs
  // just one instance matrix, including when the distant branches are swapped in.
  const cylinder = new T.CylinderGeometry(0.57, 1, 1, 7);
  const trunk = mobile ? T.mergeGeometries(limbs.map((m) => cylinder.clone().applyMatrix4(m))) : cylinder;
  const distantTrunk = mobile
    ? T.mergeGeometries(forks.map((m) => new T.CylinderGeometry(0.57, 1, 1, 5, 1, true).applyMatrix4(m)))
    : trunk;
  const shade = canvasMap(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "#000b");
    gradient.addColorStop(0.2, "#0006");
    gradient.addColorStop(1, "#0000");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  const patch = new T.PlaneGeometry(5, 5).rotateX(-Math.PI / 2);
  const shadow = new T.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false });
  // at distance, retain the crown outline with fewer, broader sprays.
  const sparse = new T.BufferGeometry();
  const farPoints = [];
  for (let i = 0; i < points.length; i += 12 * 6) {
    for (let j = 0; j < 12; j++) {
      const v = points[i + j],
        opposite = points[i + ((j + 6) % 12)];
      farPoints.push(v + 0.55 * (v - opposite));
    }
  }
  sparse.setAttribute("position", new T.Float32BufferAttribute(farPoints, 3));
  for (const [key, array, size] of [
    ["normal", normals, 3],
    ["uv", coords, 2],
    ["color", colours, 3],
  ]) {
    sparse.setAttribute(
      key,
      new T.Float32BufferAttribute(
        array.filter((_, i) => Math.floor(i / (4 * size)) % 6 === 0),
        size,
      ),
    );
  }
  sparse.setIndex(indices.slice(0, farPoints.length / 2));

  // a palm: a slim ringed trunk and a crown of drooping fronds (dhaka's streets).
  const palmTrunk = new T.CylinderGeometry(0.15, 0.22, 1, 6).translate(0, 0.5, 0);
  const palmCrown = new T.BufferGeometry();
  {
    const p = [],
      c = [],
      n = [],
      uv = [],
      ix = [];
    for (let f = 0; f < 11; f++) {
      const a = f * 2.4 + 0.3,
        ax = Math.sin(a),
        az = Math.cos(a);
      const side = [Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45];
      const lift = 0.5 - (f % 3) * 0.35;
      let prev = null;
      for (let k = 0; k <= 4; k++) {
        const t = k / 4,
          reach = 0.3 + t * 3.6,
          y = 0.15 + lift * t - 1.9 * t * t;
        const centre = [ax * reach, y, az * reach];
        const w = (1 - t * 0.7) * (0.5 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.4 + 0.1)));
        const base = p.length / 3;
        p.push(centre[0] - side[0] * w, centre[1], centre[2] - side[2] * w, centre[0] + side[0] * w, centre[1], centre[2] + side[2] * w);
        for (let j = 0; j < 2; j++) {
          n.push(0, 1, 0);
          const g = 0.62 + (f % 4) * 0.08;
          c.push(g * 0.82, g, g * 0.6);
        }
        uv.push(0.005, 0.94 - t * 0.9, 0.46, 0.94 - t * 0.9);
        if (prev !== null) ix.push(prev, prev + 1, base, prev + 1, base + 1, base);
        prev = base;
      }
    }
    for (const [key, array, size] of [
      ["position", p, 3],
      ["normal", n, 3],
      ["uv", uv, 2],
      ["color", c, 3],
    ])
      palmCrown.setAttribute(key, new T.Float32BufferAttribute(array, size));
    palmCrown.setIndex(ix);
  }

  // separate spatial batches let three cull blocks outside the camera frustum.
  // a position may carry a species: 1 rain tree (a broad umbrella), 2 palm,
  // 3 krishnachura (flame tree: wide, flat and feathery, a few in bloom), 4 an old
  // rain tree whose crown closes over a footpath.
  const cells = new Map();
  // the cells in reach hang under one group; the rest leave the scene graph, so a
  // frame's matrix walk and cull pass only visit the trees that can be drawn.
  const grove = new T.Group();
  grove.name = "tree-cells";
  grove.matrixAutoUpdate = false;
  scene.add(grove);
  const tree = new T.Object3D();
  // a city with dense planting can batch its trees in bigger cells: fewer draws.
  const span = place.treeCell ?? 112;
  for (const [x, z, kind = 0] of positions) {
    const u = (Math.floor(x / span) + 0.5) * span,
      v = (Math.floor(z / span) + 0.5) * span;
    const key = u + "," + v;
    if (!cells.has(key)) cells.set(key, { u, v, items: [], palms: [] });
    tree.position.set(x, -0.15, z);
    tree.rotation.y = random() * Math.PI * 2;
    const size = 0.82 + random() * 0.61;
    const colour = new T.Color(0.82 + random() * 0.6, 0.82 + random() * 0.26, 0.72 + random() * 0.25);
    if (kind === 2) {
      const height = 6.5 + size * 3.2;
      tree.scale.set(1, height, 1);
      tree.updateMatrix();
      const trunkMatrix = tree.matrix.clone();
      tree.position.y = height - 0.25;
      tree.scale.setScalar(0.85 + size * 0.2);
      tree.updateMatrix();
      cells.get(key).palms.push({ trunkMatrix, matrix: tree.matrix.clone(), colour: colour.multiplyScalar(0.9) });
      continue;
    }
    if (kind === 1) tree.scale.set(size * 1.7, size * 1.12, size * 1.7);
    else if (kind === 4) tree.scale.set(size * 2.3, size * 1.45, size * 2.3);
    else if (kind === 3) {
      tree.scale.set(size * 1.45, size * 0.82, size * 1.45);
      if (random() < 0.16) colour.setRGB(1.75, 0.62, 0.32);
      else colour.setRGB(0.95 + random() * 0.3, 1.05 + random() * 0.15, 0.62);
    } else tree.scale.setScalar(size);
    tree.updateMatrix();
    cells.get(key).items.push({ matrix: tree.matrix.clone(), colour });
  }
  for (const cell of cells.values()) {
    const n = cell.items.length;
    const leaves = new T.InstancedMesh(crown, foliage, n);
    const trunks = new T.InstancedMesh(trunk, bark, mobile ? n : n * limbs.length);
    const shadows = new T.InstancedMesh(patch, shadow, n + cell.palms.length);
    cell.items.forEach(({ matrix, colour }, i) => {
      leaves.setMatrixAt(i, matrix);
      leaves.setColorAt(i, colour);
      if (mobile) trunks.setMatrixAt(i, matrix);
      else
        limbs.forEach((limb, j) =>
          trunks.setMatrixAt(i * limbs.length + j, new T.Matrix4().multiplyMatrices(matrix, limb)),
        );
      const flat = matrix.clone();
      flat.elements[13] = 0.166;
      shadows.setMatrixAt(i, flat);
    });
    leaves.castShadow = trunks.castShadow = true;
    leaves.receiveShadow = trunks.receiveShadow = true;
    // the instances carry their own placement: the meshes stay at the origin, and
    // a city of cells need not recompose a matrix each frame.
    leaves.matrixAutoUpdate = trunks.matrixAutoUpdate = shadows.matrixAutoUpdate = false;
    const parts = [leaves, trunks, shadows];
    const palms = cell.palms;
    if (palms.length) {
      const fronds = new T.InstancedMesh(palmCrown, foliage, palms.length);
      const stems = new T.InstancedMesh(palmTrunk, bark, palms.length);
      palms.forEach(({ trunkMatrix, matrix, colour }, i) => {
        fronds.setMatrixAt(i, matrix);
        fronds.setColorAt(i, colour);
        stems.setMatrixAt(i, trunkMatrix);
        const flat = new T.Matrix4().makeTranslation(trunkMatrix.elements[12], 0.166, trunkMatrix.elements[14]).scale(new T.Vector3(0.8, 1, 0.8));
        shadows.setMatrixAt(n + i, flat);
      });
      fronds.castShadow = stems.castShadow = true;
      fronds.matrixAutoUpdate = stems.matrixAutoUpdate = false;
      parts.push(fronds, stems);
      cell.palms = { fronds, stems };
    } else cell.palms = null;
    Object.assign(cell, { leaves, trunks, shadows, parts, planted: false });
    delete cell.items;
  }
  let lastX = Infinity,
    lastZ = Infinity;
  return ({ x, z }) => {
    if (Math.hypot(x - lastX, z - lastZ) < 12) return;
    lastX = x;
    lastZ = z;
    for (const cell of cells.values()) {
      const { u, v, leaves, trunks, shadows, palms } = cell;
      const distance = Math.hypot(x - u, z - v);
      // every part of a cell is hidden beyond 570 m: leave the graph instead.
      const planted = distance < 570;
      if (planted !== cell.planted) {
        cell.planted = planted;
        if (planted) grove.add(...cell.parts);
        else grove.remove(...cell.parts);
      }
      if (!planted) continue;
      const close = distance < (mobile ? 132 : 230);
      leaves.geometry = close ? crown : sparse;
      trunks.geometry = close ? trunk : distantTrunk;
      trunks.visible = shadows.visible = distance < 320;
    }
  };
}
