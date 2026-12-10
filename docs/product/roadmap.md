# Bunny Talks — Feuille de route

**Version :** 1.1 — consolidation J1-A du 5 décembre 2026  
**Statut :** feuille de route V1.0 et organisation de J1 acceptées par le développeur. La consolidation J1-A est définitivement acceptée.  
**Périmètre :** de la reprise du développement après consolidation des fondations expérimentales à la première publication publique, puis orientations après la V1.

> Créer des liens, partager des moments et construire des choses ensemble.

## 0. Objet et références

Cette feuille de route organise les réalisations, leurs dépendances, les seuils de confiance et les critères de clôture. Elle ne constitue ni une spécification exhaustive des implémentations ni un état d'avancement. Elle ne lève aucun verrou de sécurité ou de qualification.

Les références applicables sont :

- [Cahier des charges V2.4](project-overview.md), notamment le chapitre 17 et l'annexe A : règles métier, périmètre de lancement et points ouverts.
- [Expérience utilisateur V1.1](user-experience.md) : parcours, destinations, interactions et états.
- [Design system V1.0](design-system.md) : identité visuelle et construction progressive des interfaces.
- [Architecture V1.2](../architecture/architecture-overview.md) et [ADR-005](../architecture/decisions/005-monorepo-organization.md) (ainsi que les ADR référencés) : décisions techniques et frontières.
- [Modèle de menaces](../security/threat-model.md), [archive et récupération](../security/encrypted-archive-and-recovery.md), [audit de transition E2EE](../audits/e2ee-transition-audit.md) : exigences et conditions de sécurité.
- [Pilotage courant](../development/current-milestone.md) : état déclaré, travaux, preuves, limites et blocages actifs ; [historique](../development/milestone-history.md) : jalons antérieurs.
- [AGENTS.md](../../AGENTS.md), [ChatGPT.md](../../ChatGPT.md) et [index documentaire](../README.md) : conventions et méthode de collaboration.

Les versions indiquées correspondent aux références acceptées le 5 décembre 2026. La consolidation s'appuie sur la révision GitHub accessible `259ee0328997a71121df3261932e5c80306961ec` de `feature/crypto` et sur les arbitrages de conception ultérieurs de la feuille de route. Les références évoluent de manière cohérente au fil des travaux. Toute contradiction doit être explicitée et arbitrée, jamais résolue silencieusement en affaiblissant une exigence.

La numérotation J1 à J13 désigne les futurs jalons de cette feuille de route, sans renommer les lots et jalons historiques. Les dates, durées et choix détaillés de bibliothèques ne sont pas imposés. Un commit couvre le jalon complet, sauf exception explicite du développeur. Les lots sont les unités de revue.

## 1. Vision et principes de progression

Bunny Talks est une application mobile d'entretien des relations à deux, amicales ou amoureuses, et non une application de dating ou un réseau social de popularité. Elle repose sur trois piliers : créer des liens, correspondre (Chat, Lettres et Petits mots) et partager/construire des choses ensemble. Le Chat doit pouvoir remplacer les SMS ; les échanges et souvenirs conservés doivent rester accessibles dans la durée, sous réserve de leurs droits et de leur disponibilité réelle.

### 1.1. Priorités

La sécurité, la confidentialité et la fiabilité des données priment. La fluidité sur des téléphones modestes, l'autonomie, la simplicité, la maintenabilité et l'indépendance technique sont des objectifs structurants, et non des optimisations de fin de projet. La qualité de l'expérience, l'accessibilité et la cohérence graphique accompagnent tous les parcours. La rapidité de développement ne justifie aucun compromis sur une garantie nécessaire.

La simplicité contribue à la sécurité. Préférer des frontières claires, des contrats stables, des composants réutilisables et des solutions proportionnées plutôt que des abstractions spéculatives. Corriger tôt les défauts concrets sans rouvrir systématiquement les travaux acceptés.

### 1.2. Développer de bout en bout

Après sécurisation des fondations nécessaires, l'unité privilégiée de réalisation est le parcours utilisateur complet : conception fonctionnelle et graphique, règles métier, API, contrats, sécurité, persistance, application mobile, tests et qualification. Chaque incrément doit fonctionner réellement dans son périmètre, sans dépendre de fonctionnalités fictives ou d'une garantie non démontrée. Les maquettes peuvent anticiper une expérience ; elles ne constituent pas une réalisation.

Android et iOS progressent ensemble. Mutualiser la logique, les contrats, les formats, les composants et les tests lorsqu'ils sont réellement communs ; adapter les capacités natives lorsque nécessaire. Respecter l'organisation du monorepo par domaines et la Clean Architecture pragmatique de l'ADR-005. Conserver OkHttp sur Android et URLSession sur iOS selon l'ADR-004 ; toute remise en cause exige un fait nouveau.

### 1.3. Anticiper les risques, pas l'intégralité des implémentations

Une base solide n'est pas une base exhaustive. Un prérequis doit être résolu avant tout parcours qui en dépend. Si une incertitude majeure menace une fondation durable ou un parcours imminent, sa résolution est remontée dans la feuille de route, même si elle était initialement prévue plus tard. Le développeur accepte explicitement tout changement de périmètre ou d'ordre important.

Avant d'introduire une abstraction, une dépendance ou un chantier transversal, identifier le problème concret, le parcours ou la garantie concernés, l'insuffisance de l'existant, la solution minimale adéquate et la preuve attendue. Ne pas anticiper microservices, Kubernetes, moteur universel de synchronisation ou de modules, infrastructure de groupe, support simultané de plusieurs moteurs E2EE, catalogue graphique exhaustif ou infrastructure commerciale sans nécessité démontrée.

Les travaux peuvent être : immédiats (blocages du prochain socle), prérequis d'un parcours, nécessaires avant publication ou postérieurs à la V1. Cette classification ne permet pas de reporter une garantie dont un parcours dépend déjà.

## 2. Point de départ et limites

La consolidation structurelle, le découplage du coffre et du SDK (lot 5), les lots 6A, 6A bis et 6B, ainsi que les qualifications 3C3/3C4 sont acceptés dans leurs périmètres documentés. Le monorepo, l'outillage local, PostgreSQL, les contrats et services expérimentaux de compte, sessions et amorçage, les stores protégés et les transports natifs constituent des acquis à réutiliser. La racine produit mobile reste minimale ; les écrans de qualification sont distincts du produit. Le domaine Relation, les communications réelles, l'archive durable, les modules et l'exploitation publique restent à construire.

Les preuves historiques ne sont pas extrapolables : la candidate 3C4 concerne Android Debug, API 37 x86_64 sur émulateur avec Hermes ; les campagnes iOS de transport et de runtime standard couvrent leurs bancs respectifs. Les builds et l'exécution native de la campagne finale locale 6B restent `NOT_RUN`. L’ouverture ciblée du verrou métier iOS intervient en J2. La qualification sur appareils physiques reste à effectuer. Dans la référence historique, le coffre V1 et OpenE2EE 14.5.0 étaient expérimentaux et la migration vers 15.0.0 était différée. Les contrats HTTP expérimentaux et leurs restrictions de production restent applicables.

Le serveur reçoit encore le mot de passe original sur les chemins expérimentaux concernés. La dérivation côté client et la séparation des secrets sont spécifiées en J1-A et restent à réaliser et qualifier. OPAQUE reste hors V1. [Contrat cible](../security/authentication-j1.md)

SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants avant production. Les conditions de l'[ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents) (archive indépendante, relais sous maîtrise Bunny Talks et exclusion Argon2id) restent applicables. La hiérarchie d'archive candidate et les formats de récupération en étude ne sont pas approuvés par cette feuille de route. Le protocole cryptographique définitif et la qualification de production restent soumis aux exigences du modèle de menaces.

