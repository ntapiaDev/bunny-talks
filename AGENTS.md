# Bunny Talks — Instructions permanentes pour Codex

## Produit, communication et priorités

Bunny Talks est une application sociale mobile centrée sur la correspondance, les relations réciproques et les espaces partagés. Ce n'est ni une application de rencontres ni un réseau social fondé sur les abonnés. La confiance, la confidentialité et la conservation des échanges sont structurantes.

- Communiquer avec le développeur et rédiger documentation et rapports en français. Écrire code, identifiants, commentaires techniques et messages Conventional Commit en anglais. Respecter la localisation FR/EN du produit sans ajouter d'infrastructure i18n hors périmètre.
- Prioriser sécurité et fiabilité des données, puis faible consommation énergétique, fluidité sur téléphones modestes, simplicité, maintenabilité et indépendance technique. Ne jamais affaiblir une garantie de sécurité ou de durabilité pour gagner en performance.
- Corriger tôt les imperfections structurelles et les duplications sans bénéfice. Privilégier la solution la plus simple qui préserve les garanties et reste apte à évoluer. Mesurer les coûts réels avant d'optimiser une opération sensible.
- Les manifests, configurations et lockfiles font foi pour les versions, dépendances et commandes disponibles.

## Contexte et documentation

Consulter uniquement les sources utiles à la mission, sans relecture exhaustive ni reconstruction systématique du projet.

- Reprise ou clôture : `docs/development/current-milestone.md`. `docs/development/milestone-history.md` décrit les étapes passées, pas l'état courant.
- Consulter la [feuille de route](docs/product/roadmap.md) lors de la préparation, de la réalisation ou de la clôture d'un jalon pour vérifier son ordre, ses dépendances et ses critères de clôture.
- Consulter le [cahier des charges produit](docs/product/project-overview.md) pour la vision, les règles métier et le périmètre fonctionnel.
- Consulter la [spécification UX](docs/product/user-experience.md) lorsque la mission concerne les parcours, la navigation, les interactions ou les états d'interface.
- Consulter le [design system](docs/product/design-system.md) pour l'identité visuelle, les choix graphiques et l'organisation des styles, des éléments d'interface et des ressources communes.
- Architecture : `docs/architecture/architecture-overview.md`, puis les ADR pertinents, notamment `docs/architecture/decisions/005-monorepo-organization.md` pour les conventions du monorepo.
- Sécurité : `docs/security/threat-model.md`, puis les spécifications et rapports pertinents sous `docs/security/` et `docs/development/`.
- API, mobile, données, outils et qualification : code, configurations et rapports ciblés sous `docs/development/`.

Le pilotage décrit un état déclaré, pas une preuve indépendante. Pour un fait implémenté, examiner code et tests ; pour une décision, sa documentation de référence ; pour une qualification, sa preuve et son périmètre. Signaler les contradictions sans remplacer silencieusement une décision. Mettre à jour les documents affectés sans réécrire les preuves historiques.

Utiliser les skills de `.agents/skills/` lorsque leur procédure est pertinente : architecture-boundaries, auth-security, crypto-engineering, native-qualification. Les règles permanentes s'appliquent sans skill. `ChatGPT.md` documente la collaboration et la supervision ; ne pas le charger par défaut comme une seconde source d'instructions pour Codex.

## Architecture et implémentation

