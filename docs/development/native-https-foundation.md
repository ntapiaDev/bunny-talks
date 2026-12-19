# Qualification HTTPS mobile et recette Apple

## Architecture retenue

iOS utilise URLSession via le module `ApplicationHttps`. Android utilise OkHttp. Le contrat JSON borné, les refus et les reprises autorisées relèvent de l’[ADR-004](../architecture/decisions/004-bounded-mobile-api-responses.md). Le [registre](technical-watchpoints.md#pv-02--verrou-métier-ios) délimite les parcours synthétiques autorisés et les restrictions d’activation.

## Qualification et preuves acceptées

| Candidate                      | Preuve                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Android OkHttp                 | Étape B sur [rapport d’origine](evidence/android-https-standard-step-b/report.json). La correction de `cancel-neighbour` donne [33/33 sur Android 17 x86_64 Debug](evidence/android-https-cancel-neighbour-2026-11-26/report.json). La fixture WSL observe 484 ms de chevauchement et l’app observe le rejet 5 ms après la demande d’annulation. |
| Démarrage Release iOS standard | Run `45841579254`, compilation, inspection et lancement. Le runtime HTTPS applicatif reste `NOT_RUN`.                                                                                                                                                                                                                                            |
| iOS Initialization             | [J2-D.3.2](ios-initialization-https-preparation.md#cinquième-passage-codemagic), TLS local de qualification, activation unique et reçu après perte de réponse.                                                                                                                                                                                   |

Les anciens laboratoires Apple sont retirés de la chaîne active. Les preuves restent liées à leurs binaires et à leur périmètre. [Recettes et archives conservées](https-archive-index.md)

E3 confirme le réemploi Codemagic d’une candidate Initialization Release arm64 et les observations natives sur iPhone 17 simulé, iOS 26.5. [Acceptation, rapports d’origine et limites E3](milestone-history.md#e3--qualification-apple)

## Procédures maintenues

### Préparer et déclencher une campagne Apple approuvée

Identifier la branche, le SHA complet revu, le profil et les preuves locales/CI applicables. Confirmer l’autorisation du passage. La suite d’introspection Expo vérifie les identités, les réglages et l’autolinking avec le CLI réel. La recette vérifie les sources URLSession, l’absence de projet natif préexistant et les réglages effectifs. [Suite Expo](../../apps/mobile/tests/qualification/tooling/native-standard-config.test.ts) · [Workflow GitHub](../../.github/workflows/ios-standard-runtime.yml) · [Codemagic](../../codemagic.yaml)

#### Runtime iOS standard et synthétique

Le mode par défaut `build-and-observe` compile, inspecte et prépare l’archive, puis installe et observe sur un simulateur privé dans le même run. `build` sert à produire et inspecter une candidate sans lancer le simulateur. `observe` réemploie une candidate du même fournisseur pour renouveler une qualification ou corriger un observateur. Il conserve la réinspection et les prérequis du scénario, dont les services Initialization. La préparation des dépendances de compilation, la génération du projet et la compilation sont `NOT_RUN` avec `verified-candidate-reused` après réinspection réussie. Pour `standard`, l’observation vérifie le lancement, le PID, le chemin de l’exécutable et l’arrêt. [Recette commune](../../apps/mobile/qualification/ios/ios_release.py)

#### Réemployer une candidate GitHub Actions entre deux runs

Dans **Actions → Bunny Talks iOS Release qualification → Run workflow**, choisir la branche et renseigner le SHA d’observation approuvé dans `reviewed_sha` et le `profile` de la candidate. Choisir `mode=observe`, saisir dans `candidate_run_id` l’identifiant numérique du run producteur dans l’URL `/actions/runs/<id>`, puis dans `candidate_sha256` le SHA-256 vérifié du membre `candidate.tar`, tel que publié dans `evidence.candidate.sha256` du rapport producteur. Laisser ces deux champs vides en mode producteur. Le déclenchement manuel exige la présence du workflow sur la branche par défaut. [Workflow GitHub](../../.github/workflows/ios-standard-runtime.yml) · [Déclenchement manuel GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_dispatch)

L’action officielle télécharge `ios-candidate-<id>-1` dans un répertoire privé temporaire avec le jeton automatique du job et `actions: read`. Le ZIP reste brut jusqu’à la lecture du membre `candidate.tar` par le pilote. Le téléchargement est limité à trois minutes par le workflow. La limite de 1 Gio s’applique au ZIP local avant lecture et au TAR à la décompression. En cas d’artefact absent, expiré ou inaccessible, lire l’erreur de l’action et l’orchestration du rapport. Les étapes natives restent `NOT_RUN`. Le mode `observe` n’installe ni Ruby ni CocoaPods et ne republie pas la candidate. La qualification hébergée de ce réemploi reste `NOT_RUN` jusqu’au premier usage réel. [Action de téléchargement](https://github.com/actions/download-artifact/releases/tag/v8.0.2)

#### Exécuter le même runtime sur Codemagic

L’interface Codemagic est la procédure standard. Dans **Start new build**, choisir la branche et le workflow, puis renseigner `reviewed_sha`. Codemagic fournit `CM_TRIGGER_SOURCE=api` pour les lancements manuels depuis l’interface et les requêtes REST. Le pilote vérifie le dépôt, la source de déclenchement, l’absence de contexte PR, la présence de la branche et l’égalité du SHA complet approuvé, du SHA fournisseur et du checkout réel. Pour produire une candidate, choisir `ios-standard`, `ios-crypto-synthetic` ou `ios-initialization`. Pour réemployer une candidate, utiliser `ios-observe`. [Définitions YAML](../../codemagic.yaml) · [Champs de lancement](https://docs.codemagic.io/knowledge-codemagic/build-inputs/#starting-builds-with-inputs-manually) · [Variables Codemagic](https://docs.codemagic.io/yaml-basic-configuration/environment-variables/)

La recette vérifie arm64, Xcode 26.6 `17F113`, SDK simulateur 26.5 `23F81a` et Node 24.24.0 sur Initialization. Elle relève le build macOS et, à l’observation, celui du runtime iOS 26.5 pour iPhone 17. Elle utilise Python 3.11 ou supérieur avec `tarfile.data_filter` disponible pour l’extraction. Le workflow producteur demande Ruby 4.0.10 et CocoaPods 1.17.0. L’image Xcode 26.6 annonce Node 24.17.0, Ruby 4.0.5 et CocoaPods 1.16.2 par défaut. La sélection des versions du YAML et leur contrôle par la recette font foi sur le run. Le pilote réemploie pnpm 10.34.10 s’il est disponible, sinon active Corepack dans le répertoire temporaire. [Image Codemagic](https://docs.codemagic.io/specs-macos/xcode-26-6/) · [Sélection des versions](https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started/#build-machine-and-software-versions) · [Recette Release](../../apps/mobile/qualification/ios/ios_release.py)

Le producteur exécute `pnpm --filter bunny-talks --filter '@bunny-talks/mobile...' install --frozen-lockfile`, compile les dépendances workspace du mobile, puis lance `pnpm exec expo prebuild --platform ios --no-install --no-clean` et `pod install`. Le verrou pnpm est gelé et le checkout dédié doit être propre, sans projet `apps/mobile/ios` préexistant ni surcharge Expo ou Xcode. `pod install` résout les Pods du projet généré, sans `--deployment`. Le `Podfile.lock` résolu entre dans `inspection/` et le pilote le rapproche de `Pods/Manifest.lock` et vérifie sa stabilité pendant la compilation. L’inspecteur contrôle les réglages Pods avant compilation et sur la pièce archivée. Le build utilise `xcodebuild build` sur `BunnyTalks.xcworkspace`, schéma `BunnyTalks`, en `Release`, destination `generic/platform=iOS Simulator`, `ARCHS=arm64` et signature ad hoc pour Initialization. La portabilité de la résolution CocoaPods entre compilations reste à établir. [Recette Release](../../apps/mobile/qualification/ios/ios_release.py)

#### Configurer le secret de récupération

Dans les paramètres de l’application Bunny Talks, ouvrir **Environment variables**. Saisir `CODEMAGIC_ARTIFACT_TOKEN`, y associer le jeton API personnel obtenu dans **Account settings → API token**, créer ou sélectionner le groupe `ios-observe-artifacts`, cocher **Secret**, puis cliquer sur **Add**. Le titulaire du jeton doit avoir accès à l’artefact privé du run producteur. Le compte opérateur doit pouvoir gérer les variables de l’application pour cette configuration et démarrer les builds pour E3. Le rôle **Developer** au niveau de l’application permet ces deux opérations dans une équipe. [Variables d’application](https://docs.codemagic.io/yaml-basic-configuration/configuring-environment-variables/#app-level-environment-variables) · [Rôles Codemagic](https://docs.codemagic.io/getting-started/teams/#app-scoped-roles) · [Droits de l’API](https://docs.codemagic.io/rest-api/codemagic-rest-api/#authentication)

Le YAML importe ce groupe uniquement dans `ios-observe`. Les droits Codemagic portent sur l’application. Le jeton transite en `x-auth-token` sur la requête privée d’origine. Le pilote le retire de l’environnement avant de lancer les sous-processus et l’omet sur la redirection de stockage. [Groupes Codemagic](https://docs.codemagic.io/yaml-basic-configuration/configuring-environment-variables/#variable-groups-and-accessing-variables)

#### Réemployer une candidate Codemagic entre deux exécutions

1. **Production.** Utiliser le workflow du profil avec `mode=build`. Le pilote prépare `candidate.tar` après inspection. Codemagic le collecte avec `report.json` et `release.json` dans son ZIP natif `{project-name}_{version}_artifacts.zip`. En mode combiné, les pièces sont disponibles après un échec d’observation si le fournisseur termine la collecte. Copier l’URL API privée de ce ZIP depuis les artefacts du run producteur, sous la forme `https://api.codemagic.io/artifacts/<id>/<id>/<nom>_artifacts.zip`. Recalculer le SHA-256 du membre racine `candidate.tar` et le comparer à `evidence.candidate.sha256` dans le rapport producteur. [Publication des artefacts](https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started/#artifacts) · [API des artefacts](https://docs.codemagic.io/rest-api/artifacts/) · [Rétention Codemagic](https://docs.codemagic.io/billing/pricing/#build-history-and-artifact-storage)
2. **Observation.** Dans **Start new build**, choisir `ios-observe`, renseigner `reviewed_sha` avec le SHA approuvé pour ce run, puis choisir le même `profile`. Saisir l’URL API privée du ZIP dans `candidate_artifact` et le SHA-256 vérifié de `candidate.tar` en 64 caractères hexadécimaux minuscules dans `candidate_sha256`. Le workflow transmet ces champs au pilote via `CANDIDATE_ARTIFACT` et `CANDIDATE_SHA256`.

#### Contrôles communs de réemploi et d’installation

Le pilote lit uniquement le membre racine régulier et unique `candidate.tar`. Il accepte les méthodes ZIP sans compression et Deflate pour borner les lectures décompressées. Il contrôle la taille déclarée et celle des octets obtenus, vérifie le SHA-256, puis ouvre le TAR avec le filtre `data`. L’observation vérifie le fournisseur, le dépôt, le run producteur distinct, le profil, les entrées embarquées et la compatibilité Apple. Sur GitHub Actions, le run inscrit dans le TAR doit également correspondre à l’identifiant sélectionné. Elle réinspecte le `.app`, sa signature quand elle est requise et les pièces jointes. Le rapport conserve les empreintes des inspections courante et productrice. Les contrôles du projet généré et du manifeste installé demeurent des observations de compilation. Avant installation, le pilote vérifie le condensat producteur. Après installation, il compare les chemins, types, cibles des liens et empreintes des fichiers, puis contrôle le droit d’exécuter `BunnyTalks`, le point d’entrée lancé. Une divergence de contenu bloque le lancement. Le rapport conserve son nombre de différences et jusqu’à seize entrées concernées. [Matrice E](mobile-qualification-prerequisites.md#matrice-minimale-proposée-pour-e)

Sur le run E3 `6b1e91d6dbc5e1154479af67` (`e7dd4d86bcde4552a8625ecb5282fb17a0ebb0c5`), CoreSimulator a fait passer de `0700` à `0644` les binaires ExpoFileSystem, ExpoFont, ExpoModulesCore, ExpoModulesJSI, ExpoModulesWorklets et hermesvm. Leurs SHA-256 étaient identiques, la signature installée validée par `codesign --verify --deep --strict` et le CDHash commun valait `25570541b47cac62bd769a6cf64b223931449abc`. La revue indépendante a identifié six `MH_DYLIB` arm64 et un seul `MH_EXECUTE` initialement exécutable, `BunnyTalks`. Les bibliothèques sont chargées par le processus, avec leurs octets vérifiés dans l’arbre. La preuve d’exécutabilité porte sur le point d’entrée effectivement lancé. Tout futur programme auxiliaire ou extension lancé séparément devra être qualifié sur son propre point d’entrée.

L’empreinte continue de couvrir la recette effective, les sources embarquées, les manifests, les locks, les patches et les vecteurs importés. Les fichiers propres à Android, l’API, les répertoires `apps/mobile/tests/` et `packages/bunny-ui/tests/`, les scripts hôtes de réception, d’observation et d’inspection et les déclarations de lancement des fournisseurs sont hors de cette empreinte. Les sources de Bunny UI et les fixtures cryptographiques restent couvertes. Une candidate dont l’empreinte incluait déjà les tests de Bunny UI conserve son empreinte d’origine et reste soumise à la comparaison habituelle. La compatibilité des observations et du récepteur avec le binaire se vérifie sur le scénario exécuté. Les versions et paramètres effectifs du build restent contrôlés par la recette. Utiliser une archive produite avec cette recette pour le réemploi.

#### Passage E3 sur Codemagic

Faire approuver la branche et le SHA complet de sa tête pour chaque run Apple après revue indépendante. Le SHA du run d’observation peut inclure une correction de récupération si l’empreinte des entrées embarquées concorde. Vérifier que l’application Codemagic pointe vers le dépôt privé attendu et que le compte dispose du quota M2. Préparer le [groupe secret](#configurer-le-secret-de-récupération). Les deux workflows appellent `python3 -IB apps/mobile/qualification/ios/run-ios-standard-runtime.py` sur `mac_mini_m2`. Le plafond fournisseur est de 35 minutes par run. Le pilote borne son travail à 30 minutes à partir de la préparation de son répertoire temporaire, après le provisionnement du runner. Le téléchargement du ZIP est borné à 1 Gio et 180 secondes, avec un délai socket de 20 secondes. Le TAR décompressé est borné à 1 Gio. L’image affiche 156 Go libres à titre indicatif. L’espace disponible et le pic réels restent à mesurer sur le runner. [Image M2](https://docs.codemagic.io/specs-macos/xcode-26-6/) · [Pilote](../../apps/mobile/qualification/ios/run-ios-standard-runtime.py)

**Premier run.** Dans **Start new build**, choisir la branche approuvée et **iOS Initialization HTTPS** (`ios-initialization`). Saisir le SHA complet dans `reviewed_sha` et sélectionner `mode=build`. Après le run, conserver son identifiant et vérifier le `PASS` de la compilation, de l’inspection et de `candidateArchive`, ainsi que les étapes simulateur `NOT_RUN`. Vérifier la présence de `report.json`, `release.json` et `candidate.tar` à la racine du ZIP publié. Le TAR contient `candidate.json`, le `.app` complet et `inspection/`. [Rapports et diagnostics](#récupérer-et-interpréter-les-rapports)

**Second run.** Dans **Start new build**, choisir la branche approuvée et **Observe an inspected iOS Release** (`ios-observe`). Renseigner `reviewed_sha`, sélectionner `profile=initialization` et saisir `candidate_artifact` et `candidate_sha256` selon la [procédure de réemploi](#réemployer-une-candidate-codemagic-entre-deux-exécutions). Le pilote réinspecte puis installe sur un simulateur privé. Il prépare l’API avec `pnpm --filter '@bunny-talks/api...' install --frozen-lockfile`, Prisma et PostgreSQL 18.7 jetable fourni par un DMG Postgres.app vérifié. Il génère une CA et des fixtures locales synthétiques pour la confiance TLS et les témoins HTTP et SQL. Le petit observateur Foundation est compilé avec `xcrun swiftc` sur l’hôte. Vérifier que les étapes `dependencies`, `project` et `build` de la candidate sont `NOT_RUN` avec `verified-candidate-reused`. Puis vérifier l’identité de l’arbre installé, la confiance HTTPS, le reçu sur un autre PID, les deux exclusions Foundation et les trois refus en état partiel, avec leurs témoins. [Critères E](mobile-qualification-prerequisites.md#conduite-des-observations-en-e)

#### Requalification HIBP ciblée

Après arbitrage et autorisation, choisir `ios-observe` avec une candidate `crypto-synthetic`, ou `mode=build-and-observe` avec ce profil. L’oracle indépendant corrèle fenêtres, réceptions, fermeture et résultat du client, avec ses statuts propres en cas de preuve insuffisante. Le contrat et l’arbitrage sur `cut-chunked` continuent de s’appliquer. [Contrat HIBP](../security/authentication-j1.md#5-hibp-côté-client-officiel) · [Arbitrage et limites](j2-crypto-foundations.md#dixième-passage-codemagic-et-arbitrage-hibp-final) · [Conservation de la matrice complète](https-archive-index.md#matrice-ios-crypto-synthetic-de-j2)

### Qualification Android

La recette active construit les quatre profils du catalogue. Standard Debug et Initialization HTTPS partagent l’installation de la politique TLS et de la CA limitée. Standard Debug réserve la boucle locale HTTP à Metro. Initialization HTTPS embarque son entrée et son bundle Hermes pour observer le premier appareil, les refus d’origine et les diagnostics Argon2id requis. Les deux profils Release excluent ces ressources HTTPS. Les sources et résultats du laboratoire HTTPS Android large sont référencés dans l’archive. [Build Android](local-development.md#construire-un-apk-android) · [Observations d’Initialization](mobile-qualification-prerequisites.md#conduite-des-observations-en-e) · [Archive](https-archive-index.md#bancs-android-retirés-en-i3)

### Oracles et tests locaux

Les tests Node observent le récepteur HIBP avec des sockets TLS réelles. Les tests Python couvrent l’inspection iOS et les décisions du pilote.

```sh
for suite in apps/mobile/tests/qualification/ios/*.test.py; do python3 -IB "$suite" || exit; done
(cd apps/mobile && EXPO_NO_GIT_STATUS=1 pnpm exec vitest run tests/qualification/ios/password-range.test.ts)
```

### Contrôler les ressources Android sans build

Le contrôle Groovy exécute les callbacks de l’init Gradle sur des doubles du DSL. Il vérifie la séparation des ressources et points d’entrée de qualification. Utiliser le répertoire `lib` d’une distribution Gradle installée. Le contrôle 6A a utilisé Gradle 9.3.1 avec Groovy 4.0.29 et Java 17.

Depuis la racine, donner à `GRADLE_LIB` le chemin absolu de ce répertoire et à `generated` celui d’un répertoire temporaire privé. Pour `standard` et `initialization-https`, préparer des témoins non vides sous `AndroidManifest.xml`, `res/raw/bunny_initialization_qualification_ca.pem` et `res/xml/bunny_initialization_qualification_network_security.xml` dans `generated`. Le contrôle du DSL vérifie le rattachement de ces fichiers. L’inspecteur d’APK vérifie leur contenu une fois compilé. Pour `standard-release` ou `synthetic-release`, choisir le profil sans sélecteur HTTPS.

```sh
origin=$(node -p 'require("./apps/mobile/qualification/android/profiles.json").qualificationOrigin')
env -i PATH="$PATH" java -cp "$GRADLE_LIB/*" groovy.ui.GroovyMain \
  apps/mobile/tests/qualification/android/verify-android-qualification-resources.groovy \
  "$PWD/apps/mobile" "$profile" "$generated"
```

Pour `standard`, ajouter `BUNNY_ANDROID_HTTPS_PROFILE=standard` et `EXPO_PUBLIC_BUNNY_API_ORIGIN` avec la valeur du catalogue entre `PATH` et `java` dans la commande. Pour `initialization-https`, utiliser les sélecteurs suivants et la même origine du catalogue.

```sh
BUNNY_ANDROID_HTTPS_PROFILE=initialization-https BUNNY_CRYPTO_QUALIFICATION=initialization \
EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN="$origin"
```

Pour contrôler le refus d’incohérence, donner `synthetic` à la seule variable `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION`.

### Récupérer et interpréter les rapports

Conserver `report.json` avec le SHA, le profil, les empreintes, les étapes et le verdict d’orchestration, ainsi que `release.json` quand l’inspection l’a produit. Dans GitHub Actions, `orchestration.verdict = PASS` couvre les étapes jusqu’à la finalisation du rapport, qui précède la publication. Vérifier le statut final du job et la présence des artefacts attendus sur la page du run. GitHub Actions garde les rapports et l’archive productrice sept jours, et les diagnostics disponibles un jour, sur succès comme sur échec. La collecte Codemagic et sa rétention suivent les règles du compte.

Rapprocher la première erreur des sorties bornées et du résumé natif `xcresulttool get build-results` disponible en cas d’échec Xcode. Si le transcript est tronqué, le pilote conserve aussi le premier message de forme `error:` trouvé dans le journal Xcode complet. Pour un plantage corrélé au processus installé, le rapport `.ips` conserve les images, UUID et adresses utilisés par les outils Apple. L’archive productrice contient la carte finale Metro/Hermes bornée et dépouillée de `sourcesContent`, ainsi que le dSYM d’application si son UUID concorde. Le rapport indique la cause d’indisponibilité de ces diagnostics. Si la liste des sources elle-même manque, le contrôle d’isolation reste `NOT_RUN`. Le run d’observation référence cette même archive. Pour Initialization, le pilote relève le témoin HTTP de l’échec avant l’arrêt des services et conserve le dernier témoin SQL quand le scénario est engagé. [Reproduire une preuve](local-development.md#reproduire-une-preuve)

## Limites et conservation

Les archives et recettes retirées restent décrites dans l’[index de conservation](https-archive-index.md). Les limites d’activation, de comparaison et de transposition sont suivies dans le [registre](technical-watchpoints.md#pv-09--transport-https-et-minimum-ios).

## Mémoire Android et transport historique

L’expérience 4.5B2B a observé une récupération partielle sous charge sur émulateur Android 17. La série d’attente a enregistré une baisse de 10 680 Kio du Native Heap entre deux relevés. Une trace indépendante sur le chemin gzip a attribué une copie de réponse décodée au stockage natif d’un ArrayBuffer Hermes, après transfert Kotlin/Expo/JNI. Sur les deux blocs suivis, quatre puis deux allocations de 786 443 octets ont été libérées. Les racines JS et la GC n’étaient pas observées. Les campagnes laissent ouvertes la rétention et la récupération tardive, sans démontrer une fuite imputable au transport ni un plafond RSS. Les captures brutes restent dans leur emplacement historique privé. Le protocole de mesure distinguait charge, échauffement, repos de 120 secondes, PID et état de fermeture.

Les expérimentations libcurl et les tests du prototype Android restent restaurables via l’index. URLSession et OkHttp constituent les transports maintenus. Une future mesure utile sur la version retenue doit distinguer accessibilité JS, mémoire réservée et RSS après collecte, puis observer une charge prolongée. Les profils et limites du prototype gzip ne s’appliquent pas au contrat JSON à longueur connue.
