# Bunny Talks — Identité visuelle et système graphique

**Version :** 1.0 — 5 décembre 2026  
**Statut :** orientations de conception et consolidation documentaire définitivement acceptées par le développeur le 5 décembre 2026.

> Créer des liens, partager des moments et construire des choses ensemble.

## 0. Objet et références

Ce document est la référence des décisions graphiques acceptées pour Bunny Talks. Il définit son identité visuelle, les principes de construction de ses interfaces et la méthode d'évolution du système graphique. Il décrit aussi les conventions déjà mises en œuvre. Les preuves et leurs limites sont suivies dans le pilotage des parcours concernés.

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

La variante B de la marque, l’icône, le splash et la direction iconographique fonctionnelle sont validés. Les illustrations des futurs parcours prolongent l’univers du lapin et seront validées avec les écrans concernés. [Ressources de référence](#43-ressources-graphiques)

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

Le thème signature Cocon propose une déclinaison claire et une déclinaison sombre de qualité équivalente, avec choix manuel ou suivi du système. Le mode sombre est une adaptation artistique, non une inversion automatique du mode clair : les surfaces, contrastes, accents, illustrations et éclairages sont ajustés lorsque nécessaire. Les deux modes conservent la même identité de marque.

Le mode d'apparence initial suit le système. Chaque installation conserve le choix localement, sans synchronisation serveur. Le premier écran React applique ce choix avant l’authentification. Le splash natif suit l’apparence système. [Démarrage natif](../development/mobile-architecture.md#démarrage-natif-du-produit-standard)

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

```text
packages/bunny-ui/src/
├── styles/      Couleurs, typographie, espacements, dimensions, formes et thème
├── interface/   Composants communs
└── assets/      Identité, icônes, illustrations et polices
```

Créer les ensembles et subdivisions au premier besoin réel. Le package possède les composants, styles et ressources communs. L’application mobile possède la configuration native, la localisation applicative et les préférences persistées.

### 3.2. Conventions de découpage et de nommage

Regrouper dans un même fichier les définitions qui relèvent d'une responsabilité cohérente. Un dossier rassemble plusieurs éléments lorsque leur regroupement améliore la navigation. Ne pas créer de sous-dossier pour une responsabilité qui tient clairement dans un seul fichier, ni séparer les fichiers de quelques lignes pour respecter une classification formelle.

Un composant regroupe ses variantes, états, propriétés typées et styles spécifiques lorsque leur cohésion et leur lisibilité le permettent. Un bouton principal et un bouton secondaire sont, par exemple, des variantes d'un même bouton plutôt que des implémentations indépendantes. Ne pas créer systématiquement des fichiers `.types.ts`, `.styles.ts`, `.constants.ts` ou des barrels par composant.

Une subdivision doit apporter un bénéfice réel de responsabilité, compréhension, réutilisation ou maintenance. Aucune limite arbitraire de lignes ni classification Atomic Design rigide ne justifie seule un découpage. À l'inverse, ne pas maintenir artificiellement un fichier unique lorsque ses responsabilités divergent réellement.

### 3.3. Frontières et réutilisation

Les écrans standards sont principalement des compositions de composants Bunny UI consommés par l’API publique du package. Les responsabilités graphiques et interactives génériques récurrentes y sont centralisées. Il en va de même dès la première mise en œuvre lorsque des maquettes validées ou des consommateurs réels établissent un usage commun. Les variantes, couleurs et états récurrents sont définis dans les composants. Les styles fournis par les écrans servent principalement au placement.

Les compositions propres aux parcours et leur orchestration restent dans le mobile. Le formulaire observe la commande du domaine et traduit ses états. Le composant visuel reçoit le libellé et l’état à afficher. Les primitives natives conviennent aux dispositions spécifiques, aux intégrations de plateforme et aux exceptions justifiées. Bunny UI reste indépendant des domaines, de leur navigation, de la persistance, de l’authentification, de la cryptographie et du réseau. [Frontières dans le mobile](../development/mobile-architecture.md#navigation-et-composition)

Une abstraction commune doit simplifier une responsabilité identifiée. Préférer des propriétés explicites et réutiliser les vues existantes. Éviter la multiplication des conteneurs, des couches de rendu, des états et des contextes.

## 4. Configuration graphique et ressources

### 4.1. Couleurs centralisées

Le fichier `styles/colors.ts` regroupe les couleurs de l’interface générale. Il distingue logiquement :

- Les valeurs chromatiques disponibles et leurs nuances.
- Les rôles sémantiques utilisés dans l'interface (fond, surface, texte, action principale, bordure, sélection, avertissement, etc.).
- Les configurations chromatiques claire et sombre et, si nécessaire, les futures configurations compatibles.

Les composants et écrans consomment les couleurs selon leur rôle, et non des valeurs chromatiques codées en dur, des noms de nuances ou des conditions liées au nom du thème actif. Les associations sémantiques sont définies dans la configuration : plusieurs rôles peuvent utiliser la même nuance sans être confondus. La couleur d'une bulle de Chat et celle d'un bouton principal doivent pouvoir évoluer indépendamment si leurs usages le nécessitent.

Les configurations sont strictement typées en TypeScript, avec un contrat cohérent entre modes. Modifier une nuance, réassocier un rôle ou ajouter une configuration respectant ce contrat ne doit pas nécessiter de modifier chaque composant. Les contrastes sont vérifiés pour les associations réellement utilisées.

La palette Cocon constitue une référence durable. Elle conserve notamment le bleu pour l’Accueil et le Chat, le pêche pour les Lettres, le rose pour les Petits mots, la sauge pour Découvrir et la lavande pour les Espaces. Les familles et nuances validées pour ces usages futurs restent dans la charte. Les nuances internes sont numérotées par clarté décroissante. Le fond, les surfaces, les textes et la sélection ont leurs propres rôles. [Palette et associations](../../packages/bunny-ui/src/styles/colors.ts)

Les couleurs intrinsèques des illustrations, photos, médias et créations des utilisateurs ne sont pas artificiellement converties en variables de l'interface générale. Les ressources et compositions adaptables utilisent les configurations communes lorsque pertinent.

### 4.2. Autres propriétés graphiques

Appliquer la même centralisation aux propriétés récurrentes : familles, tailles et graisses typographiques, interlignes, espacements, dimensions communes, rayons, bordures, ombres, opacités, dégradés, tailles d'icônes et paramètres d'animation.

L’échelle typographique validée constitue une référence durable. Nunito porte les titres, les actions et les libellés courts. Nunito Sans sert aux textes courants, descriptions, messages et métadonnées. `Text` expose les rôles `body`, `emphasizedBody`, `secondary` et `screenHeading` employés par les écrans, avec des couleurs sémantiques et l’agrandissement natif. `screenHeading` et le titre de `Section` sont des titres accessibles. Les autres styles restent internes à Bunny UI, dont `title` et `metadata`, réservés aux besoins établis. Les anciennes implémentations et les exports devenus inutiles peuvent être retirés en conservant les valeurs de référence. Les polices créatives des Lettres et Petits mots restent distinctes. [Échelle typographique](../../packages/bunny-ui/src/styles/typography.ts)

Regrouper les définitions par nature de propriété, selon les responsabilités indiquées en § 3.1. Conserver près de chaque élément les détails propres à son rendu et à sa disposition. Ne pas transformer chaque valeur locale en variable globale ni construire un fichier de configuration universel décrivant le moindre écran.

Les espacements de `xs` à `xxl` valent 4, 8, 12, 16, 24 et 32. Les arrondis de `sm` à `xl` valent 8, 12, 18 et 24. Le contexte React de Bunny UI distribue l’une des deux configurations stables selon le mode effectif fourni par le mobile. Les composants conservent leurs styles statiques dans `StyleSheet` et appliquent les rôles dynamiques sur les seules propriétés concernées. Les effets et dimensions spécialisées suivent les besoins des écrans.

### 4.3. Ressources graphiques

Conserver les ressources graphiques originales et réutilisables, leur provenance et leurs droits d’utilisation. Leur présence dans le dépôt est indépendante de leur inclusion dans les graphes du produit, qui référencent les ressources effectivement utilisées. Les rapports de composition communs aux variantes jour et nuit sont définis auprès des ressources. Le cadrage, le fondu et la place réservée à l’illustration restent propres à chaque composition.

Privilégier une source vectorielle pour le logo et des icônes cohérentes. Le choix du format des illustrations dépend de leur complexité, du rendu, du poids, du coût de décodage, de la mémoire et de leur fréquence d'utilisation. Ne pas imposer le SVG aux illustrations complexes si un format matriciel optimisé est plus approprié.

La variante B est la référence de marque. L’icône isole sa tête, tandis que le logo horizontal montre aussi les pattes. Les PNG d’origine proviennent de `bunny-talks-ressources.zip`, dans le dossier `ressources` du développeur. La tête est détourée à partir de `icone-proposition-b.png` en préservant les pixels clairs à l’intérieur du contour. L’application possède les PNG natifs dans `apps/mobile/assets/brand/`. Le carré opaque et le premier plan adaptatif mesurent 1024 × 1024 px. Le fond de l’icône reprend `#B4CEF6` de la palette existante, et le système applique ses masques.

Les deux symboles du splash utilisent un même masque de 512 × 512 px issu de `symbole-jour.png`. Les couleurs `#42699A` et `#AAC6EB` sont composées sur les fonds Cocon `#EDF3FA` et `#182231`. Le splash suit l’apparence système au lancement et le premier écran React applique la préférence enregistrée. [Démarrage natif](../development/mobile-architecture.md#démarrage-natif-du-produit-standard)

Les deux PNG transparents du logo horizontal proviennent de `logo-proposition-b.png`, dans la même archive d’origine. Bunny UI les conserve dans [`src/assets/brand/`](../../packages/bunny-ui/src/assets/brand/) avec le même cadrage de 704 × 243 px et le même masque de transparence. En mode sombre, seul le lettrage prend la couleur de texte Cocon `#EAEFF6`. L’Accueil utilise les variantes horizontales et la bienvenue utilise les variantes verticales.

Les deux PNG `wordmark-stacked` de la bienvenue reprennent le lapin et ses pattes au-dessus du lettrage du logo horizontal B. Ils mesurent 480 × 439 px et partagent le même masque de transparence. Le lettrage est conservé pixel pour pixel pour chaque thème et les traits jaunes de la maquette sont omis. Le logo porte le libellé de titre accessible « Bunny Talks ».

L’illustration de bienvenue reprend les deux WebP de `bienvenue et onboarding.zip` sous [`src/assets/welcome/`](../../packages/bunny-ui/src/assets/welcome/). Les fichiers d’origine mesurent 941 × 1671 px en jour et 941 × 1670 px en nuit. Le thème effectif détermine l’illustration et le logo. La composition préserve les proportions de l’image, laisse l’accroche grandir dans le ciel et raccorde l’illustration aux fonds Cocon par les dégradés natifs de React Native. En fenêtre compacte, l’illustration peut se réduire et la zone visible du bureau se raccourcir pour libérer la place des actions. Le défilement prend le relais quand le contenu dépasse la hauteur disponible. [Propriété `backgroundImage` de React Native 0.88](https://reactnative.dev/docs/0.88/view-style-props#backgroundimage)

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

Les icônes du carrousel `arrow-right`, `chevron-left`, `compass`, `layers` et `mail`, et celles des formulaires `check`, `eye`, `eye-off` et `info` suivent la même recette et la même révision Lucide. La notice amont conservée couvre aussi les icônes dérivées de Feather.

Le PNG préserve un rendu défini aux tailles prévues et utilise le décodage d’images existant. Il ajoute un fichier par densité et peut perdre en netteté lorsqu’on agrandit la plus grande variante. Un SVG reste net à toute taille et peut être réutilisé directement sur le Web. Son rendu mobile demanderait une prise en charge vectorielle à l’exécution. Une police d’icônes mutualise les glyphes dans un fichier et suit le rendu typographique de chaque plateforme. Elle ajoute la gestion de la police chargée, des correspondances entre noms et glyphes et de leur alignement. La conservation des SVG permet de réévaluer le rendu Web sans changer les usages de `Icon`. Les effets sur le poids livré, la mémoire et l’autonomie restent à mesurer si l’usage le justifie.

`Icon` dessine une icône du catalogue avec un rôle de couleur du thème. Il est décoratif par défaut et peut porter un libellé lorsqu’il véhicule seul une information. `IconButton` compose `Icon` avec les [conventions des actions](#611-mise-en-page-responsive).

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

Partir d’une disposition Flexbox qui suit l’espace disponible. Garder les textes et les commandes dans le flux et placer les actions à la suite du contenu par défaut. En espace réduit, adapter en priorité les illustrations et les espaces flexibles. Conserver la taille de texte choisie et les cibles tactiles. Le défilement natif est attendu lorsque le contenu ou le texte agrandi dépasse l’espace utile.

`Screen` sert aux écrans standards à contenu limité. Il place dans une `ScrollView` une colonne fluide et centrée, plafonnée à 480 dp, marges intérieures comprises. Par défaut, la marge intérieure de chaque côté vaut 16 dp (`spacing.lg`). L’option `edgeToEdge` laisse l’illustration des formulaires d’accès remplir la colonne. L’option `gap` règle l’espacement direct de ses enfants. `Stack` espace les éléments d’une colonne. `Inline` espace et aligne les éléments d’une ligne qui peut se replier. La racine mobile fournit la zone sûre. Les listes longues utilisent directement leur liste virtualisée comme conteneur de défilement. Les compositions spécialisées restent indépendantes de ce plafond. La bienvenue garde son propre conteneur pour le cadrage du ciel, du bureau et des actions. [Défilement natif](https://reactnative.dev/docs/0.88/scrollview)

Les écrans d’erreur standards composent `Screen`, `Text` et `Button`. Le secours au démarrage réutilise ces primitives sous sa propre zone sûre. Il résout lui-même le thème et le texte du catalogue, retire le splash au premier layout de sa surface et conserve l’action de réessai.

La référence tactile commune est de 48 × 48 dp. Elle s’applique aux boutons, aux liens de formulaire, aux radios, aux cases à cocher, aux champs et à la fermeture des bandeaux. Les contrôles textuels se développent avec leur contenu.

- `Button` propose les variantes principale, secondaire, neutre et textuelle. `IconButton` fournit une action à icône seule avec un libellé accessible. Tous deux ont le rôle bouton et un retour visuel à l’appui. `FormLink` conserve le rôle lien et le fond d’appui des actions textuelles. L’état désactivé de ces commandes inhibe l’appui, reste accessible et garde les dimensions et un libellé lisible. Pour une action en cours, `Button` reçoit `busy`, inhibe l’appui et indique l’occupation aux technologies d’assistance. Le formulaire fournit le libellé adapté à l’action.
- `Radio` et `Checkbox` portent leurs rôles et leurs états cochés propres. Un appui sur un contrôle actif donne un retour visuel. Une radio sélectionnée et désactivée garde sa graisse et un contour distinct. Une case à cocher désactivée conserve sa coche lorsqu’elle est cochée. L’état désactivé reste accessible et empêche l’interaction. Les liens adjacents à une case restent indépendants. `Section` fournit une surface titrée aux groupes de réglages.

`ProgressIndicator` affiche une barre continue au rapport `current / total` et la fraction visible. Il accepte des entiers sûrs avec `total ≥ 1` et `0 ≤ current ≤ total`. Zéro donne une barre vide et le total une barre pleine. Une valeur hors contrat omet l’indicateur. L’écran fournit le libellé accessible localisé.

Les trois slides partagent une composition défilante inspirée des pages 2 à 4 et 6 à 8 de `Bunny-Talks-Bienvenue.pdf`. Les six WebP du dossier `Onboarding/mobile/` de l’archive `bienvenue et onboarding.zip` sont repris à l’identique dans Bunny UI. L’illustration remplit la largeur de la colonne jusque sous les contrôles. Un fondu préserve leur lisibilité. Une ellipse raccorde l’illustration au panneau de texte, avec le médaillon décoratif à son sommet. Les titres et médaillons reprennent le vert sauge, le rose poudré et la lavande dans les deux thèmes Cocon. La description est centrée dans une largeur de 280 dp au maximum et l’action occupe le bas de la colonne lorsque la hauteur le permet. Le défilement maintient toutes les actions accessibles en fenêtre compacte ou avec du texte agrandi.

Les formulaires de connexion et des étapes 4/7 à 7/7 réutilisent `AccessFormScreen`. L’illustration de l’étape et du thème courants remplit la largeur de la colonne à son rapport d’origine. Un fondu supérieur rejoint la navigation et un fondu inférieur raccorde l’image au formulaire. Les actions principales partagent les marges horizontales de la bienvenue et du carrousel. Le contenu reste dans le flux et défile lorsque le clavier ou le texte agrandi réduit l’espace disponible.

Lors de la création d’un mot de passe, `PasswordRequirements` compose `PasswordField` avec cinq segments arrondis, dans l’ordre longueur minimale, majuscule, minuscule, chiffre et caractère spécial. Les segments restent à leur place pendant la saisie et passent au bleu signature selon les critères locaux. Les cinq sont remplis dès 15 points de code sous réserve de l’encodage. Le lecteur d’écran dispose d’un état textuel sans annonce automatique à chaque frappe. Une action d’information ouvre les deux voies dans le dialogue natif, avec une cible tactile de 48 dp. Le champ affiche les exigences manquantes ou l’erreur de format à la soumission. [Règles de choix](project-overview.md#31-inscription)

L’Accueil reprend les sources `accueil jour.png` et `accueil nuit.png` du dossier de maquettes sous forme de JPEG de 840 × 420 px. Le thème sélectionne un seul paysage. La carte de bienvenue utilise `bienvenue.png`, redimensionnée à 720 × 360 px en conservant sa transparence. Ces dimensions concernent les fichiers livrés. Les coûts effectifs de décodage et de mémoire restent à observer sur appareil.

`Screen keyboard="form"` active le comportement clavier sur les formulaires. Sur Android, `KeyboardAvoidingView` dégage la zone de défilement. L’événement natif d’ouverture et la position mesurée de la zone défilante permettent de révéler le champ actif, y compris si un bandeau occupe une partie de l’écran. Sur iOS, la `ScrollView` ajuste automatiquement ses marges clavier. Les formulaires définissent l’ordre du focus et leurs messages de validation. Quand les champs d’inscription sont valides et que les conditions restent à accepter, Continuer ferme le clavier et affiche l’erreur près de la case. Un retour de soumission vaut pour la saisie soumise. Une modification l’efface, puis une nouvelle tentative peut le faire apparaître.

`TextField` affiche un libellé de 16 sp SemiBold et gère le focus, l’erreur et la saisie désactivée. La correction automatique et la capitalisation suivent le comportement natif par défaut. Les saisies sensibles ou structurées, comme les mots de passe, les e-mails et les dates, déclarent leurs besoins particuliers. `PasswordField` désactive la correction et la capitalisation, propose une commande accessible de visibilité et remasque le mot de passe à la perte de focus ou au passage en arrière-plan.

`DateField` reprend l’apparence, le libellé et les retours de `TextField`. Il conserve le clavier numérique et insère les barres obliques pendant la saisie, dans l’ordre jour, mois, année. Le collage accepte une date avec ou sans séparateurs, ainsi qu’une date ISO complète. Une saisie ou un collage qui dépasse huit chiffres est rejeté en entier. Le formulaire reçoit la valeur mise en forme et vérifie le calendrier et les règles métier.

Le bouton de fermeture de `FeedbackBanner` inverse les deux rôles de couleur d’erreur à l’appui, en conservant leur contraste. Une instance correspond à une occurrence d’avis. Le consommateur donne une identité distincte à chaque nouvel échec, y compris si le libellé est identique. Une simple retraduction conserve l’identité de l’occurrence et sa fermeture.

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

Limiter les flous dynamiques, les superpositions, les ombres complexes, les images surdimensionnées et les décodages inutiles. Charger les ressources selon l’écran et les réglages effectifs. Activer les comportements spécifiques, comme la gestion clavier, uniquement pour leurs consommateurs. Supprimer les mises à jour provoquées par des mesures identiques et les rendus évitables lorsqu’un déclenchement inutile est identifié. Un effet plus coûteux demande un bénéfice et un coût vérifiés.

Remplacer les vues existantes par les primitives communes lorsqu’elles portent la même responsabilité. Une suppression retire une responsabilité ou un mécanisme devenu inutile. Une factorisation réduit la maintenance partagée. Une optimisation à l’exécution vise un coût identifié, puis se vérifie dans des conditions comparables. Examiner dès la conception les effets sur la fluidité, la batterie, la mémoire, le réseau et les appareils modestes. Préserver la sécurité, la durabilité et la simplicité.

La qualification progressive doit couvrir des usages représentatifs dans la navigation quotidienne, les longues conversations, la rédaction, les médias, les changements d'apparence et les écrans riches disponibles. Distinguer les estimations de conception, les observations sur émulateur et les mesures comparables en conditions représentatives. Vérifier la réactivité, la stabilité, la mémoire, le réseau et les coûts énergétiques selon le risque, notamment sur des appareils physiques modestes. Adapter l’effort de mesure au besoin du lot.

## 9. Réalisation progressive et validation

### 9.1. Construire le système avec les écrans réels

Les fondations natives, la navigation, la localisation, le thème Cocon, l’identité de marque et les primitives frontend ont été établis progressivement dans J3-A. Les nouveaux écrans s’appuient sur ces fondations et conservent le français et l’anglais, les deux modes d’apparence, l’accessibilité, l’usage sur petit écran et la fluidité.

Examiner les composants existants avant d’en créer. Lorsqu’un besoin commun est établi, le mutualiser dès sa première mise en œuvre si cela simplifie le système. Éprouver ses variantes et ses états dans les parcours réels.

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

Le logo B, l’icône, le splash, les orientations de la palette et de la typographie, la direction iconographique et les compositions initiales sont actés. Les qualifications suivent leur périmètre et leurs preuves. Restent à décider avec les parcours concernés :

- Les illustrations et les compositions des futurs parcours, ainsi que l’optimisation graphique des ressources existantes.
- Les composants spécialisés et les adaptations des futurs modules, notamment leurs associations de couleur, contrastes et styles propres.
- Les animations, les retours haptiques et les budgets de performance à vérifier sur des configurations représentatives.

Ces points seront traités selon les besoins réels des parcours, sans créer de nouvelle infrastructure par anticipation. Ils ne rouvrent pas les orientations acceptées et ne constituent pas une autorisation de commencer une réalisation, de lever un verrou technique ou de modifier le périmètre métier.
