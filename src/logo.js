import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import Delaunator from 'delaunator';

// Tracé du logo Absolu (pied de page d'agence-absolu.com). Le « A. » d'en-tête
// (y < 320) est écarté : il reste le A couché et « bsolu ».
const LOGO_D = 'M237.408 251.4H125.585l-17.926 52.924H31.261L139.67 4.708h84.507l108.408 299.616h-77.251zm-18.779-56.337L181.497 85.375l-36.705 109.688zm149.593 101.366c-8.109-7.536-12.164-16.859-12.164-27.956 0-11.377 4.055-20.913 12.164-28.596q12.164-11.524 31.37-11.523 18.778 0 30.943 11.523c12.165 11.523 12.164 17.219 12.164 28.596 0 11.097-4.055 20.42-12.164 27.956-8.109 7.542-18.426 11.31-30.943 11.31q-19.206.002-31.37-11.31M256.109 442.828V554.65l52.924 17.926v76.397L9.416 540.566v-84.507l299.616-108.408v77.252l-52.924 17.926Zm-56.338 18.78L90.083 498.74l109.688 36.705zm254.009-34.572q19.205-10.243 43.961-10.243c19.633 0 37.412 4.981 53.351 14.938q23.898 14.943 37.772 42.681c9.243 18.499 13.871 39.979 13.871 64.447s-4.628 46.028-13.871 64.66q-13.875 27.962-37.772 43.107c-15.938 10.104-33.718 15.151-53.351 15.151-16.792 0-31.443-3.348-43.961-10.029-12.524-6.683-22.34-15.578-29.449-26.676v33.291h-72.983V342.528h72.983v111.396q10.243-16.647 29.449-26.889Zm59.54 68.929q-15.156-15.577-37.345-15.578c-14.511 0-26.822 5.268-36.918 15.791q-15.153 15.796-15.151 43.107c.002 27.311 5.048 32.584 15.151 43.107 10.097 10.529 22.407 15.791 36.918 15.791s26.889-5.335 37.132-16.005 15.365-25.107 15.365-43.32-5.055-32.504-15.152-42.894Zm160.685 155.143c-16.219-7.108-29.023-16.858-38.413-29.235-9.39-12.378-14.658-26.249-15.792-41.614h72.13c.854 8.257 4.695 14.938 11.523 20.061 6.829 5.121 15.218 7.682 25.182 7.682 9.103 0 16.145-1.773 21.126-5.335 4.975-3.554 7.469-8.176 7.469-13.871 0-6.828-3.561-11.877-10.67-15.151q-10.674-4.902-34.571-10.883c-17.072-3.981-31.303-8.177-42.68-12.591q-17.076-6.61-29.45-20.914c-8.256-9.529-12.377-22.407-12.377-38.625 0-13.658 3.768-26.103 11.31-37.346 7.536-11.237 18.633-20.126 33.291-26.675q21.975-9.815 52.284-9.816c29.876 0 53.417 7.402 70.636 22.193q25.82 22.197 29.663 58.898h-67.435q-1.71-12.372-10.883-19.633-9.181-7.254-24.115-7.256c-8.536 0-15.084 1.641-19.633 4.909q-6.83 4.91-6.829 13.444 0 10.243 10.883 15.364 10.884 5.122 33.931 10.243 26.46 6.832 43.107 13.444c11.097 4.415 20.84 11.524 29.236 21.341 8.39 9.816 12.731 22.98 13.018 39.479q-.002 20.92-11.737 37.346c-7.83 10.957-19.066 19.566-33.718 25.821-14.658 6.256-31.657 9.39-51.003 9.39q-31.158.002-55.484-10.67Zm233.674-4.268q-27.958-14.934-43.961-42.681-16.005-27.74-16.005-64.874c0-24.468 5.401-46.021 16.218-64.661q16.216-27.949 44.388-42.894 28.167-14.936 63.167-14.938c35-.002 44.387 4.981 63.167 14.938 18.779 9.963 33.57 24.262 44.387 42.894q16.217 27.96 16.219 64.661c.002 36.701-5.482 46.028-16.432 64.661q-16.436 27.958-44.814 42.894c-18.926 9.963-40.053 14.938-63.38 14.938s-44.321-4.975-62.954-14.938m98.592-63.594q14.725-15.363 14.725-43.961c0-28.598-4.769-33.718-14.298-43.961q-14.304-15.365-35.211-15.365c-14.231 0-26.035 5.056-35.425 15.152q-14.084 15.154-14.084 44.174-.001 28.598 13.871 43.961 13.866 15.364 34.785 15.364c20.919 0 25.821-5.121 35.638-15.364Zm192.272-240.718v315.835h-72.983V342.528zm279.555 77.679v238.156h-72.983v-32.438q-11.103 15.793-30.089 25.396-18.994 9.602-42.04 9.603-27.32 0-48.229-12.164-20.914-12.163-32.437-35.211c-11.523-23.048-11.524-33.431-11.524-54.204V420.207h72.557v129.321c0 15.938 4.122 28.315 12.377 37.132q12.374 13.233 33.291 13.231c14.225 0 25.461-4.408 33.718-13.231q12.375-13.224 12.377-37.132V420.207z';