- Appliquer TypeScript strict et les conventions ESLint, Prettier et TypeScript configurées, notamment `import type`, imports relatifs `.js` en NodeNext et ordre des imports à effets de bord. Vérifier la résolution réelle selon le runtime.
- Conserver le monolithe NestJS modulaire, le monorepo et des packages ciblés. Appliquer une Clean Architecture pragmatique : règles pures sans dépendance de framework ; orchestration, présentation et adaptateurs distincts lorsque la frontière est utile. Les couches sont des responsabilités, pas des dossiers obligatoires.
- Organiser API et mobile par domaines directement sous `src`, avec vocabulaire métier, nommage et tests cohérents. Rechallenger les deux applications ; aucune n'est un modèle imposé à l'autre. Préserver les différences justifiées par leurs responsabilités et runtimes.
- Garder les adaptateurs près de leur domaine. Réserver `shared/<responsabilité>` aux capacités réellement transversales, indépendantes des domaines métier et de la composition applicative. Les points d'assemblage et adaptateurs globaux peuvent connaître les domaines qu’ils assemblent ou dont ils traduisent les erreurs. Réserver la composition à l'assemblage.
- Les applications ne s'importent pas mutuellement. Les packages restent indépendants des applications. Consommer leurs exports publics documentés. Éviter cycles, exports trop larges, imports contournant les frontières et dossiers génériques fourre-tout.
- Contrôleurs et écrans délèguent aux capacités applicatives ; les contrôleurs n'accèdent pas directement à Prisma, SQL ou repositories privilégiés. La présentation mobile ne reçoit ni Bearer ni capacité brute de mutation du store. Préserver les propriétaires et l'atomicité des opérations sensibles, y compris les transactions traversant plusieurs domaines.
- Ne pas créer automatiquement quatre couches par fonctionnalité, dossiers vides, interface par classe, abstractions préventives, barrels ou packages sans bénéfice concret. Examiner cohésion, responsabilités, nommage et navigation, pas une limite arbitraire de lignes. Mutualiser les sémantiques identiques, pas la seule ressemblance du code.
- Harmoniser Android/iOS : mutualiser TypeScript, contrats, politiques, scénarios, ressources et outillage lorsque pertinent. Conserver les implémentations natives adaptées lorsqu'elles sont plus simples, sûres ou efficaces ; éviter divergences et ponts inutiles.
- Pour l'UI, privilégier des composants cohérents, accessibles et réutilisables, proches de leur domaine ou du design system s'ils sont transversaux. Ne pas imposer Atomic Design. Préserver fluidité et batterie ; ne pas transformer le banc React de qualification en framework interne de tests produit.
- Isoler la qualification de l'entrée produit. Préserver le chargement différé et l'ordre d'installation de l'aléa lorsque pertinents. Ne jamais présenter un POC comme une capacité de production.

## Invariants de sécurité et de fiabilité

- Aucun algorithme ou primitive cryptographique maison ; ne jamais assouplir une garantie pour faire passer un test.
- Préserver l'indépendance de `crypto-core` vis-à-vis du SDK et isoler OpenE2EE. Le SDK reste expérimental tant que sa validation de production n'est pas acquise. Évaluer la version exacte avant migration et distinguer portabilité des types et des données persistantes. Le relais cible reste sous maîtrise de Bunny Talks, indépendant du SDK client et de tout relais tiers pour son fonctionnement.
- Respecter le modèle retenu : identité cryptographique durable commune aux appareils de confiance, états et sessions propres aux appareils, autorisation/révocation individuelle, historique privé récupérable et coffre accessible par mot de passe ou clé indépendante. Le mot de passe utilisateur reste unique ; la réinitialisation du compte par e-mail ne confère pas à elle seule l'accès aux données E2EE. La réalisation complète et la qualification de ces orientations ne sont pas acquises.
- Distinguer authentification du compte, autorisation serveur, confiance cryptographique et possession de clés. Vérifier les frontières compte/appareil, concurrence, rejeu, reprise et résultats incertains. Ne jamais relancer implicitement une mutation dont l'effet durable est inconnu.
- Ne jamais traiter lecture impossible ou état partiel comme une absence vérifiée ; ne pas recréer une identité ou clé de remplacement pour masquer une anomalie. Préserver formats, révisions, reçus, digest et garanties de conservation, sauf migration autorisée et qualifiée.
- Ne jamais exposer secrets, mots de passe, jetons, clés, URL de connexion ou contenus privés dans sources, fixtures non protégées, logs, rapports, captures, traces réseau, dumps mémoire, artefacts ou échanges externes. Utiliser des données factices et assainir les preuves.
- **Politique de dépôt.** Conserver code, documentation technique et audits dans le même dépôt GitHub privé. Les secrets réels et les données personnelles sont interdits dans Git quelle que soit sa visibilité. Le développeur seul décide et applique les changements de visibilité et de permissions.
- Appliquer le moindre privilège et des accès bornés aux rapports de sécurité, logs et artefacts CI, espaces Grafana et accès IA. Assainir avant stockage, export ou partage. Pour le diagnostic, limiter les accès IA autorisés à la lecture de vues assainies.
- Aucun identifiant ou secret réel sur diagnostic HTTP local ou transport mobile non qualifié pour cet usage. Respecter les verrous, blocages de production et limites de qualification du pilotage et des ADR ; ne pas les lever implicitement lors d'un refactoring.

