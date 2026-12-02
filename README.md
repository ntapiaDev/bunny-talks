# Bunny Talks

Bunny Talks est une application sociale mobile consacrée à la correspondance, aux relations durables et aux espaces partagés. Elle n'est pas une application de rencontres amoureuses. Le projet est en développement ; les diagnostics cryptographiques restent expérimentaux et ne constituent pas une validation de production.

## Organisation

Le monorepo pnpm contient `apps/mobile` (Expo/React Native), `apps/api` (NestJS, Prisma et PostgreSQL) et des packages partagés : contrats, validation et composants cryptographiques `core`, `engine` et `backup`. Voir [l'architecture](docs/architecture/architecture-overview.md), [le mobile](docs/development/mobile-architecture.md) et [l'index documentaire](docs/README.md).

## Prérequis et démarrage local

Node.js 24.7 ou supérieur dans la branche 24, pnpm 10.34.9, Docker Compose pour PostgreSQL et, pour Android, un environnement Expo Development Build compatible. Depuis la racine :

```sh
pnpm install
pnpm --filter @bunny-talks/api prisma:generate
pnpm -r --if-present build
```

Préparer `apps/api/.env` à partir de [l’exemple](apps/api/.env.example). Après la [préparation PostgreSQL et la migration initiale](docs/development/postgresql-prisma-foundation.md), démarrer Docker Desktop et l’émulateur manuellement, puis lancer `pnpm dev:up` et conserver ce terminal. Utiliser `pnpm dev:status` et `pnpm dev:down` depuis un autre terminal.

Le [guide local](docs/development/local-development.md) décrit le profil de qualification isolé, les certificats durables et les cinq profils de build Android.

## Vérifications

Les imports entre packages du workspace résolvent leurs sorties `dist`. Après avoir modifié un package consommé par le mobile ou repris un workspace dont les sorties sont incertaines, reconstruire les dépendances du mobile avant ses validations. Une édition limitée aux tests peut réutiliser ces sorties tant que leurs sources sont identiques.

```sh
pnpm -r --filter '@bunny-talks/mobile^...' --if-present run build
pnpm --filter @bunny-talks/mobile test
```

Le sélecteur `^...` cible les dépendances en amont. Pour une validation limitée au moteur, `pnpm -r --filter '@bunny-talks/crypto-engine...' --if-present run build` actualise le moteur et ses dépendances.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm format:check
```

`pnpm test` exécute les suites Vitest des packages et du mobile ainsi que les tests unitaires et d’architecture de l’API. Les intégrations API s’exécutent avec `pnpm --filter @bunny-talks/api test:persistence` et `pnpm --filter @bunny-talks/api test:http`. Elles exigent une base de test PostgreSQL dédiée, avec les contrôles d’identité et de permissions prévus. [Sélections des suites](docs/architecture/decisions/005-monorepo-organization.md#convention-retenue) · [Préparation PostgreSQL](docs/development/postgresql-prisma-foundation.md)

L'[état courant](docs/development/current-milestone.md) indique les prochaines actions et les qualifications encore ouvertes.
