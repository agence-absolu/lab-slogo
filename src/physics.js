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
export function deform(out, p, u) {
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
  let u3 = uu;
  let z3 = z2;
  if (Math.abs(bend) > 1e-4) {
    const R = 1 / bend;
    const r = R - z2;
    u3 = r * Math.sin(uu * bend);
    z3 = R - r * Math.cos(uu * bend);
  }
  out.set(dx * u3 - dy * v2, dy * u3 + dx * v2, z3);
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

/**
 * Sphères de volume d'une lettre : points intérieurs assez loin du bord,
 * répartis par échantillonnage du point le plus éloigné. Rayon : la plus
 * petite des deux marges, jusqu'au bord ou jusqu'à la face.
 */
export function makeProxies(geometry, spacing = 0.075) {
  const { samples, depth } = geometry.userData;
  const ridge = samples
    .filter((s) => s.d > 0.012)
    .map((s) => ({ p: new THREE.Vector3(s.x, s.y, 0), r: Math.min(s.d, depth) }));
  const chosen = [ridge[0]];
  const dist = ridge.map((c) => c.p.distanceTo(ridge[0].p));
  for (;;) {
    let best = -1;
    let bestD = spacing;
    dist.forEach((d, i) => {
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0 || chosen.length > 120) break;
    chosen.push(ridge[best]);
    ridge.forEach((c, i) => (dist[i] = Math.min(dist[i], c.p.distanceTo(ridge[best].p))));
  }
  return chosen;
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const force = new THREE.Vector3();
const arm = new THREE.Vector3();
const velA = new THREE.Vector3();
const velB = new THREE.Vector3();
const dq = new THREE.Quaternion();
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
      // Contact avec chacune des autres lettres (indice = lettre), en monde :
      // point moyen, direction d'appui (vers la lettre), profondeur maximale.
      l.contacts = letters.map(() => ({ point: new THREE.Vector3(), normal: new THREE.Vector3(), depth: 0, weight: 0 }));
    }
    this.seed = seed;
    this.center = new THREE.Vector3();
    // État de chaque paire : temps passé imbriquées, temps de libération restant.
    this.pairs = new Map();
    this.time = 0;
    this.scale = 1;
    this.reset();
  }

  /** Remet l'amas dans sa pose de départ, sans vitesse. */
  reset() {
    for (const l of this.letters) {
      const b = l.body;
      b.x.copy(l.tangled.position);
      b.q.setFromEuler(l.tangled.rotation);
      b.v.set(0, 0, 0);
      b.w.set(0, 0, 0);
      for (const c of l.contacts) c.weight = 0;
    }
    this.pairs.clear();
  }

  pair(i, j) {
    const key = i * 64 + j;
    let s = this.pairs.get(key);
    if (!s) this.pairs.set(key, (s = { locked: 0, ghost: 0 }));
    return s;
  }

  /** Sphères en coordonnées monde, pour la pose courante. */
  updateWorld(l) {
    const b = l.body;
    const u = l.uniforms;
    let radius = 0;
    l.scale = this.scale;
    l.proxies.forEach((pr, i) => {
      deform(l.world[i], pr.p, u)
        .multiplyScalar(this.scale)
        .applyQuaternion(b.q)
        .add(b.x);
      radius = Math.max(radius, l.world[i].distanceTo(b.x) + (pr.r + l.extra) * this.scale);
    });
    b.radius = radius;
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
        b.f.x += tmp.x * t.gather;
        b.f.y += tmp.y * t.gather;
        b.f.z += tmp.z * t.gather * 2.5;
        // Brassage lent, pour que l'amas vive sans curseur.
        b.t.x += Math.sin(this.time * 0.6 + l.phase) * t.churn;
        b.t.y += Math.cos(this.time * 0.45 + l.phase * 1.7) * t.churn;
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
            if (ps.ghost > 0) {
              ps.ghost -= dt;
              if (gap > size * t.unlockRatio) ps.ghost = 0;
            } else if (gap < size * t.lockRatio) {
              ps.locked += dt;
              if (ps.locked > t.lockTime) {
                ps.ghost = t.ghostTime;
                ps.locked = 0;
              }
            } else {
              ps.locked = Math.max(0, ps.locked - dt * 2);
            }
          }
          if (ps.ghost > 0) {
            force.subVectors(A.body.x, B.body.x);
            if (force.lengthSq() < 1e-8) force.set(1, 0, 0);
            force.setLength(t.escape);
            A.body.f.add(force);
            B.body.f.sub(force);
            continue;
          }
          if (gap > size) continue;
          let deepest = 0;
          pairNormal.set(0, 0, 0);
          for (let a = 0; a < A.world.length; a++) {
            const pa = A.world[a];
            const ra = (A.proxies[a].r + A.extra) * this.scale;
            for (let k = 0; k < B.world.length; k++) {
              const pb = B.world[k];
              const rr = ra + (B.proxies[k].r + B.extra) * this.scale;
              const d2 = pa.distanceToSquared(pb);
              if (d2 >= rr * rr || d2 < 1e-10) continue;
              const d = Math.sqrt(d2);
              const n = tmp.subVectors(pa, pb).divideScalar(d);
              const mid = tmp2.addVectors(pa, pb).multiplyScalar(0.5);
              const rel = this.pointVelocity(velA, A.body, mid).sub(this.pointVelocity(velB, B.body, mid));
              const vn = rel.dot(n);
              const fn = Math.max(0, t.contact * (rr - d) - t.contactDamping * vn);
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
              force.copy(rel).addScaledVector(n, -vn).multiplyScalar(-t.friction).addScaledVector(n, fn);
              this.applyForce(A.body, mid, force);
              this.applyForce(B.body, mid, force.negate());
            }
          }
          // Correction de position : au-delà d'une légère interpénétration
          // (rendue par les bosses), on écarte directement les deux lettres.
          // Les ressorts seuls laissaient des lettres se fondre l'une dans l'autre.
          const excess = deepest - t.slop;
          if (excess > 0 && pairNormal.lengthSq() > 0) {
            pairNormal.normalize().multiplyScalar(excess * t.separation * 0.5);
            A.body.x.add(pairNormal);
            B.body.x.sub(pairNormal);
          }
        }
      }

      // Curseur : sphère qui écarte les lettres et les entraîne dans son mouvement.
      if (cursor.active) {
        for (const l of this.letters) {
          l.world.forEach((p, i) => {
            const along = tmp.subVectors(p, cursor.origin).dot(cursor.dir);
            const off = tmp.copy(cursor.origin).addScaledVector(cursor.dir, along).sub(p).negate();
            const d = off.length();
            const reach = cursor.radius + (l.proxies[i].r + l.extra) * this.scale;
            if (d >= reach || d < 1e-6) return;
            const fall = 1 - d / reach;
            force.copy(off).divideScalar(d).multiplyScalar(t.push * fall);
            const pv = this.pointVelocity(velA, l.body, p);
            force.addScaledVector(tmp2.subVectors(cursor.velocity, pv), t.drag * fall);
            this.applyForce(l.body, p, force);
          });
        }
      }

      for (const l of this.letters) {
        const b = l.body;
        b.v.addScaledVector(b.f, h / mass).multiplyScalar(Math.exp(-t.linearDamping * h));
        b.w.addScaledVector(b.t, h / inertia).multiplyScalar(Math.exp(-t.angularDamping * h));
        if (b.w.length() > 14) b.w.setLength(14);
        if (b.v.length() > 8) b.v.setLength(8);
        b.x.addScaledVector(b.v, h);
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