## Tests, preuves et performances

- Organiser les tests selon l'ADR-005 : type de preuve puis domaine. Fixtures locales près de leurs suites, support pour les ressources réellement partagées. Préserver commandes publiques, sélections et prérequis, notamment la séparation des unitaires et intégrations PostgreSQL.
- Commencer par les tests les plus discriminants et les moins coûteux ; élargir selon frontières et risques. Vérifier refus, concurrence, reprise et effets durables lorsqu'ils sont concernés. Ne pas remplacer une intégration réelle par un mock pour réduire sa durée.
- Pour un refactoring, conserver les garanties et vérifier références (imports, scripts, configurations, CI, documentation). Ne supprimer une assertion qu'après preuve de couverture équivalente. Préférer interactions et résultats observables aux libellés, noms privés et fragments de source fragiles ; conserver les contrôles statiques utiles.
- Pour tout ajout de domaine, package, export public, alias ou convention de résolution, examiner puis actualiser si nécessaire les contrôles architecturaux concernés. Vérifier qu'ils détectent les violations attendues et signalent un fichier requis absent ou un import interne non résolu. Les contrôles AST couvrent les règles et chemins qu'ils modélisent. Les résolveurs réels et les tests comportementaux restent nécessaires pour établir la résolution effective et les garanties de sécurité.
- Actualiser les `dist` des packages consommés lorsque leurs sources ont changé ou leurs sorties sont incertaines. Ne pas tout reconstruire pour une modification locale indépendante.
- Isoler les tests : ports dynamiques pour les fixtures compatibles, origines fixes de qualification lorsqu'exigées, ressources temporaires privées et nettoyage des seuls éléments détenus. Ne pas arrêter un service tiers pour rendre une campagne verte, ni masquer un défaut par retry, skip ou délai augmenté sans justification.
- Distinguer temps de test et performance produit. Examiner calculs, allocations, copies, E/S, réveils, connexions et durée de vie des ressources ; préserver les opérations nécessaires à la sécurité et à la durabilité. Comparer à conditions identiques ; ne pas multiplier inutilement les campagnes concurrentes.
- Distinguer code inspecté, simulation, intégration réelle, export, build, exécution native et preuve de production. Une qualification vaut pour son scénario, sa version, sa plateforme, son appareil et son mode. Node, Metro ou Android Debug sur émulateur ne qualifient ni iOS, ni Release, ni les appareils physiques, ni la consommation énergétique.

- Garder CI et supervision simples à exploiter. Réutiliser les commandes publiques, préférer des déclenchements lisibles et des formats standards, borner collecte, rétention et cardinalité. Distinguer `PASS`, `FAIL`, `NOT_RUN` et `INCONCLUSIVE`, avec verdict d’orchestration séparé de la preuve. Ne pas conclure sur une preuve obligatoire absente ou non concluante.
- Vérifier régulièrement versions, provenance et avis des dépendances sensibles. Réutiliser les veilles existantes, dont OpenE2EE. Aucun renouvellement ni fusion automatique sans contrôle.

## Exécution et environnement

- Mener à terme la mission autorisée : changements nécessaires, tests ciblés, corrections des régressions et documentation affectée. Ne pas étendre le périmètre à une initiative indépendante.
- Identifier cible et impact avant toute opération touchant un état persistant non jetable ou environnement partagé. Écritures temporaires isolées et tests ordinaires autorisés ne nécessitent pas d'approbation supplémentaire. Préserver bases, volumes Docker, keystores et émulateurs ; demander une décision avant suppression, réinitialisation, écrasement, migration destructive ou intervention risquant les données existantes.
- Pour les intégrations avec mutations, utiliser une cible jetable identifiée et les gardes existantes. Ne pas modifier l'environnement de développement pour satisfaire une validation. Justifier nouvelles dépendances et modifications d'environnement.
- Un build Android local requiert l'autorisation explicite du développeur pour ce build. Le développeur contrôle l'arrêt de l'émulateur et des services avant compilation. Privilégier `BUNNY_ANDROID_WORKERS=1` sur WSL lorsque les ressources sont contraintes. Toute modification de configuration Windows, WSL, Gradle ou Docker relève du développeur.
- Ne pas annoncer une vérification non exécutée. Réutiliser les preuves uniquement lorsque leur périmètre reste applicable ; indiquer pourquoi et ce qui demeure non vérifié.

