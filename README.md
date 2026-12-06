# Bunny Talks

**Créer des liens, partager des moments et construire des choses ensemble.**

Bunny Talks est une application sociale mobile conçue pour favoriser les relations humaines, la correspondance et les expériences partagées.

Ce n'est ni une application de rencontres amoureuses, ni un réseau social traditionnel fondé sur les abonnés, les publications et la recherche de popularité.

L'ambition est de créer un espace où les personnes peuvent se découvrir, nouer des relations sincères, échanger dans la durée et construire quelque chose ensemble.

La conversation est le point de départ de la relation, pas sa finalité.

## Vision du produit

Bunny Talks s'articule autour de trois grandes dimensions.

### Découvrir

Rencontrer de nouvelles personnes à travers leurs centres d'intérêt, leurs passions et leurs affinités.

La découverte repose sur une démarche volontaire et des demandes de contact réciproques, plutôt que sur le défilement permanent de profils ou la recherche de popularité.

### Correspondre

Les formes de communication envisagées correspondent aux différents moments d'une relation.

- **Lettres** — des échanges personnels, construits et conservés dans le temps.
- **Chat** — des conversations instantanées pour les échanges du quotidien.
- **Petits mots** — des attentions privées temporaires, que l'on peut choisir de conserver dans les Souvenirs communs.
- **Médias privés** — des photos et contenus à partager dans un environnement de confiance.

### Partager

Chaque relation pourrait disposer de son propre espace partagé, pensé pour aller au-delà de la messagerie.

Ces espaces pourront accueillir des listes collaboratives, des films à découvrir, des projets de voyage, des cartes, des souvenirs, des activités ou encore des mini-jeux.

Les fonctionnalités évolueront progressivement autour de cette vision, sans chercher à multiplier artificiellement les interactions.

[Consulter le cahier des charges fonctionnel](docs/product/project-overview.md) · [Explorer les parcours utilisateurs](docs/product/user-experience.md)

## Principes fondamentaux

Bunny Talks est développé avec une attention particulière portée à la qualité de l'expérience et à la pérennité de ses fondations techniques.

| Principe        | Engagement                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| Confidentialité | Concevoir les échanges privés autour du chiffrement de bout en bout et du respect de la vie privée.              |
| Fiabilité       | Préserver les données et l'historique des échanges, y compris lors d'un changement d'appareil.                   |
| Performance     | Maintenir une application réactive et fluide, même sur des téléphones modestes.                                  |
| Autonomie       | Limiter les calculs, les accès disque, les échanges réseau et l'activité en arrière-plan inutiles.               |
| Simplicité      | Proposer une expérience accessible, agréable et naturelle, sans complexité technique visible pour l'utilisateur. |
| Indépendance    | Maîtriser les services essentiels et limiter la dépendance aux fournisseurs externes.                            |
| Maintenabilité  | Construire une architecture cohérente, testable et capable d'évoluer durablement.                                |

La sécurité et la fiabilité des données ne doivent jamais être sacrifiées au profit d'une optimisation de performance ou de consommation énergétique.

## État du projet

Bunny Talks est actuellement en développement, avec une priorité donnée à la construction et à la validation de ses fondations.

Les fondations implémentées comprennent les éléments suivants.

- Une API modulaire et une infrastructure PostgreSQL.
- Les premiers parcours serveur d'inscription, de connexion et de gestion des sessions.
- Des capacités expérimentales d'amorçage cryptographique du premier appareil.
- Un coffre cryptographique V1 expérimental avec deux voies d'ouverture, par mot de passe ou par clé de récupération.
- Une entrée produit mobile minimale, avec des bancs distincts pour la qualification Android et iOS.
- Des suites de tests, des procédures de qualification et des outils de développement dédiés.

La correspondance, la découverte et les espaces partagés relèvent de la vision produit. La restauration de l'historique relève de l'architecture cible.

**Le projet n'est pas prêt pour une utilisation en production.** Les capacités cryptographiques restent expérimentales et plusieurs exigences de sécurité et de qualification doivent encore être satisfaites.

