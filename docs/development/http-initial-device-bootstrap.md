# Amorçage initial E2EE par HTTP — jalon 4.4C3

## Frontière synthétique J1-F.2

`POST /v1/vault/bootstrap` reçoit `request`, `candidateDigest`, `descriptor`, `credentialSecret`, `installation` et `originSessionId` avec le Bearer `a1` courant. L’installation est celle désignée à l’inscription et la session logique est celle du Bearer. Le header V1 de l’enveloppe doit correspondre au descripteur. Sous verrou de compte, la transaction revérifie le Bearer, l’époque, l’appareil, la preuve d’installation, le credential et l’historique. Le premier résultat durable fixe `bootstrapSessionId` dans le même commit que le reçu et son association, y compris pour un refus métier journalisé. Un rollback laisse l’inscription sans liaison si la tentative était la première. Le reçu engage les octets candidats et leur contexte par un HMAC dans le domaine V1 de la publication initiale.

`POST /v1/vault/bootstrap/receipt` identifie son contrat par la route et reprend `request`, `candidateDigest`, `installation` et `originSessionId`. Une session de remplacement du même appareil peut relire le reçu exact sous les autorisations courantes en présentant la session logique d’origine. La lecture laisse la liaison et le résultat intacts. Le corps strict contient ces quatre champs. Les migrations, fixtures et clés nécessaires aux preuves historiques restent conservées.

