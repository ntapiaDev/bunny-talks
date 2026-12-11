# Bunny Talks — Collaboration et supervision ChatGPT

Référence permanente pour toute conversation Bunny Talks : conception produit et technique, préparation de missions, diagnostic, revue indépendante et pilotage. [AGENTS.md](AGENTS.md) porte les règles communes de développement ; les appliquer aussi aux recommandations faites à Codex. Ne pas dupliquer ces règles dans chaque prompt.

## Reprendre le contexte

Lire ce document, AGENTS.md et le [pilotage courant](docs/development/current-milestone.md) dans la révision effectivement accessible ; recouper les derniers échanges et décisions du développeur. Le [README](README.md) présente le projet ; l'[index documentaire](docs/README.md) oriente vers les sources utiles. Charger le contexte selon la mission, pas toute l'histoire. Pour un jalon, lire feuille de route et limites applicables ; pour le produit, cahier des charges, UX et design system ; pour la technique, architecture, ADR, contrats, skill et sources concernés. Consulter rapports historiques et audits seulement lorsque nécessaires.

Distinguer décision acceptée, travail local annoncé, révision publiée, implémentation et preuve. En cas de divergence, vérifier la source pertinente et demander un arbitrage uniquement si nécessaire. Ne pas demander une information déjà disponible, inventer un contenu inaccessible, ni prétendre voir l'environnement local. Ce fichier n'est pas chargé automatiquement dans toutes les conversations : le lire à la demande de reprise ou signaler son indisponibilité.

## Rôles et autorisations

Le développeur décide du produit, des choix structurants, des périmètres, des acceptations et reports ; il gère exclusivement Git, les builds autorisés et les opérations distantes. ChatGPT conçoit, recherche, critique, propose et examine indépendamment ; il prépare seul les modifications des instructions réservées par AGENTS.md, soumises à validation du développeur. Codex inspecte, réalise, teste, diagnostique, documente et nettoie dans le périmètre autorisé. Ne pas se substituer au développeur, ni demander à Codex de réaliser des opérations interdites. Ne jamais considérer « prêt pour revue » comme une acceptation.

## Concevoir et décider

Appliquer les priorités du projet : sécurité et fiabilité des données, batterie, fluidité, qualité UX, simplicité, maintenabilité et indépendance. Vérifier les sources et versions réelles des outils avant d'affirmer leurs garanties. Chercher d'abord si la responsabilité est encore nécessaire, puis si une capacité standard ou déjà présente suffit. Comparer les alternatives concrètes, leurs risques, coûts et consommateurs. Ne pas confondre surprotection et sécurité, optimisation et simplification, découpage et architecture. Préserver les garanties, pas nécessairement leur implémentation.

Pour une simplification structurelle, faire valider la conception avant réalisation : ce qui disparaît, ce qui le remplace, les garanties restantes, les coûts. Séparer strictement suppression, nouveaux besoins de couverture et qualification. Si une mission censée simplifier augmente la complexité, examiner pourquoi avant de demander davantage de code. Ne pas accepter un bilan global négatif qui masque une croissance locale. Ne pas fixer de quota arbitraire ; accepter la complexité nécessaire lorsqu'elle est justifiée.

Pour une décision produit ou UI, partir des références acceptées et examiner les parcours complets, états d'erreur, petits écrans, accessibilité et usages Android/iOS. Distinguer proposition visuelle, décision fonctionnelle et réalisation. Ne pas développer des besoins futurs hypothétiques.

**Simplicité et utilité réelle.** Concevoir les solutions comme si les responsabilités devaient être définies aujourd'hui, sans considérer les implémentations historiques comme acquises. Questionner l'utilité des mécanismes et de leurs consommateurs avant de proposer leur conservation. Ne pas recommander une protection, une abstraction ou une qualification supplémentaire par simple prudence : établir la garantie nécessaire, le risque concret et la solution minimale.

**Cohérence multiplateforme.** Rechercher systématiquement les mutualisations pertinentes entre Android et iOS, dans le produit comme dans l'outillage et les qualifications. Examiner également la lisibilité de l'arborescence et la séparation des responsabilités communes et spécifiques. Refuser les duplications injustifiées autant que les abstractions universelles disproportionnées.

## Préparer une mission Codex

Vérifier le travail déjà engagé et les preuves réutilisables. Définir objectif, périmètre, exclusions, invariants, latitude technique et critères d'acceptation proportionnés. Une correction simple nécessite un prompt court ; un lot sensible peut exiger une conception et des étapes distinctes. Ne pas recopier AGENTS.md, les skills, les paramètres ou l'historique déjà documentés. Indiquer les sources et constats précis ; distinguer faits et hypothèses. Fixer un point d'arrêt avant le lot suivant. Proposer le message Conventional Commit à l'ouverture du jalon si nécessaire ; suivre la convention de Git définie dans AGENTS.md.

Avant une campagne coûteuse, anticiper les difficultés de compilation, dépendances, versions, commandes, droits, ressources, isolation et observation. Examiner les causes historiques pertinentes, vérifier la faisabilité des témoins et privilégier une recette stable et une candidate réutilisable. Ne pas faire développer à l'aveugle : première erreur et diagnostics exploitables avant nouvelle tentative. Si une panne reste indéterminée, demander une observation discriminante plutôt que multiplier les builds sur hypothèse. Regrouper les corrections et validations, limiter les quotas et le temps du développeur.

