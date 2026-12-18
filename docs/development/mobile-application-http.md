# Contrat HTTP applicatif mobile

## Opérations serveur

| Besoin                   | Routes actuelles                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| Inscription              | `POST /v1/auth/registration/request`, `/prepare`, `/complete` et `/receipt`                      |
| Connexion                | `POST /v1/auth/login/descriptor`, puis `POST /v1/auth/login`                                     |
| Session                  | `GET /v1/session`, `POST /v1/session/renew` et `/recover`                                        |
| Déconnexion              | `POST /v1/session/logout` et `/logout-receipt`. `DELETE /v1/session` reste disponible pour `s1`. |
| Initialisation du coffre | `POST /v1/vault/bootstrap`, puis `/receipt`                                                      |

Les limites serveur des requêtes JSON sont de 8 Kio en général, de 1 Kio pour les POST de cycle de session et de 192 Kio pour les deux routes de coffre initial. Les opérations métier traitent explicitement les issues inconnues et les reprises après perte de réponse; le transport ne décide pas de ces reprises.

Contrats serveur de référence : [inscription et vérification e-mail](http-email-registration.md), [connexion](http-login.md), [sessions](http-sessions.md), [réauthentification](reauthentication-grants.md) et [amorçage initial/récupération de reçu](http-initial-device-bootstrap.md).

## Client et réponse

Le client accepte GET, POST et DELETE sur les chemins `/v1/` définis, utilise uniquement HTTPS et un Bearer fourni explicitement. POST est la seule méthode avec corps JSON. Les redirections sont refusées et le client applicatif commun ne relance pas les requêtes. Le profil natif accepte au maximum deux opérations simultanément actives. Un GET explicitement autorisé peut bénéficier de reprises transparentes après une perte réseau ou une erreur de cadrage admissible, dans la même opération, avec les mêmes paramètres, la même échéance et le même signal d’annulation. POST et DELETE sont protégés contre les réémissions après réception possible.

