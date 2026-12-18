# Fondation HTTP et sessions — jalon 4.4C1

## Session logique J1-D

Le contrat V1 utilise un secret dérivé pour le login, le Bearer `a1` pour l’accès et une preuve d’installation pour l’émission, la rotation et la déconnexion. Les sections 4.4C1 ci-dessous conservent leur contexte historique. [Contrat de connexion](http-login.md) · [Fondations J1](j1-foundations.md#2-sessions-et-appareils)

| Entrée HTTP                       | Données et réponse                                                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/auth/login`             | `email`, `descriptor`, `credentialSecret`, `installation`, `candidates`. Réponse 201 `{operationId, generation, session}`.                                                            |
| `GET /v1/session`                 | Bearer `a1`. Une lecture cohérente renvoie la session, l’état de l’appareil, son éligibilité à l’amorçage, la révision et le descripteur V1 du credential.                            |
| `POST /v1/session/renew`          | `installation`, `refresh`, `generation`, `candidates`. Réponse 200 avec le reçu d’émission.                                                                                           |
| `POST /v1/session/recover`        | `installation`, `candidates`, éventuellement `previous: {refresh, generation}` pour une rotation. Réponse 200 `committed` avec reçu, `missing`, `candidates-expired` ou `superseded`. |
| `POST /v1/session/logout`         | `installation`, `refresh`, `generation`, `operationId`. Réponse 200 `{status: "committed"}`.                                                                                          |
| `POST /v1/session/logout-receipt` | Même entrée. Réponse 200 `committed` ou `missing`.                                                                                                                                    |

Les corps sont des objets stricts. `candidates` contient `access`, `refresh` et `preparedAt`, horodatage client en millisecondes qui borne uniquement la soumission mutante. Les deux candidats partagent l’UUID v4 de l’opération. `a1.<opération>.<secret>` sert à l’accès et `f1.<opération>.<secret>` au renouvellement. `i1.<installation>.<secret>` utilise son propre UUID. Les secrets font 32 octets et leur représentation Base64url est canonique. Les préfixes versionnés séparent ces rôles et les empreintes des trois formats sont calculées dans des domaines distincts. Un reçu ne contient aucun secret. L’accès, la révision et le descripteur courant obligatoire sont lus depuis le même instantané PostgreSQL. Le header authentifié de l’ancienne enveloppe conserve son propre descripteur après un reset. `session.expiresAt` indique l’échéance du jeton d’accès dans les reçus J1-D.

L’installation avec mot de passe et preuve exacte reprend la session logique encore vivante. Après expiration par inactivité, une nouvelle authentification peut ouvrir une nouvelle session sur le même appareil autorisé. L’appareil révoqué garde sa liaison et ses preuves historiques. Un appareil en attente a une échéance individuelle de 24 h. Après cette échéance, une authentification explicite avec mot de passe et preuve exacte peut ouvrir une nouvelle session pending sur le même appareil. Elle consomme une place parmi les huit installations en attente par compte, sous verrou. Le serveur refuse la reprise mutante sur un appareil révoqué. L’amorçage historique reste la seule activation exposée et contrôle l’historique sous verrou. La limite cible de cinq appareils de confiance demeure celle des parcours d’autorisation individuelle.

Le client renouvelle le jeton d’accès de façon transparente à la demande. Le serveur admet le renouvellement dans les deux dernières minutes de l’échéance persistée ou après cette échéance si la session logique demeure utilisable. Pour un appareil de confiance en usage régulier, la session logique n’a pas d’échéance absolue. La borne d’inactivité est de 2 592 000 secondes (30 jours) par appareil, à échéance exclusive et à précision milliseconde selon l’heure de PostgreSQL.

Les actions admissibles actuelles sont le login avec mot de passe, l’activation initiale validée et la mutation ordinaire de mot de passe validée. La seconde et la troisième avancent l’activité dans la transaction métier. Pour chaque nouveau parcours, intégrer explicitement les futures opérations métier intentionnelles et autorisées qui doivent prolonger la session, dans l’aller-retour existant. Les push, synchronisations passives et renouvellements techniques ne constituent pas une activité admissible. Les GET actuels, lectures de reçus, preuves de réauthentification seules et refus ne prolongent aucun appareil. [Règles d’inactivité](j1-foundations.md#autorisations-et-inactivité)

L’émission et son reçu sont atomiques. Le serveur compare les empreintes et les liaisons compte, appareil, session, génération et opération. Après succès, les nouveaux accès et rotations refusent l’ancien couple. La ligne de session porte le reçu courant. Il reste relisible tant que la génération est courante, l’époque valable, l’appareil utilisable et la session dans sa fenêtre d’inactivité. L’échéance du Bearer seule permet encore cette lecture. La liaison remplacée peut subsister pendant la fenêtre de soumission pour refuser une répétition exacte. La purge coopérative efface les preuves techniques arrivées à leur échéance. La première soumission est recevable pendant quinze minutes, avec deux minutes de tolérance d’avance de l’horloge cliente. Après un `missing` vérifié, un rejeu volontaire conserve la même opération et les mêmes candidats. Une preuve différente ou un état dépassé ne réactive pas la génération. Un `503 OUTCOME_UNKNOWN` après mutation laisse le journal en attente de lecture. `409 CONFLICT` couvre notamment un doublon mutateur ou une soumission hors fenêtre. Les refus d’authentification utilisent le 401 générique.

Pour une rotation sans preuve de commit, `candidates-expired` confirme sous verrou que la fenêtre de soumission est écoulée et que le renouvellement présenté correspond encore à la génération utilisable. Le mobile retire du journal uniquement les candidats expirés. Une validation peut alors continuer avec le couple présent, en préparant de nouveaux candidats si l’accès doit être renouvelé. Le rejeu explicite s’arrête à la conservation de la génération présente. Une date encore trop en avance renvoie `409 CONFLICT` et maintient l’opération en attente. Un reçu présent et exact reste prioritaire, même après la fenêtre de soumission.

Le logout révoque l’appareil et sa session courante ensemble sous verrou. Pour cette seule mutation de fermeture, la dernière preuve exacte peut encore être utilisée après inactivité, tant que l’époque et la génération sont valides et que l’appareil est non révoqué. La place est libérée au commit. Une déconnexion différée rend la session inaccessible localement et conserve la preuve minimale pour le reçu. Le retour après coupure peut établir la confirmation pendant 24 h. Les données locales du coffre sont conservées. Les garanties de l’archive, de la synchronisation et de l’effacement complet restent liées à leurs parcours dédiés.

### Durée du jeton d’accès en J3

J3-B.1 applique **30 minutes aux jetons d’accès nouvellement émis**, à la connexion comme au renouvellement. Chaque génération historique conserve son échéance persistée, y compris à la relecture du reçu. À rotation à l’échéance en usage continu, le passage de 10 à 30 minutes réduit théoriquement le nombre de rotations de deux tiers, avec moins de requêtes réseau, de transactions PostgreSQL et d’écritures en stockage sécurisé. Le gain énergétique reste à mesurer sur appareils physiques.

La durée plus longue étend la fenêtre de rejeu possible d’un Bearer compromis jusqu’à son échéance, son remplacement ou sa révocation, selon la première de ces limites. La fenêtre de renouvellement anticipé reste de 2 minutes et le renouvellement reste uniquement à la demande. La session logique conserve les 30 jours d’inactivité par appareil et l’absence d’expiration absolue. Les garanties de rotation, de révocation et de reprise s’appliquent aux mêmes frontières.

Les preuves historiques gardent leurs paramètres et leur portée.

**J3-B.1, intégration ciblée `PASS`.** Neuf scénarios de `login-postgres.test.ts` ont passé sur Nest et PostgreSQL 18.7 jetable, dont un scénario via le point d’entrée ESM compilé. Ils couvrent l’échéance des nouvelles émissions et rotations, le refus avant la fenêtre anticipée, la relecture et l’expiration exclusive d’une échéance historique à dix minutes, la concurrence, les issues perdues ou incertaines, le rollback et la revalidation après révocation ou inactivité sous verrou. Le conteneur, le volume, le réseau et la copie de travail jetables ont été retirés. [Suite HTTP ciblée](../../apps/api/tests/integration/http/login-postgres.test.ts)

### Propriétaires des paramètres de session

Les durées, fenêtres de reprise et limites d’appareils en attente sont des politiques serveur détenues par [`auth/sessions`](../../apps/api/src/auth/sessions/session-lifecycle.ts). `logoutReceiptMs` borne la lecture du reçu de déconnexion. La garde d’émission et le DTO utilisent la même borne de génération, définie dans le [schéma partagé](../../packages/validation/src/schemas/session.schema.ts). La persistance fixe les échéances de la génération et de l’appareil ainsi que la durée d’inactivité de la session. Le mobile se fonde sur `session.expiresAt` dans le DTO et le reçu, avec validation serveur à la demande. Les limites de transport, d’admission et de transaction relèvent de leurs composants respectifs. La configuration d’exploitation du login reste dans [`auth/login`](../../apps/api/src/auth/login/login-config.ts).

## Référence historique 4.4C1

La liveness et la session courante ont été introduites en 4.4C1. Les observations et résultats de cette étape gardent leur portée d’origine. [Connexion et admission](http-login.md) · [Vue d’architecture](../architecture/architecture-overview.md#5-architecture-backend)

## Sessions persistantes

La migration `20261115010000_persistent_sessions` conserve les anciennes lignes comme immédiatement expirées, avec empreinte nulle. Une nouvelle session reçoit un UUID v4 et un secret indépendant de 32 octets. Le jeton est `s1.<uuid v4 minuscule>.<secret base64url canonique>`. Le serveur ne conserve que SHA-256 du secret et effectue une comparaison à temps constant. Un UUID seul ne suffit pas pour l’authentification. Si la création engage une issue inconnue, aucune nouvelle session n’est créée implicitement.

Le repository déduit le compte du jeton vérifié et relit session et appareil après acquisition du verrou de compte. Les comptes différents ont des verrous distincts. L’expiration est exclusive. La politique initiale est 30 jours absolus et 7 jours d’inactivité, avec bornes de configuration de 90 jours pour la durée absolue et de la capacité SQL INTEGER pour l’inactivité. L’expiration absolue et la durée propre à la session sont conservées. Une horloge en recul par rapport à la création ou à l’activité invalide la vérification. `validate` actualise l’activité et `read` la laisse inchangée.

La réutilisation d’un appareil historique exige une preuve indépendante de liaison au contexte. Le résultat `pending` ou `authorized` reflète la décision serveur représentée par `authorizedAt`. Les appareils en attente ne consomment pas les cinq places de confiance. La vérification sérialisée après révocation échoue, tandis qu’une requête déjà authentifiée peut être en cours. Une opération sensible revalide selon son propre contrat. La sérialisation peut faire attendre les requêtes d’un même compte et déclencher le délai de verrou. Tout changement de verrou doit préserver la relecture de l’état et de l’horloge sous verrou.

Une modification ordinaire du mot de passe conserve les autres appareils connectés et autorisés. La révocation explicite et ses effets E2EE relèvent de SEC-CRYPTO-003. Les tests PostgreSQL de 4.3B ont observé 43 succès après correction des cas de collision et rollback. Leur base et leur serveur étaient dédiés à la qualification historique.

## Contrat HTTP

Toutes les routes acceptent **zéro paramètre de requête et zéro corps**, y compris `{}`. Aucun identifiant fourni par le client ne sélectionne de compte, appareil ou session. Les réponses avec contenu sont JSON. Les chemins du tableau sont canoniques. Les variantes historiques de casse, slash final et HEAD sont caractérisées dans les tests HTTP.

| Méthode et chemin    | Authentification                             | Réponse               |
| -------------------- | -------------------------------------------- | --------------------- |
| `GET /health/live`   | Publique, exemption explicite sur ce handler | `200 {"status":"ok"}` |
| `GET /v1/session`    | Bearer opaque vérifié dans PostgreSQL        | `200`, DTO ci-dessous |
| `DELETE /v1/session` | Même Bearer, revalidé lors de la mutation    | `204`, aucun corps    |

Le DTO partagé de session contient exactement :

```json
{
  "accountId": "identifiant-du-compte",
  "sessionId": "uuid-de-la-session",
  "deviceId": "uuid-de-l-appareil",
  "deviceState": "pending",
  "expiresAt": "2026-12-16T12:00:00.000Z",
  "firstDeviceBootstrapEligible": true,
  "credentialRevision": "9007199254740993",
  "credentialDescriptor": {
    "version": 1,
    "profile": "argon2id-64m-t3-p4-v19",
    "salt": "AAAAAAAAAAAAAAAAAAAAAA"
  }
}
```

`credentialRevision` est la révision PostgreSQL du credential du compte déduit du Bearer authentifié. Elle est sérialisée directement depuis `BigInt` en chaîne décimale canonique, sans perte de précision ni valeur par défaut. Le contrôleur la lit uniquement pour `GET /v1/session`, après validation, et la revalidation/relecture protégée par le verrou de compte. Aucun identifiant de compte client ne participe à cette sélection. Une session invalide, expirée ou révoquée reçoit toujours le `401` générique ; aucun motif interne n’est ajouté. La réponse de login demeure inchangée et expose déjà les identifiants de session et appareil.

`firstDeviceBootstrapEligible` est une projection booléenne du `SessionDto` courant. Le serveur la calcule si l’amorçage est activé et l’appareil est en attente. Elle reflète l’éligibilité de l’installation désignée et l’absence d’historique d’amorçage. Elle reste hors des reçus d’émission et des requêtes ordinaires du guard. La transaction d’amorçage garde l’autorité. [Contrat d’amorçage](http-initial-device-bootstrap.md#intégration-j3-b3)

`deviceState` vaut `pending` ou `authorized`. Cette dernière valeur est un état serveur informatif, **pas une preuve de possession de l’identité E2EE**. Une session `pending` peut consulter son état et se révoquer, sans accès au coffre. `GET` et le passage du guard pour `DELETE` appellent `validate` : mise à jour de `lastSeenAt`, jamais de l’expiration absolue. La politique 4.3B reste 30 jours absolus et 7 jours d’inactivité, persistés par session. Un échec HTTP après validation peut donc avoir actualisé l’activité, sans avoir réussi la révocation.

La liveness ne consulte pas PostgreSQL. Un `SELECT 1` est effectué au démarrage, mais le `200` ultérieur de liveness ne démontre ni disponibilité courante de la base, ni présence des migrations, ni bon fonctionnement des autres services. Aucun endpoint de readiness n’est ajouté.

## Authentification et concurrence

Le seul emplacement accepté est `Authorization: Bearer <s1.uuid.secret>`. Le schéma est insensible à la casse conformément à HTTP ; il faut un espace unique avant un jeton canonique. Le parseur opaque existant vérifie version, UUID v4 minuscule, longueur, alphabet et bits de remplissage Base64url. Les en-têtes Authorization bruts sont comptés sans tenir compte de leur casse : doublons, listes séparées par virgules, tabulation interne et jetons non canoniques sont refusés. Les espaces HTTP externes éventuellement retirés par le parseur natif Node ne peuvent pas être distingués après ce parsing ; ils ne changent pas le jeton.

Cookies et en-têtes alternatifs ne participent jamais à l’authentification. Un jeton dans l’URL ou le JSON est refusé avec les autres entrées superflues. Le guard global protège chaque nouveau handler par défaut ; seules les métadonnées `PublicRoute` explicites exemptent un handler ou une classe. Il n’existe aucun booléen de contournement de développement.

La vérification PostgreSQL contrôle le hash à temps constant, les deux expirations et les révocations session/appareil. Elle relit les données après acquisition du verrou commun au compte. `DELETE` effectue une seconde transaction avec la même revalidation, ce qui couvre une révocation entre le guard et le contrôleur. Il n’existe aucun `sessionId` cible dans son contrat. Les autres sessions, appareils, autorisations et clés restent inchangés.

Une consultation validée avant le commit d’une révocation peut encore produire sa réponse ; il n’existe pas d’annulation rétroactive. Après le commit de révocation, une nouvelle validation échoue. Le verrou par compte sérialise aussi les usages simultanés de ses autres sessions. Les limites existantes restent : verrou 1 s, instruction 3 s, acquisition transaction 2 s, transaction 5 s. Un timeout retourne `503`, jamais `401`. `DELETE` implique deux validations transactionnelles : une optimisation future doit préserver leur revalidation, sans déplacer une décision d’autorisation hors transaction.

## Protections HTTP et alternatives

- Corps limité à **8 192 octets**, y compris en transfert chunked. Seul `application/json`, avec éventuellement `charset=utf-8`, est reconnu ; compression et autres contenus sont refusés. Le parseur JSON borne la lecture avant le refus des corps par les routes actuelles.
- Maximum 64 en-têtes : refus explicite plutôt que troncature silencieuse susceptible de masquer un doublon. Les doublons de contenu/framing sont également refusés ; le parseur Node peut rejeter une requête HTTP invalide avant Nest.
- `Cache-Control: no-store` sur les succès et erreurs du pipeline, pas d’ETag, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, suppression de `X-Powered-By`.
- CORS désactivé, sans origine universelle. Ce choix convient au client mobile natif ; une future origine web exigera une décision explicite. CORS n’est pas un mécanisme d’authentification.
- Méthodes non prévues : `405` et `Allow` sur les trois routes connues, y compris HEAD implicite et OPTIONS. Route inconnue : `404` assaini. Les erreurs du parseur HTTP natif, en amont d’Express, restent des refus de transport Node et peuvent avoir un corps vide.
- Délais HTTP nominaux. En-têtes 5 s, réception de la requête 10 s, keep-alive HTTP/1.1 annoncé à 60 s. Node 24 ajoute son tampon par défaut de 1 s à l’échéance d’inactivité du socket. Le banc de faute utilise un keep-alive distinct de 1 s. Le pool PostgreSQL reste borné à 8 connexions, avec acquisition à 2 s et requêtes à 5 s. Ces bornes locales couvrent les ressources de chaque processus. [Contrat HTTP mobile](mobile-application-http.md#état-dintégration)
- Aucun log de requête/exception Nest activé ; seuls des messages fixes sans données signalent un échec de démarrage. L’observabilité future devra ajouter des événements assainis plutôt qu’activer une sérialisation brute des requêtes ou exceptions.

Le `ValidationPipe` historique requiert class-validator et ne réutilise pas nos schémas. Nest 12 fournit aussi `StandardSchemaValidationPipe`, dont les déclarations publiques installées ont été examinées ; il permet une future intégration des schémas Zod 4 existants. Aucun schéma métier n’est applicable aux trois routes sans entrées de ce jalon. Ajouter une série de DTO décorés, une dépendance directe Zod ou un pipe inutilisé n’apporterait aucune validation supplémentaire ici.

La liveness et les routes de session courante n’ont pas de limiteur intégré ni de réponse `429` dans leur contrat. La revue de 4.4C1 avait écarté le compteur en mémoire par IP et processus, insuffisant en déploiement distribué et dépendant d’un proxy configuré correctement. Les jalons suivants ont introduit des limites dédiées pour l’[inscription](http-email-registration.md), la [connexion](http-login.md) et l’[amorçage](http-initial-device-bootstrap.md), qui peuvent répondre `429`. Les protections coordonnées en entrée restent à qualifier avant publication. Le verrou et la taille du pool ne constituent pas un dispositif anti-bruteforce.

## Erreurs

Format unique des erreurs traitées par Nest : `{"error":{"code":"UNAUTHORIZED"}}`. Aucun détail SQL, chemin local, stack, jeton, hash, mot de passe ou code de sécurité interne n’est reflété.

| Origine                                                             | Statut | Code public              |
| ------------------------------------------------------------------- | ------ | ------------------------ |
| Bearer absent/invalide ; `SessionError.INVALID_SESSION`             | 401    | `UNAUTHORIZED`           |
| Entrée superflue, JSON malformé, en-têtes ambigus ; `INVALID_INPUT` | 400    | `BAD_REQUEST`            |
| Route absente                                                       | 404    | `NOT_FOUND`              |
| Méthode non acceptée sur une route connue                           | 405    | `METHOD_NOT_ALLOWED`     |
| Corps trop volumineux                                               | 413    | `PAYLOAD_TOO_LARGE`      |
| Type, encodage ou compression non pris en charge                    | 415    | `UNSUPPORTED_MEDIA_TYPE` |
| `SessionError.UNAVAILABLE` ou `OUTCOME_UNKNOWN`                     | 503    | `SERVICE_UNAVAILABLE`    |
| Exception inattendue, y compris exception Prisma non classée        | 500    | `INTERNAL_ERROR`         |

Les `401` incluent `WWW-Authenticate: Bearer`. Une erreur SQL du repository est déjà transformée en erreur de disponibilité ou d’issue inconnue : elle ne devient jamais automatiquement un refus d’authentification. La classification HTTP n’inspecte pas de message PostgreSQL ni de structure interne du pilote. `OUTCOME_UNKNOWN` peut aussi signifier que la mutation a été commitée sans confirmation ; un `503` ne démontre pas un rollback. Après une révocation réussie dont la réponse est perdue, une nouvelle tentative est refusée en `401` ; pas de reçu de déconnexion ni de nouvelle session implicite.

## Configuration et commandes

Le chargeur existant est exécuté par `server.mjs`, depuis n’importe quel répertoire courant, avec le même fichier `apps/api/.env`. Les variables injectées restent prioritaires. Aucun secret local n’est écrit ou modifié par le serveur.

| Variable       | Règle                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | Obligatoire, URL PostgreSQL avec hôte, utilisateur, mot de passe et base explicites             |
| `API_HOST`     | Adresse IP littérale ; défaut `127.0.0.1` ; toute exposition supplémentaire doit être explicite |
| `API_PORT`     | Entier décimal canonique 1–65535, défaut 3000 ; `0` autorisé uniquement en mode test            |
| `NODE_ENV`     | `development` par défaut, `test` ou `production`                                                |

Paramètres d’URL reconnus : `schema`, `sslmode`, `sslrootcert`, `sslcert`, `sslkey`, chacun une seule fois. Le schéma doit être un identifiant simple de 63 caractères maximum. Les paramètres permettant de remplacer silencieusement l’hôte ou les limites du pool sont refusés. `sslmode` est limité à `disable` ou `verify-full` ; un hôte PostgreSQL distant, ou le mode production, exige `verify-full`. Les certificats éventuels sont des fichiers provisionnés par l’exploitant ; leurs contenus ne sont jamais documentés ou logués. La négociation TLS PostgreSQL distante n’est pas qualifiée par les tests locaux.

Depuis la racine du dépôt :

```sh
pnpm workspace:prepare
pnpm dev:api
```

Après modification des sources compilées, arrêter l’API avant de préparer à nouveau les sorties. Le démarrage laisse la migration et la création des comptes aux procédures dédiées. Les tests unitaires restent dans `pnpm test`, sans PostgreSQL. `pnpm check postgres` exerce également le point d’entrée compilé. Les fixtures conservent le refus des bases autres que `bunny_talks_test` locales, l’exigence 18.7 et les schémas aléatoires supprimables uniquement par leur propriétaire de test. [Développement local](local-development.md) · [Campagne PostgreSQL](postgresql-prisma-foundation.md#campagne-automatisée-postgresql)

Le serveur local est en **HTTP clair**, sans TLS automatique. Le déploiement public prévu exige un reverse proxy avec terminaison HTTPS/TLS, accès direct au backend fermé, certificat valide, suppression/réécriture contrôlée des en-têtes de transfert, limites de requêtes et politique de journalisation sans secrets. Un saut HTTP local ne convient que dans un périmètre réseau effectivement protégé ; chiffrer les sauts traversant une frontière non fiable. `trust proxy` est explicitement `false` : `X-Forwarded-*` n’autorise aucun changement de confiance. Une future configuration devra nommer les proxys/adresses de confiance de manière restrictive et être testée suivant les [règles Express](https://expressjs.com/en/guide/behind-proxies/). Aucun chemin TLS public n’est validé ici.

## Validation et limites

`tests/unit/shared/http.test.ts` couvre les composants isolés et ne prétend pas authentifier des sessions. Les suites sous `tests/integration/http/` passent par un serveur NestJS réel sur port loopback éphémère, des jetons créés par le repository et PostgreSQL 18.7 réel ; aucun mock n’accorde une identité. Une interception de méthode synchronise uniquement la course entre guard et révocation, avec deux révocations réellement persistées. Les autorisations de fixtures sont écrites par l’infrastructure de test privilégiée, pas par une route publique.

Les cas couvrent parsing, erreurs, configuration, session en attente/autorisée, secret incorrect, expirations absolue/inactivité, révocations, isolation, maintien des autres sessions, attente du verrou et timeout, méthodes, contenu, taille, doublons, cache, absence de routes sensibles et fuite de jetons, liveness indépendante d’une panne SQL, démarrage ESM compilé, SIGTERM et absence de connexions après fermeture. La suite repository ajoute un test direct de `revokeCurrent` avec secret incorrect et rejeu.

Il n’y a pas de benchmark de charge. Le test de contention attend réellement un verrou serveur observé dans `pg_stat_activity`, puis vérifie le refus après commit de révocation ; un autre conserve le verrou et vérifie un `503` après le délai de 1 s. Ces observations ne dimensionnent ni le débit ni la latence de production.

Hors périmètre : login HTTP, inscription/vérification e-mail HTTP, SMTP, liste de compromission de production, amorçage HTTP, changement de mot de passe HTTP, grants, ajout/approbation/révocation d’appareils, accès au coffre, cookies, JWT et Swagger public. La confidentialité des secrets côté client, la preuve de possession E2EE, la récupération et la qualification complète du SDK restent ouvertes.

Points de revue prioritaires : doublons d’en-têtes avant normalisation applicative, exemption publique du guard, seules capacités exposées par `SessionHttpService`, revalidation de `revokeCurrent` sous verrou, projection du DTO, classification `503`/`401`, refus des sélecteurs d’identité et fermeture du pool. Alternative non retenue : dériver une cible de révocation dans le contrôleur puis utiliser `revokeSession`; la primitive dédiée rend la frontière explicite et évite d’exposer une opération plus privilégiée.

## Résultats exécutés le 16 novembre 2026

| Vérification                                                                                           | Résultat                                                                       |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `pnpm test`                                                                                            | Réussi dans tous les packages concernés ; comprend les 56 tests unitaires HTTP |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check`                                                     | Réussis                                                                        |
| `pnpm -r --if-present build`                                                                           | Réussi ; aucun test inclus dans le build de l’API                              |
| `pnpm --filter @bunny-talks/api prisma:validate` et `prisma:generate`                                  | Réussis avec Prisma 7.10.1 ; emplacement généré inchangé                       |
| `pnpm --filter @bunny-talks/api test:persistence`                                                      | 9 suites, 136 tests réussis sur PostgreSQL 18.7 réel                           |
| `pnpm --filter @bunny-talks/api test:http`                                                             | Script vérifié avec 34 tests réussis ; suite ensuite étendue                   |
| `pnpm --filter @bunny-talks/api exec vitest run tests/http-postgres.test.ts`, après build global final | 37 tests réussis, dont démarrage ESM compilé et arrêt SIGTERM                  |
| `git diff --check`                                                                                     | Réussi                                                                         |

Le premier passage HTTP a identifié trois assertions/fixtures incorrectes : absence de `Host` dans les requêtes brutes HTTP/1.1 et recherche du caractère `{` dans une réponse JSON. Elles ont été corrigées avant les passages réussis. Aucun échec final ne reste ouvert.

PostgreSQL 18.7 a été compilé depuis les sources officielles sous `/tmp`, avec les outils de compilation manquants extraits sous `/tmp`, sans installation système. L’instance temporaire écoutait uniquement sur `127.0.0.1:55439`, base dédiée `bunny_talks_test`. Les migrations existantes sont appliquées dans chaque schéma aléatoire de test. Après les suites, un contrôle SQL indépendant constate **zéro schéma de test et zéro connexion restante** ; l’instance a été arrêtée. Aucun secret local, `.env` privé ni donnée applicative de l’utilisateur n’a été modifié.

Ne sont pas vérifiés : charge distribuée, TLS public, certificats PostgreSQL distants, reverse proxy déployé, protection anti-bruteforce, production mobile/E2EE. Le développement local ne recharge pas automatiquement les sources.