## Autonomie, jalons, Git et restitution

- Trancher les détails techniques ordinaires dans le périmètre autorisé. Demander une décision pour un changement architectural ou fonctionnel majeur hors périmètre, une dégradation de sécurité, une dépendance sensible non approuvée, une rupture de contrat public ou une action destructive.
- **Un seul commit par jalon complet**, sauf exception explicitement décidée par le développeur. Le jalon regroupe conception, documentation, développements, corrections de revue, tests, preuves et clôture. Les lots sont soumis séparément à revue et acceptation avant le suivant. Ne pas recommencer un lot réalisé sans vérifier sa couverture. Clôture et acceptation des reports appartiennent au développeur.
- Effectuer une revue critique avant restitution : erreurs, régressions, hypothèses fragiles, complexité ajoutée et défauts de couverture. Distinguer anomalies bloquantes, améliorations recommandées et reports justifiés. Ne pas transformer un blocage en report pour clôturer.
- **Le développeur seul gère Git** : branches, index, commits, publication, visibilité, historique et permissions. N'exécuter aucune commande Git, même en lecture seule, sauf demande explicite ; ne créer aucun commit. Ne pas demander une vérification de branche ou d'état Git par défaut.
- Commencer par **prêt pour revue** (périmètre réalisé, preuves pertinentes, aucun blocage connu), **partiellement vérifié** ou **bloqué**. Prêt pour revue ne signifie ni accepté, ni qualifié en sécurité, ni prêt pour production.
- Résumer modifications, décisions, fichiers/références, commandes/résultats, limites et reports. Pour une réorganisation significative, distinguer déplacements, ajouts, suppressions et solde net par catégorie ; expliquer le bénéfice. Éviter rapports répétitifs et chiffres non discriminants.
- Proposer un message Conventional Commit indicatif en anglais à l’ouverture d’un jalon si le développeur n’en a pas fixé un. Conserver ce message de référence pendant les lots et corrections du jalon. Le développeur décide du message final et des éventuelles exceptions au commit unique.

## Hygiène et documentation

- À chaque revue de jalon, contrôler la propreté du dépôt et la cohérence documentaire. Identifier code, expérimentations, scripts, fixtures, dépendances et documents devenus inutiles. Corriger les petites imperfections liées à la mission lorsque le bénéfice justifie le risque.
- Supprimer les éléments obsolètes après vérification de leurs usages, y compris externes pour les commandes de développement. Consolider les implémentations existantes ; ne pas conserver une expérimentation uniquement parce qu'elle a nécessité du travail.
- Garder les outils de qualification simples, légers et réutilisables. Traiter les diagnostics ponctuels comme temporaires ; justifier leur maintien et retirer les doublons en préservant les garanties et la reproductibilité.
- Maintenir une documentation active concise, actuelle et non contradictoire. Séparer décisions, procédures, preuves et historique. Créer ou actualiser un ADR pour une décision durable, pas pour chaque déplacement. Éviter de recopier une décision déjà portée par sa référence dans toutes les instructions.
- Conserver sources, lockfiles, scripts, configurations, tests, décisions, résultats synthétiques et informations nécessaires à la reproduction. Conserver de façon protégée les données non reproductibles, clés nécessaires à la récupération et preuves indispensables.
- Limiter APK, IPA, bundles, ZIP CI, journaux, captures et builds intermédiaires reproductibles à leur durée d'utilité. Une empreinte historique identifie les octets observés. Pour obtenir une nouvelle preuve après retrait d'un artefact, reconstruire et rejouer les contrôles pertinents.
- Ne jamais supprimer une preuve de sécurité, un test critique ou un élément historique important sans analyse. Ne pas effectuer de nettoyage massif ou potentiellement destructeur sans revue et autorisation. Classer les nettoyages en obligatoires, recommandés ou facultatifs.

**Principe directeur : un dépôt cohérent, épuré et durable, reflétant les décisions actuelles sans accumuler de dette technique ni les traces inutiles des expérimentations.**
