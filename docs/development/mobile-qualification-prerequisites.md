# Qualification mobile — préparation et matrice

Ce guide prépare les qualifications synthétiques autorisées. Les décisions de sécurité sont portées par le [registre des limites](technical-watchpoints.md), les commandes quotidiennes par le [guide local](local-development.md) et les recettes des fournisseurs par le [guide HTTPS et Apple](native-https-foundation.md).

## Préparation du profil de qualification

Depuis la racine du dépôt sous WSL, créer le fichier privé uniquement s’il est absent.

```sh
export BUNNY_QUAL_ENV="$HOME/.config/bunny-talks/qualification/api.env"
(
  set -eu
  umask 077
  install -d -m 700 "$(dirname "$BUNNY_QUAL_ENV")"
  node --input-type=module <<'NODE'
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { serializeQualificationEnvironment } from './apps/api/scripts/local-env.mjs';
const secret = () => randomBytes(32).toString('hex');
const admin = secret();
const dev = secret();
const test = secret();
const registration = secret();
const login = secret();
const quota = secret();
const receipt = secret();
const smtp = secret();
if (new Set([admin, dev, test, registration, login, quota, receipt, smtp]).size !== 8) throw new Error('Synthetic secret collision');
const values = {
  POSTGRES_USER: 'bunny_admin', POSTGRES_DB: 'postgres', POSTGRES_PASSWORD: admin,
  BUNNY_DEV_PASSWORD: dev, BUNNY_TEST_PASSWORD: test,
  DATABASE_URL: `postgresql://bunny_dev:${encodeURIComponent(dev)}@127.0.0.1:15433/bunny_talks`,
  TEST_DATABASE_URL: `postgresql://bunny_test:${encodeURIComponent(test)}@127.0.0.1:15433/bunny_talks_test`,
  NODE_ENV: 'development', API_HOST: '127.0.0.1', API_PORT: '30443', API_TLS_MODE: 'https',
  REGISTRATION_ENABLED: 'true', REGISTRATION_SMTP_HOST: '127.0.0.1', REGISTRATION_SMTP_PORT: '2465',
  REGISTRATION_SMTP_SECURE: 'true', REGISTRATION_SMTP_USER: 'bunny_qualification',
  REGISTRATION_SMTP_PASSWORD: smtp, REGISTRATION_SMTP_FROM: 'qualification@example.test',
  REGISTRATION_HMAC_KEY: registration, LOGIN_ENABLED: 'true', LOGIN_HMAC_KEY: login,
  VAULT_BOOTSTRAP_ENABLED: 'true', VAULT_BOOTSTRAP_QUOTA_KEY: quota,
  VAULT_RECEIPT_ACTIVE_KEY_ID: 'qualification-1',
  VAULT_RECEIPT_KEYS: JSON.stringify([{ id: 'qualification-1', key: receipt }]),
};
const contents = serializeQualificationEnvironment(values);
writeFileSync(process.env.BUNNY_QUAL_ENV, contents, { flag: 'wx', mode: 0o600 });
NODE
)
```

Créer le fichier uniquement s’il est absent. Le fichier privé reste à cet emplacement entre les campagnes, y compris après suppression du volume. Les huit clés et mots de passe sont indépendants et restent hors des rapports.

Les services utilisent un PostgreSQL et un SMTP distincts du profil standard. Vérifier la cible, la propriété du volume et la disponibilité des ports 15433, 30443, 2465 et 8025 avant le démarrage. Générer la CA via `pnpm dev:tls init` lors de la préparation initiale. Conserver la CA et la configuration du profil entre les campagnes. [CA durable](local-development.md#ca-durable-et-renouvellement) · [Cycle de vie du volume](local-development.md#cycle-de-vie-du-postgresql-de-qualification)

Préparer PostgreSQL et la destination des migrations via les commandes gardées.

```sh
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm db:up --qualification
pnpm workspace:prepare
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api prisma:migrate --qualification
pnpm dev:smtp
# Dans un autre terminal
pnpm dev:api --qualification
```

La commande de migration applique le contrôle d’identité de la cible. Vérifier la vacuité après migration selon le cycle de vie du volume. La vérification nominale observe la santé HTTPS avec la CA publique et la boîte SMTP en mémoire. Les suites automatisées PostgreSQL se font à part sur la cible jetable de `pnpm check postgres`. [Validation PostgreSQL](postgresql-prisma-foundation.md#campagne-automatisée-postgresql)

## Exécuter sur une candidate identifiée

- **Android.** Pour les manipulations d’état, utiliser un AVD temporaire isolé dérivé de la configuration de `Pixel_8`. Relever le serial réel, le profil, le paquet, l’API/ABI, le certificat signataire et les empreintes construites puis installées. En qualification utiliser le bundle Hermes embarqué. Pour un contrôle visuel, réemployer le client Debug compatible avec Metro sur 8083 et l’entrée de diagnostic explicite. Le rendu Metro et Fast Refresh ne qualifient pas le binaire embarqué. [AVD et installation Windows](local-development.md#qualification-windows-sur-un-avd-temporaire)
- **iOS.** Vérifier les conditions du run hébergé et son SHA complet. Utiliser un simulateur privé et des données synthétiques. Le profil Initialization utilise son API et son PostgreSQL jetables ainsi qu’un récepteur de qualification indépendant. [Recette Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée) · [Reçu iOS](ios-initialization-https-preparation.md#cinquième-passage-codemagic)
- **Reprise et refus.** Faire un relevé avant interruption, confirmer l’arrêt du seul processus ciblé puis relancer sur un nouveau PID. Comparer les résultats visibles, le reçu et les effets persistants pertinents. Pour tout verdict de non-émission, prendre un témoin indépendant au récepteur. Conserver un état jetable dédié pour les manipuler. Un signal `ready` ou un résultat agrégé ne remplace pas le témoin préalable.

## Matrice minimale proposée pour E

La matrice ci-dessous conserve les scénarios proposés. Les périmètres acceptés, verdicts et reports figurent dans les [résultats E2](milestone-history.md#e2--qualification-android) et les [résultats E3](milestone-history.md#e3--qualification-apple). Pour un nouveau passage autorisé, identifier les SHA, les profils, les empreintes livrées et la portée des preuves réutilisées. Utiliser uniquement des comptes et des cibles jetables de qualification.

| Observation obligatoire proposée                               | Garantie, écart de preuve et niveau nécessaire                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS Initialization Release, deux runs Codemagic                | Produire et inspecter une seule candidate, puis réemployer le même arbre dans un run distinct. Comparer les provenances, les empreintes et les étapes de build. Le test local simule les services Codemagic et Apple. Seul le passage hébergé établit la récupération, l’installation et la chaîne effective.                                                                                                                                                                          |
| Même candidate iOS Initialization, une seule observation utile | Vérifier les exclusions Foundation du marqueur et du répertoire SQLite sur les chemins réellement créés, après fermeture et réouverture, puis la session conservée et la relecture du reçu sur un autre PID après perte de réponse. Exercer les trois refus explicites de l’état partiel avec le récepteur et les relevés communs. J2 établit le reçu sur sa candidate. Les doubles de B ne prouvent ni l’attribut effectivement appliqué ni la reprise sur les octets installés en E. |
| Android sur un AVD temporaire, APK applicable                  | Vérifier le manifeste fusionné, les deux XML de sauvegarde et l’isolation des profils concernés par l’inspection des APK. Sur Initialization, observer la perte de réponse après commit, le reçu sur un nouveau PID et les trois refus de l’état partiel selon les critères communs. Les sources Expo et les tests avec doubles ne prouvent pas les règles livrées ni le comportement de la composition installée. Les matrices TLS et Argon2 historiques gardent leurs périmètres.    |

Le rejeu iOS de l’oracle HIBP révisé reste un passage ciblé si le développeur le retient pour lever ce report. La requalification exhaustive des matrices historiques, la recréation de preuves CocoaPods sur un même binaire et les mesures de temps de transfert ne sont pas des conditions supplémentaires de cette matrice. Identifier séparément les scénarios de restauration par canal et appareil encore `NOT_RUN`. Les reports physiques, iOS 16.4 et le TLS déployé restent ouverts dans leurs périmètres. SEC-CRYPTO-002/003 et les conditions de l’ADR-003 restent applicables. [Registre](technical-watchpoints.md) · [Protection des états d’installation](mobile-architecture.md#ordre-des-protections-de-stockage)

### Conduite des observations en E

Les acceptations E2 et E3 précisent les observations effectivement établies et leurs limites. [Android E2](milestone-history.md#e2--qualification-android) · [Apple E3](milestone-history.md#e3--qualification-apple)

Utiliser le même récepteur et les mêmes critères sur Android et iOS, avec un compte neuf, une sauvegarde synthétique hors application et un PostgreSQL jetable dédié.

1. Relever les compteurs avant confirmation. Confirmer la sauvegarde et déclencher une seule activation. Le témoin HTTP publie `held` après commit alors que les en-têtes sont encore retenus. Le SQL doit montrer exactement une publication, une opération commise, un rattachement, un coffre et un appareil autorisé ainsi que les révisions, le rattachement et le condensat cohérents. Vérifier que la réponse est toujours retenue avant d’arrêter le seul processus identifié, puis attendre `heldClosedWithoutResponse=true`.
2. Relancer sur un PID différent avec la session d’origine. Récupérer le reçu côté serveur une fois, avec `exactReceipt=true` dans le témoin HTTP. Relire le reçu du journal local. Comparer les compteurs SQL à ceux du commit. L’activation reste unique et seul le premier accès au reçu émet `POST /v1/vault/bootstrap/receipt`.
3. Vérifier que la session d’origine est active, sans renouvellement en attente. Relever dans la base jetable l’échéance `Session.expiresAt` de la session indiquée par `held.originSessionId` et commencer avec une marge suffisante pour les trois tentatives. L’accès courant est émis pour dix minutes. Si la session change ou se renouvelle, les relevés de cette séquence ne permettent plus de conclure avec ce scénario. Arrêter l’application et mettre de côté la seule base de coordination. Relever l’arbre SQLite restant, le SQL et le témoin HTTP. Relancer avec la même identité et valider la session originale. Observer `partial`, puis tenter la création, la reprise par mot de passe et la récupération du reçu. Attendre respectivement `LOCAL_CONTEXT_ALREADY_EXISTS`, `LOCAL_CONTEXT_NOT_REOPENABLE` et `LOCAL_CONTEXT_REQUIRED`. Comparer les relevés. L’arbre SQLite et le SQL doivent être identiques. Sur le scénario actuel avec une session encore valide, le seul écart au récepteur doit être de quatre `GET /v1/session`, un pour la validation explicite et un pour chacune des trois opérations. Les témoins couvrent l’arbre SQLite, les lignes SQL sélectionnées et le trafic arrivé au récepteur. Les écritures dans Keychain ou Keystore et les émissions hors de ce périmètre restent hors preuve.

[Récepteur](../../apps/api/tests/support/initialization-receiver.mjs) · [Oracle SQL](../../apps/api/tests/support/initialization-state.sql)

- **iOS.** Après la reprise du reçu et l’arrêt confirmé, le pilote relève séparément via Foundation `isExcludedFromBackup` sur `Documents/session-installation-v2` et `Documents/SQLite`. Dans l’installation neuve, il exige un seul fichier de base cryptographique régulier, de taille positive multiple de 512, au nom dérivé du compte et de l’appareil de la session d’origine. Il relève la génération et l’échéance de cette session avant et après les refus. La comparaison de l’arbre SQLite inclut le contenu de la base. [Observateur](../../apps/mobile/qualification/ios/observe-ios-backup.swift) · [Pilote](../../apps/mobile/qualification/ios/run-ios-standard-runtime.py)
- **Android, APK livré.** Relever le SHA-256 installé avec le contrôle strict PowerShell et inspecter les mêmes octets. Avec Build Tools 37.0.0, utiliser `aapt dump xmltree "$APK" AndroidManifest.xml`, puis `aapt dump resources "$APK"` pour résoudre `fullBackupContent` et `dataExtractionRules`. Lire les deux XML référencés avec `aapt dump xmltree "$APK" res/xml/secure_store_backup_rules.xml` et la même commande pour `secure_store_data_extraction_rules.xml`. Confirmer le périmètre des préférences et l’exclusion de `SecureStore` en sauvegarde classique, cloud et transfert. [Profils et installation](local-development.md#qualification-windows-sur-un-avd-temporaire)
- **Android, scénario commun.** Utiliser l’APK Initialization HTTPS Debug avec la CA qu’il approuve et son origine embarquée. Après préparation des sorties ESM et vérification des ports 2465, 8025 et 30443–30445, lancer depuis la racine `BUNNY_API_PROFILE=qualification NODE_ENV=development NODE_EXTRA_CA_CERTS="$BUNNY_PUBLIC_CA" node --env-file "$BUNNY_E_ENV" apps/api/tests/support/initialization-receiver.mjs "$BUNNY_E_WORK"`. Le fichier privé configure le PostgreSQL jetable et le TLS. Le répertoire privé reçoit `http.json`. Exécuter `psql -XAtw -v ON_ERROR_STOP=1 -f apps/api/tests/support/initialization-state.sql` avec la connexion privée de cette même base.
- **Android, gestes de reprise.** Après arrêt confirmé du paquet sur le transport ADB identifié, déplacer par `run-as <paquet> mv` le fichier `files/SQLite/bunny-local-crypto-reservations.db` hors de `files/SQLite` dans le même bac à sable. Faire le premier relevé ci-dessous. Après **Valider la session originale** puis **Découvrir l’état local**, ressaisir l’identifiant du coffre original, le mot de passe et la clé synthétique sauvegardée. Choisir **Créer et initialiser le coffre** et attendre son refus. L’écran efface le champ à la fin de la tentative. Ressaisir le mot de passe synthétique d’origine, choisir **Reprendre avec le mot de passe**, puis **Récupérer le reçu à chaud ou à froid**. Confirmer l’arrêt avant le second relevé. Garder la base de coordination déplacée jusqu’à la fin des deux relevés.
- **Deux runs.** Préparer l’accès à l’artefact privé et au rapport producteur. Vérifier profil, empreinte et provenance avant l’installation. Le temps de transfert et la durée facturée sont des mesures informatives. [Réemploi Codemagic](native-https-foundation.md#réemployer-une-candidate-codemagic-entre-deux-exécutions)

#### Confinement réseau Initialization

Sur les deux plateformes, utiliser des requêtes témoins distinctes des sondes de l’application. Relever les compteurs `alternate` et `plaintext`, vérifier que chaque écouteur répond `witness` et que son compteur de connexions avance d’une unité. Le relevé suivant sert de référence pour les sondes applicatives. Les deux refus côté client et un écart nul sur **chacun** de ces compteurs sont requis. Une disponibilité ou une attribution incertaine empêche de conclure.

Sur Android, lorsque le récepteur est prêt, lancer les requêtes témoins depuis Windows sur la boucle locale que l’AVD atteint via `10.0.2.2`. Utiliser le certificat de qualification public accessible à Windows dans `$PublicCa` et un curl avec OpenSSL. En E2, le curl système avec Schannel s’est connecté à `alternate` puis a échoué au contrôle de révocation. Le curl de Git for Windows avec OpenSSL a validé le certificat et le nom de l’hôte.

```powershell
$Curl = Join-Path $env:ProgramFiles 'Git\mingw64\bin\curl.exe'
$env:CURL_SSL_BACKEND = 'openssl' # dans le terminal PowerShell de qualification
& $Curl --version
& $Curl --noproxy '*' --fail --max-time 5 --cacert "$PublicCa" --connect-to 10.0.2.2:30444:127.0.0.1:30444 https://10.0.2.2:30444/
if ($LASTEXITCODE -ne 0) { throw 'Témoin HTTPS indisponible.' }
& $Curl --noproxy '*' --fail --max-time 5 http://127.0.0.1:30445/
if ($LASTEXITCODE -ne 0) { throw 'Témoin HTTP indisponible.' }
```

Vérifier que `--version` indique OpenSSL. Après le relevé de référence, lancer le diagnostic du panneau Initialization seul. Attendre le succès de `/health/live` sur `https://10.0.2.2:30443`, puis les deux refus sur `30444` et `30445`. Comparer les compteurs du récepteur avant toute autre action. La référence E2 était `alternate=2` (connexion Schannel puis témoin OpenSSL) et `plaintext=1` (témoin HTTP). Les deux écarts étaient nuls pendant les sondes. Sur iOS, le pilote vérifie les témoins sur les mêmes ports via `localhost`, l’absence de réception sans la CA, puis un seul GET de session après son installation. Dans le rapport, vérifier que les deux compteurs valent déjà 1 au relevé `baseline` et qu’ils restent à 1 après les sondes.

