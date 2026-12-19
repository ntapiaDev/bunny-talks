# Qualifications Android Expo 58

## J3-A.0 — Qualification différentielle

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

## J3-A.1 — Android Standard Debug

Passage local du 15 décembre 2026 sur la révision productrice `3b002e22634207e995fefa9b6ea696d58d16ef74`. Le lockfile producteur a pour SHA-256 `7f2d4b73b00e1930e28d0909e6624ba8983f0ba9ac2bdaaf4809d75a96887bb0`. La recette maintenue a compilé une seule fois le profil `standard` Debug x86_64 avec un worker Gradle. La revue indépendante est favorable au passage fonctionnel. L’acceptation définitive et la clôture du jalon restent soumises au développeur.

### Candidate et observation

- **Outils.** Node `24.24.0`, pnpm `10.34.10`, JDK `17.0.21.1`, Gradle `9.4.1`, AGP `9.2.1`, Kotlin effectif `2.2.10`, NDK `27.1.12297006` et CMake `3.22.1`. Le SDK Linux WSL fournit la plateforme `android-37.0` et Build Tools `37.0.0`. L’APK déclare `compileSdk 37`, `targetSdk 36` et `minSdk 24`. Le SDK Windows fournit à `Pixel_8` son image Android API 37 x86_64.
- **Socle.** Expo `58.1.3`, React Native `0.88.2`, React `19.3.0`, Expo Router `58.1.0`, Expo CLI `58.1.25`, Expo Dev Client `58.0.23` et Dev Launcher `58.1.1`. Metro sert le bundle de développement Hermes sur `8082`. [Versions mobiles](../../../../apps/mobile/package.json)
- **Identité.** `fr.bunnytalks.mobile`, version `0.1.0`, code 1, profil `standard`. SHA-256 APK `0bfae3e2dbc13fdc64003efbbf2bcfaa8d816ce8a58349cfa940e35b8926bc15`. Signature APK v2 valide, certificat `CN=Android Debug`, SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`. L’APK et son `report.json` sont dans le sous-répertoire `standard-<sha256>` du cache Android prévu. L’installateur a confirmé la même empreinte sur les octets relus sur `Pixel_8`. [Recette de publication et d’installation](../../local-development.md#construire-un-apk-android)

| Observation                | Verdict et témoin                                                                                                                                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compilation et inspection  | `PASS`. Gradle en 12 min 41 s, 505 tâches exécutées. Recette complète avec inspection et publication en 12 min 52 s. APK Debug x86_64 sans bundle embarqué ni configuration HTTPS de qualification. Les DEX contiennent les classes d’Expo Router, Linking, Status Bar, Screens, Gesture Handler, Reanimated et Worklets. |
| Installation               | `PASS`. Remplacement du seul paquet standard dont le signataire a été vérifié avant l’installation. Empreinte du binaire installé identique à la candidate publiée.                                                                                                                                                       |
| Démarrage et zones sûres   | `PASS`. Expo Dev Launcher a demandé `ACCESS_LOCAL_NETWORK`, accordée au client Debug pour Metro. Chargement de `apps/mobile/index.ts` avec `src/app` comme racine des routes. Le texte « Bunny Talks » commence à y=132 px, à la limite inférieure de l’inset de la barre d’état.                                         |
| Cycle de vie et navigation | `PASS`. Retour au premier plan sur le même PID, fermeture et réouverture sur un autre PID. Ouvertures ciblées de `/` et d’un chemin inconnu. L’écran `Unmatched Route` est affiché et Retour ramène à la racine. Le schéma non ciblé en présence de plusieurs profils reste `NOT_RUN`.                                    |
| Fast Refresh               | `PASS`. Affichage du libellé provisoire puis du libellé d’origine, avec le même PID et la même activité. `src/app/index.tsx` restauré octet pour octet, SHA-256 `8ef459c2ebaa12f4a7f4137661c184037c21060bb4aa5d7dc38043d120b85a37`.                                                                                       |

Au second démarrage à froid, `am start -W` mesure un `TotalTime` de 3,010 s pour l’activité. Le libellé a été confirmé en 12,277 s, interrogation de l’interface comprise. Le premier bundling de l’entrée Android enregistré par Metro dure 27,088 s et le bundling enregistré à la réouverture dure 119 ms. Une lecture de `dumpsys meminfo -s` après la réouverture donne 275 738 Kio de PSS, soit environ 269 Mio. Ces valeurs décrivent une observation Debug avec Metro sur émulateur.

### Réserves de démarrage

**Dev Launcher.** La trace rapporte `Failed to hide splash screen`, suivi de `ClassNotFoundException: expo.modules.splashscreen.SplashScreenManager` dans `DevLauncherController$Companion.initialize$expo_dev_launcher_debug`, ligne 518. C’est la ligne du `Class.forName` dans Dev Launcher `58.1.1`. Le `catch` de la ligne 524 journalise l’exception à la ligne suivante et l’initialisation du contrôleur se poursuit à partir de la ligne 528. `expo-splash-screen` est absent du lockfile. La trace apparaît au lancement et à la réouverture, avec affichage et scénarios fonctionnels, sans effet bloquant observé. L’intégration éventuelle du module relève du travail sur l’écran de démarrage de Bunny UI. [Distribution de Dev Launcher 58.1.1](https://www.npmjs.com/package/expo-dev-launcher/v/58.1.1)

**Manifeste Metro.** Le journal contient le message `Warning: Unable to resolve manifest assets. Icons and fonts might not work. This operation was aborted.` Expo CLI `58.1.25` l’émet dans le `catch` de `resolveManifestAssets` dans `start/server/middleware/resolveAssets.js`. Cette étape attend le schéma de configuration avant de résoudre les URL des ressources. Le serveur de développement appelle cette étape sans le mode strict et poursuit la génération du manifeste. La commande maintenue fixe `EXPO_OFFLINE=1`. Dans le client REST Expo, un appel réseau qui atteint `wrapFetchWithOffline` reçoit alors un signal déjà annulé. Une lecture du schéma sans réponse exploitable en cache est une explication cohérente. Le journal ne donne ni pile pour cette annulation, ni état du cache au moment de la requête, ni durée de la résolution. Les avertissements apparaissent avant des chargements réussis. Leur contribution aux temps observés reste indéterminée. [Distribution d’Expo CLI 58.1.25](https://www.npmjs.com/package/@expo/cli/v/58.1.25) · [Commande Metro](../../../../scripts/workspace.sh)

### Taille de l’APK

Les deux APK comparés sont Standard Debug x86_64, avec le même paquet, la même version, le même signataire et un bundle servi par Metro. L’ancien `standard.apk` a pour SHA-256 `46f3e65eb0580f95414ab41d315f2440d5c9f9adf5de4021e6517bc2ba4faa35` et déclare `compileSdk 36`. Cette comparaison porte sur les fichiers existants. La révision productrice de l’ancien APK n’est pas attestée ici, et le changement de socle empêche d’isoler tout l’écart comme un coût de Router.

| Poste                                  | Ancien APK, octets ZIP | Nouvel APK, octets ZIP |       Écart ZIP | Écart décompressé |
| -------------------------------------- | ---------------------: | ---------------------: | --------------: | ----------------: |
| Bibliothèques natives                  |             47 614 376 |             73 905 160 |     +26 290 784 |       +26 290 784 |
| DEX                                    |             19 174 138 |             20 269 303 |      +1 095 165 |        +3 057 128 |
| Ressources, assets et manifeste        |              4 147 179 |              4 168 659 |         +21 480 |           +49 457 |
| Autres entrées                         |                169 836 |                169 922 |             +86 |               +97 |
| Structure ZIP, alignement et signature |                374 485 |                438 555 |         +64 070 |                 — |
| **APK**                                |         **71 480 014** |         **98 951 599** | **+27 471 585** |                 — |

- **Nouvelles bibliothèques.** +22 295 392 octets ZIP. Reanimated ajoute 8 976 520 octets et Worklets 5 289 824. Screens ajoute 4 225 568 octets et Gesture Handler 1 704 752 lorsque les bibliothèques Codegen correspondantes sont incluses. Le reste provient de bibliothèques Expo Modules et du Codegen de Safe Area. Les bibliothèques natives de ces deux APK sont stockées sans compression.
- **Bibliothèques déjà présentes.** +3 995 392 octets nets. Les principaux écarts sont `libappmodules.so` (+2 931 528), `libreactnative.so` (+604 600), `libhermesvm.so` (+315 384), `libnative-filters.so` (+240 256) et `libexpo-sqlite.so` (−237 680).
- **Attribution à Router.** Le nouveau DEX contient `ExpoRouterModule`. L’inventaire ZIP ne fournit aucune bibliothèque dédiée à Router. Les DEX et bibliothèques partagées mêlent plusieurs dépendances. Les APK ne permettent pas de chiffrer isolément la part compressée de Router, ni de répartir précisément l’écart DEX entre les modules.

### État final et suite

Metro et l’instance `Pixel_8` sont arrêtés. La redirection ADB créée pour la campagne a été retirée. L’installation standard est conservée sur `Pixel_8`. Le projet Android temporairement généré dans le checkout dédié a été retiré après l’inspection. Le checkout, son installation privée, les caches, les sorties réutilisables et les verrous restent disponibles. Le projet Android du checkout quotidien et son témoin de préparation sont conservés. Le relevé ci-dessus consolide les preuves utiles de la campagne.

Android Standard Release et iOS standard restent `NOT_RUN`. Le report proposé vise le premier état significatif de Bunny UI sur les deux plateformes, sous réserve d’une validation indépendante et de la couverture, sur les binaires Release, du démarrage, du premier plan, des zones sûres, du graphe embarqué, des schémas et de la navigation. Les autorisations de build restent distinctes. Le client Debug pourra servir à J3-A.2 après acceptation. [Périmètre des candidates standard](../../mobile-qualification-prerequisites.md#preuves-mutualisables-et-limites)

## J3-A.2 — Fondations natives Android Standard Debug

Candidate x86_64 produite sur `7c1133f436b53ca3c9e37b305826b59ed2ed0227` en 5 min 44 s, selon le relevé du développeur. SHA-256 `df73f0a481cd2bb0cb974164bf999791dc73a3d2be83bdd8b51a8062cc56ac8b`. L’APK et son `report.json` sont conservés dans le dossier `standard-<sha256>` du cache Android.

- **Inspection statique `PASS`.** Identité et signataire v2 identiques à la candidate de J3-A.1. Les DEX contiennent Expo Font, SystemUI, SplashScreen et Localization. Les quatre familles XML référencent chacune, à sa graisse intrinsèque, un seul TTF Bunny UI identique à sa source par SHA-256. Les couleurs du splash sont présentes en clair et en sombre. Les permissions, les règles de sauvegarde et de transfert excluant SecureStore et les bibliothèques natives, dont SQLite avec SQLCipher et Hermes, sont identiques à la référence.
- **Installation et rendu observés par le développeur sur `Pixel_8`.** Installation réussie et continuité graphique des polices avec le chargement dynamique en clair et en sombre. Aucune anomalie de fonctionnement signalée lors de ses essais.
- **Diagnostic dans l’écran produit sur `Pixel_8`.** `getLoadedFonts()` retourne `Nunito-SemiBold`, `Nunito-Bold`, `NunitoSans-Regular` et `NunitoSans-SemiBold`. `getLocales()` retourne notamment `en-US`, la région `US` et la devise `USD`. `getCalendars()` retourne le calendrier grégorien, le fuseau `GMT` et le cycle horaire sur 12 heures.
- **Hermes observé.** `Intl.Collator`, `Intl.DateTimeFormat`, `Intl.NumberFormat` et `Intl.getCanonicalLocales` sont disponibles. Le formatage français élémentaire des nombres et des dates fonctionne. `Intl.PluralRules` est absent. Le développeur a retiré le diagnostic et le contenu d’`index.tsx` a été comparé au fichier du checkout de compilation.
- **Limites et clôture.** Le développeur accepte définitivement le lot après revue finale favorable. La conservation du contexte JavaScript pendant Fast Refresh reste non démontrée et la transition du splash reste à documenter séparément. Ces observations portent sur cette candidate Android Debug. Android Standard Release et iOS standard restent `NOT_RUN`. La révision productrice et l’empreinte ci-dessus identifient le binaire, indépendamment des amendements documentaires ultérieurs.

### Observations de la localisation

Le développeur a observé le lot de localisation servi par Metro sur cette candidate Standard Debug, avec `Pixel_8`.

- La route introuvable fonctionne.
- Pour 0, 1, 2, 1,5 et 1 000 000, Hermes donne `one, one, other, one, many` en français et `other, one, other, other, other` en anglais.
- Expo Router intercepte l’exception synthétique au début de `RootLayout`. LogBox affiche l’exception en Debug. Après Dismiss, l’écran de secours traduit est visible et le splash ne bloque pas son affichage.
- Le secours est d’abord apparu en clair malgré le choix sombre confirmé. La correction partage `resolveAppearanceMode` avec le produit. Le contrôle avec doubles reproduit le cas d’un système clair avec un choix sombre. Après correction, le développeur confirme que le secours respecte le thème sombre enregistré et s’adapte correctement sur `Pixel_8`. La lecture d’`index.tsx` et de `_layout.tsx` confirme le retrait de l’affichage de diagnostic et de l’exception synthétique.

La revue indépendante de `495f969d309972fe531b75278166b57de05e4052` est favorable. Par rapport à `d49a266`, elle relève un solde de +16 lignes de code produit, +22 lignes de tests et +9 lignes de documentation pour le correctif accepté. Le lot `feat(mobile): introduce application localization` est définitivement clos. Ces révisions concernent le produit servi par Metro et la revue du correctif. La révision productrice de l’APK reste `7c1133f436b53ca3c9e37b305826b59ed2ed0227`.

Les observations rapportées ne couvrent pas la persistance du choix de langue après relance, le suivi d’un changement de langue système ni la conservation du contexte JavaScript pendant Fast Refresh. Les qualifications Android Standard Release et iOS standard restent `NOT_RUN`. Lors de ce relevé, la synchronisation de la préférence linguistique du compte était envisagée pour J3-B. [Périmètre courant](../../current-milestone.md#sous-lots-approuvés-de-j3-b)

## J3-A.2 — Identité visuelle native Android Standard Debug

Candidate x86_64 produite le 17 décembre 2026 sur `bb23145b86f68a3129c84016ce5a73a8dbabdc50`, révision attestée par le développeur. La recette Standard Debug a tourné une seule fois avec un worker Gradle. Gradle a pris 6 min 1 s et la commande complète 6 min 19 s. SHA-256 `8539bb8ac77b7ce812863a46b95cee67e9bf5f5461a849f1a5ab71c57f2df2a8`. L’APK et son `report.json` restent dans le dossier `standard-<sha256>` du cache Android, avec la candidate précédente conservée dans son propre dossier.

- **Inspection graphique statique `PASS`.** Le manifeste référence les icônes de lanceur et le thème de démarrage attendus. L’APK contient les variantes d’icône carrée et ronde, les couches adaptatives et les deux symboles du splash, tous déclinés dans les cinq densités Android. Les pixels visibles et les masques de transparence correspondent aux ressources générées. À densité égale, les masques des symboles jour et nuit sont identiques. Les fonds compilés valent `#B4CEF6` pour l’icône et `#EDF3FA` et `#182231` pour le splash.
- **Comparaison avec la candidate des fondations natives `PASS`.** Le rapport concorde avec l’APK publié. L’identité, la signature v2, les SDK déclarés, les permissions et les règles d’exclusion de SecureStore sont identiques à la référence. Les quatre modules attendus figurent dans les DEX et les quatre TTF, leurs familles XML et leurs graisses sont préservés sans doublon. Les 30 bibliothèques natives sont identiques octet pour octet, dont SQLite avec SQLCipher et Hermes. Le profil utilise Metro et l’APK ne contient ni bundle JavaScript embarqué ni configuration Initialization.
- **Observations du développeur sur `Pixel_8`.** L’icône s’affiche correctement dans le lanceur. La netteté, le cadrage et la lisibilité des splashs jour et nuit sont validés. Le splash natif suit le thème système et le premier écran produit applique la préférence enregistrée, y compris lorsqu’elle diffère du système.
- **Réserve graphique acceptée.** Le développeur constate un léger déplacement du symbole vers la gauche en fin de splash. Sa cause reste indéterminée. Le réexaminer lors de la prochaine qualification Android Standard Release utile.
- **Portée et clôture.** Le développeur accepte définitivement le lot `feat(mobile): add branded app icon and splash`. La lecture du code confirme le retrait du splash au premier layout du produit ou de son écran de secours. Aucune mesure du temps de démarrage n’a été relevée. Le lanceur Debug peut intercaler son propre écran et le client de développement peut restituer seulement une partie des propriétés du splash. Android Standard Release et iOS standard restent différés et `NOT_RUN`. [Limites Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/splash-screen/)

