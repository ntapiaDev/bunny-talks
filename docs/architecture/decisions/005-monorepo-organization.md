# ADR-005 — Organisation commune de l’API et du mobile

**Accepté le 2 décembre 2026 après revue du lot 3.** Les domaines se trouvent directement sous `src`. Le développeur a accepté la mise en œuvre du lot 4A après revue du commit `4380e56`. [Suivi de l’audit](../../audits/README.md#revues-archivées)

## Organisation observée

Répertoires pertinents avant les déplacements du lot 3. Les branches regroupent les responsabilités déjà présentes dans le dépôt.

```text
apps/api/
  src/
    main.ts, application.ts, app.module.ts, config.ts
    auth/{login,registration,sessions,reauthentication,bootstrap}/
    vault/
    shared/{database,http}/
    qualification-tls-files.ts
  tests/
    unit/{auth,vault,shared}/
    persistence/{auth,vault,shared}/
    http/
    support/
apps/mobile/
  index.ts, app.config.ts, metro.config.js
  src/
    product/App.tsx
    composition/{session-*,http-composition,initial-device-*,bootstrap-operation-*}.ts
    infrastructure/{session,http,crypto}/
  tests/
    30 fichiers Vitest à plat
    qualification/{android,ios,initialization,tooling}/
  qualification/{android,ios,initialization}/
  modules/application-https/{android,ios}/
packages/
  contracts/src/{session,vault-publication}.ts
  validation/{src/schemas,tests}/
  crypto/{core,engine,backup}/{src,tests}/
```

| Frontière                            | Différence justifiée                                                                                                                                                                                                             | Incohérence à traiter à l’occasion d’une évolution                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Composition                          | `AppModule.register` assemble les modules Nest et une seule instance de module de base. Le mobile enregistre l’écran produit via `index.ts` et crée la façade d’amorçage dans un hôte de qualification détenu par le runtime.    | `src/composition` du mobile contient aussi les règles du journal, ses transitions et la persistance de session. Le nom masque les responsabilités à mesure que le dossier grandit. Réserver la composition aux points qui assemblent les capacités.                                                                                                                                                                                         |
| Authentification et session          | Le serveur authentifie, valide et révoque. Le mobile orchestre les transitions et conserve le Bearer dans SecureStore. La séparation serveur entre login, inscription et sessions répond aux routes et préconditions distinctes. | Les fichiers mobiles de session sont répartis entre `composition` et `infrastructure/session`. Le serveur place les tests de session et de login dans `unit/auth` sans distinction de sous-domaine. Un vocabulaire `auth`, `login`, `registration`, `sessions` facilite le repérage sans fusionner les politiques des deux côtés.                                                                                                           |
| Premier appareil et coffre           | La façade et l’UI mobile gèrent saisie, découverte, confirmation et reprise. Le serveur arbitre l’autorisation et la publication dans une transaction qui traverse compte, appareil et coffre.                                   | L’API compose `auth/bootstrap/postgres-initial-device-bootstrap.ts` depuis `vault/vault.module.ts`. Sur mobile, `initial-device-*` et `bootstrap-operation-*` décrivent le même parcours côté application. Donner un point d’entrée identifiable au parcours et garder les capacités propriétaires de chaque état. Le périmètre transactionnel doit être établi avant tout déplacement.                                                     |
| HTTP et persistance                  | Express/Nest protège l’entrée HTTP et Prisma porte les transactions PostgreSQL. Expo SQLite, SecureStore, OkHttp et URLSession possèdent leurs contraintes natives.                                                              | Des noms comme `http-composition` et `session-composition` regroupent parfois construction et comportement. Les préfixes `postgres-`, `expo-` et `native-` décrivent déjà une dépendance concrète. Les noms `workflow`, `controller`, `transport` et `persistence` doivent continuer à annoncer la responsabilité réelle.                                                                                                                   |
| Tests et qualification               | L’API a trois commandes aux prérequis distincts. Le mobile lance Vitest sans build natif et sépare Python, Kotlin et Gradle. Les pilotes de preuve et leurs fixtures ne suivent pas le cycle des composants produit.             | Les tests mobiles à plat présentaient ensemble contrat, UI, SQLCipher et banc réseau. L’API a aussi des vérifications transversales sous `unit/shared`, des supports de qualification dans `tests/support` et des tests de coffre sous auth. Le cas de préparation de publication a été reclassé sous `unit/vault`.                                                                                                                         |
| Contrats et contrôle des dépendances | `contracts` porte les DTO, `validation` leurs schémas et `crypto` les primitives composées, formats et intégrations expérimentales. Les résolveurs des deux applications diffèrent.                                              | Les deux contrôles AST parcourent les imports locaux avec des résolutions et des périmètres différents. Celui de l’API suit les entrées workspace. Le contrôle mobile vérifie l’ordre de l’aléa, l’isolation qualification et l’entrée standard. Les mêmes règles de direction peuvent être énoncées dans les deux applications. L’unification du code de parcours apporterait peu avant d’établir une véritable équivalence de résolution. |

Les notions communes sont une session, le coffre, l’appareil, la publication initiale et le reçu. Les schémas et DTO partagés définissent leur représentation réseau. Le serveur calcule le digest de publication via `node:crypto`, tandis que le mobile le calcule pour la préparation du DTO et pour la relecture locale. Un même vecteur de compatibilité peut contrôler les octets et le Base64url aux deux frontières, tout en gardant les fournisseurs adaptés à chaque runtime. Les états mobiles `prepared` et `emission-uncertain` décrivent un journal local, tandis que `pending` peut qualifier une session ou une réservation selon son type. Une convention de nommage doit conserver ce contexte plutôt que fusionner des états qui n’ont ni le même propriétaire ni le même cycle de vie.

## Convention retenue

```text
apps/<application>/
  scripts/                         # outillage propre à l’application
  src/
    <entrées et assemblage propres à la plateforme>
    auth/{sessions,login,registration,...}/
    vault/{bootstrap,...}/
    shared/{http,...}/
  tests/
    unit/<domaine>/
    integration/<frontière>/       # si des intégrations locales en ont besoin
    architecture/                  # si le lanceur les sélectionne à cet emplacement
    qualification/<responsabilité>/ # quand l’application possède ces bancs
```

Chaque domaine s’ouvre directement sous `src`. Les adaptateurs propres à un domaine restent près de lui. `shared/<responsabilité>` exige des usages transversaux réels. Le code de composition assemble les capacités au point d’entrée ou dans le domaine. Un dossier apparaît lorsqu’il contient une responsabilité nécessaire. Les composants React suivent le domaine qu’ils servent et le module Expo natif garde sa structure Kotlin et Swift.

Sur mobile, `src/app/` est réservé aux routes et layouts Expo Router. Les écrans métier restent près de leurs domaines et les composants d’interface génériques relèvent du design system. La composition et les capacités métier restent hors de l’arborescence des routes. [Architecture mobile J3](../../development/mobile-architecture.md#décisions-validées-pour-j3) · [Frontières du design system](../../product/design-system.md#33-frontières-et-réutilisation)

Les outils qui coordonnent plusieurs workspaces sont dans `scripts/` à la racine. Leurs tests sont dans `scripts/tests/unit/` et sont inclus dans `pnpm test` depuis la racine. `apps/api/scripts/` et `apps/mobile/scripts/` regroupent les outils propres à chaque application. Les pilotes, bancs et fixtures de qualification gardent leurs emplacements spécialisés. Les fichiers de configuration attendus par les outils, comme `apps/api/prisma.config.ts`, restent à la racine du workspace concerné.

### Organisation des tests

| Dossier                 | Responsabilité                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `tests/unit/`           | Règles métier et capacités techniques isolées.                                           |
| `tests/integration/`    | Intégrations réelles, persistance, workflows et frontières techniques.                   |
| `tests/architecture/`   | Dépendances et invariants architecturaux.                                                |
| `tests/qualification/`  | Pour le mobile, bancs, pilotes et scénarios spécialisés Android et iOS.                  |
| `tests/support/`        | Supports effectivement mutualisés.                                                       |
| `apps/mobile/tests/ui/` | Futurs tests d’interface produit. Comportements observables et interactions utilisateur. |

Conserver les suites existantes à leur emplacement tant que leur responsabilité le justifie. Créer les sous-domaines de `tests/ui/` au premier besoin. Les prérequis réels déterminent les sélections.

| Application | Commande           | Sélection                                                                                                                                                |
| ----------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API         | `test`             | `tests/unit` et `tests/architecture`, sans instance PostgreSQL                                                                                           |
| API         | `test:http`        | Compilation API puis `tests/integration/http`, avec PostgreSQL de test dédié                                                                             |
| API         | `test:persistence` | `tests/integration/persistence`, avec PostgreSQL de test dédié                                                                                           |
| Mobile      | `test`             | Suites Vitest d’architecture, unitaires, d’intégration et de qualification sous Node. Les contrôles Python, Groovy et natifs ont leurs propres lanceurs. |

Les tests de présentation privilégient les comportements observables avec les outils déjà disponibles. Réserver les simulations de hooks React existantes aux scénarios acceptés dans leur périmètre. Réutiliser les scénarios réels et leurs oracles lorsque le cycle de vie ou la plateforme fait partie de la garantie.

Une fixture propre à une famille reste dans son dossier `fixtures`. Le banc SQLCipher mobile est dans `tests/integration/vault/fixtures`, les fixtures des suites de qualification dans leurs dossiers de plateforme et les fixtures HTTP propres aux suites d’entrée et d’amorçage dans `tests/integration/http/fixtures` côté API. `tests/support` accueille l’infrastructure réutilisée entre suites et procédures, dont le garde et les accès PostgreSQL et les fixtures de login et d’inscription. Les vecteurs indépendants restent auprès du package qui définit leur format.

### Classement des nouveaux fichiers

1. Choisir le domaine propriétaire de la donnée ou de la décision. Classer une règle de session sous `auth/sessions`, une règle de publication sous `vault`. L’orchestration premier appareil coordonne les capacités de ces domaines au point où la précondition et le résultat sont vérifiables.
2. Nommer la responsabilité en anglais, par exemple `session-lifecycle`, `bootstrap-operation-record`, `publication-digest`. Employer `*.controller.ts` et `*.module.ts` pour les rôles Nest. Employer PascalCase pour les composants React. Utiliser un préfixe de fournisseur lorsqu’il matérialise un accès technique.
3. Placer un adaptateur auprès de son domaine s’il n’a qu’un consommateur fonctionnel. Placer les capacités réellement transversales sous `shared/<responsabilité>`, avec un nom plus informatif que `utils`. Conserver l’assemblage au point d’entrée de l’application ou du domaine.
4. Choisir le dossier de tests selon la garantie et la ressource nécessaire, puis le domaine. Un oracle pur de qualification appartient à `qualification` par sa responsabilité. Le serveur TLS réel se teste dans `integration/http`. Les fichiers purement auxiliaires restent près de leurs consommateurs ou dans `support` s’ils servent plusieurs suites. Les commandes de test existantes constituent le contrat de sélection.
5. Placer un type ou schéma dans les packages partagés quand il porte une frontière réellement commune. Garder les modèles de persistance et les erreurs propres au SDK dans leur adaptateur. Donner aux nouveaux exports un point d’entrée public stable et tester la compatibilité des octets ou DTO quand elle fait partie du contrat. Conserver les vecteurs publics indépendants près du format qu’ils caractérisent.

### Règles de dépendance

- Les applications et les packages consomment les exports documentés des autres packages. Les packages ne dépendent d’aucune application, et les deux applications ne s’importent pas mutuellement. La qualification peut importer les capacités de l’application et les vecteurs JSON publics de `tests/fixtures` dans les packages. L’entrée produit reste indépendante des bancs.
- À chaque évolution de frontière, rechercher les contrats, DTO, schémas, constantes et règles communs à l’API, au mobile et aux qualifications. Les producteurs de DTO réutilisent les types existants ou les infèrent du schéma propriétaire et vérifient les littéraux sortants avec `satisfies`. Valider à l’exécution aux frontières de décodage, où les entrées restent `unknown`. La revue vérifie les consommateurs réels, la distinction entre validation ergonomique et autorité métier, les codes publics et leurs effets sur les reprises. Toute mutualisation d’une garde cryptographique exige une preuve d’équivalence adaptée. [Contrat HTTP mobile](../../development/mobile-application-http.md#client-et-réponse)
- Les règles pures et les DTO dépendent de types et fonctions stables. La présentation invoque les opérations applicatives. Les I/O privilégiées restent dans des adaptateurs assemblés sous contrôle explicite. Les contrôleurs restent sans accès direct à Prisma ni aux repositories privilégiés. La racine mobile et les écrans n’obtiennent ni le Bearer ni les capacités brutes d’écriture du store.
- Les domaines consomment les capacités de `shared`. Ces capacités restent indépendantes des domaines et de l’assemblage applicatif. Elles peuvent dépendre de leur fournisseur, par exemple Prisma pour `shared/database`, Expo pour l’aléa ou le pont HTTPS mobile. Une dépendance vers un autre domaine passe par une capacité identifiée et des préconditions explicites. Dans l’API, les exceptions actuelles sont l’amorçage qui appelle les capacités désignées de l’authentification et la réauthentification qui appelle les capacités de préparation et de persistance du coffre. Sur mobile, le coffre utilise le workflow de session. Les vérifications d’autorisation, la propriété des stores et les transactions restent dans leurs domaines.
- Les points de composition et les adaptateurs globaux peuvent connaître les domaines qu’ils assemblent. Dans l’API, `src/http-error-filter.ts` traduit les erreurs métier à la frontière publique et `src/http-transport.ts` installe le filtre et les protections du transport. La politique de lecture HTTP reste dans `shared/http`. Côté mobile, `shared/http/http-composition.ts` assemble le client générique et son pont natif sans dépendance de domaine.
- Conserver les contrôles AST et les tests comportementaux aux frontières. Vérifier la résolution NodeNext ou Metro au point d’entrée réellement touché et l’autolinking avec ses preuves spécifiques. Pour les vérifications courantes, actualiser les sorties de packages dont les sources ont changé. [Vérifications quotidiennes](../../development/local-development.md#vérifications-quotidiennes-et-metro-initialization)

## Application au lot 4A

```text
apps/api/
  src/
    app.module.ts, application.ts, config.ts, main.ts
    http-error-filter.ts, http-transport.ts
    auth/{login,registration,sessions,reauthentication}/
    vault/
      bootstrap/                 # HTTP, limites et transaction du premier appareil
    shared/{database,http}/
  tests/
    architecture/
    unit/{auth,shared,vault}/
    integration/{http,persistence}/
    support/
apps/mobile/
  index.ts, app.config.ts, metro.config.js
  src/
    auth/sessions/               # workflow, persistance et SecureStore
    vault/
      vault-native-provider.ts
      bootstrap/                 # façade, journal, reçu, store SQLCipher et adaptateur SDK
    shared/{crypto,http}/        # aléa, coordination Argon2id et client HTTPS
    product/App.tsx
  tests/
    architecture/
    unit/{auth,crypto,http,vault}/
    integration/{http,vault}/
    qualification/{crypto,https,initial-device,tooling}/
  qualification/                # bancs, dont le fournisseur autonome de vecteurs Argon2id
  modules/application-https/{android,ios}/
```

| Choix mis en œuvre                                            | Justification et validation                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session-workflow.ts` et ses adaptateurs sous `auth/sessions` | Le workflow pilote la session. Les classifications d’erreurs HTTP communes au coffre et à la session vivent avec leur type dans `shared/http`.                                                                                                                                                        |
| `vault/bootstrap` dans les deux applications                  | L’amorçage possède le parcours de publication et le reçu. `VaultModule` assemble côté API le même orchestrateur PostgreSQL. Son accès aux capacités de session, à la vérification du mot de passe et à la persistance du coffre reste explicite. La transaction compte/appareil/coffre reste entière. |
| Façade et adaptateurs mobiles de bootstrap proches du journal | Le store et le filtrage des capacités OpenE2EE servent actuellement cet amorçage. Leur extraction vers un domaine plus général se justifiera par un autre consommateur. Les imports différés de la façade gardent le même ordre de démarrage.                                                         |
| Fichiers partagés par responsabilité                          | Aléa Expo, coordination de calcul et client HTTP sont transversaux. Le fournisseur natif du coffre reste dans `vault`. L’ancien fournisseur de vecteurs courts est consommé par la qualification et ses tests.                                                                                        |
| Contrôles de graphe conservés localement                      | L’API contrôle les accès des contrôleurs, le graphe workspace et les sélections des suites. Le mobile distingue les arêtes d’exécution du graphe utilisé pour les cycles et suit l’entrée produit jusqu’aux entrées workspace. Les exports Metro vérifient la résolution réellement utilisée.         |

Le regroupement réduit les recherches de fichiers sans changer les contrats ni ajouter de couches. Le code de transaction PostgreSQL, les entrées publiques des packages et les capacités brutes d’écriture conservent leurs frontières. Une évolution qui généraliserait le store, déplacerait des exports ou modifierait les échanges privilégiés demande une preuve de compatibilité et une décision distincte. [Inventaire et validations](../../audits/README.md#revues-archivées)
