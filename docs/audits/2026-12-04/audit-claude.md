# Audit Bunny Talks — branche feature/crypto

Dec 4, 2026 · @Claude

## Synthèse

Le socle cryptographique et les garde-fous sont nettement au-dessus de la moyenne, mais la branche n'est pas exploitable en production. Je n'ai pas identifié de faille critique dans le code lu. Les trois priorités sont un déni de service sur la connexion (reproduit), l'absence totale de journalisation et l'absence de CI sur les push et PR.

| N°  | Gravité                         | Constat                                                                              | Effort estimé  |
| --- | ------------------------------- | ------------------------------------------------------------------------------------ | -------------- |
| S1  | Élevée                          | Une seule IP peut bloquer la connexion de tous les utilisateurs                      | Faible         |
| M1  | Élevée                          | Aucun log : les erreurs 500/503 sont invisibles                                      | Faible à moyen |
| C1  | Élevée                          | Aucun contrôle automatique sur push ou PR                                            | Moyen          |
| S2  | Moyenne à élevée                | Derrière un reverse proxy, tous les clients partagent la même « source »             | Faible         |
| S3  | Architecture (risque documenté) | Le mot de passe qui protège le coffre est envoyé au serveur                          | Élevé          |
| S4  | Moyenne                         | Sauvegarde automatique Android non désactivée dans la configuration produit          | Faible         |
| S5  | Moyenne                         | Un compte finit définitivement bloqué après 1 000 connexions                         | Moyen          |
| S6  | Moyenne (manque fonctionnel)    | Pas d'API pour lister ou révoquer ses sessions, ni changer de mot de passe           | Moyen          |
| M2  | Moyenne                         | Pas de chemin de déploiement ; la logique de qualification est mêlée à la production | Moyen à élevé  |

## Périmètre et limites

L'audit porte sur [`feature/crypto`](https://github.com/ntapiaDev/bunny-talks/tree/feature/crypto) au commit `8072ef1` : 456 fichiers, dont 441 modifiés par rapport à `main` (+79 008 / −1 773 lignes). Aucun fichier du dépôt n'a été modifié.

| Vérification                                                                                 | Résultat                                                                   |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Tests Python de l'outillage iOS                                                              | 78/78 réussis                                                              |
| Vecteurs `verify-key-envelope.py` et `verify-recovery-direct-vector.py`                      | Réussis                                                                    |
| Vecteur `verify-account-vault.py`                                                            | Non concluant : `crypto.argon2` absent de Node 22                          |
| Syntaxe de tous les `.sh` (`bash -n`) et `.mjs` (`node --check`)                             | Aucune erreur                                                              |
| 9 migrations Prisma sur une base vide (PostgreSQL 16)                                        | Appliquées, 17 tables                                                      |
| Scénarios de quotas S1                                                                       | Reproduits en SQL                                                          |
| Recherche ciblée de secrets (clés privées, jetons AWS et GitHub) dans les fichiers de `HEAD` | Rien trouvé ; l'historique complet n'a pas été analysé (clone superficiel) |