#### Relevés SQLite Android

Depuis Bash sous WSL, créer un répertoire temporaire privé avec `umask 077` et `mktemp -d`. Pour chaque relevé, confirmer l’arrêt du processus et utiliser le même transport. En E2, le flux binaire direct de `adb.exe` a livré une archive illisible, de taille non multiple de 512, même avec `shell -T`. Créer l’archive avec Toybox dans le bac à sable de l’application, hors de `files/SQLite`, puis transférer son encodage Base64 et comparer les SHA-256.

Dans cet exemple, `$BUNNY_ADB_EXE` est le chemin WSL du client Windows, `$BUNNY_ANDROID_TRANSPORT` le transport vérifié, `$BUNNY_ANDROID_PACKAGE` le paquet Initialization et `$BUNNY_SQLITE_ARCHIVE` le fichier local distinct pour le relevé courant. Utiliser un nom inédit pour l’archive côté appareil dans le bac à sable jetable.

```sh
(
  set -e -o pipefail
  adb=("$BUNNY_ADB_EXE" -H 127.0.0.1 -P 5037 -t "$BUNNY_ANDROID_TRANSPORT")
  remote=.bunny-e2-sqlite-before.tar # utiliser .bunny-e2-sqlite-after.tar au second relevé
  "${adb[@]}" shell -n -T run-as "$BUNNY_ANDROID_PACKAGE" toybox test ! -e "$remote"
  trap '"${adb[@]}" shell -n -T run-as "$BUNNY_ANDROID_PACKAGE" toybox rm -f "$remote"' EXIT
  "${adb[@]}" shell -n -T run-as "$BUNNY_ANDROID_PACKAGE" toybox tar -cf "$remote" files/SQLite
  remote_sum=$("${adb[@]}" shell -n -T run-as "$BUNNY_ANDROID_PACKAGE" toybox sha256sum "$remote")
  "${adb[@]}" shell -n -T run-as "$BUNNY_ANDROID_PACKAGE" toybox base64 "$remote" \
    | tr -d '\r' | base64 --decode > "$BUNNY_SQLITE_ARCHIVE"
  local_sum=$(sha256sum < "$BUNNY_SQLITE_ARCHIVE")
  [[ ${local_sum%% *} == "${remote_sum%% *}" ]]
  size=$(stat -c %s -- "$BUNNY_SQLITE_ARCHIVE")
  (( size >= 1024 && size % 512 == 0 ))
  tail -c 1024 -- "$BUNNY_SQLITE_ARCHIVE" | cmp -n 1024 - /dev/zero
)
```

