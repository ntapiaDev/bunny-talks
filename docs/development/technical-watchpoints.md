# Registre des points de vigilance et limites techniques

Ce registre suit les limites actives et les conditions de leur résolution. Les contrats, ADR, rapports et preuves liés font autorité sur leur périmètre et leurs verdicts. Garder l’identifiant d’un point lorsque son statut évolue. Les décisions du jalon courant restent dans le [pilotage](current-milestone.md). Les autres décisions se retrouvent dans le [modèle de menaces](../security/threat-model.md#14-décisions-de-sécurité-encore-ouvertes), les [paramètres J1 encore ouverts](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts) et les [points ouverts par jalon](../product/roadmap.md#93-points-ouverts-et-couverture).

## Blocages de sécurité et restrictions d’activation

### PV-01 — Exclusion Argon2id

**Architecture monoprocessus acceptée en J1-E pour les consommateurs Argon2id de chaque installation.** La revue statique confirme la cohérence des compositions actuelles avec cette décision. Conserver le fournisseur commun, le garde JavaScript et les admissions natives Android et iOS. Exécuter séparément les applications de qualification susceptibles de solliciter Argon2id. L’exclusion vaut dans le processus concerné. Tout nouveau consommateur concurrent, toute composition multiprocessus ou tout autre contournement de la portée qualifiée exige la preuve applicable avant activation. [Vérification statique J1-E](j1-foundations.md#périmètre-de-clôture-accepté) · [ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents)

Sur Android Debug API 37 x86_64, le refus B1 pendant la réservation est `PASS`. Son chevauchement moteur et le premier appel de C pendant l’ancien calcul restent `INCONCLUSIVE`. B2 établit le refus moteur actif après destruction du propriétaire et B3 la réadmission. Sur iOS Release instrumenté, arm64 Simulator 26.5, refus pendant le calcul, destruction active et réadmission sont `PASS` dans le périmètre XCTest. Le premier appel d’un troisième contexte pendant l’ancien calcul reste hors preuve. [Android intercontextes](native-argon2-qualification.md#clôture-de-la-campagne-android-debug) · [iOS, méthode](native-argon2-qualification.md#qualification-ios-approfondie-par-repères-temporaires) · [iOS, résultat](native-argon2-qualification.md#qualification-ios-approfondie-réussie)

### PV-02 — Verrou métier iOS

**Fermé aux parcours métier et aux secrets réels.** La preuve de signature ad hoc porte sur `crypto-synthetic` sur simulateur, avec entitlements XML simulés vérifiés et relevé DER `unavailable`. Le transport standard, le stockage et la reprise restent à prouver sur les configurations requises. Garder ATS et les contrôles de confiance. En J2, qualifier les binaires, appareils, OS et routes requis, puis faire décider explicitement de toute ouverture dans ce périmètre. Voir aussi [PV-09](#pv-09--transport-https-et-minimum-ios) et [PV-10](#pv-10--stockage-mobile-et-reprise). [Signature simulateur](native-argon2-qualification.md#qualification-fonctionnelle-ios-avec-signature-ad-hoc) · [Référence HTTPS mobile](native-https-foundation.md#limites-et-conservation) · [Seuil J2](../product/roadmap.md#j2--identité-cryptographique-socle-mobile-et-validation-architecturale)

### PV-03 — SEC-CRYPTO-002

**Ouvert, bloquant avant association ou récupération d’appareil en production.** L’import Node/SQLCipher et l’amorçage Android du store réservé couvrent leurs chemins expérimentaux. Le CAS de métadonnée a un gagnant sur un emplacement vide, y compris si des paires SDK sans ID restent cachées. La création conditionnelle atomique pour tous les écrivains, les courses entre processus, les états partiels et la reprise sur les backends réels restent à démontrer. Résoudre en J2 et exercer les parcours concernés avant activation. [Exigence SEC-CRYPTO-002](../architecture/decisions/003-open-e2ee-evaluation.md#sec-crypto-002--garantie-obligatoire-avant-production) · [Contrôle du CAS](j2-crypto-foundations.md#sec-crypto-002--un-seul-propriétaire-de-la-création-didentité)

### PV-04 — SEC-CRYPTO-003

**Ouvert, bloquant avant ajout ou récupération d’appareil en production.** Les garanties générales démontrées dans les fondations indépendantes de J2-B sont acceptées dans leur périmètre. L’autorisation individuelle liée à une tentative, la prévention des substitutions et rejeux, l’expiration et la reprise restent à établir pour les parcours opérationnels de J4 avant leur activation. L’autorisation de l’appareil doit être établie indépendamment de la possession du coffre. Le modèle V1 accepte la limite de fraîcheur après perte totale face à un serveur actif qui contrôle tous les témoins. Le QR reste reporté jusqu’à preuve de l’authentification et de la liaison des deux appareils. [Périmètre accepté](j2-crypto-foundations.md#corrections-ciblées-avant-acceptation-des-fondations) · [Exigence SEC-CRYPTO-003](../architecture/decisions/003-open-e2ee-evaluation.md#crypto-003--transfert-didentité-en-évaluation) · [Modèle de confiance V1](../architecture/decisions/002-shared-identity.md#décision)

### PV-05 — Messagerie, archive et relais

**Messagerie réelle bloquée par l’ADR-003.** Le POC Node établit le fanout et des reprises dans une fixture. Il reste à démontrer la restauration de l’archive chiffrée sur appareil vierge avec le moteur historique indisponible, ainsi que l’autorisation, la livraison durable et la déduplication d’un relais Bunny Talks indépendant du SDK client et de tout relais tiers. Examiner la viabilité en J2, qualifier en J5 avant la messagerie et soumettre le système livré à revue indépendante avant production. [Conditions de l’ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents) · [Preuves de transition](../audits/e2ee-transition-audit.md#décisions-et-preuves-restantes)

### PV-06 — Diagnostics et données réelles

**Protections actuelles vérifiées sur données techniques et synthétiques.** Garder les secrets réels isolés à la source. Avant toute recette avec données réelles, réévaluer et faire approuver la politique de journalisation, puis vérifier les sources, accès, exports et rétentions avant introduction des données. Avant la production V1, qualifier complètement les journaux, diagnostics et artefacts de l’app, des services, de la supervision et de la CI en fonctionnement normal et en échec, y compris leur suppression. [Politique avant données réelles](../product/roadmap.md#112-infrastructure-et-environnements) · [Qualification avant production](../product/roadmap.md#j13--qualification-finale-et-publication-v1)

## Limites et preuves de qualification manquantes

### PV-07 — Cycle de vie et libération Argon2id

**Compléments explicitement reportés en J1-E.** Qualifier l’annulation, le double appel, l’arrière-plan actif et l’arrêt/reprise selon le besoin des compositions natives de J2, des parcours utilisateur de J3 et de la récupération de J4, avant d’activer l’usage qui en dépend. L’arrière-plan actif Android est `PASS` sous observation coordonnée, celui d’iOS reste `NOT_RUN`. Les observations Android `INCONCLUSIVE` gardent leur portée [PV-01](#pv-01--exclusion-argon2id).

La défaillance réelle de libération reste `NOT_RUN` sur les deux plateformes. Les preuves de retour de `free` portent sur les tampons suivis. La restitution physique des pages et l’effacement complet des copies restent hors preuve. Conserver la fermeture défensive `UNCERTAIN`, démontrée après erreur injectée, et réexaminer la défaillance réelle si une preuve spécifique de l’allocateur devient nécessaire. L’arbitrage exclut un nouveau harnais destiné à provoquer cette défaillance. [Observations Android](native-argon2-qualification.md#dernières-preuves-sur-la-candidate-installée) · [Observations iOS](native-argon2-qualification.md#qualification-ios-approfondie-réussie) · [Périmètre de clôture J1-E](j1-foundations.md#périmètre-de-clôture-accepté)

### PV-08 — Profil V1 et mesures sur appareils physiques

**Release physiques dédiés Android ARM64 et iOS `NOT_RUN`.** Les durées de banc et les relevés ponctuels en émulation renseignent uniquement les scénarios exécutés. Le profil V1 reste strictement à 64 Mio, 3 passes et 4 voies. Tout autre profil exige un arbitrage, une version et des preuves de compatibilité.

En J2, anticiper uniquement les vérifications physiques indispensables à la sécurité ou à la viabilité d’une composition avant son activation. Les premières campagnes significatives se déroulent en J3, notamment sur l’inscription de bout en bout avec l’iPhone 13 mini du développeur et un Android modeste à sélectionner. Relever démarrage, réactivité, fluidité, latence et nombre de dérivations Argon2id, pic et stabilisation mémoire, réseau, stockage et reprise. J13 exige toujours la qualification globale Release, les performances et l’autonomie sur appareils représentatifs. Mesurer l’énergie sur appareil instrumenté. [Protocole physique](native-argon2-qualification.md#appareils-physiques) · [Qualification mobile](../product/roadmap.md#103-qualification-mobile-performance-et-autonomie)

### PV-09 — Transport HTTPS et minimum iOS

**Bancs synthétiques qualifiés dans leurs périmètres.** OkHttp 33/33 sur AVD, Android Initialization avec CA locale, candidate URLSession 34 scénarios, laboratoire iOS sans macro 16 scénarios avec verdict global `NOT_RUN` pour la comparaison SwiftDriver. Le runtime HTTPS applicatif de la Release standard, le scénario HTTPS Argon2 iOS approfondi et l’exécution au minimum déclaré iOS 16.4 restent `NOT_RUN`. Le trajet TLS déployé, le confinement complet et les garanties physiques restent à qualifier. Réexaminer en J2 sur les usages requis, sous le verrou [PV-02](#pv-02--verrou-métier-ios). [Bancs et verdicts](native-https-foundation.md#qualification-et-preuves-acceptées) · [Limites HTTPS](native-https-foundation.md#limites-et-conservation) · [Preuve Argon2 approfondie](native-argon2-qualification.md#qualification-ios-approfondie-réussie)

Le confinement F.3 lie l’origine métier à la configuration native du profil et sépare la requête HIBP du transport applicatif. Le confinement Android observé et les décisions HIBP dans l’APK F.4.3 sont acceptés. L’observation réseau indépendante HIBP Android reste `NOT_RUN` avec cet APK à destination fixe et relève de J3 avant l’activation du parcours réel. Sur iOS, les émissions, la fermeture du socket, les bornes et les réémissions URLSession restent `NOT_RUN` dans le périmètre F.4.3. Le récepteur du banc est préparé pour cette campagne. [Acceptation Android et oracles iOS](j1-foundations.md#acceptation-android-et-préparation-finale-ios)

### PV-10 — Stockage mobile et reprise

**Qualification partielle.** Android 3C4 couvre création vierge, refus `FILE`, reprise à la frontière `reservation` et effacement visuel à la confirmation. Le scénario 5A Android est non concluant. Le double appui et l’annulation d’une reprise sur cette candidate, la perte réelle de clé Keystore, la restauration système et les interruptions pendant une écriture restent hors preuve. Pour les sessions J1-D, les reprises mobiles sont démontrées sous Node. Stockage natif, sauvegarde restaurée et coupure réelle restent `NOT_RUN`. Préserver le refus en cas d’état inconnu et l’interdiction de recréer ou rejouer automatiquement. Réexaminer en J2 avant d’utiliser ces garanties, puis en J3/J4 pour l’inscription, l’ajout et la récupération, y compris après perte de la première installation. [Limites 3C4](mobile-qualification-prerequisites.md#limites-et-reports-acceptés) · [Sessions J1-D](j1-d-session-lifecycle.md#preuves-et-limites) · [Contrat de reprise](../security/authentication-j1.md#reprise-après-perte-de-la-première-installation)

Android F.4.3 établit la persistance V1 et la reprise à froid après réponse non livrée à JavaScript, avec un résultat durable unique. La réouverture SQLCipher, la relecture exacte du journal V1 et l’isolation du groupe Keychain restent `NOT_RUN` dans le profil iOS préparé. [Preuves F.4.3](j1-foundations.md#j1-f43--qualification-android-et-préparation-ios)

### PV-11 — Builds et preuves après consolidation

**Build Android F.4.3 accepté dans son périmètre et campagne iOS F.4.3 `NOT_RUN`.** Les preuves historiques restent liées à leurs binaires et conditions. Pendant la suspension des workflows Linux, rapprocher les preuves Quality locales équivalentes et les preuves réutilisées du SHA revu avant d’autoriser le passage Apple. La recette iOS approfondie garde `a036c6c` comme référence et sa réexécution reste `NOT_RUN`. Conserver laboratoire et candidate URLSession jusqu’aux preuves correspondantes sur les parcours standard réels. [Préflight Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée) · [Recette archivée](native-argon2-qualification.md#recette-du-mode-ios-approfondi)

## Risques et points de vigilance

### PV-12 — Capacité et exploitation déployée

**Preuves locales acceptées, déploiement à qualifier avant exposition.** La supervision J1-B couvre 24 h et 4 Gio en local. Les essais J1-C établissent les garanties dans les conditions des suites, dont le proxy privé. Les reproductions historiques S1, S2 et S11 restent `NOT_RUN`. Tenue sous charge soutenue, TLS/NAT et cloisonnement cible restent à vérifier. Dimensionner réserves et plafonds sur les essais de l’hébergement retenu, puis fixer rétention technique, RPO/RTO et modalités d’exploitation. [Supervision J1-B](j1-b-quality-observability.md#supervision-quotidienne) · [Limites J1-C](j1-c-availability.md#limites-de-la-qualification) · [Décisions avant exposition](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts)

### PV-13 — Compromission et confidentialité résiduelle

**Risques résiduels documentés.** Un terminal compromis peut capter ses secrets et données. Un destinataire peut copier du contenu déchiffré. Le chiffrement laisse observables certaines métadonnées et la perte des moyens de déverrouillage peut rendre une archive inaccessible. Une ancienne copie ou une clé déjà capturée peut rester exploitable après changement de credential. Le risque d’observation longitudinale est accepté en J1-A. Ces limites bornent les garanties annoncées. Réexaminer dans les parcours concernés, notamment récupération, messagerie et notifications, et lors de la revue de sécurité avant production. [Modèle de menaces](../security/threat-model.md#11-risques-résiduels-et-limites) · [Décision J1-A](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts)

### PV-14 — Écouteurs ADB reverse

**Exposition résiduelle acceptée sur l’AVD de développement sans données réelles.** Cette acceptation borne l’usage des redirections locales. Réexaminer avant emploi sur un appareil physique ou un réseau non maîtrisé, avec les preuves de liaison et d’isolation applicables. [Clôture WSL](../audits/mobile-structural-audit.md#clôture-définitive-de-létape-wsl)

### PV-15 — Authentification dérivée

**F.2 accepté et contrat V1 de la capacité interne de F.3 finalisé en F.4.1.** Le secret d’authentification dérivé reste rejouable jusqu’au changement du credential. La préparation, les effets du reset synthétique et le contrôle HIBP doivent rester distincts de l’autorisation cryptographique d’accès au coffre. La conservation de la candidate de changement de mot de passe est démontrée sous Node/SQLCipher. La qualification native de la candidate reste `NOT_RUN` et est reportée à J4 avant activation. La dérivation du credential V1 fera l’objet d’un contrôle natif ciblé lors de la campagne iOS de J2. L’observation réseau HIBP Android reste `NOT_RUN` et est reportée à J3, avant activation du parcours réel. L’effacement des PHC expirés dans les lignes actives dépend de l’admission. L’ouverture des parcours reste soumise à leurs preuves et au verrou [PV-01](#pv-01--exclusion-argon2id). [Contrat et preuves J1-E/F](../security/authentication-j1.md#6-risques-transition-et-preuves) · [Réauthentification](reauthentication-grants.md#composition-interne-j1-f3)

Avec Prisma PostgreSQL 7.10.1, le pool de l’API et les clients Prisma de qualification fixent `TimeZone=UTC` à l’ouverture des connexions. Une base jetable en `Europe/Paris` a confirmé la cause du décalage initial et la correction des lectures de timestamps, des échéances et des cas HTTP ciblés. La configuration du pool reste à vérifier sur l’hébergement retenu. [Preuves de revue J2-B](j2-crypto-foundations.md#corrections-ciblées-avant-acceptation-des-fondations)

## Dette technique identifiée

### PV-16 — Dépendances d’outillage

**Reports J1-B acceptés.** Deux avis modérés `minimatch` subsistent dans la chaîne du lint d’après le relevé J1-B. La chaîne Prisma conserve un override temporaire `effect`. Traiter `minimatch` lors d’une mise à jour isolée de l’outillage. Retirer l’override lorsqu’une version compatible du CLI Prisma porte le correctif. [Relevé et conditions de retrait](j1-b-quality-observability.md#veille-des-dépendances)

## Optimisations et travaux reportés

### PV-17 — OpenE2EE et compatibilité historique

**OpenE2EE 14.5.0 temporairement actif à titre expérimental. Migration 15.1.0 suspendue.** L’acceptation des fondations indépendantes laisse ouverte l’acceptation complète de J2-B. La ligne 14.5 ne reçoit plus de correctifs de sécurité amont. Les réouvertures Node sur copies 14.5.0 passent dans le périmètre testé. L’archivage sans remplacement supprime durablement le record de session sous les deux versions, rend le message tardif indéchiffrable et bloque la viabilité de la messagerie. Le chemin automatique a aussi été reproduit en 15.1.0. Arbitrer le traitement avant migration et rejouer le scénario avec la candidate retenue. Le coffre direct est retiré. L’alias 14.4.0 reste réservé aux régressions qui requièrent un vrai écrivain historique. Les backends natifs et la sortie complète du moteur restent à qualifier. [Périmètre accepté](j2-crypto-foundations.md#corrections-ciblées-avant-acceptation-des-fondations) · [Contrôle du moteur](j2-crypto-foundations.md#contrôle-node-de-j2-b-et-décision-de-migration) · [Preuves de sortie](../audits/e2ee-transition-audit.md#décisions-et-preuves-restantes)

### PV-18 — Transition des données historiques

**Volets PostgreSQL et Android dédié vérifiés.** F.4.2 a établi le schéma V1 vide sur les deux bases métier avec isolation des rôles et conservation des volumes et bases de test. F.4.3 a effacé les données applicatives de l’utilisateur 0 sur l’AVD dédié, vérifié l’absence de restauration avant inscription sur la copie de qualification, puis confirmé la vacuité sur l’AVD d’origine après arrêt Android et démarrage à froid sans instantané. Le reçu synthétique de F.4.3 est conservé dans la base de qualification. L’utilisateur 10 et l’installation standard restent hors de ce périmètre. La qualification du journal V1 sous SQLCipher et de l’isolation Keychain sur simulateur iOS privé reste `NOT_RUN` et relève de la campagne J2. Les autres installations expérimentales seront inventoriées à leur prochaine utilisation nécessaire. [Qualification F.4.3](j1-foundations.md#j1-f43--qualification-android-et-préparation-ios)

### PV-19 — Coûts des builds et mémoire du transport Android

**Optimisations différées en attente de mesures utiles.** Exercer le parcours local Expo/Xcode et relever les durées des prochains builds utiles avant d’affiner le staging Android, d’évaluer un cache complexe ou de factoriser Xcode. Les relevés mémoire historiques Android laissent ouverts le plafond RSS et l’attribution d’une éventuelle fuite au transport. Réexaminer sous charge prolongée sur la version retenue si un objectif mémoire ou de capacité l’exige. Réutiliser les contrôles ciblés et les preuves encore applicables. [Choix pour les builds](../audits/2026-12-09/consolidation-j1-e.md#ci-et-coût-des-builds) · [Mémoire Android](native-https-foundation.md#mémoire-android-et-transport-historique)

### PV-20 — Ressources locales persistantes

**Préservées hors des nettoyages courants.** AVD et slots APK utiles, keystores, CA, volumes PostgreSQL, caches et archives persistants restent détenus pour leurs usages. Les gains mesurés lors du nettoyage antérieur et l’inventaire documentaire restent les références disponibles. Réexaminer sur besoin concret d’espace ou de renouvellement, avec inventaire des usages et décision du développeur avant toute opération destructive. [Mesures précédentes](current-milestone.md) · [Périmètre du nettoyage](../audits/2026-12-09/consolidation-j1-e.md#choix-pour-les-prochains-builds) · [Archives](https-archive-index.md#état-et-emplacement)
