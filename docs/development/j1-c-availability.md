# J1-C — Disponibilité et protections anti-abus

**J1-C est définitivement accepté par le développeur après la revue indépendante favorable de `8dba56a`.** La comparaison des sources de `ce88cfb` confirme les causes de S1, S2 et S11. Leurs reproductions avant correction restent `NOT_RUN`. [Contrats J1](j1-foundations.md#1-disponibilité-et-comptabilité) · [Pilotage](current-milestone.md)

## Constat initial

| Constat | Cause confirmée par lecture                                                                                                                                                  | SQL, repositories et HTTP avant correction                                                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| S1      | La transaction conservait le débit global d’entrée avant un refus local. Le crédit de calcul était consommé avant de savoir si un bail ou une place locale était disponible. | `NOT_RUN` pour la reproduction ciblée.                                                           |
| S2      | Les contrôleurs lisaient le pair TCP. Un intermédiaire faisait converger ses clients vers la même source de quota.                                                           | `NOT_RUN` pour la reproduction ciblée. Le mode direct était déjà exercé.                         |
| S11     | Le compteur horaire de soumission précédait le cooldown et la vérification d’éligibilité.                                                                                    | `NOT_RUN` pour la reproduction ciblée. Le test historique vérifiait la consommation de ce quota. |

La référence `pnpm check postgres` a passé 174 cas de persistance et 144 cas HTTP sur PostgreSQL 18.7 jetable. La simulation PostgreSQL 16 et les campagnes historiques 6B gardent leur portée d’origine. La copie versionnée de l’audit Claude correspond à l’empreinte du contre-audit. L’original joint à la conversation précédente était absent des sources accessibles à cette exécution. [Audit Claude versionné](../audits/2026-12-04/audit-claude.md) · [Contre-audit et rapprochement avec l’original](../audits/2026-12-04/contre-audit-fondations.md#périmètre-et-provenance)

## Admission, persistance et reprises

- Les limites physiques portent sur des connexions, des requêtes simultanées par route et les lectures simultanées de preuve. PostgreSQL débite les dimensions individuelles avant le travail recevable. Pour le login et l’activation, le débit commun vient après les compteurs locaux. Le travail de demande d’inscription est réservé avec son bail après l’admission de la source. Seule une preuve valable et non consommée ouvre la voie vers la politique mot de passe puis le calcul.
- La relecture d’inscription passe par une lecture indexée de la preuve, avec quatre places par instance de repository. Une preuve exacte déjà consommée passe dans les budgets réservés de reçu. Une preuve incorrecte reste dans les limites ordinaires. L’amorçage dispose d’une route physique, d’un quota de travail et de deux baux propres à la relecture.
- Les clés variables sont limitées à 600 créations par minute et par compteur d’allocation. L’insertion s’arrête à 8 192 lignes retenues par table, clés fixes comprises au moment du contrôle. Quelques clés de fonctionnement fixes peuvent être créées à ce seuil. Les clés existantes prennent des verrous de ligne. En cas de clé manquante, la transaction est annulée avant le verrou d’allocation de table, puis les compteurs sont réévalués une fois. Le changement de chemin intervient avant tout effet durable. SMTP conserve son verrou pour préserver l’éligibilité, le stock d’intentions et leur insertion atomique.
- Les intentions d’inscription ont un second plafond de 120 par minute et 4 096 intentions inachevées retenues, expirées comprises. Les baux d’opération ont un plafond de 128 lignes par catégorie. Le nettoyage coopératif traite jusqu’à 100 lignes par instruction, avec une cadence maximale d’une passe par seconde et par instance de repository. Les budgets expirés deviennent nettoyables après une heure. Les intentions inachevées et grants inutilisés peuvent être nettoyés après 24 h d’expiration. Les reçus d’inscription, grants consommés, publications et associations d’amorçage gardent leur durabilité.
- Les transactions courtes bornent l’attente Prisma à 500 ms, l’attente de verrou à 500 ms, l’instruction à une seconde et la transaction à 1,5 s. Le chemin qui alloue prend son verrou de table avant les compteurs. La réservation du travail prend le verrou de capacité avant le crédit de travail et l’insertion du bail. La mutation métier revalide le bail et ses liaisons sous les verrous existants. Un échec de libération est récupérable à expiration. Une issue incertaine conserve les effets qui ont pu être validés.

Les limites initiales conservent les valeurs individuelles historiques. Les plafonds de stock bornent l’impact d’un nettoyage retardé. Les mêmes limites d’entrée peuvent gêner plusieurs légitimes derrière un NAT. Les clés nouvelles peuvent être temporairement refusées sous pression, tandis que les clés existantes restent admissibles dans leurs autres limites. Les baux de relecture d’amorçage ont deux places distinctes, même lorsque tous les baux de calcul ordinaires sont occupés. [Connexion](http-login.md#budgets-et-concurrence-multi-instances) · [Inscription](http-email-registration.md#anti-abus-postgresql) · [Amorçage](http-initial-device-bootstrap.md#admission-et-ressources)

Mesure du premier passage J1-C, antérieure à la correction de revue, sur PostgreSQL 18.7 jetable sous WSL2. Deux clients Prisma ont présenté 48 demandes par série, par groupes de deux, sans vérification de mot de passe ni HTTP. La série sur les clés existantes a suivi celle sur les clés nouvelles.

| Clés       | CPU Node de la série | p50 / p95      | Lignes retenues après la série |
| ---------- | -------------------- | -------------- | ------------------------------ |
| Nouvelles  | 537 ms               | 23,3 / 32,3 ms | 99                             |
| Existantes | 206 ms               | 16,5 / 25,3 ms | 99                             |

Un verrou d’allocation tenu par le premier client a produit un refus temporaire en 524 ms, avec métrique de contention et un stock stable à 99 lignes. La présentation suivante, après libération du verrou, a réussi et a porté le stock à 101 lignes. Les tests exercent aussi le refus d’allocation à 8 192 lignes et la reprise d’une intention après une passe de nettoyage de 100 lignes au plafond des intentions.

## Corrections demandées en revue

Le premier passage J1-C avait protégé le débit Argon2id, mais conservait un compteur global avant les refus locaux. La nouvelle frontière représente la saturation par des places réellement occupées. Les compteurs globaux de traitement sont imputés après les filtres locaux. Le test proxy traverse deux instances et vérifie une nouvelle session depuis la seconde source après 302 refus de la première, au-delà de l’ancien plafond de 300. Un test HTTP distinct occupe les huit places du login avec une barrière de traitement, constate un `503` supplémentaire, puis vérifie la reprise après leur libération.

En inscription, un reçu exact reste lisible lorsque le budget de politique est épuisé et qu’un ancien compteur global saturé existe encore. Une adresse incompatible avec la preuve reçoit le refus public prévu et ne crée aucune ligne dans la réserve des reçus. L’amorçage vérifie aussi qu’une seconde source conserve du travail après refus locaux. Une fois le quota d’activation épuisé et les places Argon2id ordinaires occupées, la relecture reste recevable. Les tests de cardinalité et de concurrence PostgreSQL conservent leurs assertions de stockage et d’expiration.

### Bilan de la correction

La revue indépendante avait compté 49 fichiers entre `ce88cfb` et `f9acbff`. Ses 26 fichiers source API passaient de 2 217 à 2 904 lignes, soit +687. Le tableau suivant mesure seulement la correction, par comparaison textuelle avec l’instantané local pris à son ouverture. Les volumes avant et après portent sur les fichiers effectivement modifiés dans chaque catégorie.

| Catégorie        | Fichiers | Avant | Après | Ajouts | Suppressions | Solde |
| ---------------- | -------- | ----- | ----- | ------ | ------------ | ----- |
| Code produit API | 13       | 1737  | 1770  | 394    | 361          | +33   |
| Tests            | 7        | 3083  | 3159  | 95     | 19           | +76   |
| Documentation    | 8        | 1462  | 1500  | 53     | 15           | +38   |
| Migrations       | 0        | 0     | 0     | 0      | 0            | 0     |
| Configuration    | 1        | 339   | 339   | 6      | 6            | 0     |

Les trois repositories de limitation passent ensemble de 530 à 423 lignes. La réauthentification passe de 252 à 232. La primitive de bail centralise le stockage technique, les limites de rétention, la récupération d’une expiration et la libération assainie. Chaque parcours choisit la capacité à vérifier et le crédit qu’il réserve dans sa transaction. Le nettoyage courant est coopératif. Une réservation n’efface des baux expirés que si le stock retenu a atteint son plafond. Les helpers d’admission et de budget réutilisent les mêmes délais, verrous et décisions d’allocation entre parcours. Le chemin d’allocation après rollback, la borne de lecture de preuve et les places HTTP expliquent la croissance restante. Le traitement SMTP garde son verrou transactionnel pour garantir une intention unique et respecter le plafond d’intentions.

### Coût SQL et contention

Le banc local WSL2 a comparé les deux instantanés compilés, dans deux schémas neufs du même PostgreSQL 18.7 jetable. Chaque passe utilisait deux instances Nest dans le même processus Node, chacune avec son pool Prisma, avec 36 requêtes réparties en 12 groupes de trois. Le trafic mêlait 12 connexions, 12 relectures de preuve consommée, six demandes SMTP et six finalisations. La sonde SMTP et la liste de mots de passe utilisaient des doubles synthétiques. Le compteur SQL observait les appels au pilote PostgreSQL, commandes transactionnelles comprises. Chaque passe a répondu avec 18 statuts `200`, neuf `201`, six `202` et trois `401` attendus. La métrique de contention n’a signalé aucun timeout sur ces passes.

| Variante            | Appels SQL | Requêtes/s | CPU Node | p50 HTTP | p95 HTTP |
| ------------------- | ---------- | ---------- | -------- | -------- | -------- |
| Instantané de revue | 1 133      | 26,8       | 1 544 ms | 80,2 ms  | 128,3 ms |
| Correction          | 1 036      | 27,9       | 1 182 ms | 69,4 ms  | 142,4 ms |

Le nombre d’appels SQL observé diminue de 8,6 %. La médiane s’améliore sur cette série et le p95 augmente. Le volume est faible, le délai SMTP simulé inclut une gigue et le second passage bénéficie de la chauffe du processus. Les latences et le débit restent indicatifs. Un second essai a tenu volontairement le verrou d’allocation depuis un autre client. L’instantané de revue refusait la clé existante comme la clé nouvelle. Après correction, la clé existante a été admise en 18,3 ms tandis que la clé nouvelle a été temporairement refusée en 508,1 ms.

## Argon2id serveur

Le fournisseur commun prend une de ses deux places locales avant toute réservation distribuée. PostgreSQL compte trois baux ordinaires simultanés sur les parcours connexion, finalisation et activation, plus un bail dédié à la réauthentification interne. La disponibilité locale reste exigée pour ce quatrième bail. La réservation et le crédit sont atomiques. Une réservation à démarrage incertain demeure imputée. Une erreur de calcul conserve le crédit. Le fournisseur tient la place jusqu’au callback natif et observe séparément un bail perdu avant le démarrage ou expiré pendant l’appel.

La qualification cible au plus deux processus Node simultanés avec un seul isolat applicatif chacun, remplacements compris. Le plafond physique est donc de quatre appels natifs et de 76 Mio de mémoire correspondant au seul paramètre `m` du profil. Le RSS inclut moteur, pools, allocateur et copies. Un redémarrage avec deux anciens processus exige l’arrêt de l’un d’eux avant de lancer son remplaçant. La politique de lancement des processus relève de la topologie. Les baux assurent la récupération de capacité distribuée et le refus d’une mutation tardive. La mémoire native reste sous la responsabilité des processus.

Le profil PHC et les contrôles d’encodage sont conservés. En mesure locale Node 24.22.2, OpenSSL 3.5.9, 24 dérivations synthétiques par configuration après chauffe, sans HTTP ni PostgreSQL, le palier double est passé après le palier simple dans le même processus.

| Calculs simultanés | CPU total | Temps écoulé | p50 / p95  | RSS début / pic |
| ------------------ | --------- | ------------ | ---------- | --------------- |
| 1                  | 867 ms    | 899 ms       | 32 / 54 ms | 70 / 203 Mio    |
| 2                  | 836 ms    | 500 ms       | 34 / 60 ms | 203 / 203 Mio   |

Le RSS déjà élevé au début du second palier reflète la rétention du premier. Ces mesures motivent la conservation de deux places locales et du profil existant. Elles valent pour l’environnement local et la charge synthétique. [Profil](../security/server-password-verifiers.md#fournisseur-et-profil) · [Fournisseur](../../apps/api/src/auth/password-verifier.ts)

Deux processus Node séparés ont chacun engagé deux calculs natifs et refusé le troisième en `BUSY`. La pause réelle d’un des processus pendant 175 ms avec des réservations synthétiques de 100 ms a donné deux expirations pendant l’appel et un retour à zéro des calculs en cours après reprise. Le processus témoin a terminé en 50 ms, le processus suspendu en 224 ms. Le pic RSS par processus était d’environ 109 Mio. La durée synthétique exerce l’expiration côté fournisseur. Les tests PostgreSQL exercent séparément les slots distribués et le refus d’écriture après expiration.

Le premier passage J1-C avait réservé un vrai bail de 10 s sur PostgreSQL 18.7 jetable. Le premier processus a été suspendu à l’envoi du calcul au fournisseur natif et la requête HTTP a été coupée. La seconde API a reçu `503` tant que le bail courait, puis `201` après son expiration, avant reprise du premier processus. L’ancien propriétaire a observé l’expiration et la fin native, puis PostgreSQL a refusé la création de sa session. Une seule session du compte synthétique a persisté.

## Soumission SMTP

L’éligibilité et la preuve active sont examinées avant la réservation, sous le même verrou que l’insertion de l’intention. Le cooldown et le plafond horaire de tentatives, fixé au double du plafond de soumission, restent imputés après une non-soumission certaine. Une suppression conserve la preuve antérieure et ne consomme aucun crédit d’envoi. L’intention apparaît en `submitting` avant les échanges réseau. Un refus prouvé avant soumission applique `not_submitted` et restitue une réservation de la même fenêtre. Un résultat confirmé donne `accepted`. Un timeout ou une coupure d’acceptation donne `uncertain`. Un arrêt avant l’écriture du résultat laisse `submitting` et conserve la preuve potentiellement reçue. Le déclencheur limite les transitions de soumission et préserve l’immuabilité du reçu.

La sonde de disponibilité demeure uniforme et indépendante de l’identité. Le même `202 accepted` s’applique aux demandes traitées avec un bail valide après cette sonde, y compris les suppressions et issues de soumission incertaines. Aucun renvoi automatique. [Contrat HTTP et garanties](http-email-registration.md#acceptation-indisponibilité-et-anti-énumération)

## Frontière HTTP et proxy

`API_REQUEST_PROVENANCE=direct` est le mode par défaut et celui du profil de qualification mobile. `proxy` exige une liste `API_TRUSTED_PROXY_PEERS` d’adresses exactes séparées par des virgules. Le middleware exige le pair déclaré et un seul `X-Bunny-Client-IP` valide. Il refuse les en-têtes `Forwarded` et `X-Forwarded-*` en mode proxy. La canonicalisation préserve les adresses IPv6 individuelles et ramène IPv4 encapsulée à IPv4. La fixture utilise deux écoutes API sur l’adresse loopback privée et une écoute proxy sur une seconde adresse loopback. Le mandataire de test reconstruit les en-têtes à partir du pair TCP.

La mesure S10 a précédé l’ajout de la borne de simultanéité. Trois passages alternaient 160 requêtes par taille, par groupes de huit. Express utilisait le parseur et la politique de route compilés, sur loopback, avec un terminal 401 simulé. Le client et le serveur partageaient le même processus. Le CPU et le RSS mesurent les deux côtés, avec rétention entre passages.

| Corps JSON | CPU par série | Latence p95    | Hausse du RSS au sein de la série |
| ---------- | ------------- | -------------- | --------------------------------- |
| 256 octets | 103 à 195 ms  | 4,6 à 7,0 ms   | 2 à 10 Mio                        |
| 192 Kio    | 236 à 321 ms  | 13,6 à 16,4 ms | 47 à 70 Mio                       |

Le parseur garde ses règles et limites en octets. L’API applique 128 connexions par processus et des limites de simultanéité par route JSON. Les plafonds sont de huit pour le login et pour chacune des routes du coffre, de 24 pour la demande d’inscription et de 16 pour sa finalisation. L’activation et la relecture du coffre disposent chacune de leurs propres places. Le plafond de huit du login correspond à la taille du pool Prisma. La limite de quatre lectures de preuve protège une partie de ce pool, en plus des baux séparés de l’inscription. La consommation observée reste indicative et inclut le client de mesure. Le proxy de test n’engage aucun choix de logiciel ou de réseau pour l’infrastructure cible. [Politique de confiance](j1-foundations.md#provenance-et-frontière-publique) · [Tests HTTP](../../apps/api/tests/integration/http/login-postgres.test.ts)

## Observabilité et preuves

Les deux assertions finales de proxy et de reprise SMTP ont fait l’objet de rejeux ciblés sur PostgreSQL 18.7. Le tableau API de Grafana ajoute le débit des admissions et refus par événement, les réservations et résultats SMTP, les quantiles de durée Argon2id et les calculs en cours. Les soumissions au fournisseur et les callbacks sont comptés séparément. Le délai mesure l’intervalle entre les deux et inclut le temps éventuel dans la file native. Le démarrage effectif d’un worker reste hors de l’instrumentation Node. La contention PostgreSQL, la saturation et les expirations de bail sont des catégories fermées. L’événement d’allocation observe la décision technique et la cardinalité durable se lit dans PostgreSQL. Les métriques et les logs utilisent la collecte optionnelle J1-B. La validation statique relie les trois nouveaux panneaux à la projection API et à la source Prometheus. Les labels sont bornés et ne comportent aucune adresse, preuve ou identité. [Tableau API](../../observability/grafana/dashboards/bunny-api.json) · [Métriques](../../apps/api/src/shared/observability/http-diagnostics.ts)

| Campagne                                              | Verdict | Portée                                                                                                                                                                    |
| ----------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check postgres`, référence                      | `PASS`  | 174 cas de persistance, 144 cas HTTP et contrôle SQL sur 18.7 jetable.                                                                                                    |
| `pnpm check postgres`, premier rejeu de développement | `FAIL`  | 155 sur 176 cas de persistance avant correction du déclencheur d’inscription, d’un cast SQL et de la fixture de réservation login. Étape HTTP non atteinte.               |
| `pnpm check postgres`, lot corrigé                    | `PASS`  | 178 cas de persistance, 146 cas HTTP et contrôle SQL sur 18.7 jetable, avec SMTP local et ESM.                                                                            |
| `pnpm check all`                                      | `PASS`  | Génération Prisma, compilation, TypeScript, format, lint, suites des workspaces et API ESM. 377 cas unitaires et d’architecture API, 539 cas mobiles et deux cas API ESM. |

La migration additive a aussi été exécutée sur une base 18.7 jetable contenant un reçu historique et une preuve en attente créés avec le schéma précédent. Les valeurs d’origine sont identiques après migration. PostgreSQL refuse la réécriture du reçu et l’application confirme le reçu exact puis finalise la preuve en attente.

Les contrôles après revue passent avec `pnpm check postgres` (178 cas de persistance, 148 cas HTTP et contrôles SQL) et `pnpm check all` (dont 377 cas unitaires et d’architecture API, 539 cas mobiles et deux cas API ESM). Le scénario d’équité et de reprise du coffre a été rejoué après l’ajout de l’assertion finale. Les cas SMTP, l’immuabilité du reçu et l’expiration restent intégrés dans les sélections habituelles, complétées par la mesure de contention.

## Dernières corrections après la revue de `7813ce5`

La revue indépendante a compté, depuis `ce88cfb`, 1 123 ajouts et 403 suppressions dans les 29 fichiers de production API, soit +720 lignes. Le solde est de +587 lignes de tests, +117 de documentation, +87 de schéma et migrations et +105 de configuration. Ces chiffres précèdent les deux dernières corrections. Les mesures de la série WSL2 et leurs limites gardent leur portée d’origine.

La place prise avant le parsing reste occupée jusqu’à la fin du parseur. Pour une requête qui progresse, la même place couvre la vérification de session et le traitement applicatif. La fermeture de la réponse libère la place dès que le travail en cours est terminé. Une requête déjà fermée ne commence pas de nouveau travail protégé. Le plafond de connexions et les limites par route restent distincts. La capacité de reprise du coffre reste propre à sa route. Un travail qui reste bloqué continue d’occuper sa place jusqu’à sa terminaison.

Sur la route de login, huit traitements ont chacun ouvert une transaction Prisma réelle sur PostgreSQL 18.7. Une barrière maintenait les transactions ouvertes pendant la fermeture des huit connexions clientes. Une nouvelle demande a reçu `503` sans invoquer le service ni ouvrir une transaction supplémentaire. La levée de la barrière a terminé les traitements sur erreur contrôlée et la demande suivante a emprunté le parcours normal. La barrière porte sur le traitement de la fixture. La preuve ne mesure pas un débit de production.

La demande d’inscription transmet au repository le bail obtenu avant la sonde SMTP. La transaction verrouille le bail de type demande et compare son échéance à l’horloge PostgreSQL dans l’instruction d’insertion. Le refus restaure les compteurs d’intention et de réservation de soumission de cette transaction. Une soumission déjà engagée garde son suivi SMTP même si le bail expire. Les deux cas ont été vérifiés avec le bail stocké dans PostgreSQL, une attente pilotée dans l’adaptateur SMTP et une échéance rendue passée en base. L’expiration avant la décision n’a produit ni intention ni soumission. L’expiration pendant la soumission a conservé l’état incertain et permis d’utiliser la preuve reçue.

| Catégorie            | Fichiers | Ajouts | Suppressions | Solde |
| -------------------- | -------- | ------ | ------------ | ----- |
| Code produit API     | 7        | 104    | 39           | +65   |
| Tests                | 4        | 121    | 12           | +109  |
| Documentation        | 3        | 28     | 4            | +24   |
| Schéma et migrations | 0        | 0      | 0            | 0     |
| Configuration        | 0        | 0      | 0            | 0     |

Le solde de production se répartit entre les places HTTP (+35 lignes dans la politique et +6 pour le raccordement des routes et du garde) et la vérification transactionnelle de l’inscription (+24). Les tests supplémentaires vérifient les transactions encore ouvertes après déconnexion, les deux phases du bail SMTP et la transmission du bail interne.

La validation PostgreSQL 18.7 jetable finale passe 178 cas de persistance et 150 cas HTTP. Deux passages intermédiaires ont atteint la limite de durée de Vitest sur un cas historique combinant la préparation de PostgreSQL, TLS et l’attente volontaire d’une réponse SMTP. Le délai de cette seule fixture de soumission interrompue est passé à une seconde. La campagne finale conserve les assertions de soumission, de comptabilité et d’utilisation de preuve. `pnpm check all` passe aussi, dont les 377 cas unitaires et d’architecture API, les 539 cas mobiles et les deux tests API ESM.

## Complément à la revue de `6a66dfb`

Le bilan global depuis `ce88cfb`, fourni par la revue indépendante, est de 1 204 ajouts et 419 suppressions pour le code produit API, soit +785 lignes. Les autres soldes sont de +696 pour les tests, +141 pour la documentation, +87 pour le schéma et les migrations et +105 pour les configurations. La revue juge cette croissance proportionnée aux garanties introduites.

La référence historique `ce88cfb81b38f82df1653398ab00631ff187d0e8` a été exportée en lecture seule avec `git archive --format=tar` et extraite dans un répertoire temporaire indépendant. Le commentaire global PAX de l’archive correspond à cet identifiant complet. L’empreinte SHA-256 du TAR produit est `261c59e6a635c90ccee45f5c146c9fa5e7bea2958777f3bb1c543a74c3d30c9c`. L’export et la comparaison des sources ont été vérifiés. Les sources historiques ont servi à l’inspection statique.

| Constat | Observation dans l’export historique                                                                                                                                                     | Preuve acquise sur la version corrigée                                                                                                                                                                                                                                                                                                                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S1      | `PostgresLoginLimits.admit` conserve le débit du compteur global lors d’un refus de source.                                                                                              | Le test à deux instances API derrière le proxy local obtient une session pour la seconde source alors que la première a épuisé sa limite. [Test d’équité](../../apps/api/tests/integration/http/login-postgres.test.ts#L367)                                                                                                                                                                                                   |
| S2      | Le transport désactive la confiance proxy et les contrôleurs utilisent le pair TCP. Les clients d’un intermédiaire partagent donc sa source de quota.                                    | La qualification locale vérifie la provenance transmise par un pair autorisé, la séparation entre deux sources et le refus des en-têtes ambigus. [Test de provenance](../../apps/api/tests/integration/http/login-postgres.test.ts#L367)                                                                                                                                                                                       |
| S11     | `PostgresRegistrationLimits.admitEmail` débite le compteur horaire avant le cooldown. `PostgresEmailRegistration.requestVerification` applique ce débit avant la décision d’éligibilité. | La persistance vérifie que des demandes supprimées sous concurrence ne débitent aucune réservation de soumission supplémentaire. L’intégration SMTP confirme la conservation d’une preuve en cas de résultat incertain. [Test de persistance](../../apps/api/tests/integration/persistence/auth/postgres-registration-limits.test.ts#L126) · [Test SMTP](../../apps/api/tests/integration/http/smtp-registration.test.ts#L136) |

Les trois constats concordent avec les conclusions de J1-C à la lecture des sources. Les preuves PostgreSQL 18.7 et HTTP de la version corrigée gardent leur portée d’origine. Selon la revue indépendante de `76d9879`, ChatGPT a confirmé les deux verdicts `PASS` sur GitHub Actions pour `6a66dfb`, avec 1 663 tests réussis.

### Qualification historique complémentaire

Le réexport de `ce88cfb81b38f82df1653398ab00631ff187d0e8` a réussi. Le commentaire PAX et l’empreinte SHA-256 correspondent à ceux consignés ci-dessus. L’export temporaire a été supprimé après vérification.

Les reproductions de S1, S2 et S11 restent chacune `NOT_RUN`. Le blocage porte sur l’exécution de scénarios visant à reproduire des vulnérabilités de la version historique, y compris sur une cible jetable. Les travaux de qualification réalisés pour ce complément se limitent au réexport et à sa vérification. Aucun scénario repository, SQL ou HTTP n’a été exécuté et aucun comportement historique n’a été observé à l’exécution. Aucun prérequis technique manquant n’a été identifié. Les preuves après correction figurent dans le tableau ci-dessus.

## Acceptation définitive

ChatGPT a vérifié la révision `8dba56a` et confirmé que seul le présent rapport a changé depuis `76d9879`. Après cette revue indépendante favorable, le développeur a définitivement accepté J1-C, son bilan quantitatif et ses limites résiduelles.

Le développeur a jugé le niveau de preuve suffisant pour accepter le lot avec les reproductions avant correction de S1, S2 et S11 classées `NOT_RUN`. L’arbitrage repose sur l’inspection des sources historiques, les causes ainsi confirmées, les tests discriminants PostgreSQL 18.7 et HTTP sur la version corrigée, les preuves sous concurrence et les deux verdicts `PASS` sur GitHub Actions pour `6a66dfb` (1 663 tests réussis). L’observation des trois comportements historiques à l’exécution reste hors des preuves acquises.

À la clôture de J1-C, J1-D attendait l’autorisation explicite du développeur. Le lot a depuis été réalisé et accepté. [Acceptation de J1-D](j1-d-session-lifecycle.md#acceptation-définitive) · [Plan des lots](j1-foundations.md#5-lots-et-critères-dacceptation)

## Limites de la qualification

- La matrice avant/après reste partielle pour S1, S2 et S11. Les observations initiales proviennent de la lecture du code et des preuves historiques. Les scénarios corrigés établissent les garanties dans les conditions des suites.
- La frontière proxy est locale et privée, avec plusieurs instances HTTP. La qualification de l’entrée TLS, du cloisonnement réseau et du NAT cible reste requise avant exposition. Grafana provisionne les panneaux à partir des fichiers source. Leur vérification en supervision quotidienne relève d’une campagne distincte.
- La fermeture HTTP et l’expiration d’un bail PostgreSQL pendant une suspension réelle ont été vérifiées sur le login avec deux processus. L’ordonnancement de redémarrage et la charge soutenue du futur hébergement demandent leurs propres preuves.
- La migration additive a été appliquée aux cibles jetables de qualification. Les évolutions de session et d’appareil de J1-D et la dérivation côté client de J1-E/F restent à leurs jalons. SEC-CRYPTO-002/003, les conditions de l’ADR-003 et le verrou métier iOS restent applicables.

J1-C relève du commit J1-C/D/E défini dans le découpage définitif de J1. [Découpage des commits](j1-foundations.md#5-lots-et-critères-dacceptation)