Exiger un statut nul pour chaque commande de collecte, une empreinte identique à celle calculée sur l’appareil et les deux blocs de fin à zéro. `shell -T` conserve le statut distant et stderr séparé. Avant extraction, contrôler avec `tar -tvf` la présence de la racine `files/SQLite` et uniquement de ses descendants, sous forme de chemins relatifs sans segment `..`, de type répertoire ou fichier régulier, sans doublons. Extraire dans un dossier privé vide et vérifier le code de sortie. Toujours avec l’application arrêtée, relever séparément via `run-as` l’inventaire complet avec `find files/SQLite -print`, distinguer les fichiers réguliers avec `find files/SQLite -type f -print` et relever le SHA-256 de chacun avec `sha256sum`. Vérifier les codes de sortie et rapprocher ces relevés des chemins, types et contenus extraits pour chaque archive. Vérifier en particulier le fichier `bunny-local-crypto-<scope>.db` de la session d’origine. `scope` est le SHA-256 hexadécimal du JSON compact `[accountId, deviceId]` en UTF-8. Exiger une taille positive multiple de 512 pour cette base.

Comparer les deux inventaires triés et le contenu de chaque fichier, y compris les éventuels fichiers annexes. Une différence de métadonnées de l’archive est sans effet sur cette comparaison. Un relevé dont la complétude reste indéterminée vaut `INCONCLUSIVE`. Après vérification, supprimer les deux archives, leurs extractions et les relevés intermédiaires du répertoire temporaire identifié. [Calcul du nom de la base](../../apps/mobile/src/vault/bootstrap/expo-local-store.ts)