Concevoir chaque futur GET sur URLSession comme une opération sûre et idempotente face aux réémissions internes, sans consommation irréversible de droits ni mutation métier sensible implicite. L’[ADR-004](../architecture/decisions/004-bounded-mobile-api-responses.md#reprises-transparentes-des-get-autorisés) encadre l’autorisation propre à chaque opération. La lecture [HIBP](../security/authentication-j1.md#5-hibp-côté-client-officiel) suit son contrat à origine dédiée.

Le délai est configurable de 1 à 120 000 ms et la taille de 1 à 1 048 576 octets décodés. Le délai total couvre l’attente, les opérations natives éventuelles et la livraison du corps. Le profil natif commun demande `Accept-Encoding: identity`; toute réponse avec corps a un `Content-Length` exact et n’expose ni `Content-Encoding` ni `Transfer-Encoding`. Un 204 doit être vide. Le client vérifie le statut attendu, le type JSON, l’UTF-8 strict et le JSON avant de retourner une valeur `unknown`. Tout consommateur doit encore valider cette valeur selon son schéma métier avant usage. Les erreurs publiques ne propagent ni URL, ni corps, ni en-tête, ni détail natif.

Les codes publics textuels et leurs statuts sont définis dans `contracts`. L’API traduit ses erreurs internes vers le corps fermé `{ "error": { "code": "…" } }`. Le schéma de `validation` reconnaît les codes du contrat. Pour un statut d’erreur reçu, le client conserve le statut et projette `publicCode` seulement après validation du type de contenu, de l’UTF-8 strict, de l’unicité des clés JSON et de la correspondance avec le statut. Un corps invalide, un code inconnu ou un couple incohérent laisse un échec HTTP utilisable pour un retour générique. Les messages localisés relèvent des consommateurs.

Le délai couvre la préparation, le transport et la validation. L’adaptateur ignore toute livraison tardive après expiration ou annulation. Le transport natif doit arrêter effectivement la tâche et libérer son état. Le contrat et ses motifs sont fixés par l’[ADR-004](../architecture/decisions/004-bounded-mobile-api-responses.md).

## Reprise métier après résultat incertain

Une issue `OUTCOME_UNKNOWN`, un timeout ou une perte de réponse laisse une écriture incertaine. Pour l’inscription et l’émission de session, seul un refus préalable applicable avec son couple statut-code validé, ou une non-émission établie, permet d’écarter la première préparation. Un refus de rejeu conserve la préparation antérieure. Un `412` dépourvu de `TERMS_VERSION_OUTDATED` ne retire aucune acceptation. Un `401` de lecture de session dépourvu de `UNAUTHORIZED` suspend la validation sans provoquer de renouvellement. L’amorçage conserve son refus d’autorisation par statut et exige une revalidation en cas de `401`, sans effacer l’opération. Les règles de reprise sont propres à chaque route.

- **Demande d’inscription :** le serveur conserve l’acceptation générique et n’assure pas de renvoi SMTP automatique après panne. Une nouvelle demande est soumise aux fenêtres et quotas de la référence inscription.
- **Finalisation d’inscription J1-F.2.** Après une issue incertaine, consulter la route `receipt` avec les preuves et les références de la tentative. Le résultat `missing` permet uniquement d’envisager une réémission explicite de la même opération selon le contrat d’inscription. [Contrat de reprise](http-email-registration.md#contrat-synthétique-j1-f2)
- **Connexion et renouvellement J1-D.** Le propriétaire mobile confirme le journal SecureStore avant l’envoi. La reprise relit le reçu exact avec preuve d’installation et candidats. À l’issue d’une absence vérifiée dans la fenêtre de soumission, une action volontaire peut rejouer ces mêmes données. Quand le serveur confirme l’expiration des candidats et la validité de la génération précédente, le journal conserve le couple précédent. Une validation peut préparer une nouvelle rotation si l’accès l’exige. Le mot de passe reste hors du journal.
- **Lecture de session.** GET est passif et peut bénéficier de la reprise native bornée du profil autorisé. Une validation liée à une action peut renouveler l’accès après échéance, sans tâche périodique.
- **Déconnexion J1-D.** L’état local est verrouillé dès l’écriture du journal de déconnexion. La preuve minimale confirme le commit par la route de reçu. Les données du coffre restent en place. Le DELETE historique garde sa sémantique de révocation de session seule.
- **Réauthentification et écritures sensibles :** suivre le contrat métier de grant ou d’opération ; ne jamais rejouer une mutation aveuglément à la couche HTTP.
- **Amorçage du coffre :** conserver l’identifiant d’opération, l’enveloppe exacte, ses octets et son digest. Relire `POST /v1/vault/bootstrap/receipt` avec une session valide du même appareil. Le résultat `unknown` ne prouve pas le rollback et ne justifie pas de jeter l’opération. Le rejeu d’activation exige les mêmes données et le contrôle courant du mot de passe.

## État d’intégration

Sur le trajet HTTP/1.1 nominal, Nest règle le keep-alive à 60 s. Node 24 annonce 60 s et ajoute son tampon par défaut de 1 s au délai d’inactivité du socket côté serveur. Les paramètres de lecture des en-têtes (5 s), de réception de la requête (10 s) et le budget de l’opération mobile gardent leur portée propre. Le pool Android garde jusqu’à cinq connexions inactives pendant 30 s. La réutilisation à chaud évite des connexions TCP et TLS. La durée plus courte côté mobile limite la rétention de sockets inactifs et les réutilisations après fermeture nominale par le serveur. Le serveur garde plus longtemps les sockets de clients inactifs. L’infrastructure devra dimensionner ses descripteurs et suivre les connexions simultanées sous charge.

Les futurs intermédiaires qui terminent les connexions clientes devront annoncer et appliquer une durée d’inactivité HTTP/1.1 au moins égale aux 60 s du point d’entrée actuel, ou faire requalifier le budget de réutilisation avec une marge sur la fermeture effective. Qualifier aussi les liaisons amont, les limites de durée de vie et le drainage. Les interruptions réseau, les redémarrages et les fermetures anticipées restent possibles. Android conserve sa reprise ciblée du GET de session et le banc de faute conserve volontairement un keep-alive de 1 s. La politique de reprise reste commune à Android et iOS, avec les mécanismes natifs de chaque plateforme.

URLSession est retenu sur iOS et OkHttp sur Android. L’ouverture du verrou métier iOS suit le seul périmètre de la qualification Initialization défini par PV-02. L’envoi de secrets réels reste soumis à une revue et à une qualification spécifiques. [PV-02](technical-watchpoints.md#pv-02--verrou-métier-ios) · [Référence HTTPS](native-https-foundation.md) · [Modèle de menaces](../security/threat-model.md#transport-https-mobile)
