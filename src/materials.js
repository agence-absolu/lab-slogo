import * as THREE from 'three';
import plasticColor from './textures/plastic017a/color.jpg';
import plasticRough from './textures/plastic017a/roughness.jpg';
import plasticHeight from './textures/plastic017a/displacement.jpg';

// Textures photo (ambientCG, CC0), chargées une fois et partagées.
const loader = new THREE.TextureLoader();
function tex(url, srgb = false) {
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/*
 * Matières. Toutes reposent sur les matériaux PBR de Three.js, auxquels
 * onBeforeCompile ajoute :
 * - au vertex : la déformation de la lettre (torsion puis enroulement autour
 *   d'un axe de son plan), la gigue de gelée, et pour les matières à poils
 *   le décalage des coques (shell fur) le long de la normale déformée ;
 * - au fragment : le motif propre à la matière (pores, feutre, couture,
 *   brins), calé sur la position de repos pour coller à la surface.
 */

// Normalisation sûre : un vecteur nul donne la valeur de repli au lieu d'un
// NaN. Un seul pixel NaN suffit à noircir de grandes taches sur le plastique
// du l, qui lit l'image des autres lettres (transmission) en la floutant.
const SAFE_NORMALIZE = /* glsl */ `
vec3 sSafeN(vec3 v, vec3 fallback) {
  float l2 = dot(v, v);
  return l2 > 1e-24 ? v * inversesqrt(l2) : fallback;
}
`;

// Occlusion ambiante : sphères grossières des lettres (repère vue), 8 par
// lettre. Voir AO_SPHERES dans main.js.
export const AO_SPHERES = 48;

const VERTEX_HEAD = /* glsl */ `
${SAFE_NORMALIZE}
uniform vec4 uAoS[${AO_SPHERES}]; // centre (repère vue), rayon
uniform vec2 uAoSkip; // sphères de la lettre elle-même : [début, fin[
uniform vec2 uAo; // intensité, portée
varying float vAo;
#ifdef SLOGO_FIN
// Ailettes : bandes de poils dressées sur chaque arête du maillage
// (0 à la base, 1 à la pointe), direction de l'arête au repos.
attribute float aFin;
attribute vec3 aEdge;
varying float vFinU;
varying vec3 vFinN;
#endif
uniform float uTime;
uniform float uBend;
uniform float uBendAngle;
uniform float uTwist;
uniform vec4 uWave; // ondulation : angle, amplitude, fréquence, phase
uniform float uJiggle;
uniform float uShells;
uniform vec3 uInflate; // gonflement de l'intro : échelle (x, y, épaisseur)
uniform float uFurLen;
uniform vec3 uDrift;
uniform float uWind; // souffle léger dans les poils
// Mollesse : bosses de contact (point local + rayon, direction × profondeur)
// et traînée du curseur (point d'appui + rayon, déplacement).
#define SLOGO_DENTS 6
uniform vec4 uDent[SLOGO_DENTS];
uniform vec3 uDentN[SLOGO_DENTS];
uniform vec4 uSmearAt; // point d'appui du curseur (xyz local), rayon (w)
uniform vec3 uSmear;   // déplacement de la matière sous le curseur (local)
uniform vec4 uGrabAt;  // point saisi (xyz local), portée (w)
uniform vec3 uGrab;    // étirement de la matière saisie (local)
uniform vec4 uStretch; // étirement : direction (xyz), quantité (w, négatif = écrasement)
attribute vec2 aLogo;
varying vec3 vRest;
varying vec3 vRestN;
varying vec2 vLogo;
varying float vShell;

float slogoSinc(float x) {
  float x2 = x * x;
  return abs(x) < 0.15 ? 1.0 - x2 / 6.0 + x2 * x2 / 120.0 : sin(x) / x;
}

vec3 slogoDeform(vec3 p) {
  vec2 dir = vec2(cos(uBendAngle), sin(uBendAngle));
  vec2 perp = vec2(-dir.y, dir.x);
  // Ondulation hors du plan, qui parcourt la lettre comme un ver.
  vec2 wdir = vec2(cos(uWave.x), sin(uWave.x));
  p.z += uWave.y * sin(dot(p.xy, wdir) * uWave.z + uWave.w);
  float u = dot(p.xy, dir);
  float v = dot(p.xy, perp);
  float z = p.z;
  // Torsion autour de l'axe d'enroulement.
  float ta = uTwist * u;
  float c = cos(ta);
  float s = sin(ta);
  float v2 = v * c - z * s;
  float z2 = v * s + z * c;
  // Enroulement : la bande se courbe autour d'un axe parallèle à perp.
  // Forme stable : R − r·cos et r·sin soustrayaient deux nombres immenses
  // quand la courbure tendait vers zéro (R = 1/courbure), et le bruit de
  // calcul martelait la surface des lettres au retour au logo.
  // sin(ph)/courbure et 2·sin²(ph/2)/courbure valent ~u et ~0 sans perte.
  // Pour les petits angles, sin(x)/x en série : le sin approché du GPU, divisé
  // par un petit angle, laissait encore un léger bruit.
  float ph = u * uBend;
  float sinc = slogoSinc(ph);
  float h = 0.5 * ph;
  float sh = slogoSinc(h);
  float u3 = u * sinc - z2 * sin(ph);
  float z3 = 0.5 * u * ph * sh * sh + z2 * cos(ph);
  return vec3(dir * u3 + perp * v2, z3);
}

// Après l'enroulement : la matière cède là où une autre lettre appuie, et
// suit le geste du curseur.
vec3 slogoSoft(vec3 p) {
  for (int i = 0; i < SLOGO_DENTS; i++) {
    float w = 1.0 - smoothstep(0.0, uDent[i].w, length(p - uDent[i].xyz));
    p += uDentN[i] * w * w * w; // profil doux : pas de méplat à arête vive
  }
  // Curseur : la matière autour du point d'appui suit le geste, en cloche
  // douce (pas de pli à la limite de la zone).
  float w = 1.0 - smoothstep(0.0, uSmearAt.w, length(p - uSmearAt.xyz));
  p += uSmear * (w * w * (3.0 - 2.0 * w));
  // Saisie, façon Squish : la matière autour du point saisi suit la main,
  // de moins en moins loin de lui ; la lettre s'étire comme une pâte.
  float g = 1.0 - smoothstep(0.0, uGrabAt.w, length(p - uGrabAt.xyz));
  p += uGrab * (g * g);
  // Écrasement / étirement à volume à peu près constant.
  float s = uStretch.w;
  if (abs(s) > 1e-4) {
    vec3 sd = uStretch.xyz;
    float along = dot(p, sd);
    // ×(1 + s) dans l'axe, ×(1 − s/2) en travers : volume à peu près constant.
    p += sd * along * s * 1.5 - p * s * 0.5;
  }
  return p;
}

vec3 slogoAll(vec3 p) {
  // Intro : la lettre part à plat et se gonfle (normales recalculées par
  // différences finies : elles suivent).
  return slogoSoft(slogoDeform(p * uInflate));
}
`;

const VERTEX_NORMAL = /* glsl */ `
vec3 sN0 = normalize(normal);
vec3 sT = normalize(cross(sN0, abs(sN0.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
vec3 sB = cross(sN0, sT);
// Ondes larges : serrées, elles froissaient le métal.
float sJ = sin(dot(position, vec3(4.0, 3.4, 2.8)) + uTime * 11.0) * uJiggle;
vec3 sP0 = position + sN0 * sJ;
const float sE = 0.003;
vec3 sP = slogoAll(sP0);
vec3 objectNormal = sSafeN(cross(slogoAll(sP0 + sT * sE) - sP, slogoAll(sP0 + sB * sE) - sP), sN0);
#ifdef SLOGO_FIN
float sShell = aFin;
// Plan de l'ailette (arête × normale), en repère vue : il dit si on la
// voit de face, c'est-à-dire si la surface est vue par la tranche.
vFinN = sSafeN(normalMatrix * cross(slogoAll(sP0 + aEdge * sE) - sP, objectNormal), vec3(0.0, 0.0, 1.0));
vFinU = dot(position, aEdge);
#else
float sShell = uShells > 0.0 ? float(gl_InstanceID) / uShells : 0.0;
#endif
float sLen = uFurLen * sShell;
sP += objectNormal * sLen + uDrift * sLen * sShell;
// Souffle : les poils ondulent doucement, par vagues lentes qui traversent
// la lettre ; les pointes bougent plus que la base.
if (uWind > 0.0 && sShell > 0.0) {
  float wa = uTime * 1.6 + dot(position, vec3(5.0, 3.0, 2.0));
  float wb = uTime * 1.1 + dot(position, vec3(-2.5, 4.5, 3.0));
  vec3 sway = sT * sin(wa) + sB * sin(wb) * 0.7;
  sP += sway * uWind * sLen * sShell * sShell;
}
vShell = sShell;
vRest = position;
vRestN = sN0;
vLogo = aLogo;
// Occlusion ambiante, façon Squish mais analytique : chaque sphère des
// autres lettres masque une part du ciel (r²/d², pondérée par l'angle), qui
// s'éteint au-delà de la portée. Calculée par sommet : elle varie lentement,
// et le fragment ne la paie pas pour chacune des coques des poils.
{
  vec3 aoP = (modelViewMatrix * vec4(sP, 1.0)).xyz;
  vec3 aoN = sSafeN(normalMatrix * objectNormal, vec3(0.0, 0.0, 1.0));
  float aoKeep = 1.0;
  for (int i = 0; i < ${AO_SPHERES}; i++) {
    float fi = float(i);
    vec4 s = uAoS[i];
    if (s.w <= 0.0 || (fi >= uAoSkip.x && fi < uAoSkip.y)) continue;
    vec3 d = s.xyz - aoP;
    float dist = max(length(d), 1e-4);
    float gap = max(dist - s.w, 0.0);
    if (gap > uAo.y) continue;
    float occ = clamp(dot(aoN, d / dist), 0.0, 1.0) * min(s.w * s.w / (dist * dist), 1.0);
    occ *= 1.0 - smoothstep(0.0, uAo.y, gap);
    aoKeep *= 1.0 - occ;
  }
  vAo = mix(1.0, aoKeep, uAo.x);
}
#ifdef USE_TANGENT
  vec3 objectTangent = vec3(tangent.xyz);
#endif
`;

const FRAGMENT_HEAD = /* glsl */ `
${SAFE_NORMALIZE}
#ifdef SLOGO_FIN
varying float vFinU;
varying vec3 vFinN;
#endif
uniform float uTime;
varying float vAo;
uniform float uHue; // décalage de teinte de la lettre (repeinte au clic), en radians
// Rotation de teinte autour de l'axe des gris : la matière garde ses
// nuances, ses reflets et sa luminosité, seule la couleur change.
vec3 slogoHue(vec3 c, float a) {
  if (abs(a) < 1e-4) return c;
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return max(c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca), 0.0);
}
uniform float uDensity;
varying vec3 vRest;
varying vec3 vRestN;
varying vec2 vLogo;
varying float vShell;

// Hachage entier (PCG) : sin() perd sa précision sur GPU dès que les
// coordonnées grandissent, et les brins s'alignaient en rangées.
uint sPcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
uint sKey(vec3 p) {
  ivec3 i = ivec3(floor(p + 0.5));
  return sPcg(uint(i.x) + sPcg(uint(i.y) + sPcg(uint(i.z))));
}
const float sInv = 1.0 / 4294967295.0;
float sHash1(vec3 p) { return float(sKey(p)) * sInv; }
vec2 sHash2(vec2 p) {
  uint a = sKey(vec3(p, 17.0));
  return vec2(float(a), float(sPcg(a))) * sInv;
}
vec3 sHash3(vec3 p) {
  uint a = sKey(p);
  uint b = sPcg(a);
  return vec3(float(a), float(b), float(sPcg(b))) * sInv;
}
float sNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(sHash1(i), sHash1(i + vec3(1, 0, 0)), f.x), mix(sHash1(i + vec3(0, 1, 0)), sHash1(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(sHash1(i + vec3(0, 0, 1)), sHash1(i + vec3(1, 0, 1)), f.x), mix(sHash1(i + vec3(0, 1, 1)), sHash1(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float sWorley(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d = 8.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z);
    vec3 o = sHash3(i + g);
    vec3 r = g + o - f;
    d = min(d, dot(r, r));
  }
  return sqrt(d);
}
// Arc-en-ciel stylisé d'un film mince (palette cosinus), d'après Squish.
vec3 sFilm(float phase) {
  return 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + phase));
}
// Studio procédural, d'après Squish : fond en dégradé sombre, boîte à
// lumière dans l'axe de la lumière principale (repère monde), bandeau à
// droite et contre-jour à gauche (repère vue). d : direction monde,
// dv : la même en repère vue ; low, high : fond bas et haut.
vec3 sStudio(vec3 d, vec3 dv, float rough, vec3 low, vec3 high) {
  float blur = 0.03 + rough * 0.45;
  float dim = 1.0 / (1.0 + rough * 10.0);
  vec3 c = mix(low, high, smoothstep(-0.3, 1.0, d.y));
  vec3 key = normalize(vec3(-0.45, 0.75, 0.5));
  vec3 side = normalize(cross(key, vec3(0.0, 1.0, 0.0)));
  vec3 lift = cross(side, key);
  float w = dot(d, key);
  if (w > 0.0) {
    vec2 p = vec2(dot(d, side), dot(d, lift)) / w;
    float box = smoothstep(0.42 + blur, 0.42 - blur, abs(p.x)) * smoothstep(0.26 + blur, 0.26 - blur, abs(p.y));
    c += vec3(1.0, 0.96, 0.9) * box * 6.0 * dim;
  }
  float strip = smoothstep(0.6 - blur, 0.7, dv.x) * smoothstep(0.7 + blur, 0.4 - blur, abs(dv.y));
  float fill = smoothstep(0.65 - blur, 0.78, -dv.x) * smoothstep(0.45 + blur, 0.2 - blur, abs(dv.y - 0.15));
  c += vec3(0.85, 0.92, 1.0) * strip * 3.0 * dim;
  c += vec3(1.0, 0.9, 0.85) * fill * 1.2 * dim;
  return c;
}
// Projection plane choisie selon la normale de repos (poils, feutre).
vec2 sSurfUv() {
  vec3 a = abs(vRestN);
  return a.z > 0.55 ? vRest.xy : (a.x > a.y ? vRest.yz : vRest.xz);
}
// Brin de la coque courante, sur une grille donnée (angle, pas, décalage) :
// renvoie la longueur relative du brin touché, ou -1.
float sStrandGrid(vec2 uv, mat2 rot, float density, float thickness, float minLen, float salt) {
  vec2 q = rot * uv * density + salt;
  vec2 cell = floor(q);
  vec2 h = sHash2(cell + salt);
  float len = mix(minLen, 1.0, h.y);
  if (vShell > len) return -1.0;
  // Chaque brin penche un peu, dans sa propre direction : les couches de
  // coques ne se lisent plus en tranches.
  vec2 lean = sHash2(cell + salt + 71.0) - 0.5;
  vec2 c = 0.5 + (h - 0.5) * 0.4 + lean * 0.45 * vShell;
  float r = thickness * (1.0 - vShell / len);
  return length(fract(q) - c) < r ? len : -1.0;
}
// Variante qui tient compte de la taille du pixel : un brin plus fin que
// ~1,5 px scintillait et pixellisait sur les bords ; il est élargi jusqu'à
// cette taille (en gardant sa pointe effilée). Renvoie la part du pixel
// couverte (0 à 1). Sans branchement avant fwidth : dérivées valables.
float sStrandGridCov(vec2 uv, mat2 rot, float density, float thickness, float minLen, float salt) {
  vec2 q = rot * uv * density + salt;
  vec2 cell = floor(q);
  vec2 h = sHash2(cell + salt);
  float len = mix(minLen, 1.0, h.y);
  vec2 lean = sHash2(cell + salt + 71.0) - 0.5;
  vec2 c = 0.5 + (h - 0.5) * 0.4 + lean * 0.45 * vShell;
  float taper = 1.0 - vShell / len;
  float d = length(fract(q) - c);
  float fw = max(max(fwidth(q.x), fwidth(q.y)), 1e-4);
  // Élargissement plafonné : vus par la tranche, les brins s'étalaient en
  // un mur de couches.
  float r = max(thickness, min(fw * 0.6, thickness * 1.6)) * taper;
  float cov = clamp((r - d) / fw + 0.5, 0.0, 1.0);
  return vShell > len ? 0.0 : cov;
}
float sStrandCov(float density, float thickness, float minLen) {
  vec2 uv = sSurfUv();
  return max(
    sStrandGridCov(uv, mat2(0.743, -0.669, 0.669, 0.743), density * 0.75, thickness, minLen, 0.0),
    sStrandGridCov(uv, mat2(-0.454, 0.891, -0.891, -0.454), density * 0.62, thickness, minLen, 37.0));
}
// Deux grilles superposées, tournées et de pas différents : une seule, même
// tournée, se lisait en moiré (rayures, losanges) dès que les brins passent
// sous ~3 px.
float sStrand(float density, float thickness, float minLen) {
  vec2 uv = sSurfUv();
  float a = sStrandGrid(uv, mat2(0.743, -0.669, 0.669, 0.743), density * 0.75, thickness, minLen, 0.0);
  if (a >= 0.0) return a;
  return sStrandGrid(uv, mat2(-0.454, 0.891, -0.891, -0.454), density * 0.62, thickness, minLen, 37.0);
}
// Échantillonnage triplanaire sur la position de repos (pas d'UV).
vec4 sTri(sampler2D t, float s) {
  vec3 w = pow(abs(vRestN), vec3(4.0));
  w /= w.x + w.y + w.z;
  return texture(t, vRest.yz * s) * w.x + texture(t, vRest.xz * s) * w.y + texture(t, vRest.xy * s) * w.z;
}
// Relief procédural : perturbe la normale selon la pente d'un champ de hauteur.
vec3 sBump(vec3 n, float h, float strength) {
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec2 dh = vec2(dFdx(h), dFdy(h)) * strength;
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  // det nul (dérivées dégénérées, au bord d'une lettre) : normalize(0)
  // donnait un NaN.
  return sSafeN(abs(det) * n - grad, n);
}
`;

// Uniforme réglable depuis le debugger : valeur, bornes, libellé.
const u = (value, min, max, label, step) => ({ value, min, max, label, step });
const c = (hex, label) => ({ value: new THREE.Color(hex), label, color: true });

/*
 * Chaque matière : constructeur et propriétés PBR exposées au debugger
 * (`props`), coques de poils (`shells`, `furLen`, `density`, `drift`),
 * uniformes de motif partagés par les six lettres (`uniforms`), et morceaux de
 * fragment injectés (discard des brins, couleur, rugosité, relief).
 */
export const MATERIALS = {
  sponge: {
    label: 'Éponge',
    shells: 0,
    make: () => new THREE.MeshStandardMaterial({ color: '#f4c430', roughness: 0.95, metalness: 0 }),
    props: ['color', 'roughness'],
    uniforms: {
      uPoreScale: u(34, 5, 120, 'Pores : échelle'),
      uPoreFine: u(80, 20, 240, 'Pores fins : échelle'),
      uPoreSize: u(0.42, 0.15, 0.8, 'Pores : ouverture', 0.01),
      uPoreBump: u(0.09, 0, 0.4, 'Pores : relief', 0.005),
      uPoreColor: c('#917026', 'Fond des pores'),
    },
    fragment: {
      color: /* glsl */ `
        float sPore = smoothstep(uPoreSize * 0.3, uPoreSize, sWorley(vRest * uPoreScale)) * 0.75
          + smoothstep(uPoreSize * 0.2, uPoreSize * 0.9, sWorley(vRest * uPoreFine + 3.0)) * 0.25;
        diffuseColor.rgb *= mix(uPoreColor, vec3(1.0), sPore);
      `,
      normal: /* glsl */ `normal = sBump(normal, sPore, uPoreBump);`,
    },
  },

  tennis: {
    label: 'Balle de tennis',
    shells: 10,
    furLen: 0.012,
    density: 520,
    drift: 0,
    make: () =>
      new THREE.MeshPhysicalMaterial({
        color: '#dcf52a',
        roughness: 0.92,
        sheen: 1,
        sheenColor: new THREE.Color('#f6ffb0'),
        sheenRoughness: 0.45,
      }),
    props: ['color', 'roughness', 'sheen', 'sheenColor', 'sheenRoughness'],
    uniforms: {
      uSeamWidth: u(0.033, 0, 0.1, 'Couture : largeur', 0.001),
      uSeamAmp: u(0.17, 0, 0.5, 'Couture : amplitude', 0.01),
      uSeamFreq: u(2.4, 0.5, 8, 'Couture : fréquence', 0.05),
      uSeamColor: c('#f7f7f2', 'Couture : couleur'),
      uFeltScale: u(120, 20, 400, 'Feutre : grain'),
      uFeltBump: u(0.02, 0, 0.1, 'Feutre : relief', 0.001),
    },
    fragment: {
      discard: /* glsl */ `
        float sSeamD = abs(vLogo.y - uSeamAmp * sin(vLogo.x * uSeamFreq + 0.6));
        if (vShell > 0.0) {
          if (sSeamD < uSeamWidth * 1.5 || sStrand(uDensity, 0.42, 0.3) < 0.0) discard;
        }
      `,
      color: /* glsl */ `
        float sSeam = 1.0 - smoothstep(uSeamWidth * 0.85, uSeamWidth, sSeamD);
        float sFelt = sNoise(vRest * uFeltScale) * 0.5 + sNoise(vRest * uFeltScale * 0.25) * 0.5;
        diffuseColor.rgb *= mix(0.82, 1.08, sFelt) * mix(0.75, 1.05, vShell);
        diffuseColor.rgb = mix(diffuseColor.rgb, uSeamColor, sSeam);
      `,
      roughness: /* glsl */ `roughnessFactor = mix(roughnessFactor, 0.55, sSeam);`,
      normal: /* glsl */ `normal = sBump(normal, sFelt * 0.4 - smoothstep(uSeamWidth, uSeamWidth * 0.55, abs(sSeamD - uSeamWidth)) * 0.6, uFeltBump);`,
    },
  },

  fur: {
    label: 'Fourrure',
    shells: 24, // 34 avant les ailettes : le contour n'a plus besoin d'autant de couches (perf)
    fins: true,
    furLen: 0.07, // plus courts : le contour pixellisait moins
    density: 150,
    drift: 0.3,
    wind: 0.35,
    make: () => new THREE.MeshStandardMaterial({ color: '#ff7dbd', roughness: 0.75 }),
    props: ['color', 'roughness'],
    uniforms: {
      uStrandWidth: u(0.5, 0.1, 0.8, 'Brins : épaisseur', 0.01),
      uStrandMin: u(0.55, 0, 1, 'Brins : longueur mini', 0.01),
      uRootShade: u(0.22, 0, 1, 'Ombre aux racines', 0.01),
      uToneScale: u(6, 0, 30, 'Mèches : échelle', 0.5),
      uToneColor: c('#ea78ad', 'Mèches : teinte'),
      uTipLight: u(0.16, 0, 1, 'Pointes : éclaircies', 0.01),
      uFinAmount: u(1, 0, 1, 'Ailettes (bord) : quantité', 0.01),
      uFinDensity: u(160, 20, 600, 'Ailettes (bord) : densité des brins', 1),
      uFurSheen: u(0.35, 0, 2, 'Reflet doux sur les bords', 0.05),
    },
    fragment: {
      discard: /* glsl */ `
        if (vShell > 0.0 && sStrandCov(uDensity, uStrandWidth, uStrandMin) < 0.5) discard;
      `,
      // Ailettes : sur la silhouette, les coques vues par la tranche ne
      // donnaient qu'un semis de points ; l'ailette y dresse de vrais brins.
      // Elle s'efface dès que la surface ne se présente plus par la tranche.
      finDiscard: /* glsl */ `
        {
          float vis = abs(dot(sSafeN(vFinN, vec3(0.0, 0.0, 1.0)), normalize(vViewPosition)));
          float show = smoothstep(0.3, 0.8, vis) * uFinAmount;
          float q = vFinU * uFinDensity;
          float cell = floor(q);
          float h = sHash1(vec3(cell, 3.0, 7.0));
          float len = mix(uStrandMin, 1.0, sHash1(vec3(cell, 11.0, 5.0)));
          float w = uStrandWidth * 0.5 * (1.0 - vShell / len);
          float c = 0.5 + (sHash1(vec3(cell, 5.0, 2.0)) - 0.5) * 0.5;
          if (vShell > len || abs(fract(q) - c) > w || h > show) discard;
        }
      `,
      color: /* glsl */ `
        diffuseColor.rgb *= mix(uToneColor, vec3(1.05), sNoise(vRest * uToneScale));
        diffuseColor.rgb *= mix(uRootShade, 1.0, pow(vShell, 0.7));
        // Pointes un peu plus claires, comme des poils qui prennent la lumière.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), uTipLight * vShell * vShell);
        vec3 furBase = diffuseColor.rgb;
      `,
      output: /* glsl */ `
        {
          // Reflet doux des poils sur les bords (d'après le « fuzz » de Squish).
          vec3 n = normalize(normal);
          float nv = max(dot(n, normalize(vViewPosition)), 0.0);
          outgoingLight += mix(furBase, vec3(1.0), 0.3) * pow(1.0 - nv, 2.2) * uFurSheen * (0.4 + 0.6 * vShell);
        }
      `,
    },
  },

  moss: {
    label: 'Mousse végétale',
    shells: 18,
    furLen: 0.05,
    density: 150,
    drift: 0.05,
    make: () => new THREE.MeshStandardMaterial({ color: '#5f8f2a', roughness: 0.9 }),
    props: ['roughness'],
    uniforms: {
      uClumpScale: u(14, 2, 60, 'Touffes : échelle', 0.5),
      uClumpMin: u(0.35, 0, 1, 'Touffes : hauteur mini', 0.01),
      uStrandWidth: u(0.48, 0.1, 0.8, 'Brins : épaisseur', 0.01),
      uRootColor: c('#4f7040', 'Racines'),
      uTipColor: c('#cfe682', 'Pointes'),
      uTipColor2: c('#edeb99', 'Pointes sèches'),
    },
    fragment: {
      discard: /* glsl */ `
        float sClump = smoothstep(0.25, 0.75, sNoise(vRest * uClumpScale));
        if (vShell > 0.0) {
          if (vShell > mix(uClumpMin, 1.0, sClump) || sStrand(uDensity, uStrandWidth, 0.5) < 0.0) discard;
        }
      `,
      color: /* glsl */ `
        float sHue = sNoise(vRest * 5.0 + 11.0);
        vec3 sTip = mix(uTipColor, uTipColor2, sHue * sHue);
        diffuseColor.rgb = mix(uRootColor, sTip, pow(vShell, 0.8)) * mix(0.7, 1.15, sClump);
        if (vShell == 0.0) diffuseColor.rgb = uRootColor * 0.8;
      `,
    },
  },

  softPlastic: {
    label: 'Plastique souple translucide',
    shells: 0,
    make: () =>
      // Translucide comme un bonbon gélifié : la lumière le traverse et se
      // teinte selon l'épaisseur traversée.
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.18,
        transmission: 0.95,
        thickness: 0.4,
        ior: 1.42,
        attenuationColor: new THREE.Color('#5cc455'),
        attenuationDistance: 0.6,
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
        sheen: 0.3,
        sheenColor: new THREE.Color('#d8ffd0'),
      }),
    props: [
      'color',
      'roughness',
      'transmission',
      'thickness',
      'ior',
      'attenuationColor',
      'attenuationDistance',
      'clearcoat',
      'clearcoatRoughness',
      'sheen',
    ],
    uniforms: {
      uTexScale: u(1.2, 0.2, 6, 'Texture : échelle', 0.05),
      uTexBump: u(0.35, 0, 2, 'Texture : relief', 0.01),
      uTexTint: u(0.5, 0, 1, 'Texture : intensité de la teinte', 0.01),
      uColorMap: { value: tex(plasticColor, true), texture: true },
      uRoughMap: { value: tex(plasticRough), texture: true },
      uHeightMap: { value: tex(plasticHeight), texture: true },
    },
    fragment: {
      // La teinte filtre aussi la lumière transmise : dosée, pour que le fond
      // transparaisse au lieu de virer au vert sombre.
      color: /* glsl */ `diffuseColor.rgb *= mix(vec3(1.0), sTri(uColorMap, uTexScale).rgb, uTexTint);`,
      roughness: /* glsl */ `roughnessFactor *= sTri(uRoughMap, uTexScale).r;`,
      normal: /* glsl */ `normal = sBump(normal, sTri(uHeightMap, uTexScale).r, uTexBump);`,
    },
  },

  metal: {
    label: 'Métal irisé',
    shells: 0,
    make: () =>
      new THREE.MeshPhysicalMaterial({
        color: '#e9e9f0',
        metalness: 1,
        roughness: 0.16,
        iridescence: 1,
        iridescenceIOR: 1.7,
        iridescenceThicknessMinimum: 180,
        iridescenceThicknessMaximum: 820,
        clearcoat: 0.6,
        clearcoatRoughness: 0.08,
      }),
    props: ['color', 'metalness', 'roughness', 'iridescence', 'iridescenceIOR', 'clearcoat', 'clearcoatRoughness'],
    uniforms: {},
    fragment: {},
  },

  // Bulle de savon, d'après Squish (webgpu.toys/squish) : pas de film mince
  // physique, mais un arc-en-ciel stylisé (palette cosinus) qui tourne avec
  // l'angle de vue et des marbrures de bruit. Il teinte les reflets d'un
  // studio procédural (boîte à lumière, bandeau, contre-jour) sur fond
  // sombre, plus un liseré irisé sur les bords. Le corps reste presque noir.
  bubble: {
    label: 'Bulle de savon',
    shells: 0,
    // Transparente : sur le fond bleu, le corps presque noir de Squish (fait
    // pour un fond sombre) pesait ; ici, il laisse voir le fond, comme une
    // vraie bulle, et seuls reflets et liseré restent opaques.
    make: () => new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, roughness: 1, transparent: true }),
    props: [],
    uniforms: {
      uFilmCycle: u(2.2, 0, 6, 'Arc-en-ciel : tours selon l’angle de vue', 0.05),
      uFilmMarble: u(0.8, 0, 3, 'Arc-en-ciel : marbrures', 0.05),
      uFilmMarbleScale: u(3, 0.5, 12, 'Arc-en-ciel : taille des marbrures', 0.1),
      uFilmShift: u(0, 0, 1, 'Arc-en-ciel : décalage de teinte', 0.01),
      uFilmReflect: u(1.3, 0, 4, 'Reflets du studio', 0.05),
      uFilmBlur: u(0.02, 0, 1, 'Reflets : flou', 0.01),
      uFilmRim: u(0.6, 0, 3, 'Liseré irisé', 0.05),
      uFilmBody: u(0.04, 0, 1, 'Corps : part de la couleur', 0.01),
      uFilmColor: c('#ffffff', 'Corps : couleur'),
      uFilmClear: u(0.8, 0, 1, 'Corps : transparence', 0.01),
      uStudioDark: c('#020202', 'Studio : bas'),
      uStudioLight: c('#121213', 'Studio : haut'),
    },
    fragment: {
      output: /* glsl */ `
        {
          vec3 n = normalize(normal);
          vec3 v = normalize(vViewPosition); // vers la caméra
          float nv = max(dot(n, v), 1e-3);
          vec3 rv = reflect(-v, n);                      // repère vue
          vec3 rw = normalize((vec4(rv, 0.0) * viewMatrix).xyz); // repère monde
          float marble = 0.5 * sNoise(vRest * uFilmMarbleScale)
            + 0.25 * sNoise(vRest * uFilmMarbleScale * 2.03 + vec3(1.7, 9.2, 3.1))
            + 0.125 * sNoise(vRest * uFilmMarbleScale * 4.12 + vec3(4.1, 2.3, 7.7));
          vec3 rainbow = sFilm(nv * uFilmCycle + marble * uFilmMarble + uFilmShift);
          vec3 studio = sStudio(rw, rv, uFilmBlur, uStudioDark, uStudioLight);
          outgoingLight = studio * rainbow * uFilmReflect
            + rainbow * pow(1.0 - nv, 3.0) * uFilmRim
            + uFilmColor * uFilmBody;
          // Opacité : celle des reflets et du liseré ; le reste laisse voir
          // le fond, selon la transparence voulue.
          float glow = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b);
          diffuseColor.a = mix(1.0, clamp(glow * 1.5 + pow(1.0 - nv, 2.0) * 0.6, 0.0, 1.0), uFilmClear);
        }
      `,
    },
  },

  // Nacre, d'après Squish : un corps pâle éclairé normalement, légèrement
  // teinté par un arc-en-ciel doux qui tourne avec l'angle de vue et glisse
  // en bandes sur la lettre ; des reflets du studio irisés, surtout sur les
  // bords, et un liseré pastel.
  pearl: {
    label: 'Nacre',
    shells: 0,
    make: () => new THREE.MeshStandardMaterial({ color: '#d8bfe0', metalness: 0, roughness: 0.6 }),
    props: ['color', 'roughness'],
    uniforms: {
      uPearlCycle: u(1.4, 0, 6, 'Irisation : tours selon l’angle de vue', 0.05),
      uPearlBands: u(0.8, 0, 4, 'Irisation : bandes sur la lettre', 0.05),
      uPearlShift: u(0, 0, 1, 'Irisation : décalage de teinte', 0.01),
      uPearlTint: u(0.35, 0, 1, 'Irisation : teinte du corps', 0.01),
      uPearlReflect: u(1.4, 0, 4, 'Reflets du studio', 0.05),
      uPearlBlur: u(0.16, 0, 1, 'Reflets : flou', 0.01),
      uPearlWhite: u(0.35, 0, 1, 'Reflets : part de blanc', 0.01),
      uPearlRim: u(0.35, 0, 2, 'Liseré pastel', 0.05),
      uPearlDark: c('#020202', 'Studio : bas'),
      uPearlLight: c('#121213', 'Studio : haut'),
    },
    fragment: {
      output: /* glsl */ `
        {
          vec3 n = normalize(normal);
          vec3 v = normalize(vViewPosition); // vers la caméra
          float nv = max(dot(n, v), 1e-3);
          vec3 rv = reflect(-v, n);
          vec3 rw = normalize((vec4(rv, 0.0) * viewMatrix).xyz);
          vec3 sheen = sFilm(nv * uPearlCycle + dot(vRest, vec3(0.7, 0.45, 0.3)) * uPearlBands + uPearlShift);
          outgoingLight *= mix(vec3(1.0), sheen, uPearlTint);
          float edge = 1.0 - nv;
          outgoingLight += sStudio(rw, rv, uPearlBlur, uPearlDark, uPearlLight)
            * mix(sheen, vec3(1.0), uPearlWhite) * (0.12 + 0.88 * edge * edge * edge) * uPearlReflect;
          outgoingLight += diffuseColor.rgb * sheen * edge * edge * uPearlRim;
        }
      `,
    },
  },

  // Velours, d'après Squish : un corps mat et assez sombre, un grain de
  // fibres, et tout l'éclat sur les bords : le liseré clair du velours,
  // plus fort côté lumière, qui fait lire le volume.
  velvet: {
    label: 'Velours',
    shells: 0,
    make: () => new THREE.MeshStandardMaterial({ color: '#6a2c8f', metalness: 0, roughness: 1 }),
    props: ['color'],
    uniforms: {
      uVelvetBody: u(0.6, 0, 1, 'Corps : luminosité', 0.01),
      uVelvetGrain: u(0.3, 0, 1, 'Fibres : grain', 0.01),
      uVelvetSheen: u(1.1, 0, 3, 'Velours : liseré clair', 0.05),
      uVelvetWhite: u(0.3, 0, 1, 'Velours : part de blanc du liseré', 0.01),
      uVelvetFalloff: u(2.2, 0.5, 6, 'Velours : finesse du liseré', 0.05),
    },
    fragment: {
      color: /* glsl */ `
        float velGrain = 1.0 - uVelvetGrain * 0.5 + uVelvetGrain * sHash1(floor(vRest * 420.0));
        vec3 velBase = diffuseColor.rgb;
        diffuseColor.rgb *= uVelvetBody * velGrain;
      `,
      output: /* glsl */ `
        {
          vec3 n = normalize(normal);
          vec3 v = normalize(vViewPosition);
          float nv = max(dot(n, v), 1e-3);
          vec3 key = normalize((viewMatrix * vec4(normalize(vec3(-0.45, 0.75, 0.5)), 0.0)).xyz);
          float rim = pow(1.0 - nv, uVelvetFalloff);
          outgoingLight += mix(velBase, vec3(1.0), uVelvetWhite) * rim
            * (0.35 + 1.6 * clamp(dot(n, key) + 0.4, 0.0, 1.0)) * velGrain * uVelvetSheen;
        }
      `,
    },
  },

  // Velours côtelé, d'après Squish : côtes verticales en relief (sinus
  // aplati, plus un bruit fin), le creux des côtes plus sombre, un grain de
  // fibres, et le reflet du velours : un liseré clair sur les bords, plus
  // fort côté lumière.
  corduroy: {
    label: 'Velours côtelé',
    shells: 0,
    make: () => new THREE.MeshStandardMaterial({ color: '#a3304b', metalness: 0, roughness: 1 }),
    props: ['color'],
    uniforms: {
      uCordRibs: u(48, 10, 200, 'Côtes : finesse', 1),
      uCordBump: u(0.012, 0, 0.05, 'Côtes : relief', 0.001),
      uCordShadow: u(0.55, 0, 1, 'Côtes : creux sombres', 0.01),
      uCordFuzz: u(0.15, 0, 0.6, 'Fibres : bruit fin', 0.01),
      uCordGrain: u(0.3, 0, 1, 'Fibres : grain', 0.01),
      uCordSheen: u(1, 0, 3, 'Velours : liseré clair', 0.05),
      uCordSheenWhite: u(0.3, 0, 1, 'Velours : part de blanc du liseré', 0.01),
    },
    fragment: {
      color: /* glsl */ `
        float cordH = pow(abs(sin(vRest.x * uCordRibs)), 0.6) + sNoise(vRest * 300.0) * uCordFuzz;
        float cordGrain = 1.0 - uCordGrain * 0.5 + uCordGrain * sHash1(floor(vRest * 420.0));
        vec3 cordBase = diffuseColor.rgb;
        diffuseColor.rgb *= (1.0 - uCordShadow + uCordShadow * clamp(cordH, 0.0, 1.0)) * cordGrain;
      `,
      normal: /* glsl */ `normal = sBump(normal, cordH, uCordBump);`,
      output: /* glsl */ `
        {
          vec3 n = normalize(normal);
          vec3 v = normalize(vViewPosition);
          float nv = max(dot(n, v), 1e-3);
          vec3 key = normalize((viewMatrix * vec4(normalize(vec3(-0.45, 0.75, 0.5)), 0.0)).xyz);
          float rim = pow(1.0 - nv, 2.2);
          outgoingLight += mix(cordBase, vec3(1.0), uCordSheenWhite) * rim
            * (0.35 + 1.6 * clamp(dot(n, key) + 0.4, 0.0, 1.0)) * cordGrain * uCordSheen;
        }
      `,
    },
  },

  // Plastique dur translucide orange, comme un bloc de résine ou un feu de
  // vélo : surface lisse et vernie, la lumière traverse et se teinte selon
  // l'épaisseur, et une lueur intérieure éclaire la matière, plus forte au
  // cœur (vu de face) qu'en bordure.
  hardPlastic: {
    label: 'Plastique dur orange',
    shells: 0,
    make: () =>
      new THREE.MeshPhysicalMaterial({
        color: '#ffd2a8',
        roughness: 0.05,
        transmission: 1,
        thickness: 0.8,
        ior: 1.5,
        attenuationColor: new THREE.Color('#ff6a00'),
        attenuationDistance: 1.1,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        specularIntensity: 1,
      }),
    props: ['color', 'roughness', 'transmission', 'thickness', 'ior', 'attenuationColor', 'attenuationDistance', 'clearcoat'],
    uniforms: {
      uGlowColor: c('#ff7a1a', 'Lueur intérieure : couleur'),
      uGlow: u(0.7, 0, 4, 'Lueur intérieure : intensité', 0.01),
      uGlowCore: u(3, 0, 6, 'Lueur intérieure : concentration au cœur', 0.1),
      uGlowPulse: u(0.15, 0, 1, 'Lueur intérieure : respiration', 0.01),
    },
    fragment: {
      output: /* glsl */ `
        {
          vec3 n = normalize(normal);
          vec3 v = normalize(vViewPosition);
          float nv = max(dot(n, v), 0.0);
          // Lueur : plus dense là où le regard traverse le plus de matière,
          // avec une respiration lente et des variations douces dans la masse.
          float mass = 0.75 + 0.5 * sNoise(vRest * 3.0 + uTime * 0.15);
          float pulse = 1.0 + uGlowPulse * sin(uTime * 1.3);
          outgoingLight += uGlowColor * uGlow * pow(nv, uGlowCore) * mass * pulse;
        }
      `,
    },
  },

  plastic: {
    label: 'Plastique translucide',
    shells: 0,
    make: () =>
      new THREE.MeshPhysicalMaterial({
        color: '#fff2c4',
        metalness: 0,
        roughness: 0.14,
        transmission: 1,
        thickness: 0.35,
        ior: 1.46,
        attenuationColor: new THREE.Color('#e8ff00'),
        attenuationDistance: 0.6,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        specularIntensity: 1,
      }),
    props: ['color', 'roughness', 'transmission', 'thickness', 'ior', 'attenuationColor', 'attenuationDistance', 'clearcoat'],
    uniforms: {},
    fragment: {},
  },
};

