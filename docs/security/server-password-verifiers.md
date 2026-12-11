# Vérificateurs de mot de passe serveur

## Credential J1-F.2

Le schéma V1 stocke le PHC, la révision et `verifierUpdatedAt` dans `PasswordCredential`. La colonne transitoire `scheme` a été supprimée lors de la finalisation V1. Le message Argon2id est constitué des 32 octets décodés du secret client. Le serveur date le remplacement effectif du PHC, garde une date historique inconnue à `NULL` et conserve la date lors d’un rejeu, d’un PHC inchangé ou d’un rollback. [Schéma](../../apps/api/prisma/schema.prisma) · [Migration V1](../../apps/api/prisma/migrations/20261209030000_finalize_j1_v1/migration.sql) · [Contrat du credential](authentication-j1.md#persistance-serveur-et-révisions)

## Fournisseur et profil

`node:crypto.argon2` asynchrone nécessite Node 24.7 ou plus selon le manifeste. Le profil serveur unique est Argon2id v19, 19 456 Kio, deux passes et une voie, sel indépendant de 16 octets et résultat de 32 octets. L’encodage PHC canonique `$argon2id$v=19$m=19456,t=2,p=1$<sel>$<hash>` impose du Base64 sans padding. Le parseur refuse les variantes et paramètres hors profil avant allocation. L’évolution vers un autre profil exige ses bornes et la preuve de renouvellement. [Module et contrats](../../apps/api/src/auth/password-verifier.ts) · [Admission et concurrence](../development/j1-c-availability.md#argon2id-serveur)

Le vérificateur reste indépendant du profil du coffre. La comparaison et l’effacement au mieux des copies détenues ne garantissent pas l’effacement des chaînes JS ou des copies natives. L’exclusion locale se combine avec les baux PostgreSQL. [Authentification](authentication-j1.md) · [Modèle de menaces](threat-model.md)

Le fournisseur intégré à Node évite une dépendance native supplémentaire. Il produit les octets du condensat. L’application prend en charge le traitement PHC, borné à 128 caractères en lecture, et vérifie la forme canonique avant la dérivation. La mesure ci-dessous porte sur la dérivation et ne chiffre pas séparément ce traitement. Réexaminer le fournisseur si le runtime cible ne fournit plus cette API ou si une mesure sur la cible révèle une limite du fournisseur. Un changement doit préserver la lecture des PHC existants, les vecteurs et les garanties d’admission. [Implémentation](../../apps/api/src/auth/password-verifier.ts) · [Mesures de concurrence](../development/j1-c-availability.md#argon2id-serveur)

## Mesure locale indicative

Node 24.22.2 et OpenSSL 3.5.9 ont exécuté 12 dérivations séquentielles de 28,0 à 51,9 ms. RSS maximal observé 186 128 Kio, témoin Node 45 748 Kio. Les relevés incluent l’allocateur et la rétention. Charge, concurrence, RSS et débit de la cible déployée restent à qualifier.