### Observations du logo horizontal

Le lot `feat(mobile): display the Bunny Talks wordmark` a été observé sur `Pixel_8` avec la candidate Standard Debug ci-dessus et Metro 8082. Lors du passage du clair au sombre, les deux variantes se sont affichées dans le même cadre de 693 × 239 px, avec le même processus Android. L’arbre d’accessibilité Android expose le libellé « Bunny Talks ». Le choix initial `Système` a été rétabli.

Le développeur valide définitivement les variantes jour et nuit, leur intégration dans Bunny UI et les observations sur `Pixel_8`. L’annonce effective avec TalkBack reste `NOT_RUN`. Les qualifications Android Standard Release et iOS standard restent différées. [Ressources graphiques](../../../product/design-system.md#43-ressources-graphiques)

### Observations de l’écran de bienvenue

Le lot `feat(mobile): add welcome screen` a été observé sur `Pixel_8` avec la même candidate Standard Debug et Metro 8082. Les quatre combinaisons FR/EN et clair/sombre affichent le logo vertical, le slogan traduit et l’illustration du thème effectif. L’accès Préférences ouvre les réglages existants et les choix sont enregistrés. Les deux actions sont présentes et désactivées dans l’arbre Android.

Lors de la première revue, il fallait défiler pour voir les deux actions à 320 × 571 dp. Après l’ajustement, elles sont entièrement visibles à l’ouverture avec la taille de texte normale, en français sombre et en anglais clair. L’illustration se réduit proportionnellement et le fondu raccourcit le bas du bureau. À 150 %, le slogan français se répartit sur quatre lignes et le défilement permet d’atteindre intégralement les deux actions.

Au format courant en français sombre, la zone illustrée centrale est identique pixel pour pixel sur les captures comparées. Le logo, le slogan et les actions remontent de 8 dp. Ces observations portent sur le client Debug avec Metro. L’annonce TalkBack et les qualifications Android Standard Release et iOS standard restent `NOT_RUN`.

Après la revue de `d00882213d5b3205dbf1611c5f6b8b6b4aabf7f3`, la largeur du slogan dépend de la largeur de la page. Les deux mesures locales rendent compte de la hauteur utile du `ScrollView` et de la hauteur que prend le texte. La scène et les actions s’affichent lorsque ces dimensions sont connues. Dans la capture d’un démarrage à froid en français clair à 320 × 571 dp, les actions occupent leur position finale dès leur première apparition. Le retrait du splash reste lié au premier layout du produit. Les actions restent visibles à la taille normale en français et en anglais, et accessibles par défilement à 150 %.

Le développeur valide définitivement la hauteur minimale de 48 dp et l’intervalle de 8 dp entre les deux actions. Sur `Pixel_8` à 320 × 571 dp, en français clair, les deux actions restent entièrement visibles à l’ouverture avec la taille de texte normale. À 150 %, leur hauteur réelle atteint environ 51 et 53 dp et le défilement donne accès aux deux libellés complets. La typographie et les marges intérieures des boutons sont conservées.

La seconde roue dentée et le libellé « Tools », tronqué sur certaines captures avec le texte agrandi, proviennent du bouton flottant du menu de développement Expo. Le composant natif qui fournit l’icône et ce libellé figure dans `android/src/debug` d’`expo-dev-menu` 58.0.13. La roue dentée de l’écran Bunny Talks ouvre les préférences et porte leur libellé accessible.

Le développeur clôt définitivement le lot `feat(mobile): add welcome screen`. Les observations portent sur `Pixel_8` avec la candidate Android Standard Debug identifiée ci-dessus et Metro 8082. À cette clôture, les deux actions étaient désactivées. L’annonce avec TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`.

### Consolidation responsive de Bunny UI

Sur la même candidate Android Standard Debug et Metro 8082, les captures avant et après présentent les mêmes pixels dans les zones comparées de l’illustration et des actions de bienvenue, ainsi que des radios et de l’action de retour des préférences. L’arbre Android confirme les deux actions de bienvenue désactivées et les états cochés des radios. Le bouton de retour affiche le retour visuel d’appui puis ouvre la bienvenue. À 320 × 571 dp, les deux actions sont visibles à l’ouverture et restent accessibles par défilement à 150 %.

Les contrôles ciblés couvrent la résolution du package, les associations de couleurs des actions, le choix de langue et le secours de démarrage avec doubles. L’annonce avec TalkBack et les qualifications Android Standard Release et iOS standard restent `NOT_RUN`. La validation du clavier relève des premiers écrans de saisie réels.

Après la revue de `4068e21549a48c9d822b219d13ad781746c21fe4`, les boutons désactivés adoptent un rendu distinct. Sur la même candidate et Metro, les captures de la bienvenue en français sur `Pixel_8` montrent le fond atténué de l’action principale et le contour atténué de la secondaire, en clair et en sombre. Les deux conservent leurs dimensions et leur état désactivé dans l’arbre Android. Le bouton neutre actif revient des préférences à la bienvenue dans les deux thèmes. Les tests de Bunny UI avec doubles couvrent aussi le bouton neutre désactivé, ainsi que l’appui et le contrat accessible du composant. Les contrastes des libellés désactivés sont calculés sur la palette dans les trois variantes. TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`.

### Icônes et conteneur d’écran

Sur la même candidate Android Standard Debug avec Metro 8082, `Pixel_8` affiche la nouvelle roue dentée Lucide sur les deux fonds Cocon. L’arbre Android expose un seul bouton « Préférences » sur 48 × 48 dp. L’ouverture des réglages et le retour à la bienvenue fonctionnent en clair et en sombre. À 320 × 571 dp, texte à 150 %, le défilement natif dans `Screen` affiche entièrement le bouton de retour, qui fonctionne. Les réglages temporaires de l’émulateur ont été restaurés. TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`. Ces observations ne mesurent ni la mémoire, ni la fluidité de production, ni l’autonomie.

### Carrousel d’onboarding

Sur la même candidate Android Standard Debug avec Metro 8082, `Pixel_8` confirme l’ouverture du carrousel depuis Commencer, les trois étapes et leurs variantes en français et en anglais, en clair et en sombre. L’arbre Android expose le libellé de progression localisé et confirme la désactivation de Passer et de Créer mon compte. Suivant avance d’une étape. Le bouton de retour et le retour système réutilisent la pile. À 320 × 571 dp en anglais clair, le défilement donne accès aux actions à la taille de texte normale et à 150 %. Les changements d’étape et le retour système ramènent le contenu en haut. TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`. Ces observations ne mesurent ni la fluidité en production, ni la mémoire, ni l’autonomie.

Après la revue de `3381bd2ec8b0d27774e07621a6efbbe6230b1b1f`, la composition flexible affiche entièrement les trois actions dès l’ouverture à 320 × 571 dp, en français et en anglais en clair à la taille normale. Les trois actions tiennent aussi à 150 % en anglais clair. À 200 %, le défilement donne accès aux actions qui débordent et les changements d’étape repartent en haut. Sur la même candidate, une ouverture directe à froid de Partager sans passer par les étapes précédentes revient à la bienvenue avec le bouton Retour et avec le retour système Android.

La composition soumise à la revue visuelle place désormais le texte et les commandes sur le fond Cocon, sous l’illustration entière. Sur `Pixel_8` en français clair, les comparatifs avant et après couvrent les trois étapes à 411 × 914 dp et à 320 × 571 dp. Sur Découvrir à la taille normale, l’écart entre l’en-tête et l’illustration passe d’environ 58 à 16 dp. À 320 × 571 dp, les trois actions sont entièrement visibles à l’ouverture, à la taille normale et à 200 %. À 320 × 491 dp et 200 %, le défilement rend l’action de Découvrir entièrement accessible. Les réglages de l’émulateur ont été restaurés.

Le développeur valide la composition avec les médaillons colorés, les illustrations aux quatre coins arrondis et le texte sur le fond Cocon. Sur les douze captures en français clair et sombre, à 411 × 914 dp et à 320 × 571 dp, le centre du médaillon coïncide avec le milieu du bord inférieur de l’illustration. Les trois actions sont entièrement visibles à l’ouverture avec la taille de texte normale. À 320 × 571 dp en sombre et à 200 %, les deux premières actions restent visibles à l’ouverture et le défilement rend Créer mon compte entièrement visible.

Le contrôle final sur `Pixel_8`, en français clair, confirme la hauteur de 48 dp sur Retour, Passer et les actions principales à taille de texte normale, avec des dimensions de libellés identiques entre 411 × 914 dp et 320 × 571 dp. Les boutons texte utilisent la typographie Bunny UI de 16 dp, sans ajustement local. À 320 × 571 dp et 200 %, les deux boutons Suivant atteignent environ 59 dp et Créer mon compte environ 94 dp sur deux lignes. Un espace d’environ 8 dp sépare chaque médaillon du titre et le défilement rend la dernière action entièrement visible. Les réglages de l’émulateur ont été restaurés.

Le développeur clôt définitivement le lot `feat(mobile): add onboarding carousel` après la revue indépendante finale de `005dc904ed230eb127ea09afd6a22028383899c3`. Les observations portent sur le JavaScript servi par Metro pendant le lot. La révision productrice de la candidate Android Standard Debug réutilisée reste `bb23145b86f68a3129c84016ce5a73a8dbabdc50`. TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`. Les choix favorables à la maîtrise des ressources sont acceptés en conception. Les observations ci-dessus n’établissent aucun gain mesuré de fluidité, de mémoire ou d’autonomie.

### Formulaires de connexion et d’inscription

Sur la même candidate Android Standard Debug avec Metro 8082, `Pixel_8` affiche les formulaires en français clair et en anglais sombre à 411 × 914 dp. L’ouverture depuis la bienvenue, le lien Commencer depuis la connexion et les actions Passer et Créer mon compte du carrousel donnent accès aux écrans attendus. L’arbre Android expose la progression 4/7 et les liens Mot de passe oublié et Conditions d’utilisation désactivés.

La soumission vide affiche les erreurs locales et place le focus sur l’e-mail. Le focus passe ensuite au mot de passe, puis à la date de naissance dans l’inscription. La commande de visibilité du mot de passe conserve le focus et bascule le masquage natif dans la connexion. Un exemple synthétique conforme affiche 5/5 critères dans l’inscription. Une saisie de connexion valide affiche l’indisponibilité du parcours métier.

À 320 × 571 dp, texte à 150 %, l’ouverture du clavier masquait initialement le champ focalisé. Après correction, les trois champs restent visibles lorsqu’ils prennent le focus au clavier. Le défilement donne accès à la case à cocher et à Continuer, clavier ouvert. L’état coché change au premier appui. Un appui sur Continuer avec une saisie synthétique valide affiche l’indisponibilité de la suite au-dessus de l’action, clavier fermé sur la capture. La taille, l’échelle de texte, le réglage clavier, la langue et l’apparence de départ ont été restaurés.

TypeScript, ESLint, Prettier et les 69 tests ciblés passent. Les tests de composants utilisent des doubles React Native. Le collage par le menu natif, l’autoremplissage par un gestionnaire, TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`. Ces observations ne mesurent ni la fluidité en production, ni la mémoire, ni l’autonomie.

Après la revue de `de7d3aac86429609ee7571b854cf780dd006d9ad`, les comparatifs avant et après sur la même candidate couvrent les deux écrans en français, en jour et en nuit, à 411 × 914 et 320 × 571 dp. À taille de texte normale, la hauteur de l’illustration de connexion passe de 160 à 274 dp au format courant et à 202 dp au format compact. Pour l’inscription, elle passe à 213 et 157 dp. Les deux actions principales sont visibles au format courant et accessibles par défilement au format compact. Les libellés de champ passent à 16 sp SemiBold. Le rapport de contraste du contour au repos, calculé sur la palette, est d’au moins 5,45:1 par rapport au fond et à la surface du champ dans les deux thèmes.

Le manifeste de l’APK déclare `adjustResize`. Les essais du lot initial montrent que cette déclaration seule laisse le champ actif et la fin du contenu sous le clavier sur la candidate. `KeyboardAvoidingView` réduit la zone de défilement sur Android. La `ScrollView` native traite le focus dès sa réception. L’événement d’ouverture du clavier permet de révéler le champ lorsque les nouvelles limites sont disponibles. La mesure de la position de la zone défilante convertit les coordonnées de l’écran en coordonnées de défilement, y compris si un bandeau est présent. La branche iOS utilise uniquement l’ajustement des marges clavier de la `ScrollView`.

Sur `Pixel_8` à 320 × 571 dp et à 150 %, les trois champs d’inscription ont suivi l’ordre de focus attendu et sont restés visibles. Une date ISO synthétique a été corrigée au milieu du texte, puis présentée sous la forme `27/12/2000` après validation du clavier. La case et Continuer ont répondu avec le clavier ouvert. La date et l’état coché ont été réinitialisés à la réouverture de la route. Sur la connexion, la commande de visibilité a gardé le focus, le masque est revenu à la perte de focus et au passage en arrière-plan, et un retour après Commencer a restauré un formulaire vierge.

Les deux vérifications TypeScript, ESLint, Prettier et les 30 tests ciblés passent. Le collage par le menu natif, l’autoremplissage par un gestionnaire, TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`. Ces observations ne constituent aucune mesure de fluidité, de mémoire ou d’autonomie. Le lot reste ouvert pour revue.

Le dernier comparatif sur la même candidate couvre les deux formulaires en français, en jour et en nuit, à 411 × 914 et 320 × 571 dp. Les images gagnent 32 dp de largeur et conservent leurs proportions. Le fondu Cocon atténue les bords des WebP sans modifier les ressources. À taille normale, les actions principales sont visibles à l’ouverture au format courant. Le défilement donne accès aux actions et aux liens réciproques en compact, ainsi qu’au lien de connexion depuis le formulaire 4/7 au format courant.

À 320 × 571 dp et à 150 %, le champ actif reste visible à l’ouverture du clavier et les liens réciproques sont accessibles par défilement. Les allers-retours avec des données synthétiques réinitialisent les e-mails, les mots de passe et leur masquage, ainsi que la date et la case des conditions. Un seul retour système ramène à la bienvenue après plusieurs remplacements depuis celle-ci. Depuis le carrousel, le passage par l’inscription puis la connexion conserve Partager comme destination de la flèche Retour. Le typecheck mobile, ESLint, Prettier et les 20 tests ciblés d’architecture et de catalogues passent.

Le développeur clôt définitivement `feat(mobile): add login and registration forms` à la suite de la revue de `3e4dd721351d8b2afc27f3cfbb0711ba13d1f026`. Cette révision identifie le JavaScript revu. La révision productrice de l’APK réutilisé reste `bb23145b86f68a3129c84016ce5a73a8dbabdc50`. Le collage par le menu natif, l’autoremplissage par un gestionnaire, TalkBack, Android Standard Release et iOS standard restent `NOT_RUN`. L’optimisation graphique des illustrations reste différée.

### Consolidation des primitives frontend

Sur la même candidate Standard Debug avec Metro, cinq paires de captures en français clair à 411 × 914 dp et à taille de texte normale ont été comparées pixel par pixel hors barres système. La zone produit est identique pour la bienvenue, Partager, les préférences au repos, la connexion et l’inscription 4/7.

À 320 × 571 dp et à 150 %, les champs focalisés et l’action Continuer restent accessibles avec le clavier. Dans la connexion, la modification d’un mot de passe valide efface l’avis de soumission. Dans l’inscription, décocher puis recocher les conditions laisse cet avis effacé. Dans les deux cas, une nouvelle soumission valide peut le réafficher. Deux remplacements entre formulaires réinitialisent les brouillons, puis un seul retour système ramène à la bienvenue.

Les radios reflètent le choix de l’anglais et du mode sombre. Après un passage par la connexion, les choix restent cochés dans les préférences. La route introuvable affiche son titre et permet de revenir à la bienvenue. La langue, l’apparence, la taille et les réglages de texte et de clavier initiaux ont été restaurés.

Les deux typechecks, ESLint, Prettier et 56 tests ciblés passent. Avec doubles React Native, les contrôles couvrent notamment les titres accessibles, la sélection des radios et la visibilité du choix désactivé, les paramètres de saisie natifs, le secours au démarrage et le chemin de clavier choisi par `Screen`. Les mesures de mémoire, de fluidité et d’autonomie et les qualifications différées gardent leur statut.

#### Vérifications de la seconde consolidation

Sur la même candidate Android Standard Debug avec Metro, les préférences occupent une colonne centrée de 480 dp dans une fenêtre d’environ 549 dp. La largeur interne relevée est de 448 dp après les marges. À 320 × 571 dp et à 200 %, l’ouverture de `/+not-found` montre le titre et le bouton de retour en entier. L’appui ramène à la bienvenue. La taille et l’échelle de texte initiales ont été restaurées.

À 411 × 914 dp en français clair, la comparaison avant et après est identique pixel par pixel hors barres système pour les préférences au repos, la connexion et la troisième étape du carrousel. Sur l’inscription, l’écart se limite à la bande de 11 pixels du bord droit, occupée par l’indicateur de défilement. L’arbre Android expose le lien Mot de passe oublié comme désactivé. Suivant ouvre l’étape 3/7 et Créer mon compte ouvre l’étape 4/7.

Les deux typechecks, ESLint, Prettier et 69 tests ciblés ont réussi. Les échecs successifs d’écriture de la langue sont vérifiés avec un stockage simulé. Chaque échec reçoit une clé de bandeau distincte, même avec le même message. Un test du composant vérifie que la retraduction du même avis après fermeture le laisse masqué.

Les lecteurs d’écran, le collage par le menu natif, l’autoremplissage par un gestionnaire de mots de passe, Android Standard Release, iOS standard et les mesures représentatives de fluidité, de mémoire et d’autonomie restent `NOT_RUN` pour ce périmètre. Les observations portent sur le JavaScript servi par Metro et la candidate Android Standard Debug produite sur `bb23145b86f68a3129c84016ce5a73a8dbabdc50`.

#### Corrections ciblées après revue

Sur `Pixel_8` avec la même candidate Android Standard Debug et Metro, la route introuvable composée avec `Screen` affiche le titre et le bouton de retour à 320 × 571 dp, texte à 200 %. L’appui ramène à la bienvenue. À la même taille et à 150 %, l’inscription accepte des saisies synthétiques valides dans les trois champs. Après défilement, l’appui sur Continuer avec le clavier ouvert et la case décochée ferme le clavier. L’arbre Android expose alors le message à côté de la case et celle-ci répond à l’appui. Les réglages de taille, de texte et de clavier ont été restaurés.

Dans la session Metro en cours, une exception synthétique avant l’initialisation a affiché le secours localisé. Un appui sur Réessayer a rétabli l’affichage du carrousel à l’étape 3/7. Le diagnostic a été retiré et le layout restauré octet pour octet. Le retrait du splash à froid n’a pas été rejoué lors de cet essai.

Les deux typechecks, ESLint, Prettier et 14 tests ciblés passent. Avec doubles, ils couvrent notamment le secours avec l’apparence sombre enregistrée, le retrait du splash, le réessai, la fermeture du bandeau et son retour d’appui jour et nuit. Le contraste calculé de la paire de couleurs du bandeau reste de 5,30:1 en clair et 6,92:1 en sombre lorsque les rôles sont inversés.

Cette observation Android Debug ne tranche pas la contribution propre d’`adjustResize`, de `KeyboardAvoidingView` ou de la mesure native. Les qualifications standard, lecteurs d’écran, collage natif, gestionnaires de mots de passe et mesures représentatives restent `NOT_RUN`. [Périmètre des qualifications standard](../../mobile-qualification-prerequisites.md#qualifications-standard-après-la-consolidation-de-bunny-ui)

#### Saisie de la date de naissance

Sur le même client Android Standard Debug avec Metro, le champ d’inscription présente le clavier numérique. La frappe de chiffres synthétiques insère les deux séparateurs et le neuvième chiffre est ignoré. Un retour arrière placé après une barre oblique franchit le séparateur. Le retour arrière suivant efface le chiffre adjacent. Deux corrections au milieu de la date ont abouti à la valeur attendue sans perdre le focus. Le réglage clavier initial a été restauré.

Les deux vérifications TypeScript, ESLint, Prettier et 20 tests ciblés passent. Les tests vérifient notamment la normalisation d’une valeur collée avec ou sans séparateurs, dont la date ISO complète, et la validation calendaire des dates invalides et bissextiles. Le menu natif de collage n’a pas été exercé pour cet essai. Les qualifications standard et les autres limites historiques conservent leur statut.

## J3-B.2 — Présentation de l’inscription après revue

Sur `Pixel_8` (API 37, x86_64), le SHA-256 de l’APK installé correspond à la candidate Standard Debug d’identité visuelle attestée ci-dessus. Avec Metro 8082, le parcours en français du carrousel au 4/7, le passage du clavier de l’e-mail au mot de passe, l’affichage et le remasquage avec conservation du focus, puis la réouverture sans les deux saisies synthétiques sont observés. La date de naissance, les conditions et Continuer sont indisponibles sur ce profil. Les échanges HTTPS du 5/7 restent `NOT_RUN` sur cette candidate.

## J3-D.1 — Candidate Standard Debug durable

Le développeur atteste la compilation locale du 19 décembre 2026 sur `151827a3f8cd8d8289768b4de2ff2e4b55df5717`, avec un worker Gradle en 5 min 39 s, suivie de l’inspection automatisée et de la publication. Le checkout dédié indique la révision approuvée. Le lockfile installé et les fichiers de configuration et d’outillage comparés concordent. Les métadonnées Gradle de la sortie Debug concordent avec l’identité et le code de version relevés dans l’APK. Le rapport v3 identifie le binaire par son empreinte. Le lien à la révision source repose sur le relevé du développeur et l’état du checkout producteur.

| Élément | Valeur |
| --- | --- |
| SHA-256 de `app.apk` | `64505592b3c1c3e7c380236ae6b0e76ae8aa19e1bac0b1ef3d76a0c8a0bec8ff` |
| Publication locale | `standard-64505592b3c1c3e7c380236ae6b0e76ae8aa19e1bac0b1ef3d76a0c8a0bec8ff` dans le cache Android, avec `app.apk` et `report.json` |
| Profil et identité | `standard`, `fr.bunnytalks.mobile`, Debug `x86_64`, version `0.1.0`, code `1` |
| SHA-256 du certificat signataire Debug | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |
| SHA-256 de la CA publique | `63e559f22d9048a8510500ac386a5ff8621b1ae51a40c74e0399d32b04b5230b` |
| Origine applicative native | `https://10.0.2.2:30443` |
| APK précédent à vérifier avant mise à jour | `8539bb8ac77b7ce812863a46b95cee67e9bf5f5461a849f1a5ab71c57f2df2a8` |

**Inspection statique `PASS`.** Le SHA recalculé et les champs du rapport concordent. La signature est valide. Le paquet, le signataire et le code de version correspondent à l’APK historique. Le manifeste associe la CA attendue au seul hôte `10.0.2.2` et fixe l’origine HTTPS du client natif. La politique réseau autorise explicitement le HTTP sur `127.0.0.1` pour Metro. L’APK ne contient ni bundle Hermes embarqué ni marqueur de bundle. Les DEX contiennent notamment les modules Font, SystemUI, SplashScreen, Localization, SecureStore, SQLite et ApplicationHttps. Les bibliothèques SQLite et Argon2id attendues sont présentes. Les quatre polices correspondent aux sources et les graisses inscrites sont 400, 600 et 700 selon la famille. Les icônes raster et le splash jour et nuit correspondent aux ressources historiques. Les XML d’icônes adaptatives, les couleurs des deux thèmes, les schémas URI, le portrait et `adjustResize` sont présents. Les permissions déclarées sont identiques à celles du précédent APK. Les règles déclarent l’exclusion de `SecureStore` pour la sauvegarde classique, le cloud et le transfert. Le DEX de `MainActivity` appelle `setRecentsScreenshotEnabled(false)` à partir de l’API 33, après l’enregistrement du splash et avant `ReactActivity.onCreate`.

**Installation `PASS`.** Le développeur atteste la mise à jour en place. Le relevé indépendant du seul `base.apk` installé confirme l’empreinte de cette candidate sur `Pixel_8`, `emulator-5554`, transport ADB `1`, Android API 37 `x86_64`.

**Banc et démarrage `PASS`.** `pnpm workspace:prepare` a actualisé les sorties. Le PostgreSQL de qualification 18.7 a démarré, puis les migrations gardées ont réussi. Une transaction en lecture seule avant démarrage a relevé zéro compte, inscription, profil, appareil, session, coffre, publication, opération et liaison d’amorçage. SMTP TLS a validé la CA et la boîte était vide. L’API a renvoyé `200` sur `/health/live` avec la CA depuis WSL et Windows, ce dernier avec curl OpenSSL. Sur `Pixel_8`, un `GET /health/live` sans autorisation ni donnée de compte a renvoyé `200` avec `status: ok` via le pont HTTPS natif de l’APK sur son origine compilée. Metro a servi `apps/mobile/index.ts` sur `8082` via la redirection ADB ciblée. Le lancement à froid de `MainActivity` a affiché l’action « Commencer ».

**Cycle Fast Refresh `PASS`.** Le client HMR était actif. Un événement de surveillance sur un fichier témoin temporaire vide, hors des routes, a déclenché deux appels à `update-done` dans le client Expo de la session Hermes de `Pixel_8`. Le témoin et le point de trace DevTools ont été retirés. Le PID `31380` et l’écran d’entrée ont été confirmés après le contrôle. Le second relevé SQL a conservé les neuf compteurs à zéro. PostgreSQL, SMTP, API et Metro ont été laissés actifs pour la recette.

**Observations encore `NOT_RUN`.** La recette personnelle, la validation graphique et ergonomique, un changement visuel après Fast Refresh, le rendu du splash, les effets de la protection du sélecteur d’applications et les captures ordinaires restent à observer. Les preuves historiques, les qualifications différées et les verrous d’activation gardent leur portée. Le lot `chore(mobile): prepare standard debug for product testing` est soumis à clôture définitive à l’issue du démarrage. [Recette J3-D.1](../../mobile-qualification-prerequisites.md#recette-utilisateur-et-socle-bunny-ui)