/** Bornes des propriétés PBR exposées au debugger. */
export const PROP_RANGES = {
  roughness: [0, 1],
  metalness: [0, 1],
  sheen: [0, 1],
  sheenRoughness: [0, 1],
  iridescence: [0, 1],
  iridescenceIOR: [1, 2.333],
  clearcoat: [0, 1],
  clearcoatRoughness: [0, 1],
  transmission: [0, 1],
  thickness: [0, 2],
  ior: [1, 2.333],
  attenuationDistance: [0.05, 5],
};

export const MATERIAL_KEYS = Object.keys(MATERIALS);

/** Uniformes propres à une lettre, partagés par tous ses matériaux. */
export function letterUniforms() {
  return {
    uTime: { value: 0 },
    uBend: { value: 0 },
    uBendAngle: { value: 0 },
    uTwist: { value: 0 },
    uWave: { value: new THREE.Vector4() },
    uJiggle: { value: 0 },
    uShells: { value: 0 },
    uFurLen: { value: 0 },
    uDensity: { value: 100 },
    uDrift: { value: new THREE.Vector3() },
    uWind: { value: 0 },
    uDent: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 1)) },
    uDentN: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
    uSmearAt: { value: new THREE.Vector4(0, 0, 0, 0.5) },
    uSmear: { value: new THREE.Vector3() },
    uGrabAt: { value: new THREE.Vector4(0, 0, 0, 1) },
    uGrab: { value: new THREE.Vector3() },
    uHue: { value: 0 },
    uInflate: { value: new THREE.Vector3(1, 1, 1) },
    uAoSkip: { value: new THREE.Vector2(0, 0) },
    uStretch: { value: new THREE.Vector4(1, 0, 0, 0) },
  };
}

