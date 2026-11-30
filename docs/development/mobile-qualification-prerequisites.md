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

Réutiliser `apps/mobile/qualification/certificates.sh` uniquement dans le flux historique déjà exécuté; la passe 3C2-C ne régénère ni ne renouvelle ces certificats. Ne copier que la CA publique dans le profil Android `initialization`; garder la clé privée et les autres certificats hors dépôt. La proposition initiale d'utiliser uniquement `debug-overrides` est abandonnée : Android ajoute ces ancres à toutes les configurations Debug. La configuration 3C2-C utilise plutôt un `domain-config` pour l'hôte exact `10.0.2.2`, cleartext interdit partout, et l'APK Debug de qualification n'est pas un Release standard. Le XML fixture HTTPS existant autorise HTTP vers `10.0.2.2` pour les essais de redirection; ne pas le réutiliser tel quel. L'API préparée écoute uniquement `127.0.0.1:30443` dans WSL; l'origine AVD visée est `https://10.0.2.2:30443`. Windows a déjà confirmé `TcpTestSucceeded=True` vers `127.0.0.1:30443`; cela vérifie seulement le point d'entrée Windows, pas le trajet AVD ni TLS.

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

3C3 portera la qualification Android nominale : inscription synthétique, confirmation de sauvegarde, activation, reçu chaud/froid. 3C4 portera la résilience et les ressources : abandon pendant une phase native, opération déjà engagée en arrière-plan, arrêt forcé puis reprise avec le journal original. Pour la découverte, relever les résultats de `File.info` et `Directory.list` pour fichier absent/vide, auxiliaires seuls, permissions refusées et erreur d'énumération. Vérifier que SecureStore distingue clé absente, lecture refusée et valeur présente, puis que SQLite classe base absente/vide, WAL/SHM orphelins, réservation absente/divergente et erreurs d'ouverture/lecture/fermeture. L'impossibilité d'inspecter reste indisponible et ne peut autoriser une création. Relever ouvertures/fermetures SQLCipher et appels Argon2id avant d'interpréter latence, mémoire ou consommation. Les tests Node traversent les workflows réels; SecureStore, fichiers, coordination Expo, Argon2id natif et transport de façade restent à qualifier ensemble.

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
import { serializeQualificationEnvironment } from './apps/api/local-env.mjs';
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

Pour les refus, démarrer plus tard la fixture historique `qualification/server.ts` avec les certificats déjà existants, son hôte loopback et ses ports 29443–29448; elle reste distincte du serveur Nest 3C2-B. Dans un terminal WSL, après avoir confirmé que ces ports sont libres :

```sh
cd /home/nicolas/bunny-talks/apps/mobile
BUNNY_HTTPS_STANDARD_JSON=1 FIXTURE_HOST=127.0.0.1 FIXTURE_PORT=29443 \
  node --experimental-strip-types qualification/server.ts '/tmp/<répertoire-certificats-déjà-existant>'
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

## État des preuves

| Domaine             | Observation établie                                                                                                                                                                                                                                                                                                                               | Travail ouvert                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK OpenE2EE 14.5.0 | Régressions Node et migration locale 14.4.0 → 14.5.0. Diagnostic OpenE2EE sur Android/Hermes.                                                                                                                                                                                                                                                     | Nouvelle réouverture après arrêt forcé sur la composition actuelle, provenance et qualification des autres environnements.                                                                                                        |
| SQLCipher et coffre | Essais Android/Hermes avec état factice, refus de certaines clés et réouverture observée dans les versions historiques. Argon2id natif : quatre vecteurs courts et un calcul complet réussis avec sorties comparées aux références sur Android 17/Hermes.                                                                                         | Rejouer l’isolement et la réouverture après arrêt forcé, avec le même état et le même identifiant. Qualification complète encore ouverte : appareil physique, pic mémoire, interruptions, iOS, provenance complète et production. |
| HTTPS               | OkHttp sur AVD Android 17 x86_64 : 33/33 scénarios sur la candidate debug corrigée, chevauchement, fermeture bornée, rejet natif, absence de troisième émission et APK construit/installé identique. Cinq scénarios 3C2-C avec la CA durable sur Initialization HTTPS. Candidate URLSession, démarrage Release et laboratoire iOS sur simulateur. | Parcours métier iOS, appareils physiques, mémoire, énergie, transport déployé et qualification de production. Les résultats Android sont limités aux candidates et aux scénarios décrits.                                         |

Pour préparer une réouverture, relever le paquet, la version, le mode de build et le PID initial. Vérifier la présence du témoin assaini avant arrêt forcé, puis sa comparaison au même état sur un nouveau PID. En cas de clé absente ou invalide, exiger le refus sans recréation des données. Utiliser un environnement isolé pour les scénarios d’état neuf. Les noms et le plan de séparation des entrées figurent dans l’[architecture mobile](mobile-architecture.md#isolation-des-diagnostics-cryptographiques).

Les limites de l’ancien SDK restent dans le [rapport de migration](open-e2ee-14-5-migration.md). Le POC 14.4.0 relève de la comparaison. La version expérimentale active est **14.5.0**. La correction après substitution d’identité propre ne clôt ni l’import atomique, ni l’autorisation individuelle et l’anti-rejeu des appareils (SEC-CRYPTO-002 et SEC-CRYPTO-003).

Rapports et procédures de référence. [OpenE2EE Android](mobile-open-e2ee-qualification.md), [coffre Android](android-vault-qualification.md), [Argon2id natif](native-argon2-qualification.md), [qualification HTTPS](native-https-foundation.md).
