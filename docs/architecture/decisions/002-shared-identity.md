# ADR-002 — Identité durable et appareils de confiance

**Statut :** décision produit acceptée ; conception cryptographique à valider.

## Contexte

Le compte doit survivre à la perte d'appareils et permettre leur révocation individuelle.

## Décision

Les appareils de confiance partagent une identité cryptographique durable. Les identifiants d'enregistrement, préclés, sessions et clés locales de stockage sont propres aux appareils lorsque le protocole l'exige. Une archive indépendante du transport est à étudier pour l'historique. Après authentification et autorisation individuelle par e-mail, un nouvel appareil accède au coffre et le déverrouille avec le mot de passe, sans ancien appareil. La clé de récupération indépendante permet notamment de retrouver le coffre après réinitialisation du mot de passe ; le transfert par QR code est facultatif et reporté.

La possession de l'identité cryptographique commune ne suffit pas à autoriser un appareil. L'autorisation et la révocation individuelles doivent être garanties indépendamment ; leur mécanisme reste à concevoir et à valider.

**Actualisation J1-A, 5 décembre 2026.** Le changement ordinaire conserve sessions et appareils autorisés. Le reset du compte invalide les sessions et preuves temporaires et conserve la confiance des appareils, leurs clés locales et le coffre. Un ancien mot de passe retrouvé reste un moyen d’ouverture locale avec les autorisations requises. En perte totale explicite, l’activation sécurisée du nouvel appareil et la récupération réussie précèdent la révocation des anciens. La preuve d’installation J1 n’établit pas la possession de l’identité durable ou la certification d’appareil. Les modalités cryptographiques et les parcours complets restent à qualifier. [Contrat J1](../../security/authentication-j1.md#4-changement-ordinaire-reset-et-rétablissement-du-coffre) · [Cycle des appareils](../../development/j1-foundations.md#2-sessions-et-appareils)

**Modèle de confiance V1 accepté en J2.** La récupération reste possible sans ancien appareil ni infrastructure externe de transparence. Les appareils existants conservent leurs références authentifiées pour détecter les substitutions et régressions observables. Après perte totale, un serveur actif qui contrôle tous les témoins peut servir une ancienne publication authentique sans détection garantie. L’acceptation porte sur cette limite de fraîcheur. L’authenticité de l’identité, l’autorisation individuelle et la protection des contenus restent exigées. [Arbitrages J2](../../development/j2-crypto-foundations.md#critères-dacceptation-de-j2-b-et-preuves)

- **Attaquant externe.** Les contrôles de session et d’installation, la liaison à la tentative et la consommation unique doivent empêcher l’usurpation et le rejeu sous les hypothèses du service légitime. L’ouverture authentifiée du coffre vérifie séparément le contexte et la publication.
- **Fuite passive de base.** Le coffre et ses enveloppes restent chiffrés. Une copie passive permet des essais hors ligne sur les secrets devinables. Le niveau de protection dépend du moyen d’ouverture, de la dérivation et de la confidentialité des clés. [Risques J1](../../security/authentication-j1.md#6-risques-transition-et-preuves)
- **Serveur actif.** Le serveur contrôle les autorisations qu’il émet, les e-mails et les références qu’il sert. L’ouverture authentifiée et les témoins détenus par les appareils bornent ses substitutions selon les secrets et références effectivement disponibles. Un appareil révoqué peut avoir conservé la clé commune. Une preuve fondée sur cette clé n’établit donc pas l’autorisation individuelle.

Une empreinte de l’identité emportée dans un futur document de récupération permettrait de comparer les clés restaurées à une référence conservée hors serveur. Elle n’indiquerait ni la dernière publication du coffre ni la liste des appareils légitimes. Sa valeur dépend de l’authenticité du document conservé et de sa relation avec d’éventuelles rotations d’identité. Le format, le parcours et l’usage d’une clé de signature à cette fin restent à décider.

## Alternatives

Une identité durable indépendante par appareil nécessiterait un autre modèle de continuité de compte ; faire dépendre la récupération de l'historique des seules sessions copiées la rendrait dépendante d'états de transport temporaires.

## Conséquences

Le transfert, la révocation et la récupération exigent une conception et des tests dédiés. La compromission d'une identité partagée augmente le risque pour tous les appareils ; la délégation et la certification restent ouvertes.

**Actualisation du 13 novembre 2026 :** la révocation serveur ne retire pas une copie de clé privée et ne suffit pas à empêcher toute usurpation. En cas de compromission de l'identité commune, une rotation exceptionnelle et une nouvelle vérification de confiance par les correspondants peuvent être nécessaires. Les parcours opérationnels, l'exclusion des futures distributions et les garanties contre un serveur actif restent à valider. Voir [l'audit de transition](../../audits/README.md#revues-archivées).
