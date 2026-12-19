# Environnement local Bunny Talks

Dans un terminal Ubuntu/WSL, partir de la racine du dépôt avec Node 24.24.0 LTS, pnpm 10.34.10 et les dépendances installées. Démarrer Docker Desktop et l’émulateur depuis Windows. Préparer `apps/api/.env` pour le standard ou le fichier privé `$HOME/.config/bunny-talks/qualification/api.env` pour la qualification. La [préparation PostgreSQL](postgresql-prisma-foundation.md) et les [prérequis du profil de qualification](mobile-qualification-prerequisites.md#préparation-du-profil-de-qualification) décrivent la création initiale, la génération Prisma et la migration gardée. Réexécuter la génération après une modification du schéma, puis appliquer les migrations explicitement après vérification de leur destination.

Avec nvm, installer puis sélectionner le runtime avec `nvm install 24.24.0` et `nvm use 24.24.0`. Si pnpm manque sous cette version, lancer `corepack enable pnpm` pour utiliser la version déclarée dans le manifeste racine. Vérifier `node --version` et `pnpm --version` dans le terminal qui exécutera les recettes.

WSL et l’émulateur Windows restent le choix privilégié pour Metro, le design, les parcours utilisateur et le débogage interactif. GitHub Actions Linux est une option pour les compilations Android et les qualifications automatisées lourdes. Les machines macOS de Codemagic sont réservées en priorité aux besoins Apple. Les mesures représentatives de performances, mémoire, fluidité et énergie nécessitent des appareils physiques. [Mutualisation Android prévue en J2 bis](../product/roadmap.md#j2-bis--consolidation-technique-simplification-sécurité-résiduelle-et-optimisation-de-loutillage) · [Mesures physiques](technical-watchpoints.md#pv-08--profil-v1-et-mesures-sur-appareils-physiques)

## Démarrer et arrêter une session

Préparer les sorties depuis la racine avec `pnpm workspace:prepare` après installation des dépendances gelées. Pour travailler sur l’API standard, démarrer PostgreSQL avec `pnpm db:up`, appliquer les migrations nécessaires, puis lancer `pnpm dev:api`. Lancer `pnpm dev:metro` pour les écrans produit. La candidate Android Standard Debug utilise le banc HTTPS de qualification lorsqu’un parcours mobile appelle l’API. Les commandes de développement restent au premier plan et s’arrêtent par `Ctrl+C`. Docker conserve le volume standard entre les sessions. [Guide PostgreSQL](postgresql-prisma-foundation.md)

| Profil        | PostgreSQL                                                                              | Services au premier plan                                                                                  |
| ------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Standard      | Projet `bunny-talks`, volume `bunny-talks-data`, port 15432                             | `pnpm dev:api` sur 127.0.0.1:3000 par défaut et `pnpm dev:metro` sur 127.0.0.1:8082                       |
| Qualification | Projet `bunny-talks-qualification`, volume `bunny-talks-qualification-data`, port 15433 | `pnpm dev:smtp` sur 2465 et 8025, `pnpm dev:api --qualification` sur HTTPS 30443, Metro ponctuel sur 8083 |

Sur le profil qualification, lire la boîte SMTP en mémoire à l’adresse <http://127.0.0.1:8025/messages>. Les deux profils utilisent des fichiers privés et des ports distincts. Vérifier le service qui intéresse le diagnostic à partir de ses sorties, de `/health/live`, de `/status` pour Metro ou de `docker compose ps` pour Compose. Un port occupé doit être libéré par le propriétaire du service. [Préparation du profil de qualification](mobile-qualification-prerequisites.md#préparation-du-profil-de-qualification)

### Cycle de vie du PostgreSQL de qualification

1. Avant chaque campagne, recréer la cible avec `pnpm db:up --qualification` et appliquer les migrations gardées avec `prisma:migrate --qualification`, en sélectionnant le fichier privé `api.env` selon la recette de préparation. Vérifier l’identité de la cible, puis la vacuité des données métier en lecture seule. Pour Initialization, exiger zéro compte et zéro inscription et un oracle E2 à zéro sur ses cinq compteurs, avec le témoin exact nul, avant de démarrer l’émulateur.
2. Après consolidation des preuves, arrêter les services de la campagne. Avec les commandes Docker existantes, identifier en lecture seule le conteneur PostgreSQL arrêté et son volume. Vérifier le projet et le service Compose, l’étiquette de qualification, la publication locale sur 15433, le nom et les étiquettes du volume du tableau, son montage unique sur `/var/lib/postgresql` sans montage superposé et l’absence d’autre consommateur. Retirer le conteneur par son ID vérifié avec `docker rm`, puis le seul volume identifié avec `docker volume rm`. Confirmer leur absence. Le prochain démarrage gardé recrée le volume.
3. En cas d’échec à investiguer, conserver temporairement les seules ressources utiles et consigner le motif. Reprendre le nettoyage dès que l’investigation le permet. Le PostgreSQL standard, `api.env`, la CA, ses clés privées et les certificats TLS sont conservés.

L’oracle SQL Initialization est maintenu avec le récepteur. Les preuves conservent les observations assainies de la campagne. [Préparation du profil](mobile-qualification-prerequisites.md#préparation-du-profil-de-qualification) · [Oracle E2](../../apps/api/tests/support/initialization-state.sql)

## Vérifications quotidiennes et Metro Initialization

`pnpm dev:api`, `pnpm dev:metro` et `pnpm check` utilisent les sorties préparées sous verrou partagé. `pnpm workspace:prepare`, `pnpm check all` et `pnpm check postgres` écrivent sous verrou exclusif. Ils invalident le témoin de préparation avant toute écriture. Après interruption de la préparation ou modification d’un package compilé, des dépendances, du schéma Prisma ou des sources API compilées, arrêter les lecteurs concernés et terminer `pnpm workspace:prepare` avant de redémarrer. Garder `.tmp/workspace.lock` en place tant qu’une commande peut le détenir.

Les commandes internes `build`, `prisma:generate`, `start` et les suites pnpm filtrées ne prennent pas le verrou elles-mêmes. Utiliser la préparation publique pour écrire dans le checkout courant. Les suites `test:http` et `test:persistence` utilisent les sorties existantes. Pour les lancer ponctuellement sous verrou partagé, suivre la [procédure PostgreSQL](postgresql-prisma-foundation.md#migrations-et-tests).

En développement mobile standard, Metro charge directement les sources TS et TSX de `@bunny-talks/bunny-ui`, comme celles de l’application. Une modification ordinaire de ces sources ne demande ni préparation du workspace, ni compilation séparée, ni redémarrage de Metro ou de l’API. Sur un client compatible, la modification est prise en compte par Fast Refresh.

`pnpm dev:metro --initialization` ouvre Expo sur 8083 en boucle locale avec le profil Initialization HTTPS. Arrêter Metro par `Ctrl+C` avant de reconstruire les sorties partagées.

Les profils générés Android et iOS partagent les schémas `bunnytalks` et `exp+bunny-talks`. Lorsque plusieurs profils cohabitent, cibler l’activité ou l’identifiant d’application dans les recettes de lancement. Les ports Metro distincts séparent les serveurs. La résolution d’une URI non ciblée sur des installations coexistantes reste à observer avant tout parcours entrant métier.

### Configuration publique du mobile

Le [catalogue Android](../../apps/mobile/qualification/android/profiles.json) porte l’origine locale HTTPS. Le constructeur l’inscrit dans le manifeste des profils Debug HTTPS et transmet la valeur appropriée à Expo. `pnpm dev:metro` fournit `EXPO_PUBLIC_BUNNY_API_ORIGIN` à l’entrée produit. Son mode `--initialization` fournit la variable d’origine Initialization et les sélecteurs existants. L’origine publique du produit est comparée à celle de l’APK à la première composition du client HTTP. Une absence ou une différence arrête la composition avant toute requête et laisse un diagnostic Metro en Debug. Le pont natif contrôle toujours l’origine à chaque requête. [Contrat HTTP mobile](mobile-application-http.md)

L’origine littérale de `product-authentication.ts` fixe la valeur admise par le verrou d’inscription synthétique. Celui-ci exige `__DEV__`, Android, l’origine locale exacte et l’absence du sélecteur crypto public. Un changement du catalogue configure les recettes. Toute évolution de la règle d’activation exige sa propre décision. [Verrou d’inscription](../../apps/mobile/src/auth/product-authentication.ts)

Les recettes Android et Metro sélectionnent explicitement leurs variables dans un environnement nettoyé et désactivent la lecture automatique des fichiers `.env` par Expo. Le réglage local actuel est commun à l’APK et à Metro. Un `.env.local` mobile introduirait une seconde valeur à synchroniser entre les checkouts. Les futures origines de distribution devront suivre la configuration explicite de leur profil et l’approbation de son transport natif. Les délais et limites du contrat HTTP, les règles de session et les verrous d’inscription restent dans leurs propriétaires. Les variables `EXPO_PUBLIC_` sont lisibles dans le bundle. Les secrets serveur restent dans les fichiers privés et les environnements de l’API. [Variables Expo](https://docs.expo.dev/guides/environment-variables/) · [Profil privé de qualification](mobile-qualification-prerequisites.md#préparation-du-profil-de-qualification)

## Validation générale et PostgreSQL

Privilégier les suites ciblées au quotidien et les workflows hébergés pour les campagnes exhaustives. Pour un passage exceptionnel local, le développeur prépare un checkout propre et distinct, avec `pnpm install --frozen-lockfile --ignore-scripts`, les prérequis du workflow correspondant et aucun fichier `.env` local. Résoudre le moteur Prisma dans ce checkout avec `pnpm --filter @bunny-talks/api exec prisma --version` avant la campagne. `pnpm check all` et `pnpm check postgres` exécutent les mêmes phases en local et dans les workflows. Elles compilent dans le checkout préparé.

`pnpm check all` couvre les types, le lint, le format, les suites de workspace, l’API ESM, la configuration Compose de l’observabilité, les suites Python d’outillage et les vecteurs cryptographiques indépendants. Prévoir Docker Compose, Python 3, `python3-cryptography` et `libsodium23`. `pnpm check postgres` garde son PostgreSQL jetable, le précontrôle SQL et les suites de persistance et HTTP. [Préparation et garde PostgreSQL](postgresql-prisma-foundation.md#campagne-automatisée-postgresql)

## Supervision du profil standard

Démarrer les quatre services d’observabilité explicitement avec `pnpm dev:observe up` puis lancer l’API standard avec `pnpm dev:api --observe` pour activer son flux. `pnpm dev:observe ps` affiche les conteneurs. `pnpm dev:observe stop` arrête les conteneurs identifiés et conserve leurs données. [Montage durable, initialisation et tableaux de bord](j1-b-quality-observability.md#démarrer-et-vérifier)

### Vérification courte de la session standard

1. Avec les sorties prêtes et PostgreSQL standard disponible, lancer l’API et Metro dans leurs terminaux. Vérifier `/health/live` sur le port de l’API et `http://127.0.0.1:8082/status` pour Metro. Depuis la racine, `flock -xn .tmp/workspace.lock true` doit échouer quand l’un ou l’autre tourne et réussir après l’arrêt des deux, en l’absence d’une autre commande détentrice.
2. Sur un client de développement déjà compatible, ouvrir le bundle de Metro. Lors d’une modification visuelle ordinaire et réversible, constater la mise à jour sans redémarrage de l’application. Revenir à l’état initial après l’observation.
3. Si la pile est déjà provisionnée, vérifier ses quatre services avec `pnpm dev:observe ps`, puis ouvrir les quatre tableaux de bord. Avec `pnpm dev:api --observe`, observer des métriques fraîches après deux collectes et un log corrélé pour une requête locale sans données personnelles. Garder les services préexistants en place.

## CA durable et renouvellement

Avec le fichier privé de qualification déjà configuré, lancer une première fois `pnpm dev:tls init`. La CA locale de dix ans et sa clé sont créées sous `$HOME/.config/bunny-talks/qualification/tls/`. Le certificat serveur utilise une nouvelle clé et reste valable au plus 90 jours avec les SAN `10.0.2.2`, `127.0.0.1` et `localhost`. Garder la CA, sa clé privée et `api.env` sous la protection de l’utilisateur. Le script refuse de remplacer une CA existante.

```sh
pnpm dev:tls init
# Depuis le checkout de compilation préparé décrit ci-dessous
pnpm android:build "$ANDROID_BUILD_CHECKOUT" initialization-https

pnpm dev:tls renew
# Arrêter l’API HTTPS et le SMTP dans leurs terminaux avant de les relancer.
pnpm dev:smtp
# Dans un autre terminal
pnpm dev:api --qualification
```

Le renouvellement vérifie la CA et sa clé, génère la paire serveur dans un nouveau répertoire privé et remplace atomiquement les trois références TLS d’`api.env`. Les identifiants PostgreSQL, valeurs HMAC et clés de reçu restent dans ce fichier. Le redémarrage charge la nouvelle paire. L’APK reste utilisable avec la même CA. Si la CA ou sa clé est perdue, invalide ou expirée, restaurer la paire ou décider explicitement de sa rotation. Une rotation demande un nouvel APK, son inspection et la revalidation des essais TLS avant tout parcours métier.

## Construire un APK Android

Réutiliser la candidate Standard Debug tant que ses entrées natives restent compatibles. Une nouvelle compilation est requise si les dépendances natives, l’identité, la confiance ou l’origine native, les permissions, la fenêtre, les polices embarquées, les icônes ou le splash natif changent. Les sources servies par Metro peuvent évoluer indépendamment. Pour une qualification embarquée, rapprocher le SHA producteur, le rapport de build et les empreintes construites et installées. Vérifier la compatibilité fonctionnelle au moyen du scénario et du récepteur retenus. Pour chaque build local, le développeur autorise la compilation et contrôle l’arrêt des services et de l’émulateur. Exécuter un seul build local à la fois, depuis un terminal Ubuntu indépendant de VS Code. Utiliser JDK 17, `platforms;android-37.0`, Build Tools 37.0.0, NDK 27.1.12297006 et CMake 3.22.1. La cible du template reste Android 36.

Le développeur prépare un checkout de compilation distinct sur disque Linux, en WSL ou en CI Linux, sans fichiers `.env` locaux. Installer des dépendances privées à la première préparation. Répéter l’installation gelée si les dépendances ou les patches changent. Le pilote compare le lockfile installé à celui du checkout et refuse un checkout préparé pour le développement ou verrouillé par une session en cours.

```sh
cd "$ANDROID_BUILD_CHECKOUT"   # chemin absolu du checkout dédié
pnpm install --frozen-lockfile --ignore-scripts \
  --config.enable-global-virtual-store=false --config.package-import-method=clone-or-copy
```

Avant chaque build, vérifier la révision approuvée et les fichiers sources du checkout dédié. Une fois les processus précédents arrêtés et le contenu du projet `apps/mobile/android` identifié, le développeur peut déplacer ce répertoire vers un emplacement privé, vacant, hors du checkout et sur le même système de fichiers Linux. Prendre le verrou `.tmp/workspace.lock` pour le déplacement, puis le libérer avant d’appeler le pilote. Ce déplacement préserve le projet et ses diagnostics. Conserver le cache Gradle utilisateur, l’installation pnpm, les APK publiés et leurs rapports. Le pilote exige que `apps/mobile/android` soit absent. Expo Prebuild régénère le projet, puis Gradle et le codegen recréent leurs sorties locales. Si Expo Prebuild a modifié un manifeste, vérifier sa concordance avec la révision choisie et le lockfile avant le réemploi.

```sh
BUNNY_ANDROID_WORKERS=1 pnpm android:build "$ANDROID_BUILD_CHECKOUT" standard
```

Sous le verrou du checkout, le pilote nettoie et reconstruit les sorties des cinq packages compilés du graphe mobile avant Expo Prebuild et Gradle. Bunny UI entre dans le bundle via Metro. Garder `.tmp/workspace.lock` en place. Gradle utilise deux workers par défaut et `--no-daemon`. Garder un worker lorsque les ressources WSL sont contraintes.

Après succès, conserver les candidates utiles avec leur relevé, le SDK, les clés de signature et la CA de référence, le store pnpm et le cache Gradle. Réutiliser l’installation privée tant que ses entrées restent compatibles. Gradle et le codegen peuvent aussi écrire dans les dépendances natives de ce checkout. Si une interruption laisse ces sorties dans un état incertain, conserver la première erreur et repartir d’une installation privée propre après avoir identifié les ressources concernées. Après une coupure WSL, vérifier que les processus du build sont arrêtés avant d’écarter le projet généré et un éventuel répertoire temporaire `.build.*` identifié sous le cache Android. Les candidates déjà publiées restent disponibles.

### Observer les fondations natives sur Pixel_8

Après revue et autorisation distincte, compiler une seule candidate `standard` avec un worker dans le checkout dédié décrit ci-dessus. L’installation gelée doit correspondre à la révision revue. Avant installation, rapprocher l’APK publié et son relevé de leur empreinte. Vérifier la présence des modules Font, SystemUI, SplashScreen et Localization dans les DEX. Comparer les quatre TTF de `res/font` aux fichiers Bunny UI par SHA-256 et vérifier l’absence de doubles dans `assets`. Vérifier les familles XML et les ressources claires et sombres du splash, ainsi que l’identité, la signature et les garanties d’inspection existantes.

Le développeur peut faire les observations suivantes depuis Windows si ADB reste inaccessible à Codex. Utiliser l’installateur et la redirection manuelle décrits ci-dessous, puis ouvrir le client avec Metro 8082.

1. Avec le choix système, comparer les démarrages à froid en clair et en sombre. Observer séparément le splash natif et la première vue produit. Vérifier que le splash se retire et que les icônes de la barre d’état restent lisibles. Le lanceur Debug peut intercaler son propre écran.
2. Choisir l’apparence opposée au système, fermer puis rouvrir l’application. Vérifier la préférence dès le premier écran produit, puis revenir à `System` et basculer le thème du téléphone. Un changement de couleur entre le splash initial et l’écran produit est possible quand le système et le choix manuel divergent.
3. Vérifier les titres, le libellé sélectionné et les différences de graisse dans les deux thèmes, puis avec du texte agrandi. Recharger le JavaScript et observer une modification ordinaire de style via Fast Refresh. Vérifier que le splash ne reste pas à l’écran et que le choix confirmé est préservé.
4. Pour une observation ponctuelle, appeler les API publiques `getLoadedFonts()` d’Expo Font et `getLocales()` et `getCalendars()` d’Expo Localization depuis le bundle Debug. Vérifier les quatre noms PostScript et la cohérence de la première langue, de la région et du fuseau avec les réglages de l’émulateur. Retirer tout code de diagnostic temporaire après observation.

Consigner les observations avec le SHA-256 du binaire installé. Le rendu iOS, Android aux API minimales et la transition de lancement Standard Release restent à qualifier sur leurs cibles respectives.

### Observer la localisation FR/EN sur Pixel_8

Utiliser le client Standard Debug installé et ouvrir le produit avec Metro 8082 selon la procédure existante. Les observations initiales de localisation ont été réalisées sur la candidate des fondations natives. [Relevé historique](evidence/android-sdk58/README.md#observations-de-la-localisation)

1. Avant le premier choix manuel, vérifier que la langue effective est indiquée comme sélectionnée, visuellement et dans l’état radio accessible. Vérifier le repli anglais si la liste système ne contient ni français ni anglais, puis revenir au produit après un changement système pendant le mode automatique.
2. Appuyer sur la langue déjà sélectionnée. Changer la langue du système et relancer avec Metro local accessible. Vérifier que le choix confirmé s’applique dès le premier écran. Basculer ensuite entre Français et English en gardant l’écran ouvert et vérifier que le choix d’apparence est conservé.
3. Ouvrir une URI inconnue comme `bunnytalks:///introuvable` et vérifier la page traduite et le retour à l’accueil. Pour observer le chemin d’erreur React au démarrage, choisir l’apparence sombre avec le système en clair. Lever temporairement une exception synthétique au début du rendu du layout, puis fermer et relancer l’application en gardant Metro actif. Fermer LogBox avec Dismiss. Vérifier que l’écran de secours traduit est visible, que le splash ne le bloque pas et que le fond, les composants et les icônes de la barre d’état correspondent au mode sombre. Retirer le diagnostic après l’observation.
4. Ajouter temporairement ce bloc dans le `ScrollView` de `apps/mobile/src/app/welcome.tsx` avec le composant `Text` de Bunny UI et lire le résultat dans l’application. Pour 0, 1, 2, 1,5 et 1 000 000, la ligne française doit afficher `one, one, other, one, many`, et la ligne anglaise `other, one, other, other, other`. Retirer le bloc après l’observation.

   ```tsx
   <Text variant="screenHeading">
     {['fr', 'en']
       .map((locale) => {
         const rules = new Intl.PluralRules(locale);
         return (
           locale + ' ' + [0, 1, 2, 1.5, 1_000_000].map((count) => rules.select(count)).join(', ')
         );
       })
       .join('\n')}
   </Text>
   ```

Limiter les verdicts à cette candidate et à la session observée. Les qualifications Standard Release et iOS restent séparées.

| Profil                 | Usage                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `standard`             | Développement et recette synthétique, application produit Debug x86_64, JavaScript servi par Metro et CA publique limitée à l’origine du banc. |
| `standard-release`     | Produit Release x86_64 avec Hermes embarqué pour inspection et preuve applicable à ce binaire.                                                 |
| `initialization-https` | Candidate E, Debug x86_64, paquet de qualification distinct, Hermes embarqué et CA publique limitée à l’origine du banc.                       |
| `synthetic-release`    | Qualification Argon2id Release x86_64 minifiée, paquet `fr.bunnytalks.mobile.cryptoqualification`, Hermes embarqué et vecteur public.          |

Les deux profils Debug utilisent la CA locale par défaut. `--ca /chemin/absolu/ca-publique.pem` permet de fournir le certificat public de la CA du banc. Le témoin intercontextes Argon2 conserve l’option `initialization-https --argon2-contexts` et les deux APK inspectés. [Preuve intercontextes](native-argon2-qualification.md#qualification-android-intercontextes-après-revue-de-dfff89a)

Le chemin publié est `$HOME/.cache/bunny-talks/android/<profil>-<sha256>/app.apk`. `report.json` accompagne le même APK et indique le paquet, la variante, l’ABI, le signataire et les empreintes utiles. Pour le banc intercontextes, le nom du dossier contient aussi le SHA-256 de `test.apk`. Pour `synthetic-release`, conserver également `configuration.txt` et `mapping.txt`, dont les empreintes figurent dans `report.json`. Rattacher la révision source au dossier de preuve. Après revue, conserver les candidates utiles et les preuves rares. Retirer manuellement les publications reproductibles devenues obsolètes après identification et accord du développeur. [Observations Release Argon2id](mobile-qualification-prerequisites.md#observer-argon2id-après-r8)

### Construire sur GitHub Actions

Après revue et autorisation, le développeur enregistre le même [workflow Android](../../.github/workflows/android-build.yml) sur la branche par défaut et la branche à compiler. Dans **Actions → Android build → Run workflow**, sélectionner la branche, le profil et le SHA complet approuvé de la branche. Chaque build passe par un nouveau déclenchement manuel.

Pour `standard` et `initialization-https`, renseigner la même variable Actions `ANDROID_INITIALIZATION_CA_PEM` avec le seul certificat public de la CA du banc TLS local. Le workflow prépare ce fichier temporaire pour ces deux profils et le passe au constructeur avec `--ca`. Les deux profils Release excluent cette étape et cet argument. Avant installation, rapprocher `caSha256` dans le relevé de l’empreinte obtenue localement avec `openssl x509 -in ca.pem -noout -fingerprint -sha256`. La recette hébergée utilise un worker Gradle et un budget initial de 30 minutes.

Télécharger `app.apk` et `report.json` depuis l’artefact privé identifié par le profil, le SHA source et le run. Récupérer le SHA-256 de l’APK dans le journal producteur pour `-ExpectedSha256`. Avant une mise à jour, comparer le signataire à celui de l’APK installé et suivre les contrôles de remplacement ci-dessous. Les signatures Debug sont réservées au développement et à la qualification. Récupérer la candidate dans les sept jours et les diagnostics d’échec dans la journée. [Installation sur un AVD temporaire](#qualification-windows-sur-un-avd-temporaire)

## Installer et lancer depuis PowerShell Windows

Utiliser le script directement depuis le checkout de développement WSL par `\\wsl$\...`. Sous Windows PowerShell 5.1, le chemin `\\wsl.localhost\...` a été refusé par `RemoteSigned` sur le poste de référence. Les anciennes copies `%LOCALAPPDATA%\Bunny Talks\Android CLI` et leur entrée PATH relèvent du développeur. [Politique PowerShell et chemins UNC](https://learn.microsoft.com/fr-fr/powershell/module/microsoft.powershell.core/about/about_execution_policies?view=powershell-5.1)

```powershell
$Repo = '\\wsl$\Ubuntu\home\nicolas\bunny-talks' # adapter au checkout de développement
$Installer = Join-Path $Repo 'apps\mobile\qualification\android\android.ps1'
$Adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
$Server = @('-H', '127.0.0.1', '-P', '5037')
& $Adb @Server devices -l
$Serial = 'emulator-5554' # relever le serial réel
& $Adb @Server -s $Serial emu avd name
$Transport = '1' # relever transport_id pour le même serial
```

Sur `Pixel_8`, choisir l’APK standard inspecté et son SHA-256 de référence. `$Apk` et `$BuildInfo` désignent l’APK et son relevé d’inspection par leurs chemins Windows ou UNC. `$CandidateSha` donne l’empreinte retenue après inspection. Exécuter l’installation uniquement lorsque nécessaire et autorisée. Pour une mise à jour de recette, vérifier au préalable le même paquet, le même certificat signataire et un code de version compatible. Ajouter `-Replace -PreviousSha256 $PreviousSha`, où `$PreviousSha` provient du relevé de l’APK actuellement installé. Android met à jour le paquet et conserve ses données. En cas de refus, examiner l’erreur et conserver l’installation existante. L’APK historique et son rapport restent archivés par empreinte. [Mise à jour ADB](https://developer.android.com/tools/adb)

```powershell
$Installed = & $Installer -AdbPath $Adb -Serial $Serial -Avd Pixel_8 -Profile standard -Qualification -Api 37 -Apk $Apk -BuildInfo $BuildInfo -ExpectedSha256 $CandidateSha
if ($LASTEXITCODE -ne 0) { throw 'Vérifier l’état installé avant de poursuivre.' }
$Transport = $Installed.Transport
```

Le script vérifie le profil dans le relevé, le transport, le nom de l’AVD, l’ABI et le SHA-256 avant envoi. Le paquet attendu est transmis à Android, qui vérifie la signature et la compatibilité du signataire en mise à jour. Le relevé V1 d’une candidate historique peut être utilisé avec les octets attestés. Le script extrait l’APK installé et compare ses octets. En cas d’échec ou de délai pendant l’installation, vérifier l’état installé avant une nouvelle tentative.

Lancer `pnpm dev:metro` dans le checkout quotidien. Dans PowerShell, confirmer le nom de l’AVD et son transport avant la série, puis vérifier les redirections. Créer celle de Metro si elle est absente. Ouvrir le client de développement et choisir le serveur `http://127.0.0.1:8082` dans Expo. La politique de Standard Debug permet le HTTP sur cette boucle locale, avec la CA de qualification limitée à l’hôte de l’API HTTPS. Les changements JS/TS ordinaires passent par Fast Refresh.

```powershell
$Package = 'fr.bunnytalks.mobile'
& $Adb @Server -t $Transport reverse --list
& $Adb @Server -t $Transport reverse --no-rebind tcp:8082 tcp:8082  # si absente
& $Adb @Server -t $Transport shell am start -W -n "$Package/.MainActivity"
$AppPid = & $Adb @Server -t $Transport shell pidof $Package
& $Adb @Server -t $Transport logcat -d --pid=$AppPid
& $Adb @Server -t $Transport shell dumpsys meminfo $AppPid
& $Adb @Server -t $Transport shell dumpsys gfxinfo $Package
```

Pour comparer l’APK en place après une installation incertaine, relever le chemin avec `adb shell pm path <paquet>`, puis le SHA-256 du seul `base.apk` avec `adb shell toybox sha256sum <chemin>` sur le transport vérifié.

Une redirection existante vers un autre port doit rester en place jusqu’à décision de son propriétaire. Pour libérer une règle détenue, revérifier l’AVD, le transport et `reverse --list`, puis utiliser `reverse --remove tcp:8082` sur le même transport. L’écoute ADB reverse peut être ouverte sur toutes les interfaces de l’AVD. Cette limite est acceptée sur l’AVD de développement dédié sans données réelles. [Écoute AOSP](https://android.googlesource.com/platform/packages/modules/adb/+/f4965b77c694689c08855076eaf983c8e88646f9/socket_spec.cpp#343) · [Clôture WSL](milestone-history.md#j2-bis--acceptations)

### Qualification Windows sur un AVD temporaire

`Pixel_8` est le seul AVD permanent. Pour une qualification qui requiert une installation vierge, créer une instance au nom unique à partir de sa configuration et de la même image système. Créer une déclaration distincte dans un répertoire temporaire et copier uniquement `config.ini` dans le dossier de données de l’instance. Les images de données, la carte SD et les snapshots du Pixel 8 restent dans son dossier d’origine. En E2, la déclaration persistante combinée à `-datadir` seul avait laissé démarrer l’AVD avec les utilisateurs et paquets existants. [Répertoires Android](https://developer.android.com/tools/variables)

Confirmer que `Pixel_8` est arrêté. Dans PowerShell Windows, adapter `$Registry` au répertoire qui contient `Pixel_8.ini` et utiliser le même SDK Windows que `$Adb`. Avant de lancer la recette, vérifier que le `config.ini` source ne désigne aucun fichier de données inscriptible du Pixel 8, par exemple via `sdcard.path` ou un chemin d’image de données.

```powershell
$Registry = Join-Path $env:USERPROFILE '.android\avd'
$SourceIni = Get-Content -LiteralPath (Join-Path $Registry 'Pixel_8.ini') -Encoding UTF8 -ErrorAction Stop
$SourceData = ($SourceIni -like 'path=*') -replace '^path=', ''
$Target = $SourceIni -like 'target=*'
$Name = 'Bunny_Qualification_' + [guid]::NewGuid().ToString('N')
$RunAvd = Join-Path $env:TEMP $Name
$Data = Join-Path $RunAvd "$Name.avd"
New-Item -ItemType Directory -Path $Data -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath (Join-Path $SourceData 'config.ini') -Destination $Data -ErrorAction Stop
[IO.File]::WriteAllLines((Join-Path $RunAvd "$Name.ini"), @('avd.ini.encoding=UTF-8', "path=$Data", $Target))
$Emulator = Join-Path (Split-Path (Split-Path $Adb)) 'emulator\emulator.exe'
$PreviousAvdHome = $env:ANDROID_AVD_HOME
try {
    $env:ANDROID_AVD_HOME = $RunAvd
    $AvdProcess = Start-Process -FilePath $Emulator -ArgumentList '-avd', $Name, '-no-snapshot', '-verbose' `
        -RedirectStandardOutput (Join-Path $RunAvd 'emulator.out') `
        -RedirectStandardError (Join-Path $RunAvd 'emulator.err') -PassThru -ErrorAction Stop
} finally {
    $env:ANDROID_AVD_HOME = $PreviousAvdHome
}
```

Avant toute installation, vérifier dans les sorties `-verbose` et les fichiers générés que les images de données utilisées sont sous `$Data`. Relever le serial et le transport réels avec `devices -l`, puis vérifier que `emu avd name` sur ce serial renvoie `$Name`. Sur ce transport, attendre `getprop sys.boot_completed` à `1`, vérifier API 37 et ABI `x86_64`, puis contrôler avec `pm list users` et `pm list packages --user 0 fr.bunnytalks.mobile` que seul l’utilisateur 0 existe et qu’aucun paquet Bunny Talks n’est présent. Arrêter cette instance en cas d’écart. En fin de passage, arrêter l’instance détenue sur son serial et confirmer sa sortie avant de supprimer le seul `$RunAvd`. [Options du démarrage](https://developer.android.com/studio/run/emulator-commandline)

Contrôler la provenance, le signataire de la candidate et son SHA-256 par recoupement indépendant. Sur un AVD persistant, Android partage le binaire du paquet entre les utilisateurs. Pour une mise à jour autorisée, vérifier la portée et le signataire déjà installé, puis ajouter `-Replace -PreviousSha256 $PreviousSha` avec l’empreinte attestée de l’APK en place.

```powershell
$Installed = & $Installer -AdbPath $Adb -Serial $Serial -Avd $Name -Api 37 `
    -Profile initialization-https -Qualification -Apk $Apk -BuildInfo $BuildInfo -ExpectedSha256 $CandidateSha
if ($LASTEXITCODE -ne 0) { throw 'Vérifier l’état installé avant de poursuivre.' }
$Transport = $Installed.Transport
$Package = 'fr.bunnytalks.mobile.cryptoinitialization'
& $Adb @Server -t $Transport shell am start -W -n "$Package/.MainActivity"
```

Choisir **Load embedded bundle** si le lanceur Expo s’ouvre. Relever le PID et les mesures avec les commandes ADB ci-dessus. Relire le PID après chaque relevé si sa stabilité fait partie du scénario. Pour un redémarrage autorisé, vérifier le point d’arrêt, exécuter `adb -t <transport> shell am force-stop <paquet>` sur la cible confirmée, confirmer son arrêt puis relever le nouveau PID. Les observations métier utilisent le bundle embarqué. [Matrice native](mobile-qualification-prerequisites.md#matrice-minimale-proposée-pour-e)

Pour le seul contrôle visuel Initialization, lancer `pnpm dev:metro --initialization` et utiliser une redirection 8083 préparée de la même façon que 8082. Ouvrir l’entrée de diagnostic avec l’URL complète du bundle via le lien Expo Development Client.

```powershell
$Bundle = 'http://127.0.0.1:8083/apps/mobile/qualification/android/initialization-entry.bundle?platform=android&dev=true&minify=false&app=fr.bunnytalks.mobile.cryptoinitialization'
& $Adb @Server -t $Transport shell am start -W -a android.intent.action.VIEW -d "exp+bunny-talks://?__expo_url=$([uri]::EscapeDataString($Bundle))" $Package
```

## Développer sur un simulateur iOS

Sur macOS avec Xcode, un simulateur et CocoaPods, préparer les dépendances verrouillées puis les packages consommés par le mobile. Construire le profil de développement standard depuis un environnement sans sélecteur de qualification. [Prérequis de la chaîne mobile](mobile-qualification-prerequisites.md) · [Compilation locale Expo](https://docs.expo.dev/guides/local-app-development/)

```sh
pnpm install --frozen-lockfile
pnpm --filter '@bunny-talks/mobile^...' --if-present build
pnpm --filter @bunny-talks/mobile exec expo run:ios
```

Pour les changements TypeScript ou JavaScript, conserver le binaire du simulateur et relancer Metro avec `pnpm --filter @bunny-talks/mobile start` au besoin. Réutiliser le projet iOS généré, les Pods et les sorties Xcode dans le même espace de développement quand leurs entrées restent compatibles. Régénérer le projet selon les changements de configuration Expo, de plugins ou de dépendances natives. Xcode permet de relancer le débogage depuis le workspace généré. Conserver les journaux natifs des échecs. Ce parcours de développement reste à exercer sur un Mac. [Réutilisation du projet natif avec Expo](https://docs.expo.dev/develop/development-builds/introduction/)

Pour une qualification autorisée sur le SHA revu, vérifier Quality ou les preuves locales équivalentes applicables. Choisir `initialization` pour le parcours métier synthétique ou `crypto-synthetic` pour le passage HIBP ciblé. Le profil `standard` inspecte la Release avec une option de lancement ponctuel. Réserver la qualification instrumentée à une propriété native qui exige des repères dédiés et une cible jetable. [Autorisation et préflight Apple](native-https-foundation.md#préparer-et-déclencher-une-campagne-apple-approuvée) · [Campagnes iOS et périmètre des preuves](native-argon2-qualification.md#qualification-ios-approfondie-réussie)

## CI et hygiène d’une intervention

Lorsque les workflows sont actifs, Quality se déclenche sur les PR vers `main` et manuellement. PostgreSQL s’exécute manuellement et sur ces PR lorsque ses filtres de chemins s’appliquent. Un résultat PostgreSQL requis pour la preuve doit être obtenu sur une cible jetable. Les builds natifs suivent les recettes et autorisations de qualification. [Quality](../../.github/workflows/quality.yml) · [PostgreSQL](../../.github/workflows/postgres.yml) · [Recette Apple](native-https-foundation.md)

Les deux workflows hébergés installent les dépendances une fois avec le lockfile gelé. Les mêmes commandes de campagne s’appliquent dans un checkout local isolé. [Validation générale](#validation-générale-et-postgresql)

Créer une ressource temporaire dans un espace privé dédié. Utiliser par exemple `mktemp -d` avec un `trap` de sortie en shell, ou `TemporaryDirectory` avec `finally` en Python. Avant de retirer une ressource, arrêter les processus détenus, préserver les diagnostics nécessaires en cas d’échec et vérifier le chemin et son propriétaire. Si leur identité ou leur arrêt demeure incertain, conserver la ressource et relever le blocage.

## Reproduire une preuve

Conserver la configuration, les commandes, les versions, les empreintes et les résultats assainis nécessaires pour comprendre la portée de l’essai. Une nouvelle preuve résulte d’une reconstruction et d’une exécution sur la cible décrite. Une empreinte publiée identifie le binaire effectivement utilisé dans une campagne donnée. Les APK, IPA, bundles, ZIP CI, captures, logs complets et sorties intermédiaires peuvent rester le temps d’une investigation. Les données non reproductibles, clés de récupération et preuves de sécurité indispensables relèvent d’une conservation protégée. L’[index historique](https-archive-index.md) conserve les références des preuves antérieures.