**Non vérifié :** tests Vitest, typage, ESLint et `pnpm audit` (Node 22 au lieu de ≥ 24.7, pas d'accès au registre) ; PostgreSQL 18.7 ; builds Android et iOS ; PowerShell et ShellCheck.

**Lecture partielle :** le code de l'API, les paquets crypto principaux, les modules natifs et la plupart des scripts ont été lus en substance. La plupart des tests, `local-crypto-initialization.ts`, le workflow de session, une grande partie de l'amorçage et de `qualification/`, et beaucoup de documents ne l'ont pas été ligne à ligne. Ceci n'est pas un audit cryptographique formel.

## Sécurité

### S1 · Élevée · Déni de service par les quotas globaux

`postgres-login-limits.ts` (l. 28-45) consomme les compteurs dans l'ordre global → source → e-mail → hachage. Un refus renvoie `false` sans annuler la transaction : les incréments précédents sont donc validés. Une requête rejetée pour sa source consomme quand même le budget commun.

J'ai rejoué cette logique SQL (même upsert, même ordre) sur un PostgreSQL 16 temporaire, sans passer par l'application NestJS :

| Attaque, par fenêtre                      | Requêtes admises pour l'attaquant | Réponse à un utilisateur légitime |
| ----------------------------------------- | --------------------------------- | --------------------------------- |
| 1 IP, 300 requêtes                        | 20 (280 refusées « source »)      | Refus : quota global              |
| 2 IP, 30 requêtes au total                | 30                                | Refus : quota de hachage global   |
| 10 requêtes visant l'e-mail de la victime | 10                                | Refus : quota de cet e-mail       |

Aucun compte ni mot de passe valide n'est nécessaire. `postgres-registration-limits.ts` (l. 54-93) suit le même ordre : 300 demandes par minute au global avant la limite de 10 par heure et par source. L'amorçage du coffre aussi, mais il exige une session.

Le commentaire explique l'intention : borner le nombre de clés créées. On peut la conserver sans offrir ce levier :

1. Lire le compteur global sans l'incrémenter ; s'il est épuisé, refuser sans rien écrire.
2. Consommer et valider le budget de la source ; s'il refuse, s'arrêter là.
3. Seulement ensuite, consommer les budgets e-mail, global et hachage, avec rollback si l'un d'eux refuse.

Cela corrige le cas à une IP. Contre deux IP ou plus, il faut aussi dimensionner le quota de 30 hachages par minute sur la capacité mesurée (le bail de concurrence protège déjà le CPU) et limiter strictement le couple e-mail + source, plus largement l'e-mail seul. Ajoutez un test d'intégration « une source saturée n'affecte pas une autre ».

### S2 · Moyenne à élevée · Identification de la source

`http-transport.ts` (l. 10) fixe `trust proxy` à `false` et les contrôleurs utilisent `request.socket.remoteAddress`. C'est sûr en exposition directe. Derrière Nginx ou un load balancer, tous les clients ont l'adresse du proxy : 10 inscriptions par heure et 20 connexions par fenêtre pour tout le monde. À l'inverse, en IPv6, un attaquant change d'adresse à volonté dans son préfixe.

Rendez la liste des proxys de confiance configurable (jamais `true`) et regroupez les adresses IPv6 par /64.

### S3 · Architecture · Le mot de passe du coffre transite par le serveur

Le mot de passe sert à la connexion, est renvoyé à `/v1/vault/bootstrap`, et protège le coffre côté client. Le modèle de menace (§6.1) le dit honnêtement : un serveur d'authentification activement compromis peut le capturer et potentiellement ouvrir le coffre. OPAQUE n'est pas retenu pour la V1.

Je conteste ce report si la promesse produit est « le serveur ne peut pas lire ». Deux options : dériver côté client, avec séparation de domaine, un secret d'authentification distinct de la clé du coffre ; ou adopter OPAQUE. La première est plus simple mais déplace le contrôle des mots de passe compromis (HIBP) côté client, et un serveur compromis pourrait toujours tenter une attaque hors ligne. Changer ce protocole après les premiers vrais comptes coûtera bien plus cher.

### S4 · Moyenne · Sauvegarde automatique du stockage local

`app.json` ne fixe pas `android.allowBackup: false` ; seul le manifeste de qualification HTTPS le fait. La base SQLCipher et `bunny-local-crypto-reservations.db` pourraient être sauvegardées puis restaurées sans les clés matérielles, laissant une installation dans un état partiel sans réparation. Je n'ai pas pu générer le manifeste fusionné : à confirmer après `expo prebuild`. Vérifiez aussi l'exclusion de la sauvegarde iCloud sur iOS.

### S5 · Moyenne · Verrouillage définitif du compte

`postgres-session-repository.ts` (l. 159-164) compte toutes les sessions et tous les appareils, expirés et révoqués compris. Chaque connexion crée les deux. À 1 000 (`LOGIN_MAXIMUM_RECORDS_PER_ACCOUNT`), le compte reçoit 429 pour toujours. Quelqu'un qui connaît le mot de passe peut aussi provoquer cet état. Plafonnez les enregistrements actifs et définissez une rétention pour l'historique.

### S6 · Moyenne · Réponse à une compromission impossible côté utilisateur

Les méthodes `listActive`, `revokeSession` et `revokeDevicesAfterAuthorization` existent, ainsi que `PostgresReauthentication`, mais je n'ai trouvé aucune route pour lister ou révoquer ses autres sessions, ni changer de mot de passe. Ces parcours devraient précéder toute ouverture à de vrais utilisateurs. Les réserves SEC-CRYPTO-002 et 003, déjà documentées comme bloquantes, restent ouvertes.

### Points de gravité faible

| N°  | Constat                                                                                                                                                          | Recommandation                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| S7  | Le transport Android accepte en release tout hôte HTTPS (`HttpsClient.kt`, l. 64-79) ; iOS impose une origine approuvée et des chemins                           | Appliquer la même liste blanche native sur Android                                             |
| S8  | Module natif de dérivation tiers peu répandu (`@sonnetstationsolutions/expo-argon2` 0.1.1), pas d'audit de dépendances, image PostgreSQL non épinglée par digest | Relire et figer le module ; ajouter Dependabot ou Renovate et `pnpm audit`                     |
| S9  | Argon2id serveur au minimum OWASP (19 Mio, t=2, p=1) et `passwordVerifierNeedsRehash` toujours faux                                                              | Mesurer sur la cible, puis prévoir le rehachage à la connexion avant de relever les paramètres |
| S10 | Corps de 192 Kio analysé avant authentification sur l'amorçage (taille bornée)                                                                                   | Authentifier avant d'analyser le corps si la charge le justifie                                |
| S11 | Un tiers peut épuiser les 3 envois d'inscription par heure d'une adresse                                                                                         | Risque à accepter explicitement ou à compléter par un défi anti-robot                          |

## Maintenabilité et qualité de code

Le code est rigoureux et typé strictement. Le principal risque de maintenance vient de son exploitation et du poids de l'outillage de qualification.

### M1 · Élevée · Aucune observabilité

`application.ts` (l. 16) désactive le logger Nest, `HttpErrorFilter` (`http-error-filter.ts`, l. 95-108) répond sans rien écrire, et de nombreux `catch {}` remplacent la cause par un message générique (`main.ts`, `server.mjs`, services). Un 503 en recette sera indiagnostiquable : base indisponible, bug et timeout se confondent.

La prudence vis-à-vis des secrets est juste, mais elle n'impose pas le silence. Dans le filtre, journalisez pour tout statut ≥ 500 un identifiant de requête, la route, la classe d'erreur et son code interne, jamais le message du driver ni le corps. Conservez `cause` quand vous reconvertissez une erreur. Ajoutez un test qui vérifie qu'aucun jeton ni mot de passe n'apparaît dans la sortie.

### M2 · Moyenne · Production et qualification entremêlées

- Pas de Dockerfile ni de procédure de déploiement.
- `pnpm start` passe par `server.mjs`, qui charge l'environnement local.
- Toute configuration TLS passe par `readQualificationTlsOptions` (`main.ts`) : le certificat doit couvrir `10.0.2.2` et `127.0.0.1` et vivre au plus 91 jours. Un certificat de production est donc refusé.
- `config.ts` mêle validation de production et conditions de test (`VITEST_POOL_ID`, ports fixes) dans une fonction d'environ 140 lignes. `local-env.mjs` duplique une partie de ces règles.

Séparez trois choses : un schéma de configuration de production (zod est déjà là), un module de profil de qualification qui le restreint, et un point d'entrée par usage.

### M3 · Moyenne · Coût de la vérification de session

Chaque requête authentifiée verrouille la ligne du compte (`FOR UPDATE`) et écrit `lastSeenAt` (`validate`, `postgres-session-repository.ts`, l. 220-225). `GET /v1/session` enchaîne ensuite une seconde transaction verrouillée. Les requêtes d'un même compte sont sérialisées et chaque lecture produit une écriture. N'actualisez `lastSeenAt` qu'au-delà d'un seuil (par exemple 1 minute) et réutilisez l'état chargé par le garde. Gardez le verrou là où la révocation l'exige réellement.

### M4 · Duplications et tailles

| Sujet                              | Constat                                                                                                                   | Mon avis                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Limites de débit                   | Trois classes avec la même mécanique : transaction à timeouts, admission, bail, nettoyage                                 | À factoriser en corrigeant S1, pour ne corriger qu'une fois                     |
| JSON canonique et clés dupliquées  | Logique présente dans `key-envelopes.ts`, `account-vault-format.ts` et `structural-validation.ts`                         | Mutualiser seulement avec des vecteurs de test identiques avant et après        |
| Motif UUID / jeton                 | Répété dans l'API, le mobile et `packages/validation`                                                                     | Exporter depuis `validation`                                                    |
| Lecture d'entiers de configuration | Trois variantes                                                                                                           | Un seul schéma zod                                                              |
| Gros fichiers                      | `local-crypto-initialization.ts` 656 lignes, `initial-device-application.ts` 604, `InitialDeviceQualificationApp.tsx` 604 | Découper par étape de machine à états quand vous y retouchez, pas par principe  |
| Qualification mobile               | Environ 7 000 lignes dans `apps/mobile/qualification` contre 3 900 dans `src` ; `App.tsx` produit encore provisoire       | Fixer un critère de suppression pour chaque campagne terminée                   |
| Densité                            | `account-vault.ts` et `key-envelopes.ts` très compacts ; documentation volumineuse (environ 8 800 lignes)                 | Aérer le code cryptographique ; ajouter une page « architecture en 10 minutes » |

### M5 · Outillage qualité incomplet

ESLint n'utilise que les règles recommandées sans information de types. Activez `recommendedTypeChecked`, au minimum `no-floating-promises`, `no-misused-promises` et `switch-exhaustiveness-check`, très utiles sur ce code asynchrone. Python, shell, PowerShell, Kotlin et Swift n'ont pas de linter configuré (Ruff, ShellCheck et PSScriptAnalyzer seraient peu coûteux). La couverture n'est pas mesurée.

## Scripts d'automatisation et CI

Les scripts sont défensifs et soignés, mais rien ne les déclenche automatiquement et leur complexité devient un projet en soi.

### C1 · Élevée · Pas d'intégration continue

Les trois workflows sont des campagnes iOS lancées à la main (`workflow_dispatch`, runners `macos-26`). Aucun ne s'exécute sur push ou PR. De plus :

- `pnpm check` ne lance que le typage, ESLint et Prettier. Les tests exigent `pnpm check all`, la base `pnpm check postgres`.
- Je n'ai trouvé aucun lanceur pour les 6 fichiers `*.test.py`, les 3 tests Kotlin ni les vérificateurs Python de vecteurs cryptographiques (l'un indique « Run separately »). Ces tests peuvent se périmer sans bruit.

