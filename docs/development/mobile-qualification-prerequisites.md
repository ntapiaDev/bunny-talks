# Prérequis de qualification mobile

Le workspace demande Node 24.7 à 24.x et pnpm 10.34.9. Le manifeste mobile fixe Expo 57.0.25, React Native 0.86.3, React 19.2.3, expo-sqlite 57.0.3 et expo-secure-store 57.0.4. Le Development Build intègre Hermes, SQLCipher via le plugin Expo SQLite, SecureStore et les modules natifs. Préparer les packages depuis la racine avec `pnpm -r --if-present build`. Sur Android, utiliser le SDK et le JDK compatibles avec le projet généré et sélectionner l’émulateur de test par son identifiant ADB. Sur iOS, les workflows Apple définissent la matrice macOS/Xcode et produisent des rapports limités à leur simulateur. Le minimum déclaré est iOS 16.4. Son exécution reste à vérifier.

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

Le transport métier mobile existant réutilise OkHttp sur Android, impose HTTPS, validation TLS native et nom d'hôte, refuse les redirections et applique ses limites. L'hôte 3C1 n'est accessible que sous `__DEV__` sur Android. 3C2-B ajoute un mode HTTPS explicite avec le serveur Nest natif, sans reverse proxy. Le profil qualification refuse les paramètres autres que `127.0.0.1:30443`, `API_TLS_MODE=https` et les deux chemins cert/clé. Nest conserve les contrôles HTTP déjà installés; aucune route HTTP additionnelle ni repli après échec TLS.

Réutiliser `apps/mobile/qualification/certificates.sh` dans un nouveau répertoire sous `/tmp` : il produit une CA et des certificats à durée de sept jours dont les SAN incluent `10.0.2.2`, `127.0.0.1` et `localhost`. Ne copier que la CA publique dans une configuration Android debug propre au profil `initialization`; garder la clé privée et les autres certificats hors dépôt. L'exception Android doit être `debug-overrides` uniquement, avec `cleartextTrafficPermitted=false` partout. Le XML de fixture HTTPS existant autorise HTTP vers `10.0.2.2` pour des essais de redirection : ne pas le réutiliser tel quel. L'API préparée écoute uniquement `127.0.0.1:30443` dans WSL; l'origine AVD visée est `https://10.0.2.2:30443`. Le trajet WSL localhost-forwarding → hôte Windows → AVD et les ports restent à vérifier en 3C2-C avant toute requête contenant un secret.

Pour garder le parcours reproductible et `__DEV__` actif, construire un APK **Debug** dédié avec bundle JS embarqué (configuration Gradle équivalente à `debuggableVariants=[]`), puis le démarrer sans Metro. Utiliser les deux variables de profil `BUNNY_CRYPTO_QUALIFICATION=initialization` et `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization`, l'identifiant existant et l'origine HTTPS. Aucun réglage de confiance ni autorité privée ne doit entrer dans l'APK standard ou Release. Avant les secrets synthétiques, vérifier sur l'AVD dédié le succès avec CA/nom attendus, le refus d'une CA inconnue, le refus d'un mauvais nom, l'absence de route HTTP et les ports d'écoute attendus.

#### Inscription, SMTP et compromission

Activer explicitement en développement `REGISTRATION_ENABLED`, `LOGIN_ENABLED` et `VAULT_BOOTSTRAP_ENABLED`. Le profil préparé fixe `API_HOST=127.0.0.1`, `API_PORT=30443`, `API_TLS_MODE=https`, le couple `API_TLS_CERT_FILE`/`API_TLS_KEY_FILE`, `DATABASE_URL`/`TEST_DATABASE_URL` sur le port 15433, et SMTP `127.0.0.1:2465` en TLS. Les identifiants et clés synthétiques sont indépendants. `BUNNY_API_ENV_FILE` sélectionne le fichier privé durable. Le mobile utilisera `EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN` ainsi que les deux variables du profil `initialization`. Garder l'hôte de liaison local et l'origine HTTPS qualification.

Le contrôle `PwnedPasswords` reste actif et n'a pas d'option de désactivation : une inscription réelle appelle `https://api.pwnedpasswords.com/range/<5 premiers caractères SHA-1>`, avec `Add-Padding`, délai borné, redirections refusées et échec fermé. La campagne doit utiliser un mot de passe synthétique et autoriser cette sortie HTTPS précise; seule la donnée dérivée transmise est le préfixe hexadécimal de cinq caractères, plus les métadonnées réseau. Sans accès, l'inscription échoue fermée et la campagne s'arrête. Ne pas substituer une liste courte, une réponse factice ou un faux succès. Aucun appel externe n'a été fait pendant la préparation.