/** Instancie la matière `key` pour une lettre. */
/**
 * Matériau de la passe d'ombre : la même déformation que la lettre dessinée
 * (sinon l'ombre resterait celle de la lettre au repos). Seule la surface
 * porte une ombre : les coques des poils sont écrasées en un point.
 */
export function createShadowMaterial(uniforms) {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace(
        '#include <begin_vertex>',
        `${VERTEX_NORMAL}\nvec3 transformed = gl_InstanceID > 0 ? vec3(0.0) : sP;`,
      );
  };
  material.customProgramCacheKey = () => 'slogo-shadow';
  return material;
}

export function createMaterial(key, uniforms, fin = false) {
  const def = MATERIALS[key];
  const material = def.make();
  const f = fin ? { ...def.fragment, discard: def.fragment.finDiscard } : def.fragment;
  if (fin) {
    material.defines = { ...material.defines, SLOGO_FIN: '' };
    material.side = THREE.DoubleSide;
  }
  const shared = Object.entries(def.uniforms);
  const declarations = shared
    .map(([name, d]) => `uniform ${d.texture ? 'sampler2D' : d.color ? 'vec3' : 'float'} ${name};`)
    .join('\n');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, def.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <beginnormal_vertex>', VERTEX_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = sP;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}\n${declarations}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${f.discard || ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${f.color || ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${f.roughness || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${f.normal || ''}\nnormal = sSafeN(normal, vec3(0.0, 0.0, 1.0));`)
      .replace(
        '#include <opaque_fragment>',
        // Dernier garde-fou : ni NaN ni valeur hors du flottant 16 bits de la
        // cible de transmission (max/min renvoient la valeur valide sur GPU).
        `${f.output || ''}\noutgoingLight *= vAo;\noutgoingLight = slogoHue(outgoingLight, uHue);\noutgoingLight = min(max(outgoingLight, vec3(0.0)), vec3(60000.0));\n#include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `slogo-${key}${fin ? '-fin' : ''}`;
  return material;
}
