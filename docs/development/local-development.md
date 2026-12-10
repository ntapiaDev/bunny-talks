# Environnement local Bunny Talks

Dans un terminal Ubuntu/WSL, partir de la racine du dépôt avec Node 24 à partir de 24.7.0, pnpm 10.34.9 et les dépendances installées. Démarrer Docker Desktop et l’émulateur depuis Windows. Préparer `apps/api/.env` pour le standard ou le fichier privé `$HOME/.config/bunny-talks/qualification/api.env` pour la qualification. La [préparation PostgreSQL](postgresql-prisma-foundation.md) et les [prérequis du profil de qualification](mobile-qualification-prerequisites.md#3c2-b--procédure-opérationnelle-conservée) décrivent la création initiale, la génération Prisma et la migration gardée. Réexécuter la génération après une modification du schéma, puis appliquer les migrations explicitement après vérification de leur destination.

WSL et l’émulateur Windows restent le choix privilégié pour Metro, le design, les parcours utilisateur et le débogage interactif. GitHub Actions Linux est une option pour les compilations Android et les qualifications automatisées lourdes. Les machines macOS de Codemagic sont réservées en priorité aux besoins Apple. Les mesures représentatives de performances, mémoire, fluidité et énergie nécessitent des appareils physiques. [Mutualisation Android prévue en J2 bis](../product/roadmap.md#j2-bis--consolidation-technique-simplification-sécurité-résiduelle-et-optimisation-de-loutillage) · [Mesures physiques](technical-watchpoints.md#pv-08--profil-v1-et-mesures-sur-appareils-physiques)

## Démarrer et arrêter une session

| Profil        | PostgreSQL sur loopback                                                                         | Application                                                | Services associés                                                          |
| ------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| Standard      | Projet `bunny-talks`, volume `bunny-talks_bunny_postgres_data`, port 15432                      | API HTTP loopback de `apps/api/.env`, port 3000 par défaut | Metro 8082 en mode dev client hors ligne                                   |
| Qualification | Projet `bunny-talks-3c2-qualification`, volume `bunny-talks-3c2-qualification-data`, port 15433 | NestJS sur `https://127.0.0.1:30443` avec le fichier privé | SMTP TLS sur 2465 et boîte en mémoire sur `http://127.0.0.1:8025/messages` |

```sh
pnpm dev:up
pnpm dev:status
pnpm dev:down

pnpm dev:up --qualification
pnpm dev:status --qualification
pnpm dev:down --qualification
```

Laisser `dev:up` au premier plan. Utiliser un autre terminal pour consulter l’état ou demander l’arrêt, ou faire `Ctrl-C` dans le terminal de supervision. Chaque commande cible le profil et le dépôt dont elle est lancée. Les deux profils peuvent tourner ensemble. Le superviseur lance ses processus avec un environnement filtré, vérifie la destination PostgreSQL avec `db:up` et attend les écouteurs qu’il a créés ainsi que leurs sondes applicatives. Un second démarrage du même profil retrouve le superviseur existant. Si un processus lancé à la main occupe un port, arrêter ce processus depuis son propre terminal avant de réessayer.

Le démarrage vérifie les sorties du client Prisma et utilise le même relevé de fraîcheur que `pnpm check`. Si le client est périmé, exécuter `pnpm check` avant de redémarrer le profil. Le profil standard prépare aussi les packages consommés par Metro. Le profil HTTPS de qualification se limite à l’API et à ses dépendances. Le superviseur compile les sorties manquantes ou périmées lorsque les services qui les utilisent sont arrêtés. Les ports Metro 8082 et 8083 sont réservés, même quand les deux Metro sont arrêtés.

Le garde lance chaque commande ponctuelle dans son propre groupe de processus et sa propre session Linux. Même après la disparition du superviseur, il conserve le verrou jusqu’à ce que le groupe de la commande ne contienne plus de processus vivant. Une nouvelle session attend que le verrou se libère. Un descendant qui quitte ce groupe ou cette session sort du périmètre du garde. Docker reste responsable des opérations reçues par son daemon et de la gestion des conteneurs et volumes PostgreSQL.

`dev:down` et `Ctrl-C` arrêtent les services gérés par le superviseur. La boîte SMTP est vidée à l’arrêt. Les migrations, les tests, les installations et les builds mobiles sont des commandes distinctes.

Ouvrir la boîte SMTP locale dans le navigateur à l’adresse `http://127.0.0.1:8025/messages`. Le corps des e-mails de vérification est affiché en texte brut décodé. Copier la ligne du jeton telle quelle. Actualiser la page après une nouvelle demande. La boîte reste en mémoire et suit le cycle du service de qualification.

## Vérifications quotidiennes et Metro Initialization

```sh
pnpm check
pnpm dev:metro:initialization
```

`pnpm check` vérifie que le plan de préparation couvre les workspaces déclarés par pnpm, prépare les sorties Prisma et les packages nécessaires, puis exécute TypeScript, ESLint et Prettier. Le relevé partagé compare le contenu des entrées, y compris les manifests amont, et des sorties. Si un service utilise un `dist` à remplacer, arrêter le service indiqué et attendre la fin de son processus avant de relancer `pnpm check`. Les vérifications peuvent tourner avec les services actifs lorsque les sorties sont fraîches. Les migrations et les sélections Vitest restent des opérations séparées.

`pnpm dev:metro:initialization` ouvre le Metro de qualification en boucle locale sur 8083, au premier plan. Une configuration contradictoire, un port occupé ou une session encore en cours d’arrêt provoque un refus. Utiliser `Ctrl-C` pour l’arrêter. Les sorties restent protégées jusqu’à la fin du processus Metro, même si son port est déjà fermé. Le superviseur standard reste responsable de Metro 8082.

## Validation générale et PostgreSQL

Les suites ciblées servent à vérifier les changements du quotidien. Les workflows Quality et PostgreSQL portent les campagnes générales quand leurs résultats couvrent la preuve attendue. Les conditions d’un passage exhaustif local figurent dans les [règles de vérification](../../AGENTS.md#tests-preuves-et-performances).

`pnpm check all` installe le monorepo hors ligne dans une copie privée sur le disque Linux WSL. Prévoir un store pnpm déjà alimenté, le moteur Prisma compatible et environ 1 Gio pour la copie préparée, plus les sorties et fichiers temporaires du passage. La commande génère Prisma, compile les packages, lance les contrôles statiques et les suites du monorepo, puis compile et vérifie l’API ESM. Elle s’arrête au premier échec et indique les étapes omises.

`pnpm check postgres` exécute séparément les suites de persistance et HTTP sur un PostgreSQL jetable, avec sa propre copie et ses propres sorties compilées. Attendre la fin de chaque commande avant d’entamer la suivante. Pour une campagne 6B, consigner le même état des sources pour les deux commandes et les recettes spécialisées. [Prérequis PostgreSQL](postgresql-prisma-foundation.md#campagne-automatisée-postgresql) · [Matrice 6B](../audits/mobile-structural-audit.md#matrice-proposée-pour-le-lot-6b)

## Supervision du profil standard

`pnpm dev:up`, `pnpm dev:status` et `pnpm dev:down` pilotent aussi la supervision standard après son initialisation. Grafana est disponible sur <http://127.0.0.1:13001>. `pnpm dev:up --no-observability` coupe cette option pour la session. Le profil `--qualification` garde son API HTTPS, son PostgreSQL et son SMTP sans collecte par le projet standard. Le montage automatique WSL conserve les données entre les arrêts. [Montage durable](j1-b-quality-observability.md#préparer-le-montage-persistant-sous-wsl) · [Initialisation et tableaux de bord](j1-b-quality-observability.md#démarrer-et-vérifier)

## CA durable et renouvellement

Avec le fichier privé de qualification déjà configuré, lancer une première fois `pnpm dev:tls init`. La CA locale de dix ans et sa clé sont créées sous `$HOME/.config/bunny-talks/qualification/tls/`. Le certificat serveur utilise une nouvelle clé et reste valable au plus 90 jours avec les SAN `10.0.2.2`, `127.0.0.1` et `localhost`. Garder la CA, sa clé privée et `api.env` sous la protection de l’utilisateur. Le script refuse de remplacer une CA existante.

```sh
pnpm dev:tls init
pnpm android:build initialization-https

pnpm dev:tls renew
pnpm dev:down --qualification
pnpm dev:up --qualification
```

Le renouvellement vérifie la CA et sa clé, génère la paire serveur dans un nouveau répertoire privé et remplace atomiquement les trois références TLS d’`api.env`. Les identifiants PostgreSQL, valeurs HMAC et clés de reçu restent dans ce fichier. Le redémarrage charge la nouvelle paire. L’APK reste utilisable avec la même CA. Si la CA ou sa clé est perdue, invalide ou expirée, restaurer la paire ou décider explicitement de sa rotation. Une rotation demande un nouvel APK, son inspection et la revalidation des essais TLS avant tout parcours métier.

La [fixture HTTPS historique](native-https-foundation.md#préparer-la-fixture-et-requalifier-android) conserve sa recette à sept jours. Pour les seuls essais négatifs qui doivent utiliser la CA durable, préparer une fixture dans un répertoire neuf sous `/tmp` et la lancer séparément. La fixture utilise une CA inconnue indépendante et un SAN incorrect signé par la CA durable.

```sh
BUNNY_FIXTURE_WORK="$(mktemp -d /tmp/bunny-tls-fixture.XXXXXXXX)"
pnpm dev:tls negative "$BUNNY_FIXTURE_WORK/certs"
cd apps/mobile
BUNNY_HTTPS_STANDARD_JSON=1 FIXTURE_HOST=127.0.0.1 FIXTURE_PORT=29443 \
  node --experimental-strip-types qualification/https/server.ts "$BUNNY_FIXTURE_WORK/certs"
```

Consigner les résultats assainis et supprimer le répertoire temporaire après les essais. Les certificats de la fixture ne servent qu’aux essais pour lesquels ils ont été émis.

## Construire un APK Android

Le développeur contrôle l’arrêt de l’émulateur et des services avant compilation. Pour chaque build Android local qu’il souhaite confier à l’agent, donner une autorisation explicite pour ce build. Les modifications de configuration Windows, WSL, Gradle et Docker relèvent du développeur. La cause des plantages WSL signalés pendant des builds locaux reste indéterminée.

Depuis un terminal Ubuntu indépendant de VS Code, avec le SDK Android 36, Build Tools 36.0.0 et le JDK 17. Conserver les NDK `27.0.12077973` (Expo SQLite) et `27.1.12297006` (React Native).

```sh
pnpm android:build standard
pnpm android:build standard-release
pnpm android:build synthetic
pnpm android:build initialization
pnpm android:build initialization-https
pnpm android:build initialization-https --ca /chemin/absolu/ca-publique.pem
```

Gradle utilise deux workers par défaut et un daemon à usage unique si son lancement est nécessaire. Sur cet environnement WSL, privilégier `BUNNY_ANDROID_WORKERS=1 pnpm android:build initialization-https` lorsque les ressources sont contraintes. Le script affiche les sorties Expo et Gradle en direct. Le stage privé exclut l’injection d’`.env`. Le pilote inspecte le manifeste, les ressources, le ZIP et la signature avec les Build Tools. Pour HTTPS, il contrôle aussi Hermes, l’export `--dev false`, la politique réseau compilée et la CA publique incorporée. Il affiche le SHA-256 et les chemins de l’APK et du relevé. Les builds laissent l’installation et le lancement des services à l’utilisateur.

Le pilote crée son répertoire de travail privé sous `$HOME/.cache/bunny-talks/android` sur le disque Linux WSL et le retire en fin d’exécution. Le staging prépare les dépendances compilées du mobile avec le plan Metro et vérifie leur fraîcheur de part et d’autre de la copie sous la garde existante. Il vérifie l’espace disponible après la préparation. Prévoir aussi de l’espace pour les sorties Gradle. Les dépendances sont copiées et les projets générés `apps/mobile/android` et `apps/mobile/ios` sont exclus. En mode autonome, `stage-android.sh` utilise le même emplacement par défaut et accepte un `TMPDIR` privé sur disque Linux. Le script rend le chemin du stage à l’appelant, qui en assure le nettoyage après usage.

Le relevé `$HOME/.cache/bunny-talks/android/<profil>.apk.json` désigne l’APK inspecté par son nom relatif et son SHA-256. Le pilote alterne deux emplacements par profil et publie le relevé par renommage après l’APK correspondant. L’ancien relevé reste utilisable jusqu’au remplacement. Le chemin historique `<profil>.apk` reste disponible comme lien physique mis à jour en dernier. Après une interruption, se fier au relevé et à son SHA-256 pour identifier la candidate courante. Après un build réussi, deux APK au plus occupent de l’espace par profil, soit environ 150 Mio pour deux APK de 75 Mio. Le lien historique partage l’inode de la candidate courante et ne consomme pas une troisième copie. Pendant la publication, une copie de travail s’ajoute à ces deux emplacements. Ceux-ci sont réutilisés et ne constituent pas une archive. Conserver séparément les candidates de référence qui doivent survivre à la rotation.

Le mode natif Debug pilote notamment le débogage Android. La compilation JavaScript décide de `__DEV__`. Le profil explicite `initialization` sélectionne l’entrée `qualification/crypto/entry.tsx` via Gradle et active le parcours hôte Android avec l’origine exacte de qualification même si `__DEV__` vaut `false`. L’entrée produit est `index.ts`. Pour la qualification Android, démarrer l’APK HTTPS avec son bundle embarqué. Pour un contrôle visuel des sources, suivre l’[essai Metro du banc Initialization](mobile-qualification-prerequisites.md#essai-visuel-metro-avec-lapk-existant). Le Development Build standard utilise Metro via ADB reverse sur 8082. L’APK standard `fr.bunnytalks.mobile` et le diagnostic `fr.bunnytalks.mobile.cryptoinitialization` s’installent et s’utilisent indépendamment, avec des espaces de stockage Android distincts. Les deux builds Initialization partagent l’identifiant du diagnostic.

Pour une intervention ADB manuelle, relever le serial de la session, vérifier l’état `device`, puis demander le nom avec `adb -s <serial> emu avd name`. Pour le diagnostic, vérifier le nom `Bunny_Talks_Qualification_API_37`, l’API 37 et l’ABI x86_64. Un serial tel que `emulator-5554` peut être réutilisé après redémarrage ou attribué à `Pixel_8`. Lors d’une qualification, extraire l’APK installé et comparer son SHA-256 à celui affiché par le build.

## Installer et lancer depuis PowerShell Windows

Le poste conserve deux AVD. `Pixel_8` sert au développement et à l’application produit. `Bunny_Talks_Qualification_API_37` sert aux qualifications techniques et de sécurité. Ce dernier est enregistré sous ce nom et stocké dans le dossier `Pixel_8_2.avd`.

Après autorisation de la préparation locale, exécuter ce bloc dans Windows PowerShell 5.1. Il installe `bunny-android.ps1` et `profiles.json` dans `%LOCALAPPDATA%\Bunny Talks\Android CLI`. Les valeurs ci-dessous correspondent au poste de qualification. Adapter la distribution et le chemin Linux au premier usage si nécessaire. Pour conserver un AVD par défaut, choisir explicitement son nom dans `Avd`. La valeur `''` laisse le choix à chaque commande ciblée.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $ToolRoot = Join-Path $env:LOCALAPPDATA 'Bunny Talks\Android CLI'
    $SettingsPath = Join-Path $ToolRoot 'settings.json'
    $Settings = if (Test-Path -LiteralPath $SettingsPath) {
        Get-Content -LiteralPath $SettingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
    } else {
        @{ WslDistribution = 'Ubuntu'; WslRepository = '/home/nicolas/bunny-talks'; Avd = 'Bunny_Talks_Qualification_API_37' }
    }
    $Source = @(& wsl.exe --distribution $Settings.WslDistribution --exec wslpath -w "$($Settings.WslRepository)/apps/mobile")
    if ($LASTEXITCODE -ne 0 -or $Source.Count -ne 1) { throw 'WSL source path unavailable.' }
    $Entry = Join-Path $ToolRoot 'bin\bunny-android.ps1'
    $Profiles = 'qualification\android\profiles.json'
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Entry), (Join-Path $ToolRoot 'qualification\android') | Out-Null
    Copy-Item -LiteralPath (Join-Path $Source[0] 'scripts\android.ps1') -Destination $Entry
    Copy-Item -LiteralPath (Join-Path $Source[0] $Profiles) -Destination (Join-Path $ToolRoot $Profiles)
    if (!(Test-Path -LiteralPath $SettingsPath)) {
        $Settings | ConvertTo-Json | Set-Content -LiteralPath $SettingsPath -Encoding UTF8
    }
    & $Entry help
    if ($LASTEXITCODE -ne 0) { throw 'Windows Android tool verification failed.' }
    Split-Path -Parent $Entry
}
```

Une fois l’ajout au PATH utilisateur autorisé, ajouter manuellement le chemin `bin` affiché via **Variables d’environnement → Variables utilisateur → Path**. Ouvrir une nouvelle session PowerShell 5.1 depuis Windows, puis vérifier `Get-Command bunny-android` et `bunny-android help`. Le bloc de copie laisse le PATH, le profil PowerShell et la politique d’exécution sous le contrôle du développeur.

À chaque invocation, `bunny-android` compare les SHA-256 du script et de `profiles.json` à ceux des sources WSL. En cas d’écart ou de source inaccessible, la commande s’arrête avant ADB. Pour actualiser les deux fichiers, réexécuter le bloc de copie dans une session où l’outil est au repos. Le bloc relit `settings.json`, conserve les préférences et vérifie la copie avec `help`.

```powershell
bunny-android status -Ports -Avd ''
bunny-android status -Ports
bunny-android status -Profile initialization-https
bunny-android sample -Profile initialization-https -Kind Frames
```

`-Avd`, `-WslDistribution` et `-WslRepository` remplacent les préférences pour la commande en cours. `-Avd ''` demande l’inventaire général malgré un AVD mémorisé. `-BuildInfo` sélectionne directement un relevé Windows ou UNC, espaces compris.

Le profil par défaut pour `install`, `run` et `sample` est `standard`. Avec `-Profile` ou `-BuildInfo`, `status` lit le relevé, vérifie l’APK publié et indique `Installed`, `InstalledSha256`, `BuildSha256` et `MatchesBuild`. Il rapporte une absence confirmée ou une divergence sans modifier l’AVD. Une réponse ADB incertaine provoque un échec. `status -Qualification` conserve la vérification stricte par extraction et comparaison avec l’empreinte indépendante.

Le script choisit la correspondance ADB unique et revérifie l’identité avant mutation. `-Serial` peut restreindre le choix, et `-AdbPath` permet de choisir l’exécutable du SDK Windows. `-Replace` rend une mise à jour explicite. En qualification, un remplacement exige aussi l’empreinte précédente dans `-PreviousSha256`. L’installation vérifie les octets transmis et ceux de l’APK extrait après installation.

Les appels natifs courts, dont la résolution WSL et les sondes ADB, disposent de 12 secondes chacun. Le lancement Android dispose de 45 secondes, chaque installation et extraction de 3 minutes. À échéance, seul le client Windows de l’appel est arrêté si possible. Pour une mutation, vérifier l’état réel avant toute nouvelle tentative. `status -Ports` montre les écoutes Windows puis, si un AVD est sélectionné, distingue `Reachable`, un refus ou délai TCP observé (`Unreachable`) et `Unknown`. Une réponse ADB ou Toybox indéterminée arrête la série. Ce contrôle porte sur TCP.

`-Mode Metro` utilise la redirection fixe `tcp:8082 → tcp:8082` pour le standard ou `tcp:8083 → tcp:8083` pour Initialization HTTPS. Le script vérifie l’AVD et son transport, crée la règle absente ou réutilise la règle identique, refuse les conflits et préserve les mappings tiers. Ces redirections restent réutilisables après l’arrêt de Metro. Pour un retrait autorisé en clôture de campagne ou lors d’un nettoyage, revérifier l’AVD, son transport et la sortie `adb reverse --list`. Si `CreatedReverse` et l’inventaire confirment la propriété de la règle, utiliser `adb -t <transport> reverse --remove tcp:<port>` avec 8082 ou 8083, puis relire l’inventaire. Laisser en place toute règle de propriété incertaine.

Les lanceurs WSL vérifient que Metro écoute sur `127.0.0.1`. Côté Android, la redirection `tcp:<port>` sans adresse peut écouter sur toutes les interfaces de l’AVD selon AOSP. Le serveur ADB rejoint ensuite le port sur sa propre boucle locale. Le nom de l’AVD et l’identifiant du transport sélectionnent la cible ADB. Ils ne filtrent pas les clients capables d’atteindre cet écouteur Android. La joignabilité effective depuis un autre appareil dépend du réseau de l’émulateur. [Écoute AOSP](https://android.googlesource.com/platform/packages/modules/adb/+/f4965b77c694689c08855076eaf983c8e88646f9/socket_spec.cpp#343) · [Connexion AOSP](https://android.googlesource.com/platform/packages/modules/adb/+/f4965b77c694689c08855076eaf983c8e88646f9/socket_spec.cpp#190)

Cette limite est acceptée sur l’AVD de développement dédié sans données réelles. Elle sera réexaminée avant une utilisation sur un appareil physique ou un réseau non maîtrisé. [Clôture WSL](../audits/mobile-structural-audit.md#clôture-définitive-de-létape-wsl)

En mode `Launcher`, Android doit confirmer `MainActivity`. Pour `initialization-https`, l’activité exacte `expo.modules.devlauncher.launcher.DevLauncherActivity` du même paquet confirme l’ouverture du lanceur Expo. Si l’outil indique **Load embedded bundle**, sélectionner cette action sur l’AVD et confirmer visuellement le chargement avant les mesures métier. En mode Metro, Android doit confirmer une activité du paquet attendu. `-Restart` exige dans les deux modes une absence de PID confirmée sans erreur ADB après l’arrêt, puis un PID distinct. Les APK historiques sans relevé gardent leur procédure manuelle. [Metro Initialization](mobile-qualification-prerequisites.md#essai-visuel-metro-avec-lapk-existant)

### Qualification Windows sur un AVD dédié

1. Exécuter `bunny-android help`, puis `bunny-android status -Ports -Avd ''` avec ADB actif pour contrôler la découverte du SDK et d’ADB. Sur la cible dédiée inscrite dans les préférences, `bunny-android status -Ports -Api 37 -Abi x86_64` relève le nom, le serial, le transport, l’API, l’ABI et les résultats TCP. Ajouter `-Avd` pour sélectionner une autre cible autorisée.
2. Identifier la candidate V1 et son empreinte de référence indépendante. `bunny-android status -Profile initialization-https` identifie aussi l’empreinte du paquet déjà présent. Si aucun relevé V1 n’existe, l’essai de qualification attend un build expressément autorisé.
3. Exécuter l’installation stricte ci-dessous uniquement après autorisation. Sur une cible où le paquet est déjà présent, ajouter `-Replace` uniquement si la mise à jour est autorisée. Fournir l’empreinte précédente via `-PreviousSha256`. Le `status` suivant exerce le calcul SHA-256 Android sans extraction. Les commandes ci-dessous utilisent la candidate du 3 décembre 2026 et l’AVD mémorisé.

```powershell
$Proof = @{ Profile = 'initialization-https'; Qualification = $true; Api = 37; ExpectedSha256 = '379a71a968f97d018ec464d9d5ec059b82a1161318b52a78f87a81b4fae28d37' }
bunny-android install @Proof
bunny-android status -Profile initialization-https
bunny-android run @Proof
bunny-android sample @Proof -Kind Memory
bunny-android sample -Profile initialization-https -Kind Frames
```

Vérifier l’activité, le PID et les compteurs relevés. Confirmer dans l’application le bundle Hermes effectivement chargé. Pour le parcours Metro autorisé, vérifier que le reverse prévu est créé ou réutilisé sans toucher aux autres mappings, puis confirmer le chargement visuel. Les compteurs graphiques sont cumulés et un changement de PID invalide le relevé. Un éventuel redémarrage exige l’autorisation, le témoin et le moment d’arrêt prévus par le scénario. Les confirmations cryptographiques restent manuelles.

## Développer sur un simulateur iOS

Sur macOS avec Xcode, un simulateur et CocoaPods, préparer les dépendances verrouillées puis les packages consommés par le mobile. Construire le profil de développement standard depuis un environnement sans sélecteur de qualification. [Prérequis de la chaîne mobile](mobile-qualification-prerequisites.md) · [Compilation locale Expo](https://docs.expo.dev/guides/local-app-development/)

```sh
pnpm install --frozen-lockfile
pnpm --filter '@bunny-talks/mobile^...' --if-present build
pnpm --filter @bunny-talks/mobile exec expo run:ios
```

Pour les changements TypeScript ou JavaScript, conserver le binaire du simulateur et relancer Metro avec `pnpm --filter @bunny-talks/mobile start` au besoin. Réutiliser le projet iOS généré, les Pods et les sorties Xcode dans le même espace de développement quand leurs entrées restent compatibles. Régénérer le projet selon les changements de configuration Expo, de plugins ou de dépendances natives. Xcode permet de relancer le débogage depuis le workspace généré. Conserver les journaux natifs des échecs. Ce parcours de développement reste à exercer sur un Mac. [Réutilisation du projet natif avec Expo](https://docs.expo.dev/develop/development-builds/introduction/)

Pour obtenir une preuve fonctionnelle, suivre l’autorisation Apple après vérification de Quality sur le SHA revu. Choisir le profil `standard` pour le démarrage ou `crypto-synthetic` pour les phases synthétiques de coffre, de reprise et de transport HIBP avec le même build Release. Réserver la qualification instrumentée à une propriété native qui exige des repères dédiés et une cible jetable. [Autorisation et préflight Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée) · [Campagnes iOS et périmètre des preuves](native-argon2-qualification.md#qualification-ios-approfondie-réussie)

## Reproduire une preuve

Conserver la configuration, les commandes, les versions, les empreintes et les résultats assainis nécessaires pour comprendre la portée de l’essai. Une nouvelle preuve résulte d’une reconstruction et d’une exécution sur la cible décrite. Une empreinte publiée identifie le binaire effectivement utilisé dans une campagne donnée. Les APK, IPA, bundles, ZIP CI, captures, logs complets et sorties intermédiaires peuvent rester le temps d’une investigation. Les données non reproductibles, clés de récupération et preuves de sécurité indispensables relèvent d’une conservation protégée. L’[index historique](https-archive-index.md) conserve les références des preuves antérieures.