// Unités SVG → unités de scène.
const SCALE = 1 / 300;

/** Rééchantillonne un contour fermé à pas constant. */
function resample(contour, step) {
  const pts = contour.slice();
  if (pts[0].equals(pts[pts.length - 1])) pts.pop();
  const out = [];
  let perimeter = 0;
  for (let i = 0; i < pts.length; i++) perimeter += pts[i].distanceTo(pts[(i + 1) % pts.length]);
  const n = Math.max(8, Math.round(perimeter / step));
  const ds = perimeter / n;
  let seg = 0;
  let segStart = 0;
  let segLen = pts[0].distanceTo(pts[1]);
  for (let k = 0; k < n; k++) {
    const target = k * ds;
    while (segStart + segLen < target && seg < pts.length - 1) {
      segStart += segLen;
      seg++;
      segLen = pts[seg].distanceTo(pts[(seg + 1) % pts.length]);
    }
    const t = segLen > 0 ? (target - segStart) / segLen : 0;
    out.push(new THREE.Vector2().lerpVectors(pts[seg], pts[(seg + 1) % pts.length], t));
  }
  return out;
}

function inside(x, y, contours) {
  let c = false;
  for (const poly of contours) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
  }
  return c;
}

function distToBoundary(x, y, contours) {
  let best = Infinity;
  for (const poly of contours) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j].x;
      const ay = poly[j].y;
      const dx = poly[i].x - ax;
      const dy = poly[i].y - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const ex = ax + t * dx - x;
      const ey = ay + t * dy - y;
      best = Math.min(best, ex * ex + ey * ey);
    }
  }
  return Math.sqrt(best);
}

/**
 * Lettre en coussin rectangulaire, comme dans Squish : flancs droits, arêtes
 * arrondies, dessus légèrement bombé. Les faces avant et arrière sont un
 * maillage dense (grille hexagonale + contour, triangulé par Delaunay) dont
 * le relief suit la distance au bord ; les flancs relient les deux contours
 * sur toute la profondeur, contre-formes comprises.
 *
 * Coupe : flanc vertical jusqu'à `depth - corner`, quart de cercle de rayon
 * `corner`, puis plateau qui gonfle de `puff`.
 */
