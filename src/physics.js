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
export function deform(out, p, bend, angle, twist) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const u = p.x * dx + p.y * dy;
  const v = -p.x * dy + p.y * dx;
  const ta = twist * u;
  const v2 = v * Math.cos(ta) - p.z * Math.sin(ta);
  const z2 = v * Math.sin(ta) + p.z * Math.cos(ta);
  let u3 = u;
  let z3 = z2;
  if (Math.abs(bend) > 1e-4) {
    const R = 1 / bend;
    const r = R - z2;
    u3 = r * Math.sin(u * bend);
    z3 = R - r * Math.cos(u * bend);
  }
  return out.set(dx * u3 - dy * v2, dy * u3 + dx * v2, z3);
}

/**
 * Sphères de volume d'une lettre : sommets de l'arête (relief maximal),
 * répartis par échantillonnage du point le plus éloigné.
 */
export function makeProxies(geometry, spacing = 0.12) {
  const pos = geometry.attributes.position;
  let zmax = 0;
  for (let i = 0; i < pos.count; i++) zmax = Math.max(zmax, pos.getZ(i));
  const ridge = [];
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) > zmax * 0.8) ridge.push({ p: new THREE.Vector3(pos.getX(i), pos.getY(i), 0), r: pos.getZ(i) });
  }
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
    if (best < 0 || chosen.length > 60) break;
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
  }

  /** Sphères en coordonnées monde, pour la pose courante. */
  updateWorld(l) {
    const b = l.body;
    const u = l.uniforms;
    let radius = 0;
    l.scale = this.scale;
    l.proxies.forEach((pr, i) => {
      deform(l.world[i], pr.p, u.uBend.value, u.uBendAngle.value, u.uTwist.value)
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
        // Attraction vers le centre de l'amas, plus raide en profondeur pour
        // qu'il reste face à la caméra.
        tmp.subVectors(this.center, b.x);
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
          if (A.body.x.distanceTo(B.body.x) > A.body.radius + B.body.radius) continue;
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
