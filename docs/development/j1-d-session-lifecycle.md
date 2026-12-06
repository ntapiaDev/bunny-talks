# J1-D — Cycle de vie des sessions et appareils

Le développeur a définitivement accepté J1-D après la revue indépendante favorable de `257d178`, dans le périmètre expérimental du login avec mot de passe serveur. J1-D relève du commit J1-C/D/E. [Acceptation définitive](#acceptation-définitive) · [Pilotage](current-milestone.md) · [Critères J1](j1-foundations.md#5-lots-et-critères-dacceptation)

Les mesures et bilans initiaux décrivent la première livraison. La [revue corrective](#revue-corrective-de-f076620) et le [complément de revue finale](#complément-de-revue-finale) décrivent les évolutions suivantes.

## État initial et frontières

S5 concernait l’échéance absolue de 30 jours et le plafond cumulatif de 1 000, calculé sur deux populations incluant les lignes terminales. S6 laissait le logout et la gestion du cycle de vie à des primitives historiques de la session courante. M3 cumulait le guard mutateur et la relecture du même Bearer sous verrou pour GET. Le scénario initial accessible a passé trois tests de jetons API et 35 tests mobiles de session. Le graphe d’appels historique est inspecté. [Audit](../audits/2026-12-04/audit-claude.md) · [Contre-audit](../audits/2026-12-04/contre-audit-fondations.md#vie-du-compte-et-coût-de-session--s5-s6-et-m3)

Le serveur porte les transitions de compte et de session sous le verrou existant du compte. Le guard fournit le contexte privé aux consommateurs du coffre. Le GET lit le Bearer, l’appareil, l’époque et la révision dans une requête. L’amorçage et la réauthentification revalident la session dans leur transaction après le calcul hors verrou. Les accès historiques `s1`, la liveness, les bancs de transport et les reçus de coffre conservent leurs entrées propres. Les routes de session ne confèrent aucune possession E2EE ni autorisation supplémentaire. [Contrat HTTP](http-sessions.md#session-logique-j1-d) · [Amorçage](http-initial-device-bootstrap.md) · [Grants](reauthentication-grants.md)

Sur mobile, la façade d’amorçage et le propriétaire de session gardent la possession des secrets. Le journal est lié à une origine HTTPS. La présentation ne reçoit que le statut et le contexte permis. Les transports natifs, les mutations de coffre et le partage des clés restent indépendants de la session technique. [Workflow mobile](../../apps/mobile/src/auth/sessions/session-workflow.ts) · [Contrat mobile](mobile-application-http.md#reprise-métier-après-résultat-incertain)

## Décisions et coûts

- **Accès de dix minutes, renouvellement dans les deux dernières minutes.** La durée borne la fenêtre habituelle de rejeu d’un Bearer et permet de regrouper les accès courants sur la même génération. Une rotation à l’échéance consomme un POST de plus avant la lecture ou l’action existante. Une transformation ne touche jamais l’activité. Les deux minutes laissent la marge de décalage d’horloge tolérée lors de la soumission des candidats.
- **Inactivité de 30 jours écoulés.** L’application du seuil repose sur une durée SQL en secondes, la dernière activité milliseconde et l’heure PostgreSQL. Une activité autorisée avance une seule session. Le login, la première activation et le changement ordinaire validé sont la liste actuelle. Aucun trafic d’entretien ni calcul Argon2id pour une rotation.
- **Fenêtres de reprise.** La soumission exacte reste admissible quinze minutes et le reçu pendant 24 h. Le serveur compare le couple de candidats, le sélecteur d’installation, la génération et les liaisons durables. La durée du reçu donne une journée de reprise après une coupure, avec invalidation immédiate d’une génération dépassée. Une base ou une lecture indisponible ne transforme pas le résultat en absence. Le serveur accepte une préparation jusqu’à deux minutes en avance sur son horloge.
- **Admission et capacité.** La création utilise les fenêtres et la capacité physique J1-C. Huit installations en attente actives sur 24 h permettent les reprises légitimes et bornent les dossiers non autorisés en parallèle. Le verrou et l’index partiel limitent à une ligne logique non révoquée par installation reconnue. Pour les POST sans KDF, les familles mutation et lecture disposent chacune de 30 demandes par source et 600 par minute pour le travail total, avec allocation et nettoyage bornés J1-C. Les récupérations d’inscription et de coffre gardent leurs propres réserves. Les événements réutilisent les dimensions fermées `session`, statut et admission de la supervision existante.
- **Stockage.** Un journal SecureStore de 1 800 octets maximum porte les secrets v2, la génération et l’opération en cours. Un marqueur de présence sans données privées dans le répertoire applicatif permet de refuser l’absence apparente après perte d’une clé de stockage. Le code confirme chaque remplacement par relecture exacte. Les anciennes entrées restent lisibles. Android exclut les préférences SecureStore des sauvegardes cloud et des transferts sur la configuration source inspectée. iOS configure `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`. La limite mobile et la sémantique du marqueur demandent toujours une preuve effective de plateforme.
- **Déconnexion.** Le journal conserve seulement la preuve d’installation, le renouvellement courant, sa génération et l’opération. Il invalide l’accès local avant transport. La confirmation distante libère la place et le reçu l’établit jusqu’à 24 h. L’abandon explicite efface cette preuve locale et laisse la révocation distante à confirmer par une voie future. Le coffre et les clés locales sont préservés. Un refus réseau, 401 ou expiration ne confirme aucune déconnexion.

## Données et rétention

La migration est additive. Elle conserve les comptes, identités e-mail, appareils et statuts historiques, les dates de session, les millisecondes non divisibles et les valeurs nulles, les grants, les associations d’amorçage, les opérations et l’état du coffre. À l’introduction, la génération et l’empreinte d’installation historiques restent absentes. Le lien du reçu technique est restrictif vers le triplet compte/session/appareil. L’époque est initialisée à 1 et reste indépendante de la révision du credential. Le reçu de déconnexion utilise le sélecteur d’opération porté par la session révoquée, avec une fenêtre de lecture de 24 h. L’expérience de migration s’exécute uniquement sur schémas de qualification jetables.

La purge coopérative efface un lot d’au plus 100 reçus techniques d’émission expirés par passage. Elle reste opportuniste au trafic de session ou de connexion. Les enregistrements d’installations expirées ou révoquées restent des supports de refus. Les anciens enregistrements expérimentaux, les sessions liées aux grants et les reçus du coffre restent conservés. Une installation historique sans preuve individuelle ne peut être rattachée automatiquement à un appareil de confiance. Un rattachement du parc expérimental demandera un arbitrage dédié. Le journal d’amorçage garde la liaison historique à la session d’origine après expiration logique. Les rotations techniques conservent cette liaison pendant la session.

## Preuves et limites

HTTP et PostgreSQL couvrent les émissions concurrentes sur deux instances, le rollback avant commit, la lecture exacte après perte du résultat, le refus d’un reçu incohérent, la capacité après plus de 1 000 lignes terminales et les courses de renouvellement avec révocation ou inactivité. La rotation permet de relire le reçu d’amorçage sur la même session logique. Le changement ordinaire de mot de passe conserve une autre installation autorisée. Les tests Node mobiles démontrent les coupures logiques, l’ordre des écritures, l’isolement d’origine et la reprise avec un propriétaire recréé. Le stockage natif, les sauvegardes restaurées, une interruption réelle de processus, les appareils physiques, iOS et la consommation restent `NOT_RUN`. L’association définitive de l’installation à l’inscription relève du contrat ultérieur. SEC-CRYPTO-002/003, l’ADR-003 et le verrou métier iOS restent applicables.

### Coût du chemin courant

| Parcours           | Avant, par inspection                                                                                                                        | J1-D                                                                                                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET session        | Deux transactions de compte, deux sélections de compte, deux validations session/appareil, une écriture d’activité, une lecture de révision. | Une requête PostgreSQL mesurée sur la persistance réelle, sans transaction explicite, verrou de compte ou écriture. Le scénario HTTP lit pendant un commit de révocation en attente et refuse la lecture suivante.                                        |
| DELETE historique  | Guard avec transaction et touche, puis transaction mutante avec revalidation.                                                                | Une transaction mutante et une écriture, avec revalidation sous verrou. Le test HTTP exerce également le délai de verrou d’environ une seconde.                                                                                                           |
| Renouvellement     | Absent.                                                                                                                                      | Une transaction de transition avec sept SELECT observés, dont la configuration, le verrou et l’heure, puis un UPDATE et un INSERT atomiques. L’admission J1-C ajoute deux charges de compteurs et, selon l’état, l’allocation et le nettoyage coopératif. |
| Reprise de session | Le token initial perdu ne pouvait être retrouvé.                                                                                             | Une lecture de sélection puis une transaction de vérification du reçu pour une installation existante. Aucune écriture de session. Les preuves exactes permettent de relire un commit sans émettre de génération.                                         |
| Validation mobile  | Dans le test historique, trois lectures de secret, quatre de métadonnées et une écriture de métadonnées par validation réussie.              | Une lecture de journal et un GET avec accès valide, sans écriture de journal. L’émission et l’adoption ajoutent chacune une écriture confirmée. Le test de reprise Node observe un login, une lecture de reçu et un GET, avec deux écritures au total.    |

Au renouvellement expiré, le mobile émet le POST puis la lecture existante. Un 401 inattendu peut nécessiter le GET initial, ce POST et le GET de confirmation. Le client ne planifie aucun appel au repos. Les valeurs sont des compteurs de chemin. Les timings de suite ne mesurent ni une distribution de latence sous charge ni l’autonomie électrique. Le journal synthétique combinant un domaine long, un compte de 128 caractères échappés, une génération courante et une connexion préparée mesure 1 695 octets de JSON pour une garde de 1 800 octets.

Sur PostgreSQL 18.7 jetable, un banc temporaire a comparé les sources initiales et finales sur le même schéma migré, le même client Prisma et le même compte synthétique. Il a alterné les deux chemins de lecture sur un Bearer historique, écarté le premier passage de chaque chemin et mesuré 30 observations par variante. Le scénario de rotation a rapproché la seule échéance d’accès avant chaque mesure, puis a relu le reçu. Les événements Prisma ne conservent ici que le verbe SQL. Le nombre de transactions est déduit des commits observés. Les durées incluent Prisma et PostgreSQL en boucle locale. Elles excluent HTTP, l’admission, la préparation des fixtures et le réseau mobile.

| Chemin mesuré                                | Instructions Prisma observées par opération |  Médiane |      P95 |
| -------------------------------------------- | ------------------------------------------- | -------: | -------: |
| Guard et GET initiaux                        | 11 SELECT, 1 UPDATE, 2 COMMIT               | 15,79 ms | 19,21 ms |
| GET J1-D                                     | 1 SELECT                                    |  1,55 ms |  1,98 ms |
| Rotation J1-D, transition seule              | 7 SELECT, 1 UPDATE, 1 INSERT, 1 COMMIT      | 10,25 ms | 11,88 ms |
| Reprise de rotation J1-D, vérification seule | 7 SELECT, 1 COMMIT                          |  7,90 ms |  9,82 ms |

Les scénarios de concurrence HTTP établissent l’attente de deux mutations sur le même compte et le refus attendu après révocation ou passage de la borne d’inactivité. Les mesures de ce banc séquentiel laissent les queues en charge et les percentiles de production hors du périmètre démontré.

### Bilan quantitatif

La référence est la copie locale des sources prise avant les modifications. Les colonnes portent sur les fichiers effectivement touchés. Les remplacements comptent une suppression et un ajout. Il n’y a pas de renommage de fichier.

| Catégorie                       | Avant | Après | Ajouts | Suppressions | Solde |
| ------------------------------- | ----: | ----: | -----: | -----------: | ----: |
| Code serveur                    |  1788 |  2546 |    963 |          205 |  +758 |
| Code mobile                     |  1085 |  1696 |    644 |           33 |  +611 |
| Contrats et validation partagés |   105 |   190 |     95 |           10 |   +85 |
| Tests et qualification          |  4992 |  5771 |    825 |           46 |  +779 |
| Documentation                   |  1933 |  2049 |    135 |           19 |  +116 |
| Migrations et configuration     |   253 |   358 |    106 |            1 |  +105 |

Les ajouts principaux sont la transaction d’émission et de révocation (397 lignes), le workflow mobile (264) et le décodage strict du journal (132). Ils portent les transitions versionnées et leur reprise, tandis que le dépôt réutilise le contrôle d’accès, les budgets J1-C, SecureStore et le CSPRNG Expo. Les deux écritures SecureStore du protocole v2 remplacent le couple de secrets et métadonnées qui demandait une revalidation persistée de chaque observation historique. Les voies `s1` et `s2` partagent le verrou, la lecture et les contrôles d’état, avec des règles propres pour leurs échéances et capacités. La séparation du journal v2 et de la lecture historique garde la compatibilité des entrées expérimentales. Les deux types de reçu ont des frontières distinctes, puisque la confirmation du logout doit survivre à la révocation. Aucune dépendance ni pile réseau supplémentaire.

### Campagnes

| Vérification                          | Statut    | Périmètre                                                                                                                                                  |
| ------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check all`                      | `PASS`    | 377 cas API unitaires et d’architecture, 544 mobiles, 2 API ESM et autres suites des workspaces. TypeScript, lint, format et compilation réussis.          |
| `pnpm check postgres`                 | `PASS`    | PostgreSQL 18.7 jetable, qualification SQL, 181 cas de persistance et 156 cas HTTP sur la campagne finale. Identité et nettoyage des ressources confirmés. |
| Android, iOS, restauration et énergie | `NOT_RUN` | Les vérifications natives et le profilage physique attendent leur autorisation et cible dédiée.                                                            |

Le premier passage PostgreSQL s’est arrêté sur la fixture de migration après 178 succès. Le schéma isolé omettait la migration historique qui fournit la contrainte composite référencée. Une fois la fixture complétée, le passage suivant a passé 181 cas de persistance et 154 cas HTTP. Les passages généraux intermédiaires ont arrêté la validation sur un import à reformater, puis sur l’assertion historique du code générique HTTP 503. Le test distingue désormais `OUTCOME_UNKNOWN` de `SERVICE_UNAVAILABLE` et vérifie aussi le conflit assaini.

## Revue corrective de f076620

### Émission et état local

L’API émet exclusivement `s2/f1` avec une preuve `i1`. Le serveur conserve la vérification des Bearers `s1` déjà émis pour GET, DELETE et les mêmes contrôles transactionnels du coffre et des grants. Ce périmètre préserve les accès expérimentaux valides et les preuves attachées à leurs identifiants. Le code de création `s1`, la touche historique et les primitives internes de liste/révocation ciblée sans consommateur actif sont retirés. Les tests injectent directement une ligne `s1` quand leur preuve porte sur sa lecture, son échéance ou une liaison historique. Les suites HTTP de connexion et d’amorçage utilisent désormais l’émission effective `s2`.

Le mobile a un propriétaire d’opération et un seul journal SecureStore. Le service de connexion parallèle, la persistance du statut `active` et la réécriture de la révision à chaque GET sont supprimés. Les deux anciennes entrées SecureStore restent en place et sont indépendantes de la nouvelle voie. Une demande explicite de connexion peut créer son journal `s2` en présence d’anciennes entrées expirées ou invalides. Elle ne rattache aucun appareil historique à une preuve qu’il ne possède pas. Le marqueur de présence continue de distinguer la perte du journal `s2` de son absence initiale. Un besoin d’accès mobile actif à un coffre rattaché à un ancien appareil exigerait un arbitrage sur les données et assurances réellement nécessaires.

Un appareil pending expiré peut reprendre le même identifiant sur une nouvelle session pending après vérification explicite du mot de passe et de la preuve. Cette transition consomme une place dans la limite de huit, sous verrou, et maintient l’ancienne génération en état terminal. Une preuve d’installation sans couple courant peut passer par cette même authentification, y compris si une tentative précédente est dépassée. Les vérifications refusent la réutilisation d’une installation révoquée. La reprise d’un dossier d’amorçage garde ses contrôles d’identité et de session d’origine.

### Reçu courant et rétention

La ligne de session conserve désormais la date exacte de préparation avec les deux empreintes et le sélecteur. L’écriture de la génération porte le reçu dans le même effet durable. Le délai de 24 h de la première livraison laissait perdre le reçu courant alors que la session logique pouvait encore se renouveler. La lecture corrigée retrouve la même génération après plusieurs jours, tant que l’appareil, l’inactivité et l’époque le permettent. L’accès peut être expiré à ce moment. Les candidats et l’horodatage sont comparés exactement. Un résultat confirmé demeure distinct d’une absence vérifiée ou d’un état dépassé.

La migration additive copie la date seulement à partir d’un reçu effectivement conservé et concordant. Une ancienne émission courante dont le reçu a déjà été supprimé produit un conflit si la reprise exige cette date. Une émission ancienne qui a pu être migrée peut reprendre via sa ligne de session. Les preuves remplacées et encore dans la fenêtre de soumission restent dans le support historique jusqu’à cette borne. Les lignes techniques antérieures conservent leur échéance initiale. Le nettoyage coopératif prélève au plus 100 lignes expirées par passage. Les recherches d’émission utilisent les index d’opération, et le maximum des pending porte sur la plage `pendingUntil > maintenant` de l’index partiel existant. Les tests éprouvent ce chemin avec des populations de plus de 1 000 appareils expirés ou révoqués.

Les sessions terminales et les appareils restent des ancrages pour les clés étrangères, associations d’amorçage, grants, reçus de déconnexion et refus de réutilisation. Les traces anciennes qui n’ont plus de preuve technique à servir restent soumises à l’arbitrage de conservation du parc expérimental. Les nouvelles connexions d’une installation connue évitent la création cumulative d’appareils. L’absence de trafic peut retarder le nettoyage des seuls reçus techniques. Elle ne bloque pas la récupération du reçu courant et n’ajoute aucune limite cumulative sur le compte.

### Vérifications et bilan

- `pnpm check all` **PASS**, dont 377 cas API unitaires et d’architecture, 521 mobiles et 2 cas API ESM.
- `pnpm check postgres` **PASS** sur PostgreSQL 18.7 jetable, avec 175 cas de persistance et 158 cas HTTP. Le premier échec SMTP ne s’est pas reproduit. Les contrôles SQL et le nettoyage final ont réussi.
- Le premier passage PostgreSQL a réussi 175 cas de persistance et 157 des 158 cas HTTP. Le seul échec signalé appartenait à la suite SMTP historique. Les ressources de cette campagne ont été nettoyées.

Le diff par fichier de la copie locale initiale donne les ajouts et suppressions de la correction. Le solde depuis `ca82b11` additionne ce delta au bilan vérifié de la première livraison. Les remplacements comptent un ajout et une suppression.

| Catégorie                       | Ajouts depuis f076620 | Suppressions depuis f076620 | Solde depuis f076620 | Solde depuis ca82b11 |
| ------------------------------- | --------------------: | --------------------------: | -------------------: | -------------------: |
| Code serveur                    |                    94 |                         273 |                 -179 |                 +579 |
| Code mobile                     |                   383 |                         784 |                 -401 |                 +210 |
| Contrats et validation partagés |                     1 |                          28 |                  -27 |                  +58 |
| Tests et qualification          |                   814 |                        1144 |                 -330 |                 +449 |
| Documentation                   |                    48 |                           7 |                  +41 |                 +157 |
| Migrations et configuration     |                    15 |                           0 |                  +15 |                 +120 |

Le code produit baisse de 607 lignes, pour un solde de +847 depuis J1-C. Le domaine mobile `auth/sessions` passe de 1 061 à 667 lignes. Le workflow d’installation et le module d’erreur séparé sont retirés. Les transitions restantes sont portées par le propriétaire existant. Les tests de mécanismes `s1` retirés laissent place aux assertions qui portent sur les capacités actives et les lectures historiques encore prises en charge.

Les résultats natifs de la correction restent `NOT_RUN`. La qualification Node avec SQLCipher continue d’exercer la façade et l’amorçage à partir d’un journal `s2` synthétique. Le verrou iOS, les conditions de l’ADR-003 et SEC-CRYPTO-002/003 conservent leur portée. J1-E et J1-F restent soumis à l’ordre du jalon.

## Complément de revue finale

La revue indépendante de `d871fd7` confirme la rationalisation et relève un cas de reprise. Après quinze minutes, les candidats d’une rotation préparée peuvent avoir expiré alors que la génération précédente reste utilisable. Classer ce cas `superseded` faisait abandonner le couple encore valide et pouvait imposer une nouvelle saisie du mot de passe.

Le serveur vérifie d’abord les reçus exacts. Un reçu courant et valide donne `committed`, même après la fenêtre de soumission. Une génération remplacée, expirée par inactivité ou révoquée donne `superseded`. En l’absence de reçu, le statut `candidates-expired` exige une preuve d’installation valide et une correspondance exacte du renouvellement et de la génération courante, encore utilisable sous le verrou du compte. Le serveur conserve `missing` pour l’absence vérifiée dans la fenêtre. Une date trop en avance donne `409 CONFLICT`. Le renouvellement vérifie sa propre fenêtre et toutes ses conditions sous verrou, y compris si l’état a changé après la lecture de reprise. [Contrat HTTP](http-sessions.md#session-logique-j1-d)

Le propriétaire mobile confirme le retrait des seuls candidats expirés dans le journal existant. Une validation peut utiliser l’accès encore acceptable ou enregistrer une nouvelle paire avant de la soumettre avec le renouvellement courant. Un rejeu explicite s’arrête à la conservation de la génération. Une réponse indisponible garde le journal intact. Les changements de code portent sur le contrat de réponse strict, la décision du dépôt serveur et la transition du propriétaire mobile. Le statut supplémentaire est réservé à la reprise de rotation. Un client antérieur rejette cette nouvelle réponse et conserve son journal jusqu’à une reprise par un client à jour. [Contrat mobile](mobile-application-http.md#reprise-métier-après-résultat-incertain)

Les suites existantes distinguent un commit à réponse perdue, des candidats expirés avec génération encore valide, puis le remplacement, l’inactivité et la révocation. Les cas mobiles ajoutés reproduisent l’échec sur le comportement initial pour la validation et le rejeu explicite. Les assertions HTTP recherchent les jetons d’accès, de renouvellement et d’installation ainsi que leurs valeurs secrètes dans les réponses et le diagnostic des scénarios exercés, y compris les candidats.

- `pnpm check postgres` **PASS** sur PostgreSQL 18.7 jetable. Les 175 cas de persistance et les 158 cas HTTP passent, dont le contrôle du GET en un seul SELECT, les courses avec révocation ou inactivité et le démarrage ESM compilé.
- Les 88 cas ciblés mobile passent, dont l’authentification, l’amorçage et SQLCipher sous Node. Les huit cas de validation du contrat de session passent. La compilation des packages consommés, TypeScript API et mobile, ESLint ciblé et le format des fichiers modifiés passent.

Le bilan compare les fichiers touchés à une copie locale prise avant cette correction. Chaque ligne remplacée compte un ajout et une suppression.

| Catégorie                       | Ajouts | Suppressions | Solde |
| ------------------------------- | -----: | -----------: | ----: |
| Code serveur                    |      6 |            1 |    +5 |
| Code mobile                     |     30 |           10 |   +20 |
| Contrats et validation partagés |      1 |            0 |    +1 |
| Tests                           |    119 |           13 |  +106 |
| Documentation                   |     49 |           19 |   +30 |
| Migrations et configuration     |      0 |            0 |     0 |

Le complément local a été présenté à la revue finale avec les vérifications natives, sur services distants et de consommation `NOT_RUN`. Les blocages iOS, SEC-CRYPTO-002/003 et les conditions de l’ADR-003 restent applicables.

## Acceptation définitive

ChatGPT a vérifié la révision `257d178` et confirmé les deux verdicts GitHub Actions `PASS` pour Quality (run `47690167400`) et PostgreSQL integration (run `47690167666`). Après cette revue indépendante favorable, le développeur a définitivement accepté la dernière correction de reprise et J1-D dans son ensemble.

Le développeur juge proportionné le solde final de +873 lignes nettes de code produit depuis J1-C, soit 581 lignes de moins que la première livraison. Il accepte l’organisation, la lisibilité, la factorisation et la maintenabilité. Les nouvelles règles permanentes de conception, d’hygiène et de revue sont définitivement validées. [AGENTS.md](../../AGENTS.md#architecture-et-implémentation) · [ChatGPT.md](../../ChatGPT.md#5-cycle-dun-jalon)

Les deux verdicts CI complètent les preuves locales documentées plus haut. La qualification de J1-D sur services distants, du stockage natif, de la restauration de sauvegardes, d’un arrêt réel du processus, des appareils physiques, d’iOS et de la consommation reste `NOT_RUN`. Les limites résiduelles et les blocages iOS, SEC-CRYPTO-002/003 et ADR-003 restent applicables.

J1-E devient le prochain lot. Son démarrage attend l’autorisation explicite du développeur. Sa préparation devra appliquer le contrôle préalable de conception. [Pilotage courant](current-milestone.md) · [Règles de conception](../../AGENTS.md#architecture-et-implémentation)
