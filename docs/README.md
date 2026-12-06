# Index documentaire

Le README racine présente Bunny Talks et donne les premières commandes. Le pilotage indique les travaux en cours et la portée des preuves acquises. Le registre suit les limites actives et les conditions de leur résolution entre les jalons. [Démarrer en local](../README.md#démarrer-en-local) · [Jalon courant](development/current-milestone.md) · [Points de vigilance et limites techniques](development/technical-watchpoints.md)

## Développement local

- Profils WSL, CA durable et builds Android. [Guide local](development/local-development.md)
- Copie Windows vérifiée de `bunny-android` et essai réel sur AVD dédié. [Préparation PowerShell](development/local-development.md#installer-et-lancer-depuis-powershell-windows) · [Qualification Windows](development/local-development.md#qualification-windows-sur-un-avd-dédié)
- Compilation, contrôles quotidiens et validations isolées. [Vérifications](../README.md#vérifications) · [Validation générale](development/local-development.md#validation-générale-et-postgresql) · [Campagne PostgreSQL jetable](development/postgresql-prisma-foundation.md#campagne-automatisée-postgresql)
- Conventions et revue des jalons. [Instructions du dépôt](../AGENTS.md) · [Méthode de collaboration](../ChatGPT.md)

## Décisions et contrats

- Contrats cibles J1, preuves attendues et rapprochement des audits. [Authentification dérivée](security/authentication-j1.md) · [Fondations J1 et plan des six lots](development/j1-foundations.md) · [Contre-audit du 4 décembre](audits/2026-12-04/contre-audit-fondations.md).

- Ordre de réalisation, dépendances entre jalons et seuils de qualification. [Feuille de route](product/roadmap.md).
- Fonctionnalités cibles, périmètre de lancement et points ouverts. [Cahier des charges fonctionnel](product/project-overview.md).
- Parcours cibles, destinations, interactions et états d'interface. [Expérience utilisateur](product/user-experience.md).
- Identité visuelle, apparence, organisation graphique et réalisation progressive. [Design system](product/design-system.md).
- Identité durable et relation de confiance. [ADR-002](architecture/decisions/002-shared-identity.md).
- Architecture du monorepo et des applications. [Vue d’ensemble](architecture/architecture-overview.md), [architecture mobile](development/mobile-architecture.md), [organisation commune API et mobile](architecture/decisions/005-monorepo-organization.md), [packages cryptographiques](architecture/decisions/001-crypto-packages.md).
- Menaces, archive et récupération. [Modèle de menaces](security/threat-model.md), [exigences de récupération](security/encrypted-archive-and-recovery.md). SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts.
- Comptes et sessions. [Inscription et identité e-mail](development/http-email-registration.md), [connexion](development/http-login.md), [sessions](development/http-sessions.md), [réauthentification](development/reauthentication-grants.md), [vérificateurs de mot de passe](security/server-password-verifiers.md).
- Amorçage et coffre V1 expérimental. [Amorçage initial](development/http-initial-device-bootstrap.md), [publication](development/vault-publication-contracts.md), [persistance transactionnelle](development/transactional-vault-repository.md), [enveloppes](security/key-envelopes-v1.md), [composition authentifiée](security/account-vault-v1.md).
- HTTP mobile. [Contrat applicatif et reprises métier](development/mobile-application-http.md), [ADR-004](architecture/decisions/004-bounded-mobile-api-responses.md).

## Qualifications et historique

- Session logique, installations et reprise après interruption. [Rapport J1-D](development/j1-d-session-lifecycle.md)

- Préparation, campagnes et limites mobiles. [Prérequis](development/mobile-qualification-prerequisites.md), [qualifications HTTPS et oracles](development/native-https-foundation.md).
- Revue de structure et consolidation de l’outillage. [Audit et résultats des lots](audits/mobile-structural-audit.md) · [Campagne locale 6B acceptée](audits/mobile-structural-audit.md#campagne-finale-locale-du-lot-6b)
- Observations cryptographiques historiques. [Migration OpenE2EE](development/open-e2ee-14-5-migration.md), [OpenE2EE Android](development/mobile-open-e2ee-qualification.md), [coffre Android](development/android-vault-qualification.md), [Argon2id natif](development/native-argon2-qualification.md).
- Jalons, sources historiques et restauration. [Chronologie](development/milestone-history.md), [conservation HTTPS et documents consolidés](development/https-archive-index.md).

## Audits

- Rapports, provenance, révisions et suivi des constats. [Index des audits et contre-audits](audits/README.md)

## Conceptions et évaluations ouvertes

- OpenE2EE 14.5.0 reste la version expérimentale active. La migration vers 15.0.0 est différée. [ADR-003](architecture/decisions/003-open-e2ee-evaluation.md) · [Évaluation de 15.0.0](development/open-e2ee-15-evaluation.md) · [Audit de transition](audits/e2ee-transition-audit.md)
- Récupération et archive. [Architecture cible et limites expérimentales](security/recovery-vault-architecture.md), [enveloppes actuelles](security/key-envelopes-v1.md), [composition V1](security/account-vault-v1.md), [hiérarchie candidate](security/archive-key-hierarchy.md), [charge candidate](security/recovery-payload-v1.md).
- Format direct historique conservé avec son code et ses vecteurs : [coffre direct V1](security/recovery-vault-direct-v1.md). Ses critères expérimentaux utiles sont résumés dans l'architecture du coffre ; ce format n'est pas la cible actuelle.