[Consulter l'état courant du développement](docs/development/current-milestone.md)

## Architecture et technologies

Bunny Talks repose sur un monorepo TypeScript et un backend monolithique modulaire.

L'architecture privilégie des responsabilités clairement identifiées, des composants réutilisables et des frontières explicites entre logique applicative, infrastructure et présentation.

| Domaine                    | Technologies                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| Application mobile         | React Native, Expo, Hermes                                                                           |
| Backend                    | Node.js, NestJS                                                                                      |
| Base de données            | PostgreSQL, Prisma                                                                                   |
| Stockage mobile sécurisé   | Adaptateurs SQLCipher et SecureStore pour les parcours expérimentaux                                 |
| Cryptographie              | OpenE2EE expérimental, Noble et fournisseurs natifs de qualification                                 |
| Transport HTTP mobile      | Adaptateurs OkHttp sur Android et URLSession sur iOS, exercés dans leurs périmètres de qualification |
| Contrats et validation     | TypeScript, Zod                                                                                      |
| Gestion du monorepo        | pnpm Workspaces                                                                                      |
| Tests                      | Vitest, intégrations réelles et qualifications natives                                               |
| Qualité du code            | TypeScript strict, ESLint, Prettier                                                                  |
| Workflows de qualification | GitHub Actions                                                                                       |

Android et iOS partagent autant que possible leurs contrats, leur logique applicative, leurs composants et leurs scénarios de validation. Les implémentations natives restent adaptées à chaque plateforme lorsque cela apporte un bénéfice en matière de sécurité, de simplicité ou de performance.

[Architecture technique](docs/architecture/architecture-overview.md) · [Architecture mobile](docs/development/mobile-architecture.md)

## Monorepo

```text
bunny-talks/
├── apps/
│   ├── api/                 # API, persistance et migrations
│   └── mobile/              # Application Expo et modules natifs
├── packages/
│   ├── contracts/           # Contrats partagés
│   ├── validation/          # Schémas de validation
│   └── crypto/
│       ├── core/            # Fondations cryptographiques indépendantes
│       ├── engine/          # Moteur et adaptation du fournisseur
│       └── backup/          # Coffre, enveloppes et récupération
├── docs/
│   ├── product/             # Vision et décisions produit
│   ├── architecture/        # Architecture et décisions techniques
│   ├── audits/              # Audits et contre-audits
│   ├── development/         # Développement et qualifications
│   └── security/            # Exigences et spécifications de sécurité
├── scripts/                 # Outillage transversal et tests associés
├── .github/                 # Workflows d'intégration continue
├── AGENTS.md                # Conventions de développement
├── ChatGPT.md               # Méthodologie de collaboration
└── README.md
```

Les applications consomment les contrats et capacités publiques des packages partagés. Les packages restent indépendants des applications.

Les expérimentations et outils de qualification sont séparés de l'entrée produit afin de préserver la légèreté de l'application et de maîtriser ses dépendances.

[Organisation du monorepo et conventions architecturales](docs/architecture/decisions/005-monorepo-organization.md)

## Chiffrement et récupération

La confidentialité des échanges constitue une exigence fondamentale de Bunny Talks.

L'architecture cryptographique cible prévoit :

- Le chiffrement de bout en bout des contenus privés.
- Une identité cryptographique durable commune aux appareils de confiance d'un même compte.
- Des sessions cryptographiques propres aux appareils.
- Une autorisation et une révocation individuelles des appareils.
- Un coffre chiffré accessible à partir du mot de passe utilisateur ou d'une clé de récupération indépendante.
- Une archive chiffrée permettant de restaurer l'historique indépendamment du moteur de messagerie.
- Un relais de communication exploité et maîtrisé par Bunny Talks.

L'authentification du compte, l'autorisation d'un appareil et l'accès aux données cryptographiques constituent des contrôles distincts. La réinitialisation d'un mot de passe par e-mail ne doit pas permettre, à elle seule, de déchiffrer les échanges privés.

OpenE2EE est actuellement évalué comme fournisseur cryptographique. Son intégration est isolée afin de limiter le couplage et de préparer une éventuelle évolution du moteur sans compromettre l'identité des utilisateurs ni la conservation de leurs données.

**Ces orientations ne constituent pas encore des garanties de production.** Le fournisseur cryptographique et le coffre V1 restent expérimentaux. La restauration de l'archive, les mécanismes multi-appareils et les qualifications de sécurité doivent être achevés avant leur utilisation réelle.

- [Modèle de menaces](docs/security/threat-model.md)
- [Architecture du coffre de récupération](docs/security/recovery-vault-architecture.md)
- [Archive chiffrée et récupération](docs/security/encrypted-archive-and-recovery.md)
- [Évaluation OpenE2EE et stratégie de transition](docs/architecture/decisions/003-open-e2ee-evaluation.md)

## Démarrer en local

### Prérequis

L'environnement de développement de référence utilise Ubuntu sous WSL2 et Windows pour l'émulateur Android.

- Node.js 24, à partir de la version 24.7.
- pnpm, dans la version déclarée par le projet.
- Docker Compose et PostgreSQL.
- Un environnement Android compatible avec Expo Development Builds.
- Windows PowerShell 5.1 pour les outils Android sous Windows.

Le développement et les qualifications natives iOS nécessitent un environnement Apple compatible.

Les versions exactes des dépendances sont définies dans les manifests et le lockfile. Les prérequis détaillés des SDK, NDK, JDK et outils natifs figurent dans le guide de développement local.

[Guide de développement local](docs/development/local-development.md)

### Première installation

Depuis la racine du dépôt, dans un terminal Ubuntu/WSL :

```sh
pnpm install --frozen-lockfile
```

Préparer ensuite `apps/api/.env` à partir de [`apps/api/.env.example`](apps/api/.env.example), sans écraser une configuration existante.

Démarrer Docker Desktop, puis préparer PostgreSQL et le client Prisma en suivant la procédure d'installation.

```sh
pnpm db:up
pnpm --filter @bunny-talks/api prisma:generate
```

Après vérification de la destination de la base de données, appliquer les migrations :

```sh
pnpm --filter @bunny-talks/api prisma:migrate
```

Après la génération du client Prisma et l’application des migrations, compiler les workspaces :

```sh
pnpm -r --if-present build
```

Cette compilation prépare notamment les sorties des packages consommés par le mobile. Par la suite, le superviseur prépare les dépendances du profil actif et vérifie que le client Prisma est prêt.

Démarrer enfin l'environnement standard :

```sh
pnpm dev:up
```

[Installation et configuration PostgreSQL](docs/development/postgresql-prisma-foundation.md)

### Commandes quotidiennes WSL

| Commande                          | Description                                                           |
| --------------------------------- | --------------------------------------------------------------------- |
| `pnpm dev:up`                     | Démarrer l'environnement de développement.                            |
| `pnpm dev:status`                 | Consulter l'état des services supervisés.                             |
| `pnpm dev:down`                   | Arrêter les services supervisés.                                      |
| `pnpm db:up`                      | Démarrer et vérifier PostgreSQL.                                      |
| `pnpm dev:up --qualification`     | Démarrer l'environnement isolé de qualification.                      |
| `pnpm dev:status --qualification` | Consulter l'état de la qualification.                                 |
| `pnpm dev:down --qualification`   | Arrêter les services de qualification.                                |
| `pnpm dev:metro:initialization`   | Lancer Metro Initialization sur 8083 au premier plan.                 |
| `pnpm check`                      | Préparer les sorties nécessaires puis lancer les contrôles statiques. |

Le superviseur fonctionne au premier plan. Les commandes de consultation et d'arrêt peuvent être utilisées depuis un autre terminal.

### Environnements locaux

Les environnements standard et de qualification disposent de bases de données et de configurations distinctes.

| Service                          | Standard              | Qualification                       |
| -------------------------------- | --------------------- | ----------------------------------- |
| PostgreSQL                       | 15432                 | 15433                               |
| API                              | HTTP, 3000 par défaut | HTTPS, 30443                        |
| Metro                            | 8082                  | 8083 pour les essais Initialization |
| SMTP de test                     | —                     | 2465                                |
| Consultation des e-mails de test | —                     | 8025                                |

Les ports indiqués correspondent à la configuration locale de référence. Metro Initialization est démarré séparément selon sa procédure dédiée.

La qualification HTTPS utilise une autorité de certification locale durable, distincte de toute configuration de production.

[Profils locaux, certificats et services](docs/development/local-development.md)

## Builds Android

Le pilote Android centralise la préparation, la compilation, l'inspection et la publication des APK.

```sh
pnpm android:build standard
```

Cinq profils sont disponibles :

| Profil                 | Utilisation                                                  |
| ---------------------- | ------------------------------------------------------------ |
| `standard`             | Development Build de l'application produit.                  |
| `standard-release`     | Application produit en Release, avec bundle Hermes embarqué. |
| `synthetic`            | Banc expérimental de qualification cryptographique.          |
| `initialization`       | Banc d'amorçage cryptographique du premier appareil.         |
| `initialization-https` | Banc d'amorçage avec HTTPS et bundle Hermes embarqué.        |

Par exemple, pour construire la candidate de qualification HTTPS :

```sh
BUNNY_ANDROID_WORKERS=1 pnpm android:build initialization-https
```

Ce profil utilise la CA publique de qualification préparée avec `pnpm dev:tls init`. L'option `--ca` permet de fournir explicitement le chemin absolu de la CA publique.

Le pilote inspecte les APK produits et publie leur relevé de provenance dans :

```text
~/.cache/bunny-talks/android/
```

Le relevé identifie le profil, l'APK inspecté et son empreinte SHA-256. Il sert de référence aux outils Windows pour contrôler l'installation et le lancement.

Les builds Android locaux doivent être préparés en tenant compte des ressources disponibles. Le pilote ne démarre pas d'émulateur et n'installe pas automatiquement les APK.

[Prérequis et procédure de build Android](docs/development/local-development.md#construire-un-apk-android)

## PowerShell Windows

Le script `apps/mobile/scripts/android.ps1` centralise les opérations Android courantes.

Il permet de sélectionner un émulateur par son nom, de vérifier son identité, d'installer un APK, de lancer l'application et de relever des informations de fonctionnement.

Préparer la copie Windows vérifiée, choisir les préférences locales et ajouter le dossier `bin` au PATH utilisateur selon le guide local. Dans une nouvelle session Windows PowerShell 5.1, utiliser directement `bunny-android`.

```powershell
bunny-android help
bunny-android status -Ports
bunny-android status -Profile standard
```

`-Avd`, `-WslDistribution` et `-WslRepository` permettent de remplacer les préférences pour la commande en cours. L'outil vérifie l'AVD et son transport ADB avant toute mutation. Avec un profil et une cible, `status` indique la présence du paquet et compare l'empreinte installée à celle de la candidate publiée.

### Installer et lancer

Avec un APK inspecté, son relevé de build et l'émulateur démarré :

```powershell
bunny-android install -Profile standard
bunny-android run -Profile standard -Mode Metro
```

Pour remplacer explicitement une installation existante :

```powershell
bunny-android install -Profile standard -Replace
```

Démarrer Metro avant le lancement en mode développement. Le profil `standard` utilise Metro sur 8082. Pour `initialization-https`, utiliser `pnpm dev:metro:initialization` sur 8083. `bunny-android` crée ou réutilise la redirection ADB attendue.

### Redémarrer et observer

```powershell
bunny-android run -Profile standard -Mode Metro -Restart
bunny-android sample -Profile standard -Kind Memory
bunny-android sample -Profile standard -Kind Frames
```

| Verbe     | Description                                                |
| --------- | ---------------------------------------------------------- |
| `status`  | Inventaire des émulateurs et contrôles de disponibilité.   |
| `install` | Installation contrôlée et vérification de l'APK installé.  |
| `run`     | Lancement natif, ouverture Metro ou redémarrage explicite. |
| `sample`  | Relevé des compteurs mémoire ou graphiques.                |

Pour une qualification formelle, le mode `-Qualification` exige `-Api` et une empreinte de référence indépendante fournie par `-ExpectedSha256`.

Les quatre verbes ont été qualifiés sous Windows PowerShell 5.1 sur l'AVD dédié de développement, dans le périmètre décrit par le rapport.

[Préparer et utiliser les commandes PowerShell](docs/development/local-development.md#installer-et-lancer-depuis-powershell-windows) · [Qualification Windows](docs/audits/mobile-structural-audit.md#clôture-de-létape-android)

## Vérifications

Bunny Talks privilégie des validations adaptées à chaque responsabilité : règles applicatives, contrats, persistance réelle, cryptographie, transport réseau et comportement natif.

### Contrôles communs

Depuis la racine du dépôt, `pnpm check` prépare les sorties nécessaires aux contrôles quotidiens. `pnpm check all` utilise une copie privée installée hors ligne et enchaîne la génération Prisma, les compilations, les contrôles statiques, les suites du monorepo et la vérification ESM de l'API.

Les commandes de vérification restent disponibles séparément.

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
```

| Commande            | Description                                                     |
| ------------------- | --------------------------------------------------------------- |
| `pnpm typecheck`    | Vérification des types TypeScript.                              |
| `pnpm lint`         | Contrôle des règles ESLint.                                     |
| `pnpm format:check` | Vérification du formatage Prettier.                             |
| `pnpm test`         | Exécution des suites transversales et des tests des workspaces. |

[Prérequis de la validation générale](docs/development/local-development.md#validation-générale-et-postgresql)

### Tests ciblés

Les filtres pnpm et Vitest permettent de limiter les validations à un package, une application ou un domaine.

```sh
pnpm --filter @bunny-talks/mobile test
pnpm --filter @bunny-talks/api test
pnpm --filter @bunny-talks/crypto-engine test
```

Pour cibler un domaine particulier :

```sh
pnpm --filter @bunny-talks/mobile exec vitest run tests/unit/vault
```

### Compilation des packages

Les applications consomment les sorties compilées des packages du monorepo.

Après une modification de leurs sources, reconstruire les dépendances concernées avant d'exécuter les validations.

```sh
pnpm -r --if-present build
```

Pour reconstruire uniquement les dépendances du mobile :

```sh
pnpm -r --filter '@bunny-talks/mobile^...' --if-present run build
```

Le client Prisma doit également être régénéré après une modification de son schéma.

### Intégrations PostgreSQL

`pnpm check postgres` prépare une copie privée et une instance PostgreSQL jetable. Il exécute les migrations, le qualificateur SQL et les suites de persistance et HTTP. Cette campagne se lance séparément de `pnpm check all`.

Pour une sélection manuelle sur une base de test dédiée, utiliser les commandes suivantes.

```sh
pnpm --filter @bunny-talks/api test:persistence
pnpm --filter @bunny-talks/api test:http
```

Ces commandes exigent une base de test correctement préparée et des permissions vérifiées. Les campagnes susceptibles de modifier des données doivent utiliser les ressources jetables prévues à cet effet.

[Prérequis et déroulement de la campagne PostgreSQL](docs/development/postgresql-prisma-foundation.md#campagne-automatisée-postgresql)

### Qualifications natives

Les validations natives complètent les tests automatisés pour les comportements qui dépendent réellement du système d'exploitation, du runtime, du stockage sécurisé ou du transport réseau.

Elles concernent notamment :

- Le confinement des dépendances et ressources embarquées.
- Le stockage SQLCipher et SecureStore.
- Les opérations cryptographiques natives.
- Les interruptions et reprises de processus.
- Les politiques réseau et TLS.
- Les coûts de calcul, de mémoire et de fonctionnement.

Une preuve obtenue sous Node.js, sur émulateur ou dans une compilation Debug ne vaut pas automatiquement pour une autre plateforme, un appareil physique ou une version Release.

[Procédures et prérequis de qualification](docs/development/mobile-qualification-prerequisites.md)

## Documentation et collaboration

La documentation est organisée par responsabilité afin de distinguer les décisions durables, les procédures courantes et les résultats expérimentaux.

| Document                                                             | Contenu                                                           |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [Cahier des charges fonctionnel](docs/product/project-overview.md)   | Fonctionnalités cibles, périmètre de lancement et points ouverts. |
| [Architecture technique](docs/architecture/architecture-overview.md) | Organisation et choix techniques de référence.                    |
| [Architecture mobile](docs/development/mobile-architecture.md)       | Structure et responsabilités du client mobile.                    |
| [Développement local](docs/development/local-development.md)         | Installation, services, builds et outils quotidiens.              |
| [Sécurité](docs/security/threat-model.md)                            | Modèle de menaces et exigences de protection.                     |
| [Décisions architecturales](docs/architecture/decisions/)            | Choix techniques et raisons de leur adoption.                     |
| [État courant](docs/development/current-milestone.md)                | Progression du projet et prochaines étapes.                       |
| [Historique](docs/development/milestone-history.md)                  | Évolution des fondations et jalons réalisés.                      |
| [Conventions de développement](AGENTS.md)                            | Règles d'architecture, d'implémentation et de validation.         |
| [Méthode de collaboration](ChatGPT.md)                               | Organisation du travail, des revues et des décisions.             |

[Consulter l'index documentaire complet](docs/README.md)

---

**Bunny Talks — More than conversations.**
