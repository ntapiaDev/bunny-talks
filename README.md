# Bunny Talks

**Créer des liens, partager des moments et construire des choses ensemble.**

Bunny Talks est une application sociale mobile dédiée aux relations à deux, amicales ou amoureuses. Elle favorise les rencontres volontaires, la correspondance et les expériences partagées. Ce n'est ni une application de dating, ni un réseau social fondé sur la popularité.

## Le produit

- **Découvrir** : trouver des personnes et établir des relations réciproques, sans recherche compulsive de popularité.
- **Correspondre** : échanger des lettres, des messages, des petits mots et des médias privés.
- **Partager** : faire vivre chaque relation dans un espace commun, avec souvenirs, listes, films et séries, calendrier et autres activités prévues par le produit.

La confidentialité, la confiance et la conservation des échanges structurent le projet. L'ambition est une application chaleureuse, accessible et fluide, même sur des téléphones modestes, avec une faible consommation énergétique et une infrastructure maîtrisée. La simplicité et la maintenabilité ne doivent jamais compromettre une garantie nécessaire de sécurité ou de durabilité.

Les [règles produit](docs/product/project-overview.md), les [parcours UX](docs/product/user-experience.md) et le [design system](docs/product/design-system.md) définissent la cible, pas les fonctionnalités déjà livrées.

## Architecture et technologies

Monorepo TypeScript, backend monolithique modulaire et application mobile commune Android/iOS, avec adaptations natives lorsque nécessaires.

| Périmètre           | Technologies                                                                       |
| ------------------- | ---------------------------------------------------------------------------------- |
| Mobile              | Expo, React Native, Hermes ; SecureStore, SQLCipher                                |
| API et données      | Node.js, NestJS, PostgreSQL, Prisma                                                |
| Cryptographie       | Primitives éprouvées, OpenE2EE isolé ; coffre et formats propres à Bunny Talks     |
| Transport mobile    | OkHttp et URLSession                                                               |
| Contrats et qualité | TypeScript strict, Zod, pnpm, Vitest, ESLint, Prettier                             |
| Développement et CI | WSL2, Docker Compose, GitHub Actions, Codemagic ; Grafana, Loki, Prometheus, Alloy |

- `apps/api` : API et persistance serveur.
- `apps/mobile` : application, modules natifs et qualifications séparées du produit.
- `packages/` : contrats, validation, capacités cryptographiques ciblées et design system Bunny UI.
- `scripts/`, `observability/` : outillage de développement et supervision.
- `docs/` : décisions, spécifications, procédures et preuves.

Les manifests, configurations et lockfiles font foi pour les versions. Voir l'[architecture](docs/architecture/architecture-overview.md) et les [conventions du monorepo](docs/architecture/decisions/005-monorepo-organization.md).

## État et sécurité

Le [pilotage courant](docs/development/current-milestone.md) indique les réalisations acceptées, le travail autorisé et les prochaines étapes. La [feuille de route](docs/product/roadmap.md) organise leur progression.

Ne pas confondre fondation expérimentale, qualification synthétique et disponibilité en production. Les capacités et plateformes ne peuvent être activées au-delà de leurs garanties établies. Consulter le [registre des limites](docs/development/technical-watchpoints.md) et le [modèle de menaces](docs/security/threat-model.md).

## Développer en local

Environnement de référence : Ubuntu/WSL2, Docker Desktop, émulateur Android sous Windows, Node.js et pnpm conformes au manifeste racine. Préparer l'environnement privé et la base cible selon le [guide local](docs/development/local-development.md) et la [procédure PostgreSQL](docs/development/postgresql-prisma-foundation.md).

```sh
pnpm install --frozen-lockfile
pnpm db:up
pnpm workspace:prepare
```

Appliquer les migrations uniquement après vérification de la destination, selon la procédure PostgreSQL. Pour le développement quotidien :

```sh
pnpm dev:api       # terminal API
pnpm dev:metro     # terminal Metro
pnpm check
```

Choisir des tests ciblés selon le changement. Les campagnes `pnpm check all`, `pnpm check postgres`, les builds et les qualifications natives suivent le [guide local](docs/development/local-development.md) et les [prérequis natifs](docs/development/mobile-qualification-prerequisites.md). Privilégier Metro et le réemploi des binaires compatibles ; ne pas lancer de build sans l'autorisation applicable.

## Références et collaboration

- [Index documentaire](docs/README.md) : point d'entrée vers toutes les sources de référence.
- [Instructions Codex](AGENTS.md) : règles de développement et d'exécution.
- [Collaboration ChatGPT](ChatGPT.md) : conception, pilotage et revue indépendante.
- [Skills](.agents/skills/) : méthodes spécialisées à consulter selon la mission.

Dépôt privé ; aucun secret réel ni donnée personnelle ne doit y être enregistré.
