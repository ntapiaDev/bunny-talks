# Qualification expérimentale Android d’Argon2id natif

État au 14 novembre 2026 : résultat expérimental sur un émulateur Android 17/Hermes, fournisseur non approuvé pour la production. Les API du coffre utilisent désormais ce fournisseur dans un diagnostic expérimental par injection explicite ; la qualification complète reste ouverte. Aucun test iOS ou sur appareil physique n’a été réalisé.

## Distribution examinée

L’archive npm exacte `@sonnetstationsolutions/expo-argon2@0.1.1`, publiée le 10 juin 2026, possède l’intégrité SHA-512 `teVgoTRTF0UFRAKY+aid9HFXV5RXLrNnYD4ujFOW8K3BpvMgoXXEuM6hpn+iFy7YCVU76LIkaw5qO1vniq/eOw==`. Le registre indique le commit `ade6778b937d473dd744e2c2476746dbc19a14aa` ; le tag Git `v0.1.1` pointe sur ce commit. Les fichiers communs de l’archive npm et de ce commit correspondent octet pour octet. Les fichiers JavaScript et déclarations générés dans `build/` ne figurent pas dans l’archive source Git : leur examen ne constitue pas une reconstruction reproductible. Le registre annonce des signatures et une attestation, dont la chaîne n’a pas été vérifiée.

Le manifeste ne déclare aucune dépendance npm de production ; il déclare un script `prepare`, mais aucun script `preinstall`, `install` ou `postinstall`. L’installation de qualification a utilisé `--ignore-scripts`. Le package contient des sources natives et résout ses bibliothèques natives par Gradle et CocoaPods.

Le package et son code Android utilisent une licence MIT ; `argon2kt` annonce MIT et Argon2 PHC Apache-2.0 ou CC0. L’inventaire complet des licences transitives et les binaires distribués ne sont pas audités. Aucun audit indépendant du fournisseur n’a été établi ; les recherches d’avis GitHub sur le package npm et l’artefact Maven n’ont rien retourné, ce qui ne prouve pas l’absence de vulnérabilités. Les métadonnées Android et le podspec indiquent encore `0.1.0` dans la publication npm `0.1.1`. Sur Android le code correspondant au commit a été compilé et exécuté ; sur iOS le podspec référence un tag dérivé de sa version et `Argon2Swift ~> 1.0.4`, ce qui nécessite une vérification préalable de résolution et de provenance.

Android référence `com.lambdapioneer.argon2kt:argon2kt:1.6.0`. L’AAR résolu a pour SHA-256 `38a145241b70a0ad1d0af10732394428f46106e637c2e946a63e2afd7dd3b5d2` ; son `libargon2native.so` x86_64 et celui de l’APK ont tous deux le SHA-256 `89d0c70653791539ac67e0f1ad123d49c0fbd8986f7775bf108e7dbc7d21e2d2`. Son POM déclare notamment Kotlin stdlib JDK8 1.8.21, appcompat 1.7.0 et core-ktx 1.13.1 ; la résolution finale des dépendances transitives peut différer. Le module est autolié dans la liste Expo générée. La compilation `:app:assembleDebug` a réussi après Prebuild.

Le code Kotlin transmet effectivement le parallélisme demandé à `Argon2Kt`. Le pont encode les octets en Base64, créant des chaînes immuables et des copies supplémentaires. Des validations et décodages précèdent le `finally` natif : certains échecs précoces ne nettoient donc pas explicitement les buffers déjà créés. La sortie native n’est effacée qu’après conversion Base64 réussie ; Swift ne garantit pas l’effacement de ses copies. Le fournisseur expose une fonction Expo asynchrone ; aucune annulation réelle n’a été démontrée. L’adaptateur masque les détails d’erreur et efface au mieux ses propres tableaux temporaires ; JavaScript, le pont et les bibliothèques peuvent en garder des copies.

## Résultats historiques du diagnostic isolé

