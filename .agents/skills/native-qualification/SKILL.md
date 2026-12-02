---
name: native-qualification
description: Concevoir ou exécuter une qualification native Expo/React Native sur Android ou iOS, notamment HTTPS, Hermes, mémoire, énergie, SQLCipher, SecureStore, Argon2id, builds et cycles de vie. Ne pas activer pour du TypeScript pur ou une UI sans propriété native à démontrer.
---

# Qualification native — procédure spécialisée

Produire une preuve d'exécution sur une plateforme identifiée. Mutualiser les scénarios et oracles Android/iOS qui caractérisent la même propriété. Vérifier les autorisations dans [AGENTS.md](../../../AGENTS.md) et les limites en vigueur dans le [pilotage](../../../docs/development/current-milestone.md). [Contrat de transport](../../../docs/architecture/decisions/004-bounded-mobile-api-responses.md) · [Prérequis de qualification mobile](../../../docs/development/mobile-qualification-prerequisites.md)

## 1. Définir la cible, la provenance et l'hypothèse

1. Relever la configuration effectivement exécutée : plateforme/OS, appareil ou émulateur, architecture, version du binaire installé, moteur JS, Debug/Release, profil, modules natifs, PID si pertinent. Identifier la provenance et les empreintes des artefacts nécessaires. Un fichier modifié ou un export Metro ne prouve pas quel binaire tourne.
2. Formuler l'observation à expliquer et une hypothèse alternative plausible. Choisir le contrôle discriminant le moins coûteux et le moins intrusif. Définir succès, échec et résultat non concluant avant l'essai.
3. Distinguer source, export JS, build, installation et exécution. Déterminer si une reconstruction native est réellement nécessaire ; respecter les autorisations de build et les protections d'environnement. Réutiliser les preuves historiques uniquement dans leur périmètre.
4. Identifier les ressources détenues par la campagne : répertoire, ports, services, CA, émulateur, base et données synthétiques. Ne pas perturber le développement existant. Préserver les origines fixes imposées aux binaires et au superviseur ; utiliser des ports dynamiques pour les fixtures indépendantes lorsque compatibles. Nettoyer uniquement les ressources de la campagne, y compris sur échec ou annulation.

## 2. Adapter les vérifications au sujet

### Transport de secrets et HTTPS

- Tester TLS et validation des noms/certificats, dont CA inconnue et SAN incorrect ; aucune confiance universelle ni contournement de validation.
- Pour les redirections pertinentes (statut, méthode et origine), confirmer côté destination qu'aucune requête interdite n'a été suivie. Un refus client ne suffit pas. Vérifier cookies, identifiants ambiants et transmission d'en-têtes factices entre hôtes.
- Préserver les politiques retenues de taille, cadrage, encodage, connexion et reprises. Distinguer lecture de session explicitement autorisée à reprendre et mutation sensible à émission unique ; observer les requêtes réellement émises, les réponses perdues et l'anti-rejeu. Ne pas introduire de retry générique.
- Mesurer les octets décompressés et buffers natifs/JS, y compris producteur plus rapide que consommateur ; une limite après mise en mémoire n'est pas une borne de transport.
- Vérifier échéance, annulation effective côté réseau, fermeture prématurée, réponse tronquée, erreurs assainies, réutilisation de connexion et comportement en arrière-plan selon le périmètre. Comparer les scénarios communs OkHttp/URLSession sans exiger une implémentation identique.
- Vérifier l'absence de CA ou exceptions Debug dans les artefacts Release lorsque concerné ; contrôler manifeste, binaire et provenance, pas seulement configuration source. Le certificate pinning n'est pas une obligation par défaut ; si retenu, vérifier son application et sa rotation.
- Ne pas utiliser de vrais secrets sur une origine non qualifiée. Respecter les verrous de plateforme actuels.

### Mémoire, Hermes, performances et énergie

- Séparer allocations JS/natives, copies de réponse, mémoire des KDF et coût de l'instrumentation. Relever tailles, volumes, PID et points de mesure reproductibles.
- Confronter références accessibles, collecte différée, cache/rétention native et fuite durable. Distinguer objets accessibles, mémoire réservée, PSS et RSS. Une survie après GC ou une RSS stable ne prouve ni fuite ni absence de fuite.
- Examiner calculs, réveils, connexions, minuteurs, polling, accès disque et durée de vie des ressources. Mesurer les opérations réelles plutôt que déduire leur coût des temps Vitest ou du nombre de modules Metro.
- Pour un benchmark, définir appareil, variante, scénario, répétitions et conditions identiques. Une observation sur émulateur Debug ne permet pas de conclure sur l'énergie, la mémoire maximale ou la fluidité en Release sur téléphone physique.
- Préférer un contrôle discriminant à des répétitions identiques. Ne pas supprimer un contrôle de sécurité, un digest, une copie de protection ou une relecture durable pour un gain supposé. Préserver l'efficacité des piles natives et le chargement différé sans multiplier les surcouches.

### Stockage sécurisé, crypto native et cycle de vie

- Tester refus de clé erronée, isolation des stores, absence vérifiée versus état partiel/lecture impossible, persistance après arrêt forcé, réouverture et reprise sans provisionnement de remplacement. Distinguer verrouillage logique et destruction physique.
- Pour SQLCipher, SecureStore et Argon2id, vérifier le backend/configuration réellement intégrés au binaire et le comportement exécuté. Ne pas extrapoler d'une API JS ou d'un vecteur Node.
- Vérifier selon le risque propriétaire de l'opération, exclusion des calculs concurrents, durée de vie des handles et buffers, fermeture incertaine et libération après arrêt réel. L'exclusion entre deux fournisseurs ne vaut que pour la portée du coordinateur effectivement partagé.
- Étendre au cycle de vie pertinent : arrière-plan, arrêt forcé, déconnexion/reconnexion, réinstallation ou restauration système sur cible jetable contrôlée. Distinguer effacement visuel d'un champ, nettoyage des buffers détenus et effacement de toutes les copies en mémoire, qui n'est pas prouvé par le rendu.
- Vérifier les propriétés pertinentes de Keychain/Keystore et du système de fichiers pour la plateforme exécutée.

## 3. Décision d'essai et portée de la conclusion

- Arrêter la campagne lorsqu'elle répond à la question, lorsque les répétitions ne discriminent plus ou si l'isolation n'est pas assurée. Proposer le contrôle minimal supplémentaire pour lever l'incertitude.
- Formuler scénario × plateforme × appareil × mode de build × version, avec exclusions explicites. Android émulateur Debug ne qualifie ni iOS, ni appareil physique, ni Release, ni production. Un préflight de sources ou un oracle simulé ne constitue pas un runtime exécuté.
- Associer `crypto-engineering` seulement si la justesse du protocole doit aussi être démontrée ; ne pas dupliquer son audit.
- Conserver un rapport reproductible : provenance du binaire/bundle, plateforme/appareil/OS, préconditions, procédure, observations, résultat et limites. Distinguer un échec observé, un résultat non concluant et un scénario non exécuté. Conserver les résultats initiaux en cas de nouvelle tentative. Employer uniquement des données et preuves assainies.
- Identifier ce qui justifie réellement la conservation d'un artefact et sa méthode de reproduction. Ne pas conserver indéfiniment caches et builds reproductibles. Ne supprimer aucune preuve nécessaire ou donnée non reproductible sans décision.
