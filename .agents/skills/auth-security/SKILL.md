---
name: auth-security
description: Concevoir, implémenter ou auditer l'inscription, l'authentification, les sessions, la réauthentification, les autorisations, les appareils et la récupération de compte de Bunny Talks. Ne pas charger pour une route sans impact sur ces garanties.
---

# Authentification et autorisations

Appliquer [AGENTS.md](../../../AGENTS.md). Consulter le [contrat d'authentification](../../../docs/security/authentication-j1.md), le [modèle de menaces](../../../docs/security/threat-model.md) et, via l'[index](../../../docs/README.md), les contrats HTTP et de persistance concernés.

## Concevoir la transition

- Identifier acteur, compte, appareil, session, opération, état initial et effet durable. Définir l'autorité, la portée, l'expiration et la consommation de chaque preuve. Refuser par défaut ; un identifiant client n'est pas une autorisation.
- Distinguer e-mail vérifié, session valide, réauthentification, autorisation individuelle et confiance cryptographique. Respecter les décisions produit sur sessions, révocations et appareils ; ne pas introduire rotation ou déconnexion forcée par principe. Premier appareil : appliquer le contrat d'amorçage, distinct de l'ajout d'appareil. Un reset e-mail seul ne donne pas accès au coffre.
- Vérifier le contrat KDF, les vérificateurs, aléa, liaisons et révisions. Ne pas exposer les jetons ou le Bearer à la présentation. Respecter l'origine de session et la portée de l'opération. Refuser substitutions, preuves périmées, rejouées ou déjà consommées.
- Préserver atomicité, CAS/verrous, reçus, expiration ou révocation en cours d'opération et reprise après réponse perdue. Une erreur réseau ne démontre pas un rollback. Ne pas réémettre implicitement une mutation incertaine.
- Préserver anti-énumération, limites d'admission et de ressources, erreurs publiques et confidentialité. Réutiliser Zod, contraintes et transactions PostgreSQL lorsque leurs garanties suffisent ; distinguer validation HTTP et appel direct. Ne pas ajouter de couche de sécurité sans menace distincte. Événement d'audit uniquement si la transition le justifie.

## Choisir la preuve

Selon les risques, vérifier nominal, refus sans effet privilégié, concurrence et unicité durable, expiration/révocation, reprise et reçu exact. Vérifier les effets persistants et le code d'erreur attendu, pas seulement la présence d'un rejet. Pour une assertion d'absence de fuite ou de mutation, exiger un témoin positif lié au cas (événement corrélé, ligne attendue ou état initial établi). Une transaction ou contrainte réelle requiert une intégration PostgreSQL lorsqu'elle est la garantie étudiée. Pour le stockage mobile, absence vérifiée distincte d'un état incohérent ; associer `native-qualification` si une propriété native est en jeu.

Associer `crypto-engineering` si la mission touche l'identité ou le coffre. Conclure : qui peut agir, avec quelle preuve, dans quel état, avec quel effet et quel refus démontré ? Identifier les limites avant activation.
