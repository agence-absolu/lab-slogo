import GUI from 'lil-gui';
import { MATERIALS, PROP_RANGES } from './materials.js';

const NAMES = ['A', 'b', 's', 'o', 'l', 'u'];
const SHELL_LABELS = {
  shells: ['Coques (poils)', 0, 48, 1],
  furLen: ['Longueur des poils', 0, 0.5, 0.001],
  density: ['Densité des brins', 20, 900, 1],
  drift: ['Gravité / inertie', 0, 1.5, 0.01],
  wind: ['Souffle dans les poils', 0, 1.5, 0.01],
};

/**
 * Panneau de réglage : attribution des matières, animation, puis un dossier
 * par texture. Les réglages d'une texture valent pour la lettre qui la porte
 * (et pour toutes, avec ?m=…). « Copier » met la config dans le presse-papiers.
 */
// keys : les matières du logo. Les anciennes (éponge, balle de tennis,
// métal…) restent dans materials.js mais n'apparaissent plus ici.
export function createDebug({ keys, letters, tuning, shape, rebuildShape, setLetterMaterial, applyShells, assign, setTangled, replayIntro }) {
  const gui = new GUI({ title: 'Slogo — debugger' });

  // Attribution
  const attribution = gui.addFolder('Lettres');
  const choice = Object.fromEntries(letters.map((l, i) => [NAMES[i], l.key]));
  const options = Object.fromEntries(keys.map((k) => [MATERIALS[k].label, k]));
  const letterCtrls = letters.map((l, i) =>
    attribution.add(choice, NAMES[i], options).onChange((k) => setLetterMaterial(l, k)),
  );
  attribution.add({ tout: () => assign([choice.A]) }, 'tout').name('Matière du A partout');

  // Forme : reconstruit les maillages au relâchement du curseur.
  const form = gui.addFolder('Forme des lettres');
  const rebuild = () => {
    shape.corner = Math.min(shape.corner, shape.depth - 1);
    rebuildShape();
    cornerCtrl.updateDisplay();
  };
  form.add(shape, 'depth', 10, 120, 1).name('Profondeur (demi)').onFinishChange(rebuild);
  const cornerCtrl = form.add(shape, 'corner', 2, 80, 1).name('Arrondi des arêtes').onFinishChange(rebuild);
  form.add(shape, 'puff', 0, 40, 1).name('Bombé du dessus').onFinishChange(rebuild);
  form.add(shape, 'step', 4, 14, 0.5).name('Maillage (pas, plus petit = plus fin)').onFinishChange(rebuild);
  form.close();

  // Déformation libre
  const free = gui.addFolder('Déformation libre');
  free.add(tuning, 'writhe', 0, 2, 0.01).name('Amplitude');
  free.add(tuning, 'writheSpeed', 0, 4, 0.05).name('Vitesse');
  free.add(tuning, 'twist', 0, 6, 0.05).name('Torsion');
  free.add(tuning, 'wave', 0, 0.2, 0.005).name('Ondulation');
  free.close();

  // Animation
  const anim = gui.addFolder('Animation');
  anim.add(tuning, 'hold').name('Figer l’amas').onChange((v) => setTangled(v));
  anim.add({ replayIntro }, 'replayIntro').name('Rejouer l’intro');
  anim.add(tuning, 'introDelay', 0, 3, 0.05).name('Intro : délai');
  anim.add(tuning, 'introStagger', 0, 0.3, 0.005).name('Intro : décalage entre lettres');
  anim.add(tuning, 'introStiffness', 5, 300, 1).name('Intro : raideur du gonflement');
  anim.add(tuning, 'introDamping', 0.5, 40, 0.5).name('Intro : amorti (rebond)');
  anim.add(tuning, 'introFlat', 0.01, 1, 0.01).name('Intro : épaisseur de départ');
  anim.add(tuning, 'tangleStiffness', 5, 150, 1).name('Enroulement : raideur');
  anim.add(tuning, 'tangleDamping', 0.5, 25, 0.1).name('Enroulement : amorti');
  anim.add(tuning, 'untangleStiffness', 5, 150, 1).name('Dénouement : raideur');
  anim.add(tuning, 'untangleDamping', 0.5, 25, 0.1).name('Dénouement : amorti');
  anim.add(tuning, 'laneDepth', 0, 0.8, 0.01).name('Trajet : écart en profondeur');
  anim.add(tuning, 'laneStiffness', 0, 400, 1).name('Trajet : raideur de l’écart');
  anim.add(tuning, 'homeStiffness', 10, 200, 1).name('Retour : ressort vers la place du logo');
  anim.add(tuning, 'stagger', 0, 0.4, 0.005).name('Décalage entre lettres');
  anim.add(tuning, 'jiggle', 0, 0.03, 0.0005).name('Gigue');
  anim.add(tuning, 'follow', 0, 0.5, 0.01).name('Suivi du curseur');
  anim.add(tuning, 'sway', 0, 3, 0.05).name('Brassage de l’amas');
  anim.close();

  const back = gui.addFolder('Fond');
  back.add(tuning, 'glow', 0, 2, 0.01).name('Halo lumineux');
  back.add(tuning, 'shade', 0, 0.6, 0.01).name('Assombrissement du bas');
  back.add(tuning, 'shadow', 0, 1, 0.01).name('Ombres portées : intensité');
  back.add(tuning, 'ao', 0, 1, 0.01).name('Occlusion ambiante : intensité');
  back.add(tuning, 'aoRange', 0.05, 1.5, 0.01).name('Occlusion ambiante : portée');
  back.add(tuning, 'vignette', 0, 1.5, 0.01).name('Vignettage');
  back.add(tuning, 'grain', 0, 0.08, 0.001).name('Grain');
  back.add(tuning, 'autoFrame').name('Cadrage automatique');
  back.add(tuning, 'frameMargin', 0.6, 2.5, 0.05).name('Cadrage : marge autour de l\'amas');
  back.add(tuning, 'frameSpeed', 0.2, 8, 0.1).name('Cadrage : vitesse');
  back.add(tuning, 'orbitReach', 0, 2, 0.05).name('Rotation : portée autour de l\'amas');
  back.add(tuning, 'orbitGrace', 0, 2, 0.05).name('Rotation : délai avant dénouement');
  back.close();

  const phys = gui.addFolder('Physique de l’amas');
  phys.add(tuning, 'heapScale', 1, 3, 0.05).name('Taille des lettres dans l’amas');
  phys.add(tuning, 'gravity', 0, 30, 0.5).name('Gravité vers le centre');
  phys.add(tuning, 'leash', 0.2, 1.5, 0.01).name('Laisse : rayon');
  phys.add(tuning, 'leashStiffness', 0, 400, 5).name('Laisse : raideur');
  phys.add(tuning, 'leashDamping', 0, 80, 1).name('Laisse : freinage');
  phys.add(tuning, 'gather', 0, 40, 0.5).name('Rappel vers sa place');
  phys.add(tuning, 'spread', 0, 1.5, 0.01).name('Écartement des places');
  phys.add(tuning, 'orbit', 0, 1, 0.01).name('Rotation des places');
  phys.add(tuning, 'lockTime', 0.5, 10, 0.1).name('Entrelacement : durée maxi (s)');
  phys.add(tuning, 'ghostFade', 0.05, 2, 0.05).name('Libération : retour des collisions (s)');
  phys.add(tuning, 'ghostSoftness', 0, 1, 0.01).name('Libération : collisions conservées');
  phys.add(tuning, 'maxSpeed', 1, 10, 0.1).name('Vitesse maxi des lettres');
  phys.add(tuning, 'lockRatio', 0, 0.8, 0.01).name('Entrelacement : seuil');
  phys.add(tuning, 'escape', 0, 30, 0.5).name('Entrelacement : force de sortie');
  phys.add(tuning, 'churn', 0, 2, 0.01).name('Brassage (couple)');
  phys.add(tuning, 'contact', 50, 3000, 10).name('Contact : raideur');
  phys.add(tuning, 'contactPoints', 1, 40, 1).name('Contact : couples de sphères comptés');
  phys.add(tuning, 'slop', 0, 0.1, 0.001).name('Contact : chevauchement toléré');
  phys.add(tuning, 'separation', 0, 1, 0.01).name('Contact : séparation forcée');
  phys.add(tuning, 'contactDamping', 0, 60, 0.5).name('Contact : amorti');
  phys.add(tuning, 'friction', 0, 20, 0.1).name('Frottement');
  phys.add(tuning, 'linearDamping', 0, 15, 0.1).name('Amorti linéaire');
  phys.add(tuning, 'angularDamping', 0, 15, 0.1).name('Amorti angulaire');
  phys.add(tuning, 'cursorRadius', 0, 0.8, 0.01).name('Curseur : rayon');
  phys.add(tuning, 'push', 0, 300, 1).name('Curseur : poussée');
  phys.add(tuning, 'pushSpeed', 0.1, 6, 0.1).name('Curseur : vitesse de poussée entière');
  phys.add(tuning, 'drag', 0, 60, 0.5).name('Curseur : entraînement');
  phys.add(tuning, 'cursorPoints', 1, 60, 1).name('Curseur : sphères comptées');
  phys.add(tuning, 'squish', 0, 2, 0.05).name('Mollesse : bosses de contact');
  phys.add(tuning, 'dentRadius', 0.05, 0.8, 0.01).name('Mollesse : rayon des bosses');
  phys.add(tuning, 'touchRadius', 0.05, 0.8, 0.01).name('Traînée : portée du curseur');
  phys.add(tuning, 'smear', 0, 0.3, 0.005).name('Traînée : selon la vitesse du geste');
  phys.add(tuning, 'smearMax', 0, 0.4, 0.005).name('Traînée : déplacement maxi');
  phys.add(tuning, 'smearRadius', 0.1, 1.2, 0.01).name('Traînée : étendue');
  phys.add(tuning, 'smearStiffness', 20, 600, 5).name('Traînée : raideur du retour');
  phys.add(tuning, 'smearDamping', 0.5, 40, 0.5).name('Traînée : amorti (ondulation)');
  phys.add(tuning, 'grabRadius', 0.2, 2, 0.01).name('Saisie : étendue étirée');
  phys.add(tuning, 'grabMax', 0, 3, 0.05).name('Saisie : étirement maxi');
  phys.add(tuning, 'grabFollow', 50, 1500, 10).name('Saisie : suivi de la main');
  phys.add(tuning, 'grabStiffness', 20, 600, 5).name('Saisie : raideur du retour');
  phys.add(tuning, 'grabDamping', 0.5, 40, 0.5).name('Saisie : amorti (gelée)');
  phys.add(tuning, 'grabPull', 0, 200, 1).name('Saisie : entraînement de la lettre');
  phys.add(tuning, 'grabPullDamping', 0, 40, 0.5).name('Saisie : amorti de l\'entraînement');
  phys.add(tuning, 'paintStagger', 0, 0.3, 0.005).name('Repeinte : décalage entre lettres');
  phys.add(tuning, 'pop', 0, 6, 0.1).name('Repeinte : rétraction');
  phys.add(tuning, 'popStiffness', 20, 600, 5).name('Repeinte : raideur du regonflement');
  phys.add(tuning, 'popDamping', 0.5, 40, 0.5).name('Repeinte : amorti (tremblement)');
  phys.add(tuning, 'colorFade', 0, 2, 0.05).name('Couleurs : durée du fondu');
  phys.add(tuning, 'kick', 0, 5, 0.05).name('Repeinte : poussée dans l\'amas');
  phys.add(tuning, 'stretch', 0, 0.5, 0.005).name('Mollesse : étirement (vitesse)');
  phys.add(tuning, 'stretchMax', 0, 0.8, 0.01).name('Mollesse : étirement maxi');
  phys.add(tuning, 'flex', 0, 5, 0.05).name('Mollesse : flexion');
  phys.add(tuning, 'softStiffness', 10, 600, 5).name('Mollesse : raideur (gelée)');
  phys.add(tuning, 'softDamping', 0.5, 40, 0.5).name('Mollesse : amorti (gelée)');
  phys.close();

  // Une texture = un dossier
  for (const key of keys) {
    const def = MATERIALS[key];
    const folder = gui.addFolder(def.label);
    // Les matériaux de chaque lettre sont créés à la demande : on règle un
    // modèle et on recopie sur tous ceux qui existent.
    const model = def.make();
    const sync = (prop) => {
      for (const l of letters) {
        const m = l.materials[key];
        if (!m) continue;
        if (m[prop]?.isColor) m[prop].copy(model[prop]);
        else m[prop] = model[prop];
      }
      def.make = wrap(def.make, model, def.props);
    };
    for (const prop of def.props) {
      if (model[prop]?.isColor) addColor(folder, model[prop], prop, () => sync(prop));
      else folder.add(model, prop, ...PROP_RANGES[prop], 0.01).onChange(() => sync(prop));
    }
    for (const [prop, [label, min, max, step]] of Object.entries(SHELL_LABELS)) {
      if (!def.shells && prop !== 'shells') continue;
      if (def[prop] === undefined) def[prop] = 0;
      folder
        .add(def, prop, min, max, step)
        .name(label)
        .onChange(() => letters.filter((l) => l.key === key).forEach(applyShells));
    }
    for (const d of Object.values(def.uniforms)) {
      if (d.texture) continue;
      if (d.color) addColor(folder, d.value, d.label);
      else folder.add(d, 'value', d.min, d.max, d.step ?? 0.1).name(d.label);
    }
    folder.add({ copy: () => copyConfig(key, model) }, 'copy').name('Copier la config');
    folder.close();
  }

  return {
    toggle: () => gui.show(gui._hidden),
    refresh: () => letterCtrls.forEach((c, i) => c.setValue(letters[i].key)),
  };
}

