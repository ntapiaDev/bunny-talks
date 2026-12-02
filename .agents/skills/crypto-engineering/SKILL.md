---
name: crypto-engineering
description: Auditer, concevoir, implémenter ou qualifier le chiffrement E2EE, OpenE2EE, l'identité cryptographique, les appareils, le relais, le coffre, le stockage ou la récupération de Bunny Talks. Ne pas activer pour un changement HTTP, Prisma ou UI sans impact cryptographique.
---

# Crypto engineering — procédure spécialisée

Choisir la voie principale selon la mission. Les règles générales et l'aiguillage documentaire relèvent d'[AGENTS.md](../../../AGENTS.md). Consulter l'ADR, la spécification et le volet du [modèle de menaces](../../../docs/security/threat-model.md) applicables à la propriété étudiée.

## 1. Définir la propriété à établir

- Exprimer l'invariant vérifiable : acteur autorisé/interdit, état initial, opération, résultat attendu, comportement en cas d'échec.
- Identifier les frontières de confiance traversées : appareil, SDK, store, serveur, relais, coffre. Distinguer identité cryptographique, authentification de compte, autorisation serveur et possession de clés.
- Préciser s'il s'agit d'une étude d'API, d'une implémentation ou d'une qualification de sécurité. Identifier les garanties acquises et les limites à préserver.

## 2A. Évaluer le SDK ou une dépendance cryptographique

1. Relever la version effectivement installée/épinglée, les entrées par plateforme, déclarations TypeScript et API publiques de cette version. Examiner les comportements déterminants dans son code et les sources primaires correspondantes ; ne pas se fier à une documentation d'une autre version.
2. Examiner les API critiques : préconditions, postconditions, erreurs, identité commune, états propres aux appareils, import dans un store vide, restauration sans ancien appareil, persistance, fanout, révocation et reprise selon le besoin. Distinguer contrat documenté, inspection et preuve exécutée.
3. Si pertinent, examiner changements d'API/formats, compatibilité, maintenance, provenance, licence du tarball exact, audits et avis de sécurité. Ne pas assimiler une API ressemblante à une compatibilité Signal. Une version récente n'est pas automatiquement préférable ; ne pas migrer sans décision et qualification proportionnée.
4. Pour une capacité absente ou ambiguë, proposer un test falsifiable ou une adaptation isolée. Ne pas faire d'un détail privé instable un contrat de production sans justification explicite.
5. Préserver `crypto-core`, les DTO et les formats communs indépendants du SDK. Identifier les couplages directs et indirects, les types exposés, le format des identités, sessions, métadonnées et conventions de stockage. Masquer un import ne rend pas les données portables. Réutiliser les primitives/encodeurs éprouvés avec preuves de compatibilité octet par octet ; aucun algorithme maison.
6. Pour un choix SDK, restituer capacité attendue, API/version, preuve, limites et verdict : utilisable dans ce périmètre, adaptation nécessaire, non utilisable ou indéterminé. Comparer les coûts d'adaptation et de remplacement du fournisseur. [Évaluation OpenE2EE](../../../docs/architecture/decisions/003-open-e2ee-evaluation.md)

## 2B. Implémenter un comportement E2EE

1. Décrire le cycle de vie : création, import, déverrouillage, utilisation, persistance, rotation, révocation, récupération ou destruction logique. Préciser le propriétaire des capacités et ressources, et le périmètre de concurrence.
2. Définir les invariants de transition, notamment réponse perdue, rejeu, concurrence, fermeture incertaine ou commit partiel. Préserver le lien entre session, compte, appareil, tentative, publication et reçu ; ne pas remplacer une capacité détenue par une valeur client non fiable.
3. Vérifier import/export, formats canoniques et sérialisation : identité de compte commune versus état d'enregistrement et sessions propres aux appareils ; public versus secret ; contenu chiffré versus métadonnées. Préserver les anciens formats ou prévoir une migration explicitement validée. Ne pas supprimer un historique pour résoudre un problème de compatibilité.
4. Pour le coffre, distinguer enveloppes mot de passe et clé de récupération, révisions, intégrité du manifeste, réenveloppement et restauration. La preuve d'une voie ne prouve pas l'autre. Contrôler paramètres, contexte, longueurs et entrées avant opérations coûteuses. Employer l'aléa cryptographique explicite et les primitives/paramètres retenus dans les spécifications en vigueur.
5. Pour le stockage, distinguer absence vérifiée, état partiel et lecture impossible. Une ouverture existante ne doit pas provisionner une identité/clé de remplacement. Garder la propriété des opérations, le filtrage explicite des méthodes sensibles du SDK, la durabilité du journal et les contrôles de substitution. Une relecture sous verrou/CAS ou un digest peut être indispensable malgré son coût.
6. Pour le relais cible indépendant du SDK client, examiner la frontière de son adaptateur et distinguer autorisation de dépôt, stockage durable, déduplication, retrait/acquittement, résultat de fanout et déchiffrement effectif. Examiner l'autorisation par appareil, la révocation, le hors ligne, l'anti-rejeu et la rétention. Qualifier la livraison et la persistance du relais réel lorsque ces propriétés sont en jeu.
7. Évaluer les coûts : KDF, mémoire, copies, allocations, accès au store, réseau et chargements. Préserver les garde-fous et les copies nécessaires à la stabilité des octets ou à leur nettoyage. Ne pas mettre en cache des secrets ni supprimer une vérification nécessaire pour accélérer une opération. Vérifier la portée réelle de tout coordinateur KDF partagé et la libération de la place après l'arrêt effectif, pas simplement après annulation logique.

## 2C. Qualifier une propriété de sécurité

Construire une mini-matrice scénario → invariant → observation → preuve → limite, ciblée sur la propriété étudiée.

- Identité : substitution, épingle obsolète, import conditionnel dans un store vide, isolation des appareils, concurrence entre écrivains et reprise.
- Multi-appareils : distribution partielle, appareil hors ligne, renvoi tardif après révocation, ancien paquet reçu, autorisation individuelle, rejeu. Ne pas promettre l'effacement des données déjà déchiffrées.
- Coffre : mauvais mot de passe ou clé de secours, perte totale, rotation et réenveloppement, blob modifié/tronqué, manifeste falsifié, ancienne version rejouée, échec intermédiaire. Ne pas assimiler une réinitialisation e-mail à un déverrouillage.
- Stockage et historique : mauvaises clés, absence ambiguë, états partiels, interruption réelle, réouverture, substitution avant confirmation durable, migration de formats/sessions et accès limité aux appareils autorisés.
- Coût et concurrence : compteurs de KDF, ouvertures/fermetures, requêtes, ressources détenues et refus de concurrence si pertinents. Distinguer compteurs observés et estimation de batterie ; ne pas généraliser à partir d'une seule mesure.

Préserver les vrais stores et processus lorsque leur comportement fait partie de la preuve. Les vecteurs indépendants et les comparaisons octet par octet sont utiles pour les contrats persistants. Un succès nominal ne démontre pas le refus d'un adversaire. Un succès Node ne qualifie pas Hermes ou les stores natifs : associer `native-qualification` seulement lorsqu'une propriété de plateforme doit être prouvée.

## 3. Critère de fin spécialisé

Conclure pour chaque invariant : démontré dans le périmètre testé, réfuté, indéterminé ou non testé. Associer la preuve à sa version, environnement, préconditions et observations effectives. Identifier la mesure manquante pour lever une incertitude importante. Maintenir les blocages de production et limites de qualification du pilotage tant qu'une décision et des preuves adaptées ne les lèvent pas.