function inflate(contours, { step, depth, corner, puff }) {
  const boundary = contours.map((c) => resample(c, step));
  const flat = boundary.flat();
  const nb = flat.length;

  const box = new THREE.Box2().setFromPoints(flat);
  const interior = [];

  // Bord arrondi : rangées de points parallèles au contour, resserrées vers
  // le bord où l'arrondi est le plus raide. Posés sur la grille hexagonale,
  // les points tombaient à des distances irrégulières du bord et les reflets
  // ondulaient le long des arêtes (métal, plastique).
  const cell = step * 0.6;
  const grid = new Map();
  const near = (x, y, r) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const q of grid.get(`${cx + i},${cy + j}`) ?? []) if (Math.hypot(q.x - x, q.y - y) < r) return true;
      }
    }
    return false;
  };
  const put = (x, y) => {
    const v = new THREE.Vector2(x, y);
    interior.push(v);
    const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(v);
  };
  const rings = [0.06, 0.16, 0.3, 0.47, 0.67, 0.88].map((k) => k * corner);
  for (const contour of boundary) {
    const n = contour.length;
    const p0 = contour[0];
    const p1 = contour[1];
    const len0 = p0.distanceTo(p1) || 1;
    // +1 si la matière est à gauche du sens de parcours.
    const side = inside(
      (p0.x + p1.x) / 2 - ((p1.y - p0.y) / len0) * 0.5,
      (p0.y + p1.y) / 2 + ((p1.x - p0.x) / len0) * 0.5,
      boundary,
    )
      ? 1
      : -1;
    for (const delta of rings) {
      for (let k = 0; k < n; k++) {
        const prev = contour[(k - 1 + n) % n];
        const next = contour[(k + 1) % n];
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const tl = Math.hypot(tx, ty) || 1;
        const x = contour[k].x - (ty / tl) * delta * side;
        const y = contour[k].y + (tx / tl) * delta * side;
        // Écarte les points qui sortent d'un trait trop fin ou d'un coin
        // rentrant, et les doublons (rangées qui se rejoignent).
        if (!inside(x, y, boundary)) continue;
        if (distToBoundary(x, y, boundary) < delta * 0.85) continue;
        if (near(x, y, Math.min(step * 0.35, delta * 0.6 + 0.5))) continue;
        put(x, y);
      }
    }
  }
  // Grille hexagonale au-delà de l'arrondi.
  const dy = step * 0.866;
  for (let row = 0, y = box.min.y + dy * 0.5; y < box.max.y; y += dy, row++) {
    for (let x = box.min.x + (row % 2 ? step * 0.5 : 0); x < box.max.x; x += step) {
      if (inside(x, y, boundary) && distToBoundary(x, y, boundary) > corner * 0.95 && !near(x, y, step * 0.55)) put(x, y);
    }
  }

  const all = flat.concat(interior);
  const coords = new Float64Array(all.length * 2);
  all.forEach((p, i) => {
    coords[i * 2] = p.x;
    coords[i * 2 + 1] = p.y;
  });
  const tris = new Delaunator(coords).triangles;

  const maxEdge = step * 3.5;
  const kept = [];
  for (let t = 0; t < tris.length; t += 3) {
    const a = all[tris[t]];
    const b = all[tris[t + 1]];
    const c = all[tris[t + 2]];
    if (a.distanceTo(b) > maxEdge || b.distanceTo(c) > maxEdge || c.distanceTo(a) > maxEdge) continue;
    if (!inside((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, boundary)) continue;
    const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
    kept.push(ccw ? [tris[t], tris[t + 1], tris[t + 2]] : [tris[t], tris[t + 2], tris[t + 1]]);
  }

  // Relief des faces : le contour est en haut du flanc (z = wall).
  const wall = depth - corner;
  const ni = interior.length;
  const height = new Float32Array(all.length).fill(wall);
  const dist = new Float32Array(all.length);
  for (let i = nb; i < all.length; i++) {
    const d = distToBoundary(all[i].x, all[i].y, boundary);
    const t = Math.min(d / corner, 1);
    const plateau = Math.min(Math.max(d - corner, 0) / (corner * 1.5), 1);
    dist[i] = d;
    height[i] = wall + corner * Math.sqrt(1 - (1 - t) * (1 - t)) + puff * plateau * (2 - plateau);
  }

  // Sommets : contour haut, intérieur avant, intérieur arrière, contour bas,
  // puis les rangées intermédiaires du flanc.
  const rows = Math.max(2, Math.round((2 * wall) / step));
  const bottom = nb + ni * 2;
  const middle = bottom + nb;
  const ring = (j, i) => (j === 0 ? i : j === rows ? bottom + i : middle + (j - 1) * nb + i);
  const front = (i) => i;
  const back = (i) => (i < nb ? bottom + i : i + ni);

  const positions = new Float32Array((middle + (rows - 1) * nb) * 3);
  for (let i = 0; i < all.length; i++) {
    positions.set([all[i].x, all[i].y, height[i]], front(i) * 3);
    positions.set([all[i].x, all[i].y, -height[i]], back(i) * 3);
  }
  for (let j = 1; j < rows; j++) {
    const z = wall - (j * 2 * wall) / rows;
    for (let i = 0; i < nb; i++) positions.set([flat[i].x, flat[i].y, z], ring(j, i) * 3);
  }

  const index = [];
  for (const [a, b, c] of kept) {
    index.push(front(a), front(b), front(c));
    index.push(back(a), back(c), back(b));
  }

  // Flancs : orientés vers l'extérieur de la matière (dehors pour le
  // contour, dans le vide pour une contre-forme).
  let offset = 0;
  for (const contour of boundary) {
    const n = contour.length;
    const p0 = contour[0];
    const p1 = contour[1];
    const len = p0.distanceTo(p1) || 1;
    const leftInside = inside(
      (p0.x + p1.x) / 2 - ((p1.y - p0.y) / len) * 0.5,
      (p0.y + p1.y) / 2 + ((p1.x - p0.x) / len) * 0.5,
      boundary,
    );
    for (let k = 0; k < n; k++) {
      const a = offset + k;
      const b = offset + ((k + 1) % n);
      for (let j = 0; j < rows; j++) {
        const a0 = ring(j, a);
        const b0 = ring(j, b);
        const a1 = ring(j + 1, a);
        const b1 = ring(j + 1, b);
        if (leftInside) index.push(a0, a1, b0, b0, a1, b1);
        else index.push(a0, b0, a1, b0, b1, a1);
      }
    }
    offset += n;
  }

  // Points intérieurs et leur distance au bord : servent aux sphères de
  // volume de la physique.
  const samples = interior.map((p, i) => ({ x: p.x, y: p.y, d: dist[nb + i] }));
  return { positions, index, samples };
}

