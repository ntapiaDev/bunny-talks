# Prérequis de qualification mobile

Le workspace demande Node 24.7 à 24.x et pnpm 10.34.9. Le manifeste mobile fixe Expo 57.0.25, React Native 0.86.3, React 19.2.3, expo-sqlite 57.0.3 et expo-secure-store 57.0.4. Le Development Build intègre Hermes, SQLCipher via le plugin Expo SQLite, SecureStore et les modules natifs. Préparer les packages depuis la racine avec `pnpm -r --if-present build`. Sur Android, utiliser le SDK et le JDK compatibles et confirmer le nom de l’AVD à partir du serial ADB de la session. Sur iOS, les workflows Apple définissent la matrice macOS/Xcode et produisent des rapports limités à leur simulateur. Le minimum déclaré est iOS 16.4. Son exécution reste à vérifier.

Pour le démarrage courant, la CA durable et les builds, utiliser le [guide de développement local](local-development.md). Les sections 3C2-A et 3C2-B documentent l’inventaire, les choix et les constats de leurs campagnes.

## Étape 3C2 — préparation de l'environnement

L'écran de qualification hôte est intégré au profil Android `initialization` existant (`fr.bunnytalks.mobile.cryptoinitialization`) et partage ce profil avec le banc crypto antérieur. Le jalon 3C1 ne configure aucun endpoint ni environnement serveur. Pour 3C2, vérifier et préparer dans cet ordre, sans réutiliser le Pixel_8 ou les environnements de qualification B1/3B :

### 3C2-A — inventaire observé et choix acceptés (28 novembre 2026)

Cette passe n'a démarré ni arrêté de service, conteneur, base, SMTP, API, Metro ou émulateur. Aucun fichier `.env` privé n'a été lu ou affiché. Le noyau observé est WSL2 (`6.18.58.1-microsoft-standard-WSL2`, x86_64) ; Node `24.22.2`, pnpm `10.34.9`, Docker Compose CLI `5.7.0`, OpenJDK `17.0.21.1`, Android platform-tools/ADB `37.0.1`, `sdkmanager` et `avdmanager` existent dans WSL. Le SDK WSL contient platform `android-36` et build-tools `35.0.0`/`36.0.0`; la commande `emulator` est absente et `avdmanager list avd` ne trouve aucun AVD dans le profil WSL.

Les limites d'accès sont observées, pas assimilées à l'état de la machine complète : `docker info` est refusé par permission sur `/var/run/docker.sock`; `ss -ltn` ne peut ouvrir le socket netlink; le lancement du serveur ADB échoue à créer son socket local; `cmd.exe`/PowerShell via WSL échoue avec `UtilBindVsockAnyPort`. `/mnt/c` est monté, mais le pont vers Windows et l'ADB Windows ne sont donc pas vérifiés. Aucun port n'est déclaré libre ou occupé sur la seule base de ces échecs. PostgreSQL local n'est pas sondable depuis cette exécution (`pg_isready` absent et inspection des sockets restreinte). Le relevé Windows fourni par le développeur via `netsh interface ipv4 show excludedportrange protocol=tcp` ne montre aucune exclusion pour 15432, 15433, 30443, 2465 ou 8025. Cela ne prouve ni la disponibilité actuelle ni la réservation effective de ces ports.

L'utilisateur rapporte, dans l'historique existant de `current-milestone.md`, que `pnpm db:up` a réussi le 28 novembre dans son WSL habituel avec les authentifications des rôles admin, dev et test. Cela ne révèle pas si Compose a recréé le conteneur. La tentative de lecture seule de Compose depuis Codex est restée refusée.

La revue indépendante accepte 3C2-A dans son périmètre d'inventaire et de choix techniques. Preuves manuelles rapportées pour le 29 novembre, depuis les terminaux habituels du développeur : dans WSL, projet Compose `bunny-talks`, conteneur `bunny-talks-postgres-1`, image `postgres:18.7`, créé il y a 11 jours, état `Up` et `healthy`, publication `127.0.0.1:15432` vers `5432/tcp`, volume `bunny-talks_bunny_postgres_data`. Aucun écouteur TCP observé sur 15433, 30443, 2465 ou 8025. Dans Windows, `emulator.exe` et `adb.exe` existent dans le SDK; seul AVD `Pixel_8`; ADB voit `emulator-5554`, état `device`, cible `sdk_gphone64_x86_64`, `transport_id 3`. Parmi les ports vérifiés, seul 15432 est observé en écoute, sur `127.0.0.1`.

Ces résultats sont des observations manuelles séparées des refus d'accès Codex décrits ci-dessus. L'absence d'écoute sur les ports proposés ne démontre pas leur réservation possible, l'absence de plages Windows exclues ni le trajet réseau WSL/Windows/AVD. Aucune permission, aucun groupe système et aucune configuration WSL/Windows n'ont été modifiés. Pixel_8 reste hors cible.

#### PostgreSQL pour 3C3/3C4

Conserver le projet et le volume permanents `bunny-talks` / `bunny-talks_bunny_postgres_data` sur `127.0.0.1:15432`. Proposer un second projet dédié `bunny-talks-3c2-qualification`, un volume physique distinct `bunny-talks-3c2-qualification-data` et le port `127.0.0.1:15433`. Réutiliser l'image `postgres:18.7`, `compose.yaml`, `01-provision.sh` et les mêmes identités logiques `bunny_admin`, `bunny_dev`, `bunny_test`, avec des mots de passe distincts, uniquement synthétiques et propres à cette instance. Les bases restent strictement séparées en dev (`bunny_talks`) et test (`bunny_talks_test`), sans connexions croisées.

Le Compose de qualification historique (`compose.qualification.yaml`) choisit un port dynamique, porte l'étiquette `bunny45a=temporary` et le volume `bunny45a-qualification-data`; il ne convient donc pas à la persistance requise pour 3C3/3C4. Prévoir un petit overlay Compose dédié, au port fixe 15433 et au nom de volume stable. Étendre `db-up.mjs` et `migrate-local.mjs` avec un mode explicitement nommé dont la liste blanche accepte seulement le projet/volume dédiés, `127.0.0.1:15433`, `bunny_dev` et `bunny_talks` pour les migrations. Ne pas élargir à une destination quelconque. Le flux normal permanent reste inchangé sur 15432. Les suites existantes acceptent déjà une cible locale `bunny_test`/`bunny_talks_test` et vérifient le rôle, la version 18.7 et l'absence d'accès à la base dev ; leur URL de test utilisera le port 15433.

Séparer le fichier de configuration qualification du `apps/api/.env` permanent. `server.mjs`, `migrate-local.mjs`, `prisma.config.ts` et les suites HTTP/persistance utilisent la sélection commune `BUNNY_API_ENV_FILE`; sans cette variable, le comportement permanent historique reste inchangé. La sélection qualification est limitée à `$HOME/.config/bunny-talks/qualification/api.env`, hors dépôt, avec répertoire privé et fichier utilisateur en mode `0600`. Les conflits d'environnement hérités (destinations DB, variables `POSTGRES_*`, secrets applicatifs, variables fonctionnelles `REGISTRATION_*`, `LOGIN_*`, `VAULT_*`, paramètres TLS et confiance Node) refusent le chargement. Un processus qui hérite du marqueur `qualification` relit et valide le fichier explicitement sélectionné. Les marqueurs Vitest indiquent le contexte d'exécution. L'exception SQL exige la destination de `TEST_DATABASE_URL` sur 15433 avec le rôle `bunny_test`, la base `bunny_talks_test` et un schéma jetable `test_<uuid>`. Les fixtures HTTP restent sur loopback, hors port HTTPS 30443. La fixture SMTP compilée utilise son propre écouteur TLS loopback et sa propre CA au lancement du processus. Une simple substitution de `NODE_ENV=test` ou une URL dev ne neutralise pas HTTPS. Le fichier absent, inaccessible ou autrement localisé échoue sans repli sur le `.env` permanent.

Les commandes cibles, après mise en place et autorisation, seront :

```sh
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm db:up --qualification
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api prisma:generate
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api prisma:validate
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api prisma:migrate --qualification
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api test:persistence
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api test:http
```

Cette séquence est préparée pour l'après-revue, pas exécutée pendant 3C2-B. `db-up.mjs` vérifie le Compose résolu, le conteneur et le volume dédiés et les ports avant `up`, puis authentifie les trois identités SQL et leurs séparations. Le script de migration vérifie à nouveau l'identité Docker/volume puis le rôle SQL, les ACL, la base et la version avant le `migrate deploy` interne gardé. Aucun `migrate reset`, `migrate dev`, remplacement d'identifiants ni suppression de volume n'est autorisé.

3C2-B réutilise `compose.yaml` et `apps/api/prisma/local-init/01-provision.sh`; l'overlay persistant unique `apps/api/tests/support/compose.qualification-persistent.yaml` porte le volume stable et remplace la publication permanente grâce à `!override`. L'overlay historique jetable reste intact. `local-env.mjs`, `db-up.mjs` et `migrate-local.mjs` appliquent les profils exacts et la liste blanche; aucune destination libre n'est acceptée.

Commandes prévues après revue/autorisation et après l'ajout des gardes dédiés :

```sh
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm db:up --qualification
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api prisma:generate
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api prisma:validate
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api prisma:migrate --qualification
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api test:persistence
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" pnpm --filter @bunny-talks/api test:http
BUNNY_API_ENV_FILE="$HOME/.config/bunny-talks/qualification/api.env" docker compose --env-file "$HOME/.config/bunny-talks/qualification/api.env" -f compose.yaml -f apps/api/tests/support/compose.qualification-persistent.yaml -p bunny-talks-3c2-qualification stop
```

Avant d'écrire, vérifier le nom du projet, le volume, le port publié et la destination SQL du script; tout écart refuse le démarrage/la migration. `stop` conserve conteneur et volume. Ne pas ajouter `-v` à `down` et ne pas réutiliser la commande de migration standard sur le port expérimental sans son contrôle explicite.

#### HTTPS expérimental et API

Le transport métier mobile existant réutilise OkHttp sur Android, impose HTTPS, validation TLS native et nom d'hôte, refuse les redirections et applique ses limites. Historique 3C1 avant J1 : l'hôte était accessible sous `__DEV__` sur Android. J1 autorise le profil explicite `initialization` indépendamment de `__DEV__`, tout en limitant l'origine à `https://10.0.2.2:30443` sur Android. 3C2-B ajoute un mode HTTPS explicite avec le serveur Nest natif, sans reverse proxy. Le profil qualification refuse les paramètres autres que `127.0.0.1:30443`, `API_TLS_MODE=https` et les deux chemins cert/clé. Nest conserve les contrôles HTTP déjà installés; aucune route HTTP additionnelle ni repli après échec TLS.

Réutiliser `apps/mobile/qualification/https/certificates.sh` uniquement dans le flux historique déjà exécuté; la passe 3C2-C ne régénère ni ne renouvelle ces certificats. Ne copier que la CA publique dans le profil Android `initialization`; garder la clé privée et les autres certificats hors dépôt. La proposition initiale d'utiliser uniquement `debug-overrides` est abandonnée : Android ajoute ces ancres à toutes les configurations Debug. La configuration 3C2-C utilise plutôt un `domain-config` pour l'hôte exact `10.0.2.2`, cleartext interdit partout, et l'APK Debug de qualification n'est pas un Release standard. Le XML fixture HTTPS existant autorise HTTP vers `10.0.2.2` pour les essais de redirection; ne pas le réutiliser tel quel. L'API préparée écoute uniquement `127.0.0.1:30443` dans WSL; l'origine AVD visée est `https://10.0.2.2:30443`. Windows a déjà confirmé `TcpTestSucceeded=True` vers `127.0.0.1:30443`; cela vérifie seulement le point d'entrée Windows, pas le trajet AVD ni TLS.

Pour garder le parcours reproductible, construire un APK **Debug** dédié avec bundle Hermes embarqué `--dev false`, puis le démarrer sans Metro. Utiliser les deux variables de profil `BUNNY_CRYPTO_QUALIFICATION=initialization` et `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization`, l'identifiant existant et l'origine HTTPS. Aucun réglage de confiance ni autorité privée ne doit entrer dans l'APK standard ou Release. Avant les secrets synthétiques, vérifier sur l'AVD dédié le succès avec CA/nom attendus, le refus d'une CA inconnue, le refus d'un mauvais nom, l'absence de route HTTP et les ports d'écoute attendus.

#### Inscription, SMTP et compromission

Activer explicitement en développement `REGISTRATION_ENABLED`, `LOGIN_ENABLED` et `VAULT_BOOTSTRAP_ENABLED`. Le profil préparé fixe `API_HOST=127.0.0.1`, `API_PORT=30443`, `API_TLS_MODE=https`, le couple `API_TLS_CERT_FILE`/`API_TLS_KEY_FILE`, `DATABASE_URL`/`TEST_DATABASE_URL` sur le port 15433, et SMTP `127.0.0.1:2465` en TLS. Les identifiants et clés synthétiques sont indépendants. `BUNNY_API_ENV_FILE` sélectionne le fichier privé durable. Le mobile utilisera `EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN` ainsi que les deux variables du profil `initialization`. Garder l'hôte de liaison local et l'origine HTTPS qualification.

Le contrôle `PwnedPasswords` reste actif et n'a pas d'option de désactivation : une inscription réelle appelle `https://api.pwnedpasswords.com/range/<5 premiers caractères SHA-1>`, avec `Add-Padding`, délai borné, redirections refusées et échec fermé. La campagne doit utiliser un mot de passe synthétique et autoriser cette sortie HTTPS précise; seule la donnée dérivée transmise est le préfixe hexadécimal de cinq caractères, plus les métadonnées réseau. Sans accès, l'inscription échoue fermée et la campagne s'arrête. Ne pas substituer une liste courte, une réponse factice ou un faux succès. Aucun appel externe n'a été fait pendant la préparation.

Les tests possèdent un serveur `smtp-server` éphémère en mémoire, TLS vérifié et authentification factice. 3C2-B ajoute un récepteur de qualification de développement sur `127.0.0.1:2465` avec consultation JSON sur `127.0.0.1:8025`; la preuve reste en mémoire, bornée à 32 messages, 64 Kio/message et 1 Mio au total. Authentification, nom de serveur et TLS restent vérifiés avec l'autorité expérimentale explicitement chargée dans le processus (`NODE_EXTRA_CA_CERTS`); aucun `rejectUnauthorized=false`, log de message, fichier de preuve, compte réel ou fournisseur de production. La séquence métier demeure demande → lecture de la preuve synthétique → finalisation → login → session → amorçage.

Cette proposition de 3C2-A a été remplacée par la procédure statique 3C2-C ci-dessous : init Gradle limité à `debug`, confiance CA par hôte, cleartext interdit, bundle Hermes embarqué avec `__DEV__=false` confirmé au runtime, et lancement sans Metro. La configuration fixture TLS historique reste séparée car elle autorise le cleartext vers `10.0.2.2`.

#### Android, commandes d'inventaire utilisateur et suite

L'inventaire WSL ne voit aucun AVD et ne fournit pas `emulator`; il ne permet pas d'inspecter les AVD Windows. Observation historique rapportée par le développeur : Windows n'avait alors qu'un AVD, `Pixel_8`. Le serial courant `emulator-5554` avait été résolu en ce nom par `adb emu avd name`; le serial n'est pas une identité permanente. WHPX 10.0.19045 installé et utilisable, et l'image déjà installée `android-37.0/google_apis_playstore/x86_64`. Aucune image API 37 Google APIs sans Play Store n'a été observée. Proposition initiale ensuite remplacée : créer `Bunny_Talks_Qualification_API_37` avec 4 cœurs, 4 Gio de RAM et 8 Gio de stockage. Configuration réellement rapportée pour l'AVD dédié utilisé lors de J1 : 2 CPU, 4 Gio de RAM et 10 Go de stockage. Cette configuration observée est la référence de la campagne déjà exécutée. L'image Google Play évitait un téléchargement supplémentaire, le SDK 36 restait le niveau de compilation et Pixel_8 était préservé.

L'image Google Play ne permet pas `adb root` car elle est signée avec une clé de release. Aucun contrôle prévu pour 3C2-C ne nécessite root : `adb emu avd name`, `getprop`, `toybox nc`, `adb install`, `run-as` sur notre APK debuggable, `pm path` et l'extraction de son APK sont des opérations shell/ADB ordinaires. Si une commande réelle retourne un refus de permission, consigner précisément cette commande et son résultat comme `NOT_RUN`; ne pas activer root, changer d'image ou proposer un contournement dans cette passe. Dans Android Studio, choisir l'image déjà installée; si un bouton/indicateur de téléchargement apparaît, arrêter plutôt que télécharger une image différente. Ne créer ni démarrer aucun AVD pendant la préparation 3C2-C.

