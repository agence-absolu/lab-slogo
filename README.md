# Slogo

Le logo Absolu (A couché + « bsolu ») en lettres gonflées et molles, une
matière par lettre, tirée parmi sept : fourrure, éponge, métal irisé, balle de
tennis, plastique souple, plastique translucide, mousse végétale. Au survol,
les lettres s'enroulent et s'entremêlent en amas ; le curseur les bouscule et
les enfonce, elles se cabossent en se touchant ; quand il s'éloigne, elles se
dénouent. Inspiré de
[Squish](https://webgpu.toys/squish/), en Three.js (WebGL 2).

Démo du lab Absolu, publiée sur **https://lab.agence-absolu.com/slogo/**.

## Développement

```bash
npm install
npm run dev       # http://localhost:5173/slogo/
npm run build     # compile dans dist/
npm run preview   # prévisualise dist/ sur le même sous-chemin
```

Le site est servi depuis un sous-répertoire du lab : `vite.config.js` déduit la
base des chemins du nom npm (`slogo`). `BASE_PATH=/ npm run build` pour une
racine de domaine.

## Réglages

- `?debug` ou touche **D** : panneau de réglage (attribution des lettres,
  ressorts de l'animation, un dossier par texture). « Copier la config » met
  les valeurs d'une texture dans le presse-papiers, à reporter dans
  `src/materials.js`.
- `?m=fur` (ou `sponge`, `tennis`, `moss`, `softPlastic`, `metal`, `plastic`) : la même
  matière sur toutes les lettres.
- **Espace** ou le bouton : redistribue les matières entre les lettres.

Texture du plastique souple : Plastic017A d'[ambientCG](https://ambientcg.com/view?id=Plastic017A)
(CC0), réduite en 1K dans `src/textures/`.

Fichiers : `src/logo.js` (tracé et maillage gonflé), `src/materials.js`
(déformation et motifs injectés dans les shaders PBR), `src/physics.js` (amas : corps rigides, contacts, curseur), `src/main.js`
(scène, fond à grille, animation, mollesse), `src/debug.js` (panneau lil-gui).

## Publication

`.github/workflows/deploy.yml` compile et envoie `dist/` par rsync sur SSH dans
`lab.agence-absolu.com/lab-projects/slogo/` à chaque push sur `main` — ou à
la demande, onglet Actions. Le hub sert ce dossier sur `/slogo/` sans
aucune configuration de son côté.

### 1. Le dépôt

```bash
gh repo create agence-absolu/lab-slogo --public --source=. --push
```

**Public, obligatoirement** : les secrets SSH sont définis au niveau de
l'organisation `agence-absolu`, et GitHub ne les partage qu'avec les dépôts
publics (limite du plan gratuit). Un dépôt privé verrait son workflow échouer
faute de secrets.

### 2. Les secrets

Rien à créer dans le dépôt : le workflow lit ceux de l'organisation
(Settings de l'organisation › Secrets and variables › Actions).

| Secret | Contenu |
| --- | --- |
| `LAB_SSH_HOST` | hôte SSH Infomaniak (`…ssh.hosting-ik.com`) |
| `LAB_SSH_USER` | compte SSH |
| `LAB_SSH_PASSWORD` | mot de passe |
| `LAB_SSH_KNOWN_HOSTS` | facultatif — sortie de `ssh-keyscan <hôte>`, pour épingler l'empreinte du serveur |

Sans le dernier, le workflow relève l'empreinte du serveur au premier contact
et la croit sur parole. Un secret de dépôt du même nom, s'il en existe un,
prime sur celui de l'organisation.

Pourquoi un mot de passe et pas une clé : chez Infomaniak, l'authentification
par clé n'est pas disponible sur un site Node.js et le port FTP est filtré.

### 3. Pousser

Premier push sur `main` : le workflow compile, envoie, et la démo apparaît sur
la page d'accueil du lab.

## Règles du hub

- le slug (`"name"` de `package.json`) est en minuscules : lettres, chiffres,
  tirets ;
- `index.html` est revalidé à chaque visite, le reste est mis en cache un an —
  les bundles portent une empreinte dans leur nom (Vite le fait) ;
- une URL sans extension qui ne correspond à aucun fichier retombe sur
  `index.html` (routage côté client).
