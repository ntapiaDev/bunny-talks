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

Cette création est non destructive : si le fichier existe déjà, arrêter et conserver son état. Ne pas déplacer cette configuration vers `/tmp`; la persistance des mots de passe est nécessaire tant que le volume PostgreSQL existe. Après génération, les huit clés/mots de passe sont indépendants et ne doivent pas être copiés dans un rapport.

Les services utilisent un PostgreSQL et un SMTP distincts du profil standard. Vérifier la cible, la propriété du volume et la disponibilité des ports 15433, 30443, 2465 et 8025 avant le premier démarrage. Générer la CA via `pnpm dev:tls init` après création du fichier privé. Conserver cette CA avec la configuration du profil et les mots de passe du volume. [CA durable](local-development.md#ca-durable-et-renouvellement) · [Profils et ports](local-development.md#démarrer-et-arrêter-une-session)

Préparer PostgreSQL et la destination des migrations via les commandes gardées.

```sh
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm db:up --qualification
pnpm workspace:prepare
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api prisma:migrate --qualification
pnpm dev:smtp
# Dans un autre terminal
pnpm dev:api --qualification
```

La commande de migration applique le contrôle d’identité de la cible. La vérification nominale observe la santé HTTPS avec la CA publique et la boîte SMTP en mémoire. Les suites automatisées PostgreSQL se font à part sur la cible jetable de `pnpm check postgres`. [Validation PostgreSQL](postgresql-prisma-foundation.md#campagne-automatisée-postgresql)

## Exécuter sur une candidate identifiée

- **Android.** Utiliser l’AVD de qualification avec des données jetables pour les manipulations d’état. Relever le serial réel, le profil, le paquet, l’API/ABI, le certificat signataire et les empreintes construites puis installées. En qualification utiliser le bundle Hermes embarqué. Pour un contrôle visuel, réemployer le client Debug compatible avec Metro sur 8083 et l’entrée de diagnostic explicite. Le rendu Metro et Fast Refresh ne qualifient pas le binaire embarqué. [AVD et installation Windows](local-development.md#qualification-windows-sur-un-avd-dédié)
- **iOS.** Vérifier les conditions du run hébergé et son SHA complet. Utiliser un simulateur privé et des données synthétiques. Le profil Initialization utilise son API et son PostgreSQL jetables ainsi qu’un récepteur de qualification indépendant. [Recette Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée) · [Reçu iOS](ios-initialization-https-preparation.md#cinquième-passage-codemagic)
- **Reprise et refus.** Faire un relevé avant interruption, confirmer l’arrêt du seul processus ciblé puis relancer sur un nouveau PID. Comparer les résultats visibles, le reçu et les effets persistants pertinents. Pour tout verdict de non-émission, prendre un témoin indépendant au récepteur. Conserver un état jetable dédié pour les manipuler. Un signal `ready` ou un résultat agrégé ne remplace pas le témoin préalable.

## Matrice minimale proposée pour E

La matrice ci-dessous conserve les scénarios proposés. Les périmètres acceptés, verdicts et reports figurent dans les [résultats E2](milestone-history.md#e2--qualification-android) et les [résultats E3](milestone-history.md#e3--qualification-apple). Pour un nouveau passage autorisé, identifier les SHA, les profils, les empreintes livrées et la portée des preuves réutilisées. Utiliser uniquement des comptes et des cibles jetables de qualification.

| Observation obligatoire proposée                               | Garantie, écart de preuve et niveau nécessaire                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS Initialization Release, deux runs Codemagic                | Produire et inspecter une seule candidate, puis réemployer le même arbre dans un run distinct. Comparer les provenances, les empreintes et les étapes de build. Le test local simule les services Codemagic et Apple. Seul le passage hébergé établit la récupération, l’installation et la chaîne effective.                                                                                                                                                                          |
| Même candidate iOS Initialization, une seule observation utile | Vérifier les exclusions Foundation du marqueur et du répertoire SQLite sur les chemins réellement créés, après fermeture et réouverture, puis la session conservée et la relecture du reçu sur un autre PID après perte de réponse. Exercer les trois refus explicites de l’état partiel avec le récepteur et les relevés communs. J2 établit le reçu sur sa candidate. Les doubles de B ne prouvent ni l’attribut effectivement appliqué ni la reprise sur les octets installés en E. |
| Android sur l’AVD de qualification, APK applicable             | Vérifier le manifeste fusionné, les deux XML de sauvegarde et l’isolation des profils concernés par l’inspection des APK. Sur Initialization, observer la perte de réponse après commit, le reçu sur un nouveau PID et les trois refus de l’état partiel selon les critères communs. Les sources Expo et les tests avec doubles ne prouvent pas les règles livrées ni le comportement de la composition installée. Les matrices TLS et Argon2 historiques gardent leurs périmètres.    |

Le rejeu iOS de l’oracle HIBP révisé reste un passage ciblé si le développeur le retient pour lever ce report. La requalification exhaustive des matrices historiques, la recréation de preuves CocoaPods sur un même binaire et les mesures de temps de transfert ne sont pas des conditions supplémentaires de cette matrice. Identifier séparément les scénarios de restauration par canal et appareil encore `NOT_RUN`. Les reports physiques, iOS 16.4 et le TLS déployé restent ouverts dans leurs périmètres. SEC-CRYPTO-002/003 et les conditions de l’ADR-003 restent applicables. [Registre](technical-watchpoints.md) · [Protection des états d’installation](mobile-architecture.md#ordre-des-protections-de-stockage)

### Conduite des observations en E

Les acceptations E2 et E3 précisent les observations effectivement établies et leurs limites. [Android E2](milestone-history.md#e2--qualification-android) · [Apple E3](milestone-history.md#e3--qualification-apple)

Utiliser le même récepteur et les mêmes critères sur Android et iOS, avec un compte neuf, une sauvegarde synthétique hors application et un PostgreSQL jetable dédié.

1. Relever les compteurs avant confirmation. Confirmer la sauvegarde et déclencher une seule activation. Le témoin HTTP publie `held` après commit alors que les en-têtes sont encore retenus. Le SQL doit montrer exactement une publication, une opération commise, un rattachement, un coffre et un appareil autorisé ainsi que les révisions, le rattachement et le condensat cohérents. Vérifier que la réponse est toujours retenue avant d’arrêter le seul processus identifié, puis attendre `heldClosedWithoutResponse=true`.
2. Relancer sur un PID différent avec la session d’origine. Récupérer le reçu côté serveur une fois, avec `exactReceipt=true` dans le témoin HTTP. Relire le reçu du journal local. Comparer les compteurs SQL à ceux du commit. L’activation reste unique et seul le premier accès au reçu émet `POST /v1/vault/bootstrap/receipt`.
3. Vérifier que la session d’origine est active, sans renouvellement en attente. Relever dans la base jetable l’échéance `Session.expiresAt` de la session indiquée par `held.originSessionId` et commencer avec une marge suffisante pour les trois tentatives. L’accès courant est émis pour dix minutes. Si la session change ou se renouvelle, les relevés de cette séquence ne permettent plus de conclure avec ce scénario. Arrêter l’application et mettre de côté la seule base de coordination. Relever l’arbre SQLite restant, le SQL et le témoin HTTP. Relancer avec la même identité et valider la session originale. Observer `partial`, puis tenter la création, la reprise par mot de passe et la récupération du reçu. Attendre respectivement `LOCAL_CONTEXT_ALREADY_EXISTS`, `LOCAL_CONTEXT_NOT_REOPENABLE` et `LOCAL_CONTEXT_REQUIRED`. Comparer les relevés. L’arbre SQLite et le SQL doivent être identiques. Sur le scénario actuel avec une session encore valide, le seul écart au récepteur doit être de quatre `GET /v1/session`, un pour la validation explicite et un pour chacune des trois opérations. Les témoins couvrent l’arbre SQLite, les lignes SQL sélectionnées et le trafic arrivé au récepteur. Les écritures dans Keychain ou Keystore et les émissions hors de ce périmètre restent hors preuve.

[Récepteur](../../apps/api/tests/support/initialization-receiver.mjs) · [Oracle SQL](../../apps/api/tests/support/initialization-state.sql)

- **iOS.** Après la reprise du reçu et l’arrêt confirmé, le pilote relève séparément via Foundation `isExcludedFromBackup` sur `Documents/session-installation-v2` et `Documents/SQLite`. Dans l’installation neuve, il exige un seul fichier de base cryptographique régulier, de taille positive multiple de 512, au nom dérivé du compte et de l’appareil de la session d’origine. Il relève la génération et l’échéance de cette session avant et après les refus. La comparaison de l’arbre SQLite inclut le contenu de la base. [Observateur](../../apps/mobile/qualification/ios/observe-ios-backup.swift) · [Pilote](../../apps/mobile/qualification/ios/run-ios-standard-runtime.py)
- **Android, APK livré.** Relever le SHA-256 installé avec le contrôle strict PowerShell et inspecter les mêmes octets. Avec Build Tools 36.0.0, utiliser `aapt dump xmltree "$APK" AndroidManifest.xml`, puis `aapt dump resources "$APK"` pour résoudre `fullBackupContent` et `dataExtractionRules`. Lire les deux XML référencés avec `aapt dump xmltree "$APK" res/xml/secure_store_backup_rules.xml` et la même commande pour `secure_store_data_extraction_rules.xml`. Confirmer le périmètre des préférences et l’exclusion de `SecureStore` en sauvegarde classique, cloud et transfert. [Profils et installation](local-development.md#qualification-windows-sur-un-avd-dédié)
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

## Portée des preuves Android antérieures

J2-D.2 a établi le reçu après réponse interrompue au pont natif, la reprise entre PID et les refus d’origine côté client sur sa candidate. Les anciennes observations du stockage, de l’affichage et de la reprise du banc sont conservées dans ce fichier à la révision de clôture J2. E2 établit les observations des APK hébergés dans son propre périmètre. Les restaurations par canal restent à établir. [Preuve J2-D.2](j2-crypto-foundations.md#j2-d22--qualification-native-android) · [Acceptation E2](milestone-history.md#e2--qualification-android)