Les tests possèdent un serveur `smtp-server` éphémère en mémoire, TLS vérifié et authentification factice. 3C2-B ajoute un récepteur de qualification de développement sur `127.0.0.1:2465` avec consultation JSON sur `127.0.0.1:8025`; la preuve reste en mémoire, bornée à 32 messages, 64 Kio/message et 1 Mio au total. Authentification, nom de serveur et TLS restent vérifiés avec l'autorité expérimentale explicitement chargée dans le processus (`NODE_EXTRA_CA_CERTS`); aucun `rejectUnauthorized=false`, log de message, fichier de preuve, compte réel ou fournisseur de production. La séquence métier demeure demande → lecture de la preuve synthétique → finalisation → login → session → amorçage.

Préparer un petit init Gradle et une configuration Network Security dédiés au profil `initialization`; le manifeste de qualification et le XML ajouteront seulement la CA publique comme ancre `debug-overrides`, en gardant le cleartext interdit. Le bundle sera embarqué dans un APK Debug (`__DEV__` actif) et lancé sans Metro. La configuration de fixture TLS existante ne convient pas car elle autorise le cleartext vers `10.0.2.2`.

#### Android, commandes d'inventaire utilisateur et suite

L'inventaire WSL ne voit aucun AVD et ne fournit pas `emulator`; il ne permet pas d'inspecter l'AVD Windows Pixel_8. Ne pas l'utiliser pour 3C3/3C4. Proposition à confirmer sous Windows : AVD dédié Android 17/API 37, image Google APIs x86_64, 4 cœurs virtuels, 4 Gio RAM et 8 Gio de partition utilisateur, identifiant distinct tel que `Bunny_Talks_Qualification_API_37`. Cela réutilise l'architecture x86_64 et la version Android des preuves HTTPS/natives antérieures, tout en gardant le SDK 36 comme niveau de compilation du projet et en préservant Pixel_8 et ses données. Confirmer la disponibilité de l'image API 37 et la virtualisation dans Android Studio avant création; ne créer ni démarrer ni modifier d'AVD en 3C2-A.

