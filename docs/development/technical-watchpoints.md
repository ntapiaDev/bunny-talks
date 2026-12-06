# Registre des points de vigilance et limites techniques

Ce registre suit les limites actives et les conditions de leur résolution. Les contrats, ADR, rapports et preuves liés font autorité sur leur périmètre et leurs verdicts. Garder l’identifiant d’un point lorsque son statut évolue. Les décisions du jalon courant restent dans le [pilotage](current-milestone.md). Les autres décisions se retrouvent dans le [modèle de menaces](../security/threat-model.md#14-décisions-de-sécurité-encore-ouvertes), les [paramètres J1 encore ouverts](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts) et les [points ouverts par jalon](../product/roadmap.md#93-points-ouverts-et-couverture).

## Blocages de sécurité et restrictions d’activation

### PV-01 — Exclusion Argon2id

**Architecture monoprocessus acceptée en J1-E pour les consommateurs Argon2id de chaque installation.** La revue statique confirme la cohérence des compositions actuelles avec cette décision. Conserver le fournisseur commun, le garde JavaScript et les admissions natives Android et iOS. Exécuter séparément les applications de qualification susceptibles de solliciter Argon2id. L’exclusion vaut dans le processus concerné. Tout nouveau consommateur concurrent, toute composition multiprocessus ou tout autre contournement de la portée qualifiée exige la preuve applicable avant activation. [Vérification statique J1-E](j1-foundations.md#périmètre-de-clôture-accepté) · [ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents)

Sur Android Debug API 37 x86_64, le refus B1 pendant la réservation est `PASS`. Son chevauchement moteur et le premier appel de C pendant l’ancien calcul restent `INCONCLUSIVE`. B2 établit le refus moteur actif après destruction du propriétaire et B3 la réadmission. Sur iOS Release instrumenté, arm64 Simulator 26.5, refus pendant le calcul, destruction active et réadmission sont `PASS` dans le périmètre XCTest. Le premier appel d’un troisième contexte pendant l’ancien calcul reste hors preuve. [Android intercontextes](native-argon2-qualification.md#clôture-de-la-campagne-android-debug) · [iOS, méthode](native-argon2-qualification.md#qualification-ios-approfondie-par-repères-temporaires) · [iOS, résultat](native-argon2-qualification.md#qualification-ios-approfondie-réussie)

### PV-02 — Verrou métier iOS

**Fermé aux parcours métier et aux secrets réels.** La preuve de signature ad hoc porte sur `crypto-synthetic` sur simulateur, avec entitlements XML simulés vérifiés et relevé DER `unavailable`. Le transport standard, le stockage et la reprise restent à prouver sur les configurations requises. Garder ATS et les contrôles de confiance. En J2, qualifier les binaires, appareils, OS et routes requis, puis faire décider explicitement de toute ouverture dans ce périmètre. Voir aussi [PV-09](#pv-09--transport-https-et-minimum-ios) et [PV-10](#pv-10--stockage-mobile-et-reprise). [Signature simulateur](native-argon2-qualification.md#qualification-fonctionnelle-ios-avec-signature-ad-hoc) · [Référence HTTPS mobile](native-https-foundation.md#limites-et-conservation) · [Seuil J2](../product/roadmap.md#j2--identité-cryptographique-socle-mobile-et-validation-architecturale)

### PV-03 — SEC-CRYPTO-002

**Ouvert, bloquant avant association ou récupération d’appareil en production.** L’import Node/SQLCipher et l’amorçage Android du store réservé couvrent leurs chemins expérimentaux. La création conditionnelle atomique pour tous les écrivains, les courses entre processus, les états partiels et la reprise sur les backends réels restent à démontrer. Résoudre en J2 et exercer les parcours concernés avant activation. [Exigence SEC-CRYPTO-002](../architecture/decisions/003-open-e2ee-evaluation.md#sec-crypto-002--garantie-obligatoire-avant-production)

### PV-04 — SEC-CRYPTO-003

**Ouvert, bloquant avant ajout ou récupération d’appareil en production.** Les primitives et essais locaux laissent ouverts l’autorisation individuelle liée à une tentative, la prévention des substitutions et rejeux, l’expiration et la reprise sur les backends réels. L’autorisation de l’appareil doit être établie indépendamment de la possession du coffre. Traiter le volet général en J2, puis compléter les preuves opérationnelles avant les usages J4. Le QR reste reporté jusqu’à preuve de l’authentification et de la liaison des deux appareils. [Exigence SEC-CRYPTO-003](../architecture/decisions/003-open-e2ee-evaluation.md#crypto-003--transfert-didentité-en-évaluation) · [Seuil J2](../product/roadmap.md#j2--identité-cryptographique-socle-mobile-et-validation-architecturale)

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

### PV-10 — Stockage mobile et reprise

**Qualification partielle.** Android 3C4 couvre création vierge, refus `FILE`, reprise à la frontière `reservation` et effacement visuel à la confirmation. Le scénario 5A Android est non concluant. Le double appui et l’annulation d’une reprise sur cette candidate, la perte réelle de clé Keystore, la restauration système et les interruptions pendant une écriture restent hors preuve. Pour les sessions J1-D, les reprises mobiles sont démontrées sous Node. Stockage natif, sauvegarde restaurée et coupure réelle restent `NOT_RUN`. Préserver le refus en cas d’état inconnu et l’interdiction de recréer ou rejouer automatiquement. Réexaminer en J2 avant d’utiliser ces garanties, puis en J3/J4 pour l’inscription, l’ajout et la récupération, y compris après perte de la première installation. [Limites 3C4](mobile-qualification-prerequisites.md#limites-et-reports-acceptés) · [Sessions J1-D](j1-d-session-lifecycle.md#preuves-et-limites) · [Contrat de reprise](../security/authentication-j1.md#reprise-après-perte-de-la-première-installation)

### PV-11 — Builds et preuves après consolidation

**Builds et exécution native après consolidation `NOT_RUN`.** Quality, PostgreSQL et les contrôles ciblés du staging et des pilotes ont passé sur le périmètre revu. Le contrôle Groovy reste `NOT_RUN` pour cette passe. Les preuves historiques restent liées à leurs binaires et conditions. Exercer le chemin modifié au prochain build utile autorisé si la preuve en dépend. Vérifier humainement les preuves Quality du SHA revu avant toute campagne Apple. La recette iOS approfondie garde `a036c6c` et sa réexécution reste `NOT_RUN`. Conserver laboratoire et candidate URLSession jusqu’aux preuves correspondantes sur les parcours standard réels. [Consolidation](../audits/2026-12-09/consolidation-j1-e.md#corrections-de-robustesse) · [Préflight Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée) · [Recette archivée](native-argon2-qualification.md#recette-du-mode-ios-approfondi)

## Risques et points de vigilance

### PV-12 — Capacité et exploitation déployée

**Preuves locales acceptées, déploiement à qualifier avant exposition.** La supervision J1-B couvre 24 h et 4 Gio en local. Les essais J1-C établissent les garanties dans les conditions des suites, dont le proxy privé. Les reproductions historiques S1, S2 et S11 restent `NOT_RUN`. Tenue sous charge soutenue, TLS/NAT et cloisonnement cible restent à vérifier. Dimensionner réserves et plafonds sur les essais de l’hébergement retenu, puis fixer rétention technique, RPO/RTO et modalités d’exploitation. [Supervision J1-B](j1-b-quality-observability.md#supervision-quotidienne) · [Limites J1-C](j1-c-availability.md#limites-de-la-qualification) · [Décisions avant exposition](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts)

### PV-13 — Compromission et confidentialité résiduelle

**Risques résiduels documentés.** Un terminal compromis peut capter ses secrets et données. Un destinataire peut copier du contenu déchiffré. Le chiffrement laisse observables certaines métadonnées et la perte des moyens de déverrouillage peut rendre une archive inaccessible. Une ancienne copie ou une clé déjà capturée peut rester exploitable après changement de credential. Le risque d’observation longitudinale est accepté en J1-A. Ces limites bornent les garanties annoncées. Réexaminer dans les parcours concernés, notamment récupération, messagerie et notifications, et lors de la revue de sécurité avant production. [Modèle de menaces](../security/threat-model.md#11-risques-résiduels-et-limites) · [Décision J1-A](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts)

### PV-14 — Écouteurs ADB reverse

**Exposition résiduelle acceptée sur l’AVD de développement sans données réelles.** Cette acceptation borne l’usage des redirections locales. Réexaminer avant emploi sur un appareil physique ou un réseau non maîtrisé, avec les preuves de liaison et d’isolation applicables. [Clôture WSL](../audits/mobile-structural-audit.md#clôture-définitive-de-létape-wsl)

### PV-15 — Authentification dérivée

**Contrat accepté, câblage et preuve de bout en bout à J1-F.** Le secret d’authentification dérivé reste rejouable jusqu’au changement du credential. Sur les parcours activés, prouver séparation des secrets, absence du mot de passe original sur le fil, protections contre le rejeu des tentatives, reprise après issue incertaine et contrôle HIBP côté client. Préserver la distinction entre réinitialisation d’accès, autorisation individuelle et ouverture du coffre. La simplification du rejeu HMAC relève de ce câblage, sous le verrou [PV-01](#pv-01--exclusion-argon2id). [Contrat et preuves J1-E/F](../security/authentication-j1.md#6-risques-transition-et-preuves) · [Travaux reportés](../audits/2026-12-09/consolidation-j1-e.md#choix-pour-les-prochains-builds)

## Dette technique identifiée

### PV-16 — Dépendances d’outillage

**Reports J1-B acceptés.** Deux avis modérés `minimatch` subsistent dans la chaîne du lint d’après le relevé J1-B. La chaîne Prisma conserve un override temporaire `effect`. Traiter `minimatch` lors d’une mise à jour isolée de l’outillage. Retirer l’override lorsqu’une version compatible du CLI Prisma porte le correctif. [Relevé et conditions de retrait](j1-b-quality-observability.md#veille-des-dépendances)

## Optimisations et travaux reportés

### PV-17 — OpenE2EE et compatibilité historique

**OpenE2EE 14.5.0 et coffre V1 expérimentaux.** La transition 14.4.0 → 14.5.0 est démontrée sur le scénario SQLCipher sous Node. Retour arrière, interruptions de migration et bases endommagées restent hors preuve. Garder l’alias 14.4.0 et le coffre direct pour la comparaison et la reproductibilité jusqu’à arbitrage. Le passage à 15.0.0 est différé et exige une décision distincte. En J2, réexaminer la viabilité mobile, l’indépendance du coffre et la stratégie de sortie, dont la continuité d’identité et de confiance avec deux lecteurs réels. [Migration 14.5.0](open-e2ee-14-5-migration.md#migration-sqlcipher-et-anomalies) · [Décision 15.0.0](open-e2ee-15-evaluation.md#qualification-conditionnelle-et-décision) · [Coffre direct](../security/recovery-vault-direct-v1.md#implémentation-expérimentale-crypto-012) · [Preuves de sortie](../audits/e2ee-transition-audit.md#décisions-et-preuves-restantes)

### PV-18 — Transition des données historiques

**Inventaire documentaire disponible, états réels à vérifier.** Avant une décision de transition J1-F ou un environnement partagé, compléter en lecture seule l’inventaire des formats, credentials, sessions, appareils, opérations, reçus, publications et stores non jetables. Préserver preuves, vecteurs, reçus et formats lisibles. Toute migration ou suppression réelle relève d’une décision distincte. Conserver une transition ciblée et bornée selon l’inventaire. [Inventaire](j1-foundations.md#inventaire-documentaire-en-lecture-seule) · [Contrat de transition](../security/authentication-j1.md#6-risques-transition-et-preuves)

### PV-19 — Coûts des builds et mémoire du transport Android

**Optimisations différées en attente de mesures utiles.** Exercer le parcours local Expo/Xcode et relever les durées des prochains builds utiles avant d’affiner le staging Android, d’évaluer un cache complexe ou de factoriser Xcode. Les relevés mémoire historiques Android laissent ouverts le plafond RSS et l’attribution d’une éventuelle fuite au transport. Réexaminer sous charge prolongée sur la version retenue si un objectif mémoire ou de capacité l’exige. Réutiliser les contrôles ciblés et les preuves encore applicables. [Choix pour les builds](../audits/2026-12-09/consolidation-j1-e.md#ci-et-coût-des-builds) · [Mémoire Android](native-https-foundation.md#mémoire-android-et-transport-historique)

### PV-20 — Ressources locales persistantes

**Préservées hors des nettoyages courants.** AVD et slots APK utiles, keystores, CA, volumes PostgreSQL, caches et archives persistants restent détenus pour leurs usages. Les gains mesurés lors du nettoyage antérieur et l’inventaire documentaire restent les références disponibles. Réexaminer sur besoin concret d’espace ou de renouvellement, avec inventaire des usages et décision du développeur avant toute opération destructive. [Mesures précédentes](current-milestone.md) · [Périmètre du nettoyage](../audits/2026-12-09/consolidation-j1-e.md#choix-pour-les-prochains-builds) · [Archives](https-archive-index.md#état-et-emplacement)