Avant l’intégration au coffre, le diagnostic isolé exécutait quatre vecteurs publics courts, puis un seul calcul complet par instance de fournisseur. Les entrées courtes contiennent des octets nuls et des séquences UTF-8 composées et décomposées distinctes ; le sel est non trivial. Les résultats attendus ont été calculés avec Noble 2.4.0 et Argon2 de Node. Sur l’émulateur, les quatre vecteurs ont réussi en 934 ms au total. Le calcul complet Argon2id 65536 Kio, 3 passes, parallélisme 4, version 19, sel 16 octets et sortie 32 octets a réussi en 166 ms. Le résultat brut et la sortie HKDF-SHA-256 avec le domaine V1 correspondent octet pour octet aux valeurs de référence ; le même vecteur complet a été comparé directement entre Noble sous Node et `node:crypto`. Les vecteurs indépendants du coffre existants demeurent distincts de cette expérience.

Un minuteur JavaScript de 100 ms a observé un passage, avec un intervalle maximal de 109 ms, pendant l’essai complet. Cette observation limitée ne mesure ni fluidité de rendu ni comportement de tous les appareils. Les instantanés `dumpsys meminfo` autour du lancement indiquent respectivement PSS 323019 et 314413 Kio et RSS 466764 et 458844 Kio ; ce ne sont pas des pics et ils incluent tout le processus de développement. Un seul essai ne constitue pas un benchmark ni une démonstration de tenue mémoire. Aucun calcul Noble coûteux n’a été relancé sous Hermes.

## Limites historiques avant l’intégration au coffre

L’ancien adaptateur du diagnostic isolé impose les paramètres complets ou un profil court explicitement réservé aux vecteurs publics, sans repli automatique. Il refuse les opérations simultanées et une deuxième tentative complète **par instance** ; cela ne constitue pas une limite globale entre instances ni entre autres appels natifs. Un redémarrage recrée cette instance. Une attente interrompue n’annule pas le calcul natif. Les erreurs d’allocation sont fermées et masquées, mais leur comportement réel et la stabilité sous pression mémoire restent à qualifier.

À cette étape historique, il restait à soumettre à revue une injection explicite de fournisseur sans état global mutable, qui conserve les API et formats V1, puis tester les vecteurs et chemins d’échec dans les deux environnements. Établir une limite de concurrence applicable à toute l’application. Qualifier Android physique, contraintes mémoire et interruption, puis iOS, CocoaPods, architectures et cycle de vie. Examiner les licences et vulnérabilités transitives, la provenance des binaires et les limites du pont. En cas de défaut bloquant, examiner un module Expo interne fondé sur une bibliothèque native reconnue ou un autre fournisseur audité ; ne pas affaiblir le profil ni utiliser silencieusement Noble sous Hermes. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts.

## Intégration expérimentale dans les API du coffre

Une intégration explicite est désormais disponible pour revue. `Argon2idProvider.derive` accepte les octets exacts et un objet de paramètres V1 figé ; la sortie doit être un nouveau tableau de 32 octets. Un dernier argument optionnel sur les fonctions mot de passe et de composition du coffre sélectionne ce fournisseur. Les anciens appels restent compatibles et utilisent Noble ; l’application mobile transmet explicitement son fournisseur natif. Les créations, ouvertures et vérifications internes du réenveloppement reçoivent toutes ce même fournisseur. Aucun import Expo n’est ajouté à `crypto-backup`. Les erreurs du fournisseur deviennent `CRYPTO_UNAVAILABLE`, sans publication partielle ni repli vers Noble.

La composition applicative crée au chargement du module un coordinateur unique et un fournisseur natif partagé, indépendants des remontages React. Le fournisseur est transmis explicitement aux consommateurs du coffre. Il refuse immédiatement les opérations concurrentes, sans file d’attente. Plusieurs fournisseurs recevant ce même coordinateur partagent le verrou ; un test utilise deux instances distinctes et une promesse native suspendue. Le verrou n’est libéré que dans le `finally` de la promesse réellement terminée. Il n’existe aucune API d’annulation ni timeout déclenchant un nouvel essai. Les futurs consommateurs doivent utiliser le fournisseur de cette composition ; créer volontairement un autre coordinateur contournerait cette politique. Le partage dure pendant la vie du module JavaScript ; un rechargement complet du runtime recrée la composition. Le garde historique `fullAttempted` reste réservé au diagnostic isolé et ne sert pas au coffre.

