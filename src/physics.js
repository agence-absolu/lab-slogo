import * as THREE from 'three';

/*
 * Physique de l'amas. Chaque lettre est un corps rigide (position, vitesse,
 * orientation, vitesse angulaire) dont le volume est approché par des sphères
 * posées sur l'arête de son tracé, et déformées comme dans le shader
 * (torsion puis enroulement). Les sphères de deux lettres se repoussent : les
 * lettres gardent leur volume au lieu de se fondre. Le curseur est une sphère
 * de plus, qui pousse et entraîne les lettres qu'il traverse.
 */

/** Même déformation que slogoDeform (materials.js), côté CPU. */
const inflated = new THREE.Vector3();

export function deform(out, p, u) {
  // Gonflement de l'intro, comme slogoAll.
  if (u.uInflate) p = inflated.copy(p).multiply(u.uInflate.value);
  const bend = u.uBend.value;
  const angle = u.uBendAngle.value;
  const twist = u.uTwist.value;
  const w = u.uWave.value;
  const pz = p.z + w.y * Math.sin((p.x * Math.cos(w.x) + p.y * Math.sin(w.x)) * w.z + w.w);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const uu = p.x * dx + p.y * dy;
  const v = -p.x * dy + p.y * dx;
  const ta = twist * uu;
  const v2 = v * Math.cos(ta) - pz * Math.sin(ta);
  const z2 = v * Math.sin(ta) + pz * Math.cos(ta);
  // Forme stable, comme dans le shader (pas de 1/courbure).
  const ph = uu * bend;
  const sinc = Math.abs(ph) > 1e-4 ? Math.sin(ph) / ph : 1;
  const h = 0.5 * ph;
  const sh = Math.abs(h) > 1e-4 ? Math.sin(h) / h : 1;
  const u3 = uu * sinc - z2 * Math.sin(ph);
  const z3 = 0.5 * uu * ph * sh * sh + z2 * Math.cos(ph);
  out.set(dx * u3 - dy * v2, dy * u3 + dx * v2, z3);
  // Étirement de la saisie, comme slogoSoft : les collisions suivent la
  // partie étirée.
  const ga = u.uGrabAt.value;
  const gd = u.uGrab.value;
  if (gd.lengthSq() > 1e-8) {
    const r = Math.hypot(out.x - ga.x, out.y - ga.y, out.z - ga.z) / ga.w;
    const sm = r >= 1 ? 0 : r * r * (3 - 2 * r);
    const g = (1 - sm) ** 2;
    out.addScaledVector(gd, g);
  }
  // Étirement / écrasement, comme slogoSoft : la physique voit la lettre
  // telle qu'elle est dessinée.
  const s = u.uStretch.value;
  if (Math.abs(s.w) > 1e-4) {
    const along = out.x * s.x + out.y * s.y + out.z * s.z;
    out.set(
      out.x + s.x * along * s.w * 1.5 - out.x * s.w * 0.5,
      out.y + s.y * along * s.w * 1.5 - out.y * s.w * 0.5,
      out.z + s.z * along * s.w * 1.5 - out.z * s.w * 0.5,
    );
  }
  return out;
}

/** Demi-épaisseur de la lettre à une distance `d` du contour (coupe de logo.js). */
function halfThickness(d, depth, corner, puff) {
  const wall = depth - corner;
  const t = Math.min(d / corner, 1);
  const plateau = Math.min(Math.max(d - corner, 0) / (corner * 1.5), 1);
  return wall + corner * Math.sqrt(1 - (1 - t) * (1 - t)) + puff * plateau * (2 - plateau);
}

/**
 * Sphères de volume d'une lettre. Des colonnes réparties sur le tracé par
 * échantillonnage du point le plus éloigné ; chaque colonne empile des
 * sphères sur toute l'épaisseur. Les lettres sont plus épaisses que leurs
 * traits ne sont larges : une seule sphère par colonne, bornée par la largeur
 * du trait, laissait dépasser les faces avant et arrière, et deux lettres
 * s'enfonçaient l'une dans l'autre sans se toucher.
 */
