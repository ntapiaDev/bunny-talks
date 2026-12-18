# Inscription HTTP et vérification e-mail — jalon 4.4C2A

## Contrat synthétique J1-F.2

Sous `/v1/auth/registration`, les quatre POST utilisent des DTO fermés et refusent les doublons JSON.

- `request` reçoit `email` et `installationCommitment` (SHA-256 sur les 32 octets de la preuve `i1`). L’accusé `202` est uniforme.
- `prepare` reçoit `email`, `token` et `installation`. Les deux preuves fixent le sélecteur d’installation et le descripteur sous verrou d’intention.
- `complete` ajoute `descriptor`, `credentialSecret` et `operationId`. Le serveur prépare le PHC binaire hors verrou. Il crée ensuite dans le même commit l’identité vérifiée, le credential, l’appareil en attente désigné et le reçu. Après commit, une nouvelle finalisation renvoie `409`.
- `receipt` utilise le même contexte avec le descripteur et l’identifiant d’opération, sans `credentialSecret`. Le résultat minimal est `account-created` si le reçu est exact, `missing` si l’issue durable reste absente à la lecture, ou `expired` si l’intention authentifiée a expiré sans commit. La lecture prend le verrou de l’intention pour ordonner l’expiration avec la finalisation. Le reçu est lisible dans les 24 h qui suivent la finalisation par les mêmes preuves. Un rejet ou un état incertain ne délivre aucune session.

Après une issue incertaine, le mobile interroge le reçu sans KDF. Avec `missing`, la première émission peut encore aboutir. Une action distincte permet de ressaisir le même mot de passe et de réémettre **la même opération**, après une nouvelle lecture `missing`. L’installation, le descripteur, la preuve e-mail et l’identifiant restent ceux de la tentative. Le premier commit sous verrou gagne et toute finalisation suivante est refusée. Le reçu confirme le résultat de l’opération et la connexion vérifie séparément le mot de passe retenu. Un refus de réémission conserve le journal pour la lecture suivante. Seul un reçu exact ou l’expiration authentifiée permet de retirer cette préparation. Après expiration, la demande d’une nouvelle preuve est une action séparée.

Si la fenêtre de lecture du reçu est passée ou si l’intention expirée a déjà été purgée, le refus de preuve laisse la préparation en place. La reprise au-delà de ces fenêtres demanderait un parcours distinct capable de résoudre l’issue avec des preuves encore valides.