Le nouveau diagnostic est une suite d’étapes demandées manuellement. Il limite les dérivations à 16 par contrôleur et s’arrête au premier échec. Ses secrets sont exclusivement des constantes publiques de test ; la source déterministe est exclusivement réservée à la création de la fixture publique d’interopérabilité. Les réenveloppements utilisent l’aléa natif. La publication finale est conservée dans `bunny.native-vault.diagnostic.v1` via SecureStore, sans modifier les stores OpenE2EE ou ceux du diagnostic historique. Une publication déjà présente n’est pas écrasée. Une reprise partielle ou un échec laisse les éléments disponibles pour investigation. Le statut « nouveau contrôleur » de l’interface ne prouve pas à lui seul un nouveau processus : l’essai décrit ci-dessous a bien utilisé `am force-stop`, vérifié l’absence de PID, puis relancé l’application.

La fixture `native-vault-v1.json` a été créée et ouverte par les API Node/Noble. Android a ensuite créé exactement la même publication, comparée octet pour octet. Cela établit la compatibilité de cette publication Android vers Node, en plus de l’ouverture native de la fixture indépendante `account-vault-v1.json` Node vers Android. Les vecteurs bruts Argon2id/HKDF de l’essai isolé restent les références de dérivation ; cette nouvelle qualification porte sur les API composées, pas sur un nouveau format.

| Étape Android                                | KDF | Durée de l’opération |
| -------------------------------------------- | --: | -------------------: |
| Création et vérifications internes           |   2 |              1021 ms |
| Ouverture mot de passe                       |   1 |               438 ms |
| Ouverture récupération                       |   0 |                37 ms |
| Réenveloppement depuis l’ancien mot de passe |   3 |               926 ms |
| Vérification des deux accès                  |   1 |               724 ms |
| Réenveloppement depuis la récupération       |   2 |               853 ms |
| Manifest et deux accès finaux                |   1 |               375 ms |
| Refus des mauvais secrets et contexte        |   1 |               392 ms |
| Ouverture du vecteur indépendant Node        |   1 |               527 ms |
| Persistance isolée                           |   0 |               145 ms |
| Deux accès après arrêt forcé                 |   1 |              1131 ms |

Les deux réenveloppements comparent exactement le contenu chiffré et l’enveloppe de récupération avant et après. Les ouvertures authentifient le manifest. Les instantanés avant création et après reprise indiquent PSS 320741 / 318622 Kio, RSS 465704 / 462648 Kio. Ils ne sont ni des pics ni une mesure des allocations Argon2id. Le minuteur JS de 50 ms a progressé durant les opérations coûteuses (par exemple 14 passages pendant la création) ; le bouton de réactivité a reçu un appui autour du lancement de création. La précision de ces observations ne permet pas de garantir la fluidité des images ou les performances sur appareil physique.

Aucune modification native n’a nécessité de reconstruire l’APK : cette expérience utilise le Development Build contenant déjà le module 0.1.1. Les formats, domaines, paramètres, AAD et compteurs V1 n’ont pas changé. L’intégration demeure expérimentale ; iOS, appareils physiques, pression mémoire, audit indépendant, SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts.

## 3C3 — parcours nominal 003 et observation 002

### Parcours 003 rapporté par le développeur

L’essai utilise l’AVD vierge `Bunny_Talks_Qualification_003` (Android API 37, x86_64), le même serveur de qualification et l’APK Initialization HTTPS Debug avec Hermes embarqué. SHA-256 de l’APK `fea36e11226481f49fe94e013e2e52470362d1e1f96802f2886049d098df2b6a` et du bundle Hermes `32122261e34e060387203443684bdc5fac8dabec1cf8a81ca3b7647bc34530df`. Le compte 003 utilise un nouveau mot de passe synthétique de 24 caractères hexadécimaux aléatoires.

| Étape                                  | Observation                                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Inscription, connexion et validation   | `account-created`, `needs-validation`, `active`                                                                                    |
| Découverte, création et abandon        | `none`, `local-attempt-open`, puis redécouverte du coffre persistant                                                               |
| Reprise par mot de passe et activation | `local-attempt-open`, puis `committed · server`                                                                                    |
| Reçu à chaud puis à froid              | `committed · local-journal` dans les deux cas, après arrêt complet du processus pour le contrôle à froid, sans ressaisie de secret |

Sur ce binaire et cet AVD, le parcours démontre la reprise du coffre par mot de passe, l’activation et la persistance du reçu sur un redémarrage de processus. Les performances, la consommation énergétique, les appareils physiques, iOS, les builds Release et l’aptitude à la production restent hors de cette preuve. La reprise par clé sur 003 n’a pas été rapportée. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts.

