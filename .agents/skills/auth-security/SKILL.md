---
name: auth-security
description: Concevoir, implémenter ou auditer les transitions d'authentification et d'autorisation de Bunny Talks (inscription, mots de passe, sessions, réauthentification, appareils, récupération de compte). Ne pas activer pour une route métier ordinaire ou la seule cryptographie E2EE.
---

# Auth security — procédure ciblée

Identifier qui peut effectuer une transition de compte, dans quel état, avec quelle preuve et quel effet durable. Les règles générales relèvent d'[AGENTS.md](../../../AGENTS.md).

## 1. Fixer les acteurs et les autorités

1. Définir la demande, l'acteur (anonyme, compte authentifié, appareil en attente/autorisé/révoqué, administrateur), les états initiaux et le résultat attendu.
2. Séparer explicitement possession d'une session, identité du compte, preuve de réauthentification, autorisation individuelle de l'appareil, confiance E2EE et droit à l'opération. Aucun élément n'implique automatiquement les autres.
3. Identifier portée, durée de vie, consommation et source de vérité de chaque preuve. Une adresse e-mail vérifiée ne suffit pas à autoriser un appareil E2EE ou à ouvrir le coffre.
4. Tracer les frontières : requête HTTP, guard/contrôleur, service applicatif, transaction, base, e-mail, stockage mobile de session. Identifier le propriétaire de chaque état et la capacité minimale exposée au consommateur.

## 2. Construire la transition sûre

- **Refus par défaut** : validation stricte, autorisation à chaque opération sensible, séparation compte/appareil, aucun accès privilégié via un simple identifiant fourni par le client.
- **Sessions** : création, expiration, invalidation, fixation, réutilisation d'un jeton révoqué et portée de la déconnexion ; ne pas déduire une révocation globale d'une révocation locale. Vérifier rotation/renouvellement selon le mécanisme réellement retenu, sans les introduire par principe. Sur mobile, préserver la liaison entre session, compte, appareil, origine et opération ; ne pas exposer le Bearer à l'écran.
- **Identifiants et preuves temporaires** : vérifier le KDF retenu, l'aléa, le stockage des vérificateurs et jetons, leur liaison au compte et à l'opération, l'expiration, la consommation atomique et le refus du rejeu. Ne pas assimiler authentification Argon2id serveur et ouverture cryptographique locale.
- **Sessions web, si applicables** : avec des cookies, vérifier Secure, HttpOnly, SameSite et les protections CSRF adaptées ; ne pas imposer cette architecture au mobile.
- **Inscription et récupération** : distinguer intention, preuve e-mail, changement d'identifiants, création de session et autorisation d'appareil. Conserver le mot de passe utilisateur unique et la clé de récupération indépendante. Distinguer réinitialisation de compte par e-mail et récupération E2EE ; un reset e-mail seul ne doit pas permettre le déchiffrement de l'ancien historique. Expliciter les cas où aucun moyen de récupération cryptographique ne reste disponible, sans recréer silencieusement une identité.
- **Actions sensibles** : réauthentification suffisamment récente, liée à l'opération, au compte/appareil et à l'état ou révision concernés. Refuser les preuves périmées, substituées ou destinées à une autre action.
- **Appareils** : distinguer détecté, en attente, autorisé et révoqué ; empêcher qu'une simple connexion ou publication élève les droits. Respecter les décisions V1 concernant ajout, limite d'appareils, changement de mot de passe et révocation ; vérifier les sources actuelles avant d'implémenter.
- **Premier appareil** : appliquer les preuves propres à l'amorçage initial et réserver l'autorisation individuelle par e-mail au parcours d'ajout d'un appareil. L'amorçage s'appuie sur l'e-mail déjà vérifié à l'inscription, une session valide et la revérification du mot de passe. [Contrat d'amorçage](../../../docs/development/http-initial-device-bootstrap.md#éligibilité-et-association-persistée) · [Identité durable et appareils de confiance](../../../docs/architecture/decisions/002-shared-identity.md)
- **Concurrence et fiabilité** : requêtes simultanées, expiration ou révocation pendant l'opération, reçus, idempotence, réponse perdue et issue inconnue. Préserver la transaction atomique compte/appareil/coffre lorsque nécessaire, le lien à la session originale, les révisions et le digest. Ne pas relancer implicitement une mutation ambiguë ni déduire un rollback d'une erreur de transport.
- **Anti-abus et confidentialité** : limites de tentative et de ressources, résistance à l'énumération, erreurs assainies et absence de fuite des jetons, preuves et mots de passe. Un rate limit ne prouve pas l'autorisation. Préserver les classifications publiques en cas de refactoring ; distinguer refus certain et résultat incertain.
- **Auditabilité proportionnée** : déterminer si la transition sensible requiert un événement d'audit durable et quelles informations minimales identifient acteur, compte, action et résultat. Distinguer trace de sécurité et log technique, sans exposer de secrets ni créer une infrastructure hors périmètre.

## 3. Produire des preuves adaptées

Choisir les cas discriminants selon les transitions concernées :

- Nominal : acteur/preuve valides, état durable et réponse attendus.
- Refus : anonyme, autre compte/appareil, preuve expirée, incorrecte, réutilisée ou révoquée ; aucun effet privilégié ni fuite.
- Concurrence : double requête, course avec révocation ou modification de révision, unicité et absence de demi-transition durable.
- Issue incertaine : timeout/coupure après possible commit, réponse perdue, reçu exact et rejeu explicite ; ne pas présumer un rollback.
- Persistance : reprise après recréation du service, connexion ou processus lorsque recherchée ; distinguer absence vérifiée, état partiel et lecture impossible.

Adapter le niveau de preuve : règle pure, HTTP/guard, transaction PostgreSQL réelle ou intégration mobile. Un mock ne démontre ni les contraintes SQL ni l'atomicité. Utiliser une cible jetable identifiée pour les mutations d'intégration et préserver les sélections de suites. Ne pas répéter des campagnes natives pour un changement indépendant.

## 4. Frontières avec les autres skills

Associer `crypto-engineering` si la mission touche l'identité, les clés, la confiance E2EE des appareils ou le coffre. Autorisation serveur et confiance cryptographique sont distinctes : une permission ne prouve pas une transition E2EE sûre et la possession de clés ne confère pas une permission serveur.

Associer `native-qualification` seulement si une propriété du transport, du stockage de session ou de la plateforme doit être démontrée. Associer `architecture-boundaries` seulement pour une décision de frontière significative.

## 5. Critère de fin spécialisé

Répondre : qui peut agir, sur quelle preuve, à quel moment, avec quel effet durable, et quel refus est démontré ? Identifier les limites et opérations encore indéterminées, les états réutilisables et les blocages applicables. Ne pas présenter un guard, un mock, une réponse HTTP ou une autorisation serveur comme une preuve de récupération ou de confiance E2EE.
