# Bunny Talks — Identité visuelle et système graphique

**Version :** 1.0 — 5 décembre 2026  
**Statut :** orientations de conception et consolidation documentaire définitivement acceptées par le développeur le 5 décembre 2026.

> Créer des liens, partager des moments et construire des choses ensemble.

## 0. Objet et références

Ce document est la référence des décisions graphiques acceptées pour Bunny Talks. Il définit son identité visuelle, les principes de construction de ses interfaces et la méthode d'évolution du système graphique. La réalisation et la qualification interviendront avec les parcours concernés.

Le [cahier des charges fonctionnel](project-overview.md) fixe les règles métier et le périmètre de lancement. La [référence d'expérience utilisateur](user-experience.md) décrit les parcours, la navigation et les interactions. Le [pilotage courant](../development/current-milestone.md) décrit l'état des réalisations et qualifications. Les conventions d'architecture et de collaboration restent celles de l'[ADR-005](../architecture/decisions/005-monorepo-organization.md), d'[AGENTS.md](../../AGENTS.md) et de [ChatGPT.md](../../ChatGPT.md). La [feuille de route](roadmap.md) fixe l'ordre de réalisation des parcours qui font évoluer le design system.

La décision du thème général signature unique remplace l'exigence antérieure de plusieurs thèmes généraux prédéfinis dès la V1. La personnalisation des relations et des contenus reste prévue au § 2.2. Les autres décisions métier et les conditions de sécurité, de conservation et de publication restent applicables.

## 1. Identité visuelle

### 1.1. Personnalité et positionnement

Bunny Talks est un espace pour créer et entretenir des relations à deux, amicales ou amoureuses. Son identité doit exprimer la chaleur, la confiance, la proximité et le plaisir de correspondre et de partager, sans assimiler le produit à une application de dating, à un réseau social de popularité ou à un jeu pour enfants.

L'ambiance équilibre trois orientations : le cocon intime, la modernité colorée et le raffinement. Elle est attachante, élégante, adulte et suffisamment colorée, sans surcharge visuelle ni minimalisme froid. La dominante associe plusieurs nuances de bleu ; des couleurs complémentaires harmonieuses apportent de la chaleur et différencient certains univers. Des surfaces teintées et des compositions soignées évitent une interface excessivement blanche ou générique. Les formes sont modérément arrondies.

L'identité doit devenir reconnaissable au-delà du nom et du logo de l'application, par la cohérence des couleurs, formes, compositions, typographies, icônes, illustrations et détails graphiques. Cette reconnaissance est un objectif de conception à confronter aux écrans réels, pas une garantie déjà démontrée.

### 1.2. Univers du lapin

Le lapin associe douceur, formes arrondies, expressivité et dessin élégant. Une même identité originale relie trois usages complémentaires :

- Un symbole de marque, notamment une tête de lapin épurée et reconnaissable pour le logo et l'icône de l'application.
- Une mascotte illustrée, plus expressive, adaptée aux moments importants, à la bienvenue, à la création d'une relation et à certains états vides.
- Des détails identitaires discrets dans les motifs, illustrations, papiers à lettres ou autres ressources créatives.

Les illustrations originales peuvent mêler aplats, légères textures et relief subtil. Le traitement conserve une cohérence de proportions, d'expression et de style entre les déclinaisons. La mascotte reste discrète au quotidien et ne constitue pas un assistant interactif. Les écrans sensibles privilégient la précision et la sobriété.

Le logo définitif, ses déclinaisons, les illustrations et le langage iconographique seront élaborés et validés progressivement. Les explorations graphiques antérieures donnent une direction d'ambiance ; elles ne constituent pas des maquettes contractuelles ni des ressources définitives.

### 1.3. Richesse graphique selon les usages

Les destinations partagent le même langage graphique, mais leur richesse visuelle s'adapte à leur fonction.

| Famille                              | Intention graphique                                                  |
| ------------------------------------ | -------------------------------------------------------------------- |
| Bienvenue et premières expériences   | Accueillantes, illustrées, identitaires                              |
| Accueil                              | Vivant, personnel, coloré sans masquer les échanges                  |
| Chat                                 | Compact, confortable, rapide et reposant pour un usage prolongé      |
| Lettres                              | Intimes, élégantes, éditoriales, valorisant la lecture et l'écriture |
| Petits mots                          | Spontanés, tendres, créatifs et personnalisables                     |
| Découvrir                            | Ouvert, curieux, humain, sans codes visuels du dating compulsif      |
| Espaces                              | Chaleureux, personnels, valorisant l'identité de la relation         |
| Souvenirs et autres modules          | Visuels ou fonctionnels selon leur usage, cohérents avec l'espace    |
| Profil et paramètres                 | Clairs, structurés et efficaces                                      |
| Sécurité, récupération et modération | Sobres, rassurants, factuels et sans ambiguïté                       |

Le contenu et les relations restent au centre. Les illustrations ne doivent pas repousser systématiquement les actions essentielles hors de la zone visible.

## 2. Apparence et personnalisation

### 2.1. Un thème général signature

La V1 repose sur un seul thème général Bunny Talks, particulièrement travaillé et illustré. La création d'une identité forte prime sur la multiplication de variantes chromatiques génériques. L'introduction d'autres thèmes généraux reste une évolution possible après la V1, sans infrastructure anticipée.

Le thème signature propose une déclinaison claire et une déclinaison sombre de qualité équivalente, avec choix manuel ou suivi du système. Le mode sombre est une adaptation artistique, non une inversion automatique du mode clair : les surfaces, contrastes, accents, illustrations et éclairages sont ajustés lorsque nécessaire. Les deux modes conservent la même identité de marque.

Le mode d'apparence initial suit le système. Chaque installation conserve le choix localement, sans synchronisation serveur. L'apparence correspondante s'applique dès le lancement, avant l'authentification.

La configuration graphique reste organisée de façon à permettre l'évolution des nuances, des associations de couleurs et l'ajout ultérieur de configurations compatibles sans modification individuelle des composants qui respectent leur contrat.

### 2.2. Personnalisation des relations et des contenus

Distinguer trois périmètres : l'apparence générale personnelle, l'apparence commune d'une relation et le style des contenus. La décision de privilégier un seul thème général ne supprime ni les ambiances et couvertures des espaces partagés, ni les fonds personnels du Chat, ni les papiers à lettres et possibilités créatives des Petits mots validés dans les références produit et UX.

| Contexte                                     | Apparence de référence                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Navigation principale, Accueil et paramètres | Thème général personnel                                                             |
| Liste des espaces                            | Thème général, enrichi d'accents propres aux relations                              |
| Intérieur d'un espace                        | Ambiance commune, sans remplacement de l'identité générale de la navigation         |
| Chat                                         | Fond personnel ou reprise de l'ambiance commune, selon la préférence applicable     |
| Lettre                                       | Présentation choisie par son auteur, avec adaptations de lecture accessibles        |
| Petit mot                                    | Composition originale de son auteur, avec adaptations nécessaires à l'accessibilité |
| États fonctionnels et sécurité               | Signification et lisibilité préservées, indépendamment de la personnalisation       |

Les préférences individuelles de lisibilité, de mouvement et d'accessibilité priment sur les choix décoratifs. Les règles de droits, de synchronisation et de modification des préférences restent définies dans les références métier et UX. Le design system applique une configuration résolue ; il ne possède ni les préférences persistées ni les règles de collaboration.

Ne pas anticiper un éditeur général de thèmes ou une personnalisation libre de toutes les propriétés de l'interface.

## 3. Architecture du design system

### 3.1. Trois responsabilités

Le design system mobile est le package privé `@bunny-talks/bunny-ui`, sous `packages/bunny-ui/`. Il privilégie des noms anglais simples et concrets, une arborescence peu profonde, la cohésion des fichiers, la réutilisation et la facilité de maintenance.

Trois grands ensembles sont retenus :

| Ensemble    | Responsabilité                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| `styles`    | Configuration graphique : couleurs, typographie, espacements, dimensions, formes, effets et animations   |
| `interface` | Éléments d'interface transversaux réutilisables, leurs variantes, états et comportements de présentation |
| `assets`    | Ressources graphiques communes : logo, mascotte, icônes, illustrations et fichiers de polices            |

Organisation indicative à terme :

```text
packages/bunny-ui/src/
├── styles/
│   ├── colors.ts
│   ├── typography.ts
│   ├── spacing.ts
│   ├── sizes.ts
│   ├── shapes.ts
│   ├── effects.ts
│   └── animations.ts
├── interface/
│   ├── buttons/
│   ├── inputs/
│   ├── display/
│   ├── layout/
│   ├── navigation/
│   └── feedback/
└── assets/
    ├── logo/
    ├── mascot/
    ├── icons/
    ├── illustrations/
    └── fonts/
```

Créer les ensembles et subdivisions au premier besoin réel. Le package possède les composants, styles et ressources communs. L’application mobile possède la configuration native, la localisation applicative et les préférences persistées.

### 3.2. Conventions de découpage et de nommage

Regrouper dans un même fichier les définitions qui relèvent d'une responsabilité cohérente. Un dossier rassemble plusieurs éléments lorsque leur regroupement améliore la navigation. Ne pas créer de sous-dossier pour une responsabilité qui tient clairement dans un seul fichier, ni séparer les fichiers de quelques lignes pour respecter une classification formelle.

Un composant regroupe ses variantes, états, propriétés typées et styles spécifiques lorsque leur cohésion et leur lisibilité le permettent. Un bouton principal et un bouton secondaire sont, par exemple, des variantes d'un même bouton plutôt que des implémentations indépendantes. Ne pas créer systématiquement des fichiers `.types.ts`, `.styles.ts`, `.constants.ts` ou des barrels par composant.

Une subdivision doit apporter un bénéfice réel de responsabilité, compréhension, réutilisation ou maintenance. Aucune limite arbitraire de lignes ni classification Atomic Design rigide ne justifie seule un découpage. À l'inverse, ne pas maintenir artificiellement un fichier unique lorsque ses responsabilités divergent réellement.

### 3.3. Frontières et réutilisation

Le design system fournit des capacités graphiques et des éléments d'interface indépendants du métier. Il ne dépend pas des domaines fonctionnels, de la navigation métier, de l'authentification, de la cryptographie, de la persistance ou des services réseau. Les dépendances vont des domaines et de la composition applicative vers les éléments graphiques communs, et non l'inverse.

Les composants d’interface génériques relèvent de `packages/bunny-ui/src/interface/`. Le mobile les consomme par l’export public du package. Les éléments métier restent dans leurs domaines, par exemple l’enveloppe de Lettre ou la bulle de Chat. L’apparence et les interactions génériques d’une barre commune peuvent relever du design system. L’application possède ses destinations et leur orchestration.

Les styles externes des composants Bunny UI servent principalement à leur placement dans l’écran. Les apparences fonctionnelles récurrentes, notamment les variantes, couleurs et états interactifs, relèvent des composants et des styles du design system.

Mutualiser les comportements et sémantiques réellement communs, pas la seule ressemblance visuelle. Privilégier des composants simples, composables, aux propriétés explicites, sans abstractions préventives.

## 4. Configuration graphique et ressources

### 4.1. Couleurs centralisées

Un fichier `styles/colors.ts` unique regroupe initialement les couleurs de l'interface générale, sans séparation par couleur, nuance ou thème. Il distingue logiquement :

- Les valeurs chromatiques disponibles et leurs nuances.
- Les rôles sémantiques utilisés dans l'interface (fond, surface, texte, action principale, bordure, sélection, avertissement, etc.).
- Les configurations chromatiques claire et sombre et, si nécessaire, les futures configurations compatibles.

Les composants et écrans consomment les couleurs selon leur rôle, et non des valeurs chromatiques codées en dur, des noms de nuances ou des conditions liées au nom du thème actif. Les associations sémantiques sont définies dans la configuration : plusieurs rôles peuvent utiliser la même nuance sans être confondus. La couleur d'une bulle de Chat et celle d'un bouton principal doivent pouvoir évoluer indépendamment si leurs usages le nécessitent.

Les configurations sont strictement typées en TypeScript, avec un contrat cohérent entre modes. Modifier une nuance, réassocier un rôle ou ajouter une configuration respectant ce contrat ne doit pas nécessiter de modifier chaque composant. Les contrastes sont vérifiés pour les associations réellement utilisées.

Le thème signature décline le cocon de jour et le cocon de nuit. Les familles de référence sont le bleu pour l’Accueil et le Chat, le pêche pour les Lettres, le rose pour les Petits mots, la sauge pour Découvrir et la lavande pour les Espaces. Les nuances privées sont numérotées par clarté décroissante. Le fond, les surfaces, les textes et la sélection ont leurs propres rôles. Les valeurs de référence et leurs associations sont maintenues dans [`colors.ts`](../../packages/bunny-ui/src/styles/colors.ts). La sélection conserve un état accessible et un traitement visuel distinct de la seule séparation décorative.

Les couleurs intrinsèques des illustrations, photos, médias et créations des utilisateurs ne sont pas artificiellement converties en variables de l'interface générale. Les ressources et compositions adaptables utilisent les configurations communes lorsque pertinent.

### 4.2. Autres propriétés graphiques

Appliquer la même centralisation aux propriétés récurrentes : familles, tailles et graisses typographiques, interlignes, espacements, dimensions communes, rayons, bordures, ombres, opacités, dégradés, tailles d'icônes et paramètres d'animation.

Regrouper les définitions par nature de propriété, selon les responsabilités indiquées en § 3.1. Conserver près de chaque élément les détails propres à son rendu et à sa disposition. Ne pas transformer chaque valeur locale en variable globale ni construire un fichier de configuration universel décrivant le moindre écran.

Les espacements de `xs` à `xxl` valent 4, 8, 12, 16, 24 et 32. Les arrondis de `sm` à `xl` valent 8, 12, 18 et 24. Le contexte React de Bunny UI distribue l’une des deux configurations stables selon le mode effectif fourni par le mobile. Les composants conservent leurs styles statiques dans `StyleSheet` et appliquent les rôles dynamiques sur les seules propriétés concernées. Les effets et dimensions spécialisées suivent les besoins des écrans.

### 4.3. Ressources graphiques

Conserver des sources graphiques originales et réutilisables, ainsi que les informations nécessaires à leur maintenance et à leurs droits d'utilisation. Privilégier une source vectorielle pour le logo et des icônes cohérentes. Le choix du format des illustrations dépend de leur complexité, du rendu, du poids, du coût de décodage, de la mémoire et de leur fréquence d'utilisation. Ne pas imposer le SVG aux illustrations complexes si un format matriciel optimisé est plus approprié.

La variante B est la référence de marque. L’icône isole sa tête, tandis que le logo horizontal montre aussi les pattes. Les PNG d’origine proviennent de `bunny-talks-ressources.zip`, dans le dossier `ressources` du développeur. La tête est détourée à partir de `icone-proposition-b.png` en préservant les pixels clairs à l’intérieur du contour. L’application possède les PNG natifs dans `apps/mobile/assets/brand/`. Le carré opaque et le premier plan adaptatif mesurent 1024 × 1024 px. Le fond de l’icône reprend `#B4CEF6` de la palette existante, et le système applique ses masques.

Les deux symboles du splash utilisent un même masque de 512 × 512 px issu de `symbole-jour.png`. Les couleurs `#42699A` et `#AAC6EB` sont composées sur les fonds Cocon `#EDF3FA` et `#182231`. Le splash suit l’apparence système au lancement et le premier écran React applique la préférence enregistrée. [Démarrage natif](../development/mobile-architecture.md#démarrage-natif-du-produit-standard)

Les deux PNG transparents du logo horizontal proviennent de `logo-proposition-b.png`, dans la même archive d’origine. Bunny UI les conserve dans [`src/assets/brand/`](../../packages/bunny-ui/src/assets/brand/) avec le même cadrage de 704 × 243 px et le même masque de transparence. En mode sombre, seul le lettrage prend la couleur de texte Cocon `#EAEFF6`.

Les deux PNG `wordmark-stacked` de la bienvenue reprennent le lapin et ses pattes au-dessus du lettrage du logo horizontal B. Ils mesurent 480 × 439 px et partagent le même masque de transparence. Le lettrage est conservé pixel pour pixel pour chaque thème et les traits jaunes de la maquette sont omis. Le logo porte le libellé de titre accessible « Bunny Talks ».

L’illustration de bienvenue reprend les deux WebP de `bienvenue et onboarding.zip` sous [`src/assets/welcome/`](../../packages/bunny-ui/src/assets/welcome/). Les fichiers d’origine mesurent 941 × 1671 px en jour et 941 × 1670 px en nuit. Le thème effectif détermine l’illustration et le logo. La composition préserve les proportions de l’image, laisse l’accroche grandir dans le ciel et raccorde l’illustration aux fonds Cocon par les dégradés natifs de React Native. En fenêtre compacte, l’illustration peut se réduire et la zone visible du bureau se raccourcir pour libérer la place des actions. Le défilement prend le relais quand le contenu dépasse la hauteur disponible. [Propriété `backgroundImage` de React Native 0.88](https://reactnative.dev/docs/0.88/view-style-props#backgroundimage)

Nunito donne leur identité aux titres, actions et libellés courts. Nunito Sans sert aux textes courants, descriptions, messages et métadonnées. Les styles réutilisables et partagés entre les deux apparences sont définis dans [`typography.ts`](../../packages/bunny-ui/src/styles/typography.ts). Les textes conservent l’agrandissement natif. Les polices créatives des Lettres et Petits mots restent distinctes.

Bunny UI possède quatre fichiers TTF statiques et leurs licences SIL OFL 1.1 originales sous [`src/assets/fonts/`](../../packages/bunny-ui/src/assets/fonts/). Les fichiers sont repris tels quels des distributions officielles.

| Fichier                   | Version | Taille en octets | Distribution                                                                                                                                 |
| ------------------------- | ------- | ---------------: | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `Nunito-SemiBold.ttf`     | 3.601   |          154 524 | [Google Fonts, révision `57661967`](https://github.com/google/fonts/tree/57661967c8617c151bfbb804945cf64b21d5dad6/ofl/nunito)                |
| `Nunito-Bold.ttf`         | 3.601   |          154 140 | [Google Fonts, révision `57661967`](https://github.com/google/fonts/tree/57661967c8617c151bfbb804945cf64b21d5dad6/ofl/nunito)                |
| `NunitoSans-Regular.ttf`  | 3.101   |          141 600 | [Projet Nunito Sans, révision `058bd7a2`](https://github.com/googlefonts/NunitoSans/tree/058bd7a2f33d6ad5ef1df985b3db403622016a8c/fonts/ttf) |
| `NunitoSans-SemiBold.ttf` | 3.101   |          142 424 | [Projet Nunito Sans, révision `058bd7a2`](https://github.com/googlefonts/NunitoSans/tree/058bd7a2f33d6ad5ef1df985b3db403622016a8c/fonts/ttf) |

Les quatre variantes totalisent 592 688 octets bruts. Les fichiers variables officiels comparés totalisent 848 172 octets à la [révision Google Fonts `8b0a1d0f`](https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl). Les deux ensembles couvrent les accents et ligatures français et la ponctuation courante vérifiés. L’espace fine insécable et les emojis s’appuient sur le repli de la plateforme. Le mobile configure l’intégration native avec une entrée par variante statique. Bunny UI possède les fichiers et utilise les noms PostScript et les graisses intrinsèques dans les styles. [Intégration des polices dans le produit](../development/mobile-architecture.md#typographie-du-produit-standard)

#### 4.3.1. Icônes fonctionnelles statiques

Utiliser sur mobile des PNG monochromes transparents pré-rastérisés depuis un catalogue vectoriel cohérent. La roue dentée utilise `settings` de Lucide 1.93.0, sur une grille de 24 px avec un trait de 2 px. Importer les seules icônes utilisées. Le SVG d’origine et la licence de la même révision sont conservés avec les PNG sous [`src/assets/icons/lucide/`](../../packages/bunny-ui/src/assets/icons/lucide/). Inclure effectivement dans les distributions les notices applicables de ce fichier, avec la licence ISC de Lucide et les mentions MIT pour les icônes dérivées de Feather identifiées par le catalogue. Vérifier leur présence dans les candidats avant publication. [`settings.svg` à la révision `be85796`](https://github.com/lucide-icons/lucide/blob/be85796d945d8cdbda1a65a811d5ed3fb1dc423f/icons/settings.svg) · [Licence de la même révision](https://github.com/lucide-icons/lucide/blob/be85796d945d8cdbda1a65a811d5ed3fb1dc423f/LICENSE)

Pour la dimension graphique de 24 dp, produire 24, 48 et 72 px sous les noms de base, `@2x` et `@3x`. Envisager `@4x` à 96 px si la netteté sur cette densité le justifie. Les PNG sont référencés par un chemin statique dans Bunny UI. `Image` et `tintColor` appliquent les couleurs du thème à une même ressource par densité. [Images statiques](https://reactnative.dev/docs/0.88/images#static-image-resources) · [Teinte native](https://reactnative.dev/docs/0.88/image-style-props#tintcolor)

La génération est une opération explicite réservée aux changements d’icônes, indépendante de Metro, de la CI, des builds et de l’exécution mobile. Les PNG de `settings` sont déjà disponibles. Ils ont été produits avec `rsvg-convert` 2.61.3, paquet Ubuntu 26.04 `librsvg2-bin` `2.61.3+dfsg-3ubuntu0.1`, extrait temporairement sans installation permanente dans WSL. Pour régénérer depuis le dossier du catalogue, utiliser les commandes suivantes. [Manuel de `rsvg-convert`](https://manpages.debian.org/bookworm/librsvg2-bin/rsvg-convert.1.en.html)

```bash
rsvg-convert --width 24 --height 24 --output settings.png settings.svg
rsvg-convert --width 48 --height 48 --output settings@2x.png settings.svg
rsvg-convert --width 72 --height 72 --output settings@3x.png settings.svg
```

Les icônes du carrousel `arrow-right`, `chevron-left`, `compass`, `layers` et `mail`, et celles des formulaires `check`, `eye` et `eye-off` suivent la même recette et la même révision Lucide. La notice amont conservée couvre aussi les icônes dérivées de Feather.

Le PNG préserve un rendu défini aux tailles prévues et utilise le décodage d’images existant. Il ajoute un fichier par densité et peut perdre en netteté lorsqu’on agrandit la plus grande variante. Un SVG reste net à toute taille et peut être réutilisé directement sur le Web. Son rendu mobile demanderait une prise en charge vectorielle à l’exécution. Une police d’icônes mutualise les glyphes dans un fichier et suit le rendu typographique de chaque plateforme. Elle ajoute la gestion de la police chargée, des correspondances entre noms et glyphes et de leur alignement. La conservation des SVG permet de réévaluer le rendu Web sans changer les usages de `Icon`. Les effets sur le poids livré, la mémoire et l’autonomie restent à mesurer si l’usage le justifie.

`Icon` dessine une icône du catalogue avec un rôle de couleur du thème. Il est décoratif par défaut et peut porter un libellé lorsqu’il véhicule seul une information. `IconButton` compose `Icon` avec un `Pressable` de 48 × 48 dp minimum. Il porte le libellé de l’action, le rôle bouton, le retour d’appui et l’état désactivé visuel et accessible selon les conventions de `Button`. La navigation reste à la charge de l’écran.

## 5. Mobile First et plateformes

Bunny Talks est avant tout une application mobile, conçue et optimisée pour Android et iOS, avec parité fonctionnelle et mutualisation maximale raisonnable des composants, comportements, ressources et tests. Les particularités natives utiles sont respectées. L'adaptation aux grands écrans et tablettes est progressive.

Une version Web destinée aux utilisateurs reste une évolution future, après la V1. Sa perspective ne doit entraîner aucun compromis sur la qualité, la fluidité, l'autonomie, la sécurité, l'accessibilité ou la simplicité de l'application mobile. L'administration Web reste un besoin distinct défini dans le cahier des charges.

Favoriser la portabilité naturelle des configurations graphiques pures, ressources originales et conventions visuelles lorsqu'elle n'entraîne pas de coût significatif. Les définitions intrinsèquement indépendantes d'un moteur de rendu ne doivent pas acquérir de dépendance inutile à React Native ou à une application. En revanche, les éléments d'interface peuvent exploiter pleinement React Native et les capacités natives d'Android et d'iOS.

Ne pas imposer de bibliothèque universelle de composants, React Native Web, d'adaptateur multiplateforme ou de package anticipé pour le seul bénéfice d'une hypothétique version Web. Les possibilités de partage du rendu seront évaluées lorsque le besoin Web deviendra concret. Une solution native pertinente ne sera pas écartée pour son absence de compatibilité Web ; l'indépendance des formats durables reste une exigence distincte de conservation et de maintenance.

## 6. Ergonomie et accessibilité

### 6.1. Ergonomie mobile

Concevoir les interfaces pour un usage quotidien intensif, notamment à une main et sur de petits téléphones. Les actions fréquentes doivent rester facilement accessibles. Privilégier une densité maîtrisée, une navigation stable, un défilement fluide, des menus contextuels compacts et des confirmations proportionnées aux conséquences.

Les composants s'adaptent au contenu et à la taille disponible plutôt que de dépendre de hauteurs rigides. Respecter les zones système, les marges utiles, le clavier et la continuité de rédaction. Éviter les actions essentielles masquées, les sauts d'affichage inutiles et les défilements imposés par un encombrement décoratif excessif. Les gestes et appuis longs peuvent faciliter les interactions, avec une alternative accessible pour les actions essentielles.

La navigation, les états et les actions métier suivent la référence UX. Les chargements restent discrets et ne bloquent pas les fonctions encore disponibles. L'interface ne confond jamais un état partiel, une erreur de lecture ou un résultat incertain avec une absence vérifiée ou une réussite établie.

#### 6.1.1. Mise en page responsive

- Partir d’une disposition Flexbox qui suit la largeur et la hauteur disponibles. Employer `spacing.lg` (16 dp) comme marge de page usuelle, et les espacements Bunny UI pour les groupes et actions. Quand une limite de largeur améliore la lecture ou la saisie, centrer le bloc avec une largeur flexible et un maximum adapté à son rôle. Mutualiser ce maximum quand plusieurs écrans attestent le même besoin.
- Garder les textes et les commandes dans le flux. Prévoir des zones d’appui de référence d’au moins 48 × 48 dp, comme pour les réglages et la fermeture du bandeau. Les boutons s’agrandissent au besoin. Placer les actions à la suite du contenu par défaut. En espace réduit, adapter d’abord les illustrations et les espaces flexibles. Le défilement natif garde le texte et les actions accessibles à la taille choisie par l’utilisateur, y compris avec le clavier ouvert sur les écrans de saisie.
- Le layout mobile applique la zone sûre au conteneur racine. Ses écrans s’appuient sur cet espace utile, y compris si un bandeau réduit la hauteur disponible. Mesurer un conteneur ou un texte seulement lorsque cette dimension influence réellement le cadrage. Les adaptations suivent l’espace et le contenu. Les dimensions d’illustration respectent le rapport de la source.
- Bunny UI porte déjà les espacements, les rayons, la typographie et les rôles de couleur. Y intégrer progressivement les marges, largeurs maximales, dimensions minimales ou dispositions d’actions qui se confirment au fil du carrousel, de l’inscription et des autres usages. Le plafond de largeur de la bienvenue, la place du ciel, le cadrage du bureau et le chevauchement de ses boutons relèvent de cette composition.

`touchTargetSize` définit la référence commune de 48 dp. Elle s’applique aux boutons, aux radios de préférences, à l’icône des préférences et à la fermeture du bandeau. La bienvenue s’en sert aussi pour calculer la hauteur minimale réservée aux actions. Le composant `Button` porte les variantes principale, secondaire, neutre et textuelle. La variante textuelle sert aux actions discrètes comme Passer et utilise un fond au moment de l’appui. Les variantes partagent le même rôle accessible, le retour d’appui et un état désactivé identifiable qui conserve un libellé lisible et les dimensions de la variante active. Les sélecteurs de préférences conservent leur rôle radio et leur état coché.

Les formulaires de connexion et d’inscription 4/7 réutilisent les dimensions et la typographie de `Button`. La référence tactile de 48 dp s’applique également aux champs et aux cases à cocher.

`Screen` sert aux écrans standards à contenu limité. Il prend `children`, une largeur maximale facultative et l’option `fillViewport`. Une `ScrollView` de hauteur bornée par la racine héberge une colonne centrée de largeur flexible, avec les marges usuelles. `fillViewport` permet à la colonne d’occuper au moins la hauteur disponible. Ses éléments flexibles peuvent prendre la place restante. Le contenu défile quand il déborde. L’espacement des groupes reste à la composition. Les formulaires peuvent transmettre la référence de défilement et les options natives de clavier de la `ScrollView`. Les préférences utilisent `Screen` et la bienvenue garde sa composition illustrée. Les écrans à liste virtualisée utilisent directement leur liste comme conteneur de défilement. La zone sûre relève de la racine. [Défilement natif](https://reactnative.dev/docs/0.88/scrollview)

Les trois slides utilisent une seule composition dans `Screen`. Les six WebP du dossier `Onboarding/mobile/` de l’archive `bienvenue et onboarding.zip` sont repris à l’identique dans Bunny UI. L’illustration occupe l’espace flexible à concurrence de la hauteur utile à son rapport 3:4 et s’affiche dans un cadre aux quatre coins arrondis. Le médaillon décoratif est centré sur le bord inférieur de l’illustration. Ses fonds vert sauge, rose pastel et lavande suivent le thème effectif. Le titre centré, le texte et l’action se succèdent sous le médaillon sur le fond Cocon. La hauteur minimale de l’illustration préserve la scène avec le texte agrandi et le défilement prend le relais quand le contenu déborde. Seule l’image du thème et de l’étape courants est affichée.

Les compositions illustrées peuvent centrer `ScreenHeading`. Une icône de fin dans `Button` reste décorative et prend le même rôle de couleur que le libellé, y compris à l’état désactivé.

`ProgressIndicator` affiche une barre continue au rapport `current / total` et la fraction visible. Il accepte des entiers sûrs avec `total ≥ 1` et `0 ≤ current ≤ total`. Zéro donne une barre vide et le total une barre pleine. Une valeur hors contrat omet l’indicateur. L’écran fournit le libellé accessible localisé. Le mobile centralise le total et l’ordre des trois premières étapes. La route porte l’étape courante et la pile gère les retours, avec la bienvenue comme ancre lors d’une ouverture directe. Chaque changement d’étape repart en haut du contenu. `Passer` et `Créer mon compte` ouvrent l’inscription 4/7. Le carrousel et l’inscription partagent l’en-tête de progression. [Progression du parcours](user-experience.md#2-parcours-1--première-ouverture-et-inscription)

Les formulaires standards gardent les champs, les aides et les actions dans la même colonne défilante. La connexion et l’inscription partagent une composition illustrée à largeur bornée. Les quatre WebP de connexion et d’inscription de l’archive `bunny-talks-assets.zip` sont repris à l’identique dans Bunny UI. L’illustration occupe toute la largeur utile entre les marges de `Screen` et garde les proportions de la source. Un fondu natif limité à sa périphérie prolonge le fond Cocon. L’image, le titre et les champs restent dans le flux vertical. Une seule variante est affichée par écran. Le défilement garde le contenu accessible sur les petits écrans et avec le texte système agrandi.

Sur Android, `KeyboardAvoidingView` dégage la zone de défilement. À l’ouverture du clavier, l’événement natif permet aussi de remettre le champ actif dans la partie visible après le déplacement initial du focus. La mesure de la position réelle du conteneur tient compte de la zone sûre et d’un éventuel bandeau. Sur iOS, la `ScrollView` ajuste automatiquement ses marges clavier. La racine continue de gérer les zones sûres et chaque formulaire règle l’ordre du focus.

`TextField` affiche un libellé de 16 sp SemiBold, une bordure chaude de la palette et des coins `radii.lg`. Il conserve ses états de focus, d’erreur et de saisie désactivée. Les callbacks natifs de focus peuvent accompagner le retour visuel du champ. `FormLink` conserve le rôle lien, l’état désactivé et la cible de 48 dp, avec le fond d’appui des actions textuelles. `Checkbox` expose son état coché et laisse les liens adjacents indépendants.

`PasswordField` compose le même champ avec une commande accessible de visibilité. Le mot de passe est remasqué à la perte de focus ou lorsque l’application quitte le premier plan. La connexion marque l’e-mail comme identifiant de compte pour l’autoremplissage et garde le clavier e-mail. Le type d’autoremplissage distingue le mot de passe existant du nouveau. À l’inscription, le compteur de critères décrit la composition. Un conseil distinct invite à choisir une phrase de passe longue et unique. L’estimation de la résistance effective et la vérification des fuites constituent des responsabilités distinctes. [Convention d’autoremplissage](https://developer.apple.com/documentation/security/enabling-password-autofill-on-a-text-input-view)

Le champ de date conserve le curseur et la sélection natifs pendant l’édition. À la fin de la saisie, une date complète au format reconnu est affichée avec des barres obliques. Les validations de date civile et d’âge relèvent du formulaire d’inscription. Les brouillons vivent dans les composants des routes d’accès et sont libérés au démontage de la route. Le retour sur la route démarre un nouveau brouillon, avec le mot de passe masqué. Les liens réciproques Connexion et Inscription 4/7 remplacent la route courante avec `router.replace`. Le retour rejoint ainsi l’écran d’origine, que l’utilisateur soit arrivé par la bienvenue ou le carrousel. L’arrière-plan masque le mot de passe et garde le brouillon de l’écran en cours. Les chaînes de saisie restent soumises au cycle de vie normal de la mémoire JavaScript et native. [Navigation Expo Router](https://docs.expo.dev/router/basics/navigation/#native-navigation-basics-with-userouter)

### 6.2. Accessibilité intégrée

Les composants communs intègrent dès leur création les besoins d'accessibilité :

- Hiérarchie typographique lisible, prise en compte des tailles de texte système et du réglage complémentaire prévu par l'UX ; adaptations de disposition lorsque le texte grandit.
- Contrastes de niveau AA des WCAG comme référence de contraste, complétés par les exigences adaptées aux interfaces mobiles ; vérification en clair et sombre, y compris pour les états et surfaces teintées.
- Zones tactiles confortables, y compris pour les petites icônes ; libellés, rôles, états et ordre de navigation appropriés à VoiceOver et TalkBack.
- Alternatives accessibles aux gestes essentiels ; aucune information essentielle transmise uniquement par couleur, mouvement, son ou vibration.
- Respect de la réduction des mouvements et des préférences individuelles de lecture, y compris pour les contenus et espaces personnalisés.

Les illustrations décoratives ne perturbent ni la lecture ni la navigation assistée. Les critères mesurables, tailles tactiles, associations de couleurs et comportements précis sont définis et vérifiés au moment de la réalisation. L'accessibilité ne constitue pas une phase de correction différée.

## 7. Animations et retours haptiques

### 7.1. Mouvement

Distinguer les transitions fonctionnelles, qui aident à comprendre les interactions, et les animations identitaires, qui accompagnent des moments particuliers. Les premières sont courtes, naturelles et cohérentes. Les secondes peuvent notamment accompagner l'ouverture d'une Lettre, la découverte d'un Petit mot, la création d'une relation ou la conservation d'un souvenir.

Le mouvement sert la compréhension ou l'émotion, sans attendre artificiellement avant de rendre un contenu accessible. Les animations non essentielles sont désactivables et respectent les préférences système de réduction du mouvement ; une présentation statique reste utilisable.

Éviter les arrière-plans, particules, dégradés et autres effets décoratifs animés en permanence, les parallaxes systématiques et les animations répétées sans bénéfice. Une animation de chargement utile ou une illustration ponctuellement animée reste possible, avec un coût maîtrisé et sans activité inutile hors de l'écran.

### 7.2. Retours haptiques

Réserver les retours haptiques discrets aux interactions où ils améliorent la compréhension ou le sentiment de qualité : réorganisation, certaines réactions, confirmation d'un envoi ou création d'un espace, par exemple. Ne pas ajouter de vibration systématique à la navigation, aux boutons ordinaires ou à la saisie de texte.

Une confirmation de réussite correspond à un état réellement établi, selon les règles de transmission et de persistance applicables ; elle ne découle pas du seul appui sur une action. Les retours haptiques sont désactivables et respectent autant que possible les préférences du système. Les usages précis et leur intensité seront validés sur les appareils concernés.

## 8. Fluidité, autonomie et coût graphique

La richesse visuelle provient principalement de la composition, des couleurs, des formes et des illustrations, plutôt que d'effets techniques coûteux. Privilégier les dégradés statiques, surfaces colorées, ressources optimisées et réutilisables, styles stables et animations ponctuelles.

Limiter les flous dynamiques, superpositions, ombres complexes, images surdimensionnées, décodages, recalculs, allocations et rendus inutiles. Charger les ressources et médias selon les besoins réels ; ne pas activer les ressources d'un écran ou d'une configuration inutilisée sans justification. Les listes longues bénéficient d'une stratégie de rendu adaptée. Un effet plus coûteux peut être retenu si son bénéfice est réel et son coût acceptable après vérification.

Éviter les dépendances graphiques lourdes et les surcouches sans bénéfice démontré. Examiner dès la conception la fluidité, la consommation de batterie, la mémoire, les ressources réseau et le comportement sur les appareils modestes. Proportionner les optimisations aux coûts observés et préserver les garanties de sécurité et de durabilité. Préserver la simplicité des composants et maîtriser la durée de vie des ressources.

La qualification progressive doit couvrir des usages représentatifs dans la navigation quotidienne, les longues conversations, la rédaction, les médias, les changements d'apparence et les écrans riches disponibles. Distinguer les estimations de conception, les observations sur émulateur et les mesures comparables en conditions représentatives. Vérifier la réactivité, la stabilité, la mémoire, le réseau et les coûts énergétiques selon le risque, notamment sur des appareils physiques modestes. Adapter l’effort de mesure au besoin du lot.

## 9. Réalisation progressive et validation

### 9.1. Construire le système avec les écrans réels

Poser d’abord l’architecture frontend et la navigation, puis les wireframes qui structurent les parcours. Réaliser les premiers écrans fonctionnels avec les composants génériques nécessaires. Construire ensuite l’identité visuelle avec le développeur et appliquer puis affiner le thème signature avant l’intégration et la qualification des parcours complets. Les fondations fonctionnelles peuvent avancer pendant la conception du logo et de la mascotte.

Distinguer structure, comportement et apparence. Dès les premiers écrans, centraliser les propriétés communes et exprimer les couleurs d’interface par des rôles sémantiques, même si leurs valeurs restent provisoires. Préserver dès cette étape le français et l’anglais, les modes clair et sombre, l’accessibilité, l’usage sur petit écran et la fluidité.

Concevoir les composants génériques en amont lorsque les maquettes validées établissent leurs usages communs, par exemple pour un bouton, un champ de saisie ou une commande accessible. Définir leur responsabilité, leurs variantes et leurs états à partir de ces usages, puis les éprouver sur les premiers écrans. Ce besoin établi suffit à justifier la mutualisation dès la première intégration. Les comportements et structures hypothétiques restent hors du design system.

Le développement conserve la méthode par parcours complets de bout en bout, définie dans le cahier des charges. Pour chaque parcours pertinent :

1. Étudier les usages, règles métier, contraintes de sécurité, accessibilité et contexte mobile.
2. Valider le wireframe et les orientations nécessaires au lot avec ChatGPT et le développeur. Affiner les variantes graphiques lorsque les usages et les écrans permettent de les comparer.
3. Réaliser les écrans avec Codex en réutilisant l'existant et en enrichissant le design system lorsque le besoin est établi.
4. Examiner le rendu réel, les interactions et les états pertinents : clair et sombre, petit écran, clavier, texte agrandi, lecteurs d'écran, mouvement réduit, contenus longs, données vides ou partielles et erreurs selon le parcours.
5. Revoir les résultats graphiques, techniques et architecturaux ; corriger les défauts et effectuer les vérifications nécessaires avant acceptation.
6. Consolider les choix validés et leur documentation, en vérifiant la cohérence des interfaces déjà réalisées lorsque les fondations communes évoluent.

Le développeur valide les orientations et les résultats. ChatGPT assure la conception et la revue critique avec lui ; Codex inspecte, réalise, vérifie et documente dans le périmètre autorisé. Les règles permanentes de collaboration et de clôture restent applicables.

### 9.2. Outils de validation et maintenance

Une galerie interne de développement présentant les véritables composants, leurs variantes, états, modes et adaptations peut être introduite lorsque son bénéfice est établi. Elle reste légère, isolée du produit distribué et ne devient pas un second framework à maintenir. Aucun outil externe particulier n'est imposé.

Étudier au moment pertinent des contrôles automatisés de complétude et de cohérence des configurations, de contrastes des associations utilisées, de comportements des éléments communs et de prévention des couleurs codées en dur hors des responsabilités prévues. Tenir compte des exceptions légitimes liées aux ressources et contenus personnalisés. Compléter les tests par des essais visuels et natifs ; ne pas assimiler une capture ou un test statique à une qualification complète.

Le document est enrichi progressivement lorsque des décisions graphiques sont réellement validées. Préserver une référence unique pour chaque décision et éviter de recopier le catalogue graphique dans les instructions permanentes ou les références métier et UX.

## 10. Décisions restant à préciser lors des réalisations

Les orientations précédentes sont acceptées. Restent volontairement ouverts :

- Le logo final, ses déclinaisons, l'icône d'application, les illustrations, les motifs et le langage iconographique définitifs.
- Les associations chromatiques propres aux futurs écrans, leurs styles typographiques spécialisés, dimensions, effets et contrastes à qualifier à mesure de leur adoption.
- Les maquettes détaillées, variantes, états et catalogue des éléments communs.
- Les compositions des espaces, ressources créatives et adaptations graphiques précises des modes clair et sombre.
- Les durées, courbes et modalités d'animation, les usages haptiques précis et les budgets de performance.
- Les formats des ressources, leur chargement, la validation graphique et les futurs composants à exposer.

Ces points seront traités selon les besoins réels des parcours, sans créer de nouvelle infrastructure par anticipation. Ils ne rouvrent pas les orientations acceptées et ne constituent pas une autorisation de commencer une réalisation, de lever un verrou technique ou de modifier le périmètre métier.
