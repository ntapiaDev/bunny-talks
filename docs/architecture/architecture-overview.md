# Bunny Talks — Architecture technique

**Version 1.3 — consolidation J1-A du 5 décembre 2026.** Architecture de référence. L’harmonisation graphique V1.2 et les orientations J1 sont acceptées. La consolidation J1-A est définitivement acceptée. La feuille de route fixe l'ordre des réalisations et des qualifications. Le pilotage et les rapports associés précisent la portée des résultats acquis. [Feuille de route](../product/roadmap.md) · [Jalon courant](../development/current-milestone.md)

## 1. Objectifs architecturaux

L'architecture de Bunny Talks doit répondre à plusieurs objectifs fondamentaux :

- Concevoir et optimiser l'application mobile pour Android et iOS.
- Garantir la confidentialité des communications privées grâce au chiffrement de bout en bout.
- Permettre la gestion de plusieurs appareils par utilisateur.
- Faciliter l'évolution indépendante des fonctionnalités.
- Réutiliser les composants techniques entre les applications.
- Préserver une séparation stricte entre logique métier et infrastructure.
- Éviter les microservices et les abstractions prématurées.
- Concevoir dès le départ du code réutilisable en production.

L'architecture retenue est un **monolithe modulaire organisé en monorepo**, avec une application mobile et des packages partagés.

## 2. Vue d'ensemble

### 2.1. Applications

| Application   | Responsabilité                                                      | Technologie                | État observé                                                                               |
| ------------- | ------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------ |
| `apps/api`    | HTTP et persistance métier                                          | NestJS, Prisma, PostgreSQL | Sessions, inscription, connexion et amorçage initial sous les conditions de la section 5.1 |
| `apps/mobile` | Racine produit minimale et entrées de qualification Expo distinctes | React Native, Expo         | Diagnostics HTTPS et E2EE expérimentaux                                                    |

