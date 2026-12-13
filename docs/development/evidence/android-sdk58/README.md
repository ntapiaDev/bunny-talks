# J3-A.0 — Qualification différentielle Android Expo 58

Campagne locale du 14 décembre 2026 autorisée sur une instance jetable de l’AVD de qualification, avec données exclusivement synthétiques. Révision productrice commune `3eea4872f106a643518d4bd791bea830c816369b`. La comparaison directe avec la révision revue `93b4d1cd900412995dcca526479b12fd25d64a17` et les sources locales contrôlées confirme la compatibilité des entrées Android. Le patch ajouté concerne le podspec Apple. Le lockfile répercute son empreinte et les autres écarts de l’arbre publié concernent le pilote iOS et la documentation.

## Candidates et inspection

| Profil | ZIP SHA-256 | APK SHA-256 | Hermes SHA-256 |
| --- | --- | --- | --- |
| [Synthetic Release, artefact 16739549683](https://github.com/ntapiaDev/bunny-talks/actions/runs/49266118649) | `67d180d9e6c5d7bba1a7ec844bfb66b93d21c541595c5af6161e6569e2695f32` | `d6e454225599f20d9946cd84480ad1109544a8dd926b6b2750bc720e7913f759` | `ac3e6f16afbba7cf0dbe6b8943b7a11c9eddc470ba89bbd9a1e832ae98403289` |
| [Initialization HTTPS, artefact 16743740084](https://github.com/ntapiaDev/bunny-talks/actions/runs/49270180564) | `d6d6aeeb85057d9d1260333ab4228070dffad0a6dd81eb858373b57aa8ab02bd` | `9ccf33b48432a32cb25a0c643a3695e07f3c70b6cf194d5d1faf01386f0f32cb` | `5c612b95a7861e16d3c95d531624952a8f20a44eb7c90f3286614fe929e85743` |

Provenance, intégrité, signature et inspection des profils `PASS`. Les empreintes ZIP concordent avec les métadonnées des artefacts. Les empreintes APK et Hermes concordent avec les journaux producteurs. Les deux APK x86_64 ont une signature APK v2 valide et le même certificat du modèle Expo Android Debug, SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.

### Synthetic Release

La revue indépendante est favorable aux contrôles de provenance, d’intégrité, de signature et d’inspection statique. Le développeur rapporte avoir analysé le ZIP dans le dossier Téléchargements avec Windows Defender, après actualisation des signatures, sans détection de menace. L’APK extrait n’a pas fait l’objet d’une analyse ciblée attestée (`NOT_RUN`). L’alerte Firefox reste inexpliquée. Un faux positif lié à R8 reste une hypothèse non démontrée.

L’APK `fr.bunnytalks.mobile.cryptoqualification` est non débogable. Le manifeste exporte `MainActivity` et `ProfileInstallReceiver`, protégé par `android.permission.DUMP`. Les permissions déclarées proviennent du modèle Expo et des dépendances examinées, dont `SYSTEM_ALERT_WINDOW` dans le modèle. Les 21 bibliothèques sont des ELF x86_64. Les deux binaires Argon2 concordent octet pour octet avec l’AAR local d’Argon2Kt 1.6.0.

Les empreintes de `configuration.txt` et `mapping.txt` concordent avec le rapport producteur. La configuration fusionnée préserve les classes et membres visés par AndroidX `@Keep`. Le mapping conserve le nom de `com.lambdapioneer.argon2kt.ByteBufferTarget`. L’unique DEX contient ce descripteur et le champ d’instance `byteBuffer: java.nio.ByteBuffer`. La bibliothèque `libargon2jni.so` exporte les symboles JNI `nativeArgon2Hash` et `verifyJniByAddingOne`.

Installation et dérivation ordinaire `PASS` sur l’instance jetable `Bunny_Talks_Qualification_API_37`, `emulator-5554`, transport 1, API 37 x86_64. Les journaux du démarrage situent les images de données, cache et chiffrement dans la déclaration temporaire dédiée. Le contrôle avant installation relève le seul utilisateur 0 et aucun paquet Bunny Talks. L’installateur maintenu et la relecture indépendante de `base.apk` confirment les octets et le signataire attendus. La campagne utilise les deux observations d’interface suivantes sur `.MainActivity`, avec Hermes embarqué.

| Appui | Heure de Paris | Processus | Texte observé |
| --- | --- | --- | --- |
| 1 | 20:09:02 | PID 5077 | `Info : Dérivation demandée`, puis `OK : Dérivation native : conforme` |
| 2 | 20:09:36 | PID 5077 | `Info : Dérivation demandée`, puis `OK : Dérivation native : conforme` |

Le bouton d’admission est de nouveau actif après le premier résultat et le PID est confirmé après le second. Le processus est arrêté à la fin de ce passage. La preuve porte sur le vecteur Argon2id public et la réadmission ordinaire sur ce binaire minifié, sans API, SMTP ou PostgreSQL pendant le passage. Concurrence, rechargement, annulation et libération instrumentée restent hors de ce verdict.

Après revue indépendante favorable de `4dcc828618ae9a733c20e61593842dcb7a863770`, le développeur accepte définitivement Synthetic Release dans le périmètre démontré et accepte les inspections d’Initialization HTTPS. Synthetic Release n’a pas été rejoué lors de la reprise.

### Initialization HTTPS

L’APK Debug `fr.bunnytalks.mobile.cryptoinitialization` embarque Hermes et la CA du banc. Le SHA-256 de la CA locale et embarquée concorde avec le rapport producteur (`63e559f22d9048a8510500ac386a5ff8621b1ae51a40c74e0399d32b04b5230b`). Le certificat serveur local est valide pour cette CA et pour le SAN IP `10.0.2.2`, avec échéance au 28 février 2027. La disponibilité des écouteurs relève de l’observation sur le banc.

Les références `fullBackupContent` et `dataExtractionRules` du manifeste résolvent les deux XML SecureStore dans l’APK. Les règles excluent `sharedpref/SecureStore` en sauvegarde classique, en sauvegarde cloud et en transfert entre appareils. Les restaurations effectives restent `NOT_RUN`.

Installation `PASS` sur la même instance API 37 x86_64 et le même transport. L’installateur maintenu et la relecture indépendante de `base.apk` confirment les octets et le signataire attendus.

Précontrôle SQL `FAIL` sur PostgreSQL 18.7 du profil de qualification. Le client `psql` fourni par le conteneur a exécuté l’oracle E2 en lecture seule après le passage des migrations gardées. L’oracle s’est arrêté sur `more than one row returned by a subquery used as an expression`. Un relevé limité aux comptes a confirmé la présence, avant tout geste applicatif, de deux publications, deux opérations, deux rattachements, deux coffres et deux appareils autorisés. L’oracle attend au plus une ligne pour le témoin exact. La qualification s’arrête sur cette base préexistante et requiert un arbitrage sur la cible SQL avant reprise.

Récepteur, SMTP, sondes de confinement, activation, reprise du reçu, réouverture SQLCipher et refus d’état partiel `NOT_RUN`. L’installation et les contrôles statiques ne qualifient pas les appareils physiques, les restaurations effectives ni HIBP Android indépendant.

## Nettoyage

L’émulateur et le serveur ADB démarrés pour la campagne sont arrêtés. Le répertoire Windows de l’instance jetable et ses copies d’APK ont été supprimés après confirmation de la sortie des processus. PostgreSQL de qualification s’est arrêté avec le code 0. Le volume existant, les ZIP originaux, la configuration TLS privée et les sorties ESM et Prisma réutilisables sont conservés.

## Reprise Initialization HTTPS

Le développeur a autorisé le remplacement du seul volume PostgreSQL du profil `bunny-talks-3c2-qualification` sur `127.0.0.1:15433`. Les gardes du dépôt ont confirmé l’identité du conteneur et du volume ainsi que leur association exclusive. Les deux identités et les trois inscriptions contrôlées relevaient de domaines réservés aux exemples ou aux tests. Aucun contenu de ligne, identifiant de compte ou secret n’a été consigné.

Le profil de qualification a été recréé et migré par les commandes gardées. PostgreSQL 18.7 confirme le rôle `bunny_dev` sur `bunny_talks`. Les 16 migrations appliquées concordent avec les empreintes des fichiers. Les comptes et inscriptions sont à zéro. L’oracle E2 inchangé a confirmé zéro publication, opération, rattachement, coffre et appareil autorisé, avec un témoin exact nul, avant le démarrage de l’émulateur. Le ZIP Initialization HTTPS récupéré dans le run producteur a les mêmes empreintes ZIP et APK que le fichier inspecté. Les sorties ESM et Prisma préparées ont été réemployées.

- **Installation et confinement `PASS`.** Nouvelle instance jetable API 37 x86_64, utilisateur 0 seul, `emulator-5554` sur le transport 1. Les images de données, cache et chiffrement se trouvent dans le dossier temporaire. La relecture confirme le SHA-256 APK et la signature v2 attendus. Le bundle Hermes a été chargé depuis le lanceur Expo avec `__DEV__ = false`. Le premier diagnostic nominal a échoué avec la permission Android `ACCESS_LOCAL_NETWORK` refusée. Le même endpoint répondait depuis Windows. Après octroi au seul paquet de qualification dans l’AVD, `/health/live` est passé. Les témoins indépendants Windows ont alimenté une connexion sur chaque destination interdite. Les compteurs `alternate` et `plaintext` sont restés à 1 après les deux refus du panneau.
- **Inscription et ouverture locale `PASS`.** Le collecteur SMTP a reçu un unique message pour la fixture. La première saisie du mot de passe manquait de ponctuation et a été rejetée avant émission de la finalisation. Après correction et contrôle normal du mot de passe synthétique, les compteurs HTTP montrent une demande, une préparation, une finalisation, un descripteur de connexion et une connexion. La session initiale a été validée active. La création a rendu `local-attempt-open` avec la clé synthétique conservée hors de l’AVD. HIBP Android indépendant reste hors preuve.
- **Activation et perte de réponse `PASS`.** Sauvegarde confirmée dans le panneau, une seule activation sur le PID 3842. Le témoin HTTP a publié `held` après commit. L’oracle E2 a relevé une publication, une opération commise, un rattachement, un coffre et un appareil autorisé. Le condensat de publication, la session d’origine et le coffre concordent avec le témoin HTTP. La révision de stockage passe d’absente à 1, la révision de credential reste 1 et le rattachement est cohérent. Après l’arrêt ciblé du PID 3842, le récepteur a confirmé `heldClosedWithoutResponse=true`.
- **Reprise et réouverture SQLCipher `PASS`.** Après relance sur le PID 7201, la session d’origine est active. Le panneau affiche `Reçu : committed · server`, puis `Reçu : committed · local-journal`. Le récepteur établit `exactReceipt=true` et un seul `POST /v1/vault/bootstrap/receipt` au total. Le relevé SQL est identique à celui du commit. La reprise à froid et la relecture parcourent la capacité qui ouvre la base SQLCipher du contexte existant. L’archive E2 suivante confirme sa présence, sa taille positive multiple de 512 et l’absence d’en-tête SQLite en clair.
- **Refus d’état partiel `PASS`.** Après arrêt du PID 7201, seule la base de coordination a été déplacée hors de l’arbre SQLite dans le bac à sable jetable. Le PID 9087 a validé la session d’origine et affiché l’état local partiel. Les trois tentatives ont rendu, dans l’ordre, `LOCAL_CONTEXT_ALREADY_EXISTS`, `LOCAL_CONTEXT_NOT_REOPENABLE` et `LOCAL_CONTEXT_REQUIRED`. Chaque archive Toybox a transité en Base64, avec concordance des SHA-256 appareil et hôte et vérification des deux blocs terminaux. L’inventaire indépendant confirme les chemins, types et empreintes des fichiers. Les arbres SQLite et les relevés SQL sont identiques avant et après. Les `GET /v1/session` passent de 5 à 9, seul écart HTTP. La session d’origine reste en génération 1 avec la même échéance, à 288 puis 102 secondes de validité.

Le SHA-256 du relevé normalisé des chemins, types et empreintes SQLite vaut `95474243da74cd89f2cb8108620177bd84620c0de7373f70d4ab035ff65bb8de` avant et après. Le SHA-256 de la sortie brute de l’oracle SQL vaut `5b1484e9685aeff926f9bd848768ca9725dba2457a1caab370fc7c43306dc0e2` pour les deux relevés. La preuve partielle couvre l’arbre SQLite restant, les lignes SQL sélectionnées et le trafic arrivé au récepteur. Les écritures Keystore, les émissions hors de ce périmètre, les restaurations effectives, les appareils physiques, HIBP Android indépendant et les garanties Argon2 hors des scénarios acceptés restent hors qualification de cette reprise.

Le récepteur et son SMTP, PostgreSQL, l’émulateur et le serveur ADB détenus ont été arrêtés. Les ports WSL du banc sont libres. Les répertoires temporaires Linux et Windows, les copies d’APK et les relevés privés ont été supprimés. Le volume de qualification recréé est conservé avec les seules données synthétiques de la campagne. La configuration privée, les certificats, les sorties préparées, `.tmp/workspace.lock` et `.tmp/workspace-ready` sont conservés.