**Provenance de l’audit.** ChatGPT a vérifié l’empreinte de l’original et rapproché ses 19 constats. Sa comparaison directe a relevé des différences de formatage, d’espacement et d’attribution avec la copie versionnée, sans différence de fond identifiée. Codex a comparé la copie locale à la matrice J1-A. Le contre-audit conserve les deux empreintes. [Provenance et empreintes](../audits/2026-12-04/contre-audit-fondations.md#périmètre-et-provenance) · [Matrice J1](../development/j1-foundations.md#4-rapprochement-des-constats-du-4-décembre)

## 3. Vue d'ensemble des jalons

| Phase                                 | Jalon  | Intitulé                                                            | Résultat interne attendu                                       |
| ------------------------------------- | ------ | ------------------------------------------------------------------- | -------------------------------------------------------------- |
| I — Sécuriser les fondations          | J1     | Sécurité générale et nouvelle authentification                      | Contrats d'accès fiables et sécurité générale consolidée       |
| I                                     | J2     | Identité cryptographique, socle mobile et validation architecturale | Socle qualifié et incertitudes architecturales majeures levées |
| I                                     | J2 bis | Consolidation technique, sécurité résiduelle et outillage           | Socle V1 simplifié, maintenable et revérifié                   |
| II — Donner vie à Bunny Talks         | J3     | Première application et création de compte                          | Première expérience produit avec un compte utilisable          |
| II                                    | J4     | Gestion du compte, appareils et récupération                        | Cycle de vie du compte et de ses secrets maîtrisé              |
| III — Créer des liens et correspondre | J5     | Archive, relais et qualification E2EE                               | Fondations de communications durables démontrées               |
| III                                   | J6     | Profils, invitations et premières relations                         | Deux comptes créent leur espace réel                           |
| III                                   | J7     | Chat et médias                                                      | Messagerie quotidienne interne fiable et enrichie              |
| III                                   | J8     | Découverte enrichie                                                 | Exploration sociale complète de la V1                          |
| III                                   | J9     | Lettres                                                             | Correspondance personnelle riche et durable                    |
| III                                   | J10    | Petits mots                                                         | Attentions créatives et temporaires maîtrisées                 |
| IV — Construire ensemble              | J11    | Modules et vie partagée                                             | Quatre modules V1 complets et intégrés                         |
| V — Préparer le lancement             | J12    | Modération et exploitation opérationnelle                           | Service administrable et exploitable                           |
| V                                     | J13    | Qualification finale et publication V1                              | Aptitude à la publication, puis lancement public simultané     |

Ces états sont des objectifs futurs, non des fonctionnalités déjà livrées ou des versions publiques intermédiaires. Les jalons se succèdent dans l'ordre J1 à J13, sauf modification explicitement acceptée par le développeur. Les prérequis indiqués pour chaque jalon mettent en évidence ses dépendances spécifiques ; ils ne dispensent pas de la clôture des jalons précédents. Les lots d'un jalon sont acceptés progressivement ; les prérequis, critères communs de clôture et preuves propres à chaque jalon s'appliquent ensemble.

## 4. Phase I — Sécuriser les fondations

### J1 — Sécurité générale et nouvelle authentification

**Objectif :** stabiliser les contrats d'accès et corriger les défauts critiques de sécurité générale avant les usages qui en dépendent.

**Prérequis :** références consolidées, analyse du contre-audit, examen de l’implémentation et des qualifications actuelles. Comparer à l’original lorsqu’il est accessible.

**Périmètre :**

- Recouper les constats du contre-audit et du rapport original lorsque disponible. Traiter les risques de quotas, de provenance proxy, de protections anti-abus et d’accumulation de données techniques. Démontrer les effets sur les accès légitimes et les reprises.
- Concevoir puis réaliser la dérivation côté client, avec séparation cryptographique des secrets d'authentification et de protection du coffre. Le mot de passe original et le secret d'ouverture du coffre ne doivent plus être reçus par le serveur. Conserver une protection serveur appropriée des vérificateurs, notamment Argon2id selon la spécification retenue. Un secret d'authentification dérivé peut rester un équivalent de mot de passe : traiter le rejeu, la compromission du serveur, les essais hors ligne, l'énumération, les sels, paramètres et versions bornés, ainsi que la vérification des mots de passe compromis sans renvoyer le secret original.
- Stabiliser les contrats d'inscription, connexion, réauthentification et leurs effets sur les sessions et le coffre. Définir la cohérence de tous les chemins de changement de mot de passe, réinitialisation par e-mail, ajout d'appareil et récupération cryptographique ; leurs interfaces complètes relèvent de J3/J4. Ne jamais confondre réinitialisation de l'accès au compte et ouverture du coffre.
- Retenir un seul processus consommateur d’Argon2id par installation et conserver le fournisseur commun, le garde JavaScript et les admissions natives. Avant tout nouveau consommateur concurrent ou composition qui dépasse cette portée, qualifier l’exclusion applicable jusqu’à l’arrêt effectif des calculs natifs et la libération des ressources. Conserver le profil V1 de 64 Mio, 3 passes et 4 voies. [Périmètre J1-E accepté](../development/j1-foundations.md#périmètre-de-clôture-accepté)
- Établir la CI générale sur les validations existantes, fiabiliser les verdicts et qualifier la supervision initiale privilégiant Grafana. Préserver l’isolation des environnements, les frontières API/mobile, l’assainissement et l’indépendance d’exploitation de l’application.

Les six lots sont, dans l’ordre, A — contrats et consolidation documentaire ; B — CI, qualité et observabilité ; C — disponibilité et protections anti-abus ; D — cycle de vie des sessions et appareils ; E — dérivation cryptographique et exclusion native ; F — nouvelle authentification et clôture. Chaque lot reçoit une revue et une acceptation avant le suivant. J1-E exige une revue finale de consolidation Android, iOS et de leur outillage commun. [Périmètre et critères des six lots](../development/j1-foundations.md#5-lots-et-critères-dacceptation) · [Critère de consolidation J1-E](../development/j1-foundations.md#revue-de-consolidation-avant-la-clôture-de-j1-e)

**Preuves et clôture :** constats pertinents de l'audit recoupés et corrections critiques revérifiées ; nouveaux contrats et spécifications documentés ; tests discriminants des refus, abus, transactions, dérivations et reprises ; absence de transmission du mot de passe original sur les nouveaux contrats concernés ; vérification de la séparation des secrets et des risques résiduels ; protections serveur et politique de concurrence qualifiées au niveau nécessaire. J1-E couvre l’exclusion Argon2id dans le périmètre monoprocessus retenu. Le verrou de l’ADR-003 reste applicable avant tout nouveau consommateur concurrent. Les compléments de cycle de vie relèvent des compositions et parcours de J2, J3 et J4. Les premières campagnes physiques significatives relèvent de J3. Toute garantie nécessaire à une composition ou à un parcours doit être démontrée avant son activation. [Périmètre J1-E et reports](../development/j1-foundations.md#périmètre-de-clôture-accepté)

**Clôture acceptée.** Les preuves différées restent `NOT_RUN`. La qualification iOS résiduelle relève de J2, l’observation réseau indépendante HIBP Android de J3 et la qualification native de la candidate de changement de mot de passe de J4, avant les usages concernés. Inventorier les autres installations expérimentales à leur prochaine utilisation nécessaire. [Acceptation et reports de J1](../development/j1-foundations.md#consolidation-finale-et-reports)

**Hors périmètre :** OPAQUE, refonte générale de l'outillage, interfaces finales de tous les parcours de compte, relais et archive des échanges.

### J2 — Identité cryptographique, socle mobile et validation architecturale

**Objectif :** qualifier les fondations nécessaires à la création du compte et lever les incertitudes susceptibles d'invalider les premiers parcours. Ce jalon renforcé anticipe la viabilité de J5, pas son implémentation complète.

**Prérequis :** J1 accepté ; architecture et modèle de menaces recoupés ; preuves expérimentales réutilisées dans leurs limites.

**Périmètre :**

- Adapter le coffre à la nouvelle authentification ; consolider l'amorçage du premier appareil, les stores locaux, les états partiels, la publication, les reçus, la persistance et la reprise. Maintenir l'indépendance du coffre vis-à-vis du SDK de messagerie.
- Résoudre SEC-CRYPTO-002 : import conditionnel atomique, protection de tous les écrivains, cohérence identité/registration ID/store, concurrence interprocessus lorsque pertinente, états inconnus ou partiels isolés et reprise sûre. Une simple vérification préalable ou un verrou JavaScript isolé ne constitue pas cette preuve.
- Résoudre les garanties générales de SEC-CRYPTO-003 nécessaires à l'identité et aux autorisations : provenance authentifiée, autorisation individuelle liée à la tentative, protection contre substitutions et rejeux, expiration et reprise. Les preuves exigeant un parcours opérationnel de J4 sont achevées avant son activation ; le volet spécifique au transfert direct QR reste reporté. Ne jamais activer un usage non qualifié ni lever globalement un blocage sur la base de preuves partielles.
- Qualifier les opérations natives nécessaires sur Android et iOS, dont le transport métier, Hermes, la persistance, le stockage sécurisé, les dérivations et le cycle de vie des compositions retenues. Sur appareil physique, réaliser uniquement les vérifications anticipées indispensables à la sécurité ou à la viabilité d’une composition avant son activation. Lever explicitement le verrou métier iOS uniquement dans le périmètre démontré. [Cycle de vie et libération](../development/technical-watchpoints.md#pv-07--cycle-de-vie-et-libération-argon2id) · [Vérifications physiques](../development/technical-watchpoints.md#pv-08--profil-v1-et-mesures-sur-appareils-physiques)
- Examiner la viabilité du modèle d'identité durable et des appareils de confiance, la compatibilité des secrets d'archive et de récupération avec le coffre, la stratégie de conservation indépendante du moteur et les frontières du relais opaque versionné. Étudier l'authenticité et la fraîcheur, les risques de compromission et de rotation, sans adopter une hiérarchie candidate sans preuve ni arbitrage.
- Effectuer la qualification E2EE préliminaire ciblée sur les deux plateformes et la première décision de viabilité d'OpenE2EE : API publiques, compatibilité native, multi-appareils, restauration des secrets, indépendance du relais et stratégie de sortie, licences, maintenance, risques et limites. Réutiliser les expériences existantes ; ajouter uniquement les preuves utiles pour lever les incertitudes architecturales. Si une alternative devient nécessaire, la soumettre à décision explicite.

**Seuil 1 — Confiance architecturale.** La clôture exige que les fondations utilisées par J3 soient qualifiées et que les incertitudes majeures menaçant le compte, le coffre, l'identité et les parcours imminents soient résolues. Les choix fondamentaux de l'archive et du relais doivent être crédibles et compatibles avec les garanties recherchées. Les preuves natives, refus, interruptions, reprises, concurrence et indépendance du coffre sont vérifiées dans leurs périmètres. La campagne native iOS reportée de J1 couvre la dérivation du credential V1, SQLCipher, le journal V1, Keychain et HIBP avant tout usage dépendant. Les restrictions et preuves restant à J3/J4/J5 sont consignées avec les usages qu’elles interdisent. La décision préliminaire sur OpenE2EE ne vaut ni qualification complète de communication ni approbation de production.

**Hors périmètre :** réalisation intégrale du relais et de l'archive, tous les formats de correspondance et de collaboration, qualification finale de restauration des contenus et transfert direct QR. Une incertitude fondamentale affectant les premiers parcours ne peut cependant être reportée au seul motif qu'elle appartient à J5.

**Clôture technique documentée.** L’amorçage du premier appareil, avec réponse d’activation retenue et reçu retrouvé dans un autre processus, a été qualifié sur les candidates Android et iOS désignées. L’ouverture iOS est limitée par PV-02. Les garanties d’activation de J4 et les exigences de J5 demeurent applicables. [Bilan de J2](../development/j2-crypto-foundations.md#clôture-technique-de-j2) · [Périmètre iOS](../development/technical-watchpoints.md#pv-02--verrou-métier-ios)

### J2 bis — Consolidation technique, simplification, sécurité résiduelle et optimisation de l’outillage

**Objectif.** Consolider le socle technique V1 pour qu’un développeur seul puisse le maintenir. Ce jalon indépendant suit immédiatement J2 et sa clôture favorable est obligatoire avant J3. Les décisions, restrictions, risques acceptés et preuves précédentes gardent leur portée.

**Prérequis.** Clôture de J2 acceptée et commit final de J2 finalisé par le développeur.

**Périmètre.**

- Auditer les complexités, vestiges, redondances et coûts dans l’ensemble du code, de l’architecture, des dépendances et de l’outillage. Inventorier les garanties et leurs preuves avant intervention.
- Examiner dans les composants produit et l’outillage les responsabilités déjà couvertes par URLSession, OkHttp, OpenE2EE, SQLCipher, Keychain, Keystore, Expo, React Native, PostgreSQL, Prisma et les outils standards. Cibler les couches qui reproduisent ces responsabilités, les abstractions spéculatives, les états intermédiaires superflus et les contrôles arbitraires. Réexaminer les contrôles HTTP en identifiant la garantie nécessaire et ce que la pile native assure déjà. Rechercher des garanties équivalentes entre plateformes avec les mécanismes adaptés à chacune. [Critères de conception et de revue](../architecture/architecture-overview.md#critères-de-conception-et-de-revue) · [Enseignements sur les piles HTTP natives](../architecture/decisions/004-bounded-mobile-api-responses.md#enseignements-sur-les-piles-http-natives)
- Rechercher les anciennes routes API et leurs contrats, les parcours d’authentification ou de récupération obsolètes, les chemins cryptographiques et formats inutiles, ainsi que les exports, interfaces et fonctionnalités trop exposés. Examiner le code de laboratoire, les fixtures et diagnostics accessibles dans les profils produit, les options, conditions de compilation et anciens profils, les dépendances expérimentales ou inutilisées, les fonctions mortes, les branches inaccessibles et les contrôles contradictoires, incomplets ou redondants. Vérifier ce qui reste accessible, compilé, exporté ou réactivable, puis évaluer la portée de sécurité de chaque constat. Retirer les vestiges inutiles et corriger les défauts concrets en conservant les preuves historiques utiles. Toute anomalie de sécurité bloquante découverte avant J2 bis est traitée dès sa découverte.
- Inventorier scripts, tests, outils, profils et workflows. Factoriser les responsabilités réellement communes, simplifier les commandes et réduire la documentation redondante. Examiner la multiplication des profils et conditions de compilation, la fragilité des inspections binaires, l’accumulation de diagnostics, les oracles dépendants de représentations internes, les tests redondants de l’outillage et la complexité des formats de restitution. Privilégier les signaux directs de disponibilité avec un contrôle d’appartenance et garder une trace de démarrage et d’arrêt exploitable même lorsque le processus n’écrit rien. Examiner les délais arbitraires, les faux échecs et le coût des recompilations natives. Corriger les causes des fragilités avant d’envisager des reprises ou une orchestration supplémentaires. [Retour des campagnes iOS](../development/j2-crypto-foundations.md#neuvième-passage-codemagic-et-démarrage-de-la-fixture-hibp)
- Consolider la chaîne iOS indépendante des fournisseurs. Examiner le retrait des anciens laboratoires et workflows après établissement des garanties réellement nécessaires. Mutualiser Android et iOS lorsque les responsabilités et les preuves le permettent. Consolider les compilations Android entre WSL local et GitHub Actions Linux. Séparer compilation et qualification quand cela permet de réutiliser des artefacts compatibles, en vérifiant leur provenance et leurs empreintes.
- Consolider les scénarios communs Android et iOS déjà exécutables. Déporter les campagnes lourdes vers la CI lorsqu’un gain est démontré. Réexaminer la fréquence, le coût et l’usage des workflows Quality et PostgreSQL integration.
- Mesurer et optimiser les builds, la mémoire, le CPU, le stockage et le nettoyage. Examiner les usages Codex, les quotas et le temps de développement. Préparer les procédures durables pour les jalons suivants. Les travaux qui exigent les futurs écrans ou des mesures représentatives du produit relèvent de J3.

**Documentation et outils IA.** À la fin du jalon, après la majeure partie des modifications techniques, revoir et simplifier toute la documentation. Donner à chaque décision une source normative identifiable, privilégier les renvois et tenir un historique synthétique distinct des instructions actives. Conserver les preuves importantes, leur provenance, leurs limites et les décisions structurantes. Retirer les procédures, expérimentations et développements documentaires obsolètes après vérification de leur utilité. Simplifier substantiellement `AGENTS.md` et `ChatGPT.md` selon leurs responsabilités permanentes. Revoir toutes les skills pour les actualiser, les factoriser, les fusionner ou les retirer selon le besoin. Une nouvelle skill, notamment pour le frontend de J3, exige un usage concret. Réduire le contexte chargé par Codex et comparer les volumes, redondances et coûts avant et après.

**Critères de clôture.** Prioriser les anomalies de sécurité, les complexités à fort coût et les mécanismes réellement obsolètes. Pour chaque intervention significative, justifier le besoin, le gain attendu et les garanties préservées, puis mesurer les effets pertinents avant et après. Réutiliser les preuves dont la portée reste applicable et compléter par des qualifications ciblées, discriminantes, reproductibles et représentatives du produit. Le retrait des scripts et tests redondants suppose une couverture équivalente établie.

La clôture démontre la réduction de la complexité inutile et de la surface d’attaque résiduelle, l’amélioration de la maintenabilité et des coûts de développement et la conservation des garanties applicables. Elle s’appuie sur les effets observés et les mesures pertinentes, sans quota de lignes, de fichiers ou de tests. Une nouvelle campagne de non-régression Android et iOS avec les outils consolidés est obligatoire dans les périmètres applicables, suivie d’une revue indépendante finale favorable. [Principes CI](../architecture/architecture-overview.md#14-déploiement-et-exploitation)

**Stratégie Git.** Le développeur prévoit un nouveau commit pour J2 bis. Un deuxième commit exige une séparation justifiée et son accord. Après acceptation de J2 bis, le développeur décidera explicitement de fusionner `feature/crypto` dans `main`. Si la fusion est approuvée, `main` deviendra la référence stable du socle accepté et les jalons suivants utiliseront des branches dédiées. Une version technique interne et son éventuel tag `v0.1.0` seront soumis à décision à la clôture. Cette version est destinée à un usage interne et la qualification complète de la messagerie relève de J5.

## 5. Phase II — Donner vie à Bunny Talks

### J3 — Première application et création de compte

**Objectif :** proposer un premier parcours réel depuis l'installation vierge jusqu'à un compte de test utilisable sur Android et iOS.

**Prérequis.** J1 et seuil de confiance architecturale de J2 acceptés, J2 bis clôturé favorablement, contrats stables et garanties d’accès, d’amorçage et de persistance qualifiées pour les usages proposés.

**Périmètre :** première ouverture illustrée, présentation des trois piliers, choix de langue, inscription (e-mail, mot de passe unique, âge minimum 18+, conditions), vérification e-mail, initialisation sécurisée du premier appareil, présentation et confirmation de sauvegarde de la clé indépendante, identité sociale minimale et choix explicite public/privé, personnalisation et motivation facultatives selon l'UX, premier Accueil. La publication du profil et les droits dépendent des préconditions effectives ; aucun report de confirmation de clé n'est autorisé sans validation de sécurité explicite.

Construire les premiers vrais écrans de connexion et la reprise de session dans le périmètre autorisé, les alternatives et erreurs (compte existant, lien expiré, âge insuffisant, interruption, résultat incertain). Reprendre l'état vérifié sans recréer d'identité pour masquer un échec. Les fonctions d'ajout ou de récupération encore indisponibles ne sont pas simulées comme opérationnelles. Prouver la reprise sûre sur la même installation. Si la première installation est perdue avant amorçage, afficher l’état limité et refuser toute substitution automatique. Le report du remplacement explicite à J4 doit être accepté dans la clôture de J3. [Reprise après perte de la première installation](../security/authentication-j1.md#reprise-après-perte-de-la-première-installation)

Concevoir avec le développeur le logo, la mascotte, les couleurs précises, la typographie, les premières maquettes et les composants utiles. Appliquer le thème signature unique, clair/sombre/système, initialement système et conservé localement par installation, appliqué avant authentification. Mettre en place navigation, localisation FR/EN, accessibilité, clavier, formulaires, erreurs et états de chargement au fur et à mesure des besoins. L'Accueil reflète uniquement les capacités réellement disponibles. Préparer les identifiants applicatifs, versions et permissions sans distribuer publiquement.

**Preuves et clôture :** parcours sur API et stockage réels, création et reprise contrôlées, fermeture/réouverture et continuité de la session/identité, tests des refus et interruptions, absence de secrets exposés, revue visuelle claire/sombre et FR/EN sur les deux plateformes, essais de démarrage, petit écran et clavier. Résultat accepté : une première application interne Bunny Talks utilisable avec un compte de test.

Réaliser les tests E2E communs qui exigent les premiers écrans. Mener les premières campagnes physiques significatives sur des parcours représentatifs, en priorité l’inscription de bout en bout sur l’iPhone 13 mini du développeur et un Android modeste à sélectionner. Relever démarrage, réactivité, fluidité, latence et nombre de dérivations Argon2id, pic et stabilisation mémoire, réseau, stockage et reprise. Qualifier les scénarios de cycle de vie nécessaires avant d’activer les parcours qui en dépendent. [Vérifications physiques](../development/technical-watchpoints.md#pv-08--profil-v1-et-mesures-sur-appareils-physiques)

### J4 — Gestion du compte, appareils et récupération

**Objectif :** démontrer le cycle de vie du compte et de ses secrets avant toute conservation de correspondance réelle.

**Prérequis :** J3 accepté et J2 bis clôturé ; contrats de récupération stabilisés ; garanties d'autorisation, d'import, de publication et de cycle de vie démontrées avant l'activation des parcours qui en dépendent. [Cycle de vie PV-07](../development/technical-watchpoints.md#pv-07--cycle-de-vie-et-libération-argon2id)

**Périmètre :** connexion, reconnexion, déconnexion et réautorisation ; changement de mot de passe et d'e-mail ; mot de passe oublié ; ajout et remplacement d'appareil ; liste, dénomination et limite de cinq appareils de confiance ; révocation individuelle ou de tous les autres appareils ; récupération après perte totale ; affichage autorisé, confirmation, export sécurisé et remplacement de la clé de récupération ; activité et alertes de sécurité ; écrans de profil personnel, paramètres et sécurité correspondants. Mettre en place les e-mails transactionnels nécessaires. Traiter le remplacement explicite de la première installation perdue avant amorçage si ce parcours a été reporté de J3. Prouver que l’ancienne tentative ne peut plus aboutir et qu’un état d’amorçage incertain empêche le remplacement. [Contrat de reprise](../security/authentication-j1.md#reprise-après-perte-de-la-première-installation)

L'accès d'un nouvel appareil nécessite son autorisation individuelle par e-mail avant accès au coffre ; un ancien appareil n'est pas requis. Le changement ordinaire de mot de passe conserve les appareils déjà connectés et autorisés. La révocation des autres appareils est une action distincte, réauthentifiée, conservant l'appareil demandeur. En perte totale explicite, révoquer tous les anciens appareils seulement après récupération cryptographique réussie et activation sécurisée du nouvel appareil. Un échec ne doit pas provoquer de révocation prématurée. Un e-mail seul ne permet pas de déchiffrer le coffre. Distinguer récupération et réinitialisation irréversible d'identité en l'absence de moyen cryptographique. Ne pas promettre l'effacement distant des copies ni assimiler révocation et rotation exceptionnelle d'une identité compromise.

Concevoir les états de sauvegarde et de restauration ; les preuves de restauration des échanges et les écrans/indicateurs de leur disponibilité sont complétés en J5 et avec les contenus concernés. La déconnexion protège les secrets et avertit des données locales non synchronisées identifiables. Les règles de désactivation et suppression de compte sont prises en compte dès les contrats concernés, puis achevées avant publication.

**Seuil 2 — Continuité du compte.** Les parcours de compte autorisés fonctionnent de bout en bout sur les deux plateformes, y compris interruption, rejeu, concurrence, appareils révoqués, perte totale, remplacement, accès limité et restauration du coffre. Les volets généraux SEC-CRYPTO-002/003 requis par ces parcours sont entièrement satisfaits ; les décisions de levée restent explicites. Distinguer restauration des secrets et restauration des contenus. Aucun accès à une communication privée réelle n'est ouvert avant J5.

## 6. Phase III — Créer des liens et correspondre

### J5 — Archive, relais et qualification E2EE

**Objectif :** réaliser et qualifier les fondations effectives de correspondance durable. J2 a réduit les risques architecturaux ; J4 fournit les capacités d'autorisation et de récupération nécessaires à la qualification réelle.

**Prérequis :** J4 accepté ; stratégie d'archive, frontières du relais et première décision de viabilité documentées en J2 ; conditions de l'ADR-003 applicables.

**Périmètre :**

- Archive chiffrée indépendante du moteur et de ses sessions : formats versionnés, clés récupérables depuis un coffre autorisé, intégrité, provenance et fraîcheur, sauvegardes et synchronisation minimales, restauration sur appareil vierge, lacunes, reprise, cohérence des suppressions et droits résiduels. Définir et démontrer les limites contre le rollback et les risques des clés durables ; ne pas prétendre qu'une archive authentique est nécessairement récente ou prouve seule l'auteur d'un contenu.
- Relais Bunny Talks : autorisation des appareils, dépôt durable, déduplication, remise, acquittement et rétention de charges opaques versionnées, sans SDK client ni relais tiers. Démarrage et validation sur backend réel par clients de test indépendants du SDK ; traduction du protocole fournisseur dans l'adaptateur client uniquement. Distinguer acquittements techniques, distribution et lecture. Le temps réel et le push ne sont pas des preuves de livraison.
- Qualification E2EE approfondie sur Android et iOS : interopérabilité, fanout, sessions, préclés, reprise, identité, révocation, exclusion des futures distributions, limites après compromission. Examiner protocole, vecteurs, API publiques, licences, maintenance, performances et stratégie de migration ; décider explicitement de la poursuite avec OpenE2EE ou d'une alternative. Une dépendance fondamentale à des API internes, une restauration impossible, une stratégie de révocation/historique non crédible ou un défaut cryptographique démontré imposent arrêt et réévaluation selon ADR-003.
- Restauration réelle de contenus synthétiques représentatifs et de leurs clés avec le moteur historique indisponible ; vérification de la corruption, interruption, reprise, révocation, stockage, réseau, calcul et énergie. Utiliser les véritables capacités de compte de J4. Les essais spécifiques aux contenus introduits ultérieurement complètent cette preuve à leurs jalons.

**Seuil 3 — Confiance des communications.** Démontrer la restauration indépendante sur appareil vierge, la disponibilité des clés, l'intégrité/fraîcheur dans le modèle de menace retenu, la détection des lacunes, la remise et la reprise sans doublon métier, le respect des autorisations, révocations et suppressions ; démontrer séparément l'indépendance du relais et l'interopérabilité/déchiffrement de l'adaptateur retenu. Les garanties nécessaires à l'invitation chiffrée et à sa conservation sont satisfaites avant J6. Les budgets et preuves de chaque futur contenu restent à compléter. Aucune vraie communication privée avant ce seuil ; aucun usage public avant J13 et l'audit indépendant requis.

**Hors périmètre :** réalisation exhaustive des éditeurs, médias à vue unique, règles propres aux contenus et moteur universel de collaboration. Les exigences de base ne sont pas reportées ; les particularités sont traitées avec leur premier usage.

### J6 — Profils, invitations et premières relations

**Objectif :** permettre à deux comptes de se retrouver et de créer leur espace durable et réciproque.

**Prérequis :** J4 et J5 acceptés ; confidentialité des profils, éligibilité cryptographique et règles de contact spécifiées.

**Périmètre :** profil personnel et social, avatar, pseudonyme, identifiant unique, audiences par champ et aperçu selon les trois audiences, public/privé, visibilité effective, recherche directe, consultation autorisée, lien personnel renouvelable et invalidable, invitation chiffrée et conservation séparée du message de rencontre, réception, acceptation, refus, annulation, expiration, notifications associées, espace unique et premiers éléments de personnalisation, favoris et accès aux espaces. Vérification facultative d'identité du contact (code/QR comparé indépendamment, distinct du transfert d'appareil), changement d'identité et invalidation du statut de vérification avant les usages concernés. Activer automatiquement Souvenirs et initialiser l'histoire de la relation ; enrichir ses capacités aux jalons suivants.

Établir le cycle de vie de Relation comme socle métier : unicité, droits réciproques après acceptation effective, acceptations croisées et concurrentes, blocage indépendant du signalement, fin unilatérale, archives personnelles, restrictions d'envoi et de collaboration, déblocage sans recréation de relation, nouvelle acceptation mutuelle et restauration de l'espace historique sous conditions. Aucun ancien contenu supprimé, expiré ou devenu inaccessible ne doit réapparaître. Les règles précises des modules à la reprise restent à préciser avec eux. Le blocage s'applique à toutes les voies de recherche et de contact dès leur introduction. Prévoir signalement et traitement séparé des preuves pour les contenus disponibles.

**Preuves et clôture :** sur deux comptes et des appareils autorisés, recherche, invitation, acceptation et ouverture de l'espace fonctionnent de bout en bout ; vérifier refus, concurrence, autorisations, blocage, changements de visibilité, expiration, reprises et conservation. Éviter les fuites d'existence de blocage. Intégrer le premier état relationnel de l'Accueil. Pas de suggestions avancées nécessaires à la clôture.

### J7 — Chat et médias

**Objectif :** établir une messagerie quotidienne complète, fiable, fluide et légère dans l'environnement interne.

**Prérequis :** seuil de J5 et domaine Relation de J6 acceptés. Chaque lot suivant dépend des garanties du précédent et des règles applicables au contenu introduit.

- **Lot A — Correspondance textuelle fiable :** conversations globales et par relation, saisie et brouillons protégés, rédaction hors ligne, file persistante, envoi, réception, persistance, archive, restauration, synchronisation multi-appareils, états de transmission factuels et reprise d'issue incertaine. Intégrer dès le premier contenu les droits d'accès, la suppression pour tous et la suppression personnelle, la non-réapparition en restauration et les restrictions de relation ; les enrichissements ergonomiques suivent au lot B. Démontrer les garanties d'archive sur le texte réel du domaine.
- **Lot B — Chat quotidien :** temps réel proportionné, notifications, repli générique, accusés réciproques, indicateur de rédaction temporaire, réponses, réactions, copie, favoris privés, épingles personnelles et communes distinctes, modification pendant 15 minutes après envoi effectif, suppression, recherche, fonds personnels, partage de références autorisées et signalement. Les brouillons et leurs conflits ne sont pas perdus. Les aperçus et réponses rapides respectent les capacités qualifiées et la confidentialité. Enrichir Souvenirs pour les contenus volontairement conservés et l'Accueil pour les échanges récents.
- **Lot C — Médias :** photos, vidéos, documents, qualité optimisée/originale, retrait des métadonnées sensibles selon les règles produit, transfert et reprise, protection des miniatures et caches, téléchargement par réseau/type, stockage, quotas, vue unique commune aux appareils et sans conservation interne ni export. Qualifier la consommation concurrente, les expirations et suppressions, les captures détectables de façon fiable sans promettre de les empêcher, les formats et les limites. Distinguer médias publics, privés durables et temporaires ; réutiliser les capacités compatibles déjà nécessaires aux profils. Préserver les échanges textuels si un quota de médias est atteint.

**Seuil 4 — Qualité de la messagerie quotidienne.** Les lots sont acceptés individuellement après preuves de bout en bout, hors ligne, livraison, multi-appareils, restauration, suppression, interruptions, droits et risques de ressources. Qualifier le Chat V1 et ses médias sur les deux plateformes, avec essais physiques représentatifs : longues conversations, volume de médias, mémoire, fluidité, réseau, batterie au repos et en usage. Un push ne démontre ni distribution ni lecture. Compléter les vues de stockage et préférences au fur et à mesure. Les messages vocaux, GIF/stickers et appels restent hors V1.

### J8 — Découverte enrichie

**Objectif :** compléter la recherche directe par une expérience d'exploration humaine, sans mécanisme de popularité ni swipe compulsif.

**Prérequis :** J6/J7 acceptés ; règles de visibilité et de confidentialité effectives ; paramètres de découverte précisés avant réalisation.

**Périmètre :** profils personnalisables multilingues rédigés volontairement, intérêts et catalogue (y compris gestion nécessaire des intérêts personnalisés), langues, filtres autorisés, suggestions quotidiennes diversifiées, part d'aléatoire et intérêts communs, favoris et historique privés synchronisés chiffrés et effaçables, présence et activité selon préférences, demandes de contact et protections anti-abus. Les profils bloqués, non éligibles ou devenus indisponibles sont exclus de toutes les voies. Les champs masqués ne sont pas déductibles par les filtres. Définir les réglages et seuils encore ouverts dans l'annexe A plutôt que les transformer en valeurs acquises.

**Preuves et clôture :** pertinence des parcours de recherche/exploration, confidentialité des résultats, changements de visibilité et de blocage, absence de contournement par favoris ou historique, résistance aux abus, performances des recherches et suggestions, localisation des profils et revue des écrans sur Android/iOS. L'utilisateur peut explorer puis créer une relation réelle et correspondre avec elle.

### J9 — Lettres

**Objectif :** proposer une correspondance personnelle riche, avec un format durable et un rendu agréable sur les deux plateformes.

**Prérequis :** J7 accepté ; fondations communes de correspondance, médias et archive qualifiées ; étude ciblée de l'éditeur et arbitrage de son format avant implémentation.

**Périmètre :** vues par courrier ou correspondant, reçues/envoyées/brouillons, favoris, archives et recherche ; éditeur riche (sujet, tailles, couleurs, alignements, polices, styles, paragraphes, listes, papiers à lettres, photos intégrées, pièces jointes, références et signature), aperçu, lecture immersive, transition d'enveloppe courte et désactivable, réponse liée, réactions, accusés réciproques, édition dans les 15 minutes, suppression pour tous et personnelle, brouillons chiffrés synchronisés, hors ligne et transmission différée. Conserver les versions conflictuelles non fusionnables. Enrichir Souvenirs, l'Accueil et les notifications. Pas d'expiration automatique des lettres.

Réutiliser les capacités communes (transport, autorisations, persistance, médias, reprise) sans imposer une abstraction métier universelle de message. Le format éditorial ne dépend pas exclusivement d'une bibliothèque de rendu ; examiner sécurité du contenu, pérennité, ressources, accessibilité et parité.

**Preuves et clôture :** écrire, envoyer, lire, répondre, restaurer, éditer et supprimer de véritables lettres de test, y compris contenu riche et médias, brouillons concurrents et interruption. Démontrer le rendu portable, les adaptations de lecture accessibles, la sécurité de l'éditeur, la fluidité et la maîtrise des ressources. Envoi programmé, impression et export fonctionnel PDF après V1, sans différer les droits légaux applicables.

### J10 — Petits mots

**Objectif :** proposer une attention privée créative, temporaire et cohérente entre appareils.

**Prérequis :** J7/J9 acceptés ; étude ciblée du format graphique et de l'éditeur ; règles d'expiration, de lecture et de conservation précisées.

**Périmètre :** éditeur graphique libre, texte de 300 caractères, illustrations, couleurs, photos, déplacement, redimensionnement, rotation et ordre des éléments selon qualification ergonomique, aperçu, envoi E2EE, consultation volontaire, plusieurs contenus actifs, protections anti-abus, réactions, réponses, vue globale Reçus/Envoyés et rangée de l'Accueil. Appliquer les règles d'expiration du cahier des charges (notamment première consultation, échéances et effets des accusés selon leurs conditions) sans fuite de lecture masquée. Traiter la consultation hors ligne et concurrente, les états expiré/supprimé, les références devenues inaccessibles et l'édition selon les règles métier. Aucun texte ou contenu automatiquement généré.

Intégrer dans ce même parcours la conservation volontaire dans Souvenirs, l'information de l'auteur et son droit résiduel de suppression pour tous après expiration. Séparer original temporaire, copie commune admissible et références. Le format doit rester léger, portable et indépendant de l'éditeur.

**Preuves et clôture :** création, aperçu, transmission, lecture et expiration cohérentes sur plusieurs appareils ; conservation admissible, restauration de la copie sans réapparition de l'original, suppression et propagation, cas limites d'accusés et d'interruptions ; performance graphique, gestes accessibles et rendu sur les deux plateformes. Les trois canaux de correspondance sont complets et acceptés dans leur périmètre V1.

## 7. Phase IV — Construire ensemble

### J11 — Modules et vie partagée

**Objectif :** réaliser l'ensemble des modules V1 et consolider l'espace à deux.

**Prérequis :** domaine Relation, droits et fondations d'archive/synchronisation qualifiés ; correspondance acceptée ; règles de collaboration et conflits précisées pour chaque module. Les contenus privés collaboratifs restent E2EE.

Chaque lot est réalisé, revu et accepté de bout en bout avant le suivant. Les capacités communes émergent des besoins réels : versionnement, synchronisation, droits, conflits, archivage, activités et références. Pas de moteur collaboratif universel anticipé.

- **Lot A — Listes partagées :** listes simples, checklists et tâches, organisation, descriptions, attribution facultative, échéances, rappels, réorganisation, affichage individuel, duplication et modèles, modification/suppression à deux, partage de référence autorisée et traitement des conflits sans perte silencieuse.
- **Lot B — Calendrier partagé :** vues Mois/Agenda, événements datés ou toute la journée, sur plusieurs jours, réponses individuelles, récurrences, exceptions, rappels personnels, lieux/liens, fuseaux horaires et changements, modifications/suppressions communes et prochains moments de l'Accueil. Intégration au calendrier système après V1.
- **Lot C — Films et séries :** collection, listes, recherche dans un catalogue externe choisi après étude ou saisie manuelle, progression et saison/épisode individuels, état commun, notes/avis, lien à un événement du Calendrier, partage dans Chat. Données existantes consultables même si le fournisseur est indisponible ; minimiser les données privées transmises à ce dernier.
- **Lot D — Consolidation de Souvenirs :** Notre histoire, chronologie, albums, souvenirs directs, photos/vidéos, dates, références admissibles, correspondances sélectionnées et statistiques agrégées non intrusives, « Ce jour-là » facultatif. Distinguer copies personnelles, favoris, épingles, collections communes et originaux ; retirer d'un album, retirer de la collection et supprimer l'original ont des effets différents. Ne pas donner le droit de réécrire la contribution originale d'autrui. Pas de score, de streak ni de comparaison de contribution. Les souvenirs privés distincts restent à arbitrer selon l'annexe A.

Souvenirs est déjà activé et alimenté progressivement : rencontre en J6, messages/médias conservés en J7, lettres en J9, copies de Petits mots en J10. Le lot D complète le module sans attendre pour introduire ses invariants nécessaires.

Consolider la vie de l'espace : nom, thème, couverture, date symbolique et ordre des modules communs ; favoris, fonds, masquages et notifications individuels ; navigation et activités pertinentes. Les trois modules gratuits facultatifs sont activables par l'un ou l'autre participant. L'archivage commun d'un module contenant des données nécessite l'accord mutuel ; le masquage individuel est réversible. Réactivation selon les droits et l'état de la relation, sans ressusciter des contenus supprimés. Le hors-ligne complet des modules est différé, mais les contributions locales et la consultation des données autorisées disponibles doivent être protégées. Ne pas charger tous les modules à l'ouverture de l'espace.

**Seuil 5 — Complétude fonctionnelle principale.** Les quatre modules V1 et les trois piliers sont réalisés et leurs qualifications intermédiaires acceptées. Pour chaque lot : deux participants et plusieurs appareils, création, modification, suppression, conflits, reprise, archivage, fin de relation et droits résiduels, protection E2EE, références, accessibilité, performances et non-régression des autres domaines. Les intégrations Accueil, préférences, notifications et gestion de modules reflètent les capacités réelles. Restent les compléments opérationnels et la décision globale de publication.

## 8. Phase V — Préparer le lancement

### J12 — Modération et exploitation opérationnelle

**Objectif :** rendre Bunny Talks administrable, exploitable et soutenable dans des conditions réelles.

**Prérequis :** protections individuelles et signalements intégrés depuis les premiers parcours concernés ; exigences de production et coûts étudiés progressivement ; principales fonctionnalités acceptées.

**Périmètre :**

- Administration web et outils mobiles de modération pour personnes habilitées, 2FA administrative obligatoire, moindre privilège, journalisation des accès, files, priorités et examen humain, preuves sélectionnées volontairement, aperçu et transmission séparée, confidentialité du signalant, sanctions, restrictions et accès résiduels, communications officielles, recours et conservation selon le cahier des charges. Ne pas donner aux modérateurs un accès général aux conversations E2EE. Vérifier la faisabilité de la charge et des délais avec la capacité humaine initialement limitée à un modérateur ; procédures d'urgence, conflits d'intérêts et assistance.
- Hébergement, réseau/TLS, gestion des secrets, signature et déploiement reproductibles, PostgreSQL, relais, stockage, e-mails, push, sauvegardes, restauration après incident, supervision et alertes sans secrets, capacité et coûts, procédures de maintenance et réponse aux incidents. L'architecture reste simple et maîtrisée ; les choix affectant des fonctionnalités ont été anticipés avec elles.
- Achever désactivation, réactivation et suppression de compte (délai de rétractation prévu par le cahier des charges), exercice des droits légaux, traitement des copies légitimes et des preuves de modération, stockage et données résiduelles. Préparer les modalités externes de demande de suppression de compte requises, éventuellement via un site institutionnel léger, sans créer le client Web public différé.
- Consolider conformité par territoire, politique de confidentialité, conditions, règles communautaires, contrôle d'âge, licences, sous-traitants, assistance, éléments de distribution et procédures de publication. Organiser la validation juridique professionnelle ciblée et l'audit de sécurité indépendant suffisamment tôt pour permettre les corrections.

**Preuves et clôture :** traitement réel de dossiers synthétiques, accès autorisés/refusés, sanctions et recours cohérents ; restauration d'infrastructure démontrée indépendamment de la récupération utilisateur ; déploiement, alertes et procédures d'incident éprouvés ; contrôles de suppression et d'exercice des droits ; capacité opérationnelle et coûts compris. Les obligations encore nécessaires à J13 sont inventoriées, sans autoriser une mise en production significative anticipée.

### J13 — Qualification finale et publication V1

**Objectif :** démontrer l'aptitude à la production, puis autoriser explicitement le lancement public sur Android et iOS simultanément.

**Prérequis :** J1 à J12 et tous les lots nécessaires acceptés ; environnement de préproduction isolé et candidats reproductibles ; audit indépendant et validation juridique organisés. Cette étape consolide des preuves déjà acquises, elle ne remplace pas les validations intermédiaires.

La qualification globale des candidats Release Android et iOS reste obligatoire, avec performances et autonomie sur appareils physiques représentatifs. Les premières mesures de J3 servent de référence pour les parcours exercés. [Qualification mobile](#103-qualification-mobile-performance-et-autonomie)

Avant la mise en production V1, qualifier complètement la confidentialité des journaux, diagnostics et artefacts de l’application, de ses services, de la supervision et de la CI. Vérifier les contenus émis en fonctionnement normal et en échec, les accès, les exports, la rétention et la suppression. Les écarts bloquants doivent être corrigés et revérifiés avant le lancement.

**Seuil 6 — Aptitude à la publication.** Les six garanties suivantes sont cumulatives :

| Garantie            | Conditions                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Produit complet     | Tout le périmètre V1 du cahier des charges est réalisé, y compris les fonctions transversales et parcours particuliers. Aucun accès factice ni réduction silencieuse.                                                                                                                                                                           |
| Sécurité démontrée  | Blocages de production levés explicitement, conditions ADR-003 et modèle de menaces satisfaites, audit cryptographique/sécurité indépendant du système livré avant production significative, anomalies bloquantes corrigées et revérifiées, dépendances et licences examinées, protections anti-abus et autorisations éprouvées.                |
| Données durables    | Récupération du compte, historique et médias admissibles, multi-appareils, révocations, sauvegardes, migrations, conflits, suppressions et non-réapparition qualifiés ; limites de disponibilité expliquées.                                                                                                                                    |
| Qualité mobile      | Android et iOS Release sur appareils physiques représentatifs, réseau et cycle de vie réels, performance, batterie, mémoire, accessibilité, FR/EN, stabilité, stockage protégé, compatibilité avec les versions supportées, configuration de production sûre (notamment cleartext, TLS et sauvegardes/transferts de données sensibles Android). |
| Service exploitable | Infrastructure isolée, supervisée, restaurable, capacité et coûts maîtrisés ; modération, assistance, maintenance, réponse aux incidents et déploiements opérationnels.                                                                                                                                                                         |
| Conformité          | Obligations juridiques, protection des données, droits, licences, conditions des stores et territoires de lancement vérifiés ; comptes développeurs, signatures, classification, déclarations, fiches FR/EN et validations de distribution prêts.                                                                                               |

La décision de publication est prononcée par le développeur après revue de ces garanties. Aucun risque bloquant ne peut être compensé par un avantage fonctionnel, commercial ou de calendrier. La mise en service publique est simultanée sur Android/iOS ; aucune alpha externe ni bêta publique n'est prévue. Les éventuels tests fermés imposés par les stores sont étudiés et arbitrés explicitement en amont, après qualification interne adaptée ; ils ne constituent pas une réduction de la sécurité ni une bêta publique.

## 9. Capacités transversales et traçabilité du périmètre V1

Les treize parcours UX ne sont pas treize jalons indépendants. Les fonctions transversales sont introduites dès leur premier besoin réel puis enrichies. Les correspondances ci-dessous sont des repères, pas des substitutions aux spécifications.

| Parcours UX                             | Jalons principaux et compléments                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 1 — Première ouverture et inscription   | J1/J2 fondations ; J3 parcours réel ; J4 continuité                                                      |
| 2 — Identité et profil social           | J3 identité minimale ; J6 profil/visibilité ; J8 enrichissements                                         |
| 3 — Découvrir                           | J6 recherche directe ; J8 exploration, suggestions, filtres, favoris et historique                       |
| 4 — Invitations et création de relation | J5 garanties de communication ; J6 parcours complet                                                      |
| 5 — Accueil quotidien                   | J3 premier Accueil ; J4/J6–J11 enrichissements ; J13 qualification globale                               |
| 6 — Vie de l'espace partagé             | J6 domaine Relation ; J7/J9/J10 accès aux canaux ; J11 modules et personnalisation                       |
| 7 — Chat et médias                      | J5 fondations ; J7 lots A/B/C                                                                            |
| 8 — Lettres et correspondance           | J9                                                                                                       |
| 9 — Petits mots                         | J10                                                                                                      |
| 10 — Modules partagés                   | Souvenirs J6/J7/J9/J10 puis J11 ; Listes, Calendrier, Films J11                                          |
| 11 — Profil et préférences              | J3/J4 premiers réglages ; J6–J11 enrichissements ; J12/J13 compléments et validation                     |
| 12 — Compte, sécurité et récupération   | J1/J2 socle ; J3/J4 parcours ; J5 et jalons de contenus restauration des données                         |
| 13 — Situations particulières           | Dès chaque parcours ; J6 cycle de relation ; J12 compléments de modération et de compte ; J13 validation |

### 9.1. Expérience quotidienne et préférences

Conserver les cinq destinations de navigation (Accueil, Chat, Lettres, Découvrir, Espaces) selon les références, avec accès contextuels à un même écran sans dupliquer données et droits. Les destinations et actions non réalisées ne sont pas présentées comme disponibles. L'Accueil adaptatif s'enrichit des invitations, relations, activités, échanges récents, favoris, Petits mots et prochains moments ; il ne charge pas tous les médias ou modules. La recherche globale distingue données privées disponibles localement et profils recherchés auprès du service ; les résultats et liens respectent les autorisations actuelles.

Les préférences suivent les fonctionnalités : langue et apparence dès J3, compte et appareils J4, visibilité et relations J6/J8, notifications, accusés, indicateur de rédaction et exceptions avec les canaux concernés, médias, stockage, cache, économie de données et sauvegardes à leurs jalons. Distinguer choix personnels, locaux par installation et communs/synchronisés selon le cahier des charges. Le centre de notifications ne vaut pas lecture de la correspondance. Protéger les aperçus ; prévoir le repli générique quand le déchiffrement n'est pas possible, et les alertes sensibles distinctes. Ne pas utiliser un push comme preuve de livraison.

### 9.2. Conservation et confidentialité

Les sessions cryptographiques servent à communiquer ; l'archive sert à conserver. Appliquer les droits à la création, consultation, modification, synchronisation, restauration, fin de relation et suppression. Ne jamais masquer une lecture défaillante par un état vide ni réinitialiser automatiquement un état inconnu. Préserver les brouillons, états incertains, versions conflictuelles non fusionnables et copies personnelles légitimes. Les suppressions pour tous entraînent le refus immédiat côté serveur et la propagation aux appareils lors de leur reconnexion, dans les limites documentées des copies déjà obtenues ; une restauration ancienne ne doit pas rétablir un accès révoqué. Les données non synchronisées, clés perdues, objets manquants ou corrompus peuvent rester irrécupérables : expliquer les limites plutôt que promettre l'impossible.

La modération, le signalement, le blocage, les règles de visibilité, les contrôles d'accès, les migrations et la suppression de compte doivent être pris en compte dès les domaines concernés. Les outils opérationnels sont complétés en J12, pas les protections essentielles repoussées à J12.

### 9.3. Points ouverts et couverture

L'annexe A du cahier des charges reste la liste de référence des points ouverts. Les échéances suivantes facilitent leur reprise sans les considérer comme tranchés :

| Famille                                             | Échéance                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Comptes, éligibilité, appareils et sauvegardes      | J1–J4 avant chaque parcours ; compléments de sauvegarde J5 et par contenu ; désactivation/suppression J12 au plus tard |
| Profils, identifiants, audiences                    | J3/J6 avant publication et recherche ; J8 pour enrichissements                                                         |
| Découverte, classement et activité                  | J6 recherche directe ; J8 suggestions et filtres                                                                       |
| Relations et reprise des modules                    | J6 puis chaque module en J11                                                                                           |
| Conservation, suppression, sécurité des invitations | J2/J5/J6 puis J7–J11 par contenu ; droits et conformité J12/J13                                                        |
| Correspondance, médias, notification, aperçus       | J6/J7 selon premiers usages ; compléments J9/J10/J11                                                                   |
| Éditeurs, Petits mots et cycle d'expiration         | J9/J10 avant réalisation respective                                                                                    |
| Modules, conflits et calendrier, catalogue          | J11 par lot ; Souvenirs dès J6 et chaque source                                                                        |
| Modération, recours, contrôle d'âge, journaux       | J3 pour l'accès ; J6–J11 pour protections et preuves ; J12/J13 pour exploitation et conformité                         |
| Internationalisation, graphisme, accessibilité      | J3 et chaque parcours ; calendrier J11 ; traduction après V1                                                           |
| Économie et lancement                               | Coûts d'archive dès J5, médias J7, services J8–J11 ; J12/J13 pour production ; tarifs et monétisation après V1         |

Aucune valeur ouverte (limites, paramètres, durée du centre de notifications, choix d'éditeur, fournisseur, budgets, détails des récurrences, politique d'activité, etc.) n'est approuvée implicitement par la feuille de route. À chaque conception de parcours, reprendre les exigences de détail et affecter les preuves nécessaires avant réalisation. Le contrôle final de couverture porte sur toutes les règles applicables du cahier des charges, pas seulement sur les intitulés de ce tableau.

## 10. Stratégie de qualification et de qualité

### 10.1. Niveaux de preuve

La sécurité, la durabilité, la performance, l'autonomie, la maintenabilité, la qualité graphique, l'accessibilité et la compatibilité sont intégrées dès la conception. Les validations sont proportionnées aux risques et aux frontières réellement modifiées ; les preuves existantes restent réutilisables si leurs hypothèses, artefacts, versions et périmètres restent applicables. Une nouvelle preuve est exigée si ces conditions changent.

| Niveau              | Contenu                                                                                | Fréquence et déclenchement                                                              |
| ------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Code                | Typage strict, formatage, lint, frontières, tests unitaires et contrats                | Contrôles quotidiens et modifications concernées                                        |
| Intégration         | API réelle, PostgreSQL, persistance, concurrence, transactions, parcours               | Changements de règles, contrats, stockage et intégrations                               |
| Natif               | Builds et runtime, Hermes, transport, cryptographie, stores, permissions, cycle de vie | Modifications natives ou garanties dépendant du runtime                                 |
| Appareils physiques | Ergonomie, mémoire, fluidité, réseau, autonomie et compatibilité                       | Jalons et scénarios représentatifs ; tôt pour les propriétés non simulables             |
| Production          | Audit indépendant, résilience, sécurité, Release et qualification globale              | Seuils critiques selon les risques ; obligatoire avant mise en production significative |

Une correction de libellé ne justifie pas une campagne native exhaustive. Une modification transactionnelle exige des essais sur le backend réel ; une modification de cryptographie native ou de stockage ne peut être qualifiée uniquement par des tests JavaScript. Les changements de coffre exigent intégrité, compatibilité, corruption, récupération et reprise ; les changements de synchronisation exigent essais de panne et concurrence. Le choix du framework E2E mobile interviendra avec les premiers écrans, selon sa fiabilité, sa parité et son coût de maintenance. Automatiser les scénarios structurants (inscription, connexion, récupération, invitation, correspondance et restauration) autant que raisonnablement possible. Privilégier les tests discriminants des garanties plutôt qu'un ratio de tests ou un pourcentage global arbitraire de couverture.

La CI introduite en J1 réutilise les scripts existants et évolue avec les domaines : contrôles rapides pour les changements ordinaires, intégration et builds ciblés selon l'impact, campagnes de clôture proportionnées, qualification complète et reproductible du candidat de publication. Les statuts `PASS`, `FAIL`, `NOT_RUN` et `INCONCLUSIVE` sont distincts. Un verdict obligatoire absent ou non concluant bloque la clôture du périmètre concerné. Préserver les échecs, limites, versions, profils, empreintes et témoins utiles à la reproductibilité, sans conserver inutilement secrets ou sorties temporaires. Ne pas additionner des campagnes distinctes comme une preuve nouvelle.

### 10.2. Sécurité et durabilité par parcours

Enrichir le modèle de menaces commun lors de l'apparition de nouvelles surfaces d'attaque. Examiner les opérations autorisées et refusées : authentification, autorisation individuelle, appareil révoqué, données manipulées, accès indirect, énumération, abus, double action, concurrence, rejeu, réseau interrompu, arrêt du processus, résultat serveur incertain, suppression, état partiel, saturation et diagnostics. Vérifier les protections de bout en bout, pas seulement la présence de chiffrement. Le traitement des données privées dans les journaux, notifications, aperçus, médias, recherches et outils administratifs reste explicite.

Pour chaque nouvelle donnée durable, qualifier les chemins pertinents de création, consultation, modification, conservation, sauvegarde, restauration, migration, suppression et partage. Exercer les pannes de stockage, les conflits et les lacunes, la perte d'appareils, les rotations de clés, les anciennes archives et les droits résiduels. Les opérations sensibles ne sont pas renvoyées aveuglément. Les données non synchronisées identifiables doivent être protégées et leur indisponibilité signalée ; aucune promesse de récupération absolue.

Les revues ChatGPT, Codex et Claude peuvent contribuer à la découverte de défauts ; elles ne remplacent pas un audit professionnel indépendant. Si une incertitude majeure justifie un examen ciblé avant un seuil critique, étudier son organisation et son financement. L'audit indépendant du système livré reste obligatoire avant mise en production significative, même si les tests internes sont tous réussis.

### 10.3. Qualification mobile, performance et autonomie

Les émulateurs et simulateurs conviennent au développement quotidien ; ils ne démontrent pas toutes les propriétés des appareils physiques. Vérifier l'impact sur les deux plateformes à chaque évolution, avec preuves propres au runtime lorsque nécessaire. Ne pas introduire durablement un écart de sécurité ou de fonctionnalité ; toute limite temporaire est documentée et l'usage correspondant demeure interdit si sa garantie manque.

| Jalons | Scénarios physiques représentatifs à préparer                                                                                            |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| J2     | Vérifications physiques indispensables à la sécurité ou à la viabilité d’une composition avant activation                                |
| J3     | Premières campagnes de bout en bout sur l’inscription, le démarrage, la navigation, le clavier, le petit écran et les modes clair/sombre |
| J4     | Autorisation, reconnexion, remplacement, perte totale et restauration du coffre                                                          |
| J5     | Échanges E2EE, restauration, calcul, stockage, réseau et énergie                                                                         |
| J6/J8  | Recherche, invitation, confidentialité, réactivité et charge de découverte                                                               |
| J7     | Conversations longues, réception, activité au repos, médias, réseau instable                                                             |
| J9/J10 | Éditeurs, clavier, formats, rendu, gestes et mémoire                                                                                     |
| J11    | Collaboration, conflits, synchronisation et confort quotidien                                                                            |
| J13    | Qualification globale Release, performances et autonomie sur appareils physiques représentatifs                                          |

Définir progressivement des scénarios reproductibles, mesures de référence et budgets acceptés avant les clôtures concernées. Couvrir le démarrage, la navigation, la saisie, la fluidité, le processeur, la mémoire, le réseau, la consommation au repos et en usage et le stockage local/distant. Les valeurs chiffrées restent à définir sur des usages représentatifs. Surveiller les régressions significatives et corriger leurs causes, en préservant la sécurité et la durabilité.

Privilégier chargement progressif, requêtes nécessaires, synchronisation incrémentale, caches bornés et nettoyables, miniatures protégées, téléchargement à la demande, calculs coordonnés, activité de fond proportionnée et animations légères. Aucun chargement intégral des médias ou des modules au seul affichage de l'Accueil ou de l'espace. Éviter les connexions et réveils de fond permanents injustifiés et les calculs React inutiles. Le réseau temps réel améliore la réactivité mais ne conditionne pas la fiabilité des échanges.

### 10.4. Qualité graphique, ergonomie et accessibilité

Construire le design system avec les premiers parcours et l'enrichir au besoin. Respecter l'identité adulte, chaleureuse, élégante, attachante, dominante bleue, suffisamment colorée sans surcharge. Pas de classification Atomic Design rigide ni de moteur universel de thèmes. Concevoir individuellement clair et sombre, avec ressources légères, petits composants réutilisables et conventions communes. Les choix précis de logo, palette, illustrations, polices, espacements et composants sont validés au moment pertinent selon le design system.

Pour chaque nouveau parcours : conception fonctionnelle, exploration graphique et validation de la direction, réalisation technique, observation de l'interface réelle sur Android/iOS, corrections puis acceptation. Les maquettes ne qualifient pas l'interface. Examiner états vides réels, partiels, chargement, erreur, restauration, hors ligne, contenu long, clavier et petit écran. Vérifier les effets des changements de composants communs sur les parcours existants.

Localiser FR/EN dès J3, respecter texte agrandi, contraste, lecteurs d'écran, libellés, zones tactiles, alternatives aux gestes, réduction des animations, formats régionaux et comportement clavier. Une action essentielle ne dépend pas exclusivement d'une couleur, d'un son ou d'un geste. Les éditeurs riches et graphiques doivent préserver les adaptations de lecture accessibles. Les réglages de langue et d'apparence suivent les références produit et UX.

### 10.5. Cycle de réalisation et critères communs de clôture

1. Définir avec le développeur et ChatGPT le comportement, les points ouverts, les interactions et les règles métier. Pour un parcours visible, concevoir et faire accepter les maquettes et orientations graphiques nécessaires.
2. Examiner l'existant, les contrats, données, frontières, dépendances, risques et preuves attendues. Délimiter les lots, prérequis et conditions de réussite.
3. Après autorisation, confier à Codex une mission ciblée de réalisation de bout en bout, avec tests et documentation affectée. Les modifications de sécurité et opérations sensibles restent soumises aux règles du dépôt.
4. Effectuer les essais automatisés et réels adaptés, y compris les observations du développeur sur les appareils nécessaires. Codex remet un rapport factuel, avec résultats, limites et opérations non exécutées.
5. ChatGPT effectue la revue critique indépendante du rapport de réalisation ; confronter les résultats aux sources, au diff, aux preuves et aux références. Faire corriger les défauts et revérifier les garanties concernées.
6. Mettre à jour la documentation et le pilotage, consigner les limites et reports explicitement acceptés. Le développeur seul prononce la clôture définitive et gère Git. Aucun passage au jalon suivant ni recommandation de commit tant qu'une anomalie bloquante ou une preuve nécessaire manque.

La revue de clôture vérifie les critères applicables :

- Périmètre réalisé et parcours réel de bout en bout ; états normaux et particuliers maîtrisés.
- Sécurité, confidentialité, autorisations, persistance, conservation et reprise démontrées dans le périmètre.
- Qualité graphique, ergonomie, accessibilité et localisation acceptées.
- Compatibilité Android/iOS et preuves natives/physiques pertinentes.
- Performance, autonomie et ressources évaluées selon les risques.
- Tests pertinents réussis ; code, contrats, architecture, indépendance et maintenabilité revus.
- Documentation et pilotage actualisés, dépôt propre, expérimentations séparées et maîtrisées ; anomalies bloquantes résolues, limites et reports acceptés explicitement.

Un critère non applicable est distingué d'un critère applicable mais non exécuté. Un report ne peut pas autoriser un usage dont une garantie nécessaire n'est pas démontrée. Une clôture de lot ne vaut pas qualification d'un périmètre plus large. Les six seuils de J2, J4, J5, J7, J11 et J13 sont des conditions cumulatives de confiance et non des jalons supplémentaires.

## 11. Publication, exploitation et pérennité

### 11.1. Stratégie de lancement

La V1 complète est publiée simultanément sur Android et iOS, après validation des six garanties de J13. Développement et qualifications internes, sans alpha externe ni bêta publique prévue. Gratuité initiale, utilisateurs majeurs, FR/EN et respect du périmètre complet. Distinguer disponibilité publique et promotion : la communication et la croissance peuvent être progressives afin de rester compatibles avec la capacité réelle de service, d'assistance et de modération. Un lancement progressif de la promotion n'est pas une publication d'un produit incomplet.

**Contrainte potentielle de distribution :** les règles Google Play consultées pendant la conception prévoient pour certains nouveaux comptes développeurs personnels un test fermé avec au moins 12 testeurs inscrits pendant 14 jours consécutifs avant demande d'accès à la production ([documentation officielle](https://support.google.com/googleplay/android-developer/answer/14151465)). Vérifier l'applicabilité au futur compte et les règles à jour assez tôt pour ne pas bloquer J13 ; tout test fermé requis, contrôlé et postérieur aux qualifications internes appropriées, nécessite une organisation et un arbitrage explicites. Ne pas traiter une telle obligation comme une permission de diffuser une version insuffisamment sûre. Vérifier aussi les [directives App Store](https://developer.apple.com/app-store/review/guidelines/fr/) et les autres exigences des stores au moment pertinent. Aucun type de compte, territoire ou calendrier n'est arrêté ici.

### 11.2. Infrastructure et environnements

Conserver le monolithe NestJS modulaire, PostgreSQL et le relais Bunny Talks sous maîtrise propre. Utiliser un stockage distant adapté aux médias et archives ; le choix de fournisseur, la topologie, le nombre de serveurs, les modalités d'hébergement et les interfaces détaillées restent ouverts. Limiter les dépendances externes aux besoins justifiés (e-mails, notifications natives, éventuel catalogue, hébergement/stockage). Maîtriser données, code, contrats, portabilité et coûts sans supposer que tout doit être auto-hébergé. Pas de microservices ni Kubernetes sans besoin démontré.

Séparer strictement développement (données fictives), qualification (synthétiques), préproduction (candidats et comptes de test) et production (données réelles), avec secrets, accès et services distincts. Aucune copie automatique de données privées de production vers le développement. Préserver la confidentialité de la supervision.

Avant toute recette impliquant des données réelles, réévaluer et approuver la politique de journalisation. Examiner les sources, accès, exports et durées de conservation des logs, diagnostics et artefacts de cette recette, puis vérifier les protections nécessaires avant l’introduction des données.

Anticiper les contraintes de production au fil des jalons : CI, secrets et anti-abus J1 ; sécurité native J2 ; signature, identifiants, permissions J3 ; e-mails et alertes J4 ; stockage/relais et coûts J5 ; protections communautaires J6 ; push, temps réel et médias J7 ; services externes et ressources J8–J11 ; consolidation J12 et qualification J13. Ne pas déployer prématurément une infrastructure complète ni utiliser un environnement de production pour des expériences.

### 11.3. Résilience, maintenance et incidents

Distinguer synchronisation applicative, archive personnelle chiffrée et sauvegarde de l'infrastructure. Qualifier la restauration de l'infrastructure séparément de la récupération de compte/historique. Tester perte de serveur, corruption de base ou d'objet, sauvegarde ancienne, erreur de déploiement, rotation d'un secret et reconstruction du service, sans réintroduire des autorisations ou contenus supprimés. Fixer avant publication les objectifs de reprise (RTO), de perte maximale admissible (RPO) et les limites de disponibilité selon les données et le modèle de menace ; aucune valeur arbitraire ni garantie absolue n'est arrêtée.

Prévoir une politique de sécurité continue : suivre vulnérabilités, maintenance et licences d'OpenE2EE, Expo/React Native, Node/NestJS, PostgreSQL, dépendances natives, Android/iOS et infrastructure. Conserver la veille OpenE2EE existante. Organiser un canal de signalement des vulnérabilités et une divulgation responsable. Procédure d'incident : détecter, caractériser, contenir, protéger les preuves, identifier les conséquences, corriger/renouveler les secrets concernés, qualifier et restaurer, informer les personnes et autorités lorsque requis, documenter et prévenir les récidives. Adapter la croissance à la capacité réelle de modération et de réponse.

### 11.4. Conformité, coûts et distribution

Préparer les aspects juridiques au fil des choix qui influencent données, droits, permissions et durées : identité de l'éditeur et structure juridique, RGPD, finalités et bases légales, minimisation, droits et portabilité applicables, confidentialité, conditions, règles communautaires, majorité, modération et recours, sous-traitants, licences, territoires, formalités cryptographiques éventuelles. La qualification juridique des fonctions de communication privée et de découverte doit être examinée ; ne pas supposer qu'elles relèvent toutes du même régime. Prévoir une validation professionnelle ciblée avant lancement, sans figer ici la structure, les pays ou un avis juridique définitif.

Préparer comptes et signatures développeurs, classification, déclarations de collecte/confidentialité, permissions, fiches FR/EN, captures réelles, logo/icônes, assistance, démonstration destinée à la validation, mécanismes de suppression de compte et procédures de publication. Les voies de demande de suppression de compte externes exigées par les stores peuvent nécessiter un site institutionnel léger ; cela ne signifie pas réaliser le client Web public de correspondance. Revalider les règles à la date de soumission.

Mesurer progressivement calcul API/relais, PostgreSQL, stockage de médias et d'archives, sauvegardes, trafic et restaurations, e-mails, services externes, stores, audits, validation juridique et temps humain. Le stockage cumulé est un risque économique structurant. Étudier quotas, compression, rétention compatible avec les droits et coûts sans détruire arbitrairement l'historique ni affaiblir la confidentialité. La gratuité initiale ne signifie pas stockage illimité à vie. Ne pas rendre payantes les garanties fondamentales de sécurité, confidentialité et accès aux données. Tarifs, quotas précis, fournisseurs, budgets et modèle commercial restent à arbitrer ; pas d'architecture commerciale anticipée.

## 12. Après la V1

Les évolutions suivantes sont des horizons thématiques, non un ordre chronologique ni une promesse de dates. Les priorités seront décidées avec le développeur selon les usages, les coûts, les besoins et les risques réellement constatés.

| Horizon                    | Perspectives                                                                                                                                                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — Expérience quotidienne | Messages vocaux, GIF/stickers, verrouillage local, heures silencieuses propres à Bunny Talks, recherche dans les paramètres, association directe d'appareils par QR (distincte de la vérification des contacts V1).                                                                     |
| B — Espaces à deux         | Notre carte, Journal partagé, Jeux à deux, envoi programmé des Lettres, exports fonctionnels (impression, PDF, albums), rétrospective annuelle et intégration au calendrier système. Les droits légaux restent prévus dès qu'applicables.                                               |
| C — Usages et plateformes  | Client Web destiné aux utilisateurs, expérience tablette spécialisée, traduction intégrée avec consentement et confidentialité adaptée, appels audio/vidéo E2EE. Le client mobile ne doit pas être subordonné aux contraintes du futur Web.                                             |
| D — Pérennité              | Monétisation progressive, cadeaux, personnalisations commerciales, hors-ligne complet des modules, éventuelle évolution d'authentification (OPAQUE), et à long terme éventuelles activités ou conversations de groupe sans infrastructure anticipée ni dénaturation des espaces à deux. |

Les connexions Google/Apple, la 2FA classique des comptes ordinaires et l'ouverture aux mineurs ne sont pas retenues en V1 ; toute introduction exige une décision spécifique. La 2FA administrative reste obligatoire en V1. La liste de référence des évolutions demeure le chapitre 17 du cahier des charges.

Après publication, combiner corrections de sécurité et améliorations régulières avec des versions fonctionnelles plus importantes lorsque nécessaire, sans cadence arbitraire. Prendre en compte les versions temporairement différentes des appareils, la compatibilité des contrats et les migrations de formats, bases, clés et archives, y compris interruption, reprise et correctifs urgents. Préserver comptes, identités, relations, historiques, sauvegardes, préférences et droits acquis. Qualifier une migration avec des données représentatives avant diffusion ; ne jamais masquer une perte ni promettre un retour arrière incompatible avec l'état des données.

La croissance ne doit pas transformer Bunny Talks en service de popularité, de défilement compulsif, de pression à l'engagement, d'exploitation commerciale des échanges privés ou d'accumulation de fonctionnalités coûteuses. Préserver la chaleur, les relations authentiques, les attentions volontaires, l'espace à deux, la conservation et une application légère.

## 13. Pilotage et évolution de la feuille de route

La feuille de route est la référence stable de l'ordre des réalisations ; le pilotage courant indique le jalon effectivement engagé, ses lots, décisions, preuves, limites, anomalies et prochain travail autorisé. Les rapports et l'historique conservent les preuves antérieures. Ne pas dupliquer une spécification ni réécrire une preuve historique dans cette feuille de route.

Avant chaque jalon, vérifier la référence de départ et les prérequis, identifier les décisions nécessaires et les points ouverts, délimiter le lot, faire accepter les critères et les preuves attendues, puis engager uniquement le périmètre autorisé. Ajuster le découpage des lots selon les résultats sans multiplier artificiellement les jalons. Les changements significatifs d'ordre, périmètre, exigences, blocages et reports nécessitent une validation explicite du développeur. La règle de remontée des incertitudes majeures s'applique en permanence ; la feuille de route n'oblige jamais à poursuivre sur une base incertaine.

L'intégration de cette référence au dépôt consigne son acceptation par le développeur. Les qualifications et conditions de levée des verrous restent celles du pilotage et des références applicables. Le premier jalon de développement à préparer est J1, avec récupération du contre-audit original et validation du périmètre opérationnel avant toute implémentation. [Pilotage courant](../development/current-milestone.md)