/** Sélecteur de couleur en hexadécimal sRGB (THREE.Color stocke du linéaire). */
function addColor(folder, color, label, onChange) {
  const proxy = { hex: `#${color.getHexString()}` };
  folder
    .addColor(proxy, 'hex')
    .name(label)
    .onChange((v) => {
      color.set(v);
      onChange?.();
    });
}

/** Les matériaux créés plus tard (mélange) reprennent les réglages en cours. */
function wrap(make, model, props) {
  const base = make.base || make;
  const next = () => {
    const m = base();
    for (const p of props) {
      if (m[p]?.isColor) m[p].copy(model[p]);
      else m[p] = model[p];
    }
    return m;
  };
  next.base = base;
  return next;
}

function copyConfig(key, model) {
  const def = MATERIALS[key];
  const out = { props: {}, shells: {}, uniforms: {} };
  for (const p of def.props) out.props[p] = model[p]?.isColor ? `#${model[p].getHexString()}` : model[p];
  for (const p of ['shells', 'furLen', 'density', 'drift', 'wind']) if (def[p] !== undefined) out.shells[p] = def[p];
  for (const [n, d] of Object.entries(def.uniforms)) if (!d.texture) out.uniforms[n] = d.color ? `#${d.value.getHexString()}` : d.value;
  const text = JSON.stringify({ [key]: out }, null, 2);
  navigator.clipboard?.writeText(text);
  console.info(text);
}