### PostgreSQL 003 — relevé du 2 décembre 2026

Sur la base de qualification persistante `127.0.0.1:15433`, une transaction `REPEATABLE READ READ ONLY` terminée par `ROLLBACK` a confirmé un compte vérifié, une inscription terminée, un appareil autorisé et non révoqué et une session active au moment du relevé. La session référence cet appareil du même compte.

Un seul état de coffre, une seule publication, un seul reçu `COMMITTED` de type `initial-publication` et un seul rattachement au premier appareil ont été observés. La publication active référence le même compte et le même coffre. L’empreinte calculée sur la publication correspond à l’empreinte stockée et à celle du reçu. Le format, la génération et les révisions du stockage, du vérificateur de mot de passe, du contenu et des deux enveloppes valent tous `1`. La publication référence aussi la révision `1` du vérificateur. Le reçu attendait une révision de stockage absente et celle du vérificateur à `1`, et confirme les deux révisions à `1`. Aucun doublon ni état partiel observé pour 003 dans cet instantané. Le contrôle a restitué uniquement des compteurs et des statuts.

### Observation 002

Sur l’AVD original, la création a atteint `local-attempt-open`, puis l’activation a échoué avec `ACCESS`. Après abandon et redécouverte `ready-without-operation`, le mot de passe fourni a de nouveau été refusé. L’APK ensuite utilisé pour 003 a précisé `ACCESS · AUTHENTICATION_FAILED` sur 002. La clé de récupération a rouvert le coffre. Le contrôle indépendant de la publication existante avec Argon2id de Node a renvoyé `NODE_AUTHENTICATION_FAILED` selon le développeur.

Le contrôle natif sur l’APK antérieur (`7e143a1f62375624e4fc5fcb2ad0486fc1130fcf46d655a2baccf2ef73f9451d`) a obtenu deux résultats Kotlin/JNI conformes au vecteur public V1 dans un processus distinct. Les tests Node du coffre et de la reprise SQLCipher ont vérifié l’ouverture par mot de passe exact, le refus des mauvais secrets et la reprise par récupération. L’examen du champ Android et du reducer n’a relevé aucune normalisation explicite. Les octets saisis à la création de 002 demeurent inconnus. Une erreur de copier-coller est plausible et reste une hypothèse. Aucun défaut cryptographique expliquant 002 n’a été démontré. Surveiller ce symptôme lors des prochaines qualifications. Le compte et le coffre 002 restent conservés.

