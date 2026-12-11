# Pilotage courant — Préparation de E

Après revue indépendante favorable, le développeur a définitivement accepté la consolidation structurelle I3 sur `9605a678f9d51b166117fb456deb25a29cc0f725`. La qualification native des nouvelles candidates reste à établir en E. [Jalons clos et décisions](milestone-history.md)

## Conditions de reprise

- **E.** La matrice proposée rassemble le réemploi iOS entre runs, les exclusions de sauvegarde et les preuves de reprise sur les candidates. Autorisations de build, profils et éventuel passage HIBP relèvent du développeur. [Matrice et prérequis](mobile-qualification-prerequisites.md)
- **Limites d’activation.** OpenE2EE 15.1.0 patché et le coffre V1 restent expérimentaux. SEC-CRYPTO-002/003 et l’ADR-003 continuent de conditionner l’activation. iOS est ouvert dans le seul périmètre synthétique Initialization qualifié. [Registre](technical-watchpoints.md)
- **CI.** Quality et PostgreSQL integration restent suspendus. Leur réactivation et la protection de `main` relèvent du développeur. Le dernier jalon J1 s’appuie sur PostgreSQL `48411661554` et les preuves locales équivalentes de Quality. Le run Quality `48411661606` garde son `FAIL` de formatage. [Périmètre et conditions](local-development.md#validation-générale-et-postgresql)

Après qualification et revue favorables, le développeur décidera de la fusion dans `main` avec conservation intégrale de l’historique et de la référence technique v0.1.0. J3 dépend de cette clôture. [Feuille de route](../product/roadmap.md#j2-bis--consolidation-technique-simplification-sécurité-résiduelle-et-optimisation-de-loutillage)