Les prérequis, le budget et la récupération de la candidate entre les deux runs Apple sont définis dans la procédure E3. [Passage E3 sur Codemagic](native-https-foundation.md#passage-e3-sur-codemagic)

Les autorisations de build, l’inclusion éventuelle de HIBP et la matrice finale relèvent du développeur. Un simulateur ne démontre ni les restaurations par canal et appareil, ni l’énergie ou les performances physiques. Un verdict de campagne ne couvre que les observations effectivement étayées.

## Qualification différentielle Expo SDK 58

Réutiliser les vecteurs publics, le récepteur, l’oracle SQL, les scénarios E2/E3 et le protocole Argon2id. Les verdicts historiques restent des références sur leurs candidates Expo 57. Le changement de React Native, Hermes et des modules Expo exige de nouvelles candidates. Fingerprint `balanced` couvre notamment les modules npm par nom/version et les modules locaux par contenu. Le relevé `strict` inspecte davantage de sources natives installées. L’identité de la candidate, le profil, le digest des entrées qui inclut le lockfile et les patches côté Apple, les empreintes des binaires livrés et les relevés d’installation restent les critères de réemploi. [Vérification des entrées Apple](../../apps/mobile/qualification/ios/run-ios-standard-runtime.py) · [Préréglages Fingerprint](https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/)

### Candidates nécessaires au socle

- **Android Initialization HTTPS Debug x86_64.** Réutiliser le parcours existant pour un TLS valide et des refus représentatifs, le commit suivi d’une réponse interrompue, la reprise du reçu sur un autre PID, la réouverture SQLCipher, les refus d’état partiel et l’inspection des exclusions SecureStore. `run-as` fournit les témoins indépendants sur les fichiers et exige un APK débogable. La recette conserve le bundle embarqué, la CA limitée à l’origine du banc et l’exclusion de la variante Release. [Scénario commun](#conduite-des-observations-en-e)
- **Android Release minifié x86_64 de qualification Argon2id.** `synthetic-release` utilise le sélecteur Expo `synthetic`, le paquet dédié `fr.bunnytalks.mobile.cryptoqualification` et l’entrée `qualification/android/synthetic-entry.tsx` via `ENTRY_FILE`. Le panneau réutilise `DiagnosticsScreen`, `observeNativeLifecycle`, le vecteur V1 et le pont Expo Argon2. Son seul geste est la dérivation. Le parcours Initialization, le récepteur, la CA et les commandes de rechargement et d’abandon restent exclus du banc. [Entrée Android](../../apps/mobile/qualification/android/synthetic-entry.tsx) · [Protection JNI](native-argon2-qualification.md#protection-jni-avec-r8-sous-expo-58)
- **iOS Initialization Release arm64.** Réutiliser une seule candidate sur iPhone 17 simulé, iOS 26.5, et le pilote existant avec une CA synthétique. Constater le démarrage par scène, les relances sur d’autres PID, ATS et un refus TLS représentatif, la dérivation effective, la réouverture SQLCipher et les attributs Foundation sur les chemins réellement utilisés. Réutiliser le même scénario de réponse interrompue et les oracles serveur et locaux. Relever le retour au premier plan si le pilote ou l’observation sur le simulateur permet de l’attribuer à la scène. [Recette Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée)

### Préparer les recettes avant compilation

- **Android.** Utiliser un checkout sans projet généré et une installation pnpm complète dont le lock interne est identique au lock racine. Le template SDK 58 déclare Gradle `9.4.1`, AGP `9.2.1`, JDK `17`, plateforme `37`, Build Tools `37.0.0`, cible `36` et NDK `27.1.12297006`. AGP normalise le niveau `37` en `android-37.0`, identifiant effectivement publié dans le catalogue SDK. AGP demande Kotlin `2.2.10` tandis que le catalogue RN affiche `2.2.0`. L’autolinking Expo privilégie le Kotlin effectivement chargé. La recette installe CMake `3.22.1`. Une résolution imprévue de ReactAndroid depuis les sources expose son exigence CMake `3.30.5` et doit être expliquée avant de modifier la chaîne. Au premier passage autorisé, relever le Kotlin effectif et le classpath d’exécution Release pour `OkHttp`/`okhttp-urlconnection` `4.12.1`, `Okio` `3.16.4` et AndroidX Annotation. Le compagnon intercontextes Debug dépend des API ReactHost et Expo internes et d’une capture Perfetto active. Le vecteur Release utilise le panneau et le pont public. [Recette Android](../../apps/mobile/qualification/android/build-android.sh) · [Compatibilité AGP](https://developer.android.com/build/releases/agp-9-2-0-release-notes) · [Image Ubuntu 24.04](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
- **iOS.** Conserver Xcode `26.6` (`17F113`), le SDK simulateur `26.5` (`23F81a`) et les pins Ruby `4.0.10` et CocoaPods `1.17.0`. Préparer une destination simulateur disponible et un checkout sans dossier `ios` généré, car l’introspection Expo lit les plists présents. Contrôler le projet généré, `ENTRY_FILE`, `SceneDelegate` et le manifeste de scènes, les deux locks Pods, les flags SQLCipher et le lien du module HTTPS. Le pilote attend une carte Hermes plate, un seul link map arm64 et les fichiers sources d’Argon2Swift aux chemins connus. La phase JavaScript et la carte composée ont été reproduites sur Linux avec Hermes `260318099.0.5`, HBC `99`. Le run GitHub `49317198311` établit la compilation et l’exécution du bundle Initialization sur le simulateur retenu. [Preuves iOS SDK 58](evidence/ios-initialization-sdk58-49317198311/README.md) · [Pilote de production](../../apps/mobile/qualification/ios/ios_release.py) · [Image Codemagic](https://docs.codemagic.io/specs-macos/xcode-26-6/)

Après autorisation séparée de chaque passage, renseigner `QUALIFICATION_REPO`, `REVIEWED_BRANCH` et `REVIEWED_SHA` avec le dépôt, la branche et le SHA complet relu. Les recettes doivent être présentes sur la branche par défaut et sur la branche approuvée. Le profil Android Initialization exige `ANDROID_INITIALIZATION_CA_PEM` et seul le producteur de ce profil utilise la CA. Le pilote Apple prépare les services et le simulateur privés pour `build-and-observe`. [Déclenchements GitHub](https://docs.github.com/en/actions/managing-workflow-runs/manually-running-a-workflow) · [Recette Apple et option Codemagic](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée)

```sh
gh workflow run android-build.yml --repo "$QUALIFICATION_REPO" --ref "$REVIEWED_BRANCH" \
  -f reviewed_sha="$REVIEWED_SHA" -f profile=initialization-https
gh workflow run android-build.yml --repo "$QUALIFICATION_REPO" --ref "$REVIEWED_BRANCH" \
  -f reviewed_sha="$REVIEWED_SHA" -f profile=synthetic-release
gh workflow run ios-standard-runtime.yml --repo "$QUALIFICATION_REPO" --ref "$REVIEWED_BRANCH" \
  -f reviewed_sha="$REVIEWED_SHA" -f profile=initialization -f mode=build-and-observe
```

Les deux passages Android ont chacun un budget hébergé de 30 minutes et un worker Gradle. Le passage iOS Initialization a un budget de 35 minutes. Pour les dépôts privés, GitHub annonce 8 Go de RAM sur Ubuntu et 7 Go sur macOS arm64, avec 14 Go de SSD. Codemagic affiche 12 Go de RAM pour l’image Mac mini M2 retenue par son workflow. Relever l’espace libre pour le checkout, le store, le SDK et les sorties, puis conserver l’archive inspectée dès publication. La capacité, l’état de l’image attribuée et la durée réelle restent à observer au passage autorisé. [Capacité GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) · [Image Mac mini M2](https://docs.codemagic.io/specs-macos/xcode-26-6/)

### Preuves mutualisables et limites

Le calendrier courant des qualifications standard est suivi dans le pilotage. [Qualifications standard en fin de J3](current-milestone.md#qualifications-standard-en-fin-de-j3) · [Clôture de J3-A.1](milestone-history.md#clôture-définitive-de-j3-a1) · [Verrous d’activation](technical-watchpoints.md)

Produire les trois candidates sur le verrou final de maintenance. Une révision ultérieure doit tenir compte des entrées réellement embarquées et de la période de réemploi. Le pilote iOS compare aussi ce verrou pour une évolution qui ne touche que l’API. Une évolution du récepteur ou des dépendances serveur se vérifie sur les services concernés. La supervision extérieure aux candidates peut évoluer indépendamment tant qu’elle ne modifie pas leurs entrées. Ruby `4.0.10` est publié pour macOS arm64 et épinglé dans les recettes Apple. La première exécution Codemagic vérifiera le provisionnement effectif et la résolution Pods. [Maintenance finale](j1-b-quality-observability.md#finalisation-du-lot-de-maintenance) · [Avis Ruby](https://www.ruby-lang.org/en/news/2026/11/18/multiple-vulnerabilities-in-regexp-and-string/)

Les vecteurs, les oracles SQL et les preuves serveur indépendantes du binaire restent réutilisables. Les verdicts SDK 57 sur les entrelacements de contextes, la libération instrumentée et le réemploi des candidates gardent leur portée historique. Le rejeu complet HIBP, l’admission concurrente iOS sur la nouvelle composition, l’arrière-plan pendant le calcul, la défaillance réelle de libération, l’iOS minimum, le matériel physique, la restauration par canal et l’observation des futurs binaires standard restent `NOT_RUN` pour ce plan. Les seules nouvelles observations requises portent sur les garanties affectées retenues ci-dessus et sur les profils effectivement autorisés. [Campagnes Argon2id](native-argon2-qualification.md) · [Preuves E2/E3](milestone-history.md#e4-et-bilan-de-j2-bis)

### Qualifications standard après la consolidation de Bunny UI

En fin de J3, produire, après autorisation distincte pour chaque build, une candidate Android `standard-release` x86_64 et une candidate iOS `standard` Release arm64 pour simulateur à partir de la révision intégrée relue. Utiliser les recettes existantes. Sur iOS, le mode `build-and-observe` couvre le lancement, le PID, le chemin de l’exécutable et l’arrêt. Les scénarios d’interface nécessitent une observation de la même candidate sur une cible interactive compatible. [Recette Android](local-development.md#construire-un-apk-android) · [Runtime iOS](native-https-foundation.md#runtime-ios-standard-et-synthétique)

- **Avant installation.** Rattacher la provenance et le rapport à l’empreinte de chaque artefact. Contrôler le profil, l’identité, la signature applicable, l’ABI, les schémas URI, les ressources natives et l’isolation du graphe Hermes embarqué au moyen des inspections existantes.
- **Sur chaque candidate standard.** Observer le démarrage à froid, le retour au premier plan, les zones sûres et la navigation, y compris les liens directs et la page introuvable. Vérifier le retrait du splash, les variantes jour et nuit et le passage vers une préférence différente de l’apparence système. Sur Android Release, relever le déplacement latéral du symbole observé en Debug.
- **Clavier.** Avec des saisies synthétiques sur une fenêtre compacte, changer de champ avec le clavier ouvert, soumettre un champ invalide, puis soumettre avec les champs valides et les conditions non cochées. Vérifier la visibilité du champ actif, la fermeture du clavier, l’accès à l’erreur et à la case, la compensation et les éventuels sauts de défilement. Sur iOS, observer aussi l’ajustement des marges natives. Sur Android Release, confirmer `adjustResize` dans le manifeste fusionné et observer la combinaison actuelle avec `KeyboardAvoidingView`, la révélation du champ et sa mesure native. Cette observation établit le comportement de la combinaison. Pour attribuer un effet à un seul mécanisme, prévoir une comparaison ciblée en ne variant qu’un mécanisme à la fois. Toute suppression dépend d’une observation comparative et d’une décision de revue.
- **Champ de date.** Sur les deux plateformes, vérifier la saisie progressive au clavier numérique, les corrections intermédiaires, l’effacement au niveau des séparateurs, le remplacement d’une sélection et la stabilité du curseur. Exercer le collage natif avec et sans séparateurs, dans un champ vide et sur une sélection. Vérifier qu’un collage trop long ou l’ajout d’un neuvième chiffre conserve la valeur précédente.
- **Amorçage du premier appareil.** Sur les cibles dont le profil autorise le 6/7, vérifier la connexion ordinaire, l’accès depuis une connexion fraîche éligible, l’abandon et le retour au formulaire. Observer les changements de focus pendant une réponse en vol et le retour au premier plan pendant une opération protégée. Vérifier la sauvegarde explicite et le masquage de la clé. Interrompre avant la réservation, pendant la dernière transition d’un rejeu avec coffre ouvert, puis après émission sur des comptes synthétiques distincts. Relever les requêtes et ouvertures effectives, la revalidation après un refus du serveur et les effets durables avec les oracles existants. Relever séparément la protection réelle du sélecteur d’applications, les accès SQLCipher et le comportement du clavier. Les scénarios produit qui nécessitent un transport ou un coffre standard encore verrouillé restent `NOT_RUN`. [Portée de l’intégration J3-B.3](http-initial-device-bootstrap.md#intégration-j3-b3)
- **Verdicts.** Consigner le binaire, la cible, la version du système, le scénario et le résultat. Garder `NOT_RUN` pour les observations sans cible ou accès interactif. Les restrictions d’activation et les garanties existantes s’appliquent aux deux profils. La qualification physique et les mesures représentatives conservent leur périmètre. [Appareils et mesures](../product/roadmap.md#103-qualification-mobile-performance-et-autonomie)

#### Mesures physiques de J3-D

**Statut `NOT_RUN`.** Utiliser l’iPhone 13 mini du développeur et un Android modeste à sélectionner. Pour chaque appareil, identifier la candidate Release installable, son empreinte, l’OS, la version des outils, l’architecture et le profil autorisé. Confirmer l’observabilité du profil avant de réserver une mesure. Employer les mêmes données synthétiques, le même réseau et le même ordre de gestes. Relever luminosité, fréquence d’affichage, niveau de charge, état thermique et mode d’alimentation. Ramener l’appareil à un état comparable avant une répétition. Les verrous HTTPS et d’activation déterminent les parcours exécutables sur chaque cible. [Restrictions actives](technical-watchpoints.md#blocages-et-restrictions-dactivation)

1. **Repos.** Relever cinq minutes de référence avec l’application arrêtée et l’écran allumé dans les mêmes conditions. Relever cinq minutes sur la bienvenue immobile, puis cinq minutes avec l’application en arrière-plan et l’écran verrouillé. Utiliser une référence écran verrouillé de même durée pour cette dernière phase. Relever le trafic et les réveils pendant chaque fenêtre, séparément des événements de départ et de retour. Sur la connexion, distinguer la vérification initiale et l’intervalle d’attente qui la suit.
2. **Usage.** Démarrer avec un nouveau PID, ouvrir la connexion, saisir les données synthétiques, soumettre, puis refaire une prise de focus et un retour au premier plan avec une session valide sur les cibles autorisées. Vérifier également l’accès expiré à la demande et une réponse perdue suivie de la lecture du reçu, avec les fixtures et oracles existants si la cible les accepte. Réserver l’inscription et l’amorçage aux parcours intégrés qui auront reçu leur autorisation. Rejouer trois fois chaque séquence d’usage avec un état de départ équivalent. Relever chaque valeur et sa dispersion. [Scénarios et effets durables](http-sessions.md#session-logique-j1-d)
3. **Connexions.** Corréler les compteurs d’émission aux observations TCP/TLS disponibles sur le récepteur autorisé. Sur Android, comparer une demande rapprochée après environ 5 s d’inactivité et une après environ 35 s, avec la même origine, une génération encore valide et un chemin HTTP/1.1 qui conserve la connexion. Relever connexions réutilisées, nouvelles négociations, refus et reprises, en distinguant émission applicative et émission native. Garder le scénario d’interruption ou de fermeture anticipée séparé du nominal. [Politique de réemploi et de refus](mobile-application-http.md#état-dintégration)

| Mesure         | Android                                                                                                                                                          | iPhone 13 mini                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CPU et réveils | Trace système Perfetto, activité et réveils attribuables dans les intervalles définis                                                                            | Instruments Time Profiler pour les piles et temps CPU, trace système et Power Profiler pour les réveils exposés                                                                      |
| Mémoire        | `adb shell dumpsys meminfo fr.bunnytalks.mobile` au départ, après le parcours et après stabilisation, avec le pic si la trace le permet                          | Instruments Allocations et VM Tracker, empreinte et pic processus, puis stabilisation                                                                                                |
| Fluidité       | Frame Timeline si disponible, ou `adb shell dumpsys gfxinfo fr.bunnytalks.mobile framestats` sur les mêmes gestes                                                | Instruments Animation Hitches, temps de présentation et retards pendant les mêmes gestes                                                                                             |
| Réseau         | Deltas `adb shell dumpsys netstats detail` par UID quand disponibles, compteurs du récepteur et négociations observables                                         | Instruments Network Connections, compteurs du récepteur et négociations observables                                                                                                  |
| Stockage       | E/S de la trace système si attribuables, taille des données avant et après dans les réglages de l’application                                                    | Instruments File Activity, volume d’E/S et évolution de l’espace attribué si disponible                                                                                              |
| Énergie        | Power Profiler avec ODPM si la cible expose les rails. Mesurer les deltas sur les fenêtres de référence et d’usage et relever séparément les réveils disponibles | Instruments Power Profiler si disponible sur la cible, référence comparable. Employer une capture autonome pour observer sommeil et réveils lorsque l’attachement Xcode les perturbe |

Relever aussi la latence de bout en bout, le nombre de dérivations visibles et les écritures ou reçus vérifiables. Utiliser les témoins Argon2id existants dans leur périmètre et conserver `NOT_RUN` pour une mesure inaccessible sur la composition cible. Relever l’énergie dans un passage séparé des traces coûteuses, à durée et état comparables. Si l’Android modeste ne fournit pas de mesure d’énergie suffisante, garder cette mesure à `NOT_RUN` sur ce modèle. Une éventuelle mesure sur un autre appareil porte son propre verdict. Les captures réseau restent limitées aux métadonnées et aux compteurs avec les fixtures synthétiques. [Argon2id physique](native-argon2-qualification.md#appareils-physiques) · [Trace système Android](https://developer.android.com/topic/performance/tracing) · [Commandes Android](https://developer.android.com/tools/dumpsys) · [Power Profiler Android](https://developer.android.com/studio/profile/power-profiler) · [Instruments Apple](https://developer.apple.com/documentation/xcode/improving-your-app-s-performance/) · [Fluidité iOS](https://developer.apple.com/documentation/xcode/improving-app-responsiveness/) · [Connexions iOS](https://developer.apple.com/documentation/foundation/analyzing-http-traffic-with-instruments) · [Power Profiler Apple](https://developer.apple.com/documentation/xcode/measuring-your-app-s-power-use-with-power-profiler)

### Observer Argon2id après R8

Après autorisation, utiliser un AVD temporaire x86_64, API 37, dérivé de `Pixel_8` et la recette PowerShell `-Profile synthetic-release -Qualification -Api 37` et l’empreinte producteur indépendante. Relever le manifeste non débogable, le signataire, le bundle Hermes et le SHA-256 de l’APK effectivement installé. Vérifier le SHA-256 de `configuration.txt` et de `mapping.txt` contre les champs `r8` du rapport. Dans la configuration fusionnée, chercher les clauses AndroidX qui conservent les cibles `@Keep`. Consulter le mapping puis examiner tous les `classes*.dex` de ce même APK au moyen de `dexdump` 37.0.0. Le descripteur attendu est `Lcom/lambdapioneer/argon2kt/ByteBufferTarget;`, avec le champ d’instance `byteBuffer` de type `Ljava/nio/ByteBuffer;`. `readelf --dyn-syms --wide` sur `lib/x86_64/libargon2jni.so` doit montrer les points d’entrée `nativeArgon2Hash` et `verifyJniByAddingOne` employés par le vecteur. [Installation gardée](local-development.md#qualification-windows-sur-un-avd-temporaire)

Lancer `.MainActivity` sur le transport vérifié, relever le PID et activer deux fois **Observer une dérivation native**, en attendant et en relevant **OK : Dérivation native : conforme** avant le second geste, puis une seconde fois dans le même PID. Le panneau compare la sortie au vecteur V1 et conserve le résultat de la dernière action. Ce passage observe le KDF puis sa réadmission ordinaire sur le binaire minifié. La concurrence, le rechargement, l’abandon, la libération instrumentée et la mesure physique restent `NOT_RUN` pour cette candidate. Réinstaller ou réobserver ces mêmes octets tant que le profil, les entrées de build, la cible et les empreintes correspondent.

## Portée des preuves Android antérieures

J2-D.2 a établi le reçu après réponse interrompue au pont natif, la reprise entre PID et les refus d’origine côté client sur sa candidate. Les anciennes observations du stockage, de l’affichage et de la reprise du banc sont conservées dans ce fichier à la révision de clôture J2. E2 établit les observations des APK hébergés dans son propre périmètre. Les restaurations par canal restent à établir. [Preuve J2-D.2](j2-crypto-foundations.md#j2-d22--qualification-native-android) · [Acceptation E2](milestone-history.md#e2--qualification-android)