Les preuves Android 3C3 et 3C4 concernent leurs candidates Initialization HTTPS Android Debug avec Hermes sur émulateur. Les campagnes iOS de transport et de runtime standard couvrent leurs propres bancs. J2-D.3.2 qualifie l’amorçage du premier appareil sur sa Release Initialization de simulateur avec des données synthétiques. La qualification de production et celle sur appareils physiques restent ouvertes. [Périmètre du verrou iOS](../development/technical-watchpoints.md#pv-02--verrou-métier-ios) · [Périmètres natifs](../development/mobile-qualification-prerequisites.md) · [Preuves HTTPS](../development/native-https-foundation.md)

Le lancement public vise Android et iOS simultanément. Le client Web destiné aux utilisateurs est différé après la V1. Les besoins d'Android et d'iOS priment dans la conception, qui préserve l'indépendance du client mobile vis-à-vis du futur client Web. L’administration Web et les outils de modération mobiles font partie du périmètre fonctionnel de lancement. [Priorité mobile](../product/design-system.md#5-mobile-first-et-plateformes) · [Périmètre de lancement](../product/project-overview.md#171-première-version-publique)

### 2.2. Packages partagés

Les packages portent des responsabilités autonomes. Les contrats, la validation et les capacités cryptographiques compilent leurs sorties TypeScript pour leurs consommateurs. Bunny UI est réservé au mobile. Son export public délimite la présentation générique et ses contrôles protègent cette frontière. Metro consomme directement ses sources TS et TSX.

| Package          | Responsabilité                                    | Statut                                                            |
| ---------------- | ------------------------------------------------- | ----------------------------------------------------------------- |
| `contracts`      | Contrats et types partagés                        | Présent ; contrats de publication du coffre                       |
| `bunny-ui`       | Design system React Native                        | Présent ; sources consommées directement par le mobile            |
| `validation`     | Schémas de validation partagés                    | Présent ; e-mail, inscription, connexion et publication du coffre |
| `crypto/core`    | Modèle cryptographique indépendant                | Présent ; fondations                                              |
| `crypto/engine`  | Intégration du protocole cryptographique          | Présent ; évaluation expérimentale                                |
| `crypto/storage` | Stockage local sécurisé                           | Frontière envisagée                                               |
| `crypto/backup`  | Sauvegarde et restauration cryptographiques       | Présent ; composants expérimentaux                                |
| `crypto/devices` | Gestion des identités et associations d'appareils | Frontière envisagée                                               |

Le package `config` est reporté tant qu'un besoin réel de partage ne le justifie pas.

Les packages ne doivent pas être créés uniquement pour remplir une arborescence.

## 3. Stack technique retenue

### Backend

- Node.js 24 LTS.
- NestJS.
- TypeScript.
- Prisma.
- PostgreSQL.
- Redis lorsque des besoins concrets le justifieront.

PostgreSQL constitue la source de vérité des données persistantes du serveur.

Redis pourra être introduit pour la présence, le cache, la limitation de débit, les files de traitement et d'autres besoins de performance.

Le [jalon 4.4A](../development/http-email-registration.md) ajoute une identité e-mail vérifiée distincte de l’identifiant stable du compte et une intention temporaire de vérification, finalisée atomiquement avec le vérificateur serveur. Cette primitive interne ne crée ni session, ni coffre, ni autorisation d’appareil ; le parcours public d’inscription est ajouté par [4.4C2A](../development/http-email-registration.md), sans connexion HTTP. Le [jalon 4.4B](../development/http-initial-device-bootstrap.md) ajoute une composition interne pour publier le premier coffre et autoriser son appareil dans un commit PostgreSQL unique, avec mot de passe vérifié et association durable aux reçus.

Dans la cible J1, le client dérive deux secrets par domaines distincts et ne transmet que la branche d’authentification. Le domaine auth possède le credential, le cycle de session et les preuves temporaires. Le domaine coffre possède formats, publication et reçu. La coordination conserve un verrou de compte et une transaction unique lorsque l’opération traverse les deux domaines. Le partage de capacité Argon2id couvre les consommateurs réellement coexécutables et les ressources natives. Le calcul du coffre et les interfaces de session restent derrière les capacités applicatives mobiles. [Contrat d’authentification](../security/authentication-j1.md) · [Plan J1](../development/j1-foundations.md)

### Mobile

- React Native.
- TypeScript.
- Expo.
- Expo Development Builds.

Expo Go ne constitue pas l'environnement de référence pour les fonctionnalités nécessitant des modules natifs cryptographiques.

### Monorepo

- pnpm Workspaces.
- Organisation `apps/` et `packages/`.
- Turborepo éventuellement plus tard, lorsque le volume de projets justifiera son introduction.

### Qualité et tests

- TypeScript strict.
- ESLint.
- Prettier.
- Vitest pour les packages, le backend et le mobile.
- Jest avec `jest-expo` envisagé pour les tests spécifiques à Expo.
- Playwright envisagé pour les tests de parcours web.
- Tests sur appareils réels pour les fonctionnalités natives sensibles.

## 4. Organisation du monorepo

Les conventions communes à l’API et au mobile sont définies dans [l’ADR-005 accepté](decisions/005-monorepo-organization.md).

Le workspace compte deux applications, cinq packages compilés et un package consommé depuis ses sources. Les capacités natives Expo et les bancs de qualification se trouvent dans `apps/mobile`. L’API possède son schéma Prisma et ses migrations.

```text
apps/
├── api/                      # HTTP, persistance PostgreSQL et scripts propres à l’API
└── mobile/                   # produit, modules natifs, scripts mobiles et qualification
packages/
├── bunny-ui/
├── contracts/
├── validation/
└── crypto/
    ├── core/
    ├── engine/
    └── backup/
scripts/                      # supervision, préparation et tests de l’outillage transversal
```

[Frontières et organisation des tests](decisions/005-monorepo-organization.md#convention-retenue)

## 5. Architecture backend

### 5.1. Monolithe modulaire

Le backend NestJS partage un pipeline HTTP, un guard de politique d’entrée, un guard de session avec exemption publique explicite et un filtre assaini. Les routes servent la liveness, la lecture et la révocation de la session courante, l’inscription, la connexion et l’amorçage initial. L’inscription exige une configuration complète. La connexion et l’amorçage HTTP sont désactivables et leur activation est interdite en mode production. Les contrôleurs délèguent à des capacités applicatives étroites. Le TLS public, l’exploitation des mesures anti-abus et l’autorisation E2EE restent à qualifier. [Sessions](../development/http-sessions.md), [inscription](../development/http-email-registration.md), [connexion](../development/http-login.md), [amorçage](../development/http-initial-device-bootstrap.md).

Les domaines envisagés comprennent notamment :

- Identité et comptes.
- Authentification et sessions.
- Profils.
- Découverte.
- Relations et demandes de contact.
- Lettres.
- Messagerie instantanée.
- Petits mots.
- Médias.
- Espaces partagés.
- Modules collaboratifs.
- Notifications.
- Gestion des appareils.
- Sauvegardes cryptographiques.
- Modération.
- Administration.

Ces domaines ne doivent pas devenir automatiquement des services indépendants.

Ils restent des modules d'un même backend tant qu'une raison technique ou opérationnelle ne justifie pas leur séparation.

La double authentification classique obligatoire des comptes ordinaires n'est pas prévue en V1. La double authentification est obligatoire pour les accès administratifs et de modération, y compris sur mobile.

### 5.2. Clean Architecture pragmatique

Domain, Application, Infrastructure et Presentation désignent des **responsabilités et des règles de dépendance**, pas quatre dossiers obligatoires dans chaque fonctionnalité.

- **Domain** : règles pures, invariants et types métier, indépendants de NestJS, Express, Prisma et des fournisseurs extérieurs.
- **Application** : orchestration des opérations, préconditions d’authentification et d’autorisation, coordination des capacités nécessaires.
- **Infrastructure** : transactions, repositories PostgreSQL, client Prisma, pools et adaptateurs de services externes.
- **Presentation** : contrôleurs, guards, parsing et validation HTTP, projection des réponses et traitement assaini des erreurs.

Une classe peut combiner explicitement orchestration et transaction lorsque les séparer n’apporterait aucune frontière utile : les compositions internes `PostgresReauthentication` et `PostgresInitialDeviceBootstrap` conservent ainsi leurs garanties atomiques. Elles sont du code applicatif dépendant de PostgreSQL, et ne sont pas présentées comme un domaine pur.

Les fonctions pures restent des fonctions. Les contrôleurs reçoivent des capacités applicatives étroites et ne consultent ni Prisma ni les repositories privilégiés. Les entités internes ne sont pas retournées directement : le DTO de session est projeté explicitement.

### 5.3. Organisation effective et composition NestJS

```text
apps/api/
├── scripts/                    # compilation, démarrage, environnement et outils PostgreSQL/TLS
├── src/
│   ├── app.module.ts, application.ts, config.ts, main.ts
│   ├── http-error-filter.ts     # traduction globale des erreurs HTTP
│   ├── http-transport.ts        # installation du filtre et des protections HTTP
│   ├── auth/
│   │   ├── password-verifier.ts
│   │   ├── registration/        # identité, inscription HTTP, adaptateurs et budgets
│   │   ├── login/               # connexion et limites de validation
│   │   ├── sessions/            # jetons, règles, repository et transport de session
│   │   └── reauthentication/    # intention et composition transactionnelle
│   ├── vault/                   # persistance et publication du coffre
│   │   └── bootstrap/           # amorçage unique, transport et transaction complète
│   └── shared/
│       ├── database/            # propriétaire Prisma/pool et module de composition
│       └── http/                # politique de lecture HTTP et contrôle d’entrée
├── tests/
│   ├── unit/{auth,vault,shared}/
│   ├── architecture/
│   ├── integration/
│   │   ├── persistence/{auth,vault,shared}/
│   │   └── http/                # Nest/PostgreSQL réels et qualification ESM
│   └── support/                 # bases dédiées, bancs, oracles et fixtures partagées
├── generated/prisma/            # client généré, ignoré par Git
└── prisma/                      # schéma et migrations existantes
```

Les sous-dossiers d’authentification regroupent des responsabilités déjà implémentées ; `password-verifier.ts` reste directement dans `auth` car un dossier pour ce seul fichier serait superflu. `VaultModule` compose l’amorçage HTTP et sa configuration.

`AppModule` compose une unique instance dynamique de `DatabaseModule`, la transmet explicitement à `SessionModule`, `LoginModule`, `RegistrationModule` et `VaultModule`, puis enregistre les guards globaux d’entrée et d’authentification. `DatabaseModule` possède le seul fournisseur `Database`, lequel ferme le client Prisma et son pool via le cycle de vie Nest. Aucun module global, singleton de base caché ou client créé par contrôleur. `SessionModule` exporte uniquement `SessionHttpService`, jamais `Database` ; sa factory limite le repository aux opérations nécessaires au transport. `RegistrationModule` compose une capacité HTTP étroite avec les ports SMTP et de compromission, ainsi que des budgets/baux PostgreSQL partagés ; il n’exporte aucun repository. La finalisation reste dans `PostgresEmailRegistration`. Les modules Nest organisent l’injection et les politiques HTTP, sans imposer Nest aux fonctions internes ni aux packages.

Les noms de fichiers restent en kebab-case, les classes en PascalCase, les fonctions et variables en camelCase. Les suffixes `.controller.ts`, `.module.ts` et `.guard.ts` identifient les composants Nest ; `postgres-` distingue le code lié à PostgreSQL. Les imports relatifs NodeNext utilisent `.js` et `import type` distingue les dépendances de types. Aucun barrel `index.ts` n’est ajouté au backend ; les entrées publiques existantes des packages partagés sont conservées.

#### Frontières de qualification API

- **Application commune.** `src/` contient les routes NestJS, les politiques et les transactions réellement exercées. Le récepteur Initialization assemble cette même application via `createHttpApplication`. L’adaptateur d’envoi SMTP du domaine inscription fait partie de l’application.
- **Configuration d’environnement.** `src/config.ts` et l’adaptateur TLS utilisé par `src/main.ts` encadrent le profil de qualification. Les scripts préparent les cibles PostgreSQL et les certificats dédiés. Les contrôles d’origine, les protections HTTP et les verrous d’activation continuent de s’appliquer dans le périmètre de chaque profil.
- **Bancs externes.** Le récepteur, ses témoins HTTP, l’oracle `initialization-state.sql`, les fixtures de session et d’inscription et le puits SMTP expérimental résident dans `tests/support/`. Les pilotes et preuves propres à Android et iOS restent dans la qualification mobile. Le banc dépend de l’API compilée et fournit ses propres témoins. Les bancs et `smtp-server`, réservé au développement, restent hors du graphe d’exécution standard. [Supports de qualification API](../../apps/api/tests/support/) · [Recette HTTPS et Apple](../development/native-https-foundation.md)

Les tests techniques et les intégrations réelles sélectionnent leurs propres suites et réutilisent ces supports selon le besoin. La responsabilité et le sens des dépendances déterminent les emplacements. [Tests et extension](#55-tests-et-extension)

### 5.4. Dépendances et abstractions

Une interface ou un port se justifie pour une dépendance extérieure, une frontière de confiance ou un besoin de test significatif. Les ports existants de transport e-mail, liste de compromission, aléa et KDF remplissent ce rôle. Il n’existe aucune obligation d’ajouter une interface devant chaque repository ou une classe injectable devant chaque règle pure. Le service de session reçoit un `Pick` de deux opérations du repository ; le type structurel de durée de session ne dépend plus du modèle Prisma. Le type `PreparedPasswordChange`, partagé avec la réauthentification, est défini indépendamment du repository et y reste réexporté pour conserver son contrat.

Dépendances effectives des workspaces :

```text
api ────────> contracts, validation, crypto-backup
mobile ─────> contracts, validation, crypto-engine, crypto-backup, SDK OpenE2EE
crypto-engine ──> crypto-core, SDK OpenE2EE
validation ──> contracts, Zod
crypto-backup ──> bibliothèques cryptographiques et de sérialisation
contracts, crypto-core ──> aucun autre workspace
```

Les packages ne dépendent pas des applications ni de Nest, Express ou Prisma. `crypto/core` ne dépend pas du SDK. Le mobile de diagnostic utilise encore directement certaines entrées publiques du SDK et des vecteurs JSON de qualification des packages ; cela décrit une fondation expérimentale, pas un parcours produit terminé. Cette exception existante n’est pas étendue par ce jalon.

Au sein de l’API, le parcours `vault/bootstrap` possède l’activation initiale et le reçu. Son orchestrateur PostgreSQL appelle les capacités existantes de vérification du mot de passe, de session et du coffre dans le même périmètre transactionnel. La persistance générale du coffre reste indépendante du login HTTP et de la composition Nest de session. La réauthentification appelle aussi les capacités de session et de coffre. Le filtre global `src/http-error-filter.ts` traduit les erreurs métier à la frontière publique. `src/http-transport.ts` l’installe avec les protections HTTP. Les domaines utilisent les capacités de `shared`, qui garde son indépendance. Les cycles sont contrôlés par un test du graphe des imports locaux, types et entrées des packages compris. Les appels directs à une capacité transactionnelle d’un autre domaine sont réservés aux compositions internes déjà identifiées, avec préconditions d’autorisation explicites. Les contrôleurs délèguent l’accès aux données.

### 5.5. Tests et extension

- `pnpm test` : tests rapides des packages et du mobile, et `tests/unit` et `tests/architecture` de l’API, sans connexion PostgreSQL. La suite API contrôle aussi les frontières d’import et l’affectation de chaque fichier de test à une seule suite.
- `test:persistence` de l’API : `tests/integration/persistence`, PostgreSQL 18.7 réel, migrations historiques, concurrence, rollback et idempotence.
- `test:http` de l’API : build propre puis `tests/integration/http`, serveur Nest réel, PostgreSQL réel, import de tous les modules ESM émis, démarrage et arrêt par SIGTERM.
- `tests/support` fournit les auxiliaires partagés. Les fixtures d’une seule famille restent auprès de ses suites et les vecteurs cryptographiques auprès de leurs formats. [Conventions](decisions/005-monorepo-organization.md#convention-retenue)

Les schémas aléatoires sont créés uniquement dans la base locale dédiée `bunny_talks_test`, puis supprimés. Les garde-fous existants restent en place. Le build nettoie seulement `apps/api/dist` avant compilation afin de retirer les anciens chemins ; il émet `dist/src` et `dist/generated/prisma`, sans tests.

Pour une nouvelle route, composer explicitement dans le module fonctionnel les méthodes, le parseur borné et la politique corps/query, puis valider les données avec les schémas Zod et les pipes natifs Nest. Les protections globales restent indépendantes : en-têtes sûrs, refus des en-têtes ambigus, timeouts, erreurs et politique proxy. Les routes sans entrée utilisent `jsonBodyPolicy()` puis `noInputPolicy(...)`. Les routes JSON sensibles appliquent la politique exacte de méthode et chemin. Le corps est limité à 8 Kio. Les quatre POST de cycle de session admettent 1 Kio et les deux routes d’amorçage 192 Kio. Le parsing et la politique d’entrée précèdent l’authentification. Le guard global `HttpInputGuard` refuse un handler dont aucun middleware d’entrée n’a accepté la requête, même public. `acceptHttpInput` constate ce passage ; il ne valide aucun schéma et n’accorde aucune identité. Pour une route avec corps, il ne remplace jamais un schéma et un pipe de validation. Le contrôle de schéma reste à examiner dans chaque nouvelle route.

Les suites HTTP conservent les témoins historiques de casse, de slash final et de requête HEAD pour la liveness et la session. Elles exercent aussi une fixture de pipe de validation Nest avec un schéma partagé, distincte des routes actives. Les routes JSON sensibles ont des contrôles de méthode et de chemin explicites. [Suites d’intégration HTTP](../../apps/api/tests/integration/http)

Les manifests exposent les entrées de packages construites sous `dist`. Metro redirige l’entrée UMD de `jsonc-parser` 3.3.1 vers l’ESM fourni par le même package. Les contrôles d’architecture suivent les chemins qu’ils modélisent. Les exports Metro et les campagnes natives établissent la résolution JavaScript et l’autolinking dans leurs périmètres respectifs. [ADR-005](decisions/005-monorepo-organization.md) · [Audit des usages et dépendances](../audits/README.md#revues-archivées)

## 6. Architecture des communications

Les communications privées utilisent un chiffrement de bout en bout.

Le backend assure notamment :

- L'authentification des utilisateurs.
- Le routage des messages chiffrés.
- La gestion des appareils.
- La distribution des enveloppes chiffrées.
- La persistance des messages chiffrés selon les règles de conservation.
- Les accusés de réception.
- Les notifications.
- La gestion des pièces jointes chiffrées.

Le backend ne doit pas posséder les clés permettant de déchiffrer les communications privées.

### 6.1. Canaux distincts

Les trois canaux restent séparés :

- Lettres.
- Chat.
- Petits mots.

Une boîte de réception globale pourra agréger leurs événements sans fusionner leurs historiques.

Le cycle de vie d'un Petit mot dépend de la réciprocité des accusés de lecture. La prise en compte de la première consultation, la coordination multi-appareils et la confidentialité de l'expiration restent à concevoir et qualifier. Une copie volontairement conservée dans Souvenirs communs reste liée à l'original pour permettre la suppression pour tous après expiration. [Échéances](../product/project-overview.md#74-petits-mots) · [Règles de conservation](../security/encrypted-archive-and-recovery.md#2-contenu-de-larchive-personnelle)

### 6.2. Distribution multi-appareils

Les appareils de confiance d'un même compte partagent une identité cryptographique durable. Chaque appareil conserve ses propres identifiants d'enregistrement, sessions, préclés et clés locales de stockage lorsque le protocole l'exige.

Un compte peut disposer au maximum de cinq appareils de confiance.

Un appareil supplémentaire s'authentifie puis obtient une autorisation individuelle par lien e-mail à usage unique lié à sa demande, avant tout accès aux données protégées. Il peut ensuite déverrouiller localement le coffre avec le mot de passe et restaurer l'identité sans ancien appareil. Une archive chiffrée indépendante des sessions de transport est à étudier pour l'historique ; sa conception et sa récupération ne sont pas démontrées. Le transfert par QR code est facultatif et reporté. Le premier appareil d’un compte jamais initialisé suit l’amorçage 4.4B : e-mail déjà vérifié à l’inscription, session valide et mot de passe récent, sans seconde preuve e-mail automatique. Une perte totale d’appareils ne réouvre jamais cet amorçage.

Dans le parcours de perte totale choisi explicitement, tous les anciens appareils sont révoqués après réussite de la récupération cryptographique et activation sécurisée du nouvel appareil. [Règle de récupération](../security/encrypted-archive-and-recovery.md#6-récupération-après-perte-de-tous-les-appareils)

La distribution des messages doit tenir compte :

- Des appareils du destinataire.
- Des autres appareils autorisés de l'expéditeur.
- Des sessions cryptographiques propres à chaque paire d'appareils.

Le modèle précis de distribution reste à définir et à valider avec le moteur évalué ; aucun choix de protocole pour la production n'est définitif.

### 6.3. Médias

Les médias privés sont chiffrés localement avant leur transmission.

Le serveur conserve uniquement les fichiers chiffrés et les informations techniques nécessaires à leur distribution.

Les URL publiques permanentes ne sont pas autorisées pour les médias privés.

## 7. Architecture mobile

L’organisation effective, les frontières et les limites de la fondation de diagnostic sont décrites dans [l’architecture mobile](../development/mobile-architecture.md).

L'application mobile doit séparer les responsabilités de présentation, de logique applicative et d'accès aux services.

Les composants visuels ne doivent pas contenir directement :

- Les règles métier.
- La logique cryptographique.
- Les accès directs à la base locale.
- Les détails de communication avec l'API.

Les fonctionnalités cryptographiques et de stockage sécurisé sont accessibles par des interfaces dédiées.

Cette séparation doit permettre de tester les comportements sans dépendre systématiquement de l'interface graphique.

#### Principes durables de l'interface produit

Les composants propres à une fonctionnalité restent dans leur domaine. Présentation, logique applicative et infrastructure gardent des frontières explicites. L'interface privilégie la composition et regroupe les éléments selon leurs responsabilités concrètes.

Le design system transversal fournit la configuration graphique, les éléments d'interface communs et les ressources partagées. Il reste indépendant des domaines, des services et de la composition applicative. Sa réalisation suit les besoins des écrans, selon les conventions du monorepo. [Architecture du design system](../product/design-system.md#3-architecture-du-design-system) · [ADR-005](decisions/005-monorepo-organization.md)

`InitialDeviceQualificationApp` et les autres écrans de qualification restent expérimentaux et ne constituent pas des modèles d'organisation de l'interface produit.

### 7.1. Stockage local

Le stockage local doit prendre en charge :

- Une base de données chiffrée.
- La protection des clés avec iOS Keychain et Android Keystore.
- La protection des caches temporaires.
- La synchronisation des données.
- La gestion des données après déconnexion.

Aucun contenu privé ne doit être conservé durablement en clair après déconnexion.

Les détails de la stratégie de nettoyage et de restauration restent à définir.

## 8. Packages cryptographiques

La cryptographie est isolée dans des packages réutilisables.

Les listes suivantes décrivent les responsabilités visées. Elles ne signifient pas que toutes ces capacités sont déjà implémentées ; les statuts actuels figurent dans la section 2.2.

### `crypto/core`

Responsabilité :

- Modèle d'identité cryptographique.
- Modèle d'identité d'appareil.
- Modèle des sessions.
- Types et interfaces indépendants du protocole.
- Invariants de sécurité.
- Contrats des opérations cryptographiques.

Ce package ne doit pas dépendre de NestJS, Prisma, React Native ou d'un SDK cryptographique particulier.

### `crypto/engine`

Responsabilité :

- Adaptation du protocole retenu.
- Gestion des opérations cryptographiques.
- Gestion des sessions.
- Encapsulation du SDK choisi.

La racine de `crypto-engine` expose la validation des paires brutes. L’entrée `/open-e2ee` porte l’adaptation à la candidate expérimentale de l’[ADR-003](decisions/003-open-e2ee-evaluation.md). Les types et formats de stockage liés au SDK restent expérimentaux. [Entrées du moteur](decisions/001-crypto-packages.md#entrées-du-moteur-acceptées-au-lot-5) · [Conditions avant la messagerie et tout nouveau consommateur Argon2id concurrent](decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents)

### `crypto/storage`

Responsabilité :

- Persistance des données cryptographiques.
- Stockage sécurisé des clés.
- Gestion des sessions locales.
- Intégration des mécanismes natifs iOS et Android.

### `crypto/backup`

Responsabilité :

- Création des sauvegardes chiffrées.
- Restauration.
- Gestion des versions du format.
- Gestion des suppressions et des snapshots.

La racine de `@bunny-talks/crypto-backup` expose les [enveloppes de clé maîtresse V1](../security/key-envelopes-v1.md), le [coffre authentifié à deux enveloppes](../security/account-vault-v1.md), son réenveloppement local et le [codec de récupération](../security/recovery-payload-v1.md). Le package fonctionne indépendamment du moteur de messagerie. La création utilise le descripteur du credential V1. La reconnaissance de l’identité, la fraîcheur, l’autorisation des appareils et le parcours de restauration relèvent des compositions applicatives. Les formats du coffre direct restent documentés à titre historique. [Architecture cible](../security/recovery-vault-architecture.md)

### `crypto/devices`

Responsabilité :

- Association d'un nouvel appareil.
- Autorisation individuelle des appareils.
- Révocation.
- Gestion des identités d'appareils.
- Coordination des opérations multi-appareils.

Les frontières exactes entre ces packages pourront évoluer après validation du protocole.

### 8.1. Laboratoires cryptographiques

Les preuves actuelles sont produites par les suites de packages et les entrées de qualification du mobile. Une application de laboratoire distincte reste une possibilité si de nouveaux scénarios la justifient. [Bancs et preuves](../audits/README.md#revues-archivées)

## 9. Contrats et validation

### Contracts

Le package `contracts` contient les structures échangées entre applications.

Exemples :

- Requêtes API.
- Réponses API.
- Événements temps réel.
- Notifications.
- Formats d'échange.

Il ne contient pas les entités internes du domaine ni les modèles Prisma.

### Validation

Le package `validation` utilise Zod.

Il contient les schémas de validation partagés entre le backend et le mobile.

Les validations de format et de structure sont distinctes des règles métier.

Une donnée valide syntaxiquement n'est pas nécessairement autorisée fonctionnellement.

## 10. Notifications et temps réel

Les communications temps réel devront prendre en charge :

- Distribution des messages.
- Présence, si activée.
- Accusés de réception.
- Synchronisation multi-appareils.
- Mise à jour des états de lecture.
- Événements des espaces partagés.

Les notifications push utilisent APNs et FCM.

Les contenus privés doivent être transmis sous forme d'enveloppes chiffrées et déchiffrés localement.

Le protocole précis de transport temps réel reste à définir.

## 11. Données et persistance

PostgreSQL constitue la source de vérité du serveur.

Les données sont organisées selon les responsabilités métier.

Le serveur doit distinguer :

- Données de compte.
- Profils et relations.
- Métadonnées de distribution.
- Messages chiffrés.
- Médias chiffrés.
- Appareils et clés publiques.
- Données des espaces partagés.
- Données de modération.
- Préférences et notifications.

Les informations sensibles ne doivent pas être exposées dans les logs.

Le schéma Prisma est construit progressivement, après stabilisation des modèles fonctionnels et cryptographiques nécessaires. La [fondation 4.2A](../development/postgresql-prisma-foundation.md) et le [repository transactionnel 4.2B](../development/transactional-vault-repository.md) couvrent le stockage du coffre, les révisions et reçus ; les règles pures restent dans les packages indépendants de Prisma et NestJS. Les services d'authentification et d'autorisation devront imposer leurs préconditions avant toute exposition.

## 12. Internationalisation

L'architecture prévoit dès le départ :

- Français et anglais.
- Langue d'interface indépendante de la langue des contenus.
- Choix de la langue d’interface conservé par installation, avec suivi du système et repli anglais selon le [cahier des charges](../product/project-overview.md#141-langue-de-linterface).
- Traduction des textes système, notifications et communications officielles.
- Déclaration des langues parlées ou comprises.

Les contenus des utilisateurs ne sont pas traduits automatiquement sans consentement.

## 13. Tests et qualité

Les tests doivent couvrir plusieurs niveaux.

**Tests unitaires**

- Logique métier.
- Validation.
- Règles de domaine.
- Comportements cryptographiques isolés.

**Tests d'intégration**

- Persistance.
- API.
- Interactions entre modules.
- Gestion des appareils.
- Distribution des messages.

**Tests natifs**

- Keychain.
- Keystore.
- Stockage chiffré.
- Modules cryptographiques natifs.
- Comportement sur iOS et Android.

**Tests de bout en bout**

- Parcours utilisateurs.
- Inscription.
- Relations.
- Correspondance.
- Espaces partagés.
- Récupération de compte.

**Tests cryptographiques spécifiques**

- Vecteurs de tests officiels.
- Interopérabilité.
- Tests de rejeu.
- Messages désordonnés.
- Perte et restauration de sessions.
- Ajout et révocation d'appareils.
- Tests de charge et de mémoire.

Les tests et les bancs de qualification doivent rester réutilisables au fil des évolutions techniques. Leurs environnements expérimentaux restent isolés du produit.

## 14. Déploiement et exploitation

La cible J1 conserve un monolithe NestJS et PostgreSQL dans une infrastructure compatible Docker Compose. Un reverse proxy fournit l’entrée publique de l’API métier. NestJS, PostgreSQL, diagnostics et supervision restent privés. La provenance est fournie uniquement par le pair mandataire qualifié et normalisée avant admission. TLS mobile obligatoire avec OkHttp et URLSession, validation des origines et protection adaptée des liaisons internes. Les profils expérimentaux et les environnements de preuve restent isolés de la future production.

La CI Linux réutilise les recettes de validation locales. La supervision locale utilise Grafana OSS, Loki, Prometheus et Alloy. Leur exploitation déployée relève de PV-06 et PV-12. Les logs JSON, métriques et interfaces standards restent indépendants de la logique métier. La disponibilité du collecteur n’est pas une précondition du service. Avant exposition, les sauvegardes serveur automatisées, chiffrées et indépendantes du serveur principal doivent être éprouvées en restauration isolée. Elles complètent le plan d’exploitation et ont un cycle distinct de l’archive utilisateur E2EE.

Bunny Talks possède sa chaîne de compilation et de qualification. GitHub Actions et Codemagic restent interchangeables pour le runtime iOS commun, avec des adaptateurs limités aux responsabilités propres aux fournisseurs. Codemagic est le fournisseur privilégié envisagé pour Apple après qualification réelle, notamment grâce à son quota personnel gratuit actuel. GitHub Actions reste une alternative de secours. La chaîne doit rester exploitable si les offres commerciales changent. Une preuve fonctionnelle transférable évite une double compilation systématique. Les conditions de transfert, la portée des mesures de performance, l’identité binaire et la disponibilité des machines sont précisées dans la procédure Apple. [Procédure et équivalence iOS](../development/native-https-foundation.md#exécuter-le-même-runtime-sur-codemagic)

Le choix d’hébergement, du mandataire et du dimensionnement dépend des mesures et du contexte de déploiement. Les preuves actuelles couvrent les profils locaux, les suites Linux hébergées et les campagnes Android et iOS documentées. [Frontières et sauvegardes](../development/j1-foundations.md#3-infrastructure-exploitation-et-preuves-continues) · [Limites déployées](../development/technical-watchpoints.md#pv-12--capacité-et-exploitation-déployée)

## 15. Décisions ouvertes

Les points suivants ne sont pas encore définitivement définis :

- Organisation détaillée des modules NestJS.
- Modèle de données PostgreSQL.
- Protocole WebSocket.
- Choix du fournisseur de stockage média.
- Choix définitif du SDK cryptographique pour la production.
- Modèle exact des identités et délégations cryptographiques.
- Détails du stockage local mobile.
- Infrastructure et hébergement.
- Paramètres des jobs et stratégie de déploiement au-delà de la CI générale J1.
- Architecture détaillée de l'application web.

Ces décisions doivent être documentées au moment de leur validation.

## 16. Principes architecturaux non négociables

1. Monolithe modulaire avant microservices.
2. Clean Architecture et indépendance du domaine.
3. Pas de logique métier dans les contrôleurs ou composants visuels.
4. Pas de dépendance du domaine envers les frameworks.
5. Pas de secrets serveur dans l'application mobile.
6. Pas d'accès serveur global aux contenus privés chiffrés.
7. Pas de cryptographie maison.
8. Code de laboratoire réutilisable en production.
9. Tests conservés et automatisés.
10. Évolution progressive sans complexité prématurée.
11. Confier aux bibliothèques, API natives et outils éprouvés leurs responsabilités documentées. Bunny Talks garde les règles métier, les invariants de sécurité et de durabilité et les limites de ressources. Chaque contrôle, état ou abstraction ajouté répond à un besoin concret et proportionné. Rechercher des garanties équivalentes entre plateformes en respectant les mécanismes propres à chacune.

### Critères de conception et de revue

1. Quel risque concret ou besoin réel justifie ce mécanisme ?
2. Une dépendance existante assure-t-elle déjà cette responsabilité ?
3. La garantie supplémentaire est-elle démontrable et proportionnée ?
4. Existe-t-il une solution plus simple et maintenable ?
5. Quelles régressions la modification peut-elle introduire dans les composants voisins ?
6. Les anciens chemins et diagnostics devenus inutiles sont-ils effectivement retirés ?

Observer le comportement réel avant d’intervenir et corriger la cause établie. Prévenir les régressions par des responsabilités claires, des invariants simples et des tests ciblés. Évaluer la sécurité par la portée des garanties et de leurs preuves. Un changement de garantie ou l’acceptation d’un risque résiduel requiert un arbitrage explicite, y compris lors d’une simplification.