Avant le premier résultat durable, une nouvelle session valide de l’installation désignée peut porter une nouvelle tentative. La rotation technique garde la même session logique. Lorsque le login de remplacement rend l’ancienne session définitivement inutilisable, l’ancienne émission échoue à la revalidation sous verrou. Le mobile peut reprendre le même coffre avec un nouvel UUID si le journal est absent ou si un CAS remplace une préparation de l’ancienne session restée `prepared` sur la même publication. Le journal SQLCipher porte le format `bootstrap-operation-v1`, avec un code métier obligatoire pour un rejet. L’état `emission-uncertain` est écrit avant l’envoi. Un reçu `unknown`, une erreur de transport ou un changement de session laisse en place toute tentative qui a pu être émise. [Contrat J1](../security/authentication-j1.md#3-échanges-et-reprise)

En J2-B, après l’écriture interne de l’effet et du reçu mais avant l’autorisation durable, la transaction vérifie encore l’âge de la preuve et l’échéance de la session et de l’appareil en attente. Un dépassement de délai annule ensemble l’effet, le reçu et la liaison. Ces garanties sont acceptées dans le périmètre des fondations indépendantes de J2-B. [Acceptation et preuves](j2-crypto-foundations.md#critères-dacceptation-de-j2-b-et-preuves)

Statut de l’implémentation 4.4C3. Activation indépendante, désactivée par défaut et interdite en production. Les appareils supplémentaires, la reconnexion à un appareil historique, le transfert d’identité et la récupération de compte restent hors périmètre. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants pour la production.

## Intégration J3-B.3

La validation ordinaire de la session fournit l’éligibilité au premier amorçage via `firstDeviceBootstrapEligible`. La projection utilise les données de l’inscription et de l’appareil désigné ainsi que l’historique durable du coffre. Une lecture de projection s’ajoute à `GET /v1/session` pour un appareil en attente lorsque le module d’amorçage est actif. Le guard et les reçus d’émission gardent leurs contrats. La mutation conserve la revalidation et le verrou transactionnels. [Contrat de session](http-sessions.md#session-logique-j1-d)

Le 6/7 réutilise la connexion et son journal. Seule une réponse directe valide de connexion, confirmée dans le journal puis rapprochée du contexte courant par `GET /v1/session`, autorise la création locale avec cette saisie. Une capacité à usage unique fournit la saisie déjà vérifiée au créateur du coffre. Une saisie distincte, la perte de la preuve ou un contexte différent interdisent la création. Le coffre est préparé après la confirmation de sauvegarde. L’application prouve ensuite l’ouverture de la publication exacte avec le mot de passe et la clé indépendante. Les données d’activation restent liées à cette publication, à sa révision et à la session d’origine. Un reçu `unknown` laisse les octets et l’état durable inchangés. Chaque rejeu explicite d’une émission possible relit le reçu avant l’ouverture cryptographique ou l’envoi. Une préparation `prepared` de la session courante peut être émise sans requête de reçu. Un conflit observé et journalisé interdit toute émission de cette préparation. L’activation et le rejeu vérifient l’annulation après la dernière confirmation du journal et avant l’appel HTTP. Un coffre ouvert combine l’annulation du demandeur et l’abandon du propriétaire. La préparation durable reste en place, avec une lecture de reçu obligatoire si le journal porte déjà `emission-uncertain`. Un refus HTTP 401 pendant l’activation ou la lecture du reçu fait passer la session à « à vérifier ». Le contrôle explicite de la session et la réconciliation au premier plan conservent leurs déclencheurs. La réconciliation peut confirmer un reçu historique depuis la même installation sans recréer de clé.

Les coûts sont exprimés par commande. Pour les reprises, les comptes supposent une session déjà validée et un contexte local déjà identifié. Une nouvelle prise de focus peut demander une validation. La connexion à un appareil autorisé ne déclenche aucune inspection du coffre. Après confirmation d’une connexion existante, la composition peut réutiliser l’inspection préalable pour les mêmes identifiants de compte et d’appareil. La réservation et l’ouverture du store gardent leurs propres contrôles.

| Parcours                                                 | HTTP | Argon2id mobile | Ouvertures / fermetures SQLCipher |
| -------------------------------------------------------- | ---: | --------------: | --------------------------------: |
| Connexion ordinaire sur appareil déjà autorisé           |    3 |               1 |                             0 / 0 |
| Connexion, coffre, activation et validation finale       |    5 |               3 |                             1 / 1 |
| Résultat terminal déjà journalisé, à froid               |    0 |               0 |                             1 / 1 |
| Reçu terminal à froid après réponse perdue               |    1 |               0 |                             2 / 2 |
| Rejeu à froid après reçu inconnu, puis résultat terminal |    2 |               1 |                             2 / 2 |

La connexion ordinaire compte le descripteur, la connexion et la validation de la session, avec sept lectures et deux écritures du journal de session en incluant la consultation initiale vide. Le nominal d’amorçage ajoute l’activation et la validation finale. L’intégration mobile observe, avec SQLCipher réel et HTTP simulé sous Node, huit lectures et deux écritures du journal de session en incluant la consultation initiale vide. Le coffre effectue huit lectures et cinq CAS de métadonnées, cinq inspections et une insertion conditionnelle d’identité. Une seule découverte de réservation précède la création. L’activation rouvre une fois le coffre avec le mot de passe et une fois avec la clé, sur le handle encore ouvert. Le rejeu à froid rouvre la publication avec un seul Argon2id et garde le journal de la tentative sous la même ouverture pour la nouvelle émission. Les lectures terminales à froid gardent les contrôles du store avant lecture et confirmation. Sur Nest et PostgreSQL réels, la connexion et l’activation exécutent ensemble deux vérifications du credential. La consultation du reçu n’en ajoute aucune. [Suite mobile](../../apps/mobile/tests/integration/vault/initial-device-sqlcipher.test.ts) · [Suite HTTP](../../apps/api/tests/integration/http/bootstrap-postgres.test.ts)

L’intégration à chaud arrête un rejeu portant sur une préparation établie pendant sa dernière transition durable. Elle observe zéro requête HTTP à cette étape, aucune réouverture et une dérivation de vérification déjà terminée. Le journal conserve le marqueur d’émission possible.

Le rôle de l’écran, le cycle de vie et le stockage sont décrits dans l’[architecture mobile](mobile-architecture.md#amorçage-du-premier-appareil-en-j3-b3). Les observations interactives du produit, les qualifications standard Android Release et iOS, et les mesures physiques restent `NOT_RUN` dans le périmètre de J3-D.

Les sections à partir de « Audit et organisation » décrivent les contrats et mesures historiques de 4.4C3, 3A et des qualifications indiquées, avec leurs versions d’origine.

## Audit et organisation

Le service transactionnel est situé dans `vault/bootstrap/postgres-initial-device-bootstrap.ts` depuis le lot 4A. Il reste assemblé par `VaultModule` et appelle les capacités d’authentification et de session existantes. Les signatures sont exactement `activate(sessionToken: unknown, password: string, request: unknown, candidateDigest: unknown)` et `recoverReceipt(sessionToken: unknown, request: unknown, candidateDigest: unknown)`. Elles restent inchangées. Le premier retourne un résultat terminal dans ses chemins actuels ; le second peut retourner `unknown`.

L’audit inclut `PostgresVaultRepository`, ses validations V1, digest et HMAC, les erreurs d’amorçage, le guard et son contexte privé, `SessionModule`, `LoginModule`, les politiques HTTP, `DatabaseModule`, `AppModule`, la configuration, les contrats/schémas partagés et les tests historiques PostgreSQL/HTTP. Les documents produit, architecture, archive/récupération, menaces restent les références des décisions existantes.

`VaultModule` compose les objets existants avec le même `DatabaseModule` que les autres domaines et n’exporte aucun fournisseur. Le contrôleur valide les enveloppes Zod puis appelle `BootstrapHttpService`, qui compare le compte à celui du guard, applique l’admission et choisit exclusivement la primitive correspondant à la route. Aucun pool, package ou repository métier supplémentaire. Aucune dépendance vers l’implémentation de connexion ou `SessionModule` ; graphe de dépendances testé.

Alternatives écartées : déplacer le service 4.4B, le convertir en fournisseur NestJS, réécrire sa transaction, exposer le repository privilégié ou créer un moteur générique de quotas. La migration additive `20261117010000_bootstrap_http_limits` crée uniquement `BootstrapBudget` et `BootstrapLease`. Aucune ancienne migration ni aucun trigger d’irréversibilité ne change. Aucune dépendance installée.

## Éligibilité et association persistée

L’amorçage exige un compte à e-mail vérifié, une session active et un appareil non révoqué. Le mot de passe est vérifié hors transaction. Sous verrou de compte, le service revalide session, appareil, adresse, vérificateur exact et sa révision, avec une fenêtre maximale exclusive de cinq minutes incluant l’attente et sans recul d’horloge. Un compte initialisé reste inéligible après perte ou révocation de tous ses appareils. Une preuve de succès, un coffre, une publication ou une autorisation d’origine ambiguë entraîne `HISTORICAL_STATE` sans réparation automatique.

La migration additive `20261115050000_initial_device_bootstrap` relie chaque tentative examinée, y compris les rejets, à son appareil et à son reçu de publication initiale. Les clés étrangères composites et les triggers garantissent même compte, immuabilité et unicité du premier succès. Le statut appartient à `VaultOperation` et l’autorisation à `Device.authorizedAt`. Le service publie le coffre, crée le reçu et autorise le premier appareil dans le même commit. La migration laisse les comptes historiques sans association telle qu’elle les trouve.

L’adresse a déjà été vérifiée à l’inscription. Un attaquant disposant des identifiants avant la première activation peut publier en premier un coffre structurellement valide. L’autorisation serveur ne démontre ni la possession de l’identité E2EE ni la réouverture du coffre. Les règles de récupération des appareils ultérieurs restent distinctes. Le jalon interne 4.4B a observé 135 tests de persistance réussis sur PostgreSQL 18.7.

## Contrat HTTP

Les deux routes privées exigent un Bearer `s1` historique ou `s2` pour une session active et un appareil non révoqué. La rotation `s2` conserve l’identifiant logique utilisé par l’amorçage. [Sessions J1-D](http-sessions.md#session-logique-j1-d) Aucune annotation `PublicRoute`. `authenticatedSession(request)` restitue le contexte privé établi par le guard : aucune copie du Bearer dans les propriétés de la requête. Le compte V1 doit être celui de cette session ; aucun identifiant d’appareil, de session, ni date d’autorisation client n’est accepté.

`POST /v1/vault/bootstrap` accepte exactement :

```json
{
  "password": "<mot de passe actuel exact>",
  "request": {
    "transportVersion": 1,
    "operationId": "<uuid canonique en minuscules>",
    "account": "<compte de la session>",
    "vaultId": "<identifiant V1>",
    "expectedCredentialRevision": "1",
    "expectedStorageRevision": null,
    "publicationBase64Url": "<publication V1 cliente>"
  },
  "candidateDigest": "<SHA-256 base64url sur les octets exacts>"
}
```

`POST /v1/vault/bootstrap/receipt` accepte la même enveloppe **sans** `password` ; fournir ce champ est une erreur. La requête V1 originale et son digest restent nécessaires. Aucun GET par UUID. La récupération appelle exclusivement `recoverReceipt()`, sans activation de secours.

Les réponses suivent directement `vaultOperationResultSchema`, sans booléen de succès :

| HTTP | Corps                                                                                                                                                             | Sens                                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 200  | `{ "transportVersion": 1, "status": "committed", "identity": { ... }, "cas": { "storageRevision": "1", "credentialRevision": "1" }, "publicationDigest": "..." }` | Publication durable ou rejeu exact.                                |
| 200  | `{ "transportVersion": 1, "status": "rejected", "identity": { ... }, "code": "VERSION_CONFLICT" }`                                                                | Rejet métier terminal, sans autorisation.                          |
| 202  | `{ "transportVersion": 1, "status": "unknown" }`                                                                                                                  | Relecture sans résultat durable retrouvé, sans preuve de rollback. |

`identity` contient `account`, `operationId`, `kind: "initial-publication"`, `expectedStorageRevision: null` et `expectedCredentialRevision`. L’empreinte HMAC privée n’est jamais retournée. Les codes métier du repository sont conservés : `INVALID_INPUT`, `INVALID_PUBLICATION`, `ALREADY_EXISTS`, `VERSION_CONFLICT`, `INVALID_TRANSITION`, `IDEMPOTENCY_MISMATCH`.

Nuance héritée : `IDEMPOTENCY_MISMATCH` constate une divergence avec un reçu existant ; il ne crée pas un nouveau rejet durable et ne remplace jamais le reçu original. Conserver les données originales permet d’en retrouver le résultat terminal.

Les erreurs sont uniquement `{ "error": { "code": "..." } }` :

| HTTP      | Code                                           | Cas                                                                                                                        |
| --------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 400       | `BAD_REQUEST`                                  | Enveloppe, publication, digest ou contexte invalides ; query.                                                              |
| 401       | `UNAUTHORIZED`                                 | Bearer invalide, session expirée/révoquée, appareil révoqué, compte différent, mauvais mot de passe ou e-mail non vérifié. |
| 403       | `FORBIDDEN`                                    | Compte non éligible, historique ambigu, opération d’un autre appareil.                                                     |
| 404 / 405 | `NOT_FOUND` / `METHOD_NOT_ALLOWED`             | Chemin non canonique / méthode interdite ; `Allow: POST` sur 405.                                                          |
| 413 / 415 | `PAYLOAD_TOO_LARGE` / `UNSUPPORTED_MEDIA_TYPE` | Corps excessif / type ou encodage refusé.                                                                                  |
| 429       | `TOO_MANY_REQUESTS`                            | Budget épuisé ou refus local de concurrence du fournisseur de mot de passe, selon sa politique existante.                  |
| 503       | `SERVICE_UNAVAILABLE`                          | Désactivation, saturation des baux, PostgreSQL/cryptographie indisponible ou clé historique absente.                       |
| 503       | `OUTCOME_UNKNOWN`                              | Défaillance autour d’une transaction dont l’issue ne peut être affirmée ; relire le reçu exact.                            |

Les réponses sont `no-store`. Les erreurs ne reflètent ni message du pilote, ni données entrantes, ni secret. Aucune journalisation des requêtes n’est introduite.

## Tailles et validation

Le parseur JSON est limité à **196 608 octets (192 Kio)** uniquement sur ces deux routes. Les autres conservent **8 192 octets**. Il borne les corps déclarés et diffusés, refuse la compression et conserve `application/json`, éventuellement `charset=utf-8`. Queries, méthodes et variantes de chemin sont refusées avant le handler.

Les schémas partagés réutilisent `initialVaultPublicationSchema` et `publicationDigestSchema`. Le mot de passe reprend la représentation de connexion : chaîne Unicode valide non vide, au plus 1 024 octets UTF-8, sans normalisation. Objets stricts à tous les niveaux, UUID canonique, bigint décimal positif, base64url sans padding et bits finaux canoniques sont contrôlés par les schémas existants. Structure cryptographique et digest sont vérifiés par `prepareInitialPublication()`, avant Argon2id. Aucun second parseur cryptographique HTTP.

Le plafond externe V1 est **131 072 octets**, soit **174 763 caractères** base64url. Le test valide cette borne et rejette 131 073 octets. Une enveloppe compacte avec les champs maximaux et un mot de passe de 1 024 caractères nécessitant chacun six caractères d’échappement JSON tient sous 192 Kio. Les représentations JSON inutilement gonflées restent soumises à la limite totale.

Ce plafond externe ne promet pas qu’un coffre canonique valide peut atteindre exactement 131 072 octets : le contenu chiffré est limité à 65 552 octets, son JSON interne à 88 000 octets et chaque enveloppe à 2 048 octets. La fixture HTTP chiffre réellement la charge maximale de **65 536 octets** avec les primitives V1, le profil Argon2id public exact et de l’aléa système ; elle publie et compare les octets stockés. Le candidat artificiel de 131 072 octets passe la borne externe puis échoue structurellement avant Argon2id. Les tests vérifient aussi le corps HTTP exactement à 192 Kio et un octet au-dessus sur chaque route.

## Transaction et reprise

Le guard ne remplace aucune revalidation 4.4B. `activate()` relit la session et vérifie réellement le mot de passe **hors transaction**, puis sous `Account FOR UPDATE` revalide session, appareil, e-mail, PHC exact, révision et fraîcheur strictement inférieure à cinq minutes depuis le début du contrôle. Le recul d’horloge est refusé. Aucun `VerifiedLogin` ni grant artificiel.

Dans la même transaction : recherche du reçu lié à l’appareil, éligibilité irréversible, `executeInTransaction`, reçu durable, autorisation uniquement pour `COMMITTED`, association immuable compte/appareil/opération, puis commit. Un rejet métier durable garde son reçu et son association, sans autorisation. Une faute avant commit annule les écritures de ce chemin ; une faute après commit ne signifie pas annulation. Les tests de panne enveloppent de vraies transactions PostgreSQL.

Un succès interdit tout nouvel amorçage, même après révocation de tous les appareils. L’historique ambigu échoue fermé. Un autre appareil du même compte ne récupère pas l’ancien reçu : chaque login HTTP crée un **nouvel** appareil `pending`. La reconnexion sécurisée à l’appareil d’origine reste un parcours distinct, absent ici.

Après réponse perdue, conserver dans le stockage client approprié l’UUID, le DTO V1, les octets exacts, le digest et la session d’origine. Relire `/receipt` avec une session actuellement valide du même appareil. `unknown` ne prouve pas l’annulation et ne justifie pas de jeter l’opération originale. Le rejeu exact d’activation retrouve le résultat avec le mot de passe actuel vérifié ; il ne crée ni deuxième coffre ni session supplémentaire. La relecture n’exige pas le mot de passe et ne modifie ni coffre, ni reçu, ni association, ni autorisation.

**Écritures HTTP depuis J1-D.** Le guard et la lecture du reçu laissent l’activité inchangée. L’admission conserve ses écritures de budgets et de baux. Une première activation validée avance l’activité de sa session logique dans le commit qui publie le coffre et autorise l’appareil.

Les associations/reçus ne sont jamais purgés par le module. Leur conservation, ainsi que les identifiants et clés HMAC historiques, est indispensable à l’irréversibilité, à l’idempotence et à la reprise. Aucune suppression ni réaffectation d’UUID n’est introduite.

## Admission et ressources

`PostgresBootstrapLimits` réserve une capacité à l’activation et une autre à la relecture. Les clés des compteurs sont des HMAC séparés par domaine et portée. La politique de provenance J1-C canonicalise la source à la frontière HTTP. [Provenance](j1-c-availability.md#frontière-http-et-proxy)

| Variable                               | Défaut | Bornes       |
| -------------------------------------- | ------ | ------------ |
| `VAULT_BOOTSTRAP_WINDOW_MS`            | 60000  | 1000–3600000 |
| `VAULT_BOOTSTRAP_LEASE_MS`             | 60000  | 10000–120000 |
| `VAULT_BOOTSTRAP_REQUESTS_GLOBALLY`    | 120    | 1–10000      |
| `VAULT_BOOTSTRAP_REQUESTS_PER_SOURCE`  | 20     | 1–1000       |
| `VAULT_BOOTSTRAP_REQUESTS_PER_ACCOUNT` | 10     | 1–100        |
| `VAULT_BOOTSTRAP_REQUESTS_PER_DEVICE`  | 10     | 1–100        |
| `VAULT_BOOTSTRAP_HASHES_PER_WINDOW`    | 20     | 1–120        |
| `VAULT_BOOTSTRAP_CONCURRENCY`          | 2      | 1–2          |

Chaque route dispose de huit places HTTP par instance. Les compteurs de source, de compte et d’appareil précèdent le quota commun d’activation dans PostgreSQL. Les relectures ont deux baux dédiés et un quota commun débité avec leur propre bail. Une activation admissible acquiert le bail et le crédit Argon2id après avoir pris une place physique locale. Lors d’une nouvelle mutation, le bail est revérifié sous verrou. La relecture exacte continue de vérifier session, appareil et digest selon le contrat d’origine.

Le nettoyage coopératif traite jusqu’à cent éléments par table à la fois. Les nouvelles clés sont plafonnées même si le nettoyage prend du retard. Les instances partagent limites et clés stables. Un bail expiré et la fin native effective sont deux événements distincts. [Bornes et qualification](j1-c-availability.md)

## Configuration et clés

`VAULT_BOOTSTRAP_ENABLED=true` active indépendamment l’amorçage ; absent ou `false`, le service authentifié répond 503. Une autre valeur est refusée. `NODE_ENV=production` interdit l’activation lors de la lecture de configuration ; `AppModule` bloque aussi une activation programmatique en production.

Variables obligatoires lorsque le domaine est activé :

- `VAULT_BOOTSTRAP_QUOTA_KEY` : 32 octets en hexadécimal minuscule, stables entre instances.
- `VAULT_RECEIPT_ACTIVE_KEY_ID` : identifiant actif présent dans le trousseau.
- `VAULT_RECEIPT_KEYS` : tableau JSON de 1 à 32 objets stricts `{ "id": "<identifiant>", "key": "<32 octets hexadécimaux minuscules>" }`. Identifiants uniques, ASCII imprimable de 1 à 128 caractères. Conserver toutes les clés historiques requises.

Les clés de reçus deviennent des `KeyObject` serveur ; aucune génération automatique au démarrage. Elles doivent être indépendantes de la clé de quotas et des clés de connexion/inscription ; leur réutilisation directe est refusée, même pour une clé historique. Les erreurs ne reproduisent pas les valeurs de configuration. L’exploitation devra fournir et sauvegarder ces clés via un gestionnaire de secrets ; les valeurs de fixtures ne sont pas des clés de déploiement.

Pour tourner : ajouter une nouvelle entrée et changer l’identifiant actif, en conservant les anciennes. La relecture utilise l’identifiant enregistré dans le reçu. Retirer une clé encore requise produit 503, jamais une réinitialisation ou un nouveau reçu. Un test HTTP vérifie cette rotation après création réelle du reçu, ainsi que le refus en l’absence de la clé historique.

## Garanties et intégration mobile

Le backend reçoit temporairement mot de passe, Bearer, métadonnées, coffre chiffré client et digest. Il ne reçoit ni clé maîtresse, ni récupération indépendante, ni clé privée E2EE en clair. Aucune identité OpenE2EE n’est générée côté serveur. La dérivation cliente du coffre est distincte de celle du vérificateur ; recevoir le même mot de passe empêche de prétendre que le serveur est incapable par construction de l’exploiter. Les chaînes JavaScript n’offrent pas de garantie d’effacement mémoire.

Structure, contexte, digest et invariants persistés ne prouvent ni authenticité du manifest client, ni déchiffrement, ni possession des clés privées. `authorizedAt` reste une décision serveur. Il n’ouvre ici aucune route de téléchargement, transfert ou ajout d’appareil. Un attaquant détenteur des identifiants peut gagner la première activation. Aucun booléen client n’est présenté comme preuve de sauvegarde de récupération.

Dans cette étape historique, la composition mobile utilise les schémas partagés. Le propriétaire de session valide les formes du DTO attendues alors par `GET /v1/session`, conserve la nouvelle révision de credential et fournit au workflow une capacité d’usage exclusif de la session validée. Les anciens builds utilisaient deux entrées SecureStore. Depuis la correction J1-D, le propriétaire utilise le seul journal sécurisé `s2`, lié à son origine et à sa génération. Le redémarrage exige la validation ou la reprise de session avant accès. [Contrat mobile](mobile-application-http.md#reprise-métier-après-résultat-incertain)

### Mesures client acceptées à l’étape 2

Les compteurs ci-dessous appartiennent à la révision acceptée `a023f3df5349da80a25860bf0cdeb6b66eea516d`. Ils ont été observés sous Node avec le coffre V1 et SQLCipher réels ; le transport HTTP était simulé. Les ouvertures à chaud sont comptées en plus du store déjà tenu par la tentative locale. Les lectures/écritures concernent uniquement la clé du journal d’amorçage.

| Opération observée                               | Argon2id | Ouvertures / fermetures | Lectures / écritures du journal | Requêtes d’amorçage |
| ------------------------------------------------ | -------: | ----------------------: | ------------------------------: | ------------------: |
| Création locale                                  |        2 |                   1 / 0 |                           0 / 0 |                   0 |
| Activation à chaud, réponse perdue               |        1 |                   0 / 0 |                           3 / 2 |                   1 |
| Rejeu explicite à chaud, réponse perdue          |        1 |                   0 / 0 |                           2 / 0 |                   1 |
| Reçu à froid et confirmation durable du résultat |        0 |                   2 / 2 |                           2 / 1 |                   1 |
| Résultat terminal local à froid                  |        0 |                   1 / 1 |                           1 / 0 |                   0 |

Le test ferme le store initial avant les lectures à froid. L’Argon2id de l’activation reste nécessaire pour prouver l’ouverture de la publication exacte avec le mot de passe fourni à cet appel. Aucun KDF n’est imposé pour la simple lecture du reçu sur un store accessible. Ces comptes historiques décrivent les opérations observées sous Node. J1-E ramène la création locale à un KDF et conserve un KDF par vérification d’activation ou de rejeu. [Qualification J1-E](native-argon2-qualification.md#j1-e--correctif-du-pont-et-qualification)

L’étape 3A ajoute la façade expérimentale `createInitialDeviceApplication` aujourd’hui située dans `apps/mobile/src/vault/bootstrap/initial-device-application.ts`. Elle compose les routes existantes d’inscription (`accepted`, puis `account-created`), login/session et amorçage sans ajouter de contrat serveur. Elle ne donne pas le Bearer, le client OpenE2EE ou la capacité du journal aux écrans. La découverte lit la réservation déjà présente dans l’adaptateur Expo, puis inspecte l’état SQLCipher sans le modifier. Une réservation interrompue, un état partiel ou une erreur d’accès ne permet jamais la création automatique d’une nouvelle identité. L’inspection froide ouvre et ferme une fois le store existant, sans KDF ni client OpenE2EE ; pendant une tentative déjà ouverte, la façade lit le journal chaud sans rouvrir SQLCipher. L’initialisation vérifie seulement la réservation avant de déléguer l’unique ouverture à l’initialiseur. Ces comptes décrivent le code testé sous Node, pas une mesure native. L’inspection et les métadonnées locales ne constituent pas une preuve contre un rollback global.

Les opérations d’activation, de relecture du reçu et de rejeu restent explicites. L’hôte transmet une confirmation de sauvegarde annulable. L’abandon annule la confirmation en attente et ferme la tentative locale. Les preuves synthétiques natives de J2 sont bornées aux candidates exécutées. [Parcours Android](mobile-architecture.md#hôte-applicatif-android) · [Preuve iOS](ios-initialization-https-preparation.md#cinquième-passage-codemagic)

#### Cycle de vie de la façade 3A

Une seule opération parmi session, découverte, initialisation et amorçage est admise à la fois. Une seconde opération dans ce groupe est refusée avec `INITIAL_DEVICE_OPERATION_BUSY`. Le groupe exclut également une nouvelle opération pendant l’abandon.

La garde de session existante sérialise ses consommateurs et confirme la session originale. Une découverte froide lit directement la persistance de session. La garde de la façade couvre l’intervalle entre cette lecture et la fin de l’inspection. La coordination SQLite et la garde du store continuent de protéger les réservations et les ouvertures au niveau du stockage.

| État de la façade                      | Actions admises hors inscription                                                                                       |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Sans tentative, inactive               | Login sous les conditions du workflow de session, validation, découverte froide, reçu froid, initialisation ou reprise |
| Tentative ouverte, inactive            | Revalidation de la session originale, découverte du journal à chaud, activation, reçu ou rejeu explicite               |
| Opération exécutée ou abandon en cours | Abandon de la tentative s’il y en a une, ou fermeture de la façade                                                     |
| Fermeture du stockage incertaine       | Abandon et fermeture rapportent `INITIAL_DEVICE_STORE_CLOSE_FAILED`                                                    |
| Fermeture de la façade demandée        | Relecture du résultat de fermeture et de l’éventuel abandon                                                            |

Les deux appels d’inscription utilisent le transport séparément du groupe d’opérations exclusives. Ils restent soumis aux contrats et limites HTTP. La façade réserve l’opération à l’invocation et refuse celles qui attendent encore leur lancement lorsque `close()` commence. Une découverte froide déjà lancée termine la lecture engagée et ne commence pas une nouvelle phase de stockage après la demande de fermeture. Une inspection déjà engagée rend son résultat après avoir tenté de fermer sa connexion.

L’hôte de qualification suit ce contrat en conservant son propriétaire au niveau du module et en transmettant les méthodes à l'écran. Un remontage ne construit pas une seconde façade. Les actions session/découverte sont explicites : une validation restaure account/device depuis la session persistée, et une découverte projette son contexte réel; les résultats invalides, absents, partiels ou divergents retirent le contexte périmé. Le `vaultId` de création suit le format existant de 16 octets aléatoires base64url sans padding. Une garde au propriétaire bloque les doubles actions et le changement de panneau pendant toute opération ou commande de contrôle. Abandon et arrêt restent disponibles pendant une opération; ils réutilisent respectivement `abandonLocalAttempt()` et `close()` et attendent les opérations engagées sans prétendre annuler leur KDF ou requête réseau. Tous les appels à l'arrêt observent la même promesse et le même échec éventuel; aucune façade n'est recréée.

Le présentateur de confirmation est enregistré par bail afin qu'un cleanup ancien ne retire pas son remplaçant. Le démontage libère ce présentateur et annule sa confirmation en attente, mais ne ferme pas la façade. Le passage en arrière-plan efface uniquement les secrets détenus dans l'état React; ce n'est ni une fermeture du propriétaire ni une garantie d'effacement des chaînes, des captures système ou de la mémoire native. La persistance Expo de session est réutilisée au niveau du module, et le workflow de session refuse son second propriétaire. La coordination de réservation et l’exclusion des stores protègent séparément les ouvertures locales. Une fermeture incertaine met l’instance en refus durable. La recréation après cette erreur dans le même runtime n’est pas prise en charge. Aucun cleanup React ni événement AppState n'est traité comme une garantie de fermeture avant arrêt forcé; un nouveau runtime et sa reprise restent à qualifier.

`recoverReceipt()` accepte une tentative ouverte ou, en son absence, un reçu froid. L’écran appelle cette méthode sans paramètre et sans action préalable de connexion, validation ou découverte. Le chemin froid valide la session persistée, lit la réservation du compte et de l’appareil, puis transmet au workflow existant la capacité `createExistingBootstrapMetadataCapability`. Il n’ouvre pas le coffre et ne construit pas de client OpenE2EE. Le workflow lit publication et journal, puis utilise le CAS froid existant avec vérification du digest et relecture avant de confirmer le résultat. Le parcours ouvre et ferme le store deux fois. Il n’effectue aucun KDF. Une fermeture incertaine pendant la lecture froide ou le CAS est propagée comme `INITIAL_DEVICE_STORE_CLOSE_FAILED` ; la façade conserve alors son refus durable des opérations de session et d’accès local, même si l’émission HTTP du reçu ou le CAS a déjà eu lieu. Le parcours chaud garde le store déjà nécessaire à la vérification du coffre et évite ces deux ouvertures. Un reçu résout l’issue d’une activation antérieure. Il ne rend pas le contenu du coffre disponible. La reprise nécessitant les clés demande toujours le parcours de déverrouillage explicite.

L’abandon signale l’annulation à la confirmation hôte et attend l’opération active de la tentative, y compris une validation explicite ou l’arrivée tardive d’un store. Il libère la tentative après une fermeture confirmée. Toute fermeture incertaine signalée par une capacité locale ou par la coordination Expo bloque les nouveaux accès locaux et de session sur cette façade. Une tentative détenue reste réservée et les appels répétés observent le même échec, sans second appel de fermeture. La garde du store sous-jacent continue de s’appliquer. La portée de cette politique est la façade et les erreurs exposées par les composants. Le comportement interne d’un SDK qui échoue avant de remettre un handle reste sous la responsabilité de ce SDK.

`close()` rend le même résultat à chaque appel et attend l’abandon ainsi que les opérations engagées de session, découverte, amorçage et inscription. Les appels HTTP gardent leurs résultats, y compris les erreurs de transport et l’issue incertaine d’une activation. Le journal durable reste la source de reprise. Une fermeture locale échouée fait échouer `close()` après l’attente des autres opérations. Argon2id natif n’offre pas d’annulation et son règlement peut retarder la fermeture.

Pour l’initialisation, la façade capture les valeurs de contexte, le mode et les paramètres d’accès avant la validation de session. L’activation et le rejeu utilisent uniquement les propriétés attendues et la capacité locale détenue. Une validation à chaud vérifie la correspondance du compte, de l’appareil et de la session d’origine. Les buffers de récupération transmis à l’initialisation et à l’activation sont cédés à la façade à l’invocation. L’appelant cesse d’utiliser le buffer et ses alias. La façade l’efface sur refus, annulation ou échec, ou dès la copie de travail synchrone de l’implémentation appelée. La garantie porte sur ces buffers mutables JavaScript. Les chaînes immuables, copies internes non contrôlées et mémoire native restent hors de sa portée.

Un `401` d’activation suspend l’usage sensible jusqu’à revalidation explicite du Bearer original. Cette réponse a une cause indéterminée côté client. Un refus ou une indisponibilité de la route de reçu est signalé séparément, et un `401` de cette route exige également une revalidation. Seul le `401` de `GET /v1/session` confirme le refus de la session. Le propriétaire bloque alors ses consommateurs même si la suspension échoue dans SecureStore. Un GET réussi rend la session disponible pour une action explicite, avec le journal original et sans effet sur le coffre. Aucun nouveau login, aucune activation et aucun rejeu ne sont déclenchés par la revalidation.

Le propriétaire refuse un second login tant qu’un appel est en cours ou qu’un état de session existe, y compris un état partiel. Les refus certains du contrat login, dont `401` et `429`, et les erreurs locales établies avant émission permettent un nouvel essai explicite. Une annulation, un timeout, une réponse perdue ou malformée, un `503` et une persistance incertaine conservent le blocage dans le propriétaire. La résolution après redémarrage d’un login réellement incertain reste à concevoir.

La configuration Expo réutilise la même instance de persistance pour ses slots fixes dans le runtime JavaScript. Un second propriétaire sur cette persistance est refusé. Les workflows partagent la garde du propriétaire et refusent les opérations concurrentes, y compris la réutilisation de la même capacité de journal. Cette garde couvre les objets et instances du runtime. Elle ne coordonne ni des processus distincts, ni des écritures directes hors de la composition. La suspension durable confirmée reste observable au redémarrage. Si elle a échoué, un nouveau propriétaire doit revalider la session avant tout usage sensible.

L’activation établit une preuve d’ouverture du coffre avec le mot de passe exact qui sera envoyé et une preuve indépendante d’ouverture par récupération. Les deux vérifient les révisions V1 et comparent l’identité reconstruite à l’identité locale. La confirmation utilisateur de la sauvegarde indépendante reste une capacité séparée. La composition efface sa copie de la clé de récupération avant cette attente. Après le début de `close()`, le propriétaire attend les accès de vérification et de journal déjà engagés avant de fermer le store. La capacité refuse de livrer une preuve ou une confirmation d’écriture tardive. Une fermeture physique échouée conserve la marque de propriété de l’instance du store.

Le propriétaire SQLCipher délivre une capacité d’amorçage immuable qui regroupe le contexte local vérifié, la publication exacte et son digest, les deux vérificateurs et le journal du même store. Le workflow exige cette capacité d’origine et compare son compte, son appareil et son coffre au contexte demandé. Le compte, l’appareil et la session sont également comparés à la session validée, et la reprise vérifie la session d’origine dans le journal. Une nouvelle activation exige l’état `pending`. Le reçu et le rejeu exact restent possibles lorsque le même appareil est devenu `authorized` après une réponse perdue.

Le journal SQLCipher garde compte, appareil, session, coffre, UUID, révision attendue, digest et progression. Il se réfère à la publication originale conservée dans le store. La V2 du journal est utilisée pour les nouveaux rejets terminaux et ajoute uniquement le code métier. Les enregistrements V1 restent lisibles. Un rejet V1 est restitué avec son code absent et conservé tel quel. Une réponse serveur corrélée et un résultat terminal relu dans le journal portent des origines distinctes.

La borne de 4 096 unités UTF-16 s’applique avant le décodage JSON et à la valeur proposée au CAS. La découverte utilise un seul décodage puis vérifie la représentation canonique et le rattachement au compte, à l’appareil, au coffre et à la session. Seule une lecture `null` du journal établit son absence. Une valeur trop longue, un JSON invalide ou un champ `sessionId` absent, non textuel ou vide donnent `partial` en découverte. Dans la borne, un objet avec une session non vide qui échoue à la validation donne `divergent`. Dans le workflow, un journal non restaurable donne `STATE` et empêche la création d’une opération. La publication conserve son stockage propre et son digest est vérifié lors de la restauration et de la confirmation du reçu. [Revue des limites V1/V2](../audits/README.md#revues-archivées)

Le workflow acquiert le CAS de préparation puis celui de l’incertitude avant d’émettre l’activation. Une valeur retrouvée durable après une réponse CAS perdue ne confère pas cette acquisition. Un rejeu explicite peut utiliser un état déjà incertain lorsqu’il relit exactement cette valeur sous la garde locale. Un transport incertain, dont une annulation à la frontière HTTP, conserve le journal. Le reçu réutilise l’UUID, la révision et les octets d’origine, et `202 unknown` conserve la possibilité de reprise. Une consultation de reçu indisponible conserve la progression antérieure.

À froid, la lecture conjointe de la publication et du journal requiert l’accès au store SQLCipher existant. L’état `ready` observé est structurel. La capacité ne déverrouille pas le coffre, ne compare pas l’identité, n’autorise pas un appareil et ne crée pas de client E2EE. Elle permet la relecture d’un reçu avec une session validée. À la réouverture pour persister le reçu, le propriétaire vérifie sous la garde du store que le digest des octets actuels correspond à celui de l’opération restaurée. Une divergence conserve le journal et la publication observés et laisse l’issue applicative incertaine. Chaque ouverture SQLCipher est limitée à une lecture conjointe ou à un CAS avec sa relecture. Aucun store froid ni aucune transaction de journal ne reste ouvert pendant la requête HTTP ou l’attente utilisateur.

La garde de contexte vise les substitutions de capacités et les incohérences dans les compositions légitimes. Sa portée est le runtime JavaScript et le store ouvert sous sa garde. Une exécution compromise ou le rollback de l’ensemble du stockage sortent de cette garantie. Cette étape reste une composition applicative testée sous Node. SecureStore et SQLite n’ont pas de transaction atomique commune ; une session perdue définitivement nécessite un parcours distinct de réauthentification/reprise encore à concevoir. OpenE2EE 14.5.0 et le coffre V1 restent expérimentaux. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants avant production ; le verrou iOS reste fermé.

Avant production : revue critique, qualification SDK/KDF, maîtrise TLS/logs, dimensionnement global, rétention/suppression compatible avec l’irréversibilité, gestion stable et sauvegarde des clés HMAC, garanties d’admission après suspension et audit de sécurité. Ce jalon n’autorise pas le déploiement.

## Qualification et revue

Les suites unitaires couvrent schémas, champs interdits, mots de passe, révisions/UUID/base64url, bornes, configuration, erreurs fixes, routes privées, modules et récupération exclusive. Les échanges HTTP utilisent Nest réel, PostgreSQL 18.7 et la création cliente V1 réelle. Les courses emploient plusieurs connexions ; les barrières exécutent d’abord Argon2id réel. Le test de révocation observe l’attente de verrou PostgreSQL avant de libérer la transaction concurrente.

Les suites historiques restent présentes, notamment les scénarios 4.4B de fraîcheur, changement PHC/révision, historiques, concurrence, rollback et issue inconnue. Les assertions historiques de conservation excluaient `lastSeenAt`, alors avancé par le guard. Depuis J1-D, le test de rotation vérifie que la lecture de reçu laisse cette date égale à celle de la première activation.

Vérifications finales du 17 novembre 2026, Node 24.22.2 et pnpm 10.34.9 :

| Vérification                           | Résultat                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm test`                            | Réussi dans tous les workspaces ayant une suite.                                                                   |
| `pnpm typecheck`                       | Réussi, tests TypeScript et mobile inclus.                                                                         |
| `pnpm lint`                            | Réussi.                                                                                                            |
| `pnpm format:check`                    | Réussi.                                                                                                            |
| `pnpm -r --if-present build`           | Réussi.                                                                                                            |
| `git diff --check`                     | Réussi.                                                                                                            |
| `prisma:generate` et `prisma:validate` | Client généré et schéma valide.                                                                                    |
| `test:persistence`                     | 172 tests réussis dans les 11 suites historiques sur PostgreSQL 18.7.                                              |
| `test:http`                            | 144 tests réussis dans 6 suites, dont 30 nouveaux tests HTTP d’amorçage ; les 114 tests antérieurs sont conservés. |
| ESM compilé                            | Import de tous les modules, activation/relecture HTTP réelles, sortie silencieuse et arrêt par SIGTERM réussis.    |
| Connexions et schémas                  | Zéro connexion `bunny-talks-http` et zéro schéma `test_*` après les suites ; pools contrôlés à la fermeture.       |

Base dédiée : instance PostgreSQL 18.7 temporaire créée pour ce jalon sur `127.0.0.1:55441`, schémas aléatoires `test_*` exclusivement. Les restrictions réseau ont nécessité une exécution des tests réels hors sandbox. Aucune donnée applicative ni aucun `.env` privé modifié, aucune ancienne migration réécrite.

Premiers passages : fixtures corrigées pour tenir compte du `lastSeenAt` du guard et respecter les contraintes SQL de dates d’expiration. Un premier `pnpm test` a échoué dans `crypto-backup` sans diagnostic détaillé dans la sortie pnpm ; les 116 tests du package seul puis la commande globale ont réussi. Une première suite HTTP complète a trouvé deux connexions encore visibles dans l’assertion immédiate historique de fermeture du pool de connexion ; la relance complète passe et le contrôle PostgreSQL final confirme zéro connexion. Ce contrôle immédiat peut être sensible au délai de disparition des backends ; aucune exigence ni aucun test historique n’a été retiré ou assoupli. Aucun échec final restant.

Fichiers créés :

- `apps/api/src/vault/bootstrap.controller.ts`, `bootstrap-http.service.ts`, `bootstrap-config.ts`, `postgres-bootstrap-limits.ts` et `vault.module.ts`.
- `apps/api/prisma/migrations/20261117010000_bootstrap_http_limits/migration.sql`.
- `packages/validation/src/schemas/vault-bootstrap.schema.ts`.
- `apps/api/tests/http/bootstrap-postgres.test.ts`, `apps/api/tests/support/bootstrap-fixture.ts` et `apps/api/tests/unit/vault/bootstrap-http.test.ts`.
- Le présent document.

Fichiers modifiés :

- `apps/api/src/app.module.ts`, `apps/api/src/config.ts` et `apps/api/prisma/schema.prisma`.
- `apps/api/src/shared/database/postgres-budget.ts` et `apps/api/src/shared/http/http-error-filter.ts`.
- `packages/validation/src/index.ts` et `apps/api/tests/unit/shared/architecture.test.ts`.
- `docs/development/current-milestone.md`.

Attention pendant la revue : dispatch de `/receipt`, absence d’export privilégié, limites propres aux routes, erreurs sans fuite, conservation des clés, séparation des budgets, portée exacte des baux et invariants transactionnels 4.4B inchangés.

Commit proposé après revue : `feat(api): expose authenticated initial vault bootstrap and receipt recovery`.
