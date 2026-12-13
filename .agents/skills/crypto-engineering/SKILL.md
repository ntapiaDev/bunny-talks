---
name: crypto-engineering
description: Concevoir, implémenter ou auditer l'identité cryptographique, E2EE, OpenE2EE, le coffre, le stockage, l'archive, le relais et la récupération de Bunny Talks. Ne pas charger pour un changement sans impact cryptographique.
---

# Ingénierie cryptographique

Appliquer [AGENTS.md](../../../AGENTS.md). Lire le [modèle de menaces](../../../docs/security/threat-model.md), les [décisions d'identité](../../../docs/architecture/decisions/002-shared-identity.md) et [OpenE2EE](../../../docs/architecture/decisions/003-open-e2ee-evaluation.md), puis les formats et preuves ciblés via l'[index](../../../docs/README.md).

## Dépendances et portabilité

Vérifier la version réellement résolue, les API publiques et chemins natifs/Node, les patches, provenance, licence et avis pertinents. Distinguer documentation, code inspecté et comportement exécuté. Examiner les formats persistants et le ratchet, pas seulement les imports ; isoler le SDK derrière les capacités nécessaires. Ne pas assimiler OpenE2EE à Signal ou à une bibliothèque auditée sans preuve. Ne pas migrer pour une simple nouveauté de version. Réutiliser primitives et encodeurs éprouvés ; aucun algorithme maison.

## Invariants et intégration

- Identifier frontières de confiance et propriétaires des ressources : compte, appareil, SDK, store, serveur, relais. Séparer autorisation serveur et possession de clés. Identité durable commune, états propres aux appareils ; import conditionnel, aucune recréation en état partiel. Préserver l'autorisation et la révocation individuelles.
- Respecter formats canoniques, domaines cryptographiques, aléa, ordre d'installation du fournisseur et contrôles avant calcul coûteux. Coffre : mot de passe unique et clé de récupération indépendante, révisions, intégrité, deux voies d'ouverture, réenveloppement et restauration. Préserver limites de fraîcheur et modèle de confiance documentés.
- Stockage : coordination, réservations, journal, clés, durabilité et reprise ; ouverture existante sans provisionnement. Une fermeture incertaine reste défensive. Exclusion KDF jusqu'à la fin effective du calcul, pas seulement l'annulation logique. Minimiser copies et durée de vie des secrets sans promettre leur effacement physique complet.
- Relais et archive : préserver l'indépendance du SDK client et des tiers ; distinguer autorisation, dépôt durable, déduplication, fanout, acquittement et déchiffrement. Avant activation, satisfaire les conditions de l'ADR et du registre ; une viabilité synthétique n'est pas une qualification du système livré.

## Preuves

Choisir les scénarios discriminants : substitution, rejeu, mauvaise clé, publication altérée, concurrence, résultat incertain, réouverture, ancien format ou migration, selon la propriété. Vérifier vecteurs indépendants et octets pour les contrats persistants ; utiliser vrais stores/processus lorsque la garantie en dépend. Vérifier les deux voies du coffre si concernées. Associer `auth-security` pour l'autorisation et `native-qualification` pour les propriétés de plateforme. Conclure par invariant, preuve, version, environnement et limite ; ne jamais lever un blocage de production par extrapolation.
