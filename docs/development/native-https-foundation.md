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

## Procédures maintenues

### Préparer et déclencher une campagne Apple approuvée

Identifier la branche, le SHA complet revu, le profil et les preuves locales/CI applicables. Confirmer l’autorisation du passage. La suite d’introspection Expo vérifie les identités, les réglages et l’autolinking avec le CLI réel. La recette vérifie les sources URLSession, l’absence de projet natif préexistant et les réglages effectifs. [Suite Expo](../../apps/mobile/tests/qualification/tooling/native-standard-config.test.ts) · [Workflow GitHub](../../.github/workflows/ios-standard-runtime.yml) · [Codemagic](../../codemagic.yaml)

#### Runtime iOS standard et synthétique

Les deux fournisseurs utilisent les mêmes profils, contrôles et commandes. Sur GitHub Actions, déclencher manuellement avec `profile`, `reviewed_sha` et `mode`. Le premier run du SHA approuvé utilise le checkout vérifié. Le mode `build`, par défaut, compile, inspecte et prépare l’archive. `build-and-observe` ajoute l’installation et l’observation sur simulateur privé après préparation de l’archive. Pour `standard`, l’observation vérifie le lancement, le PID, le chemin de l’exécutable et l’arrêt. Pour une candidate destinée à plusieurs observations, utiliser deux runs Codemagic. [Workflow GitHub](../../.github/workflows/ios-standard-runtime.yml) · [Recette commune](../../apps/mobile/qualification/ios/ios_release.py)

#### Exécuter le même runtime sur Codemagic