Le terminal Windows habituel est nécessaire pour observer les ports, AVD et ADB Windows, et pour valider le pont vers WSL. Commandes consultatives exactes (aucune ne démarre l'émulateur) :

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
Get-Item "$Sdk\emulator\emulator.exe", "$Sdk\platform-tools\adb.exe"
& "$Sdk\emulator\emulator.exe" -list-avds
& "$Sdk\platform-tools\adb.exe" devices -l
```

Instruction opérationnelle historique rédigée avant J1. L'AVD dédié a depuis été créé et utilisé. Pour une session ultérieure, relever son identité avec `adb emu avd name` et le serial courant, puis le démarrer explicitement avec `& "$Sdk\emulator\emulator.exe" -avd Bunny_Talks_Qualification_API_37`, puis contrôler son démarrage avec `& "$Sdk\platform-tools\adb.exe" devices -l`. L'installation ultérieure ciblera ce serial explicite uniquement; Pixel_8 ne sera jamais la valeur de serial.

Depuis le terminal WSL habituel, l'inspection Compose en lecture seule est :

```sh
docker compose --env-file apps/api/.env -f compose.yaml -p bunny-talks ps
ss -ltn
```

`ps` identifie le service sans afficher la configuration résolue ni les mots de passe. En 3C2-A, aucun `up`, `stop`, migration ou commande de volume n'a été exécuté. L'état rapporté du développeur et la limite Docker de Codex sont consignés séparément.

La préparation 3C2-B utilisait des certificats temporaires sous `/tmp`, créés avec `umask 077`. La recette historique couvre des certificats de sept jours avec les SAN `10.0.2.2`, `127.0.0.1` et `localhost`. La [procédure TLS courante](local-development.md#ca-durable-et-renouvellement) décrit la CA durable et le renouvellement du certificat serveur.

3C2-B a préparé l’instance PostgreSQL isolée, la sélection des variables dédiées, NestJS HTTPS et le récepteur SMTP local. La [clôture 3C2-C](#clôture-technique-3c2-c) consigne les validations Android ultérieures sur l’AVD dédié. Pixel_8, ses applications et ses données B1/3B restent hors du périmètre de la campagne.

Les constats manuels précédents documentent 3C2-A et restent distincts des observations Codex. Le relevé Windows ultérieur des exclusions de ports est négatif pour les cinq ports listés, mais leur réservation effective reste à vérifier. 3C2-A est accepté. La clôture 3C2-B conserve les résultats opérationnels transmis séparément ci-dessous; les rapports historiques ne sont ni modifiés ni requalifiés.

Contrôle de propreté : 3C2-A — obligatoire, aucun; recommandé, conserver l'overlay historique jetable; facultatif, aucun. 3C2-B — obligatoire, aucun; recommandé, vérifier après revue que l'overlay persistant reste l'unique profil dédié; facultatif, aucun. Aucune preuve, dépendance ou expérimentation historique n'a été supprimée.

L'export Metro historique de 3C1 vérifie uniquement la résolution JavaScript, sans APK ni appareil. Aucun endpoint HTTPS ni environnement PostgreSQL de qualification 3C2 n'a été configuré ou démarré pendant l'inventaire. L'état Compose reste non observé depuis Codex; le succès antérieur de `pnpm db:up` est rapporté par l'utilisateur. Aucun nouvel identifiant d'application ou profil n'est requis.

Le parcours nominal 3C3 est [clôturé](native-argon2-qualification.md#clôture-du-contrôle-initialization-https-sur-004). La [matrice 3C4](#matrice-3c4) réunit les résultats acceptés de résilience et de maîtrise des ressources.

## Clôture acceptée 3C2-B

La revue indépendante accepte la préparation, les corrections G1–G6 et H1–H3 et les résultats opérationnels transmis par le développeur. Le jalon est accepté pour la qualification serveur locale. Les confirmations du développeur, les sorties qu'il a directement transmises et les vérifications précédentes de Codex sont distinguées ci-dessous. Les services locaux et les tests d'intégration ne qualifient ni la production, ni le transport mobile, ni l'E2EE.

### PostgreSQL, Prisma et tests d'intégration

Le développeur confirme avoir créé la configuration privée avec les permissions requises, démarré la base dédiée via les gardes, authentifié les rôles et vérifié l'isolation. Les sorties Compose transmises indiquent deux instances `postgres:18.7` saines : `bunny-talks-postgres-1` sur `127.0.0.1:15432` et `bunny-talks-3c2-qualification-postgres-1` sur `127.0.0.1:15433`. Le conteneur permanent existait depuis douze jours au moment du relevé; son volume est préservé.

Prisma 7.10.1 a généré le client, validé le schéma et appliqué avec succès la migration gardée `prisma:migrate --qualification`. La sortie indique la base `bunny_talks`, schéma `public`, port `15433`, neuf migrations trouvées et schéma à jour. La notification de mise à jour Prisma 8.0.0-rc.36 n'entraîne aucun changement dans ce jalon.

Le développeur rapporte 12 suites de persistance et 174 tests réussis, puis six suites HTTP et 144 tests réussis, exécutés depuis son WSL avec le fichier de qualification sélectionné explicitement. Total transmis : 318 tests d'intégration réussis, sans échec. Ces preuves sont séparées des suites unitaires ciblées de Codex, qui ne sont pas additionnées. Deux tests TLS de la campagne Codex précédente ont échoué sur `spawnSync openssl EPERM`; leur statut d'origine est conservé et n'est pas modifié rétroactivement.

### HTTPS, SMTP et refus TLS

Le développeur confirme la génération des certificats et le démarrage des services. Les sorties directement transmises montrent `GET https://127.0.0.1:30443/health/live` avec `{"status":"ok"}` et la consultation SMTP sur `http://127.0.0.1:8025/messages` avec une boîte vide. `ss -ltn` rapporte les cinq ports 15432, 15433, 30443, 2465 et 8025 liés à `127.0.0.1` dans WSL.

La connexion SMTP vérifiée avec la CA dédiée a négocié TLS 1.3, `TLS_AES_256_GCM_SHA384`, signature `rsa_pss_rsae_sha256`, groupe `X25519MLKEM768` et vérification réussie. Cette observation ne s'étend pas à l'API, au transport mobile ou à l'E2EE. Sur l'API, les sorties transmises confirment le refus d'une CA inconnue et du nom `wrong.invalid`, l'acceptation TLS 1.2, le refus TLS 1.0/1.1 et le succès HTTPS après les refus. Les premières commandes curl TLS 1.0/1.1 (`no protocols available`) ne suffisaient pas à prouver un refus serveur. Les essais OpenSSL ultérieurs ont reçu l'alerte protocole 70; `SECLEVEL=0` était limité aux commandes clientes de diagnostic et n'a changé aucune configuration serveur ou système. La réponse HTTP en clair sur 30443 est restée vide, statut curl 000.

### Procédure après revue et prochain jalon

La procédure ci-dessous conserve la référence des opérations confirmées par le développeur pour 3C2-B. La validation Android ultérieure, du trajet WSL–Windows–AVD au bundle Hermes et aux refus TLS, figure dans la [clôture 3C2-C](#clôture-technique-3c2-c). L’inscription depuis le téléphone, l’amorçage cryptographique natif complet, la résilience, iOS et l’infrastructure de production restent ouverts.

Le rapport 3C2-B ne modifie ni les preuves historiques, ni Pixel_8, ni les données B1/3B, ni le volume permanent. L'hôte de qualification 3C1 reste stabilisé. OpenE2EE 14.5.0 et le coffre V1 restent expérimentaux; SEC-CRYPTO-002/003 restent ouverts et le verrou iOS demeure.

## 3C2-B — procédure opérationnelle conservée

Cette procédure documente les étapes de préparation exécutées pour 3C2-B et les commandes reproductibles pour l'environnement isolé. Les sorties opérationnelles transmises et les vérifications ciblées Codex sont consignées dans la clôture ci-dessus. Les commandes n'affichent aucune valeur secrète.

### 1–3. Configuration, secrets synthétiques et ports

À la racine du dépôt, dans WSL :

```sh
cd /home/nicolas/bunny-talks
export BUNNY_QUAL_ENV="$HOME/.config/bunny-talks/qualification/api.env"
install -d -m 700 "$(dirname "$BUNNY_QUAL_ENV")"
test ! -e "$BUNNY_QUAL_ENV" || { printf 'Configuration déjà présente; refus de remplacement\n' >&2; return 1 2>/dev/null || exit 1; }
umask 077
BUNNY_QUAL_ENV="$BUNNY_QUAL_ENV" node --input-type=module <<'NODE'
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
chmod 600 "$BUNNY_QUAL_ENV"
```

Cette création est non destructive : si le fichier existe déjà, arrêter et conserver son état. Ne pas déplacer cette configuration vers `/tmp`; la persistance des mots de passe est nécessaire tant que le volume PostgreSQL existe. Après génération, les huit clés/mots de passe sont indépendants et ne doivent pas être copiés dans un rapport.

Contrôler les ports depuis WSL; tout résultat arrête la préparation :

```sh
if ! LISTENERS="$(ss -H -ltn '( sport = :15433 or sport = :30443 or sport = :2465 or sport = :8025 )')"; then
  printf 'Inspection des ports impossible; état indéterminé\n' >&2
  exit 1
fi
if [ -n "$LISTENERS" ]; then
  printf 'Un port de qualification est déjà occupé\n' >&2
  exit 1
fi
```

Contrôle manuel correspondant dans le terminal Windows habituel :

```powershell
$ErrorActionPreference = 'Stop'
$Ports = 15433, 30443, 2465, 8025
try { $Listeners = @(Get-NetTCPConnection -State Listen) } catch { throw 'Port inspection failed; state is unknown' }
$Busy = $Listeners | Where-Object { $Ports -contains $_.LocalPort }
if ($Busy) { $Busy | Select-Object LocalAddress, LocalPort, OwningProcess; throw 'Qualification port already in use' }
```

### 4–7. PostgreSQL, migrations et suites serveur

Cette séquence démarre des ressources persistantes. Elle requiert un accès Docker fonctionnel depuis WSL, une version de Compose qui applique `!override`, le client `psql` pour les contrôles manuels et les dépendances du workspace installées. Avec pnpm 10.34.9, passer `--qualification` directement après le nom des scripts. Un séparateur supplémentaire est transmis au script et provoque un refus. Les scripts contrôlent le profil, les ports, l'identité Docker, l'absence d'options sur le volume dédié et les droits SQL. Le port 15432 et le volume permanent restent hors cible.

```sh
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm db:up --qualification
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" docker compose --env-file "$BUNNY_QUAL_ENV" -f compose.yaml -f apps/api/tests/support/compose.qualification-persistent.yaml -p bunny-talks-3c2-qualification ps
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" docker compose --env-file "$BUNNY_QUAL_ENV" -f compose.yaml -f apps/api/tests/support/compose.qualification-persistent.yaml -p bunny-talks-3c2-qualification ps --all --quiet postgres
docker inspect "$(BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" docker compose --env-file "$BUNNY_QUAL_ENV" -f compose.yaml -f apps/api/tests/support/compose.qualification-persistent.yaml -p bunny-talks-3c2-qualification ps --quiet postgres)" --format '{{.Name}} {{.Config.Image}} {{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "bunny-talks.profile"}} {{json .Mounts}} {{json .HostConfig.PortBindings}}'
docker volume inspect bunny-talks-3c2-qualification-data --format '{{.Name}} {{.Driver}} {{index .Labels "com.docker.compose.project"}} {{index .Labels "com.docker.compose.volume"}}'
psql -W -h 127.0.0.1 -p 15433 -U bunny_dev -d bunny_talks -XAtc "SELECT current_user, session_user, current_database(), current_setting('server_version'), NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls AND NOT has_database_privilege(current_user, 'bunny_talks_test', 'CONNECT') FROM pg_roles WHERE rolname = current_user"
psql -W -h 127.0.0.1 -p 15433 -U bunny_test -d bunny_talks_test -XAtc "SELECT current_user, session_user, current_database(), current_setting('server_version'), NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls AND NOT has_database_privilege(current_user, 'bunny_talks', 'CONNECT') FROM pg_roles WHERE rolname = current_user"
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api prisma:generate
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api prisma:validate
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api prisma:migrate --qualification
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api test:persistence
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" pnpm --filter @bunny-talks/api test:http
```

`db-up` vérifie l'identité Docker et du volume avant Compose puis inspecte à nouveau le conteneur réellement démarré et le volume avant toute authentification SQL. Les contrôles SQL restent une preuve distincte : rôles, bases, version, attributs et ACL. Les commandes `inspect` et `psql` fournissent une preuve lisible complémentaire; ne conserver que leur sortie assainie. Le script de migration applique le même validateur d'identité avant toute connexion SQL et reste l'unique entrée pour la migration persistante.

### 8–11. Certificats, SMTP TLS et Nest HTTPS

La campagne 3C2-B utilisait des certificats à sept jours produits par `apps/mobile/qualification/certificates.sh` et deux terminaux séparés pour Nest et SMTP. La [procédure locale maintenue](local-development.md#ca-durable-et-renouvellement) utilise la CA durable et `pnpm dev:up --qualification`. La recette temporaire reste disponible pour la [fixture historique](native-https-foundation.md#préparer-la-fixture-et-requalifier-android).

Le contrôle nominal serveur utilise `GET https://127.0.0.1:30443/health/live` avec la CA publique et la consultation SMTP sur `http://127.0.0.1:8025/messages`. Les contrôles négatifs historiques vérifiaient l’autorité, le nom du serveur, la restriction TLS 1.2+ et l’absence de réponse HTTP claire sur le port HTTPS. Le [relevé 3C2-B](#https-smtp-et-refus-tls) consigne les résultats et les limites du diagnostic OpenSSL.

`pnpm dev:down --qualification` arrête la session API et SMTP. Conserver le fichier privé `api.env` et son volume PostgreSQL ensemble.

### Prérequis historiques de preuve 3C2-C

3C2-C conserve `BUNNY_CRYPTO_QUALIFICATION=initialization`, `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization` et l'origine HTTPS `https://10.0.2.2:30443`; aucun cleartext ni confiance globale n'est ajouté. La préparation statique de ce jalon est décrite ci-dessous. La campagne Android prévoyait de vérifier : trust limité au nom d'hôte, refus de CA et de nom incorrects, absence de requête après redirection, écoute API/SMTP strictement loopback, identité et provenance APK, bundle Hermes embarqué et `__DEV__ = false` à l'exécution. La configuration seule ne constitue pas ces preuves.

### Résultats du premier lancement 3C2-C — 29 novembre 2026

Le premier APK Debug de qualification a été construit puis inspecté avec succès. L’identité, Hermes embarqué, l’origine attendue, `--dev true`, le manifeste TLS et la CA incorporée ont été vérifiés. L’APK extrait après installation avait le même SHA-256 que l’APK construit. Les précontrôles TCP depuis Android vers NestJS et les cinq ports fixture ont réussi. L’oracle avant diagnostic contenait zéro événement HTTP et cinq connexions de précontrôle fermées sans octets.

Au lancement du bundle, Expo Dev Launcher a affiché `Cannot create devtools websocket connections in embedded environments` avant le rendu de l’hôte. Le diagnostic HTTPS n’a pas été déclenché. Le démarrage est `FAIL` et les essais TLS de cette invocation sont `NOT_RUN`.

J1 supprime le réglage Gradle `devEnabled=true`, conserve le profil `initialization` existant et utilise le bundle Hermes embarqué `--dev false`. L’activation de l’hôte est séparée de `__DEV__` et reste conditionnée au profil explicite, à Android et à l’origine exacte `https://10.0.2.2:30443`. La [clôture technique](#clôture-technique-3c2-c) consigne les observations du nouveau build et du runtime. Le répertoire de travail d’origine a disparu après les interruptions et redémarrages.

### Préparation statique Android 3C2-C

Le transport applicatif reste le module Expo `ApplicationHttps` et OkHttp. L'action **Vérifier HTTPS et refus TLS OkHttp** de l'écran existant `initialization` envoie une seule série de GET sans identifiant : succès `/health/live` sur l'origine réelle, puis essais contre une autorité inconnue, un SAN incorrect, le HTTP en clair et une redirection. Aucun écran, module natif ou profil Expo supplémentaire n'est créé. L’action rapporte la vraie valeur de `__DEV__`, distincte de l’autorisation du profil. Dans cette campagne, le bundle embarqué est compilé `--dev false`; le profil explicite initialization active l’hôte. Le propriétaire d’activité 3C1 réserve la série avant la première requête et bloque les autres actions et le changement de panneau. L’arrêt, l’abandon local et le démontage interrompent la série. L’arrêt et l’abandon attendent que le diagnostic se termine côté JavaScript avant de poursuivre leurs opérations sur la façade. L’adaptateur transmet la demande d’annulation native. La fermeture effective sur le réseau reste à observer. Le nominal peut être `PASS`; les refus négatifs restent `INFO` tant que l'oracle fixture côté serveur ne les a pas corroborés. Une exception OkHttp isolée ne prouve pas sa cause, et le rejet client d'une redirection ne prouve pas la non-livraison.

L'init Gradle historique `qualification/android/https-qualification.init.gradle` reste réservé à son APK fixture : il change l'identifiant, l'entrée JS et le profil natif, et autorise du HTTP. La nouvelle configuration 3C2-C est distincte. Le XML 3C2-C réside sous `qualification/android/initialization-https/res/xml`. Le script le place avec le certificat public normalisé dans le répertoire transmis explicitement au source set Debug. L’init dédié raccorde aussi l’overlay de manifeste et désactive Release. Le banc historique conserve son overlay et ses sources sous `qualification/android/res`. Le [`base-config` et le `domain-config` Android](https://developer.android.com/privacy-and-security/security-config) conservent les ancres système, interdisent le cleartext et ajoutent la CA de qualification au seul hôte exact `10.0.2.2`; il n'y a ni `includeSubdomains` ni `debug-overrides`. La CA est ainsi limitée au nom d'hôte par la sélection Android de configuration; Network Security Config ne sélectionne pas le port, donc cette confiance couvre toutes les connexions TLS à `10.0.2.2`, notamment les ports 30443 et 29443–29447, pas l'origine complète. OkHttp conserve les contrôles système de chaîne et de nom. Le XML Android accepte une chaîne hôte littérale comme valeur `<domain>` et le code plateforme sélectionne la règle par égalité exacte; l’essai nominal J1 et les refus documentent l’usage de cette adresse sur API 37.

Avec React Native **0.86.3** installé et le `bundleCommand = "export:embed"` généré par Expo 57.0.25, le plugin Gradle utilise par défaut `debuggableVariants=["debug"]`, donc omet le bundle Debug. Une fois `debuggableVariants=[]`, la tâche `createBundleDebugJsAndAssets` inclut Hermes mais positionne par défaut `devEnabled=false` et lance l'export avec `--dev false`. L’init 3C2-C laisse le mode de bundle natif par défaut à `--dev false`. Le plugin React Native utilise `debuggableVariants=[]` pour embarquer le bundle Hermes dans le Debug. La variable Expo publique `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization`, déjà limitée à l’entrée embarquée de qualification, autorise l’hôte même avec `__DEV__ = false`. Le diagnostic doit rapporter séparément le profil autorisé et cette valeur réelle. L’APK Debug embarque Hermes et le marqueur `EXDevClientEmbeddedBundle=true`. Le manifeste reprend le marqueur `EXDevClientEmbeddedBundle=true` de la qualification HTTPS historique afin de sélectionner le bundle embarqué au démarrage sans Metro. Le profil historique `initialization` continue de choisir le paquet `fr.bunnytalks.mobile.cryptoinitialization` et l'entrée `qualification/crypto/entry.tsx` au moyen de son init Gradle existant.

Après revue, préparer l'AVD sous Windows. Les commandes ci-dessous ne créent ni ne démarrent d'émulateur :

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
& "$Sdk\cmdline-tools\latest\bin\sdkmanager.bat" --list_installed | Select-String 'google_apis_playstore;x86_64'
Get-ChildItem "$Sdk\system-images" -Directory | Where-Object Name -in @('android-37', 'android-37.0') | ForEach-Object { Test-Path (Join-Path $_.FullName 'google_apis_playstore\x86_64\system.img') }
& "$Sdk\emulator\emulator.exe" -list-avds
& "$Sdk\platform-tools\adb.exe" devices -l
```

Procédure historique de création envisagée avant J1 : dans Android Studio, créer `Bunny_Talks_Qualification_API_37` avec l'image Google Play x86_64 API 37, 4 CPU, 4096 MB RAM et 8192 MB de stockage. L'AVD utilisé ensuite pour J1 a été rapporté avec 2 CPU, MemTotal 4007044 kB, 4 Gio de RAM configurée et 10 Go de stockage configuré. Ces observations remplacent les paramètres proposés pour cette campagne. WHPX est déjà rapporté utilisable; ne modifier ni hyperviseur, ni image système, ni pare-feu. La procédure d’identité ci-dessous s’applique à chaque démarrage manuel.

Après création et démarrage manuel de ce seul AVD, confirmer son nom et son identité avant toute commande ADB opérationnelle :

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
& "$Sdk\platform-tools\adb.exe" devices -l
$Serial = '<serial affiché pour Bunny_Talks_Qualification_API_37 après confirmation>'
& "$Sdk\platform-tools\adb.exe" -s $Serial emu avd name
& "$Sdk\platform-tools\adb.exe" -s $Serial shell getprop ro.build.version.sdk
& "$Sdk\platform-tools\adb.exe" -s $Serial shell getprop ro.product.cpu.abi
```

Contrôles d'identité conservés pour chaque session ADB : continuer uniquement si le nom retourné est celui de l'AVD dédié, l'état ADB est `device`, l'API est `37` et l'ABI est `x86_64`. Toutes les commandes ADB opérationnelles utilisent le serial relevé au début de la session avec `-s $Serial`. Le nom retourné par `adb emu avd name` vérifie l'identité de l'AVD; un serial observé antérieurement tel que `emulator-5554` ne doit pas être supposé permanent. Arrêter si le nom ne désigne pas l'AVD dédié.

#### Build et inspection

Utiliser `pnpm android:build initialization-https` avec la CA publique du profil durable ou `--ca /chemin/absolu/ca-publique.pem`. Le [guide local](local-development.md#construire-un-apk-android) décrit aussi les profils d’isolation. Conserver les empreintes APK, Hermes et CA et le résultat de l’inspection dans le relevé de qualification. Pour l’APK historique, le [banc séparé](native-https-foundation.md#préparer-la-fixture-et-requalifier-android) conserve sa recette propre.

#### Installation et lancement pour la qualification native

Après inspection complète, installer et extraire le même APK sur l'AVD explicite :

```powershell
& "$Sdk\platform-tools\adb.exe" -s $Serial install -r '<chemin Windows de app-debug.apk>'
& "$Sdk\platform-tools\adb.exe" -s $Serial shell run-as fr.bunnytalks.mobile.cryptoinitialization id
$InstalledPath = (& "$Sdk\platform-tools\adb.exe" -s $Serial shell pm path fr.bunnytalks.mobile.cryptoinitialization).Trim() -replace '^package:', ''
& "$Sdk\platform-tools\adb.exe" -s $Serial pull $InstalledPath "$env:TEMP\bunny-initialization-installed.apk"
Get-FileHash '<chemin Windows de app-debug.apk>' -Algorithm SHA256
Get-FileHash "$env:TEMP\bunny-initialization-installed.apk" -Algorithm SHA256
```

Le nom de paquet, le mode Debug, l'ABI, la ressource CA et le SHA-256 de l'APK extrait doivent correspondre à l'artefact inspecté avant le lancement. Tout écart arrête la campagne.

Charger le bundle embarqué depuis le lanceur Expo si nécessaire, sans démarrer Metro. L’action OkHttp doit afficher `__DEV__ = false` et réussir le nominal sur `https://10.0.2.2:30443`. Consigner séparément les refus corroborés selon la procédure de fixture ci-dessous.

#### Qualification native du trajet HTTPS et des refus TLS

Après revue, définir le chemin de la CA publique déjà utilisée et vérifier chaque frontière sans transmettre de secret : depuis WSL, `curl --cacert "$PUBLIC_CA" https://127.0.0.1:30443/health/live`; depuis Windows, `Test-NetConnection 127.0.0.1 -Port 30443`; depuis l'AVD identifié, `adb -s $Serial shell toybox nc -z -w 2 10.0.2.2 30443`. La dernière commande ne vérifie que TCP. L'action mobile OkHttp prouve ensuite TLS, nom, HTTP et réponse applicative. Garder Nest sur `127.0.0.1:30443` dans WSL. Si un maillon échoue, relever séparément écoute WSL, reachability Windows/WSL, reachability AVD/Windows et négociation TLS avant toute proposition de changement. Ne pas ouvrir une écoute `0.0.0.0`, créer de tunnel ni modifier le pare-feu.

Pour les refus, démarrer plus tard la fixture historique `qualification/https/server.ts` avec les certificats déjà existants, son hôte loopback et ses ports 29443–29448; elle reste distincte du serveur Nest 3C2-B. Dans un terminal WSL, après avoir confirmé que ces ports sont libres :

```sh
cd /home/nicolas/bunny-talks/apps/mobile
BUNNY_HTTPS_STANDARD_JSON=1 FIXTURE_HOST=127.0.0.1 FIXTURE_PORT=29443 \
  node --experimental-strip-types qualification/https/server.ts '/tmp/<répertoire-certificats-déjà-existant>'
```

La fixture sert le certificat nominal sur 29443, la destination de redirection sur 29444, HTTP sur 29445, une CA inconnue sur 29446 et un SAN incorrect sur 29447. Son oracle `/runtime` écoute sur 29448 en boucle locale. Confirmer avant l’essai que le certificat nominal et le certificat au SAN incorrect chaînent vers la CA publique intégrée, et que seul le nominal est valide pour `10.0.2.2`. Confirmer aussi que le certificat de 29446 relève d’une autre CA. Précontrôler TCP depuis l’AVD dédié sur 29443 à 29447 avec `adb -s $Serial shell toybox nc -z -w 2 10.0.2.2 <port>`. Un succès TCP établit la joignabilité du port.

Utiliser une instance de fixture dédiée et une seule invocation du bouton. Après les précontrôles TCP, attendre que les connexions de précontrôle apparaissent fermées dans l’oracle. Dans WSL, prendre un instantané avant le bouton, puis un second après l’affichage du résultat et la stabilisation des connexions. Pour les deux instantanés, utiliser par exemple `curl --fail --silent --show-error http://127.0.0.1:29448/runtime`. Garder la même instance, sans autres sondes ou clients entre les instantanés. Vérifier `overflow=false` dans les deux, comparer les identifiants de connexion et prendre les événements HTTP ajoutés après le premier instantané, en les reliant à `connectionId` lorsqu’il est renseigné. Toute interférence, invocation interrompue ou attribution ambiguë laisse l’essai concerné `NOT_RUN`.

- **CA inconnue** — rechercher sur `unknown` une nouvelle connexion fermée, avec `receivedBytes=true`, sans TLS établi ni événement HTTP. Ce champ indique des octets observés ou une étape TLS reconnue par la fixture. Un précontrôle TCP ou ce champ seul ne prouve pas un ClientHello, et le callback SNI peut ne pas intervenir pour une adresse IP. Si les octets ne sont pas observables, le refus reste à corroborer.
- **SAN incorrect** — rechercher sur `wrong` une nouvelle connexion avec TLS établi côté fixture et sans événement HTTP, avec la chaîne et le SAN contrôlés avant l’essai. Si l’oracle ne voit pas la négociation aboutir ou ne permet pas d’attribuer la cause, conserver `NOT_RUN`.
- **HTTP en clair** — le module rejette le schéma au contrôle de l’URL. Vérifier l’absence de connexion et d’événement HTTP nouveaux sur `C` durant l’invocation. Cette observation documente le refus du transport applicatif. La politique Android est aussi inspectée dans l’APK.
- **Redirection** — attendre un seul événement source `A` avec GET `/v1/https-qualification/standard-json/redirect/307/host` et le statut 307. Vérifier l’absence de tout événement HTTP nouveau vers `B`, où la redirection cible `/destination`. Conserver les résultats négatifs affichés et la partie assainie de l’oracle qui les corrobore.

L'action de diagnostic de l'application doit être déclenchée une fois, à la demande. Aucun des GET de vérification ne porte Bearer, cookie, corps ni secret. L'action n'interroge pas le serveur en arrière-plan et n'effectue pas de retry. Ne pas lancer de parcours d'inscription, session ou amorçage 3C3 pendant cette étape.

### Clôture technique 3C2-C

La revue technique et la validation opérationnelle de 3C2-C et de la consolidation de l’outillage local sont acceptées par le développeur. Les observations J1 sont conservées ci-dessous. La validation opérationnelle finale utilise la CA durable et le nouvel APK Initialization HTTPS. 3C3 est la prochaine étape.

#### Initialization J1

Observations rapportées par le développeur sur `Bunny_Talks_Qualification_API_37` (Google Play API 37, x86_64). L’APK Debug `fr.bunnytalks.mobile.cryptoinitialization` a été inspecté et son identité installée vérifiée. Le bundle Hermes a été exporté avec `--dev false` et l’hôte a affiché `__DEV__ = false`. Le nominal HTTPS OkHttp vers NestJS a réussi.

| Empreinte SHA-256 | Valeur                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| APK J1            | `4dced4efd2a70c633109aa44358a0f7574fcd66924b339edd20a189bda7aff6c`                                |
| Bundle Hermes     | `b9ad18c21a592f197d87505946ff3c9adeb632d7181d2736348abceaf326cb35`                                |
| CA publique       | `9C:DC:43:8B:84:5C:F5:1C:E1:C3:A4:D4:84:B7:BA:55:8C:7C:C5:24:D7:3F:84:34:E9:48:F9:9E:16:03:B8:0E` |

L’oracle rapporte `overflow=false` avant et après. Les cinq connexions TCP de précontrôle étaient fermées sans octets ni événements HTTP. Après invocation, une nouvelle connexion `unknown` a reçu des octets sans TLS établi ni HTTP. Une nouvelle connexion `wrong` a établi TLS 1.3 côté fixture sans HTTP. Une nouvelle connexion `A` a porté le GET `/v1/https-qualification/standard-json/redirect/307/host`, suivi d’une réponse 307. Aucun nouvel événement ni connexion vers `B` ou `C`. Aucun Bearer ni cookie sur la requête observée.

Le refus du schéma HTTP est établi à la garde applicative, corroboré par l’absence de requête sur `C`. La politique Android de cleartext repose sur l’inspection de la configuration du binaire. Les observations laissent ouverte la fermeture réseau native après annulation. Aucun parcours métier 3C3 n’a été exécuté.

Les APK initial et J1 ont été récupérés et authentifiés avec leurs empreintes originales. Les répertoires temporaires d’origine ont disparu. Les journaux et instantanés originaux sont indisponibles. Le résumé de l’oracle reprend les observations transmises pendant la campagne.

#### Isolation des quatre APK

Le développeur a construit et inspecté les quatre APK avec `aapt` et l’inventaire ZIP. Les identifiants, modes et ABI x86_64 attendus ont été observés.

| Profil                          | Identifiant                                 | SHA-256 APK                                                        |
| ------------------------------- | ------------------------------------------- | ------------------------------------------------------------------ |
| Standard Debug                  | `fr.bunnytalks.mobile`                      | `e173ad6bcfb85ab5407463485e03195947340de7273493fc9b063b4b9b0abe92` |
| Standard Release                | `fr.bunnytalks.mobile`                      | `510527ba1444b96477d851d44ec5690af121a82faa252a7e91a4440600b4bd78` |
| Synthetic Debug                 | `fr.bunnytalks.mobile.cryptoqualification`  | `7f6094d4f0c404786c0307c985a53f5052507be4e0aa90a6ab249b25ca2bf801` |
| Initialization Debug sans HTTPS | `fr.bunnytalks.mobile.cryptoinitialization` | `4646434af3402f6332996b6d5cd722c4f659ce021c462127950a972c418509d5` |

Les inspections ciblées n’ont détecté ni `networkSecurityConfig`, ni `EXDevClientEmbeddedBundle`, ni ressource 3C2-C ou extension de fichier de clé privée recherchée. La portée est statique et limitée aux noms et propriétés examinés. Les manifestes Debug autorisent le cleartext et les sauvegardes Android. Le durcissement des sauvegardes et du transport figure parmi les [conditions avant production](../security/threat-model.md#conditions-android-avant-production). Pour les deux derniers builds, le développeur rapporte 3 min 16 s pour Synthetic, 2 min 56 s pour Initialization et 7,1 Gio de RAM disponible après arrêt des daemons et nettoyage des stages. Ces temps concernent les commandes de la campagne manuelle.

#### APK HTTPS historique retrouvé sur Pixel_8

L’APK de 76 428 184 octets a le SHA-256 `b8af108674d1a5c8487ff1f961c6f0cc82960e9929ff9248978ca62ded85dabc`. Identifiant `fr.bunnytalks.mobile.httpsqualification`, version 0.1.0, versionCode 1, compileSdk 36, Debug x86_64. Le manifeste référence `networkSecurityConfig=0x7f150000`, résolu en `xml/bunny_https_qualification`, et `EXDevClientEmbeddedBundle=true`. Le ZIP contient `assets/index.android.bundle`, `res/xml/bunny_https_qualification.xml` et `res/raw/bunny_https_qualification_ca.pem`. L’inspection n’a détecté aucune ressource `bunny_initialization` ni extension de clé privée recherchée. Le XML compilé interdit le cleartext par défaut, l’autorise pour `10.0.2.2` et référence la CA historique dans `debug-overrides`. Son empreinte SHA-256 est `95:DF:08:41:03:44:71:02:A8:1F:3F:4C:0A:6F:DD:50:8C:6A:9B:D8:99:8F:F1:25:6B:E9:29:0A:CD:57:D1:FD`, distincte de celle de J1.

L’inspection ciblée du binaire retrouvé est satisfaisante. Son empreinte diffère des deux candidates des rapports de référence et sa révision source exacte reste inconnue. Les résultats d’exécution historiques restent attachés à leurs candidates identifiées. Les contrôles statiques actuels portent sur les entrées, les overlays et les ressources des deux bancs. **Décision de revue : le développeur accepte cette limite de provenance et clôt la recherche d’artefacts.**

#### Vérifications de l’automatisation

Codex a exécuté 46 tests mobiles et 69 tests API ciblés, la compilation API et ses dépendances, les typechecks API et mobile, ESLint, Prettier et la vérification de syntaxe des scripts Bash. Les essais utilisent des processus de test sur ports éphémères, des certificats factices et des compilations Android simulées. Les contrôles couvrent le refus des entrées incohérentes, la conservation de l’APK après échec, l’arrêt du superviseur, la protection des processus tiers et le renouvellement des certificats sous la même CA.

Le banc Groovy a vérifié les cinq configurations de source sets et le refus d’un profil incohérent. Pour Initialization HTTPS, il contrôle directement `react.debuggableVariants == []`. L’inspecteur APK a été exercé avec un APK synthétique produit par AAPT2. Le client Prisma local a été régénéré puis recompilé. Prisma reformate le schéma embarqué à la génération. Le contrôle initial de démarrage comparait les dates de modification. La correction R1 remplace ce contrôle par une comparaison du schéma embarqué avec une copie canonique obtenue par `prisma format`.

La revue de consolidation R1 et R2 a exécuté 35 tests dans les suites du superviseur et de `db:up`. La comparaison accepte le schéma courant remis en forme par Prisma 7.10.1 et refuse un client obsolète dont les fichiers portent des dates plus récentes. Après disparition brutale du superviseur, le second démarrage attend l’arrêt du compilateur simulé et de son processus d’écriture. Un essai distinct couvre l’arrêt du client PostgreSQL simulé et de son sous-processus synchrone. Les essais utilisent des ports éphémères et des doublures de Docker et de la compilation.

#### Première validation opérationnelle et correction M1

- **Build Android standard — PASS rapporté par le développeur.** La compilation a duré 2 min 48 s, avec 367 tâches exécutées. L’inspection et la publication automatiques ont réussi pour `fr.bunnytalks.mobile`, Debug x86_64. Le fichier `~/.cache/bunny-talks/android/standard.apk` affichait 69 M, avec le mode `0600` et le SHA-256 `46f3e65eb0580f95414ab41d315f2440d5c9f9adf5de4021e6517bc2ba4faa35`. Après compilation, la RAM disponible était de 6,3 Gio sur 7,7 Gio et le swap utilisé de 56 Mio.
- **Démarrage standard — FAIL rapporté sur Metro.** La vérification Prisma, la compilation des quatre packages et les trois authentifications PostgreSQL ont réussi. Expo CLI a refusé la combinaison `--offline --localhost` et le superviseur s’est arrêté. `dev:status` a ensuite affiché `Standard: no active supervisor.` et `PostgreSQL 15432: healthy.`.

M1 conserve `--localhost`, qui sélectionne l’écoute Metro sur `127.0.0.1` dans Expo CLI 57.0.34. Le mode hors ligne passe par `EXPO_OFFLINE=1`. L’APK standard publié reste utilisable.

#### Validation opérationnelle de M1 et correction M2

Le développeur confirme le démarrage de NestJS et de Metro, l’état sain de PostgreSQL sur 15432 et le bon fonctionnement de `dev:status` et de `dev:down`. Les redémarrages ont réutilisé la compilation API. Après l’arrêt, seul PostgreSQL restait en écoute parmi les ports 3000, 8082 et 15432.

Metro signalait toutefois que le mode CI désactivait la surveillance des fichiers. M2 retire `CI=1` de l’environnement de Metro et relaie sa sortie standard par un tube pour maintenir Expo en mode terminal non interactif. Le développeur confirme la disparition de l’avertissement, l’installation de l’APK standard sur l’AVD dédié, le succès d’ADB reverse sur 8082, le rendu du produit et l’actualisation automatique après modification de l’écran. La modification a été chargée par Metro avec l’APK déjà installé. Deux avertissements demeurent sans blocage du rendu. La cause exacte de l’avertissement de résolution des ressources du manifeste Expo reste inconnue. La dépréciation de `SafeAreaView` sera traitée lors du développement du produit.

#### CA durable et build Initialization HTTPS

Le développeur confirme la création et l’utilisation de la CA durable. Son empreinte SHA-256 `63:E5:59:F2:2D:90:48:A8:51:05:00:AC:38:6A:5F:F8:62:1B:1A:E5:1A:40:C7:4E:03:99:D3:2B:04:B5:23:0B` correspond exactement à celle inspectée dans le nouvel APK. La CA est valide du 30 novembre 2026 à 20:00:36 UTC au 27 novembre 2036 à 20:00:36 UTC. Cette campagne couvre la création de la CA et son utilisation initiale. Le renouvellement réel de la CA et celui du certificat serveur sont `NOT_RUN` dans cette campagne. Un renouvellement du certificat serveur sous la même CA permet de réutiliser l’APK selon la [procédure TLS](local-development.md#ca-durable-et-renouvellement).

Le build Initialization HTTPS a réussi en 3 min 35 s avec 381 tâches exécutées. L’inspection et la publication automatiques ont réussi pour `fr.bunnytalks.mobile.cryptoinitialization`, Debug x86_64, avec Hermes embarqué et une CA de qualification limitée à l’hôte prévu. L’APK extrait de l’émulateur mesure 78 540 796 octets. L’empreinte SHA-256 de l’APK construit, transféré et installé est identique : `e27e51ae9cb0b60e4aba7f78afdd11adbe88d7fbf0aa801afdd53b0067836671`. Le bundle Hermes porte le SHA-256 `b9ad18c21a592f197d87505946ff3c9adeb632d7181d2736348abceaf326cb35`, identique à celui de J1. La comparaison porte uniquement sur le bundle JavaScript embarqué. Elle ne permet pas de conclure à l’identité de l’ensemble du code natif.

#### Superviseur du profil qualification

Le développeur rapporte `SMTP TLS: ready`, `NestJS: ready` et PostgreSQL en état sain sur 15433. La requête HTTPS `/health/live` depuis WSL a réussi avec la CA durable. À l’arrêt, aucun superviseur de qualification n’était actif et les ports 30443, 2465, 8025 et 8082 étaient libres. Les deux instances PostgreSQL, sur 15432 et 15433, ont été préservées. Le redémarrage a retrouvé l’état `ready` sans recompilation API observée.

L’appel à `dev:down --qualification` a constaté que le superviseur était déjà arrêté. La preuve d’arrêt actif du mécanisme commun provient du profil standard et des tests automatisés.

#### Requalification HTTPS avec la CA durable

Sur l’AVD `Bunny_Talks_Qualification_API_37` (Android API 37, x86_64), le développeur a généré les certificats négatifs avec `dev:tls negative`. OpenSSL a confirmé le certificat nominal pour `10.0.2.2`, le certificat `wrong` signé par la CA durable mais rejeté pour cette IP (erreur 64), et le certificat `unknown` valide pour sa propre CA et l’IP attendue mais rejeté sous la CA durable (erreur 20).

Le diagnostic Android et l’oracle ont confirmé **5/5 PASS** dans le périmètre ciblé. Avant l’invocation, `overflow=false`, aucun événement HTTP et cinq connexions TCP de précontrôle fermées sans octets ni TLS. Après l’unique invocation, `overflow=false` et les cinq connexions initiales étaient inchangées.

| Nouvelle connexion | Observation côté fixture                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| 6, `unknown`       | Octets reçus, TLS non établi, fermeture sans HTTP.                                                |
| 7, `wrong`         | TLS 1.3 établi, fermeture sans HTTP.                                                              |
| 8, `A`             | TLS 1.3, GET `/v1/https-qualification/standard-json/redirect/307/host`, réponse 307 et fermeture. |

L’oracle n’a relevé aucune nouvelle connexion ni requête vers `B` ou `C`, et la requête observée ne portait ni Bearer ni cookie. Depuis l’application, le nominal `/health/live` a réussi et `__DEV__ = false` a été observé. Aucune action métier n’a été exécutée. Le refus du HTTP clair porte sur la garde du transport applicatif. La politique réseau Android reste couverte par l’inspection ciblée du binaire. Les cinq scénarios ont reproduit les résultats de J1.

La clôture porte sur ces résultats Android en émulation et sur l’outillage local. La qualification métier, la résilience, iOS, les appareils physiques, la sécurité de production ainsi que les risques ouverts d’OpenE2EE relèvent des étapes ultérieures. Les preuves conservées ici se limitent à la synthèse, aux empreintes et à la procédure de reproduction.

## 3C4 — résilience et ressources Android

Plan engagé le 2 décembre 2026. La candidate de départ est l’Initialization HTTPS consolidée de 3C3, Android Debug x86_64 avec Hermes embarqué (`__DEV__ = false` au runtime observé sur 004). L’artefact local a été vérifié avant le premier essai, interrompu par un défaut d’affichage. [Empreintes et preuve 3C3](native-argon2-qualification.md#validation-métier-de-la-candidate-consolidée--003-et-004)

### Couverture acquise

| Domaine                            | Node et PostgreSQL                                                                                                                                                                                                                                                                                                                                                                   | Android natif observé                                                                                                                                                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Abandon, concurrence et fermeture  | `initial-device-application.test.ts` couvre exclusion synchrone, abandon pendant session/réservation/ouverture, fermeture du store arrivé tard, drainage d’une activation émise et fermeture incertaine. `initial-device-qualification-runtime.test.ts` couvre propriétaire conservé, arrêt unique et confirmation annulable.                                                        | 003/004 ont abandonné une tentative **déjà ouverte**, puis retrouvé le coffre. 3B Release a observé un seul gagnant en création et la contention de deux connexions SQLite Expo.                                                                                           |
| Arrière-plan                       | Le reducer efface les champs transitoires testés. Le raccordement `AppState` efface les champs React. Les arguments déjà transférés à la façade peuvent rester utilisés par l’opération engagée.                                                                                                                                                                                     | L’enchaînement réel `AppState`, transfert de l’opération et retour à l’écran reste à exercer.                                                                                                                                                                              |
| Arrêt, réservation et état partiel | `local-crypto-initialization.test.ts` utilise le coffre et SQLCipher réels avec clé de fixture sur disque. Le sous-processus subit un SIGKILL après `reservation`, `identity` et `ready`. La reprise conserve la publication et l’identité déjà écrite. `expo-local-store.test.ts` exerce la coordination SQLite réelle avec FileSystem/SecureStore et ouverture SDK remplacés.      | 3B Release a validé ces trois frontières persistées et la reprise avec le même état, ainsi que six refus sacrificiels. 003/004 ont relu le reçu après fin d’activation et arrêt complet du processus.                                                                      |
| SecureStore, fichier, WAL/SHM      | `session-persistence.test.ts` couvre les écritures partielles et les incohérences session/secret avec stockage simulé. `expo-local-store.test.ts` couvre clé absente, présente ou lecture rejetée, erreur d’énumération levée, base vide, WAL orphelin, mauvaise réservation et fermeture incertaine. L’adaptateur traite aussi SHM et journal SQLite comme auxiliaires à inspecter. | 3B a vérifié ouverture SQLCipher, persistance de la clé, refus de clé absente ou erronée et de fichiers absents, vides ou corrompus avec oracle d’intégrité. Le refus des auxiliaires **seuls** et les variantes natives d’erreurs de lecture/énumération restent ouverts. |
| Argon2id                           | `argon2-coordinator.test.ts` suspend le fournisseur natif simulé et vérifie que le bail partagé dure jusqu’au règlement effectif, même si le consommateur est recréé. `native-argon2.test.ts` couvre aussi le diagnostic isolé.                                                                                                                                                      | Vecteurs et coffre exécutés avec Argon2id Kotlin/JNI. 3B a observé 2 dérivations à la création, 1 à la reprise par mot de passe, 0 par récupération. L’abandon pendant le calcul côté hôte reste ouvert.                                                                   |
| Activation, journal, reçu et rejeu | `initial-device-bootstrap-workflow.test.ts` et `bootstrap-operation-persistence.test.ts` couvrent journal avant émission, perte de réponse, convergence, CAS et rejeu explicite avec requête originale. Les tests PostgreSQL injectent des fautes avant/après commit et vérifient l’unicité et le reçu exact.                                                                        | 003/004 ont activé avec un reçu serveur puis retrouvé `committed · local-journal` à chaud et à froid. Les relevés SQL attestent un seul succès cohérent. D5 couvre le transport de son banc dédié.                                                                         |
| Coûts et accès persistants         | Les compteurs de l’étape 2 et de 3A couvrent KDF, ouvertures/fermetures du coffre, lectures/CAS du journal et appels HTTP attendus. Les doubles actions et la découverte chaude sans réouverture sont testées.                                                                                                                                                                       | Le banc 3B mesure des durées, compte les appels au fournisseur Argon2id et les écritures ciblées. Les compteurs complets du parcours Initialization HTTPS restent ouverts.                                                                                                 |

[Preuves Android 3B](android-crypto-initialization-3b.md#résultats-de-la-campagne-finale) · [Argon2id et campagnes 003/004](native-argon2-qualification.md) · [Compteurs Node de référence](http-initial-device-bootstrap.md#mesures-client-acceptées-à-létape-2) · [Campagne D5](android-https-idle-qualification.md#qualification-finale-d5-acceptée)

### Matrice 3C4

Metro a servi à la mise au point avec le Development Build de référence. La colonne embarquée concerne la candidate consolidée, sans Metro, avec Hermes et `__DEV__ = false`. Les preuves Node et PostgreSQL restent propres aux scénarios qu’elles exercent.

| Scénario                                                    | Couverture acquise hors campagne finale                                                                                      | Exploration sous Metro                                                                                                                            | Conclusion en embarqué et limites                                                                                                                                                                                                                              |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Retour au premier plan au repos et arrêt explicite**   | Garde et arrêt partagés sous Node. Reçu froid 3C3 sur 004.                                                                   | **PASS sur 004.** [Relevé](#résultat-exploratoire-sur-004--2-décembre-2026)                                                                       | **PASS sur 004.** Même PID au retour, façade définitivement arrêtée après remontage, reçu local sur nouveau PID.                                                                                                                                               |
| **2. Arrêt forcé en initialisation locale**                 | SIGKILL Node et témoins natifs 3B Release.                                                                                   | **PASS** pour `reservation`, `identity` et `ready`. [Relevés](#résultat-exploratoire-du-scénario-2--2-décembre-2026)                              | **OK rapporté** pour `reservation` après force-stop et nouveau PID. Compteurs de préparation rapportés sans capture transmise. Les deux autres frontières restent couvertes sous Metro.                                                                        |
| **3. Abandon et concurrence pendant une opération engagée** | Garde de façade, abandon et drainage exercés sous Node.                                                                      | Abandon d’une reprise engagée puis réouverture sur 005. [Relevé](#résultat-exploratoire-du-scénario-3)                                            | Abandon et reprise rapportés sur 006. Fenêtre trop courte pour observer l’annulation de la reprise. Double appui et chevauchement avec un appel natif non démontrés.                                                                                           |
| **4. Arrière-plan et secrets transitoires**                 | Réducteur testé et raccordement à `AppState` revu.                                                                           | **PASS applicatif** au repos et à la confirmation. [Relevé](#résultat-exploratoire-du-scénario-4)                                                 | **PASS applicatif sur 006, confirmé par le développeur.** Champs sensibles visuellement effacés au retour pendant la confirmation, PID `4093` conservé, puis `ready-without-operation` après annulation. Copies en mémoire et chevauchement natif hors preuve. |
| **5. Interruption autour de l’activation**                  | Fautes transactionnelles PostgreSQL. Relecture froide de `prepared` sous Node/SQLCipher avec `not-sent`.                     | **5A Android non concluant. 5B réussi** après réception du commit et avant le CAS local. [Relevés](#résultats-exploratoires-des-scénarios-5-et-6) | Les frontières d’activation n’ont pas été rejouées. Perte réelle de réponse réseau et interruption Android sur `prepared` hors preuve.                                                                                                                         |
| **6. Journal original, reçu et rejeu**                      | Perte de réponse, `unknown`, rejeu et CAS exercés sous Node/PostgreSQL.                                                      | **PASS sur 005.** Récupération serveur puis journal, à chaud et à froid. [Relevés](#résultats-exploratoires-des-scénarios-5-et-6)                 | **PASS pour le reçu froid et la cohérence serveur.** Reçu local sur 004 et 006 après redémarrage, huit compteurs à 1 pour 006.                                                                                                                                 |
| **7. Refus des états locaux invalides**                     | Comportement des API Expo vérifié dans les sources Android/iOS. Tests Node du refus avant `INSERT` et de la création vierge. | **Sept verdicts OK rapportés** pour les actions 3B. [Relevé](#résultat-exploratoire-du-scénario-7)                                                | **PASS pour la création vierge et le refus représentatif `FILE`.** Échec réel d’énumération avant création et invalidation native SecureStore hors preuve.                                                                                                     |
| **8. Ressources et efficacité**                             | Compteurs Node et du banc 3B.                                                                                                | **OK nominal** et relevés ADB. [Relevé](#résultat-exploratoire-du-scénario-8)                                                                     | Une dérivation et seules les écritures manquantes à la reprise `reservation`. Relevés ponctuels de mémoire et de durée. CPU attribuable, pic mémoire, fluidité tactile sous charge et énergie hors preuve.                                                     |

[Résultats de la candidate embarquée](#résultats-de-la-candidate-embarquée)

Une interruption est concluante si la preuve établit la phase exacte au moment de la commande et permet de comparer l’état durable retrouvé. Un PID différent prouve un redémarrage. Un libellé générique d’action en cours peut aussi couvrir la validation réseau, la réservation ou le nettoyage. Une commande tombée hors phase ou un témoin manquant donne un résultat **non concluant**. L’arrêt forcé, l’abandon logique et le passage en arrière-plan ont chacun leur propre résultat.

### Obstacles et critères de poursuite

- **Observabilité des interruptions de phase.** L’hôte ne rend l’étape d’initialisation visible qu’après règlement en cas d’échec. Le code Kotlin exécute le calcul Argon2id sans commande d’annulation exposée. L’abandon applicatif peut attendre la fin du calcul. Les témoins 3B pilotent des frontières d’écritures locales terminées. Une observation pendant un commit ou une émission métier demande un autre témoin.
- **Énumération ambiguë avant création.** Android peut convertir une erreur de `Directory.list()` en liste vide. L’adaptateur utilise désormais une API Expo qui remonte l’erreur en découverte et exige le témoin de coordination avant l’`INSERT`. Les preuves actuelles reposent sur les sources natives exactes et les tests Node. [Ordre des protections de stockage](#ordre-des-protections-de-stockage)
- **SecureStore, limite de l’oracle d’intégrité.** Sur Android, une clé invalidée peut donner `null`. En cas de clé Keystore manquante ou de padding invalide, Expo peut retirer l’entrée chiffrée avant de retourner `null`. Un retour `null` seul ne distingue donc pas l’absence vraie. Réutiliser les tests de refus pour clé absente ou lecture rejetée et vérifier que la réservation ou le fichier existant continue d’interdire toute recréation. Le coffre et la session n’activent pas `requireAuthentication`. Un essai biométrique avec cette option serait un autre chemin. Toute reproduction réelle de perte d’alias doit viser un alias dédié à une fixture isolée. Avec les témoins disponibles, aucune modification de SecureStore n’est établie comme nécessaire.

[Découverte et garde Expo](../../apps/mobile/src/vault/bootstrap/expo-local-store.ts) · [Tests de l’adaptateur](../../apps/mobile/tests/integration/vault/expo-local-store.test.ts) · [Écran de qualification](../../apps/mobile/qualification/crypto/composition/InitialDeviceQualificationApp.tsx)

### Mesures et environnement

| Mesure                | Moyen à privilégier                                                                                                                                                                                                  | Portée                                                                                                                                                                                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Latence               | Chronométrage monotone entre l’action et son résultat, repères `performance.now()` du banc 3B. `am start -W` pour le lancement de l’activité.                                                                        | Relever à froid/à chaud, appareil, PID et charge. Le lancement d’activité ne situe pas la fin d’une opération métier.                                                                                                                                                                        |
| Mémoire               | `adb shell dumpsys meminfo <paquet>` avant, pendant si observable, puis après stabilisation avec le même PID. Trace Perfetto ciblée seulement si un pic est nécessaire.                                              | PSS/RSS du processus comprenant Hermes et les bibliothèques natives. Un relevé ponctuel peut manquer le pic. Le paramètre de 64 Mio du KDF ne mesure pas la mémoire totale.                                                                                                                  |
| Réactivité            | `adb shell dumpsys gfxinfo <paquet> framestats`, fenêtre centrée sur une interaction, trace de frames si nécessaire. Le minuteur et le bouton **Réactivité** du banc 3B donnent des indicateurs JS et d’interaction. | Distinguer retard JS, rendu et réponse à un geste. Les frames au repos ne qualifient pas une interaction sous charge.                                                                                                                                                                        |
| Argon2id et SQLCipher | Compteurs du banc 3B, compteurs Node du workflow, profilage ciblé si les frontières natives sont reconnaissables.                                                                                                    | Le banc 3B compte les appels au fournisseur et mesure certaines ouvertures et écritures. Il ne totalise pas toutes les ouvertures/fermetures et tous les accès Expo de l’hôte. Mesurer séparément le store chiffré, le fichier de coordination et les appels SecureStore.                    |
| Réseau                | Compteurs HTTP des tests Node et oracle de la fixture HTTPS pour ses seules routes. Vérifier si une trace de méthode permet de compter les appels métier sur le profil Android.                                      | Compter méthodes/routes et distinguer validations GET, émissions et réceptions serveur. Les octets, sockets TLS et lignes PostgreSQL ne donnent pas un nombre exact de requêtes. Un reçu terminal à froid déclenche normalement une validation de session et aucune demande de reçu serveur. |

Sur émulateur, ces relevés servent à localiser les coûts et repérer une répétition. La candidate actuelle contient uniquement x86_64. Pour des mesures représentatives, il faudra un binaire compatible avec le téléphone physique cible, dont un modèle modeste, et relever OS, mode du build, charge et conditions thermiques. La consommation énergétique exige une mesure dédiée sur appareil avec référence au repos, conditions comparables et répétitions suffisantes. Par exemple, un téléphone compatible peut exposer ses rails via ODPM au niveau de l’appareil. Maintenir les mêmes scénarios et points de mesure pour la future comparaison iOS. [Android dumpsys](https://developer.android.com/tools/dumpsys) · [Perfetto](https://developer.android.com/tools/perfetto) · [Power Profiler](https://developer.android.com/studio/profile/power-profiler)

Conserver `Pixel_8`, `Bunny_Talks_Qualification_API_37`, `Bunny_Talks_Qualification_003` et `Bunny_Talks_Qualification_004` et les comptes 002, 003 et 004. Réserver 004 aux lectures et commandes de cycle de vie au repos. Le reçu froid revalide la session et peut avancer `Session.lastSeenAt`. Ce contrôle préserve le coffre, le reçu et l’association d’origine. Les essais de mise en défaut restent différés jusqu’à disponibilité d’un environnement synthétique dédié.

Pour un essai d’arrêt du seul client, les nouveaux comptes peuvent être isolés par compte et appareil sur l’API de qualification existante. Toute injection de faute côté serveur exige une instance et une base jetables distinctes. Le profil de qualification persistant existant protège son projet et son volume. La recette d’une éventuelle instance jetable devra préserver cette isolation et utiliser uniquement des secrets synthétiques. PostgreSQL permanent sur 15432 et le volume de qualification sur 15433 sont préservés. Utiliser la CA durable et la signature existantes. Utiliser ADB depuis le terminal Windows habituel, un seul AVD actif pour les mesures et le bundle embarqué sans Metro. Conserver les règles WSL du [guide local](local-development.md#construire-un-apk-android).

Nettoyage obligatoire identifié pour cette préparation : aucun. Recommandé : réutiliser les contrôles 3B et les compteurs Node avant toute proposition d’extension. Facultatif : une trace courte si un relevé simple laisse subsister une question précise. La revue structurelle mobile relève de la suite planifiée.

### Interruption du premier essai sur 004

Sur `Bunny_Talks_Qualification_004` (API 37, x86_64), le développeur rapporte que le bouton de changement de parcours était entièrement sous la barre d’état. UIAutomator indique une résolution de 1080 × 2400 et un bouton activé et cliquable aux bornes `[0,0][1080,93]`. Le clavier a permis d’ouvrir 3B. Lors de la tentative de retour, **Création concurrente, reprise et échange** s’est déclenché. Il a affiché un échec avec une allocation incertaine, aucune écriture de réservation aboutie et zéro dérivation Argon2id. Le contrôle de cycle de vie reste non concluant. Le scénario de création concurrente est à réserver à l’environnement synthétique.

Les deux tentatives du scénario utilisent le même couple compte/appareil synthétique fixe de `contextFor('nominal')`. L’identifiant d’appareil de la fixture porte le préfixe `qualification-3b-v2-`. L’appareil de la session métier est identifié par un UUID PostgreSQL. L’adaptateur déduit le fichier SQLCipher, sa réservation et les entrées SecureStore du couple compte/appareil. Le scénario nominal 3B opère sur son store synthétique et réalise l’échange localement. Le fichier SQLite de coordination est commun. La lecture cible le périmètre synthétique et l’insertion utilise `ON CONFLICT DO NOTHING`. Le verrou SQLite peut affecter temporairement la disponibilité du fichier partagé. Le compteur « allocation incertaine » ne permet pas de trancher si une ligne synthétique est devenue durable. L’état présent sur 004 reste à corroborer par la lecture normale de son reçu. Conserver les données de l’AVD, y compris les éventuels résidus synthétiques. [Scénario nominal](../../apps/mobile/qualification/crypto/diagnostics/initialization-diagnostics.ts) · [Dérivation des emplacements et coordination](../../apps/mobile/src/vault/bootstrap/expo-local-store.ts) · [Schéma PostgreSQL](../../apps/api/prisma/schema.prisma)

La racine Initialization utilise désormais la vue native intégrée à React Native 0.86.3. Elle applique les marges fournies par Android pour les barres système et la découpe autour du bouton et des deux panneaux. Le panneau 3B garde son espacement de contenu dans un `View`. L’hôte garde son espacement de contenu uniforme. La vue est importée via un chemin interne de cette version. Réexaminer ce point lors d’une mise à niveau de React Native.

### Essai visuel Metro avec l’APK existant

**Succès rapporté par le développeur sur 004.** L’APK existant a chargé le bundle Initialization via Metro. La correction des marges système était visible, le bouton accessible et la navigation tactile fonctionnelle. Le développeur a modifié puis restauré un libellé et observé les deux mises à jour via Fast Refresh. L’essai a utilisé l’APK déjà installé, sans recompilation ni réinstallation. Il couvre la présentation en mode développement.

Dans Expo CLI 57, même avec le profil `initialization`, le manifeste de développement résout le `main` du package vers `/apps/mobile/index.ts.bundle`. Le lanceur Debug sait ouvrir directement le bundle de qualification. Côté WSL, ce bundle a répondu en HTTP 200 avec la racine corrigée et l’origine attendue. Le WebSocket `/hot` a terminé sa mise à jour initiale. [Development Client Expo](https://docs.expo.dev/develop/development-builds/development-workflows/)

Depuis la racine du dépôt, garder ce Metro ponctuel au premier plan sur un port distinct du standard.

```sh
cd apps/mobile
env -u CI EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_GIT_STATUS=1 \
  BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443 \
  node ./node_modules/expo/bin/cli start --dev-client --localhost --port 8083 --max-workers 1
```

Sur Windows, utiliser le serial et l’empreinte vérifiés de l’AVD ciblé. Reprendre les commandes d’identité du [contrôle 004](#premier-essai-android-sur-004) avec le nom attendu de cet AVD. Le lien cible explicitement le paquet Initialization car les deux APK partagent le même schéma.

```powershell
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
$Bundle = 'http://127.0.0.1:8083/apps/mobile/qualification/crypto/entry.bundle?platform=android&dev=true&minify=false&app=fr.bunnytalks.mobile.cryptoinitialization'
$Link = "exp+bunny-talks://expo-development-client/?url=$([uri]::EscapeDataString($Bundle))"
& $Adb -s $Serial reverse --no-rebind tcp:8083 tcp:8083
if ($LASTEXITCODE -ne 0) { throw 'Redirection Metro 8083 indisponible' }
& $Adb -s $Serial shell am start -W -a android.intent.action.VIEW -d $Link $Package
```

Android 17 documente une configuration implicite qui permet le HTTP sur `127.0.0.1` lorsqu’aucune règle explicite ne cible cette adresse. Le transport des sources Metro utilise uniquement cette boucle locale via ADB. L’API métier conserve son origine distincte `https://10.0.2.2:30443`, le transport natif et la CA du binaire. Les contrôles visuels et les manipulations locales sur fixture peuvent se faire avec l’API à l’arrêt. [Configuration réseau Android](https://developer.android.com/privacy-and-security/security-config#localhost-configuration)

Vérifier le rendu du parcours d’initialisation et le message **Transport HTTPS métier configuré**. Contrôler les bornes du bouton et le bas des deux panneaux. Basculer dans les deux sens en laissant les actions 3B au repos. Pour confirmer Fast Refresh, modifier puis restaurer un libellé de présentation dans un composant, constater son actualisation et vérifier le maintien du panneau et du PID. Arrêter ce Metro, revenir au lanceur Expo et sélectionner le bundle embarqué pour retrouver l’exécution de référence. La redirection reste réutilisable. Pour un retrait autorisé en clôture de campagne, suivre le [retrait ciblé dans le guide local](local-development.md#installer-et-lancer-depuis-powershell-windows).

La session Metro sert au contrôle visuel des sources courantes en mode développement. La qualification finale du cycle de vie s’exécute sans Metro, avec le bundle Hermes embarqué (`__DEV__ = false`) et l’empreinte du binaire effectivement utilisé.

### Ordre des protections de stockage

Avec Expo `57.0.25` et `expo-file-system` `57.0.7`, l’implémentation Android de `Directory.list()` ramène un `File.listFiles()` nul à une liste vide. Sur iOS, `Directory.list()` propage l’erreur de `FileManager.contentsOfDirectory`. L’API existante `expo-file-system/legacy.readDirectoryAsync` propage l’échec sur les deux plateformes. Android vérifie le droit de lecture puis rejette quand `listFiles()` renvoie `null`. iOS vérifie le droit de lecture et propage l’erreur de `contentsOfDirectory(atPath:)`. Les parents de SQLite sont respectivement `filesDir` et `Documents`, tous deux dans le périmètre de lecture d’Expo. Vérification des sources installées, sans nouvelle exécution native.

La façade valide la session puis appelle `discoverLocalStoreReservation()`. Un répertoire lu avec succès peut être vide. Après un échec d’énumération, seul un parent lu avec succès et dépourvu de l’entrée `SQLite` prouve l’absence du répertoire. Toute autre issue donne `unavailable`. La découverte reconnaît fichiers et annexes du coffre, traces de conversion et annexes orphelines de coordination. Elle relit la réservation avec `query_only` si la coordination existe et vérifie les deux entrées SecureStore lorsqu’il reste nécessaire de confirmer l’absence de traces. Seul `none` autorise l’initialisation.

L’ouverture neuve contrôle les annexes de coordination avant d’ouvrir SQLite lorsque le fichier principal de coordination paraît absent. Sous `locking_mode = EXCLUSIVE` et `BEGIN IMMEDIATE`, elle refuse une ligne de réservation pour le périmètre ou le nom du coffre, puis exige le témoin positif d’`assertFiles()` et l’absence de clés résiduelles avant l’`INSERT`. Le verrou reste détenu au passage vers la seconde transaction, qui relit la réservation durable avant que le SDK puisse provisionner la clé. La réouverture relit la réservation, vérifie le témoin et lit les clés sans réserver ni provisionner. Les tests injectent des états apparus après la découverte, y compris une liste silencieusement vide une fois le verrou pris, et vérifient zéro tentative d’`INSERT`. Les cas vierges avec répertoire vide ou absence prouvée aboutissent. [Façade et garde de création](../../apps/mobile/src/vault/bootstrap/initial-device-application.ts) · [Découverte et garde Expo](../../apps/mobile/src/vault/bootstrap/expo-local-store.ts) · [Tests Expo](../../apps/mobile/tests/integration/vault/expo-local-store.test.ts)

### Mise à jour sans effacement de 004

Cette procédure a servi à la campagne embarquée 3C4 et reste reproductible. Pour une future candidate, une fois le build explicitement autorisé, utiliser `pnpm android:build initialization-https` avec la CA durable et la signature Debug existantes, selon les [règles de stabilité WSL](local-development.md#construire-un-apk-android). Le développeur contrôle l’arrêt des services et de l’émulateur avant compilation. Privilégier un worker si les ressources WSL sont contraintes.

1. Relever le nouveau SHA-256 et contrôler le paquet `fr.bunnytalks.mobile.cryptoinitialization`, l’ABI x86_64 et le certificat signataire. Confirmer avec `apksigner verify --print-certs` que le certificat correspond à celui du binaire actuellement installé.
2. Depuis ADB Windows, vérifier que le serial en état `device` correspond à `Bunny_Talks_Qualification_004` (API 37, x86_64), puis exécuter `& $Adb -s $Serial install -r $NewApk`, avec `$NewApk` le chemin Windows du nouvel APK vérifié. Au moindre refus, conserver l’installation existante et relever l’erreur.
3. Relire le chemin de l’APK installé et comparer son SHA-256 au nouveau binaire par la [procédure d’installation](#installation-et-lancement-pour-la-qualification-native). Charger le bundle embarqué.
4. Relever les bornes UIAutomator du bouton dans chaque parcours. Vérifier son emplacement sous la barre d’état et la découpe, le bas des deux panneaux au-dessus de la barre de navigation, puis toucher les deux libellés de changement de parcours. Attendre la confirmation visuelle du panneau avant l’appui suivant. Laisser les actions 3B au repos. Une marge système unique doit protéger la zone tactile et le bas du défilement.
5. Revenir dans l’hôte et reprendre le [contrôle 004](#premier-essai-android-sur-004) avec le nouveau SHA-256. La lecture `committed · local-journal` avec la session existante constitue le témoin métier. En cas d’échec, conserver l’état d’origine pour investigation.

### Premier essai Android sur 004

**But.** Observer le retour au premier plan au repos, l’arrêt explicite et le caractère terminal de la façade dans le même runtime, puis retrouver le reçu durable. Le parcours nécessite une session 004 encore exploitable. Le développeur ouvre 004 depuis Windows et vérifie le profil local existant avec `pnpm dev:status --qualification` depuis WSL. Utiliser l’API HTTPS de qualification lorsqu’elle est déjà prête. Si le service est indisponible, reporter l’essai jusqu’à son démarrage normal selon le [guide local](local-development.md#démarrer-et-arrêter-une-session).

**Reprise sous Metro.** Après les vérifications d’identité et d’empreinte ci-dessous, utiliser le [lien Metro Initialization](#essai-visuel-metro-avec-lapk-existant) au lancement et à la relance. Garder les mêmes sources pendant l’essai. La commande `am start` avec `MAIN` sert au parcours avec bundle embarqué.

Dans PowerShell, sélectionner le serial courant avec `devices -l`. Saisir l’empreinte de l’APK confirmé pour la campagne. En cas d’écart ou de refus de lecture, suspendre l’essai. La procédure d’extraction ci-dessus permet une comparaison indépendante si nécessaire.

```powershell
$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
$Activity = "$Package/.MainActivity"
$ExpectedHash = Read-Host 'SHA-256 de la candidate vérifiée'
if ($ExpectedHash -notmatch '^[a-fA-F0-9]{64}$') { throw 'Empreinte invalide' }

& $Adb devices -l
$Serial = Read-Host 'Serial vérifié de 004'
if ((& $Adb -s $Serial get-state) -ne 'device') { throw 'ADB indisponible' }
if ((& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne 'Bunny_Talks_Qualification_004') {
  throw 'AVD incorrect'
}
if ((& $Adb -s $Serial shell getprop ro.build.version.sdk) -ne '37') { throw 'API incorrecte' }
if ((& $Adb -s $Serial shell getprop ro.product.cpu.abi) -ne 'x86_64') { throw 'ABI incorrecte' }
$Installed = @(& $Adb -s $Serial shell pm path $Package)
if ($Installed.Count -ne 1 -or $Installed[0] -notmatch '^package:(/[^\s]+/base\.apk)$') {
  throw 'APK unique Initialization introuvable'
}
$InstalledPath = $Installed[0] -replace '^package:', ''
$InstalledHash = (& $Adb -s $Serial shell toybox sha256sum $InstalledPath) -split '\s+'
if ($LASTEXITCODE -ne 0 -or $InstalledHash[0] -ne $ExpectedHash) { throw 'Empreinte non confirmée' }

& $Adb -s $Serial shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $Activity
& $Adb -s $Serial shell pidof $Package
& $Adb -s $Serial shell dumpsys meminfo $Package
```

1. Dans **Qualification d’initialisation du premier appareil**, toucher **Récupérer le reçu à chaud ou à froid** et attendre **Reçu : committed · local-journal**. En cas de session absente ou refusée, arrêter l’essai en conservant l’état d’origine.
2. Une fois l’action terminée, exécuter `& $Adb -s $Serial shell input keyevent KEYCODE_HOME`. Confirmer le passage à l’accueil, puis revenir à l’application par les applications récentes. Vérifier avec `& $Adb -s $Serial shell pidof $Package` que le PID est identique. Le résultat doit rester affiché. Relever à nouveau `dumpsys meminfo` dans les mêmes conditions si utile.
3. Toucher **Arrêter la façade et attendre les opérations engagées**. Attendre **Façade arrêtée; aucune recréation ne sera tentée.** Basculer vers le banc crypto 3B puis revenir au parcours hôte sans y lancer d’action. Vérifier le même PID, le message **Parcours définitivement indisponible pour ce runtime** et le bouton de reçu désactivé.
4. Après l’arrêt confirmé, exécuter `& $Adb -s $Serial shell am force-stop $Package` et vérifier que `pidof` ne rend plus de PID. Relancer avec la même commande qu’au lancement initial, relever le nouveau PID et relire le reçu. Le même résultat `committed · local-journal` est attendu sans ressaisie.

Consigner uniquement l’empreinte, la version Android, les PID, les états affichés et les mesures agrégées. Un arrêt incertain ou une façade redevenue utilisable dans le même PID constitue un échec du contrôle de fermeture. Un changement de PID pendant le retour ou le remontage rend ce contrôle non concluant. Le redémarrage final intervient après fermeture confirmée et sert de témoin de conservation du reçu.

### Résultat exploratoire sur 004 — 2 décembre 2026

**PASS exploratoire sous Metro**, rapporté par le développeur sur 004 avec l’APK de référence SHA-256 `824118a82317bc6843a258b302becb1a8b07fd1f989c88a8fb3a3837f203f2e3`. Reçu initial `committed · local-journal`. PID `10877` au lancement, au retour au premier plan et après arrêt explicite de la façade suivi de l’aller-retour vers 3B. Au remontage, le parcours est resté définitivement indisponible pour le runtime et les actions métier étaient désactivées. Le force-stop a laissé le paquet sans PID. Le lancement `COLD` a donné le PID `12306` et un `TotalTime` Android de 3 927 ms. Le reçu final était `committed · local-journal` sans ressaisie des secrets.

| Mesure (Kio)    | Avant le retour | Après le retour |
| --------------- | --------------: | --------------: |
| PSS             |         462 679 |         438 431 |
| RSS             |         600 272 |         576 388 |
| Native Heap PSS |         282 237 |         282 041 |

Ces relevés ponctuels concernent le même processus en mode développement. La qualification finale avec le bundle Hermes embarqué et `__DEV__ = false` reste à effectuer.

### Arrêt forcé après `reservation` sur l’AVD synthétique

Scénario 2 exploratoire sous Metro. Le développeur crée puis démarre `Bunny_Talks_Qualification_3C4` avec l’image Google Play API 37 x86_64 et le matériel Pixel 8. La configuration source observée comporte 2 cœurs, 2 048 Mio de RAM et une partition de 10 Gio. La commande crée un AVD vierge et reprend uniquement les réglages matériels dans le nouveau fichier de configuration.

**PowerShell — créer et démarrer l’AVD dédié.**

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
$AvdManager = "$Sdk\cmdline-tools\latest\bin\avdmanager.bat"
$Emulator = "$Sdk\emulator\emulator.exe"
$AvdRoot = "$env:USERPROFILE\.android\avd"
$Name = 'Bunny_Talks_Qualification_3C4'
$AvdPath = "$AvdRoot\$Name.avd"
$PixelConfig = "$AvdRoot\Pixel_8.avd\config.ini"
$Image = 'system-images;android-37.0;google_apis_playstore;x86_64'
$ImageMetadata = "$Sdk\system-images\android-37.0\google_apis_playstore\x86_64\package.xml"
if (!(Test-Path -LiteralPath $PixelConfig -PathType Leaf) -or
    !(Test-Path -LiteralPath $ImageMetadata -PathType Leaf)) { throw 'Profil Pixel 8 ou image absente' }
$Existing = @(& $AvdManager list avd -c)
if ($LASTEXITCODE -ne 0) { throw 'Inventaire AVD indisponible' }
if ($Existing -contains $Name -or (Test-Path -LiteralPath $AvdPath) -or
    (Test-Path -LiteralPath "$AvdRoot\$Name.ini")) { throw 'Le nom ou le dossier cible existe déjà' }
'no' | & $AvdManager create avd -n $Name -k $Image -d pixel_8 -p $AvdPath
if ($LASTEXITCODE -ne 0) { throw 'Création AVD échouée' }
$NewConfig = "$AvdPath\config.ini"
if (!(Test-Path -LiteralPath $NewConfig -PathType Leaf)) { throw 'Configuration cible absente' }
$Hardware = '^(hw\.|skin\.|disk\.dataPartition\.size=|vm\.heapSize=|showDeviceFrame=)'
$Generated = @(Get-Content -LiteralPath $NewConfig | Where-Object { $_ -notmatch $Hardware })
$Pixel = @(Get-Content -LiteralPath $PixelConfig | Where-Object { $_ -match $Hardware })
[IO.File]::WriteAllLines($NewConfig, [string[]]($Generated + $Pixel), [Text.UTF8Encoding]::new($false))
Start-Process -FilePath $Emulator -ArgumentList @('-avd', $Name)
```

**WSL depuis la racine du dépôt.** Copier le chemin Windows affiché. Si le Metro Initialization validé est déjà actif sur 8083, le réutiliser. Garder les mêmes sources et le même serveur Metro pendant la préparation, l’arrêt et la reprise. Le banc 3B utilise ses fixtures locales et peut tourner avec l’API métier arrêtée.

```sh
wslpath -w "$HOME/.cache/bunny-talks/android/initialization-https.apk"

# Exécuter ce bloc de démarrage seulement si Metro Initialization est arrêté.
cd apps/mobile
env -u CI EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_GIT_STATUS=1 \
  BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443 \
  node ./node_modules/expo/bin/cli start --dev-client --localhost --port 8083 --max-workers 1
```

**Même PowerShell — installer l’APK existant et ouvrir le bundle de qualification.**

```powershell
$Adb = "$Sdk\platform-tools\adb.exe"
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
$ExpectedHash = '824118a82317bc6843a258b302becb1a8b07fd1f989c88a8fb3a3837f203f2e3'
& $Adb devices -l
$Serial = Read-Host 'Serial du nouvel AVD 3C4'
if ((& $Adb -s $Serial get-state) -ne 'device' -or
    (& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne $Name -or
    (& $Adb -s $Serial shell getprop ro.build.version.sdk) -ne '37' -or
    (& $Adb -s $Serial shell getprop ro.product.cpu.abi) -ne 'x86_64') { throw 'Cible ADB incorrecte' }
$Apk = Read-Host 'Chemin Windows de l’APK Initialization HTTPS'
if ((Get-FileHash -LiteralPath $Apk -Algorithm SHA256 -ErrorAction Stop).Hash -ne $ExpectedHash) {
  throw 'Empreinte de l’APK source incorrecte'
}
& $Adb -s $Serial install $Apk
if ($LASTEXITCODE -ne 0) { throw 'Installation échouée' }
$Installed = @(& $Adb -s $Serial shell pm path $Package)
if ($Installed.Count -ne 1 -or $Installed[0] -notmatch '^package:(/[^\s]+/base\.apk)$') {
  throw 'APK unique Initialization introuvable'
}
$InstalledPath = $Installed[0] -replace '^package:', ''
$InstalledHash = (& $Adb -s $Serial shell toybox sha256sum $InstalledPath) -split '\s+'
if ($LASTEXITCODE -ne 0 -or $InstalledHash[0] -ne $ExpectedHash) { throw 'Empreinte installée incorrecte' }

$Mappings = @(& $Adb -s $Serial reverse --list)
if ($LASTEXITCODE -ne 0) { throw 'Redirections ADB indisponibles' }
if (-not ($Mappings -match '\btcp:8083\s+tcp:8083\s*$')) {
  & $Adb -s $Serial reverse --no-rebind tcp:8083 tcp:8083
  if ($LASTEXITCODE -ne 0) { throw 'Redirection Metro indisponible' }
}
$Bundle = 'http://127.0.0.1:8083/apps/mobile/qualification/crypto/entry.bundle?platform=android&dev=true&minify=false&app=fr.bunnytalks.mobile.cryptoinitialization'
$Link = "exp+bunny-talks://expo-development-client/?url=$([uri]::EscapeDataString($Bundle))"
$OpenMetro = { & $Adb -s $Serial shell am start -W -a android.intent.action.VIEW -d $Link $Package }
& $OpenMetro
```

Dans l’application, ouvrir **Ouvrir le banc crypto 3B**, puis toucher **Préparer un arrêt après reservation**. Attendre **Frontière reservation persistée. Arrêter uniquement ce paquet.** Le banc a relu l’état `pending`, constaté l’absence d’identité et enregistré le témoin dans SecureStore. L’action attend à cette frontière. Relever les compteurs affichés et exécuter le bloc suivant après l’apparition du témoin.

```powershell
if ((& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne $Name) { throw 'Cible ADB incorrecte' }
$BeforePid = & $Adb -s $Serial shell pidof $Package
if (-not $BeforePid) { throw 'PID avant arrêt absent' }
$BeforePid
& $Adb -s $Serial shell am force-stop $Package
if ($LASTEXITCODE -ne 0) { throw 'Arrêt forcé échoué' }
$StoppedPid = & $Adb -s $Serial shell pidof $Package
if ($LASTEXITCODE -ne 1 -or $StoppedPid -or (& $Adb -s $Serial get-state) -ne 'device') {
  throw 'Absence du PID non confirmée'
}
& $OpenMetro
$AfterPid = & $Adb -s $Serial shell pidof $Package
if (-not $AfterPid -or $AfterPid -eq $BeforePid) { throw 'Nouveau PID non confirmé' }
$AfterPid
```

Après rechargement du même bundle, ouvrir **Ouvrir le banc crypto 3B**, puis **Reprendre après reservation**. Attendre le résultat **OK** de cette action. Le banc vérifie une publication identique, la présence de l’identité après reprise et les compteurs suivants.

| Compteur de reprise          | Attendu                                        |
| ---------------------------- | ---------------------------------------------- |
| Allocation, réservation, clé | 0 tentative et 0 écriture pour chacune         |
| Identité et `ready`          | 1 tentative et 1 écriture aboutie pour chacune |
| Issues incertaines           | 0                                              |
| Argon2id                     | 1 dérivation pour la reprise par mot de passe  |

Consigner l’empreinte, le témoin assaini, les deux PID, l’absence de PID après arrêt et le verdict avec ses compteurs. Sans témoin avant arrêt, sans nouveau PID ou après changement de bundle, le contrôle est non concluant. Un échec de reprise après frontière confirmée est à conserver sur l’AVD synthétique.

### Résultat exploratoire du scénario 2 — 2 décembre 2026

**PASS exploratoire sous Metro** pour les trois frontières persistées, rapporté sur `Bunny_Talks_Qualification_3C4` (API 37, x86_64), avec l’APK SHA-256 `824118a82317bc6843a258b302becb1a8b07fd1f989c88a8fb3a3837f203f2e3`. Après chaque force-stop, l’absence de PID a été confirmée. Les vecteurs ci-dessous suivent l’ordre allocation, clé, réservation, identité, ready.

| Frontière     | Préparation et témoin                                                          | PID avant → après | Reprise PASS et mesures                                                                                                   |
| ------------- | ------------------------------------------------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `reservation` | `1 / 1 / 1 / 0 / 0`, 2 KDF, 5 090 ms, témoin confirmé                          | `4862 → 5608`     | `0 / 0 / 0 / 1 / 1`, 1 KDF, ouverture 229 ms, durée 1 682 ms, retard JS maximal 340 ms                                    |
| `identity`    | Compteurs conformes selon le développeur, capture de préparation non conservée | `5608 → 5942`     | `0 / 0 / 0 / 0 / 1`, 1 KDF, ouverture 199 ms, durée 1 683 ms, retard JS maximal 316 ms                                    |
| `ready`       | `1 / 1 / 1 / 1 / 1`, 2 KDF, ouverture 524 ms, durée 1 225 ms, témoin confirmé  | `5942 → 6256`     | Aucune tentative ni écriture parmi les cinq opérations, 1 KDF, ouverture 209 ms, durée 1 588 ms, retard JS maximal 271 ms |

Aucune issue incertaine dans les relevés transmis. Les assertions de `resumeStop` confirment la même publication et la même identité lorsqu’elle existait déjà. Le témoin se situe après une écriture terminée. Les mesures portent sur cet environnement Metro. La qualification avec le bundle embarqué reste à effectuer.

### Abandon et concurrence sur l’AVD synthétique

Réutiliser `Bunny_Talks_Qualification_3C4`, l’APK installé et le bundle Metro du scénario 2. Le contrôle utilise l’hôte 3C1 et une session de qualification créée pour un nouveau compte synthétique sur cet AVD. Les boutons 3B de reprise du scénario 2 appartiennent à un autre périmètre et conservent leurs témoins.

**WSL depuis la racine du dépôt.** Vérifier que l’API HTTPS et la boîte SMTP du profil de qualification sont disponibles. Si le profil est arrêté, le scénario attend la disponibilité des services existants. Réutiliser Metro Initialization sur 8083 s’il est actif.

```sh
pnpm dev:status --qualification

# Exécuter ce bloc seulement si Metro Initialization est arrêté.
cd apps/mobile
env -u CI EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_GIT_STATUS=1 \
  BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443 \
  node ./node_modules/expo/bin/cli start --dev-client --localhost --port 8083 --max-workers 1
```

**PowerShell.** Si l’AVD synthétique est arrêté, le lancer avec `Start-Process -FilePath "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -ArgumentList @('-avd', 'Bunny_Talks_Qualification_3C4')`. Attendre l’écran Android avant les commandes ADB.

```powershell
$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
$ExpectedHash = '824118a82317bc6843a258b302becb1a8b07fd1f989c88a8fb3a3837f203f2e3'
& $Adb devices -l
$Serial = Read-Host 'Serial de Bunny_Talks_Qualification_3C4'
if ((& $Adb -s $Serial get-state) -ne 'device' -or
    (& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne 'Bunny_Talks_Qualification_3C4' -or
    (& $Adb -s $Serial shell getprop ro.build.version.sdk) -ne '37' -or
    (& $Adb -s $Serial shell getprop ro.product.cpu.abi) -ne 'x86_64') { throw 'Cible ADB incorrecte' }
$Installed = @(& $Adb -s $Serial shell pm path $Package)
if ($Installed.Count -ne 1 -or $Installed[0] -notmatch '^package:(/[^\s]+/base\.apk)$') {
  throw 'APK unique Initialization introuvable'
}
$InstalledPath = $Installed[0] -replace '^package:', ''
$Hash = (& $Adb -s $Serial shell toybox sha256sum $InstalledPath) -split '\s+'
if ($LASTEXITCODE -ne 0 -or $Hash[0] -ne $ExpectedHash) { throw 'Empreinte incorrecte' }
$Mappings = @(& $Adb -s $Serial reverse --list)
if ($LASTEXITCODE -ne 0) { throw 'Redirections ADB indisponibles' }
if (-not ($Mappings -match '\btcp:8083\s+tcp:8083\s*$')) {
  & $Adb -s $Serial reverse --no-rebind tcp:8083 tcp:8083
  if ($LASTEXITCODE -ne 0) { throw 'Redirection Metro indisponible' }
}
$Bundle = 'http://127.0.0.1:8083/apps/mobile/qualification/crypto/entry.bundle?platform=android&dev=true&minify=false&app=fr.bunnytalks.mobile.cryptoinitialization'
$Link = "exp+bunny-talks://expo-development-client/?url=$([uri]::EscapeDataString($Bundle))"
& $Adb -s $Serial shell am start -W -a android.intent.action.VIEW -d $Link $Package
```

1. Dans l’hôte, saisir une nouvelle adresse synthétique puis utiliser **Demander la vérification e-mail**. Lire la preuve dans la boîte SMTP locale `http://127.0.0.1:8025/messages`. Saisir le jeton et un mot de passe synthétique, puis **Finaliser l’inscription**. Ressaisir le mot de passe avant **Connexion**, puis utiliser **Valider la session originale**. Attendre `active`, puis **Découvrir l’état local** et **Aucun contexte local observé**.
2. Générer l’identifiant du coffre et la clé synthétique, avec une copie protégée pour la durée de l’essai. Saisir le mot de passe du coffre, puis **Créer et initialiser le coffre**. Attendre `local-attempt-open`, abandonner la tentative ouverte et redécouvrir **Prêt sans opération**. Garder la session. Cette préparation établit un coffre déjà durable pour l’essai de reprise.
3. Relever le PID avec la commande ci-dessous. Saisir le mot de passe et fermer le clavier. Dans la même section, toucher **Reprendre avec le mot de passe**, tenter immédiatement une seconde pression sur le même bouton et toucher **Abandonner la tentative locale (attend la résolution en cours)** pendant **Reprise mot de passe…**. Relever la désactivation du bouton et les résultats affichés séparément pour la reprise et l’abandon.
4. Attendre **Abandon terminé.** Une reprise interrompue sans autre erreur doit afficher `INITIAL_DEVICE_ATTEMPT_ABANDONED`. Vérifier **Prêt sans opération**, puis demander une seule nouvelle reprise avec le même mot de passe et attendre `local-attempt-open`. Abandonner cette tentative au repos. Vérifier le même PID. Si l’abandon a commencé après `local-attempt-open`, consigner le chevauchement comme non concluant. Si la fermeture est incertaine, conserver l’état observé.

```powershell
& $Adb -s $Serial shell pidof $Package
```

L’exclusion observée par le bouton porte sur l’hôte. Le libellé **Initialisation cryptographique locale** donné après règlement englobe plusieurs appels. Il ne date ni le début ni la fin d’Argon2id ou de SQLCipher. Une trace Android ne départage ces phases que si elle identifie effectivement le calcul ou l’ouverture et permet de corréler la demande d’abandon. Si aucun signal natif existant ne le permet, conserver le résultat au niveau applicatif et laisser le chevauchement natif ouvert avant de décider d’un éventuel repère début/fin. Les tests existants isolent déjà le refus du doublon et la fermeture du store arrivé après abandon. [Tests de façade](../../apps/mobile/tests/unit/vault/initial-device-application.test.ts) · [Tests du coordinateur Argon2id](../../apps/mobile/tests/unit/crypto/argon2-coordinator.test.ts)

### Résultat exploratoire du scénario 3

Sur `Bunny_Talks_Qualification_3C4` avec l’APK de référence inchangé et Metro, le développeur rapporte la création du coffre du compte synthétique 005 et l’état initial `ready-without-operation`. L’abandon d’une reprise engagée a affiché **Reprise mot de passe : Initialisation cryptographique locale · INITIAL_DEVICE_ATTEMPT_ABANDONED**. Une nouvelle ouverture avec le même mot de passe a donné `local-attempt-open`. Le PID `6256` a été conservé au cours des manipulations. **Résultat exploratoire acquis pour l’abandon applicatif et la réouverture.** L’exclusion du deuxième appui, le chevauchement exact avec Argon2id ou SQLCipher et les états intermédiaires sans relevé restent non vérifiés.

### Arrière-plan et secrets transitoires sur 005

Réutiliser le processus Metro actuel et la session 005. L’API de qualification doit être disponible pour une reprise de coffre éventuelle. Si le lien Metro doit être rouvert avant le début, reprendre uniquement les commandes WSL et PowerShell du [scénario 3](#abandon-et-concurrence-sur-lavd-synthétique). Garder les mêmes sources pendant les manipulations.

```sh
# WSL, à la racine du dépôt
pnpm dev:status --qualification
```

```powershell
$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
& $Adb devices -l
$Serial = Read-Host 'Serial de Bunny_Talks_Qualification_3C4'
if ((& $Adb -s $Serial get-state) -ne 'device' -or
    (& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne 'Bunny_Talks_Qualification_3C4') {
  throw 'Cible ADB incorrecte'
}

$HomeAndReturn = {
  $BeforePid = & $Adb -s $Serial shell pidof $Package
  if (-not $BeforePid) { throw 'PID avant Home absent' }
  $BeforePid
  & $Adb -s $Serial shell input keyevent KEYCODE_HOME
  if ($LASTEXITCODE -ne 0) { throw 'Commande Home échouée' }
  [void](Read-Host 'Vérifier que l’accueil est affiché, revenir par les applications récentes, puis Entrée')
  $AfterPid = & $Adb -s $Serial shell pidof $Package
  if (-not $AfterPid -or $AfterPid -ne $BeforePid) { throw 'Le PID a changé ou est absent' }
  $AfterPid
}
```

1. **Contrôle des champs.** Au repos dans l’hôte, saisir des valeurs factices distinctes dans **Jeton de vérification** et **Mot de passe**, puis **Générer une clé de récupération synthétique**. Cette clé sert uniquement de témoin d’affichage. Vérifier la présence des trois valeurs, fermer le clavier et exécuter `& $HomeAndReturn`. Au retour, vérifier que les deux champs sont vides, que la clé générée n’est plus affichée et que le champ de récupération est vide. Relever uniquement présent ou effacé pour chaque champ.
2. **Opération engagée.** Si la tentative du scénario 3 est encore ouverte, la réutiliser. Sinon, découvrir le coffre de 005 et le rouvrir par mot de passe jusqu’à `local-attempt-open`. Saisir un jeton factice dans le champ de vérification, le mot de passe dans **Mot de passe de la session / activation** et la clé d’origine de 005 dans le champ de récupération. Si cette clé est indisponible, arrêter cette partie après le contrôle des champs. Toucher **Activer le premier appareil** et attendre **Confirmation indépendante de sauvegarde**. Ce point est après les vérifications d’accès et avant l’écriture du journal et l’émission de l’activation. Le champ de récupération est effacé dès le lancement de l’action. Relever avant Home la présence du mot de passe masqué et du jeton factice.
3. Sans confirmer, exécuter à nouveau `& $HomeAndReturn`. Vérifier le même PID, la confirmation toujours en attente et les champs **Mot de passe** et **Jeton de vérification** vides avant de toucher **Annuler l’activation**. Attendre le refus d’activation (`INVALID_INPUT`), puis **Découvrir l’état local** et vérifier **Prêt sans opération**. Aucune valeur saisie ne doit figurer dans les relevés.

Le résultat est concluant pour l’attente applicative si la confirmation est visible avant Home et au retour, si le même processus est conservé et si les champs attendus sont effacés avant annulation. Avec un PID différent, une confirmation jamais atteinte ou un champ effacé seulement après annulation, le résultat correspondant reste non concluant. L’effacement observé porte sur les champs de l’écran. La durée de vie des copies en mémoire et le chevauchement avec un appel natif restent hors de cette observation. [Raccordement AppState et confirmation](../../apps/mobile/qualification/crypto/composition/InitialDeviceQualificationApp.tsx) · [Ordre des vérifications et du journal](../../apps/mobile/src/vault/bootstrap/initial-device-bootstrap-workflow.ts)

### Résultat exploratoire du scénario 4

**PASS exploratoire applicatif sous Metro**, rapporté par le développeur sur `Bunny_Talks_Qualification_3C4` avec l’APK Initialization HTTPS existant et le compte synthétique 005. Le PID `6256` est resté le même. Au repos, Home puis retour ont effacé le mot de passe, le jeton, l’affichage de la clé et le champ de récupération. L’identifiant du coffre est resté présent. À la confirmation indépendante de sauvegarde, atteinte avec les secrets d’origine, Home puis retour ont conservé la confirmation en attente et effacé les champs sensibles attendus. L’annulation a réussi et la découverte a retrouvé `ready-without-operation`. Les observations portent sur les champs de l’écran et l’attente applicative. L’effacement des copies en mémoire et le chevauchement avec un appel natif restent hors preuve.

### Interruption de l’activation sur 005

Le scénario transforme volontairement l’état de 005. La première coupure laisse un journal `prepared`. La seconde utilise cette même opération et autorise réellement le premier appareil côté serveur. Exécuter uniquement sur l’AVD synthétique avec la session d’origine encore valide, le coffre 005 rouvrable, **Prêt sans opération**, le mot de passe et la clé d’origine disponibles. Si une précondition manque ou si l’état serveur a déjà changé, conserver l’état observé. Garder les mêmes sources et le même Metro pendant les deux phases.

#### Préparer la cible et le débogueur

Depuis WSL, vérifier le profil de qualification et la cible du débogueur. Si Metro ou le lien de lancement doivent être rétablis, reprendre les [commandes complètes d’ouverture sur l’AVD synthétique](#abandon-et-concurrence-sur-lavd-synthétique), jusqu’au lancement de l’application. Garder le shell PowerShell contenant `$Adb`, `$Serial`, `$Package` et `$Link`. Réutiliser la session 005.

```sh
pnpm dev:status --qualification
curl -fsS http://127.0.0.1:8083/json/list |
  node -e 'const fs = require("node:fs"); const targets = JSON.parse(fs.readFileSync(0, "utf8")); console.log("Cibles DevTools :", targets.length); if (!targets.length) process.exitCode = 1'
```

Dans le terminal interactif de Metro, presser **J**, ou ouvrir **Open DevTools** depuis le menu de développement. Choisir le runtime Hermes de l’APK Initialization de l’AVD synthétique. Dans **Sources**, ouvrir `apps/mobile/src/composition/initial-device-bootstrap-workflow.ts`. Un point doit être lié à la bonne source et effectivement atteint avant l’arrêt. Limiter les observations du débogueur aux statuts et booléens indiqués. [Débogage Expo et points d’arrêt](https://docs.expo.dev/debugging/tools/)

Préparer le bloc suivant dans le même terminal PowerShell. L’exécuter uniquement lorsque la pause demandée est visible et la frontière confirmée.

```powershell
$StopAtBreakpoint = {
  if ((& $Adb -s $Serial get-state) -ne 'device' -or
      (& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne 'Bunny_Talks_Qualification_3C4' -or
      $Package -ne 'fr.bunnytalks.mobile.cryptoinitialization') { throw 'Cible ADB incorrecte' }
  $BeforePid = & $Adb -s $Serial shell pidof $Package
  if (-not $BeforePid) { throw 'PID avant arrêt absent' }
  $BeforePid
  & $Adb -s $Serial shell am force-stop $Package
  if ($LASTEXITCODE -ne 0) { throw 'Arrêt forcé échoué' }
  $StoppedPid = & $Adb -s $Serial shell pidof $Package
  if ($LASTEXITCODE -ne 1 -or $StoppedPid -or (& $Adb -s $Serial get-state) -ne 'device') {
    throw 'Absence du PID non confirmée'
  }
  & $Adb -s $Serial shell am start -W -a android.intent.action.VIEW -d $Link $Package
  if ($LASTEXITCODE -ne 0) { throw 'Relance Metro échouée' }
  $AfterPid = & $Adb -s $Serial shell pidof $Package
  if (-not $AfterPid -or $AfterPid -eq $BeforePid) { throw 'Nouveau PID non confirmé' }
  $AfterPid
}
```

#### A. Journal persisté avant émission

1. Relever l’état serveur avec le SQL en lecture seule ci-dessous. Les compteurs de coffre, publication, opération, reçu, rattachement et appareil autorisé doivent tous être à zéro pour l’unique compte ciblé.
2. Ouvrir le coffre d’origine jusqu’à `local-attempt-open`. Saisir les secrets d’origine, lancer **Activer le premier appareil**, puis attendre **Confirmation indépendante de sauvegarde**. Dans **Sources**, poser un point sur `const emitting = await journal.transition(saved.raw, prepared, {` dans `activate`, juste après le retour `saved` de `journal.create`. Le point doit précéder la transition. Confirmer la sauvegarde indépendante uniquement si la clé d’origine est effectivement conservée.
3. À la pause, vérifier `saved.status === 'saved' && saved.record.status === 'prepared'`. Ce contrôle porte sur le retour du CAS de création. Pour établir la frontière avant émission, il faut aussi attester que le CAS suivant n’a pas commencé au moment de `& $StopAtBreakpoint`. Se reporter au [résultat non concluant de 5A](#résultats-exploratoires-des-scénarios-5-et-6).
4. Relire le relevé SQL, qui doit rester à zéro. Dans l’hôte relancé, utiliser **Récupérer le reçu à chaud ou à froid** une fois. Le résultat attendu est `not-sent`, obtenu depuis le journal `prepared`.

#### B. Commit serveur avant rapprochement du journal local

1. Rattacher DevTools au nouveau PID et désactiver le point A. Dans `emit`, poser un point conditionnel sur `const status = result.status`, avec `!receipt && result.status === 'committed'`. Ce point est après réception et validation de la réponse HTTP et avant l’appel à `operation.journal.transition`.
2. Valider la session originale si nécessaire, découvrir le coffre et le rouvrir jusqu’à `local-attempt-open`. Saisir le mot de passe, puis **Rejouer explicitement l’activation**. Cette commande émet l’opération `prepared` du point A, avec son identité et sa publication d’origine. Garder la session du même appareil.
3. À la pause, vérifier que les expressions `response.status === 200 && result.status === 'committed'` et `JSON.parse(raw).status === 'emission-uncertain'` valent vrai. Avant toute reprise du débogueur, exécuter le SQL en lecture seule. Attendre un coffre, une publication, une opération, un reçu `COMMITTED`, un rattachement, un appareil autorisé et `recus_corrélés = 1`.
4. Exécuter `& $StopAtBreakpoint` sans reprendre le débogueur. Après relance, valider la session originale puis découvrir l’état local. Attendre **Opération préparée ou incertaine**. Ce libellé est commun aux deux états. Le point d’arrêt et la vérification de `raw` situent la phase avant le CAS terminal. Conserver alors le journal et l’état serveur de 005 pour la suite, sans autre action de reçu ou de rejeu.

#### Relevé PostgreSQL de 005 en lecture seule

Depuis WSL, utiliser le mot de passe du rôle de qualification à l’invite. La requête cible l’adresse synthétique de 005 et retourne uniquement des compteurs.

```sh
psql -W -h 127.0.0.1 -p 15433 -U bunny_dev -d bunny_talks -X -v ON_ERROR_STOP=1 <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH target AS (
  SELECT "accountId" FROM "EmailIdentity"
  WHERE canonical = 'qualification-3c4-005@example.com'
)
SELECT
  (SELECT count(*) FROM target) AS comptes,
  (SELECT count(*) FROM "VaultState" JOIN target USING ("accountId")) AS coffres,
  (SELECT count(*) FROM "VaultPublication" JOIN target USING ("accountId")) AS publications,
  (SELECT count(*) FROM "VaultOperation" JOIN target USING ("accountId")) AS operations,
  (SELECT count(*) FROM "VaultOperation" JOIN target USING ("accountId")
     WHERE kind = 'initial-publication' AND status = 'COMMITTED') AS recus,
  (SELECT count(*) FROM "InitialBootstrapOperation" JOIN target USING ("accountId")) AS rattachements,
  (SELECT count(*) FROM "Device" JOIN target USING ("accountId")
     WHERE "authorizedAt" IS NOT NULL AND "revokedAt" IS NULL) AS appareils_autorises,
  (SELECT count(*) FROM "VaultOperation" o JOIN target USING ("accountId")
     JOIN "VaultState" v ON v."accountId" = o."accountId"
     JOIN "VaultPublication" p ON p."accountId" = v."accountId" AND p.id = v."activePublicationId"
     WHERE o.kind = 'initial-publication' AND o.status = 'COMMITTED'
       AND o."publicationDigest" = p.digest) AS recus_corrélés;
ROLLBACK;
SQL
```

Si `psql` est absent de WSL, ouvrir le client déjà fourni par le conteneur de qualification, puis coller le SQL de `BEGIN` à `ROLLBACK` ci-dessus et quitter avec `\q`.

```sh
(
  qualify_pg="$(docker ps --filter label=com.docker.compose.project=bunny-talks-3c2-qualification \
    --filter label=com.docker.compose.service=postgres --format '{{.ID}}')" || exit 1
  case "$qualify_pg" in
    ''|*[!0-9a-f]*) printf '%s\n' 'Conteneur PostgreSQL de qualification introuvable ou non unique' >&2
                   exit 1 ;;
  esac
  docker exec -it "$qualify_pg" psql -W -h 127.0.0.1 -p 5432 -U bunny_dev -d bunny_talks -X -v ON_ERROR_STOP=1
)
```

**Perte de réponse.** Le point B intervient après réception. Une perte de réponse exige un commit attesté côté serveur et une réponse qui n’a pas été livrée au client. Les fixtures existantes couvrent cette distinction. Une coupure manuelle sans témoin de livraison ou un échec réseau seul laisse l’issue indéterminée. Cet essai ne provoque aucune faute sur le serveur de qualification partagé. [Test mobile de réponse perdue](../../apps/mobile/tests/unit/vault/initial-device-bootstrap-workflow.test.ts) · [Tests transactionnels avant et après commit](../../apps/api/tests/integration/persistence/vault/postgres-initial-device-bootstrap.test.ts)

### Résultats exploratoires des scénarios 5 et 6

Observations rapportées par le développeur sous Metro sur `Bunny_Talks_Qualification_3C4`, compte synthétique 005 et APK de référence inchangé.

| Étape  | Verdict et observations                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **5A** | **Non concluant.** PostgreSQL indiquait un compte et tous les autres compteurs à zéro, avant et après le force-stop. À la ligne 314, `saved.status === 'saved' && saved.record.status === 'prepared'` valait vrai. Passage du PID `6256` à `11053`. La première récupération a donné `receipt-unknown` au lieu de `not-sent`. La lecture ultérieure à la ligne 372 de `replayActivation` a retrouvé `unknown`.                           |
| **5B** | **Réussi dans son périmètre exploratoire.** Rejeu de l’opération existante depuis `unknown`. À la ligne 218, avant le CAS terminal, les vérifications ont confirmé une réponse `200` corrélée avec statut `committed` et le journal source `emission-uncertain`. Les huit compteurs PostgreSQL valaient tous 1. Force-stop confirmé, PID `11053 → 11663`, puis découverte `operation-prepared-or-uncertain`. La réponse avait été reçue. |
| **6**  | **PASS exploratoire.** Sans ressaisie, premier reçu `committed · server`, deuxième `committed · local-journal` dans le PID `11663`. Force-stop confirmé, puis démarrage `COLD` sur le PID `11977` en 2 266 ms (`TotalTime`). Reçu froid `committed · local-journal`. Les huit compteurs PostgreSQL finaux sont restés à 1.                                                                                                               |

Pour 5A, `saved` décrit le CAS de création. Le code confirme sa relecture, lance ensuite le CAS de `emission-uncertain` et attend sa confirmation avant d’appeler le transport d’activation. `recoverReceipt` retourne `not-sent` immédiatement si la ligne relue est `prepared`. Sur le chemin de lecture serveur, une réponse `202` avec statut `unknown` peut persister `unknown` avant de rendre `receipt-unknown`. L’observation à la ligne 372 intervient après cette récupération. Elle laisse donc ouvert le statut exact au premier redémarrage avant l’appel de reçu. Zéro résultat durable côté serveur reste compatible avec un CAS client déjà engagé, avec ou sans requête d’activation envoyée.

Les tests Node vérifient le CAS et la relecture du journal, la persistance de `emission-uncertain` avant l’émission simulée, la récupération d’une issue inconnue et la confirmation du CAS terminal. Ils ne fixent pas la position effective d’un point source Hermes sur Android. Le rattachement du point à une instruction déjà engagée reste une hypothèse. Il faudrait observer la frontière réelle et relire le journal froid avant toute récupération pour distinguer cette hypothèse d’une anomalie applicative. Aucun changement de code sur la base de cet essai. [Workflow](../../apps/mobile/src/vault/bootstrap/initial-device-bootstrap-workflow.ts) · [Tests du journal](../../apps/mobile/tests/unit/vault/bootstrap-operation-persistence.test.ts) · [Tests du workflow](../../apps/mobile/tests/unit/vault/initial-device-bootstrap-workflow.test.ts)

**Complément 5A sous Node/SQLCipher.** Le contrôle déterministe bloque le CAS d’émission avant son écriture et relit le journal `prepared` du vrai workflow. Après fermeture effective, un autre raccordement SQLCipher relit le même journal brut. La récupération donne `not-sent`, ferme le stockage et compte zéro appel d’activation ou de reçu et zéro écriture du journal. Le verdict 5A Android reste **non concluant**. [Test SQLCipher](../../apps/mobile/tests/integration/vault/local-crypto-initialization.test.ts)

### Refus des états locaux invalides sur l’AVD synthétique

Réutiliser `Bunny_Talks_Qualification_3C4` (API 37, x86_64), l’APK installé et Metro 8083. Le panneau 3B utilise des couples compte/appareil synthétiques fixes distincts de 005 et des témoins `stop-reservation`, `stop-identity` et `stop-ready`. Le fichier de coordination SQLite est partagé entre ces périmètres. Les boutons utilisés ici créent et altèrent leurs seules fixtures, puis contrôlent la réouverture. Ils fonctionnent sans appeler l’API métier. Conserver les états de toutes les fixtures après l’essai.

**WSL depuis la racine du dépôt.** Réutiliser le Metro Initialization déjà actif. S’il est arrêté, lancer le bloc suivant.

```sh
cd apps/mobile
env -u CI EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 EXPO_NO_GIT_STATUS=1 \
  BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization \
  EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443 \
  node ./node_modules/expo/bin/cli start --dev-client --localhost --port 8083 --max-workers 1
```

**PowerShell.** Si l’AVD est arrêté, le développeur le lance avec `Start-Process -FilePath "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -ArgumentList @('-avd', 'Bunny_Talks_Qualification_3C4')`. Utiliser une session DevTools sans point d’arrêt actif. Si le parcours Initialization chargé par Metro est déjà ouvert, garder ce runtime après les contrôles d’identité ci-dessous.

```powershell
$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
$ExpectedHash = '824118a82317bc6843a258b302becb1a8b07fd1f989c88a8fb3a3837f203f2e3'
& $Adb devices -l
$Serial = Read-Host 'Serial de Bunny_Talks_Qualification_3C4'
if ((& $Adb -s $Serial get-state) -ne 'device' -or
    (& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne 'Bunny_Talks_Qualification_3C4' -or
    (& $Adb -s $Serial shell getprop ro.build.version.sdk) -ne '37' -or
    (& $Adb -s $Serial shell getprop ro.product.cpu.abi) -ne 'x86_64') { throw 'Cible ADB incorrecte' }
$Installed = @(& $Adb -s $Serial shell pm path $Package)
if ($Installed.Count -ne 1 -or $Installed[0] -notmatch '^package:(/[^\s]+/base\.apk)$') {
  throw 'APK unique Initialization introuvable'
}
$InstalledPath = $Installed[0] -replace '^package:', ''
$Hash = (& $Adb -s $Serial shell toybox sha256sum $InstalledPath) -split '\s+'
if ($LASTEXITCODE -ne 0 -or $Hash[0] -ne $ExpectedHash) { throw 'Empreinte incorrecte' }
```

Si l’entrée Initialization doit être rouverte sous Metro, exécuter le bloc suivant dans le même terminal.

```powershell
$Mappings = @(& $Adb -s $Serial reverse --list)
if ($LASTEXITCODE -ne 0) { throw 'Redirections ADB indisponibles' }
if (-not ($Mappings -match '\btcp:8083\s+tcp:8083\s*$')) {
  & $Adb -s $Serial reverse --no-rebind tcp:8083 tcp:8083
  if ($LASTEXITCODE -ne 0) { throw 'Redirection Metro indisponible' }
}
$Bundle = 'http://127.0.0.1:8083/apps/mobile/qualification/crypto/entry.bundle?platform=android&dev=true&minify=false&app=fr.bunnytalks.mobile.cryptoinitialization'
$Link = "exp+bunny-talks://expo-development-client/?url=$([uri]::EscapeDataString($Bundle))"
& $Adb -s $Serial shell am start -W -a android.intent.action.VIEW -d $Link $Package
```

Dans l’hôte au repos, toucher **Ouvrir le banc crypto 3B**. Lancer chaque contrôle ci-dessous une seule fois dans son espace de fixture. Attendre le résultat **OK** et relever la catégorie et les compteurs avant le bouton suivant, qui remplace le relevé précédent. Si la préparation ou le contrôle échoue, conserver le résultat et l’état de la fixture.

| Bouton 3B                                             | Résultat attendu                                                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Refuser un fichier absent**                         | `FILE`                                                                                                                 |
| **Refuser un fichier vide**                           | `FILE`                                                                                                                 |
| **Refuser un fichier tronqué**                        | `FILE`                                                                                                                 |
| **Refuser une clé absente**                           | `KEY`                                                                                                                  |
| **Observer le refus d’une corruption SQLite alignée** | `SDK`                                                                                                                  |
| **Observer un refus avec une clé erronée**            | `SDK`                                                                                                                  |
| **Transfert de garde et contention SQLite native**    | Refus `UNAVAILABLE` sous le verrou puis réouverture après libération. Attendre le verdict **OK** de l’action complète. |

Pour les six refus d’ouverture, le verdict **OK** inclut la comparaison des fichiers et des entrées SecureStore de la fixture avant et après le refus, et l’absence de KDF supplémentaire. Les écritures et dérivations affichées incluent la création initiale de la fixture. La contention utilise d’autres fixtures. Le refus de création avant réservation est couvert séparément sous Node, avec des erreurs d’énumération simulées. La distinction native entre absence d’entrée SecureStore et invalidation reste à qualifier. [Boutons et oracles 3B](../../apps/mobile/qualification/crypto/diagnostics/initialization-diagnostics.ts) · [Tests Expo](../../apps/mobile/tests/integration/vault/expo-local-store.test.ts) · [Tests de façade](../../apps/mobile/tests/unit/vault/initial-device-application.test.ts)

### Résultat exploratoire du scénario 7

**PASS exploratoire sous Metro**, rapporté par le développeur sur l’AVD synthétique avec l’APK de référence inchangé et le même PID `11977` du début à la fin. Les sept actions 3B ont affiché **OK** : fichier absent, fichier vide, fichier tronqué, clé absente, corruption SQLite alignée, clé erronée, transfert de garde et contention SQLite native. Le verdict s’appuie sur les assertions existantes du banc. Les captures individuelles et les compteurs détaillés n’ont pas été transmis. L’énumération Expo ambiguë avant création, l’invalidation native SecureStore et la qualification avec bundle embarqué étaient hors périmètre de cet essai.

### Ressources et efficacité des opérations

#### Mesures 3C4 réutilisées

| Mesure                                               | Observation sous Metro                                                                                                                                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mémoire au retour sur 004                            | PSS 462 679 → 438 431 Kio, RSS 600 272 → 576 388 Kio, PSS Native Heap 282 237 → 282 041 Kio, PID stable                                                                                              |
| Durée d’ouverture lors des trois reprises locales 3B | 229 / 199 / 209 ms pour `reservation`, `identity` et `ready`                                                                                                                                         |
| Durée des mêmes reprises                             | 1 682 / 1 683 / 1 588 ms                                                                                                                                                                             |
| Argon2id                                             | Deux dérivations lors des préparations `reservation` et `ready` documentées, puis une lors de chacune des trois reprises par mot de passe                                                            |
| Écritures des reprises                               | Aucune allocation, clé ou réservation recréée. Une identité et un `ready` après `reservation`, seulement `ready` après `identity`, aucune tentative parmi les cinq opérations suivies après `ready`. |
| Retard maximal du minuteur JS, période 40 ms         | 340 / 316 / 271 ms lors des mêmes reprises. Il mesure le délai du minuteur JS pendant l’action.                                                                                                      |
| Démarrages `COLD`                                    | `TotalTime` 3 927 ms sur 004 et 2 266 ms sur l’AVD synthétique lors du scénario 6. Les deux valeurs sont des mesures de lancement Android dans des contextes différents.                             |

[Relevé de 004](#résultat-exploratoire-sur-004--2-décembre-2026) · [Reprises locales et écritures](#résultat-exploratoire-du-scénario-2--2-décembre-2026) · [Reçu du scénario 6](#résultats-exploratoires-des-scénarios-5-et-6)

Le test Node/SQLCipher instrumenté, rejoué pour ce scénario, confirme un reçu terminal froid à **0 KDF, 1 ouverture et 1 fermeture, 1 lecture, 0 écriture du journal et 0 requête de reçu**. Le rapprochement d’un reçu encore incertain requiert **0 KDF, 2 ouvertures et 2 fermetures, 2 lectures, 1 écriture du journal et 1 requête de reçu**. À chaud, la découverte utilise le store déjà ouvert et le test de concurrence refuse de dupliquer la validation, les ouvertures et la préparation du KDF. Les compteurs de coffre excluent la coordination Expo et SecureStore. La façade valide la session persistée à froid, ce qui ajoute un GET distinct des requêtes d’amorçage. [Compteurs du workflow](http-initial-device-bootstrap.md#mesures-client-acceptées-à-létape-2) · [Test SQLCipher](../../apps/mobile/tests/integration/vault/local-crypto-initialization.test.ts) · [Tests de façade](../../apps/mobile/tests/unit/vault/initial-device-application.test.ts)

#### Premier relevé ADB sur l’AVD synthétique

Le 2 décembre 2026, le relevé en lecture seule a confirmé l’AVD API 37 x86_64, le SHA-256 de référence et le PID `11977`. PSS 456 120 Kio, RSS 600 376 Kio et PSS Native Heap 285 153 Kio. Les compteurs d’images cumulés du processus indiquaient 1 202 images, 111 classées irrégulières (9,23 %), une médiane à 18 ms et un 95e percentile à 36 ms. Dans une fenêtre hôte de 5 198 ms sans action déclenchée par le relevé, le compteur CPU du même PID a avancé de 2 ticks utilisateur et 18 ticks système (`CLK_TCK = 100`, soit 200 ms CPU au total). La visibilité de l’activité n’a pas été attestée pendant cette fenêtre. Ces instantanés ne mesurent ni un pic mémoire ni le coût d’une action identifiée. [Mesures Android](https://developer.android.com/tools/dumpsys)

#### Protocole utilisé pour le relevé sous charge

Le développeur a exécuté **Création concurrente, reprise et échange** sur sa fixture 3B dans l’AVD synthétique. Le protocole est conservé pour interpréter le relevé. La fixture nominale est désormais consommée sur cet AVD et son état doit être conservé. Le profil et l’APK sont ceux du [lancement validé pour le scénario 7](#refus-des-états-locaux-invalides-sur-lavd-synthétique).

Dans PowerShell, sélectionner l’AVD, vérifier le PID et préparer le relevé par paquet. Le premier intervalle sert de référence au repos, sur le panneau 3B au premier plan.

```powershell
$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
& $Adb devices -l
$Serial = Read-Host 'Serial de Bunny_Talks_Qualification_3C4'
if ((& $Adb -s $Serial get-state) -ne 'device' -or
    (& $Adb -s $Serial emu avd name | Select-Object -First 1) -ne 'Bunny_Talks_Qualification_3C4') {
  throw 'Cible ADB incorrecte'
}
$AppPid = & $Adb -s $Serial shell pidof $Package
if ($LASTEXITCODE -ne 0 -or $AppPid -notmatch '^\d+$') { throw 'PID Initialization non confirmé' }
$TickRate = & $Adb -s $Serial shell getconf CLK_TCK
if ($LASTEXITCODE -ne 0 -or $TickRate -notmatch '^[1-9]\d*$') { throw 'CLK_TCK indisponible' }

function Read-AppCpu {
  $row = & $Adb -s $Serial shell run-as $Package cat "/proc/$AppPid/stat"
  if ($LASTEXITCODE -ne 0 -or $row -notmatch "^$AppPid \(") { throw 'Compteurs CPU indisponibles' }
  $fields = ($row -replace '^\d+ \(.*\) ', '') -split '\s+'
  if ($fields.Count -lt 13 -or $fields[11] -notmatch '^\d+$' -or
      $fields[12] -notmatch '^\d+$') { throw 'Compteurs CPU incomplets' }
  [pscustomobject]@{ User = [long]$fields[11]; System = [long]$fields[12] }
}

# Laisser 3B au premier plan pendant cet intervalle.
$IdleWindow = [Diagnostics.Stopwatch]::StartNew()
$IdleBefore = Read-AppCpu
Start-Sleep -Seconds 5
$IdleAfter = Read-AppCpu
$IdleWindow.Stop()
[pscustomobject]@{
  PID = $AppPid
  IdleWindowMs = $IdleWindow.ElapsedMilliseconds
  IdleUserTicks = $IdleAfter.User - $IdleBefore.User
  IdleSystemTicks = $IdleAfter.System - $IdleBefore.System
  TicksPerSecond = $TickRate
}
& $Adb -s $Serial shell dumpsys meminfo $AppPid |
  Select-String 'MEMINFO in pid|TOTAL PSS:|^\s*Native Heap\s+\d'
```

Le bloc suivant remet à zéro uniquement les compteurs graphiques du paquet. Déclencher l’action quand le terminal le demande. Pendant l’action, toucher **Réactivité** une fois si le bouton est accessible sans défilement. Relever si le compteur répond avant le résultat final. Rendre la main au terminal dès que le verdict s’affiche.

```powershell
& $Adb -s $Serial shell dumpsys gfxinfo $Package reset | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Compteurs graphiques non réinitialisés' }
$Window = [Diagnostics.Stopwatch]::StartNew()
$Before = Read-AppCpu
[void](Read-Host 'Lancer « Création concurrente, reprise et échange » et presser Entrée au verdict')
$After = Read-AppCpu
$Window.Stop()
if ((& $Adb -s $Serial shell pidof $Package) -ne $AppPid) { throw 'Le PID a changé' }
[pscustomobject]@{
  PID = $AppPid
  WindowMs = $Window.ElapsedMilliseconds
  ActionUserTicks = $After.User - $Before.User
  ActionSystemTicks = $After.System - $Before.System
  TicksPerSecond = $TickRate
}
& $Adb -s $Serial shell dumpsys gfxinfo $Package |
  Select-String 'Graphics info for pid|Total frames rendered|Janky frames:|^50th percentile:|^95th percentile:'
& $Adb -s $Serial shell dumpsys meminfo $AppPid |
  Select-String 'MEMINFO in pid|TOTAL PSS:|^\s*Native Heap\s+\d'
```

Conserver le verdict, les durées, le retard JS, les compteurs 3B et les agrégats ADB. Le banc attend un seul gagnant, deux KDF à la création, un à la reprise par mot de passe et zéro à la reprise par récupération. Il exige une écriture aboutie par opération instrumentée et aucune issue incertaine. La fenêtre externe inclut le délai des appuis et les relevés. Le compteur d’images porte sur les images effectivement produites, dont celles des interactions. Avec peu d’images, relever le résultat tactile et le nombre d’images plutôt qu’interpréter un percentile. Les deux instantanés mémoire situent l’empreinte au repos et après action. Garder la preuve existante si l’accès à `/proc` ou aux compteurs graphiques échoue.

Sous Metro, cette mesure peut orienter une investigation ciblée si elle révèle un coût grossier ou un travail répété. Le bundle embarqué `__DEV__ = false` permet de répéter le contrôle sur un contexte équivalent et de vérifier l’effet du mode d’exécution. Le coût CPU, la fluidité sur téléphone modeste et la consommation de batterie représentatives exigent ensuite un appareil physique compatible et une référence au repos. Les rails ODPM, lorsqu’ils sont disponibles, couvrent l’appareil entier. Les données actuelles ne justifient aucune optimisation ni conclusion sur l’énergie. [Power Profiler Android](https://developer.android.com/studio/profile/power-profiler)

#### Résultat exploratoire du scénario 8

**OK rapporté par le développeur** sous Metro sur `Bunny_Talks_Qualification_3C4`, APK de référence inchangé et PID `11977` conservé. L’action nominale a compté une tentative et une écriture aboutie pour chacune des opérations allocation, clé, réservation, identité et `ready`, zéro issue incertaine et trois dérivations Argon2id. Les deux ouvertures en création ont duré 96 et 673 ms, le provisionnement SQLCipher 22 ms et les deux ouvertures en reprise 97 ms chacune. Durée de l’action 3 754 ms, retard maximal du minuteur JS 389 ms.

| Relevé ADB                 | Valeur                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| CPU sur la fenêtre externe | 37 806 ms de fenêtre, 268 ticks utilisateur, 384 ticks système, `CLK_TCK = 100`, soit 6 520 ms CPU cumulés du processus |
| Images sur la fenêtre      | 193 images, 9 irrégulières (4,66 %), médiane 18 ms, P95 26 ms                                                           |
| Mémoire                    | PSS du Heap natif 283 861 → 289 161 Kio. PSS final 458 731 Kio et RSS final 603 384 Kio.                                |

La fenêtre ADB dépasse celle de l’action. Le CPU cumulé inclut le reste de la fenêtre et le relevé au repos transmis est incomplet. Les totaux mémoire initiaux sont incomplets et les valeurs disponibles sont ponctuelles. Le développeur n’a pas pu toucher **Réactivité** pendant l’action. Ces observations laissent ouverts l’attribution du CPU, le pic mémoire, la réponse à un geste sous charge et la consommation de batterie. Le retard JS mérite d’être consigné à la comparaison embarquée. Il ne justifie aucune optimisation à ce stade.

### Résultats de la candidate embarquée

Le développeur rapporte un build réussi en 4 min 55 s, avec 381 tâches exécutées. Cible `fr.bunnytalks.mobile.cryptoinitialization`, Android Debug sur API 37 x86_64, Hermes embarqué. Les trois empreintes ont été recalculées sur l’artefact local. La comparaison avec l’APK installé a été confirmée par le développeur.

| Élément       | Empreinte SHA-256                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------- |
| APK           | `c179318e9f87d2a93fe5b1da563cabb55ca3cc9c00438a81da28512ef54338d0`                                |
| Bundle Hermes | `9994d19e7b1784a55c0699ad71f6c46c40e477fc55925ae9c919d3a22dfa2eed`                                |
| CA embarquée  | `63:E5:59:F2:2D:90:48:A8:51:05:00:AC:38:6A:5F:F8:62:1B:1A:E5:1A:40:C7:4E:03:99:D3:2B:04:B5:23:0B` |

Les signatures des deux APK comparés étaient valides et leur certificat signataire était identique. L’inspection a confirmé la même CA et la politique réseau compilée attendue. La comparaison a utilisé `initialization-https-3c3-reference.apk`. L’inventaire des DEX et des bibliothèques natives est identique. Les DEX sont identiques octet pour octet et trois bibliothèques recompilées diffèrent (`libappmodules.so`, `libexpo-modules-core.so`, `libexpo-sqlite.so`). Les observations Android et le relevé PostgreSQL ci-dessous proviennent du développeur.

- **004, mise à jour sans effacement.** Installation avec `adb install -r` et empreinte installée conforme. Metro arrêté, `__DEV__ = false` confirmé. La Safe Area et la navigation tactile dans les deux sens sont conformes. Le reçu `committed · local-journal` reste accessible sans ressaisie. Le retour au premier plan conserve le PID `13704`. Après arrêt explicite de la façade puis aller-retour entre panneaux, les actions restent désactivées. Après redémarrage sur le PID `14505`, le même reçu est retrouvé à froid. [Procédure](#mise-à-jour-sans-effacement-de-004)
- **AVD vierge `Bunny_Talks_Qualification_3C4_Final`, compte synthétique 006.** Même APK. `files` est absent avant le premier lancement, puis contient uniquement `profileInstalled` avant la création. `SQLite` apparaît lors de la création réussie, avec `local-attempt-open`. Abandon et reprise rapportés sur le PID `4093`. La reprise se termine trop vite pour observer son annulation. **PASS applicatif** pour le passage en arrière-plan pendant la confirmation de sauvegarde. Le développeur confirme que les champs sensibles sont visuellement effacés au retour et que le PID `4093` est conservé. L’annulation ramène à `ready-without-operation`. Les copies de secrets en mémoire et le chevauchement exact avec une opération native restent hors preuve. L’activation suivante réussit. Après redémarrage sur le PID `7230`, le reçu froid est `committed · local-journal`. Les huit compteurs PostgreSQL ciblés de 006 valent 1 : compte, coffre, publication, opération, reçu, rattachement, appareil autorisé et reçu corrélé. [Requête de contrôle](#relevé-postgresql-de-005-en-lecture-seule)
- **Reprise 3B après `reservation`.** Préparation rapportée à `1/1/1/0/0` dans l’ordre allocation, clé, réservation, identité, `ready`. La capture de préparation n’a pas été transmise. Force-stop confirmé, PID `7230 → 8296`, verdict **OK**. Les assertions du banc incluent la conservation de la publication. La reprise compte `0/0/0/1/1`, une dérivation Argon2id et zéro issue incertaine. Ouverture 160 ms, durée 1 381 ms, retard maximal du minuteur JS 234 ms. Le point visé suit une écriture achevée. [Oracle et compteurs](#arrêt-forcé-après-reservation-sur-lavd-synthétique)
- **Refus 3B représentatif.** **Refuser un fichier absent** donne **OK**, avec catégorie `FILE`. Une tentative et une écriture aboutie pour chacune des cinq opérations instrumentées, deux dérivations Argon2id et zéro issue incertaine. Le verdict couvre la conservation des témoins et l’absence de KDF supplémentaire lors du refus. Provisionnement SQLCipher 9 ms, ouverture en création 444 ms, ouverture refusée 19 ms, durée 1 491 ms, retard maximal JS 141 ms. PID `8296` conservé, puis reçu `committed · local-journal` de 006 relu dans l’hôte. [Oracle de refus](#refus-des-états-locaux-invalides-sur-lavd-synthétique)

| Point de mesure             | PSS (Kio) | RSS (Kio) | Native Heap PSS (Kio) |
| --------------------------- | --------: | --------: | --------------------: |
| 004, initial                |   170 568 |   300 956 |                33 877 |
| 004, retour au premier plan |   184 199 |   317 288 |                38 725 |
| 004, après redémarrage      |   176 269 |   308 300 |                34 561 |
| 006, après création         |   191 723 |   336 820 |                39 848 |
| AVD final, reprise 3B       |   177 605 |   315 988 |                32 658 |

Les mesures embarquées et Metro ont été recueillies sur des séquences et dans des conditions différentes. Elles décrivent des points de mesure et les opérations effectivement comptées. Le pic mémoire, la consommation d’énergie et la fluidité tactile sous charge restent hors preuve. Aucun travail redondant parmi les écritures instrumentées n’a été observé à la reprise et aucune anomalie de performance reproductible ne justifie une optimisation.

### Clôture de 3C4

**3C4 est définitivement clôturé et accepté après revue indépendante finale le 2 décembre 2026.** La clôture couvre la candidate Initialization HTTPS identifiée ci-dessus, Android Debug API 37 x86_64 sur émulateur, avec Hermes embarqué. Elle inclut le PASS applicatif confirmé sur 006 ainsi que les limites et reports ci-dessous.

- **Sécurité et conservation.** Seul `none` autorise la création. La garde repère une liste ambiguë, une réservation divergente et les traces locales avant l’`INSERT`. Le verrou reste détenu de la vérification à la remise au SDK, après confirmation de la réservation durable. Le test 5A apporte la preuve de lecture à froid d’un journal `prepared` sans émission ni réécriture sous Node/SQLCipher. La création vierge, le refus `FILE` et la lecture après mise à jour complètent ces preuves dans le runtime Android. [Garde Expo](#ordre-des-protections-de-stockage) · [Preuve 5A](#résultats-exploratoires-des-scénarios-5-et-6)
- **Simplicité et coûts.** Le contrôle avant insertion et la relecture positive après commit se font sur la même connexion et protègent deux frontières distinctes. Les lectures des clés sont nécessaires au moment de la décision sous verrou. La liste du parent n’est lue qu’après l’échec de la liste du répertoire cible. L’adaptateur partage ses conventions sur Android et iOS. Le rendu iOS et les comportements natifs iOS restent à qualifier. Le banc Initialization utilise une seule Safe Area autour des deux panneaux. L’import interne React Native 0.86.3 est validé sur ce bundle Android et reste à revoir lors d’une mise à niveau.
- **Hygiène.** Le jalon conserve la correction Safe Area, la garde Expo, leurs assertions et le contrôle 5A dans le banc SQLCipher existant. La sonde d’énumération a été retirée et l’action 3B nominale restaurée. L’examen ciblé du code n’a trouvé aucune sonde, point d’arrêt ajouté aux sources ou dépendance supplémentaire. Le signalement ESLint préexistant dans le diagnostic 3B reste hors du diff. Aucun nettoyage obligatoire identifié. Les AVD, données, artefacts, CA et signatures sont préservés.
- **Vérifications automatisées de clôture.** 118 tests réussis dans cinq suites ciblées (adaptateur Expo, composition SQLCipher, écran, runtime et réducteur de qualification), typecheck mobile, ESLint ciblé et Prettier. La campagne de 181 tests réalisée avant la candidate reste la référence pour les suites complémentaires de façade, de journal et d’activation.

#### Limites et reports acceptés

- L’annulation d’une reprise en cours et l’exclusion observable d’un deuxième appui restent à établir sur la candidate. Le PASS applicatif à la confirmation couvre l’effacement visuel des champs. L’effacement des copies de secrets en mémoire et le chevauchement exact avec une opération native Argon2id ou SQLite restent hors preuve.
- Échec réel d’énumération avant création sur Android, invalidation ou perte d’alias Keystore, réinstallation ou restauration système. La preuve du refus avant `INSERT` repose sur les sources Expo et les tests Node. La campagne embarquée couvre la vraie absence du dossier SQLite et un refus d’ouverture `FILE`.
- Exclusion interprocessus générale, interruption Android sur `prepared`, perte réelle de réponse réseau Android et coupure au milieu d’un calcul Argon2id ou d’un commit SQLite. Le scénario 5A Android reste non concluant et 5B sous Metro s’arrête après réception.
- Appareil physique, CPU par opération, pic mémoire, fluidité tactile sous charge, énergie, iOS et Release. Le verrou iOS reste en vigueur. OpenE2EE 14.5.0 et le coffre V1 restent expérimentaux. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants avant production. [ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md)

## État des preuves

| Domaine             | Observation établie                                                                                                                                                                                                                                                                                                                               | Travail ouvert                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK OpenE2EE 14.5.0 | Régressions Node, migration locale 14.4.0 → 14.5.0 et diagnostics Android/Hermes. Reprise 3B après arrêt forcé à la frontière `reservation` sur la composition 3C4.                                                                                                                                                                               | Qualification des autres environnements et de production.                                                                                                                                 |
| SQLCipher et coffre | En 3C4, création vierge et refus `FILE` sur Android/Hermes. Argon2id natif : quatre vecteurs courts et un calcul complet comparés aux références sur Android 17/Hermes.                                                                                                                                                                           | Appareil physique, pic mémoire, interruptions en cours d’opération, iOS et production.                                                                                                    |
| HTTPS               | OkHttp sur AVD Android 17 x86_64 : 33/33 scénarios sur la candidate debug corrigée, chevauchement, fermeture bornée, rejet natif, absence de troisième émission et APK construit/installé identique. Cinq scénarios 3C2-C avec la CA durable sur Initialization HTTPS. Candidate URLSession, démarrage Release et laboratoire iOS sur simulateur. | Parcours métier iOS, appareils physiques, mémoire, énergie, transport déployé et qualification de production. Les résultats Android sont limités aux candidates et aux scénarios décrits. |

Pour préparer une réouverture, relever le paquet, la version, le mode de build et le PID initial. Vérifier la présence du témoin assaini avant arrêt forcé, puis sa comparaison au même état sur un nouveau PID. En cas de clé absente ou invalide, exiger le refus sans recréation des données. Utiliser un environnement isolé pour les scénarios d’état neuf. Les noms et le plan de séparation des entrées figurent dans l’[architecture mobile](mobile-architecture.md#isolation-des-diagnostics-cryptographiques).

Les limites de l’ancien SDK restent dans le [rapport de migration](open-e2ee-14-5-migration.md). Le POC 14.4.0 relève de la comparaison. La version expérimentale active est **14.5.0**. La correction après substitution d’identité propre ne clôt ni l’import atomique, ni l’autorisation individuelle et l’anti-rejeu des appareils (SEC-CRYPTO-002 et SEC-CRYPTO-003).

Rapports et procédures de référence. [OpenE2EE Android](mobile-open-e2ee-qualification.md), [coffre Android](android-vault-qualification.md), [Argon2id natif](native-argon2-qualification.md), [qualification HTTPS](native-https-foundation.md).
