---
name: architecture-boundaries
description: Concevoir, implémenter ou auditer les frontières, domaines, dépendances et conventions communes de l'API, du mobile et des packages de Bunny Talks. Utiliser pour une évolution structurante ou une revue d'architecture, pas pour chaque correction locale.
---

# Architecture boundaries — procédure ciblée

Appliquer la Clean Architecture pragmatique et les [conventions du monorepo](../../../docs/architecture/decisions/005-monorepo-organization.md) pour décider d'une frontière, d'une organisation ou d'un découplage ciblé. Les règles permanentes relèvent d'[AGENTS.md](../../../AGENTS.md).

## 1. Délimiter et cartographier

1. Formuler ce qui change : responsabilité, dépendance, contrat, capacité privilégiée, organisation ou couplage observé.
2. Cartographier uniquement les composants concernés : consommateurs, fournisseurs, propriétaires de l'état, sens des imports, points d'entrée et exports effectivement utilisés. Distinguer imports de types, chargements d'exécution et conventions persistantes.
3. Identifier les contraintes : invariants métier, contrats publics, transactions atomiques, autorisation, persistance, compatibilité, performances et tests. Appliquer les décisions existantes ; signaler ou soumettre explicitement une contradiction.
4. Comparer les responsabilités équivalentes dans l'API, le mobile et, si pertinent, les implémentations Android/iOS. Distinguer incohérence historique et différence nécessaire au runtime. Aucun composant n'est un modèle imposé à l'autre.

## 2. Choisir la frontière minimale utile

- **Domaine** : règles et invariants indépendants de NestJS, Prisma, React Native et des détails d'un fournisseur.
- **Application** : orchestration des opérations, préconditions, propriété des ressources et coordination des capacités ; une fonction peut suffire sans classe ou port supplémentaire.
- **Infrastructure** : PostgreSQL/Prisma, réseau, stockage, SDK et adaptateurs. Isoler les effets et les frontières de confiance lorsque nécessaire ; garder l'adaptateur près de son domaine propriétaire.
- **Présentation** : contrôleurs, guards, écrans, validation d'entrée et projection des réponses ; limiter les capacités exposées et vérifier les contrats.
- **Assemblage** : construction des capacités et liaison des dépendances ; ne pas y cacher des règles métier. Les adaptateurs globaux peuvent connaître les domaines qu'ils traduisent ou assemblent.
- **Transversal et packages** : placer dans `shared/<responsabilité>` les capacités communes à une application qui restent indépendantes des domaines et de la composition applicative. Réserver les packages aux responsabilités autonomes ou effectivement partagées entre applications. Garder les détails de framework dans les adaptateurs.

Les couches sont des responsabilités et directions de dépendance, pas des dossiers obligatoires. Les domaines vivent directement sous `src`. Choisir le vocabulaire commun, des noms explicites, une profondeur raisonnable et des exports étroits. Ne pas créer de dossier vide, interface par classe, factory par fonction ou package par fonctionnalité.

## 3. Comparer les options et leurs coûts

Pour un changement significatif, comparer : conserver la structure, créer une frontière locale (fonction pure, capacité étroite, port ou adaptateur), ou extraire un module/package indépendant. Évaluer cohésion, usages présents et raisonnablement prévisibles, dépendances, atomicité, sécurité, facilité de test, migration, allocations, copies, E/S, chargement et maintenance.

Favoriser la plus petite structure qui protège les invariants et permet une évolution lisible. Corriger tôt les petits défauts peu risqués ; ne pas extraire prématurément une capacité spécialisée pour un consommateur hypothétique. Un composant transactionnel dépendant de PostgreSQL peut être justifié ; ne pas le présenter comme domaine pur. Ne pas fragmenter un propriétaire de store, une transaction ou une séquence de sécurité pour réduire artificiellement la taille d'un fichier.

Pour une réorganisation, séparer si possible les déplacements/renommages des changements de comportement. Identifier les fichiers déplacés et les responsabilités véritablement nouvelles ; comparer les volumes nets à périmètre constant. Vérifier les références dans les imports, tests, scripts, configurations, workflows et documentation active.

## 4. Vérifier les frontières

- Partir des sens de dépendance de l'ADR et des contrôles existants. Pour un ajout de domaine, package, export public, alias ou convention de résolution, repérer dans les suites API et mobile les racines, règles interdomaines et cas de résolution concernés. Les adapter si nécessaire et vérifier qu'une violation ciblée est détectée. Restaurer les sources après toute mutation temporaire.
- Vérifier les chemins réellement utilisés avec NodeNext ou Metro et, si nécessaire, les conditions d'export et l'autolinking. Comparer les couvertures avant toute mutualisation des résolveurs. Les tests AST détectent des écarts dans le périmètre modélisé. Qualifier les autorisations, transactions et capacités privilégiées avec les tests comportementaux aux frontières concernées.
- Préserver les contrats publics, la sérialisation, les autorisations, les transactions et les garanties de persistance. Ne pas exposer les détails SDK ni les capacités brutes d'écriture aux écrans ou domaines non propriétaires.
- Organiser les tests par type de preuve et responsabilité conformément à l'ADR-005. Les fixtures locales restent près des suites ; le support commun sert des consommateurs réels. Préserver les sélections et prérequis publics. Actualiser les sorties de packages nécessaires.
- Choisir des preuves aux frontières réellement modifiées. Un déplacement transactionnel sensible exige des vérifications adaptées de l'intégration ; un simple renommage n'impose pas de campagne native complète.

## 5. Critère de fin spécialisé

Expliquer la décision par la responsabilité, le sens des dépendances, l'alternative écartée, le coût concret et les garanties préservées. Fournir l'arborescence avant/après si elle change, les divergences justifiées entre applications/plateformes, les contrôles et les limites. Si la structure suffit, conclure qu'aucune abstraction supplémentaire n'est nécessaire.

Créer ou actualiser un ADR pour une décision durable, pas pour chaque réorganisation locale. Distinguer proposition, acceptation et mise en œuvre. Documenter les éventuelles dettes restantes avec une échéance liée à un besoin réel ; ne pas reporter sans raison une correction simple et utile.