Un premier workflow Linux suffirait. Esquisse **non exécutée** :

```yaml
name: ci
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version: '24.22.3'
      - run: corepack enable
      # Remplit le store : pnpm check réinstalle ensuite hors ligne
      - run: pnpm install --frozen-lockfile
      - run: pnpm check all
      - run: docker pull postgres:18.7 # check postgres utilise --pull never
      - run: pnpm check postgres
      - run: |
          for f in apps/mobile/tests/qualification/tooling/*.test.py; do
            python3 "$f"
          done
```

Attendez-vous à des ajustements : les gardes Docker et le magasin pnpm supposent un poste de développement. Ajoutez ensuite un job Gradle pour les tests Kotlin.

### C2 · Moyenne · Workflows iOS difficiles à maintenir

- De longs blocs Python sont recopiés dans les YAML pour assembler le rapport. Déplacez-les dans un script testé, paramétré par la liste des étapes.
- `ios-https-candidate.yml` s'annonce « candidate C2-B », lance la campagne URLSession, puis écrase le champ `scope` du rapport. Renommez le fichier, le workflow et les dossiers de preuve.
- La version de Xcode (26.6) est codée en dur ; centralisez-la.

### C3 · Moyenne · Complexité de l'orchestration locale

| Constat                                                                                                       | Où                                                     | Recommandation                                                 |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| `supervise()` fait environ 237 lignes                                                                         | `scripts/dev-environment.mjs`, l. 157-393              | Découper en démarrage, surveillance et arrêt                   |
| Code embarqué dans des chaînes (reporter de tests, watcher en URL `data:`, heredocs Node en shell)            | `check-postgres.mjs`, `dev-startup.mjs`, scripts shell | Fichiers `.mjs` séparés, donc lintés et testables              |
| Liste de fichiers codée en dur, dont `AGENTS.md` et `ChatGPT.md`                                              | `check-workspace.mjs`                                  | Partir de `git ls-files` avec des exclusions explicites        |
| Dépendances à Linux (`getuid`, `ss`, `/proc`, sockets abstraits) alors que vous travaillez aussi sous Windows | `scripts/`, `apps/api/scripts/`                        | Documenter « Linux ou WSL requis » ou fournir un dev container |
| Fonctions Python répétées entre scripts iOS                                                                   | `apps/mobile/scripts/`                                 | Un module commun                                               |
| Recouvrement de la génération de certificats                                                                  | `certificates.sh`, `qualification-tls.mjs`             | Un seul générateur                                             |
| `android.ps1` : 677 lignes, non analysé en détail                                                             | `apps/mobile/scripts/`                                 | Passer PSScriptAnalyzer et ajouter des tests Pester            |