/**
 * Construit les six lettres. Chaque géométrie est centrée sur sa lettre
 * (origine = centre de la boîte englobante) ; `rest` donne sa place dans le
 * logo, lui-même centré sur l'origine.
 */
/**
 * Rectangle aux coins arrondis (rayon r), parcouru dans le même sens que le
 * contour d'origine.
 */
function roundedRect(box, r, clockwise) {
  const pts = [];
  const corners = [
    [box.max.x - r, box.max.y - r, 0],
    [box.min.x + r, box.max.y - r, 0.5],
    [box.min.x + r, box.min.y + r, 1],
    [box.max.x - r, box.min.y + r, 1.5],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let k = 0; k <= 8; k++) {
      const a = (a0 + k / 16) * Math.PI;
      pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
  }
  return clockwise ? pts.reverse() : pts;
}

/** Aire signée d'un contour (positive dans le sens trigonométrique). */
function area(c) {
  let s = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i];
    const b = c[(i + 1) % c.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/**
 * `letters` : réglages propres à certaines lettres, par indice (0 = A),
 * qui remplacent ceux de la forme : `{ corner, puff, round }`. `round`
 * arrondit les coins d'une lettre rectangulaire (le l), en unités SVG.
 */
export function buildLetters({ step = 7, depth = 46, corner = 22, puff = 7, letters: own = {} } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${LOGO_D}"/></svg>`;
  const data = new SVGLoader().parse(svg);
  const shapes = data.paths.flatMap((p) => p.toShapes(true));

  const letters = shapes
    .map((shape) => {
      const { shape: outer, holes } = shape.extractPoints(16);
      // Repère y vers le haut.
      const contours = [outer, ...holes].map((c) => c.map((p) => new THREE.Vector2(p.x, -p.y)));
      return { contours, box: new THREE.Box2().setFromPoints(contours[0]) };
    })
    .filter((l) => -l.box.max.y > 320)
    .sort((a, b) => a.box.min.x - b.box.min.x);

  const logoBox = new THREE.Box2();
  letters.forEach((l) => logoBox.union(l.box));
  const logoCenter = logoBox.getCenter(new THREE.Vector2());

  return letters.map((l, i) => {
    const o = { corner, puff, ...own[i] };
    o.corner = Math.min(o.corner, depth - 1);
    // Lettre rectangulaire (sans trou, qui remplit sa boîte) : coins arrondis.
    if (o.round > 0 && l.contours.length === 1) {
      const size = l.box.getSize(new THREE.Vector2());
      const a = area(l.contours[0]);
      if (Math.abs(a) > size.x * size.y * 0.97) {
        const r = Math.min(o.round, size.x / 2 - 0.5, size.y / 2 - 0.5);
        l.contours = [roundedRect(l.box, r, a < 0)];
      }
    }
    const { positions, index, samples } = inflate(l.contours, { step, depth, corner: o.corner, puff: o.puff });
    const c = l.box.getCenter(new THREE.Vector2());
    const logoUv = new Float32Array((positions.length / 3) * 2);
    for (let v = 0; v < positions.length / 3; v++) {
      const x = positions[v * 3];
      const y = positions[v * 3 + 1];
      logoUv[v * 2] = (x - logoCenter.x) * SCALE;
      logoUv[v * 2 + 1] = (y - logoCenter.y) * SCALE;
      positions[v * 3] = (x - c.x) * SCALE;
      positions[v * 3 + 1] = (y - c.y) * SCALE;
      positions[v * 3 + 2] *= SCALE;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aLogo', new THREE.BufferAttribute(logoUv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    geometry.userData.samples = samples.map((s) => ({ x: (s.x - c.x) * SCALE, y: (s.y - c.y) * SCALE, d: s.d * SCALE }));
    geometry.userData.depth = depth * SCALE;
    geometry.userData.corner = o.corner * SCALE;
    geometry.userData.puff = o.puff * SCALE;
    const size = l.box.getSize(new THREE.Vector2()).multiplyScalar(SCALE);
    return {
      index: i,
      geometry,
      size,
      rest: new THREE.Vector3((c.x - logoCenter.x) * SCALE, (c.y - logoCenter.y) * SCALE, 0),
    };
  });
}

export function logoSize(letters) {
  const box = new THREE.Box2();
  letters.forEach((l) => {
    const half = l.size.clone().multiplyScalar(0.5);
    box.expandByPoint(new THREE.Vector2(l.rest.x, l.rest.y).sub(half));
    box.expandByPoint(new THREE.Vector2(l.rest.x, l.rest.y).add(half));
  });
  return box;
}