Le développeur rapporte que l’API n’avait pas été redémarrée lors du `HTTP_NETWORK` pendant la revalidation. L’appel suivant a atteint le contrôle local du coffre. Ce résultat est distinct du refus d’ouverture et ne remet pas en cause la qualification D5. L’essai par profil Android secondaire a été abandonné après un écran noir persistant, en préservant les données du profil original. [Preuve D5](android-https-idle-qualification.md#qualification-finale-d5-acceptée)

### Validation métier de la candidate consolidée — 003 et 004

Le build local `pnpm android:build initialization-https` a publié `$HOME/.cache/bunny-talks/android/initialization-https.apk` le 2 décembre 2026. SHA-256 de l’APK `824118a82317bc6843a258b302becb1a8b07fd1f989c88a8fb3a3837f203f2e3` et du bundle Hermes `0a15a74d5e5c584aa76314dfba03b40a1d20f6effe82f380f57fb57669420078`. L’inspection confirme Debug x86_64, le bundle embarqué, la politique TLS et le même certificat signataire et la même CA que sur 003. Les bibliothèques Hermes et Argon2id comparées sont identiques. Le build active SQLCipher et les sections ELF de SQLite ne diffèrent que par l’identifiant de build. La bibliothèque `libexpo-modules-core.so` recompilée diffère aussi dans ses sections de code et de données. Les APK comparés étaient `initialization-https-003-original.apk` et `initialization-https-3c3-reference.apk`. Les deux ont été retirés lors du nettoyage après clôture. La [candidate 3C4](mobile-qualification-prerequisites.md#résultats-de-la-candidate-embarquée) demeure la référence métier conservée.

Le développeur confirme le reçu `committed · local-journal` sur 003 après mise à jour sans effacement, ainsi que les résultats suivants sur une installation vierge de cette candidate sur `Bunny_Talks_Qualification_004` (API 37, x86_64).

| Étape                                | Observation                                                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Inscription, connexion et validation | Inscription et connexion réussies, session `active`                                                                                |
| Découverte, création et abandon      | `none`, `local-attempt-open`, puis `ready-without-operation`                                                                       |
| Reprise par mot de passe             | `ACCESS` avec un mauvais mot de passe, puis `local-attempt-open` avec le bon                                                       |
| Activation                           | `INVALID_INPUT` avec une mauvaise clé de récupération, puis `committed · server` avec les bons secrets                             |
| Reçu à chaud puis à froid            | `committed · local-journal` dans les deux cas, après arrêt complet du processus pour le contrôle à froid, sans ressaisie de secret |

Aucune anomalie inattendue n’a été rapportée sur 004. Les campagnes 003 et 004 n’ont pas reproduit l’observation 002. L’hypothèse d’une erreur de copier-coller reste plausible et non démontrée. La portée de la validation reste limitée au parcours décrit sur l’émulateur Android Debug.

### PostgreSQL 004 — relevé du 2 décembre 2026

Le même relevé que pour 003, en transaction `REPEATABLE READ READ ONLY` sur `127.0.0.1:15433` terminée par `ROLLBACK`, confirme un compte vérifié, une inscription terminée, un appareil autorisé et non révoqué et une session active liée à cet appareil. Un état de coffre, une publication active et un reçu `COMMITTED` de type `initial-publication` sont cohérents entre eux, avec un rattachement au premier appareil. Les révisions initiales et la génération sont à `1`. Le reçu attendait une révision de stockage absente et la révision `1` du vérificateur de mot de passe. Les références et les empreintes concordent. Aucun doublon ni état partiel n’a été observé pour 004.

### Clôture du contrôle Initialization HTTPS sur 004

Le 2 décembre 2026, le développeur a exécuté les cinq contrôles sur `Bunny_Talks_Qualification_004` (API 37, x86_64), avec la candidate Debug Initialization HTTPS identifiée ci-dessus et la CA durable. L’application a affiché `__DEV__ = false` et le succès de `/health/live`, puis les quatre refus attendus. Le reçu est resté accessible avec `committed · local-journal`. La revue indépendante de la dernière révision et les cinq contrôles sont acceptés.

Les deux relevés originaux ont été relus. Avant l’invocation, `overflow=false`, zéro événement HTTP et cinq connexions TCP de précontrôle (1 à 5) fermées sans octets reçus ni TLS établi. Après l’invocation, `overflow=false`, les cinq connexions initiales sont identiques et trois nouvelles connexions sont fermées.

| Connexion    | Preuve côté fixture                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| 6, `unknown` | `receivedBytes=true`, `tls=null`, zéro HTTP                                                                          |
| 7, `wrong`   | `receivedBytes=true`, TLS 1.3 établi côté fixture, zéro HTTP                                                         |
| 8, `A`       | TLS 1.3, un unique GET HTTP/1.1 vers `/v1/https-qualification/standard-json/redirect/307/host`, réponse 307 terminée |

Aucune nouvelle connexion ni réception HTTP vers `B` ou `C`. Le GET ne portait ni Bearer ni cookie et présentait `requestNoStore=true` et `requestedCoding=identity`. Le refus du HTTP clair couvre la garde du transport applicatif. La synthèse conserve les empreintes des relevés temporaires d’origine, `before.json` SHA-256 `0ccb0e88bc1e37317b5b257a3a59ea93ea97eb9a0deb76988dc9b3b76852ab5b` et `after.json` SHA-256 `27f375d18927d687994f142a44d0d1ed0884f499edb6470e972ba77f577cd40e`. [Protocole de la fixture](mobile-qualification-prerequisites.md#qualification-native-du-trajet-https-et-des-refus-tls)

3C3 est clôturé pour les parcours et les contrôles décrits sur Android Debug en émulation. D5 reste accepté dans son périmètre historique. La résilience au-delà des scénarios exécutés, iOS, les appareils physiques, Release, les performances et la consommation énergétique restent à qualifier. OpenE2EE et le coffre V1 restent expérimentaux. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants avant production. La cause des plantages WSL signalés pendant les builds reste indéterminée. [Preuve D5](android-https-idle-qualification.md#qualification-finale-d5-acceptée) · [Règles de stabilité WSL](local-development.md#construire-un-apk-android)
