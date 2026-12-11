---
name: native-qualification
description: Préparer, diagnostiquer ou qualifier les builds Android/iOS, Hermes, transport HTTPS, stockage natif, Argon2id, cycle de vie, performances et outillage associé. Ne pas charger pour un changement TypeScript ou UI sans propriété native.
---

# Builds et qualification native

Appliquer [AGENTS.md](../../../AGENTS.md), le [guide local](../../../docs/development/local-development.md), les [prérequis](../../../docs/development/mobile-qualification-prerequisites.md), la [recette HTTPS/Apple](../../../docs/development/native-https-foundation.md) et les [limites actives](../../../docs/development/technical-watchpoints.md).

## Préparer avant de compiler

Définir propriété, scénario, cible, profil, OS, architecture, moteur, Debug/Release, oracle indépendant et verdicts. Vérifier versions, commandes, droits, certificats, fixtures, ressources et faisabilité des observations. Chercher une preuve existante, Metro ou un binaire compatible avant un build autorisé. Pas de nouveau laboratoire pour une variation mineure.

Maintenir compilation autonome, inspection et publication avant services/observations. Utiliser pnpm, Expo, Gradle, CocoaPods et Xcode standards ; distinguer entrées embarquées et outils externes. Préserver identité, provenance et intégrité de la candidate complète ; refuser une incompatibilité sans recompilation implicite. Ne pas invalider une candidate sur une modification exclusivement documentaire ou d'oracle. Enregistrer versions et mesures sans transformer toute différence en refus. Conserver la candidate des campagnes coûteuses lorsqu'un réemploi est utile. Éviter duplications de recettes entre local/CI et Android/iOS ; mutualiser scénarios et oracles, pas des runtimes différents.

## Observer et diagnostiquer

- Transport : appliquer l'[ADR-004](../../../docs/architecture/decisions/004-bounded-mobile-api-responses.md). Vérifier sur la cible TLS et origines, redirections interdites côté récepteur, limites avant accumulation excessive, délais, annulation et reprises selon le contrat. Aucun contournement TLS, retry générique ou secret réel sur origine non qualifiée. Inspecter les configurations effectivement livrées.
- Stockage/KDF : vérifier backend, clés, exclusions de sauvegarde, refus des états partiels, reprise, concurrence et libération effective selon le besoin. Une API JS ou un test Node ne démontre pas la propriété native. Distinguer restauration système, récupération cryptographique et réinstallation.
- Performance : mesures représentatives sur appareils physiques, conditions identiques ; distinguer JS/natif, RSS/PSS, allocations, caches, énergie et coût des instruments. Pas de conclusion de fuite ou de batterie sur une observation isolée.

Privilégier diagnostics standards (`xcresulttool`, `simctl`, Hermes, ADB, Gradle, PostgreSQL). Conserver étape, première cause, code de sortie, provenance et informations utiles de symbolication avant nettoyage ; ne pas bloquer un build valide pour un diagnostic facultatif. Réutiliser les artefacts vérifiés pour corriger l'observation. Nettoyer les seuls processus, simulateurs, services et fichiers détenus, même en cas d'échec.

## Conclure

Rapporter scénario, binaire installé, observation, verdict et limites. Un export, une simulation ou un émulateur ne démontre pas une exécution Release sur appareil physique. Arrêter dès la garantie établie ou l'incertitude identifiée ; ne pas prolonger la qualification par habitude. Préserver les preuves rares et les enseignements des échecs, pas tous les artefacts reproductibles.