Avant d'ajouter de l'outillage, posez-vous la question : un `compose.yaml` avec healthcheck et quelques scripts courts couvriraient-ils le besoin quotidien ? Gardez les gardes lourdes pour les campagnes de qualification.

## Points forts à conserver

- **Typage et entrées :** `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, objets zod stricts, politique HTTP bornée.
- **Base de données :** SQL paramétré (`Prisma.raw` limité à une liste fixe), contraintes et triggers, quotas atomiques en un seul upsert.
- **Authentification :** jetons de 256 bits stockés hachés et comparés en temps constant, vérificateur factice contre l'énumération, inscription à réponse uniforme avec délai plancher, contrôle HIBP qui échoue fermé.
- **Cryptographie :** XChaCha20-Poly1305, séparation de domaines par HKDF, JSON canonique, rejet des clés dupliquées, effacement des secrets, opérations de coffre idempotentes.
- **Scripts :** `set -euo pipefail`, `umask 077`, publication atomique sous verrou, fichiers d'environnement ouverts avec `O_NOFOLLOW`, écoute en loopback, rôles PostgreSQL à moindre privilège.
- **Chaîne CI :** actions épinglées par SHA, permissions en lecture, `persist-credentials: false`, validation du SHA relu.
- **Discipline :** versions exactes, tests d'architecture, volume de tests important, réserves de sécurité écrites noir sur blanc.

## Plan d'action

### Maintenant

- [ ] Corriger l'ordre des quotas (S1) avec un test d'isolation entre sources
- [ ] Journaliser les erreurs ≥ 500 sans données sensibles (M1)
- [ ] Mettre en place la CI sur PR et y brancher les tests Python (C1)
- [ ] Désactiver `allowBackup` et contrôler le manifeste fusionné (S4)

### Avant tout déploiement exposé

- [ ] Trancher le protocole de mot de passe : séparation du secret ou OPAQUE (S3)
- [ ] Configurer les proxys de confiance et le regroupement IPv6 (S2)
- [ ] Exposer la gestion des sessions et le changement de mot de passe (S6)
- [ ] Remplacer le plafond à vie par un plafond actif avec rétention (S5)
- [ ] Séparer configuration de production et qualification, ajouter un Dockerfile (M2)
- [ ] Lever SEC-CRYPTO-002 et 003, et faire relire la cryptographie par un tiers

### En continu

- [ ] Lint avec types, Ruff, ShellCheck, PSScriptAnalyzer et couverture (M5)
- [ ] Dependabot ou Renovate et `pnpm audit` (S8)
- [ ] Alléger l'orchestration et les workflows iOS (C2, C3)
- [ ] Réduire les écritures de session et les duplications utiles à traiter (M3, M4)
