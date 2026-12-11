# Repository transactionnel du coffre — jalon 4.2B

**Portée historique de 4.2B.** Ce jalon a livré le repository interne (`90d8507`). Les sessions et la réauthentification ont été ajoutées ensuite. L’amorçage 4.4B compose le repository dans une transaction applicative, exposée depuis par l’[endpoint d’amorçage initial 4.4C3](http-initial-device-bootstrap.md). SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants avant production.

**Composition active J1-F.4.1.** L’amorçage et la réauthentification appellent les préparations du dépôt et exécutent la mutation sous leur verrou de compte avec une empreinte V1 dans le domaine distinct de chaque opération. Les entrées autonomes historiques de publication et de changement ont été retirées. Les preuves 4.2B ci-dessous gardent leur portée sur la version historique. [Frontière d’amorçage](http-initial-device-bootstrap.md#frontière-synthétique-j1-f2) · [Réauthentification](reauthentication-grants.md#composition-interne-j1-f3)

## Contrats de publication et révisions

Le verrou stable est porté par `Account`. `VaultState` pointe sur une publication du même compte et coffre. `VaultPublication` conserve les octets et compteurs. `VaultOperation` lie compte et UUID à un reçu `COMMITTED` ou `REJECTED` et à son identité protégée. Les [contrats](../../packages/contracts), les [schémas](../../packages/validation) et les [contraintes SQL](../../apps/api/prisma/migrations) se complètent.

- Les DTO valident la version, les révisions positives décimales jusqu’à `9223372036854775807` et le Base64url canonique sans padding. La représentation encodée de la publication est bornée à 174763 caractères. Le validateur V1 contrôle ensuite les octets et les compteurs cryptographiques entiers sûrs.
- `evaluateInitialVaultPublication` exige l’absence du coffre, une précondition de stockage vide, la révision du credential et les compteurs initiaux à 1. `evaluatePasswordVaultTransition` vérifie les deux publications, la stabilité du contenu et de la récupération, et la progression à l’unité de la génération et de la révision d’enveloppe mot de passe. Le résultat `structural-only-unauthenticated` porte sur la structure. L’authentification cryptographique demeure côté client.
- `publicationDigest` est le SHA-256 des octets exacts de la publication. Le DTO exige 32 octets encodés en Base64url canonique. Le digest public ne remplace ni la vérification du HMAC du manifest ni l’empreinte interne utilisée pour le reçu. Les réponses excluent les champs internes.
- La révision du credential et `envelopeCredentialRevision` peuvent diverger après un reset légitime. Une enveloppe en avance produit `CORRUPT_STORAGE`. Le changement ordinaire exige des révisions égales et un CAS valide, puis conserve les sessions et appareils. La remise en cohérence après reset relève d’une opération distincte. [Contrat d’authentification](../security/authentication-j1.md)
- Authentification du compte, e-mail vérifié, absence de coffre et capacité d’amorçage sont vérifiés dans la composition HTTP. Les lectures, reçus et rejeux exigent une autorisation, y compris après consommation de la preuve. L’ajout d’un autre appareil relève de SEC-CRYPTO-002/003. [Amorçage HTTP](http-initial-device-bootstrap.md) · [Réauthentification interne](reauthentication-grants.md)

## Clés et empreinte HMAC

Le constructeur exige une dépendance `VaultFingerprintKeys` avec `activeKeyId` et `getKey(keyId)`. Une seule clé est active dans ce jalon. Le résolveur synchrone doit lire des clés déjà chargées en mémoire, sans réseau. L'appelant fournit un `KeyObject` symétrique Node issu d'au moins 32 octets générés cryptographiquement, indépendants des clés de coffre, sessions, mots de passe et autres usages. La taille minimale est vérifiée ; l'entropie et l'indépendance restent des responsabilités du déploiement. Aucun secret, repli ou clé de test ne figure dans le code de production ni dans PostgreSQL. Les tests génèrent leurs clés avec `randomBytes(32)`.

L’empreinte HMAC-SHA-256 est calculée avec `node:crypto`, puis stockée sur 32 octets avec son `keyId`. Elle couvre l’encodage UTF-8 d’un tableau JSON à positions fixes. Le préfixe commun contient, dans l’ordre, le domaine `bunny-talks/vault-operation/${kind}/fingerprint/v1`, le `keyId`, la version de transport, le type d’opération, le compte, l’UUID d’opération, le `vaultId`, la révision de stockage attendue et la révision du credential attendue. Les révisions sont des chaînes décimales, avec `null` pour la révision de stockage à l’amorçage.

- `initial-publication` ajoute, dans l’ordre, l’identifiant d’appareil, l’identifiant de session logique d’origine et le digest Base64url recalculé sur les octets candidats.
- `ordinary-password-change` ajoute, dans l’ordre, le digest Base64url recalculé sur les octets candidats et l’empreinte Base64url de l’intention préparée. Cette intention engage notamment le nouveau vérificateur salé. [Contrat de réauthentification](reauthentication-grants.md#composition-interne-j1-f3)

Les limites et schémas sont appliqués avant le calcul. Les chaînes échappées JSON, nombres sûrs et `null` évitent les ambiguïtés de concaténation. Les empreintes de longueur valide sont comparées avec `timingSafeEqual`. L'ancien vérificateur n'entre pas dans l'empreinte ; aucun vérificateur ni mot de passe n'est conservé dans un reçu. Le SHA-256 public ne porte que sur la publication chiffrée, jamais sur un mot de passe.

Au rejeu, l'empreinte est recalculée avec la clé désignée par le reçu, même si la clé active a changé. Une clé absente, courte ou une erreur du fournisseur entraîne `KEY_UNAVAILABLE` sans réexécution ; la consultation du reçu échoue également si cette clé manque. L'interface permet ultérieurement de résoudre les anciennes clés, mais aucune rotation automatique ni infrastructure de secrets n'est implémentée.

### Frontière HTTP

Un endpoint de changement doit identifier la demande avant la génération du PHC puis lier cette identité au reçu, avec une préparation réutilisable en cas de panne. Le contrat interne n’autorise ni la restitution sur le seul UUID ni la relance aveugle d’Argon2id. [Règles de réauthentification et de publication](reauthentication-grants.md)

## Ordre transactionnel et CAS

Hors transaction, valider le DTO, copier les données préparées, borner le décodage, recalculer et comparer le digest, puis vérifier la structure V1. Le repository ne lance aucun KDF.

Dans une transaction interactive Prisma, en isolation PostgreSQL `ReadCommitted` :

1. Définir localement `lock_timeout` et `statement_timeout` avec `set_config` paramétré.
2. Verrouiller l'unique ligne `Account` par `SELECT "id" FROM "Account" WHERE "id" = $1 FOR UPDATE`.
3. Lire le reçu avant toute réapplication des préconditions mutables. S’il existe, recalculer son empreinte avec sa clé et comparer les identités avant de restituer le résultat ou de signaler la divergence sans écriture. Pour une nouvelle mutation, calculer l’empreinte avec la clé active.
4. Lire le vérificateur courant et l'état actif. Pour un réenveloppement, contrôler les octets, digest, compteurs et liaison de révision d'authentification stockés ; une corruption produit une erreur de stockage non terminale.
5. Appliquer les règles pures de 4.1. L'activation initiale exige absence de coffre, révision d'authentification attendue et quatre compteurs initiaux à 1. Le réenveloppement compare compte/coffre, stockage, authentification, digest de départ et génération ; il conserve exactement contenu chiffré et enveloppe récupération et progresse de 1 en génération et révision mot de passe. Les débordements sont refusés.
6. Pour le réenveloppement seulement, remplacer le vérificateur et incrémenter sa révision. Insérer la publication avec ses octets exacts, son digest recalculé, ses compteurs et sa révision d'authentification associée. Créer ou déplacer la référence active et avancer la révision de stockage (1 pour l'activation initiale).
7. Insérer le reçu terminal avec les révisions et digest résultants ou un code de rejet métier. Retourner normalement pour conserver aussi les rejets, puis committer l'ensemble.

Chaque opération ne verrouille qu'un compte, toujours avant ses autres lignes : l'ordre est déterministe. Le verrou est conservé jusqu'au commit ou rollback et existe avant toute publication. Les lectures d'état et de reçu utilisent le même verrou pour éviter une lecture incohérente entre référence active et identifiants. Deux comptes distincts ne partagent pas ce verrou. Les futurs écrivains sensibles du même compte devront suivre ce protocole, notamment l'authentification, la récupération et la révocation ; une écriture SQL directe qui l'ignore n'est pas couverte par le CAS applicatif.

Le client injecté doit viser le même schéma pour l'adaptateur Prisma et le `search_path` des requêtes SQL brutes ; la configuration normale utilise `public`, les tests règlent les deux explicitement. Aucun identifiant fourni par un demandeur n'est interpolé en SQL. Les lectures vérifient aussi la cohérence structurelle et le SHA-256 des octets stockés, sans authentifier le manifest.

## Timeouts, erreurs et reprise

Les compositions d’amorçage et de réauthentification possèdent les transactions et leurs délais. Le dépôt de coffre reçoit une transaction sous verrou. Les configurations actuelles fixent l’attente Prisma à 2 s et la durée interactive à 5 s. [Amorçage](http-initial-device-bootstrap.md) · [Réauthentification](reauthentication-grants.md)

Une entrée malformée produit `INVALID_INPUT` ou `INVALID_PUBLICATION`, sans reçu. Les conflits métier valides donnent un reçu `REJECTED` durable. Une incohérence stockée produit `CORRUPT_STORAGE`, sans reçu terminal. Un résultat transactionnel incertain ne prouve jamais l’annulation. Conserver l’UUID et la préparation exacte pour lire le reçu par l’opération prévue par la composition. Un rejeu explicite sérialisé conserve le même UUID et ne doit pas produire de deuxième mutation. Les diagnostics gardent les erreurs publiques et les paramètres sensibles séparés.

## Rétention et limites avant production

Conserver les anciennes clés aussi longtemps que des reçus en dépendent ; perdre la clé provoque une indisponibilité fermée de ces rejouements. Ne pas réaffecter un `keyId` à une autre clé. La disponibilité, la sauvegarde, les accès, le provisionnement et la rotation opérationnelle des secrets restent à concevoir.

Les reçus assurent la mémoire des opérations ; les anciennes publications conservent des données chiffrées historiques. Le reçu de succès contient son digest et ses révisions, sans dépendance à une ancienne publication : le rejeu peut donc restituer un succès historique même si l'état actif a avancé. Leur rétention n'a pas le même objectif. Aucune purge n'est livrée. Supprimer prématurément un reçu ferait perdre l'identité et le résultat d'une opération et pourrait permettre son réexamen ou sa réexécution après évolution de l'état.

Une future politique de tombstones devra préserver la liaison compte/UUID/identité protégée et l'issue requise, définir durées, sauvegardes, clés et comportement après expiration, et empêcher la réutilisation silencieuse des identifiants. Elle ne se déduit pas de la purge des publications et reste distincte des tombstones de suppression des messages et archives. Aucune suppression de compte ni rétention réglementaire n'est définie ici.

La validation serveur est structurelle : pas de vérification du manifest HMAC client, du mot de passe ou de l'autorisation. Elle ne protège pas contre un serveur malveillant qui présente un ancien état. Le parcours HTTP, les preuves, la limitation d'abus, l'audit de sécurité, la fraîcheur indépendante, les pannes physiques et la haute disponibilité restent à qualifier. Les anciennes publications peuvent rester déchiffrables avec un ancien mot de passe si elles ont été copiées ; un changement ordinaire ne révoque pas ces copies.

## Qualification PostgreSQL

Le 15 novembre 2026, les tests ont été exécutés sur une nouvelle instance PostgreSQL **18.7 réelle** temporaire, compilée au jalon précédent, sans installation système, Docker, modification du `.env` privé ou suppression d'un volume existant. La base est exclusivement `bunny_talks_test` sur localhost ; les suites créent chacune un schéma aléatoire et ne suppriment que celui qu'elles ont créé. Les garde-fous rejettent les URL distantes, autres bases, paramètres et fragments avant connexion.

`test:persistence` exécute les contraintes SQL existantes et la suite transactionnelle. Les courses emploient des clients Prisma et pools distincts : une barrière retient la première transaction après ses écritures ; `pg_stat_activity` doit montrer l'attente réelle du verrou par la seconde avant libération. Le polling borné observe un état PostgreSQL, sans déduire une course d'un simple délai.

Les tests couvrent les quinze scénarios demandés : concurrence initiale et CAS, indépendance entre comptes, rejeux identiques et divergents, rejets durables après évolution de l'état, conflits de révisions/digest/génération, modifications interdites, octets exacts, conservation des appareils et sessions, recréation du client, réponse perdue après commit, faute avant commit et reprise après timeout réel de verrou. Ils vérifient aussi les rejouements simultanés d'un même UUID, les limites bigint, les compteurs initiaux, les clés absentes, la conservation d'une ancienne clé et les erreurs de parsing non terminales.

Les injections sont exclusivement dans les tests, par enveloppe du client transactionnel : une faute après publication, vérificateur, activation et reçu mais avant commit démontre leur rollback intégral ; une faute après commit démontre la relecture et le rejeu sans seconde mutation. La recréation du client démontre la persistance hors mémoire du repository ; aucun redémarrage physique du serveur ni incident disque n'est simulé.

Pour reproduire après génération du client et construction des packages partagés :

```sh
pnpm workspace:prepare
bash scripts/workspace.sh read pnpm --filter @bunny-talks/api test:persistence
```

`TEST_DATABASE_URL` doit être injectée ou déjà définie localement selon les garde-fous de 4.2A. La suite d'intégration n'est pas silencieusement ignorée en l'absence de base : elle échoue explicitement. Les tests sans base font partie de `pnpm test`.

Points de revue prioritaires : frontières d'autorisation, ordre verrou/reçu/CAS, encodage et couverture HMAC, identité stable du futur endpoint, absence de retry automatique, rétention des clés et reçus. L'alternative `Serializable` avec retries automatiques n'a pas été retenue : le verrou de compte fournit la sérialisation voulue, et un résultat de commit incertain exige d'abord une résolution par reçu. Aucun statut `PENDING`, repository en mémoire ou parseur V1 parallèle n'est nécessaire.

## Résultats historiques

Le 15 novembre 2026, 27 cas de persistance réussissent sur PostgreSQL 18.7 (26 du repository et un des contraintes SQL), avec typecheck, lint, format, compilation ESM et Prisma 7.10.1. La suite suivante passe 30 cas sur une autre cible jetable avec reset simulé, refus ordinaire durable et rejeu. Ces campagnes n’exercent ni panne disque ni redémarrage physique. Les tests de la composition HTTP et les preuves de reprise sont décrits dans le [contrat d’amorçage](http-initial-device-bootstrap.md).