Le terminal Windows habituel est nécessaire pour observer les ports, AVD et ADB Windows, et pour valider le pont vers WSL. Commandes consultatives exactes (aucune ne démarre l'émulateur) :

```powershell
$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
Get-Item "$Sdk\emulator\emulator.exe", "$Sdk\platform-tools\adb.exe"
& "$Sdk\emulator\emulator.exe" -list-avds
& "$Sdk\platform-tools\adb.exe" devices -l
```

Après création autorisée de l'AVD dédié et vérification de son identité, 3C2-C pourra le démarrer explicitement avec `& "$Sdk\emulator\emulator.exe" -avd Bunny_Talks_Qualification_API_37`, puis contrôler son démarrage avec `& "$Sdk\platform-tools\adb.exe" devices -l`. L'installation ultérieure ciblera ce serial explicite uniquement; Pixel_8 ne sera jamais la valeur de serial.

Depuis le terminal WSL habituel, l'inspection Compose en lecture seule est :

```sh
docker compose --env-file apps/api/.env -f compose.yaml -p bunny-talks ps
ss -ltn
```

`ps` identifie le service sans afficher la configuration résolue ni les mots de passe. En 3C2-A, aucun `up`, `stop`, migration ou commande de volume n'a été exécuté. L'état rapporté du développeur et la limite Docker de Codex sont consignés séparément.

Après revue indépendante des garde-fous, générer les certificats une fois dans `/tmp` avec le script existant. Ses certificats serveur ont les SAN `10.0.2.2`, `127.0.0.1` et `localhost`, une durée de sept jours, et les clés sont créées sous `umask 077`. L'API vérifie SAN, paire, fenêtre de validité et permissions privées; SMTP réutilise le même certificat et son contrôle de nom Nodemailer. Copier uniquement `ca.pem` dans la configuration debug Android ultérieure; ne jamais copier la clé dans le dépôt. Au renouvellement, la procédure remplace explicitement et atomiquement les références TLS/CA, refuse les doublons et préserve les valeurs PostgreSQL/HMAC/reçu. Si l'APK Debug existe déjà, mettre à jour sa CA, reconstruire et répéter les refus TLS avant tout envoi.

3C2-B a préparé l'instance PostgreSQL persistante isolée, la sélection des variables dédiées, le serveur HTTPS Nest et le récepteur SMTP local. Après revue et confirmations opérationnelles du développeur, le jalon est accepté dans son périmètre serveur local. 3C2-C vérifiera les ports depuis Windows et WSL, préparera l'AVD dédié, contrôlera le trajet réseau et les refus TLS, puis inspectera le bundle Hermes embarqué pour la présence effective de `__DEV__`. Toute identité ou route différente arrête la campagne. Pixel_8, ses applications et ses données B1/3B sont hors cible.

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

La procédure opérationnelle ci-dessous reste conservée pour référence. Les opérations de démarrage, tests, certificats et contrôles décrits ont été confirmés comme exécutés par le développeur. 3C2-C est le prochain jalon, non commencé. Il préparera l'environnement Android dédié et vérifiera le trajet HTTPS, le confinement de la CA, l'identité de l'APK et la configuration effective du bundle Hermes. Le trajet WSL–Windows–AVD, la confiance TLS Android, l'APK et son bundle Hermes `initialization`, l'inscription depuis le téléphone, l'amorçage cryptographique natif complet, la résilience et les ressources mobiles, iOS, l'infrastructure et l'observabilité de production restent hors périmètre ou non exécutés.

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

### 8–10. Certificats, SMTP TLS et Nest HTTPS

Après les tests serveur et avant les lancements, dans un terminal WSL conservé pour la session :

```sh
umask 077
export BUNNY_3C2_WORK="$(mktemp -d /tmp/bunny-talks-3c2.XXXXXXXX)"
bash apps/mobile/qualification/certificates.sh "$BUNNY_3C2_WORK/certs"
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" node --input-type=module - "$BUNNY_3C2_WORK/certs" <<'NODE'
import { replaceQualificationTlsFiles } from './apps/api/local-env.mjs';
import { resolve } from 'node:path';
const directory = resolve(process.argv[2]);
replaceQualificationTlsFiles(process.env.BUNNY_API_ENV_FILE, {
  certFile: `${directory}/server.pem`,
  keyFile: `${directory}/server.key`,
  caFile: `${directory}/ca.pem`,
});
NODE
```

Les certificats/clefs temporaires sont sous `/tmp`, valides sept jours. Le renouvellement crée une nouvelle autorité et un nouveau jeu de certificats, puis remplace atomiquement les références `API_TLS_CERT_FILE`, `API_TLS_KEY_FILE` et `NODE_EXTRA_CA_CERTS`. La procédure refuse les clés dupliquées et conserve les valeurs PostgreSQL, HMAC et reçu. Elle ne touche pas au volume ou aux migrations. Si un APK de qualification a déjà été construit, remplacer aussi la CA publique dans le trust Android `debug-overrides`, reconstruire l'APK et refaire les contrôles de refus TLS avant requête. Après génération, confirmer les SAN et les modes avant démarrage :

```sh
openssl x509 -in "$BUNNY_3C2_WORK/certs/server.pem" -noout -ext subjectAltName -dates
stat -c '%a %n' "$BUNNY_3C2_WORK/certs/server.key" "$BUNNY_QUAL_ENV"
```

Dans chaque terminal WSL séparé, redéfinir explicitement les chemins de session et charger la CA publique comme confiance du processus. Les exports d'un terminal ne sont pas partagés :

```sh
export BUNNY_QUAL_ENV="$HOME/.config/bunny-talks/qualification/api.env"
export BUNNY_3C2_WORK="$(BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" node --input-type=module -e "import { dirname } from 'node:path'; import { readQualificationEnvironment } from './apps/api/local-env.mjs'; console.log(dirname(dirname(readQualificationEnvironment(process.env.BUNNY_API_ENV_FILE).API_TLS_CERT_FILE)))")"
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" NODE_EXTRA_CA_CERTS="$BUNNY_3C2_WORK/certs/ca.pem" node apps/api/tests/support/qualification-smtp-sink.mjs
```

```sh
export BUNNY_QUAL_ENV="$HOME/.config/bunny-talks/qualification/api.env"
export BUNNY_3C2_WORK="$(BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" node --input-type=module -e "import { dirname } from 'node:path'; import { readQualificationEnvironment } from './apps/api/local-env.mjs'; console.log(dirname(dirname(readQualificationEnvironment(process.env.BUNNY_API_ENV_FILE).API_TLS_CERT_FILE)))")"
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" NODE_EXTRA_CA_CERTS="$BUNNY_3C2_WORK/certs/ca.pem" pnpm --filter @bunny-talks/api dev
```

Contrôles locaux :

```sh
curl --fail --silent --show-error --cacert "$BUNNY_3C2_WORK/certs/ca.pem" https://127.0.0.1:30443/health/live
curl --fail --silent --show-error http://127.0.0.1:8025/messages
openssl s_client -connect 127.0.0.1:2465 -servername localhost -CAfile "$BUNNY_3C2_WORK/certs/ca.pem" -verify_return_error </dev/null
if curl --silent --show-error --cacert "$BUNNY_3C2_WORK/certs/unknown-ca.pem" https://127.0.0.1:30443/health/live; then exit 1; fi
if curl --silent --show-error --resolve wrong.invalid:30443:127.0.0.1 --cacert "$BUNNY_3C2_WORK/certs/ca.pem" https://wrong.invalid:30443/health/live; then exit 1; fi
if curl --silent --show-error --tlsv1.0 --tls-max 1.1 --cacert "$BUNNY_3C2_WORK/certs/ca.pem" https://127.0.0.1:30443/health/live; then exit 1; fi
```

La véritable requête d'inscription de 3C3/3C4 est distincte : elle conserve PwnedPasswords et requiert l'accès HTTPS sortant décrit plus haut. Aucun message ne doit être envoyé vers une boîte réelle.

### 11. Arrêt et conservation

Arrêter Nest et SMTP avec `Ctrl-C` dans leurs terminaux. Arrêter PostgreSQL sans supprimer le conteneur ni le volume :

```sh
BUNNY_API_ENV_FILE="$BUNNY_QUAL_ENV" docker compose --env-file "$BUNNY_QUAL_ENV" -f compose.yaml -f apps/api/tests/support/compose.qualification-persistent.yaml -p bunny-talks-3c2-qualification stop
```

Ne pas exécuter `down -v`, `volume rm`, `migrate reset` ou `migrate dev`. Garder `api.env` et son volume ensemble; les certificats temporaires peuvent expirer/disparaître sans rendre PostgreSQL inaccessible. La qualification Android ne commence qu'après 3C2-C.

### Prérequis de preuve 3C2-C

3C2-C conservera `BUNNY_CRYPTO_QUALIFICATION=initialization`, `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization` et l'origine HTTPS `https://10.0.2.2:30443`; il n'ajoutera ni cleartext ni confiance globale. Il devra démontrer le trust debug limité à cette origine, le refus de CA et de nom incorrects, l'absence de requête après redirection, et l'écoute API/SMTP strictement loopback. Le build Debug devra embarquer le bundle JS (Metro arrêté) et l'inspection du bytecode Hermes embarqué devra établir que la branche `__DEV__` est effectivement active dans ce binaire, avec paquet, mode, provenance, versions et résultat consignés. Aucune de ces vérifications Android n'a été lancée en 3C2-B.

## État des preuves

| Domaine             | Observation établie                                                                                                                                                                                                                                                             | Travail ouvert                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK OpenE2EE 14.5.0 | Régressions Node et migration locale 14.4.0 → 14.5.0. Diagnostic OpenE2EE sur Android/Hermes.                                                                                                                                                                                   | Nouvelle réouverture après arrêt forcé sur la composition actuelle, provenance et qualification des autres environnements.                                                                                                        |
| SQLCipher et coffre | Essais Android/Hermes avec état factice, refus de certaines clés et réouverture observée dans les versions historiques. Argon2id natif : quatre vecteurs courts et un calcul complet réussis avec sorties comparées aux références sur Android 17/Hermes.                       | Rejouer l’isolement et la réouverture après arrêt forcé, avec le même état et le même identifiant. Qualification complète encore ouverte : appareil physique, pic mémoire, interruptions, iOS, provenance complète et production. |
| HTTPS               | OkHttp sur AVD Android 17 x86_64 : 33/33 scénarios sur la candidate debug corrigée, chevauchement, fermeture bornée, rejet natif, absence de troisième émission et APK construit/installé identique. Candidate URLSession, démarrage Release et laboratoire iOS sur simulateur. | Parcours métier iOS, appareils physiques, mémoire, énergie, transport déployé et qualification de production. La qualification Android porte uniquement sur la fixture indiquée.                                                  |

Pour préparer une réouverture, relever le paquet, la version, le mode de build et le PID initial. Vérifier la présence du témoin assaini avant arrêt forcé, puis sa comparaison au même état sur un nouveau PID. En cas de clé absente ou invalide, exiger le refus sans recréation des données. Utiliser un environnement isolé pour les scénarios d’état neuf. Les noms et le plan de séparation des entrées figurent dans l’[architecture mobile](mobile-architecture.md#isolation-des-diagnostics-cryptographiques).

Les limites de l’ancien SDK restent dans le [rapport de migration](open-e2ee-14-5-migration.md). Le POC 14.4.0 relève de la comparaison. La version expérimentale active est **14.5.0**. La correction après substitution d’identité propre ne clôt ni l’import atomique, ni l’autorisation individuelle et l’anti-rejeu des appareils (SEC-CRYPTO-002 et SEC-CRYPTO-003).

Rapports et procédures de référence. [OpenE2EE Android](mobile-open-e2ee-qualification.md), [coffre Android](android-vault-qualification.md), [Argon2id natif](native-argon2-qualification.md), [qualification HTTPS](native-https-foundation.md).
