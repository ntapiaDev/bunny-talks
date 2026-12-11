# Index de conservation et restauration

Cet index décrit les archives historiques déjà constituées. La [politique de reproductibilité en vigueur](local-development.md#reproduire-une-preuve) définit les éléments à conserver pour les prochaines qualifications.

## Matrice iOS crypto-synthetic de J2

La matrice complète, ses scripts et ses rapports sont consultables à la révision publiée `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`. Le profil HIBP ciblé reste dans la recette Apple. [Arbitrage HIBP](j2-crypto-foundations.md#dixième-passage-codemagic-et-arbitrage-hibp-final) · [Recette](native-https-foundation.md#requalification-hibp-ciblée)

## Bancs Android retirés en I3

Les recettes I2 et I3 retirées sont datées par leurs révisions amendées. Les preuves Android antérieures au retrait se relisent à la clôture J2 `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`, parent de la révision E4 acceptée. Sous `docs/development/`, les rapports `android-vault-qualification.md` et `android-crypto-initialization-3b.md` y ont les mêmes octets qu’en I3. Dans `android-crypto-isolation-b1.md`, seule la destination d’un renvoi documentaire a changé entre J2 et I2. [Preuve D5](android-https-idle-qualification.md) · [Scénario Initialization](mobile-qualification-prerequisites.md#conduite-des-observations-en-e)

## Documents crypto retirés de l'arbre actif

La revue indépendante a confirmé que les quatre fichiers ci-dessous correspondent exactement aux objets de la révision restaurée `ba2c8d44f35e2eb46138e176e421345878f0990c`. Après transfert des exigences et résultats encore utiles vers [l'architecture de récupération active](../security/recovery-vault-architecture.md) et les rapports ciblés, aucun consommateur documentaire ou technique actif ne justifie leur copie dans l'arbre courant. Pour les retrouver, restaurer la révision indiquée dans une copie isolée, extraire le chemin, puis vérifier le SHA-256 avant usage. Les empreintes consignées ici ont été calculées sur les fichiers retirés locaux avant suppression.

| Chemin historique                                         | SHA-256                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------ |
| `docs/security/recovery-vault-specification.md`           | `5b2a22d4ef842c09c7704328a341ee002b48c57654ce1e5e6fa148b6f0f354bd` |
| `docs/security/recovery-vault-technical-prerequisites.md` | `e369bba802bcac11623856da5d6f0caef3e9f4db8b0557e74505a8403757903a` |
| `docs/security/recovery-vault-component-evaluation.md`    | `6edf97267744cda465e817a1ffdc311bd1cc3c100fdc38ecf51a78a351d73c43` |
| `docs/security/recovery-vault-interop-evaluation.md`      | `f30ca6d1f029874d625982c373cfb0edcac11a3201ab60f8e26d751fdf993a99` |

Le format direct V1 conserve sa référence historique. Les décisions actives relatives à OpenE2EE figurent dans l’ADR-003. [Format direct V1](../security/recovery-vault-direct-v1.md) · [ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md)

## État et emplacement

Le développeur a confirmé la restauration du bundle `bunny-talks-https-history.bundle` sur les 32 révisions de `git-revisions.txt` et une sauvegarde indépendante hors WSL. La copie sous `~/.local/share/bunny-talks/archives/https/` conserve le bundle et les trois ZIP d’origine `14717914245.zip`, `14722656618.zip` et `14723035221.zip`. Les empreintes vérifiées figurent dans `SHA256SUMS` et `bunny-talks-https-history.bundle.sha256`. Les captures brutes de mémoire restent dans leur emplacement historique privé.

Les copies assainies des témoins Apple et Android retirés sont récupérables à la révision documentaire vérifiée `ba2c8d44f35e2eb46138e176e421345878f0990c` dans le bundle. Les rapports J1/J2 et leurs anciennes procédures restent à la clôture publiée `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`. Les deux rapports Argon2id iOS retenus gardent les verdicts de référence et les empreintes des préimages du mode approfondi. [Restauration et preuves](native-argon2-qualification.md)