export function makeProxies(geometry, spacing = 0.085, inflate = 0.008) {
  const { samples, depth, corner = depth * 0.45, puff = 0 } = geometry.userData;
  const ridge = samples.filter((s) => s.d > 0.025);
  const chosen = [ridge[0]];
  const dist = ridge.map((c) => Math.hypot(c.x - ridge[0].x, c.y - ridge[0].y));
  for (;;) {
    let best = -1;
    let bestD = spacing;
    dist.forEach((d, i) => {
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0 || chosen.length >= 70) break;
    const c = ridge[best];
    chosen.push(c);
    ridge.forEach((o, i) => (dist[i] = Math.min(dist[i], Math.hypot(o.x - c.x, o.y - c.y))));
  }
  const spheres = [];
  for (const c of chosen) {
    const h = halfThickness(c.d, depth, corner, puff);
    const r0 = Math.min(c.d, h);
    const top = h - r0;
    // Légèrement gonflées : entre deux sphères, la surface creuse ; mieux vaut
    // un contact un peu précoce (masqué par les bosses) qu'une fusion.
    const r = r0 + inflate;
    // Sphères espacées d'au plus un rayon : les creux entre elles restent faibles.
    const n = top > 1e-4 ? Math.min(4, Math.ceil(top / r0)) : 0;
    spheres.push({ p: new THREE.Vector3(c.x, c.y, 0), r });
    for (let k = 1; k <= n; k++) {
      const z = (top * k) / n;
      spheres.push({ p: new THREE.Vector3(c.x, c.y, z), r });
      spheres.push({ p: new THREE.Vector3(c.x, c.y, -z), r });
    }
  }
  return spheres;
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const overlap = new THREE.Box3();
const candA = new Int32Array(1024);
const candB = new Int32Array(1024);
const hitA = new Int32Array(8192);
const hitB = new Int32Array(8192);
const force = new THREE.Vector3();
const arm = new THREE.Vector3();
const velA = new THREE.Vector3();
const velB = new THREE.Vector3();
const dq = new THREE.Quaternion();
const qTarget = new THREE.Quaternion();
const qInv = new THREE.Quaternion();
const qIdentity = new THREE.Quaternion();
const pairNormal = new THREE.Vector3();

export class Heap {
  constructor(letters, seed) {
    this.letters = letters;
    for (const l of letters) {
      l.proxies = makeProxies(l.geometry);
      l.world = l.proxies.map(() => new THREE.Vector3());
      l.body = {
        x: new THREE.Vector3(),
        v: new THREE.Vector3(),
        q: new THREE.Quaternion(),
        w: new THREE.Vector3(),
        f: new THREE.Vector3(),
        t: new THREE.Vector3(),
        radius: 0,
      };
      l.extra = 0; // poils : volume en plus
      // Avancement vers l'amas (0 = place du logo, 1 = amas) et taille du
      // corps : fixés à chaque image par main.js.
      l.heap = 0;
      l.index = letters.indexOf(l);
      l.scale = 1;
      // Orientation de la lettre dans l'amas, rejointe pendant la formation.
      l.tangledQ = new THREE.Quaternion().setFromEuler(l.tangled.rotation);
      // Contact avec chacune des autres lettres (indice = lettre), en monde :
      // point moyen, direction d'appui (vers la lettre), profondeur maximale.
      l.contacts = letters.map(() => ({ point: new THREE.Vector3(), normal: new THREE.Vector3(), depth: 0, weight: 0 }));
    }
    this.seed = seed;
    this.center = new THREE.Vector3();
    // État de chaque paire : temps passé imbriquées, temps de libération restant.
    this.pairs = new Map();
    this.time = 0;
    this.reset();
  }

  /** Remet chaque lettre à sa place dans le logo, sans vitesse. */
  reset() {
    for (const l of this.letters) {
      const b = l.body;
      b.x.copy(l.rest);
      b.q.identity();
      b.v.set(0, 0, 0);
      b.w.set(0, 0, 0);
      for (const c of l.contacts) c.weight = 0;
    }
    this.pairs.clear();
  }

  pair(i, j) {
    const key = i * 64 + j;
    let s = this.pairs.get(key);
    if (!s) this.pairs.set(key, (s = { locked: 0, ghost: 0, fade: 1 }));
    return s;
  }

  /** Sphères en coordonnées monde, pour la pose courante. */
  updateWorld(l) {
    const b = l.body;
    const u = l.uniforms;
    let radius = 0;
    // Boîte englobante en monde (sphères comprises), pour le tri des contacts.
    const box = (l.box ??= new THREE.Box3());
    box.makeEmpty();
    l.proxies.forEach((pr, i) => {
      const w = deform(l.world[i], pr.p, u)
        .multiplyScalar(l.scale)
        .applyQuaternion(b.q)
        .add(b.x);
      const r = (pr.r + l.extra) * l.scale;
      radius = Math.max(radius, w.distanceTo(b.x) + r);
      box.min.set(Math.min(box.min.x, w.x - r), Math.min(box.min.y, w.y - r), Math.min(box.min.z, w.z - r));
      box.max.set(Math.max(box.max.x, w.x + r), Math.max(box.max.y, w.y + r), Math.max(box.max.z, w.z + r));
    });
    b.radius = radius;
  }

  /** Indices des sphères de `l` qui touchent la boîte `box` ; renvoie leur nombre. */
  inside(l, box, out) {
    let n = 0;
    const grow = l.extra * l.scale;
    for (let i = 0; i < l.world.length; i++) {
      const w = l.world[i];
      const r = l.proxies[i].r * l.scale + grow;
      if (w.x + r < box.min.x || w.x - r > box.max.x || w.y + r < box.min.y || w.y - r > box.max.y || w.z + r < box.min.z || w.z - r > box.max.z) continue;
      out[n++] = i;
    }
    return n;
  }

  /** Termine le relevé : moyennes pondérées par la pénétration. */
  finishContacts() {
    for (const l of this.letters) {
      for (const c of l.contacts) {
        if (c.weight <= 0) continue;
        c.point.divideScalar(c.weight);
        c.normal.normalize();
      }
    }
  }

  applyForce(b, point, f) {
    b.f.add(f);
    b.t.add(arm.subVectors(point, b.x).cross(f));
  }

  pointVelocity(out, b, point) {
    return out.subVectors(point, b.x).crossVectors(b.w, out).add(b.v);
  }

  /**
   * @param cursor { origin, dir, velocity, active, radius }, rayon du curseur
   *   en coordonnées monde, `velocity` sa vitesse dans le plan z = 0.
   */
  step(dt, cursor, t) {
    const sub = 6;
    const h = dt / sub;
    const mass = 1;
    const inertia = 0.09;
    for (let s = 0; s < sub; s++) {
      for (const l of this.letters) {
        this.updateWorld(l);
        const b = l.body;
        b.f.set(0, 0, 0);
        b.t.set(0, 0, 0);
        const heap = l.heap;
        const home = 1 - heap;
        // Place dans le logo : un ressort (amorti critique) qui cède aux
        // forces de l'amas pendant la formation et reprend la main au
        // retour. Le trajet est simulé, collisions comprises : les lettres
        // ne se traversent plus en partant ou en revenant.
        if (home > 0) {
          const k = t.homeStiffness * home;
          const c = 2 * Math.sqrt(t.homeStiffness) * home;
          tmp.subVectors(l.rest, b.x);
          b.f.addScaledVector(tmp, k).addScaledVector(b.v, -c);
        }
        // Couloirs : pendant le trajet, les lettres voisines dans le logo
        // s'écartent en profondeur, l'une vers l'avant, l'autre vers
        // l'arrière, et se croisent sans se traverser. Les collisions seules
        // n'y suffisaient pas : lancées l'une dans l'autre, deux lettres
        // s'imbriquaient au point que les appuis s'annulaient.
        const travel = Math.sin(Math.PI * heap);
        if (travel > 0) {
          const lane = (l.index % 2 ? -1 : 1) * t.laneDepth;
          b.f.z += (t.laneStiffness * (lane - b.x.z) - 2 * Math.sqrt(t.laneStiffness) * b.v.z) * travel;
        }
        // Orientation : vers celle de l'amas pendant la formation, vers le
        // logo au retour ; le ressort s'efface dans l'amas, où la lettre
        // tourne librement.
        {
          dq.copy(t.forming ? qTarget.slerpQuaternions(qIdentity, l.tangledQ, heap) : qIdentity);
          dq.multiply(qInv.copy(b.q).invert()); // rotation qui mène de b.q à la cible
          if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
          const angle = 2 * Math.acos(Math.min(1, dq.w));
          const strength = t.forming ? home : Math.max(home, 0.15);
          if (angle > 1e-4 && strength > 0) {
            const s2 = Math.sqrt(1 - dq.w * dq.w) || 1;
            const kr = t.homeStiffness * inertia * strength;
            b.t.x += (dq.x / s2) * angle * kr;
            b.t.y += (dq.y / s2) * angle * kr;
            b.t.z += (dq.z / s2) * angle * kr;
            b.t.addScaledVector(b.w, -2 * Math.sqrt(t.homeStiffness) * inertia * strength);
          }
        }
        // Attraction vers la place de la lettre dans l'amas, plus raide en
        // profondeur pour qu'il reste face à la caméra. Les places tournent
        // lentement : les lettres glissent les unes contre les autres et
        // l'amas se redistribue au lieu de se figer.
        const a = this.time * t.orbit + l.phase;
        tmp2.copy(l.tangled.position).multiplyScalar(t.spread);
        tmp.set(
          tmp2.x * Math.cos(a) - tmp2.y * Math.sin(a),
          tmp2.x * Math.sin(a) + tmp2.y * Math.cos(a),
          tmp2.z * Math.cos(a * 0.7),
        );
        tmp.add(this.center).sub(b.x);
        b.f.x += tmp.x * t.gather * heap;
        b.f.y += tmp.y * t.gather * heap;
        b.f.z += tmp.z * t.gather * 2.5 * heap;
        // Gravité vers le centre : force constante (qui s'adoucit tout près
        // du centre), comme dans Squish. Elle tasse l'amas.
        tmp.subVectors(this.center, b.x);
        tmp.z *= 1.5;
        const dist = tmp.length();
        if (dist > 1e-4) b.f.addScaledVector(tmp, (t.gravity * heap * Math.min(dist / 0.25, 1)) / dist);
        // Laisse : au-delà d'un rayon, un ressort raide ramène la lettre et
        // freine sa fuite. Comme dans Squish, on ne peut pas l'arracher de
        // l'amas, seulement la bousculer.
        tmp.subVectors(b.x, this.center);
        const reach = tmp.length();
        // Lettre tirée à la main (et juste lâchée) : laisse allongée et plus
        // souple, pour qu'on puisse l'écarter de l'amas.
        const slack = l.slack ?? 0;
        const leash = t.leash * t.heapScale * (1 + 0.6 * slack);
        if (reach > leash && heap > 0.98) {
          tmp.divideScalar(reach);
          const out = b.v.dot(tmp);
          b.f.addScaledVector(tmp, -(reach - leash) * t.leashStiffness * (1 - 0.7 * slack) - Math.max(out, 0) * t.leashDamping * (1 - 0.7 * slack));
        }
        // Brassage lent, pour que l'amas vive sans curseur.
        b.t.x += Math.sin(this.time * 0.6 + l.phase) * t.churn * heap;
        b.t.y += Math.cos(this.time * 0.45 + l.phase * 1.7) * t.churn * heap;
      }

      // Contacts entre lettres. Au dernier sous-pas, on les relève pour les
      // bosses du shader.
      const record = s === sub - 1;
      if (record) {
        for (const l of this.letters) {
          for (const c of l.contacts) {
            c.point.set(0, 0, 0);
            c.normal.set(0, 0, 0);
            c.depth = 0;
            c.weight = 0;
          }
        }
      }
      for (let i = 0; i < this.letters.length; i++) {
        const A = this.letters[i];
        for (let j = i + 1; j < this.letters.length; j++) {
          const B = this.letters[j];
          const gap = A.body.x.distanceTo(B.body.x);
          const size = A.body.radius + B.body.radius;
          // Entrelacement : deux lettres passées l'une dans l'autre (un A dans
          // le trou du o) ne se chevauchent pas, mais rien ne les en fait
          // sortir. Imbriquées trop longtemps, elles se libèrent : leurs
          // collisions sont suspendues le temps de s'écarter.
          const ps = this.pair(i, j);
          if (s === 0) {
            // Retour progressif des collisions après une libération : rétablies
            // d'un coup, elles projetaient toutes les lettres voisines.
            if (ps.ghost <= 0) ps.fade = Math.min(1, ps.fade + dt / t.ghostFade);
            if (ps.ghost > 0) {
              ps.ghost -= dt;
              if (gap > size * t.unlockRatio) ps.ghost = 0;
            } else if (gap < size * t.lockRatio) {
              ps.locked += dt;
              if (ps.locked > t.lockTime) {
                ps.ghost = t.ghostTime;
                ps.locked = 0;
                ps.fade = 0;
              }
            } else {
              ps.locked = Math.max(0, ps.locked - dt * 2);
            }
          }
          if (ps.ghost > 0) {
            // Sortie le long de l'axe des trous : une branche passée dans le
            // trou d'une lettre en ressort perpendiculairement à cette lettre
            // (son axe z local), sans la traverser. Les deux axes sont
            // combinés, orientés pour éloigner les lettres.
            force.subVectors(A.body.x, B.body.x);
            const za = tmp.set(0, 0, 1).applyQuaternion(A.body.q);
            if (za.dot(force) < 0) za.negate();
            const zb = tmp2.set(0, 0, 1).applyQuaternion(B.body.q);
            if (zb.dot(force) < 0) zb.negate();
            force.normalize().multiplyScalar(0.3).add(za).add(zb);
            if (force.lengthSq() < 1e-8) force.set(0, 0, 1);
            // Enveloppe en cloche : la sortie démarre et s'arrête en douceur.
            force.setLength(t.escape * Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - ps.ghost / t.ghostTime))));
            A.body.f.add(force);
            B.body.f.sub(force);
          }
          // Pendant la libération, les collisions restent actives mais
          // assouplies : les lettres glissent l'une hors de l'autre au lieu
          // de se traverser.
          const soft = ps.ghost > 0 ? t.ghostSoftness : ps.fade;
          if (gap > size || !A.box.intersectsBox(B.box)) continue;
          // Tri : seules les sphères situées dans la zone commune aux deux
          // boîtes peuvent se toucher (des centaines de sphères par lettre).
          overlap.copy(A.box).intersect(B.box);
          const inA = this.inside(A, overlap, candA);
          const inB = this.inside(B, overlap, candB);
          let deepest = 0;
          pairNormal.set(0, 0, 0);
          // 1er passage : les couples de sphères qui se touchent.
          let hits = 0;
          for (let ai = 0; ai < inA; ai++) {
            const a = candA[ai];
            const pa = A.world[a];
            const ra = (A.proxies[a].r + A.extra) * A.scale;
            for (let ki = 0; ki < inB; ki++) {
              const k = candB[ki];
              const rr = ra + (B.proxies[k].r + B.extra) * B.scale;
              const d2 = pa.distanceToSquared(B.world[k]);
              if (d2 >= rr * rr || d2 < 1e-10 || hits >= hitA.length) continue;
              hitA[hits] = a;
              hitB[hits++] = k;
            }
          }
          // Les dizaines de couples d'un même contact ne doivent pas
          // s'additionner : la raideur et surtout l'amorti du contact
          // devenaient trop forts pour le pas de calcul, qui renvoyait les
          // lettres au lieu de les freiner (rebonds, tremblements). Le
          // contact se comporte comme `contactPoints` couples au plus.
          const share = soft * Math.min(1, t.contactPoints / Math.max(hits, 1));
          for (let h = 0; h < hits; h++) {
            {
              const a = hitA[h];
              const k = hitB[h];
              const pa = A.world[a];
              const pb = B.world[k];
              const rr = (A.proxies[a].r + A.extra) * A.scale + (B.proxies[k].r + B.extra) * B.scale;
              const d = Math.sqrt(pa.distanceToSquared(pb));
              const n = tmp.subVectors(pa, pb).divideScalar(d);
              const mid = tmp2.addVectors(pa, pb).multiplyScalar(0.5);
              const rel = this.pointVelocity(velA, A.body, mid).sub(this.pointVelocity(velB, B.body, mid));
              const vn = rel.dot(n);
              const fn = share * Math.max(0, t.contact * (rr - d) - t.contactDamping * vn);
              deepest = Math.max(deepest, rr - d);
              pairNormal.addScaledVector(n, rr - d);
              if (record) {
                const pen = rr - d;
                const ca = A.contacts[j];
                const cb = B.contacts[i];
                ca.point.addScaledVector(mid, pen);
                cb.point.addScaledVector(mid, pen);
                ca.normal.addScaledVector(n, pen); // n va de B vers A : A cède dans ce sens
                cb.normal.addScaledVector(n, -pen);
                ca.weight += pen;
                cb.weight += pen;
                ca.depth = Math.max(ca.depth, pen);
                cb.depth = Math.max(cb.depth, pen);
              }
              // Frottement : freine le glissement, fait rouler les lettres l'une sur l'autre.
              // Le frottement aussi revient en douceur : sur deux lettres encore
              // imbriquées, il s'additionnait sur des dizaines de sphères et
              // les faisait tourner sur elles-mêmes d'un coup.
              force.copy(rel).addScaledVector(n, -vn).multiplyScalar(-t.friction * share * soft).addScaledVector(n, fn);
              this.applyForce(A.body, mid, force);
              this.applyForce(B.body, mid, force.negate());
            }
          }
          // Correction de position : au-delà d'une légère interpénétration
          // (rendue par les bosses), on écarte directement les deux lettres.
          // Les ressorts seuls laissaient des lettres se fondre l'une dans l'autre.
          // Plafonnée par sous-pas : une grosse correction d'un coup se voit.
          const excess = Math.min(deepest - t.slop, 0.02) * soft;
          if (excess > 0 && pairNormal.lengthSq() > 0) {
            pairNormal.normalize().multiplyScalar(excess * t.separation * 0.5);
            A.body.x.add(pairNormal);
            B.body.x.sub(pairNormal);
          }
        }
      }

      // Curseur : sphère qui écarte les lettres et les entraîne dans son
      // mouvement. La poussée suit la vitesse du geste : immobile, le curseur
      // ne fait que creuser la matière (sinon il chassait en continu la
      // lettre posée dessous).
      const motion = Math.min(cursor.velocity.length() / t.pushSpeed, 1);
      if (cursor.active && motion > 0.01) {
        for (const l of this.letters) {
          // Comme pour les contacts : les sphères touchées ne s'additionnent
          // pas sans limite (une lettre en compte des centaines, empilées
          // sur l'épaisseur), sinon le curseur projette la lettre.
          let hits = 0;
          for (let i = 0; i < l.world.length; i++) {
            const p = l.world[i];
            const along = tmp.subVectors(p, cursor.origin).dot(cursor.dir);
            const d = tmp.copy(cursor.origin).addScaledVector(cursor.dir, along).distanceTo(p);
            if (d < cursor.radius + (l.proxies[i].r + l.extra) * l.scale && hits < hitA.length) hitA[hits++] = i;
          }
          const share = Math.min(1, t.cursorPoints / Math.max(hits, 1));
          for (let k = 0; k < hits; k++) {
            const i = hitA[k];
            const p = l.world[i];
            const along = tmp.subVectors(p, cursor.origin).dot(cursor.dir);
            const off = tmp.copy(cursor.origin).addScaledVector(cursor.dir, along).sub(p).negate();
            const d = off.length();
            const reach = cursor.radius + (l.proxies[i].r + l.extra) * l.scale;
            if (d >= reach || d < 1e-6) continue;
            const fall = (1 - d / reach) * share;
            force.copy(off).divideScalar(d).multiplyScalar(t.push * fall * motion);
            const pv = this.pointVelocity(velA, l.body, p);
            force.addScaledVector(tmp2.subVectors(cursor.velocity, pv), t.drag * fall);
            this.applyForce(l.body, p, force);
          }
        }
      }

      // Saisie : un ressort tire le point saisi vers la main. Appliqué en ce
      // point, il fait aussi pivoter la lettre, qui pend au bout des doigts.
      // L'écart restant se voit en étirement (main.js).
      const g = t.grab;
      if (g) {
        const b = g.l.body;
        const anchor = tmp.copy(g.at).multiplyScalar(g.l.scale).applyQuaternion(b.q).add(b.x);
        const pv = this.pointVelocity(velA, b, anchor);
        force.subVectors(g.target, anchor).multiplyScalar(t.grabPull).addScaledVector(pv, -t.grabPullDamping);
        this.applyForce(b, anchor.clone(), force);
      }

      for (const l of this.letters) {
        const b = l.body;
        b.v.addScaledVector(b.f, h / mass).multiplyScalar(Math.exp(-t.linearDamping * h));
        b.w.addScaledVector(b.t, h / inertia).multiplyScalar(Math.exp(-t.angularDamping * h));
        if (b.w.length() > 6) b.w.setLength(6);
        const maxSpeed = t.maxSpeed * (g && g.l === l ? 2.5 : 1);
        if (b.v.length() > maxSpeed) b.v.setLength(maxSpeed);
        b.x.addScaledVector(b.v, h);
        // Butée : la laisse ne s'étire pas au-delà de 30 %.
        tmp.subVectors(b.x, this.center);
        const limit = t.leash * t.heapScale * 1.3 * (1 + 1.2 * (l.slack ?? 0));
        if (l.heap > 0.98 && tmp.length() > limit) {
          tmp.setLength(limit);
          b.x.copy(this.center).add(tmp);
          const out = b.v.dot(tmp.normalize());
          if (out > 0) b.v.addScaledVector(tmp, -out);
        }
        const angle = b.w.length() * h;
        if (angle > 1e-6) {
          dq.setFromAxisAngle(tmp.copy(b.w).normalize(), angle);
          b.q.premultiply(dq).normalize();
        }
      }
      this.time += h;
    }
    this.finishContacts();
  }
}