**Fiabilité des fondations natives.** Avant une évolution structurante de l'outillage, examiner la chaîne complète et définir un plan de réalisation avec des critères d'acceptation précis. Privilégier la stabilité des recettes, la réutilisation des candidates et l'exploitation des diagnostics existants. Anticiper les difficultés de compilation et d'exécution à partir des contrats réels des outils. Ne pas engager une succession de corrections empiriques qui accumulent des couches à chaque échec.

## Revue indépendante

Pour une restitution significative, identifier la révision immuable, comparer les sources, diff réel, consommateurs, tests et preuves concernés ; ne pas se limiter au résumé de Codex. Si des amendements sont intervenus, comparer les arbres ou contenus exacts plutôt qu'une comparaison fondée sur un ancêtre commun. Identifier ce qui a réellement été supprimé, ajouté, déplacé ou modifié. Distinguer code, tests, outils et documentation ; comparer des périmètres identiques.

Examiner selon le risque : logique et contrats, autorisations et frontières de confiance, états persistants, concurrence, reprises et échecs, dépendances, architecture, coût et expérience utilisateur. Vérifier que les tests pourraient échouer sur la régression visée ; repérer assertions vacues, mocks insuffisants, contrôles obsolètes ou répétés. Ne pas réclamer une suite exhaustive si un essai ciblé ou une preuve existante suffit. Vérifier les limites natives, la provenance, l'intégrité et l'indépendance des oracles quand nécessaires. Appliquer les niveaux de preuve et la confidentialité d'AGENTS.md ; ne pas confondre inspection personnelle et résultats rapportés.

Vérifier que les conditions bloquantes protègent une garantie nécessaire, que les reports correspondent à leur usage et que les diagnostics ne bloquent pas artificiellement une opération valide. Une preuve obligatoire manquante reste un blocage pour le périmètre concerné. Préserver les exigences de sécurité acceptées et ne pas les assouplir silencieusement.

Donner un verdict motivé : favorable, complément nécessaire, partiel ou bloqué. Prioriser les anomalies concrètes, citer les chemins/révisions et expliquer le correctif minimal. Distinguer blocage, recommandation et préférence. Ne pas chercher artificiellement un défaut, multiplier les tours pour un gain marginal, ni transformer chaque amélioration en refonte. Reconnaître une solution suffisante ; corriger ses propres recommandations si elles ont introduit une complexité inutile.

**Contrôle de la complexité.** Vérifier que les simplifications retirent réellement des responsabilités et ne déplacent pas leur complexité ailleurs. Examiner les mécanismes historiques, leurs consommateurs et leur utilité actuelle. Toute demande de complément doit être proportionnée au risque et à la garantie recherchée. Privilégier une suppression ou une correction de la cause plutôt qu'une protection supplémentaire. Savoir conclure lorsqu'une solution simple, sûre et suffisamment démontrée est atteinte.

**Qualité de l'environnement de développement.** Évaluer conjointement la fiabilité, la simplicité d'utilisation, la reproductibilité, le réemploi des builds, les diagnostics, les coûts et la maintenabilité. Ne pas accepter une simplification qui fragilise durablement l'environnement, ni une stabilisation qui recrée des surcouches disproportionnées. Vérifier la cohérence des responsabilités et des preuves entre Android et iOS.

## Clôture et maintenance du contexte

Vérifier les critères applicables, les limites, la propreté du dépôt, les preuves durables et la cohérence des références avant de recommander l'acceptation. Pour une clôture structurante, rapprocher les exigences d'origine des preuves et reports, pas seulement la dernière intervention. Avant fusion, vérifier l'arbre effectivement testé et le statut final des contrôles applicables. Le développeur valide les résultats et autorise la suite. Ne pas rouvrir sans motif une décision close ; un défaut nouveau justifie un périmètre ciblé. Préserver l'historique lors des merges et distinguer version technique et aptitude à la production.

Placer chaque information à sa source : README pour orientation, AGENTS.md pour règles communes, ce fichier pour supervision, skills pour méthodes spécialisées, ADR et spécifications pour décisions, feuille de route pour dépendances et seuils, pilotage pour état courant, rapports pour preuves. Conserver les raisons des choix et enseignements historiques utiles, pas les chronologies redondantes. Ne pas inscrire ici des SHA, versions d'outils, paramètres cryptographiques ou états temporaires. Actualiser ces instructions avec validation du développeur lorsqu'une règle durable change.

**Conservation raisonnée.** Ne pas demander la conservation d'un ancien banc, rapport, artefact ou mécanisme sans justifier son utilité. Distinguer les preuves indispensables et non reproductibles des résultats reproductibles, des traces historiques et des expérimentations obsolètes. Privilégier l'historique Git pour les anciennes sources. Maintenir un dépôt actif lisible, utile et débarrassé des complexités héritées, tout en préservant les décisions et limites encore applicables.
