# Registre des points de vigilance et limites techniques

Chaque point décrit une restriction active ou une preuve à obtenir. Le [pilotage](current-milestone.md) indique ce qui est autorisé. Les rapports liés établissent la portée et le verdict des preuves.

## Blocages et restrictions d’activation

### PV-01 — Exclusion Argon2id

Le modèle accepté est monoprocessus par installation. Garder le fournisseur commun, la garde JS, les admissions natives et les applications de qualification séparées. Avant d’activer un nouveau consommateur concurrent ou une composition multiprocessus, prouver l’exclusion commune jusqu’à la fin effective du calcul et la libération des ressources. La concurrence du premier appel d’un troisième contexte reste `NOT_RUN` sur iOS et `INCONCLUSIVE` dans le scénario Android concerné. La preuve de ce scénario dépend des consommateurs à activer. [Résultats et limites](native-argon2-qualification.md)

### PV-02 — Verrou métier iOS

L’ouverture est limitée aux routes exercées en Release arm64/Hermes, Initialization sur iPhone 17 simulé iOS 26.5, données synthétiques et origine `https://localhost:30443` avec CA de qualification. Distribution, secrets réels, TLS déployé, appareil physique et iOS 16.4 exigent leurs propres preuves et une décision explicite. [Preuve J2-D.3.2](ios-initialization-https-preparation.md#cinquième-passage-codemagic)

### PV-03 — SEC-CRYPTO-002

Bloqué avant association ou récupération d’appareil en production. Démontrer l’import atomique de l’identité et les refus d’états partiels ou divergents sur le parcours opérationnel, y compris la concurrence et la reprise. Node/SQLCipher et les opérations natives d’initialisation qualifiées restent des preuves de fondation. [Exigence et limites](../architecture/decisions/003-open-e2ee-evaluation.md#sec-crypto-002--garantie-obligatoire-avant-production)

### PV-04 — SEC-CRYPTO-003

Bloqué avant ajout ou récupération d’appareil en production. Prouver en J4 l’autorisation individuelle indépendante de la possession du coffre, sa liaison à la tentative, les refus de substitution et de rejeu, l’expiration et la reprise. Le QR reste reporté jusqu’à preuve de l’authentification des deux appareils. La limite de fraîcheur après perte totale reste celle du modèle V1. [Exigence](../architecture/decisions/003-open-e2ee-evaluation.md#crypto-003--transfert-didentité-en-évaluation) · [Confiance V1](../architecture/decisions/002-shared-identity.md)

### PV-05 — Messagerie, archive et relais

Messagerie réelle bloquée par l’ADR-003. Démontrer en J5 la restauration d’une archive sur appareil vierge avec le moteur historique indisponible, ainsi que l’autorisation, la livraison durable et la déduplication d’un relais sous maîtrise de Bunny Talks. Une revue indépendante précède la production. [Conditions et preuves de viabilité](../architecture/decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents)

### PV-06 — Diagnostics et données réelles

Avant toute recette réelle, faire approuver la politique de journalisation et vérifier sources, accès, exports et rétentions. Qualifier avant production les journaux, diagnostics et artefacts de l’app, des services, de la supervision et de la CI, y compris en échec et lors de la suppression. [Données réelles](../product/roadmap.md#112-infrastructure-et-environnements)

## Qualifications à compléter

### PV-07 — Cycle de vie et libération Argon2id

Avant d’activer un parcours qui en dépend, observer sur sa composition native le refus du double appel, l’annulation sans reprise prématurée, l’arrière-plan actif et la reprise après arrêt. Préserver la fermeture défensive `UNCERTAIN` et les preuves obtenues sur erreur injectée. La défaillance réelle de libération reste `NOT_RUN`. La restitution physique des pages et l’effacement complet des copies sont hors preuve. [Périmètre accepté J1-E](j1-foundations.md#périmètre-de-clôture-accepté) · [Campagnes et reports](native-argon2-qualification.md)

### PV-08 — Profil V1 et mesures sur appareils physiques

Le profil V1 reste à 64 Mio, 3 passes et 4 voies. Tout autre profil exige un arbitrage versionné et des preuves de compatibilité. Les mesures représentatives J3 et J13 restent à réaliser sur appareils physiques Release. [Protocole physique](native-argon2-qualification.md#appareils-physiques) · [Qualification V1](../product/roadmap.md#j13--qualification-finale-et-publication-v1)

### PV-09 — Transport HTTPS et minimum iOS

Avant extension au TLS déployé, à iOS 16.4 ou au matériel physique, établir sur cette cible le respect du contrat HTTPS et des refus attendus. L’observation réseau indépendante HIBP Android relève de J3. Pour iOS, le risque résiduel accepté concerne le seul GET HIBP et un faux `clear` si Foundation accepte un corps incomplet valide pour le parseur. Le dixième run garde son `FAIL`. Le rejeu natif de l’oracle révisé reste `NOT_RUN`. Il relève d’un passage HIBP ciblé si le développeur décide de lever ce report. L’ouverture du trajet Initialization est bornée par PV-02. [Arbitrage HIBP](j2-crypto-foundations.md#dixième-passage-codemagic-et-arbitrage-hibp-final) · [Rapports HTTPS](native-https-foundation.md#qualification-et-preuves-acceptées)

### PV-10 — Stockage mobile et reprise

E2 établit les exclusions `SecureStore` dans les XML Android livrés et les refus d’état partiel dans le périmètre Initialization sur AVD. E3 établit sur simulateur iOS le marquage Foundation du fichier de session et du dossier SQLite ainsi que les trois refus d’état partiel dans son périmètre synthétique. Garder les données récupérables distinctes des fichiers d’installation exclus de sauvegarde. Avant un usage qui dépend d’une restauration ou d’une reprise après perte de clé ou écriture interrompue, vérifier sur la cible les données effectivement récupérées et l’absence de provisionnement ou de mutation en état partiel. Les restaurations restent à qualifier par canal et appareil. [Acceptation E2](milestone-history.md#e2--qualification-android) · [Acceptation E3](milestone-history.md#e3--qualification-apple)

### PV-11 — Builds et preuves après consolidation

E3 établit le réemploi d’une candidate Initialization vérifiée dans un second run Codemagic après une seule compilation. Le réemploi hébergé GitHub Actions reste `NOT_RUN` jusqu’à son premier usage réel. Rattacher les preuves Linux à la révision examinée. Pour comparer une preuve entre deux compilations, rapprocher la résolution CocoaPods et l’environnement pertinents. [Preuves E1](milestone-history.md#e1--qualification-linux-hébergée) · [Acceptation E3](milestone-history.md#e3--qualification-apple) · [Réemploi GitHub Actions](native-https-foundation.md#réemployer-une-candidate-github-actions-entre-deux-runs)

## Exploitation et évolutions

### PV-12 — Capacité et exploitation déployée

Avant exposition, qualifier la charge soutenue, le cloisonnement, TLS/NAT et l’exploitation de l’hébergement retenu. Fixer les plafonds, la rétention, RPO/RTO et vérifier UTC sur le pool réellement déployé. [Décisions J1](j1-foundations.md#6-décisions-et-paramètres-encore-ouverts)

### PV-13 — Compromission et confidentialité résiduelle

Préserver les limites du chiffrement face aux terminaux compromis, à la copie par les destinataires, aux métadonnées visibles et à la perte de tous les moyens de déverrouillage. Réexaminer ces risques dans les parcours récupération, messagerie et notifications, puis avant production. [Modèle de menaces](../security/threat-model.md#11-risques-résiduels-et-limites)

### PV-14 — Écouteurs ADB reverse

Exposition résiduelle acceptée sur AVD de développement sans données réelles. Avant appareil physique ou réseau non maîtrisé, vérifier la liaison, l’isolation et la portée des écouteurs. [Procédure et retrait ciblé](local-development.md#installer-et-lancer-depuis-powershell-windows)

L’automatisation de la redirection au démarrage de `pnpm dev:metro` est reportée. La solution envisagée repose sur une vérification ponctuelle, facultative, bornée et non bloquante, qui utilise exclusivement ADB Windows.

ADB Windows 37.0.1 est correctement localisé et exécutable depuis WSL. Avec sélection explicite du serveur `127.0.0.1:5037`, la commande `devices -l` bloque depuis Codex, depuis le terminal WSL interactif du développeur et directement depuis PowerShell Windows. La cause reste indéterminée et ne peut pas être attribuée spécifiquement à WSL ou à Codex. La redirection manuelle a rétabli le comportement attendu de Metro. Conserver cette procédure et reprendre l’étude lors d’un futur chantier sur l’environnement de développement, sans réintroduire de superviseur, de processus permanent ni d’IPC.

### PV-15 — Authentification dérivée

Le credential dérivé reste rejouable jusqu’à son changement. Séparer reset e-mail, accès au coffre et décision HIBP. Qualifier en J4 la candidate native de changement de mot de passe avant activation. La purge des PHC expirés dans les lignes actives dépend de l’admission. [Contrats et limites](../security/authentication-j1.md)

### PV-16 — Dépendances d’outillage

Deux avis modérés concernent encore `minimatch@10.2.6` dans `@expo/fingerprint@0.22.0`. Surveiller une résolution corrigée compatible avec le contrat d’Expo Fingerprint. Retirer l’override `effect` lorsque le CLI Prisma compatible embarque le correctif. [Relevé de veille](j1-b-quality-observability.md#finalisation-du-lot-de-maintenance)

À la prochaine intervention native pertinente, remplacer la déclaration Groovy `namespace 'fr.bunnytalks.applicationhttps'` par une affectation `namespace = 'fr.bunnytalks.applicationhttps'`. Gradle 9.4.1 signale cette syntaxe dans le module local lors de la compilation Standard Debug des fondations natives. Son retrait est prévu dans Gradle 10. Les autres emplacements détaillés du rapport relèvent du template généré ou de dépendances Expo. [Déclaration du module Android](../../apps/mobile/modules/application-https/android/build.gradle#L8)

### PV-17 — OpenE2EE et compatibilité historique

La candidate 15.1.0 patchée reste expérimentale. Avant toute migration réelle ou changement de moteur, comparer sur copies représentatives les identités, préclés, sessions et ratchet, puis éprouver la réouverture et la reprise des remises incertaines. Le patch vise SQLite. Un autre backend ou de nouvelles voies d’écriture concurrentes doivent démontrer les garanties de PV-03 sur les cibles utilisées. Les copies 14.5.0 et l’écrivain 14.4.0 servent aux comparaisons historiques. [Décision et conditions](../architecture/decisions/003-open-e2ee-evaluation.md) · [Preuves J2](j2-crypto-foundations.md#critères-dacceptation-de-j2-b-et-preuves)

### PV-18 — Transition des données historiques

Les vérifications des bases métier et de l’utilisateur 0 de l’AVD dédié sont propres aux opérations F.4.2/F.4.3. Avant de toucher un autre état expérimental, identifier son propriétaire, sa révision, ses clés et les conséquences de la transition, puis obtenir la décision applicable. [Périmètre F.4.3](j1-foundations.md#j1-f43--qualification-android-et-préparation-ios)

### PV-19 — Coûts des builds et mémoire du transport Android

Mesurer les prochains builds utiles avant d’ajouter cache ou staging. Le plafond RSS et l’attribution d’une éventuelle fuite restent ouverts sous charge prolongée. Les mesures historiques gardent leur portée. [Observations mémoire](native-https-foundation.md#mémoire-android-et-transport-historique)

### PV-20 — Ressources locales persistantes

Les installations, clés, volumes, caches utiles et archives ont leur propre cycle de vie. Identifier leurs usages et obtenir la décision applicable avant tout nettoyage destructif. [Conservation des preuves](https-archive-index.md#état-et-emplacement)
