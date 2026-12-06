# ADR-002 — Identité durable et appareils de confiance

**Statut :** décision produit acceptée ; conception cryptographique à valider.

## Contexte

Le compte doit survivre à la perte d'appareils et permettre leur révocation individuelle.

## Décision

Les appareils de confiance partagent une identité cryptographique durable. Les identifiants d'enregistrement, préclés, sessions et clés locales de stockage sont propres aux appareils lorsque le protocole l'exige. Une archive indépendante du transport est à étudier pour l'historique. Après authentification et autorisation individuelle par e-mail, un nouvel appareil accède au coffre et le déverrouille avec le mot de passe, sans ancien appareil. La clé de récupération indépendante permet notamment de retrouver le coffre après réinitialisation du mot de passe ; le transfert par QR code est facultatif et reporté.

La possession de l'identité cryptographique commune ne suffit pas à autoriser un appareil. L'autorisation et la révocation individuelles doivent être garanties indépendamment ; leur mécanisme reste à concevoir et à valider.

**Actualisation J1-A, 5 décembre 2026.** Le changement ordinaire conserve sessions et appareils autorisés. Le reset du compte invalide les sessions et preuves temporaires et conserve la confiance des appareils, leurs clés locales et le coffre. Un ancien mot de passe retrouvé reste un moyen d’ouverture locale avec les autorisations requises. En perte totale explicite, l’activation sécurisée du nouvel appareil et la récupération réussie précèdent la révocation des anciens. La preuve d’installation J1 n’établit pas la possession de l’identité durable ou la certification d’appareil. Les modalités cryptographiques et les parcours complets restent à qualifier. [Contrat J1](../../security/authentication-j1.md#4-changement-ordinaire-reset-et-rétablissement-du-coffre) · [Cycle des appareils](../../development/j1-foundations.md#2-sessions-et-appareils)

## Alternatives

Une identité durable indépendante par appareil nécessiterait un autre modèle de continuité de compte ; faire dépendre la récupération de l'historique des seules sessions copiées la rendrait dépendante d'états de transport temporaires.

## Conséquences

Le transfert, la révocation et la récupération exigent une conception et des tests dédiés. La compromission d'une identité partagée augmente le risque pour tous les appareils ; la délégation et la certification restent ouvertes.

**Actualisation du 13 novembre 2026 :** la révocation serveur ne retire pas une copie de clé privée et ne suffit pas à empêcher toute usurpation. En cas de compromission de l'identité commune, une rotation exceptionnelle et une nouvelle vérification de confiance par les correspondants peuvent être nécessaires. Les parcours opérationnels, l'exclusion des futures distributions et les garanties contre un serveur actif restent à valider. Voir [l'audit de transition](../../audits/e2ee-transition-audit.md).