Sur un run autorisé, l’API v3 reçoit via `POST /api/v3/apps/{app_id}/builds` le `workflow_id`, la `branch` approuvée et `inputs.reviewed_sha`. L’autorisation repose sur le dépôt, le déclenchement API hors PR, la présence de la branche et l’égalité du SHA complet approuvé, du SHA fournisseur et du checkout réel. Pour produire une candidate, choisir `ios-standard`, `ios-crypto-synthetic` ou `ios-initialization` et éventuellement `inputs.mode=build-and-observe`. Pour réemployer une candidate, choisir `ios-observe` avec `inputs.profile` et les paramètres ci-dessous. [Définitions YAML](../../codemagic.yaml) · [Schéma de l’API v3](https://codemagic.io/api/v3/schema)

La recette conserve arm64, Xcode 26.6 `17F113` et SDK simulateur 26.5 `23F81a`. Le build macOS est relevé et le build exact du runtime est enregistré à l’observation. La recette utilise Python 3.11 ou supérieur et exige le filtre `tarfile.data_filter` pour la récupération. Ruby 4.0.5 et CocoaPods 1.17.0 sont réservés aux workflows producteurs. Node 24.22.3 sert à compiler et aux récepteurs synthétiques. pnpm 10.34.9 sert au build et à la préparation de l’API nécessaire à Initialization. Le `Podfile.lock` résolu figure dans `inspection/` de l’archive. Le pilote le rapproche du manifeste installé et vérifie sa stabilité pendant la compilation. L’inspecteur contrôle les réglages Pods avant le build, puis relit la même pièce lors de l’inspection de la Release ou d’une candidate récupérée. Examiner sa portabilité avant de choisir un lock imposé. [Recette Release](../../apps/mobile/qualification/ios/ios_release.py)

#### Réemployer une candidate Codemagic entre deux exécutions

1. **Production.** Utiliser le workflow du profil avec `mode=build`. L’archive est préparée après inspection, avant l’inventaire du simulateur ou le démarrage des services. Le fournisseur publie les artefacts en fin de run. Une observation en échec dans un run combiné conserve l’archive déjà préparée si le fournisseur termine sa collecte. Relever `evidence.candidate.sha256` dans le rapport producteur et l’URL d’artefact authentifiée `https://api.codemagic.io/artifacts/…/…/candidate.tar` dans l’interface Codemagic.
2. **Observation.** Déclencher `ios-observe` avec le même profil et le SHA revu des observateurs. Renseigner `CANDIDATE_ARTIFACT` et `CANDIDATE_SHA256` dans `environment.variables`. Importer dans `environment.groups` le groupe qui fournit `CODEMAGIC_ARTIFACT_TOKEN` et vérifier l’accès du titulaire au run producteur. Vérifier la rétention sur le compte retenu. [API des artefacts](https://docs.codemagic.io/rest-api/artifacts/) · [Droits de l’API](https://docs.codemagic.io/rest-api/codemagic-rest-api/)

Le jeton reste réservé à la requête privée d’origine. La redirection de stockage et les sous-processus sont lancés sans ce jeton. L’observation vérifie la provenance, le profil, l’empreinte indépendante de l’archive, l’empreinte des entrées embarquées et la compatibilité Apple. Elle réexécute l’inspection sur le `.app`, sa signature applicable et les pièces de build jointes. Le rapport distingue le SHA de l’inspecteur courant et celui de l’inspecteur producteur. Les contrôles du projet généré et du manifeste installé demeurent des observations de compilation. Un nouveau contrôle qui exige une pièce absente reste à établir. Le pilote compare l’arbre intégral de l’app installée, y compris en mode combiné. Un refus arrête l’observation. L’installation effective entre deux runs reste à démontrer en E. [Matrice E](mobile-qualification-prerequisites.md#matrice-minimale-proposée-pour-e)

L’empreinte continue de couvrir la recette effective, les sources embarquées, les manifests, les locks, les patches et les vecteurs importés. Les fichiers propres à Android, l’API, les tests, les scripts hôtes de réception, d’observation et d’inspection et les déclarations de lancement des fournisseurs sont hors de cette empreinte. Les sources produit et packages communs restent couverts. La compatibilité des observations et du récepteur avec le binaire se vérifie sur le scénario exécuté. Les versions et paramètres effectifs du build restent contrôlés par la recette. Utiliser une archive produite avec cette recette pour le réemploi.

#### Requalification HIBP ciblée

Après arbitrage et autorisation, choisir `ios-observe` avec une candidate `crypto-synthetic`, ou `mode=build-and-observe` avec ce profil. L’oracle indépendant corrèle fenêtres, réceptions, fermeture et résultat du client, avec ses statuts propres en cas de preuve insuffisante. Le contrat et l’arbitrage sur `cut-chunked` continuent de s’appliquer. [Contrat HIBP](../security/authentication-j1.md#5-hibp-côté-client-officiel) · [Arbitrage et limites](j2-crypto-foundations.md#dixième-passage-codemagic-et-arbitrage-hibp-final) · [Conservation de la matrice complète](https-archive-index.md#matrice-ios-crypto-synthetic-de-j2)

### Qualification Android

La recette active construit le standard ou Initialization. Le profil Initialization HTTPS exerce le premier appareil, les refus d’origine et les diagnostics Argon2id requis. Les sources et résultats du laboratoire HTTPS Android large sont référencés dans l’archive. [Build Android](local-development.md#construire-un-apk-android) · [Observations d’Initialization](mobile-qualification-prerequisites.md#conduite-des-observations-en-e) · [Archive](https-archive-index.md#bancs-android-retirés-en-i3)

### Oracles et tests locaux

Les tests Node observent le récepteur HIBP avec des sockets TLS réelles. Les tests Python couvrent l’inspection iOS et les décisions du pilote.

```sh
for suite in apps/mobile/tests/qualification/ios/*.test.py; do python3 -IB "$suite" || exit; done
(cd apps/mobile && EXPO_NO_GIT_STATUS=1 pnpm exec vitest run tests/qualification/ios/password-range.test.ts)
```

### Contrôler les ressources Android sans build

Le contrôle Groovy exécute les callbacks de l’init Gradle sur des doubles du DSL. Il vérifie la séparation des ressources et points d’entrée de qualification. Utiliser le répertoire `lib` d’une distribution Gradle installée. Le contrôle 6A a utilisé Gradle 9.3.1 avec Groovy 4.0.29 et Java 17.

Depuis la racine, donner à `GRADLE_LIB` le chemin absolu de ce répertoire et à `generated` celui d’un répertoire temporaire privé. Pour `standard`, laisser le répertoire vide.

```sh
env -i PATH="$PATH" java -cp "$GRADLE_LIB/*" groovy.ui.GroovyMain \
  apps/mobile/tests/qualification/android/verify-android-qualification-resources.groovy \
  "$PWD/apps/mobile" "$profile" "$generated"
```

Pour `https`, préparer `raw/bunny_initialization_qualification_ca.pem` avec du texte factice et copier le XML de `apps/mobile/qualification/android/initialization-https/res/xml/` sous `xml/` dans le même répertoire. Ajouter les trois affectations suivantes entre `PATH` et `java` dans la commande.

```sh
BUNNY_CRYPTO_QUALIFICATION=initialization EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization \
EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443
```

Pour contrôler le refus d’incohérence, donner `synthetic` à la seule variable `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION`.

### Récupérer et interpréter les rapports

Conserver le `report.json` avec le SHA, le profil, les empreintes, les étapes et le verdict d’orchestration. Rapprocher la première erreur des sorties bornées et du résumé natif `xcresulttool get build-results` disponible en cas d’échec Xcode. Si le transcript est tronqué, le pilote conserve aussi le premier message de forme `error:` trouvé dans le journal Xcode complet. Pour un plantage corrélé au processus installé, le rapport `.ips` conserve les images, UUID et adresses utilisés par les outils Apple. L’archive productrice contient la carte finale Metro/Hermes bornée et dépouillée de `sourcesContent`, ainsi que le dSYM d’application si son UUID concorde. Le rapport indique la cause d’indisponibilité de ces diagnostics. Si la liste des sources elle-même manque, le contrôle d’isolation reste `NOT_RUN`. Le run d’observation référence cette même archive. Pour Initialization, le rapport garde les derniers témoins HTTP et SQL disponibles, avec les échecs de collecte ou de nettoyage en complément. La rétention fournisseur détermine la fenêtre de récupération. [Reproduire une preuve](local-development.md#reproduire-une-preuve)

## Limites et conservation

Les archives et recettes retirées restent décrites dans l’[index de conservation](https-archive-index.md). Les limites d’activation, de comparaison et de transposition sont suivies dans le [registre](technical-watchpoints.md#pv-09--transport-https-et-minimum-ios).

## Mémoire Android et transport historique

L’expérience 4.5B2B a observé une récupération partielle sous charge sur émulateur Android 17. La série d’attente a enregistré une baisse de 10 680 Kio du Native Heap entre deux relevés. Une trace indépendante sur le chemin gzip a attribué une copie de réponse décodée au stockage natif d’un ArrayBuffer Hermes, après transfert Kotlin/Expo/JNI. Sur les deux blocs suivis, quatre puis deux allocations de 786 443 octets ont été libérées. Les racines JS et la GC n’étaient pas observées. Les campagnes laissent ouvertes la rétention et la récupération tardive, sans démontrer une fuite imputable au transport ni un plafond RSS. Les captures brutes restent dans leur emplacement historique privé. Le protocole de mesure distinguait charge, échauffement, repos de 120 secondes, PID et état de fermeture.

Les expérimentations libcurl et les tests du prototype Android restent restaurables via l’index. URLSession et OkHttp constituent les transports maintenus. Une future mesure utile sur la version retenue doit distinguer accessibilité JS, mémoire réservée et RSS après collecte, puis observer une charge prolongée. Les profils et limites du prototype gzip ne s’appliquent pas au contrat JSON à longueur connue.