Le chemin actif J1 utilise le credential dérivé et le contrôle HIBP côté client réalisé en F.3. L’inscription est désactivée par défaut. Les verrous d’activation s’appliquent aux quatre opérations. [Contrat cible J1](../security/authentication-j1.md) · [Verrous d’activation](technical-watchpoints.md#blocages-et-restrictions-dactivation)

## Évolution approuvée en conception pour J3-B.2

`request` gagne le champ facultatif `emailLanguage` (`fr` ou `en`). Le client officiel transmet sa langue d’interface effective sur cette installation. Le transport sélectionne l’un des deux modèles de courriel typés près de son consommateur et applique l’anglais en l’absence du champ. La valeur sert uniquement à cet envoi. L’accusé `202`, l’admission, les quotas, la durée de la preuve et les restrictions SMTP conservent leur sémantique.

`complete` reçoit en plus `birthDate` au format `YYYY-MM-DD` et `termsVersion`, qui identifie le texte effectivement accepté. Le package `validation` partage la validation du calendrier et le calcul d’éligibilité à partir d’une date de référence explicite. Le jour UTC fait foi. L’anniversaire d’une naissance le 29 février est fixé au 1er mars les années non bissextiles pour l’éligibilité à partir de 18 ans. Le serveur contrôle les données avant le calcul coûteux, puis au moment de la finalisation sous verrou. La date de naissance reste privée et est enregistrée comme `date` PostgreSQL. La transaction de création enregistre la version acceptée et l’instant constaté par le serveur avec le compte, l’identité e-mail, le credential, l’appareil désigné en attente et le reçu. L’âge est dérivé à la demande. Les comptes historiques conservent des valeurs inconnues si ces informations manquent.

Le texte versionné est embarqué en français et en anglais. La version acceptée doit correspondre à ce texte et à une version que le serveur accepte au moment du commit. Sur une preuve valide, `complete` renvoie `412 TERMS_VERSION_OUTDATED` pour une version obsolète. Le client présente le texte applicable pour une nouvelle acceptation, ou indique qu’une mise à jour est nécessaire. Le reçu continue de résoudre la tentative d’origine. Le serveur refuse l’activation synthétique hors du profil de qualification. Le raccordement produit synthétique est réservé à Android Debug sur l’origine locale de qualification, avec les restrictions HTTPS existantes. L’observation native de ce raccordement reste `NOT_RUN`. L’usage réel attend le texte définitif approuvé et les preuves de la cible. [Présentation et reprise sur mobile](../product/user-experience.md#2-parcours-1--première-ouverture-et-inscription)

`prepare` et `receipt` gardent leur portée et leurs preuves. Le DTO de `receipt` reste indépendant de la version des conditions et de la date, y compris pour un reçu historique. Dans la préparation mobile versionnée, la date et la version des conditions figent les champs de la finalisation. Le mot de passe, la preuve e-mail brute, le secret dérivé, le résultat HIBP et la langue du courriel restent hors journal. Le lecteur garde la préparation historique consultable par reçu. Après une émission possible, le mobile conserve la préparation jusqu’à un résultat terminal applicable et confirme l’écriture du journal avant de publier ce résultat. Un refus, une indisponibilité ou `missing` laisse l’issue antérieure ouverte. Une préparation historique admet uniquement la consultation du reçu. Pour une préparation courante, `missing` permet de proposer un rejeu explicite pour la preuve consultée. Le rejeu exige une lecture fraîche selon le contrat J1. Un refus `412` lors du rejeu conserve la préparation et sa version d’origine. Un premier refus certain invalide l’acceptation du brouillon.

Les DTO fermés, le serveur, le mobile et les fixtures évoluent ensemble. **Intégration ciblée `PASS` sur PostgreSQL 18.7 jetable**, 58 cas sur HTTP Nest, persistance et SMTP TLS réel, dont l’entrée compilée. Elle couvre notamment l’atomicité des données de compte et de la finalisation, le rollback, la concurrence, la réponse perdue, la langue du courriel et le refus des conditions obsolètes. Les suites ciblées de validation et du propriétaire mobile couvrent le seuil d’âge, le journal historique, l’abandon et les nombres d’opérations. Le parcours natif conserve ses propres critères. [Qualifications et mesures](mobile-qualification-prerequisites.md#qualifications-standard-après-la-consolidation-de-bunny-ui)

Les sections suivantes conservent le contrat 4.4C2A et ses preuves historiques, dont les anciens corps de requête, le contrôle HIBP serveur et la sémantique du rejeu à cette date.

## Audit initial

La base 4.4C1 bis possède un propriétaire Prisma/pool unique (`DatabaseModule`), un guard global de session, une exemption publique explicite, des politiques d’entrée attachées aux routes, un filtre assaini et des tests HTTP réels. Les options Express seules ne suffisent pas à imposer la casse et les slashs aux routeurs déjà créés par Nest. Les comportements historiques de `/health/live` et `/v1/session` sont donc conservés ; les nouvelles routes utilisent une politique exacte commune.

`PostgresEmailRegistration` possède déjà la canonicalisation partagée, les preuves opaques `e1`, l’expiration de 30 minutes, le contrôle obligatoire de compromission, Argon2id natif borné et une finalisation transactionnelle avec reçu durable. La demande interne historique crée toutefois une intention par appel, même pour une identité existante. Elle ne constitue pas seule une capacité publique sûre. Les adaptateurs de livraison et de compromission n’ont pas d’implémentation de production avant ce jalon.

Les migrations historiques, les primitives de session/réauthentification/amorçage et les formats cryptographiques restent inchangés. Les modèles de budget et de bail sont ajoutés par `20261116000000_registration_http_limits` ; une migration appliquée ne doit pas être réécrite.

## Identité de connexion et vérificateur

`EmailRegistration` conserve une intention temporaire puis le reçu de consommation. `EmailIdentity` lie l’adresse vérifiée au compte. Les nouveaux `Account.id` sont des UUID serveur indépendants de l’adresse. La forme d’affichage d’origine est conservée. Elle reste la destination de toute notification sensible future destinée à une identité déjà vérifiée. La preuve d’inscription est liée à l’intention et à l’adresse. L’autorisation d’un appareil relève d’un parcours indépendant.

La politique V1 accepte le sous-ensemble ASCII du schéma `loginEmailSchema`, jusqu’à 254 caractères au total, 64 pour la partie locale et 63 par label DNS. Le domaine contient plusieurs labels. La clé entière est en minuscules ASCII sous collation PostgreSQL `C`, avec unicité. Points et suffixes `+` restent significatifs. Les espaces, commentaires, caractères de contrôle, littéraux IP et Unicode sont refusés. Toute prise en charge d’IDNA ou SMTPUTF8 au-delà du code actuel demande une décision séparée.

La preuve opaque `e1` contient un UUID et 32 octets aléatoires. Seul SHA-256 du secret est conservé. La durée est de 30 minutes avec expiration exclusive. Les triggers imposent l’immuabilité de la liaison et la cohérence de la consommation et des dates. La preuve consommée donne accès à son résultat historique. La comparaison du secret de preuve est à temps constant. Le port de contrôle des mots de passe échoue fermé lorsque le contrôle obligatoire est indisponible.

`20261115030000_email_registration` introduit les tables et `verifierUpdatedAt`. La migration `20261115040000_email_casefold` vérifie les collisions avant le changement de clé, sous transaction, sans changer les adresses d’origine. Les comptes antérieurs conservent une date de vérificateur inconnue (`NULL`). Le trigger date les insertions ultérieures et les changements effectifs de PHC, y compris un renouvellement de profil. La date du vérificateur ne suffit donc pas à établir celle d’un changement de mot de passe. L’encodage du mot de passe partagé avec le coffre conserve la distinction entre NFC et NFD. La politique de création et l’exploitation du contrôle de compromission restent à qualifier pour le produit public.

## Contrats HTTP

| Route                                 | Corps JSON strict                                                                    | Succès                                |
| ------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------- |
| `POST /v1/auth/registration/request`  | `{ "email": "Alice@example.com" }`                                                   | `202 { "status": "accepted" }`        |
| `POST /v1/auth/registration/complete` | `{ "email": "Alice@example.com", "token": "e1.<uuid>.<secret>", "password": "..." }` | `200 { "status": "account-created" }` |

Aucun jeton, reçu interne, `accountId`, cookie, session ou appareil dans ces réponses. `account-created` constate l’existence du compte vérifié et du vérificateur Argon2id. Il ne signifie ni connexion, ni autorisation d’appareil, ni publication ou ouverture du coffre.

Les schémas Zod partagés refusent les champs supplémentaires et les types incorrects. Le jeton est borné à 128 caractères, le mot de passe à 1 024 unités UTF-16 au transport, puis à **1 024 octets UTF-8 et au moins 15 points de code** par la politique existante. La borne de transport n’exclut aucun mot de passe valide selon cette politique. Aucun trim, normalisation Unicode ou changement de casse du mot de passe. Un surrogate isolé est refusé par l’encodeur existant.

La limite JSON reste 8 Kio, y compris en flux. Pas de compression ni de corps sans type approprié. Les erreurs de validation ne sérialisent jamais les détails Zod ni les valeurs reçues. Les routes exactes refusent les paramètres de requête (`400`), les variantes de casse, slash final ou encodage de chemin (`404`), et les méthodes autres que POST (`405`, `Allow: POST`), notamment GET, HEAD et OPTIONS. Aucune preuve n’est consommée par GET. Les erreurs de parsing précèdent la politique de chemin/méthode, comme dans la fondation existante. Les autres routes conservent leur politique historique. Les réponses portent `no-store`, sans CORS ouvert ; la confiance proxy reste désactivée.

## Composition et frontières

`AppModule` transmet la même instance de `DatabaseModule` à `SessionModule` et `RegistrationModule`. Ce dernier ne crée pas de client ni de pool et n’exporte aucune capacité privilégiée.

- `RegistrationController` valide le transport avec Zod et utilise exclusivement `RegistrationHttpService`.
- `RegistrationHttpService` compose les budgets, les baux, la disponibilité indépendante de l’adresse, la temporisation et la projection publique. Il obtient la source de la politique de provenance J1-C.
- `PostgresEmailRegistration` conserve la création d’intention et la finalisation. Avec la protection injectée par le module HTTP, l’admission par adresse et l’insertion sont atomiques ; le budget de calcul est vérifié avant Argon2id. Les anciens appels internes restent compatibles, sans prétendre être protégés contre un appelant public.
- `PostgresRegistrationLimits` porte les compteurs et baux partagés, leur coordination et le nettoyage borné.
- `SmtpRegistrationEmail` et `PwnedPasswords` implémentent les ports existants. La sonde SMTP facultative du port historique est exigée par la composition HTTP ; son absence échoue explicitement.

Il n’y a ni nouveau découpage systématique en quatre couches, ni repository exporté au contrôleur, ni nouvelle primitive cryptographique. Les règles de mot de passe restent indépendantes de Nest et d’Express.

## Transport réel SMTP

Nodemailer **10.6.0** est la seule nouvelle dépendance d’exécution. Le serveur SMTP **3.21.6** est une dépendance de développement réservée aux tests. Ces versions fournissent leurs propres déclarations TypeScript ; aucune dépendance `@types` supplémentaire n’est nécessaire.

Le transport impose TLS avec validation du certificat et TLS 1.2 minimum : TLS implicite par défaut, ou STARTTLS obligatoire lorsque `REGISTRATION_SMTP_SECURE=false`. Aucun mode SMTP en clair, certificat ignoré, transport console, JSON ou boîte de développement n’est proposé. L’expéditeur et l’enveloppe viennent exclusivement de la configuration serveur. Un message contient la preuve et sa date d’expiration, jamais le mot de passe. Les accès aux fichiers et URL sont interdits, les logs et le debug SMTP désactivés.

Le message demande de copier la preuve dans Bunny Talks. **Aucune URL n’est produite** : ni origine dérivée de Host, ni endpoint GET de consommation, ni interface mobile. Une intégration future de liens devra choisir une origine approuvée et protéger fragment, logs et navigation.

La qualification 3C2 réutilise uniquement `smtp-server` déjà présent en dépendance de développement pour un puits TLS local, authentifié, à boîte mémoire bornée. Cette fixture n'est ni un fournisseur ni un composant de production. Toute demande réelle de finalisation conserve `PwnedPasswords` : elle nécessite une sortie HTTPS vers `api.pwnedpasswords.com` (requête de préfixe SHA-1 paddée), limitée à deux secondes, sans redirection; une indisponibilité produit un échec fermé `POLICY_UNAVAILABLE`. Aucun service externe n'est appelé par les tests du puits SMTP seuls.

Chaque demande admise effectue la même sonde de connexion/authentification, avant toute décision dépendant de l’adresse. L’API publique documentée `SMTPConnection` permet de fermer effectivement la sonde à son délai total ; `sendMail` utilise un `AbortSignal` qui ferme la connexion d’envoi dans la version installée. Les délais DNS, connexion, bannière et socket sont également bornés. Le code public et les types installés ont été examinés ; aucun accès à une propriété privée Nodemailer n’est utilisé.

Références : [transport SMTP](https://nodemailer.com/smtp), [API SMTPConnection](https://nodemailer.com/extras/smtp-connection), [options des messages et annulation](https://nodemailer.com/message).

## Acceptation, indisponibilité et anti-énumération

`accepted` signifie qu’une demande a été traitée et, si elle est éligible, admise durablement. Cette sémantique ne garantit **ni envoi ni réception**. Pour une adresse déjà inscrite, en attente ou limitée par adresse, aucune nouvelle preuve n’est envoyée, et le même `202` est retourné. Aucune variante fournie par le demandeur ne sert de destination lorsque la clé canonique possède déjà une identité vérifiée.

Une erreur de configuration empêche l’activation. Une sonde SMTP indisponible produit `503 DELIVERY_UNAVAILABLE` indépendamment de l’existence de l’adresse. Une erreur de base avant admission est distinguée d’un résultat d’écriture incertain.

L’écriture d’une intention avec réservation précède la soumission. L’insertion et la vérification du bail de demande utilisent la même instruction PostgreSQL, après la sonde de disponibilité. Un bail expiré avant cette décision produit un `429` et annule les effets de la transaction d’intention. Une soumission déjà engagée suit la comptabilité et les règles de reprise SMTP. Une suppression par éligibilité, redondance ou cooldown préserve la preuve active et ne réserve pas de nouvel envoi. Un échec certain avant soumission restitue le crédit de la même fenêtre. Le cooldown et le budget de tentatives restent imputés. Une acceptation SMTP ou une issue incertaine conserve le crédit et laisse la preuve recevable jusqu’à son échéance. Un arrêt après la réservation peut laisser l’état `submitting`, traité comme incertain. Toute demande suivante passe par la politique normale, sans réémission automatique. La réponse publique est identique après ces issues.

La partie dépendant de l’adresse est temporisée jusqu’à `2 × délai SMTP + 2 000 ms`, plus un aléa de 0 à 100 ms : **6 secondes par défaut**. Le nettoyage, les quotas par source et l’acquisition du bail précèdent cette partie et ne consultent pas l’identité. Le bail reste occupé durant l’attente pour borner le nombre de requêtes suspendues. Un budget par adresse ne produit jamais un `429` observable ; les `429` publics concernent la source, les présentations de preuve, les budgets globaux ou la concurrence.

Les tests comparent les codes/corps des cas inconnu, existant, en attente, limité et SMTP incertain, et contrôlent localement le plancher de durée. Ils ne prouvent pas l’indiscernabilité statistique sous charge, panne ou pause du processus. La temporisation ne protège pas contre toutes les attaques de corrélation ni contre un administrateur de base ou fournisseur SMTP malveillant.

## Contrôle des mots de passe compromis

`PwnedPasswords` utilise le client fetch natif de Node. Seuls les **cinq premiers caractères hexadécimaux SHA-1** du mot de passe exact sont transmis en HTTPS à une origine fixe. La comparaison du suffixe entier se fait localement. SHA-1 est ici le format de l’API de recherche, jamais un vérificateur de mot de passe stocké.

La requête demande `Add-Padding: true`, refuse les redirections et possède un délai total de deux secondes. La lecture du flux est bornée à 128 Kio ; les réponses non 200, trop courtes, malformées, tronquées détectables, dupliquées ou trop grandes échouent fermées. Les entrées de remplissage de compteur nul ne constituent pas une compromission. Ni mot de passe ni empreinte complète ne sont journalisés. Une sonde réelle avec une valeur publique de démonstration a révélé des plages valides de plus de 2 000 lignes ; le plafond initial de lignes a été retiré et remplacé par la seule borne en octets, avec un test de régression. La sonde réelle réussit après correction. L’adaptateur ne fait pas de recherche incrémentale pendant la saisie et ne conserve pas de cache de mots de passe.

Le minimum provisoire de 15 points de code, la borne UTF-8 et l’absence de normalisation restent inchangés. Une dépendance de disponibilité au service distant demeure ; il n’existe aucun corpus miniature de repli. La k-anonymité réduit les données transmises sans masquer le préfixe, l’adresse du serveur ou le moment de la requête au fournisseur. Référence et attribution : [Have I Been Pwned — Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords).

## Anti-abus PostgreSQL

Tous les écrivains HTTP utilisent le même PostgreSQL et une clé HMAC serveur partagée. Les clés de compteurs sont des HMAC-SHA-256 avec séparation par portée, sans adresse e-mail, IP ou jeton en clair. Une rotation de clé réinitialise les budgets observables : elle doit être coordonnée, jamais utilisée comme réinitialisation de quota ordinaire.

| Budget par défaut                           | Fenêtre         | Ressource                                                                                |
| ------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| 10 demandes par source                      | 1 h             | Présentations locales                                                                    |
| 160 demandes recevables                     | 1 min           | Travail commun sous 16 baux par défaut, plafonné par `REGISTRATION_REQUESTS_GLOBALLY`    |
| 3 réservations par destinataire             | 1 h             | Soumissions éligibles                                                                    |
| 6 tentatives de livraison par destinataire  | 1 h             | Double du plafond d’envoi, crédit conservé en cas de non-soumission certaine             |
| 1 tentative de livraison par destinataire   | 60 s            | Cooldown des demandes éligibles, conservé en cas de non-soumission certaine              |
| 20 par source et 10 par sélecteur de preuve | 1 min et 30 min | Traitement des tentatives de finalisation                                                |
| 40 vérifications de politique               | 1 min           | Travail commun, deux baux distincts                                                      |
| 20 réservations Argon2id                    | 1 min           | Après preuve et politique, avec place physique et bail                                   |
| 60 reçus autorisés                          | 1 min           | Budget partagé de traitement des recevables avec limites distinctes par source et preuve |

L’entrée HTTP borne à 24 les demandes d’inscription simultanées et à 16 les demandes de finalisation simultanées par instance. La finalisation et la relecture utilisent le même contrat HTTP et une recherche indexée par identifiant de preuve, limitée à quatre lectures simultanées par repository jusqu’à leur résolution. Le rapprochement de l’adresse et de l’empreinte de preuve précède l’accès aux quotas réservés de reçu. Les budgets de politique et de calcul s’appliquent après classification d’une preuve valide en finalisation ordinaire.

Le destinataire correspond à la clé canonique de l’identité. Points et suffixes `+` restent significatifs. Une entrée malformée qui passe la validation de transport compte comme présentation locale. La vérification d’une preuve consommée ouvre un budget de reçu dédié sans passer par le contrôle de mot de passe ni le KDF.

L’allocation est bornée par fenêtre et par stock. La transaction d’émission sérialise les destinataires entre instances et écrit ensemble l’intention et la réservation. Les baux de demande, de politique et de calcul sont admis avec leur budget de travail dans une transaction courte. Le calcul et les échanges réseau se déroulent hors transaction. Les paramètres et leur qualification sont décrits dans le [rapport J1-C](j1-c-availability.md).

## Intention, transaction et reprise

La canonicalisation existante est réutilisée sans duplication : clé insensible à toute casse ASCII, adresse originale conservée, points et suffixes `+` significatifs, Unicode refusé en V1. La destination de vérification est l’adresse exacte admise, pas une variante d’une identité existante. Le serveur SMTP peut normaliser la casse DNS du domaine ; la partie locale et la valeur applicative conservée restent distinctes de la clé de comparaison.

La finalisation reste celle de 4.4A : contrôle de la preuve, politique et Argon2id hors transaction, puis verrou de l’intention, relecture, expiration, index unique canonique, compte, identité, vérificateur et reçu dans un commit. Les collisions ne laissent pas de compte partiel. Un échec de commit ou du pilote ne prouve pas un rollback : `OUTCOME_UNKNOWN` demande de rejouer la même adresse et la même preuve.

Après réponse perdue, répéter exactement le POST de finalisation retourne le même `200 account-created`, y compris après redémarrage et expiration de la preuve consommée, sous réserve des quotas. Le reçu durable est lu avant tout nouveau contrôle de mot de passe ou calcul. Un autre mot de passe dans un rejeu ne le modifie pas et ne l’authentifie pas ; ce comportement historique n’est pas un changement de mot de passe. Aucun reçu n’est une capacité de connexion ou d’amorçage.

Le nettoyage coopératif supprime au plus 100 lignes par table et par demande admise par source : compteurs périmés depuis plus d’une heure, baux expirés et intentions **non consommées** expirées depuis plus de 24 heures. `FOR UPDATE SKIP LOCKED` évite les lignes en cours de traitement. Les intentions encore valides et les expirations récentes sont conservées ; **aucun reçu consommé n’est purgé**. Sans trafic, le nettoyage n’avance pas. Une politique de conservation définitive des reçus et une planification d’entretien opérationnelle restent à établir sans casser la reprise autorisée.

## Erreurs publiques

Toutes les réponses sont `{ "error": { "code": "..." } }`, sans détail Prisma, SMTP, Argon2id, Zod ni secret.

| Statut    | Code                                           | Signification                                                                                          |
| --------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 400       | `BAD_REQUEST`                                  | corps, types, champs ou requête malformés                                                              |
| 400       | `INVALID_VERIFICATION`                         | preuve incorrecte, expirée, autre adresse ou collision métier ; aucune indication publique d’existence |
| 404 / 405 | `NOT_FOUND` / `METHOD_NOT_ALLOWED`             | chemin / méthode refusé                                                                                |
| 413 / 415 | `PAYLOAD_TOO_LARGE` / `UNSUPPORTED_MEDIA_TYPE` | transport refusé                                                                                       |
| 422       | `PASSWORD_REJECTED`                            | politique ou compromission refusant le nouveau secret                                                  |
| 429       | `TOO_MANY_REQUESTS`                            | source, preuve, calcul ou concurrence limités                                                          |
| 503       | `DELIVERY_UNAVAILABLE`                         | disponibilité SMTP indépendante de l’adresse, avant admission                                          |
| 503       | `PASSWORD_CHECK_UNAVAILABLE`                   | contrôle de compromission indisponible, échec fermé                                                    |
| 503       | `SERVICE_UNAVAILABLE`                          | inscription désactivée, budgets/base ou ressource cryptographique indisponibles                        |
| 503       | `OUTCOME_UNKNOWN`                              | résultat d’écriture incertain ; rejouer le POST exact, sans supposer un échec de création              |
| 500       | `INTERNAL_ERROR`                               | autre erreur assainie, sans réflexion de son contenu                                                   |

Un échec SMTP après admission n’est pas une erreur publique de livraison : l’accusé `accepted` reste celui de la demande. Le client ne doit jamais l’afficher comme un e-mail livré.

## Configuration et exploitation

Voir `apps/api/.env.example`. `REGISTRATION_ENABLED=true` exige un hôte SMTP, un port valide, des identifiants non vides, une adresse d’expéditeur ASCII valide et `REGISTRATION_HMAC_KEY` contenant 32 octets aléatoires hexadécimaux minuscules. La configuration invalide échoue avant création de l’application, sans afficher de valeur. Avec l’inscription désactivée, les routes historiques restent utilisables et aucune sonde SMTP n’est faite.

Les limites de base se configurent par les variables `REGISTRATION_*` de l’exemple. Les bornes empêchent notamment un cooldown inférieur à 60 s, plus de deux finalisations concurrentes et un délai SMTP supérieur à 3 s. Le plancher de réponse est dérivé de ce délai, sans option d’environnement pour le supprimer. Les tests peuvent construire une composition explicite avec adaptateurs rapides et plancher raccourci ; aucun sélecteur de fixture n’existe dans le serveur.

Avant exposition publique : TLS d’entrée et protection générale des requêtes, déploiement/migration coordonnés, secret HMAC identique entre instances, protection des secrets SMTP, qualification du fournisseur réel et de sa délivrabilité, SPF/DKIM/DMARC appropriés, surveillance assainie de disponibilité, métriques de charge et pauses de processus, restauration de PostgreSQL, entretien/rétention et tests de charge. L’acceptation sans garantie de livraison doit être reflétée dans l’UX. Aucun fournisseur de production n’a été configuré et aucun e-mail réel n’a été envoyé à une boîte externe pendant les tests.

## Vérifications et revue

Les suites restent séparées : unitaires dans `pnpm test`, PostgreSQL dans `test:persistence`, Nest HTTP/SMTP/ESM dans `test:http`. Les fixtures conservent les garde-fous localhost, base `bunny_talks_test`, PostgreSQL 18.7 et schéma aléatoire exclusivement supprimable. Les premières tentatives ont échoué parce que le bac à sable bloquait le réseau puis parce qu’aucun serveur n’était lancé ; une instance 18.7 temporaire a été compilée depuis les sources officielles vérifiées par SHA-256, sans modification du `.env` privé.

Les résultats finaux exécutés sont consignés en fin de ce document. Les tests de timing contrôlent un plancher local, pas une absence universelle d’énumération. La qualification SMTP utilise un serveur local et une autorité de test approuvée explicitement ; elle ne désactive jamais TLS ni la validation de certificat.

Points de revue prioritaires : sémantique `202` après SMTP incertain, consommation atomique des budgets, suppression des demandes pour identités/pending, baux et pauses au-delà de 60 s, politique exacte des chemins, erreurs sans secrets, reprise sans authentification, conservation des reçus.

Alternatives écartées : Redis uniquement pour ce jalon (PostgreSQL suffit aux budgets partagés), compteurs mémoire (insuffisants entre instances), transport console (aucun envoi réel), SMTP développé à la main, corpus miniature ou ouverture en cas d’erreur, outbox avec preuve brute persistée (nécessiterait une nouvelle garantie et sa conception de sécurité), suppression de reçus à expiration (casserait la reprise).

Fichiers créés : les sept fichiers `src/auth/registration/{postgres-registration-limits,pwned-passwords,registration-config,registration-http.service,registration.controller,registration.module,smtp-registration-email}.ts`, la migration, `packages/validation/src/schemas/registration.schema.ts`, les nouveaux tests de schémas, `registration-http.test.ts`, `pwned-passwords.test.ts`, `postgres-registration-limits.test.ts`, `registration-postgres.test.ts`, `smtp-registration.test.ts`, le support `registration-fixture.ts` et ce document.

Fichiers modifiés : `app.module.ts`, `config.ts`, `postgres-email-registration.ts`, `registration-policy.ts`, `shared/http/{http-policy,http-error-filter}.ts`, le schéma Prisma, `apps/api/{package.json,.env.example}`, `pnpm-lock.yaml`, l’index validation, les tests d’architecture, le test HTTP historique (désactivation explicite et mesure de fermeture du pool isolée par PID) et les documents directement concernés par le jalon.

Préconditions de 4.4C2B : revue de 4.4C2A, contrat de connexion séparé, budgets adaptés à la vérification Argon2id et à l’énumération, réutilisation de la primitive de session validée, appareil initialement non autorisé et distinction stricte entre connexion et amorçage 4.4B. Aucun de ces endpoints n’est ajouté ici.

Commit recommandé : `feat(api): add protected HTTP email registration and verification`.

## Résultats de qualification — 16 novembre 2026

Environnement : Node 24.22.2, pnpm 10.34.9, NestJS 12.5.0, Prisma 7.10.1, PostgreSQL 18.7 temporaire sur loopback, schémas dédiés aléatoires. Aucun secret privé ni `.env` modifié. Le serveur temporaire est arrêté après la qualification.

| Vérification                 | Résultat                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                  | Réussi dans tous les workspaces concernés ; inclut les tests d’architecture et de répartition exhaustive des suites |
| `pnpm typecheck`             | Réussi, y compris mobile et tests API                                                                               |
| `pnpm lint`                  | Réussi                                                                                                              |
| `pnpm format:check`          | Réussi après formatage du lockfile généré par pnpm                                                                  |
| `pnpm -r --if-present build` | Réussi pour tous les packages ayant un build                                                                        |
| Prisma generate / validate   | Réussis ; migration appliquée uniquement aux schémas de qualification                                               |
| PostgreSQL réel              | **145 tests réussis dans 10 fichiers**                                                                              |
| HTTP / SMTP / ESM réels      | **79 tests réussis dans 4 fichiers**, dont 9 SMTP/ESM avec adaptateur réel                                          |
| Pwned Passwords réel         | Sonde réussie avec une valeur publique, sans mot de passe brut ni empreinte complète transmis                       |

Le premier passage HTTP global a identifié une mesure historique trop large : elle comptait tous les processus `bunny-talks-http` des suites parallèles. Le test occupe maintenant les huit places de son propre pool pour en identifier les PID, puis vérifie leur disparition après fermeture et l’unique appel à `$disconnect`. Aucune protection de production n’a été assouplie et aucun test n’a été retiré.

La qualification ESM importe tous les modules compilés, démarre le serveur historique compilé et démarre aussi une instance compilée avec le vrai adaptateur SMTP, une autorité locale de test et PostgreSQL. Cette dernière accepte la demande HTTP, soumet réellement le message SMTP, refuse une mauvaise preuve de finalisation, n’émet aucune sortie contenant les secrets et s’arrête proprement. Le fournisseur SMTP externe, la réception en boîte et les performances/indiscernabilité en production ne sont pas qualifiés.
