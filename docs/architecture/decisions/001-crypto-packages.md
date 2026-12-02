# ADR-001 — Responsabilités des packages cryptographiques

**Statut :** accepté ; frontières détaillées évolutives.

## Contexte

Les communications, le stockage local, les appareils et l'archive ont des responsabilités distinctes.

## Décision

`crypto-core` définit les contrats indépendants du SDK ; `crypto-engine` adapte le protocole. Le stockage, l'archive et les appareils relèvent de leurs responsabilités dédiées, introduites progressivement selon les besoins.

## Alternatives

Un package unique simplifierait la structure initiale, mais mélangerait domaine et infrastructure. Créer tous les packages immédiatement ajouterait des abstractions sans besoin concret.

## Conséquences

Les interfaces restent testables indépendamment ; leurs frontières précises pourront évoluer après validation du protocole.

## Entrées du moteur acceptées au lot 5

Le développeur a accepté cette surface publique après revue du commit `3d0a1d1`.

La racine de `@bunny-talks/crypto-engine` et l’entrée `@bunny-talks/crypto-engine/identity-key-pairs` exposent le même contrôle de cohérence des paires brutes X25519 et Ed25519 utilisées dans le payload V1. `@bunny-talks/crypto-engine/open-e2ee` expose les conversions, la validation de la représentation et l’import ACI pour les adaptateurs et la qualification. Les contrats d’amorçage appartiennent au mobile et `crypto-core` reste indépendant du SDK. Le moteur reste un package privé et son installation comprend le SDK. [Preuves et limites](../../development/mobile-structural-audit.md#consolidation-finale-du-lot-5)
