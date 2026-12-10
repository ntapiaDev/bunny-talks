# Qualification HTTPS mobile — référence active

## Architecture retenue

Le transport iOS reste **URLSession** via `modules/application-https/ios/UrlSessionHttpsTransport.swift`; Android conserve **OkHttp** via `modules/application-https/android/`. Le module Expo natif, l’adaptateur HTTP, le client applicatif et les contrats se trouvent respectivement dans `modules/application-https/`, `src/shared/http/` et `src/composition/`. Le registre définit l’ouverture ciblée du verrou iOS et les restrictions relatives aux secrets réels. [PV-02](technical-watchpoints.md#pv-02--verrou-métier-ios)

Le contrat commun livre une réponse complète sous forme d’octets stables, borne le corps décodé à 1 048 576 octets, refuse redirections, codages non acceptés et réponses incomplètes, utilise HTTPS et n’autorise pas de reprise implicite du client. Les détails normatifs restent dans l’[ADR-004](../architecture/decisions/004-bounded-mobile-api-responses.md) et les menaces dans le [modèle de menaces](../security/threat-model.md#transport-https-mobile). Aucun réglage ATS permissif ou contournement de confiance TLS n’est autorisé.

## Qualification et preuves acceptées

Trois qualifications Apple historiques sont conservées.

- candidate URLSession instrumentée : run `45841518053`, révision `b7dca8ed038436a950ac70e040781ca30aa28bc2`, 34 scénarios acceptés;
- démarrage de la Release standard : run `45841579254`, même révision, compilation, inspection et lancement acceptés; le runtime HTTPS applicatif est `NOT_RUN`;
- laboratoire HTTPS standard sans macro : run `45845228016`, révision `610ac5362d60c41c8360a87e411ab786c319885e`, 16 scénarios acceptés; verdict global `NOT_RUN` pour la comparaison SwiftDriver.

Les rapports originaux restent lisibles ici. [Android étape B](evidence/android-https-standard-step-b/report.json), [candidate URLSession](evidence/ios-https-urlsession-45841518053/report.json), [Release standard](evidence/ios-standard-runtime-45841579254/report.json), [laboratoire](evidence/ios-standard-https-lab-45845228016/report.json).

### Requalification de la fixture consolidée, 26 novembre 2026

L’APK debug `fr.bunnytalks.mobile.httpsqualification` 0.1.0 a été assemblé hors ligne dans une copie dédiée WSL2 pour x86_64, puis installé sur un AVD Android 17 neuf sous Windows. L’APK récupéré par ADB est identique à l’APK construit. Le manifeste désigne la configuration de confiance de fixture, dont la CA publique est injectée sous `debug-overrides` et dont l’exception HTTP est limitée à `10.0.2.2`. L’APK contient le bytecode Hermes et le profil natif OkHttp de qualification. Le build debug standard, assemblé séparément, exclut la ressource et le profil natif de fixture ainsi que la CA en PEM et DER. Le rapport conserve les empreintes et les PID Android. [Rapport assaini](evidence/android-https-consolidation-2026-11-26/report.json)

Le premier lancement a ouvert le lanceur Expo et donne 33 `NOT_RUN`. La sélection du bundle embarqué et la répétition avec un nouveau PID et une fixture vierge ont chacune terminé les 33 scénarios côté application. Les six sockets attendues étaient en écoute. Chaque snapshot contient 38 événements et 26 connexions, sans débordement. Dans les deux exécutions WSL2, l’oracle donne 30 `PASS`, `FAIL` sur `cancel-neighbour`, puis `NOT_RUN` sur `session-delete` et `framing-recovery`. Les diagnostics de ces deux derniers scénarios sont positifs. La réponse voisine commence 52 ms et 49 ms après la fermeture de la connexion annulée, alors que l’oracle exige un chevauchement. Le diagnostic direct sous Windows, avec les mêmes sources de fixture sans annotations TypeScript et le Node 20.10.0 déjà installé, donne le même verdict avec un écart de 5 ms. Le délai entre l’acceptation TCP et la réception HTTP reste sans cause confirmée. [Rapport d’échec conservé](evidence/android-https-consolidation-2026-11-26/report.json)

### Correction du scénario `cancel-neighbour`

Le scénario programme l’annulation à 1 000 ms et la fixture retient la réponse voisine pendant 1 800 ms, avec une première réponse retenue pendant 3 000 ms et l’échéance de requête à 4 500 ms. L’oracle exige que les deux réponses aient commencé avant la fermeture de la première et que la voisine se termine après. La première doit être interrompue et la troisième réservation doit être refusée sans appel natif ni réception HTTP. L’application mesure le délai entre la demande d’annulation et le rejet natif avec une horloge monotone et une borne de 700 ms. La fixture contrôle séparément la fermeture de la première réponse dans les 1 700 ms suivant sa réception HTTP. Les jalons TCP, TLS, HTTP et les événements de réponse sont mesurés sur l’horloge de la fixture. Les journaux ne supposent aucune corrélation entre ces deux horloges.

La candidate corrigée donne **33/33 `PASS`** avec une fixture WSL2 vierge et les six sockets attendues, sur un AVD Android 17 x86_64 recréé avec le profil dédié `BunnyHttpsFinal`. Le lanceur Expo a chargé le bundle Hermes embarqué via **Load embedded bundle**. Les marqueurs du PID `5418` confirment le profil natif et la fin de la matrice. L’APK construit et celui récupéré depuis l’émulateur sont identiques octet pour octet. Le rapport consigne les empreintes SHA-256 de l’APK, du bundle, de la CA publique et des entrées du banc. [Rapport de la candidate corrigée](evidence/android-https-cancel-neighbour-2026-11-26/report.json)

Sur l’horloge de la fixture, la réponse voisine commence 536 ms après la première réception HTTP. La première réponse se ferme avant sa fin naturelle à 1 020 ms, soit 484 ms de chevauchement, et la voisine se termine à 2 337 ms. Sur l’horloge de l’application, la demande d’annulation est enregistrée à 1 024 ms et le rejet natif à 1 029 ms, soit 5 ms après la demande. La réponse voisine livre 59 octets et la troisième réservation reste sans réception HTTP. [Mesures assainies](evidence/android-https-cancel-neighbour-2026-11-26/report.json)

## Procédures maintenues

### Préparer et déclencher une campagne Apple approuvée

Avant toute autorisation manuelle, vérifier les preuves Quality applicables au SHA complet revu. Pour la campagne `crypto-synthetic` reportée de J1, les résultats locaux équivalents sont admis pendant la suspension de Quality et PostgreSQL integration, dont `application-http-composition`, `architecture` et `local-api-health`, le préflight et les suites du pilote et de la fixture. Consigner les commandes, les verdicts, la portée des preuves réutilisées et les écarts éventuels. Rapprocher les fichiers contrôlés du SHA complet approuvé avant le déclenchement. Les résultats restent des preuves locales. Le préflight Apple conserve la résolution Expo, l’autolinking et le contrôle des sources URLSession. L’inspection du Release et les observations natives restent propres à la campagne Apple. [Contrôles et périmètre F.4.3](j1-foundations.md#acceptation-android-et-préparation-finale-ios)

Extraire l’archive SHA dans un répertoire vide sous `/tmp`. L’inventaire est calculé sur la racine extraite, sans ajouter de fichiers ni générer le projet natif. Publier uniquement le SHA de la révision approuvée et le digest vérifié indépendamment.

```sh
python3 -IB apps/mobile/scripts/ios/ios-https-provenance.py "$BUNNY_REVIEWED_EXPORT"
(cd apps/mobile && EXPO_NO_GIT_STATUS=1 bash scripts/ios/preflight-ios-standard.sh)
bash apps/mobile/qualification/https/stage-ios-urlsession-campaign.sh
```

Le staging affiche son répertoire temporaire. Il vérifie la composition de la candidate et prépare ses sources. Le préflight local inspecte les sources et l’autolinking. Une future exécution autorisée se déclenche dans Actions ou par ces commandes depuis un checkout autorisé, avec `BUNNY_REVIEWED_REF`, `BUNNY_REVIEWED_SHA` et `BUNNY_REVIEWED_TREE_SHA256` approuvés pour la révision ciblée.

```sh
gh workflow run ios-https-candidate.yml --ref "$BUNNY_REVIEWED_REF" \
  -f reviewed_sha="$BUNNY_REVIEWED_SHA" \
  -f reviewed_tree_sha256="$BUNNY_REVIEWED_TREE_SHA256" -f hosted_observed=true
gh workflow run ios-standard-https-lab.yml --ref "$BUNNY_REVIEWED_REF" \
  -f reviewed_sha="$BUNNY_REVIEWED_SHA" \
  -f reviewed_tree_sha256="$BUNNY_REVIEWED_TREE_SHA256" -f hosted_observed=true
```

Pour ces deux workflows HTTPS, vérifier leur enregistrement sur la branche par défaut. Choisir la référence approuvée avec `--ref` et fournir le SHA complet au champ `reviewed_sha`. Les workflows exécutent une seule tentative dans le dépôt autorisé. La candidate et le laboratoire vérifient aussi l’archive SHA, gardent la fixture en boucle locale, isolent le simulateur et inspectent les artefacts installés. L’inspection couvre notamment Mach-O, Hermes, CocoaPods, ATS, SQLCipher, les sources Swift et la carte de liens.

Déclencher `ios-https-candidate.yml` pour mesurer le runtime HTTPS URLSession candidat sur la fixture hébergée-observée. Déclencher `ios-standard-https-lab.yml` pour les observations HTTPS du laboratoire Release et sa comparaison de chaîne SwiftDriver. Chaque campagne conserve ses rapports et ses critères. Les préfixes C1 et C2-B identifient la provenance des preuves.

#### Runtime iOS standard et synthétique

Le fichier `.github/workflows/ios-standard-runtime.yml` sur `main` enregistre le déclenchement manuel avec les mêmes entrées et un job inerte. Le workflow complet reste sur la branche de qualification. Vérifier l’état `active` dans GitHub Actions et la concordance entre le SHA complet revu et la tête de la branche choisie. L’autorisation explicite couvre un seul déclenchement manuel. Sélectionner la branche approuvée dans Actions ou utiliser `--ref`. Le workflow contrôle le SHA et n’exécute son job qu’à la première tentative dans le dépôt autorisé.

Le profil `crypto-synthetic` sur `feature/crypto` réutilise la chaîne Release sur simulateur privé avec sa propre signature ad hoc gérée par Xcode. Le run historique J1-E `48071788837` valide cette signature et les quatre phases alors exécutées. Le passage F.4.3 observe le journal V1, le Keychain et HIBP. Les deux modes HTTPS et le runtime standard gardent leurs propres périmètres. Toute exécution exige une autorisation explicite. Renseigner `BUNNY_REVIEWED_SHA` avec le SHA complet de la révision effectivement revue. [Qualification historique acceptée](native-argon2-qualification.md#qualification-fonctionnelle-ios-avec-signature-ad-hoc) · [Oracles F.4.3](j1-foundations.md#acceptation-android-et-préparation-finale-ios)

```sh
gh workflow run ios-standard-runtime.yml --repo ntapiaDev/bunny-talks --ref feature/crypto \
  -f profile=crypto-synthetic -f reviewed_sha="$BUNNY_REVIEWED_SHA"
```

Le profil `standard` est le défaut et couvre la compilation Release et le cycle d’exécution standard. Pour J2-D.1, le profil `crypto-synthetic` prépare le rapport `ios-crypto-synthetic-j2` avec les phases F.4.3 (`vault`, `reopen`, `hibp`, `hibpWire`) et les oracles J2. Les artefacts de J1-E gardent leur nom historique `ios-crypto-synthetic-functional-j1e`. Pour le profil J2, le récepteur HIBP, ses ports, OpenSSL, ses certificats et l’import de la CA sont contrôlés dès que le simulateur privé est prêt, avant le build. `phase-diagnostics.txt` conserve les traces du récepteur et des phases indépendamment du plafond du transcript des commandes. Après un échec d’observation, le pilote collecte le journal Apple du PID et peut joindre la carte Hermes sans contenu source pour symboliser la pile. Le profil synthétique garde 20 minutes de travail et une borne de job de 25 minutes pour tenter la collecte et le nettoyage. Le pilote commun construit le rapport normal et le rapport de secours à partir de la même liste d’étapes. Quand une étape commune échoue avant le build, les observations natives restent `NOT_RUN` et le verdict d’orchestration est renseigné séparément. Le report accepté en J2 regroupe HIBP, SQLCipher, le journal V1, Keychain et le contrôle de dérivation du credential V1 dans une campagne native pertinente. [Reports de J1](j1-foundations.md#consolidation-finale-et-reports) · [Matrice J2-D.1](j2-crypto-foundations.md#j2-d1--préparation-commune-des-qualifications-natives) XCTest et les observations natives Argon2id approfondies relèvent des campagnes historiques. [Workflow inerte sur main](https://github.com/ntapiaDev/bunny-talks/blob/main/.github/workflows/ios-standard-runtime.yml) · [Workflow de qualification](https://github.com/ntapiaDev/bunny-talks/blob/feature/crypto/.github/workflows/ios-standard-runtime.yml)

#### Exécuter le même runtime sur Codemagic

Le pilote Python est commun à GitHub Actions et Codemagic. Il vérifie le dépôt et les métadonnées du fournisseur, puis rapproche le SHA approuvé, le SHA annoncé et le HEAD du checkout. Une liste d’environnement réduite est transmise aux sous-processus. Elle fixe les réglages Expo et Corepack, écarte les variables spécifiques du fournisseur et refuse les surcharges incompatibles. Le pilote garde le prebuild Expo, l’installation pnpm avec lockfile gelé, CocoaPods, les commandes Xcode, les profils, les inspections, les oracles, le diagnostic et le nettoyage du simulateur privé. Les autres workflows Apple conservent leurs procédures.

- GitHub Actions choisit `macos-26`, sélectionne Xcode via son chemin côté image, installe Node ARM64 avec `setup-node` et provisionne Ruby 4.0.5 ARM64 avec `ruby/setup-ruby`, puis CocoaPods 1.17.0 dans ce Ruby. La déclaration manuelle inerte sur `main` est conservée. Le job ne traite que la première tentative.
- Codemagic récupère le dépôt, choisit `mac_mini_m2` et provisionne Xcode, Node et CocoaPods à partir des sélecteurs YAML. Ses deux entrées manuelles réutilisent les mêmes scripts et artefacts par ancres. Choisir le workflow fixe le profil et sa limite globale. Le pilote accepte la branche `feature/crypto` avec le déclencheur officiel `api` qui couvre l’interface et l’API de Codemagic. L’autorisation d’un seul passage reste une décision du développeur. [Métadonnées Codemagic](https://docs.codemagic.io/yaml-basic-configuration/environment-variables/) · [Sélecteurs YAML](https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started/)
- La fenêtre commune de 20 min du profil synthétique débute à l’entrée du pilote. Sur GitHub, l’ancienne garde déclenchait le décompte avant checkout et préparation de Node. Si ces étapes et le provisioning consomment deux minutes imputées au job, il reste au plus trois minutes pour le nettoyage et la publication après 20 minutes de travail. À cinq minutes de préparation, le plafond de 25 min peut interrompre le pilote avant la collecte. La file d’attente est exclue du budget du pilote. Les plafonds déclaratifs restent de 25 min pour le synthétique et 50 min pour le standard. Les tests rapprochent les sélecteurs et les plafonds des constantes communes.

Les variables de job GitHub et de build Codemagic documentées ne fournissent pas au pilote un début d’activité fiable sur la machine. Le run GitHub `48602253521` a même reçu un `started_at` sans runner attribué. Conserver les bornes et relever, au premier passage autorisé, la file, la préparation sur machine, le travail du pilote et le temps jusqu’à la publication, d’après les étapes et journaux du fournisseur. Si la marge se révèle insuffisante, proposer d’avancer l’arrêt du travail en déduisant le temps de préparation mesuré, à plafond inchangé. Le temps facturé relève du relevé du compte. [Variables GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/variables) · [Variables Codemagic](https://docs.codemagic.io/yaml-basic-configuration/environment-variables/) · [États Codemagic](https://docs.codemagic.io/yaml-running-builds/build-statuses/) · [Limite Codemagic](https://docs.codemagic.io/yaml-running-builds/timeout/)

Le rapport v2 identifie le fournisseur, le run, les révisions et le profil. Le run GitHub reste numérique et le build Codemagic est textuel. Les rapports v1 historiques restent lisibles. GitHub garde le rapport sept jours et les diagnostics d’échec un jour. Codemagic collecte les mêmes fichiers lorsqu’ils existent dans son archive d’artefacts, sans publication externe. La rétention annoncée sur un compte personnel est de 30 jours. L’export des preuves au terme d’un échec ou d’une interruption dure reste à vérifier sur la VM Codemagic. Un refus par la garde avant l’appel du pilote, une panne de checkout, une panne de provisioning en amont du script Codemagic ou une absence de runner se lisent dans le statut et les journaux du fournisseur. GitHub peut produire le rapport de secours sur un échec de provisioning de Node, Ruby ou CocoaPods après checkout vérifié. [Artefacts YAML](https://docs.codemagic.io/yaml-basic-configuration/yaml-getting-started/#artifacts) · [Rétention Codemagic](https://docs.codemagic.io/billing/pricing/#build-history-and-artifact-storage)

**Résolution native.** Le lockfile pnpm versionné est appliqué en mode gelé avant Expo. Le pilote contrôle Xcode 26.6 `17F113`, le SDK simulateur 26.5 `23F81a`, Node, Ruby 4.0.5 et CocoaPods 1.17.0 avant de créer le simulateur. Le pilote conserve uniquement la sélection `RBENV_VERSION` approuvée et rejette une valeur contradictoire. Corepack puis pnpm sont contrôlés avant l’installation des dépendances du workspace. Le runtime iOS est vérifié avant le démarrage du simulateur et OpenSSL avant de générer les certificats de la fixture HIBP. Le profil fixe les paramètres Expo et Xcode utiles à la compilation. Le pilote refuse les surcharges incompatibles et inspecte les réglages natifs effectifs. Sur le checkout vierge, Expo génère le projet et `pod install` résout les dépendances natives compatibles avec le Podfile et les podspecs. Les deux fournisseurs peuvent résoudre des versions différentes avec la même version de CocoaPods. Le pilote exige l’égalité de `Podfile.lock` et de `Pods/Manifest.lock` dès la résolution et inscrit aussitôt leur empreinte commune au rapport, même si le build échoue ensuite. L’inspection Release vérifie de nouveau ces fichiers et le pilote refuse l’installation si l’empreinte a changé. Cette vérification établit la cohérence de chaque run. La comparaison des rapports détecte une résolution différente entre deux runs et conditionne le transfert de leur preuve. Pour figer strictement une résolution entre builds, il faudrait approuver un `Podfile.lock` de référence par profil et le fournir à `pod install --deployment`. Cet arbitrage reste ouvert. [Règles de résolution CocoaPods](https://guides.cocoapods.org/using/pod-install-vs-update.html)

**Réutilisation d’une preuve.** Exiger le même arbre pertinent revu, le même profil, les mêmes lockfiles pnpm et CocoaPods, la même version CocoaPods, le même Xcode et SDK par version et build, le même build du runtime iOS et le même modèle simulé. Exiger les mêmes paramètres et inspections Release ARM64, Hermes, le même mode de signature et le passage des mêmes oracles pour les observations réutilisées. Le rapport donne les empreintes des dépendances résolues, de l’exécutable, du bundle et de la carte de liens, ainsi que l’identité des artefacts inspectés et installés dans chaque run. Une résolution native divergente, une autre macro, une autre cible, un changement d’oracle ou un résultat manquant invalide la transposition de la preuve concernée. Les différences de chemin, d’identifiant, de matériel hôte ou de macOS sont admissibles pour la preuve fonctionnelle lorsque la chaîne fixée, la résolution et les comportements observés restent équivalents. Les mesures de temps, de mémoire, la disponibilité réseau et le résultat binaire octet pour octet restent propres aux conditions du run. Une seconde compilation systématique est inutile.

**Première campagne Codemagic après revue et autorisation distincte.**

1. Dans le compte personnel Codemagic, ouvrir **Applications → Add application → GitHub**. Autoriser et installer l’application GitHub **Codemagic CI/CD** pour le seul dépôt privé `ntapiaDev/bunny-talks`. Sélectionner le dépôt et le type React Native, puis terminer l’ajout. Utiliser le compte personnel avec le quota M2 gratuit et la facturation désactivée. Garder les artefacts derrière l’accès authentifié du compte. [Connexion GitHub](https://docs.codemagic.io/getting-started/adding-apps/) · [Tarif personnel](https://docs.codemagic.io/billing/pricing/)
2. Une fois la révision autorisée publiée par le développeur sur `feature/crypto`, sélectionner cette branche dans l’onglet `codemagic.yaml` et vérifier la configuration. Contrôler le solde de minutes M2 avant la demande. L’image Xcode 26.6 annonce `17F113`, iPhone 17 et iOS 26.5. Les sélecteurs demandent Node 24.22.3 ARM64, Ruby 4.0.5 et CocoaPods 1.17.0. Le pilote contrôle les versions effectives avant le démarrage du simulateur. [Image Xcode 26.6](https://docs.codemagic.io/specs-macos/xcode-26-6/) · [Node 24.22.3](https://nodejs.org/dist/v24.22.3/)
3. Ouvrir **Start new build**, choisir `feature/crypto` et **iOS crypto-synthetic** (`ios-crypto-synthetic`), puis saisir le SHA complet dans `reviewed_sha`. Confirmer la tête et lancer une seule fois après autorisation. Relever l’identifiant du build et télécharger l’archive des preuves à la fin. Le parcours métier relève du workflow distinct `ios-initialization`. [Entrées manuelles](https://docs.codemagic.io/knowledge-codemagic/build-inputs/)

#### Requalification HIBP ciblée

Après revue et autorisation, choisir `ios-crypto-synthetic` avec `observations=hibp` et le SHA revu. Le pilote conserve le build Release ARM64/Hermes, sa provenance, la résolution CocoaPods, la signature ad hoc, l’inspection, l’installation, la CA privée et le nettoyage. Le rapport porte `observation: hibp` et laisse les autres phases synthétiques `NOT_RUN`. L’entrée `full` conserve le parcours complet. [Sélection Codemagic](../../codemagic.yaml) · [Paramètres manuels Codemagic](https://docs.codemagic.io/knowledge-codemagic/build-inputs/)

- **Démarrage de la fixture.** Le listener de contrôle ouvre après les cinq autres. Avant d’installer la CA, le pilote interroge `/runtime` sur loopback dans l’échéance de démarrage de 30 s, vérifie le PID du processus enfant encore vivant et exige un relevé vierge. Dès que ces conditions sont réunies, il installe la CA et poursuit. Le diagnostic de phase conserve le statut de sortie du processus et sa sortie disponible. Cette échéance concerne le démarrage du serveur de qualification. [Retour des campagnes Codemagic](j2-crypto-foundations.md#neuvième-passage-codemagic-et-démarrage-de-la-fixture-hibp)
- **Application.** Une validation par saisie synthétique, une opération et un résultat terminal. Exercer le fournisseur réel et les décisions liées à la saisie. Vérifier les 128 Kio exacts avec longueur déclarée et avec des blocs `chunked`. Exiger le refus à 128 Kio + 1 avant admission pour `oversize-length`, et en flux pour `oversize` et `oversize-streamed`. Pour `cut-chunked`, le récepteur atteste la coupure du corps fragmenté. L’oracle accepte un refus natif de transfert ou le succès HTTP 200 d’un octet prévu par la fixture, avec `unavailable` et une approbation possible uniquement après confirmation explicite.
- **Récepteur indépendant.** Vérifier TLS, l’origine, le chemin, le préfixe, les en-têtes neutres et l’absence de trafic vers la destination de redirection. Le simulateur relève le début de la validation, l’annulation ou la remise du résultat de transport avec `Date.now()`. La borne de comparaison est le premier instant entre ce dernier repère et les 2 s comptées depuis le début de la validation. Le récepteur du même hôte date l’entrée dans le gestionnaire HTTP avec `Date.now()`. Une réception hors fenêtre vaut `FAIL`. À la même milliseconde que sa fin, l’ordre reste `INCONCLUSIVE`. Les durées applicatives sont mesurées séparément sur une horloge monotone. Relever les fermetures à l’échéance et à l’annulation, la première coupure sur connexion réutilisée et les réceptions suivantes. Une réutilisation sans témoin vaut `INCONCLUSIVE`.
- **Fin du relevé et diagnostics.** Le pilote attend 600 ms après la collecte du résultat applicatif, avec le processus encore lancé sur le trajet nominal, puis demande le relevé. `snapshotRequestedAtMs` date cette demande côté hôte. Le champ historique `emissions` compte les requêtes HTTP reçues par la fixture. La comparaison dépend de la cohérence des horloges murales de l’hôte et du simulateur. Elle établit des réceptions observées dans cet intervalle. L’instant d’émission dans URLSession et le trafic après le relevé restent hors mesure. Dans l’archive Codemagic, `phase-diagnostics.txt` conserve le détail natif de `oversize` et le relevé filtré du récepteur, y compris si la campagne réussit.
- **Périmètre.** Les preuves portent sur la Release et le simulateur attestés ainsi que sur les fenêtres observées. Les compteurs de transactions URLSession et les réceptions HTTP du banc restent des observations distinctes. La qualification HTTPS métier iOS et le reçu après réponse perdue conservent leurs propres critères. [Contrat HIBP](../security/authentication-j1.md#5-hibp-côté-client-officiel) · [Preuves déjà acquises](j2-crypto-foundations.md#deuxième-passage-codemagic-et-anomalies-hibp)

### Préparer la fixture et requalifier Android

Les règles de compilation locale et de préparation WSL sont dans le [guide de développement](local-development.md#construire-un-apk-android). Pour le contrôle ciblé de la reprise native, appliquer aussi les [paramètres D5](android-https-idle-qualification.md#qualifier-la-candidate-sur-lavd-existant).

Utiliser un checkout de qualification, un émulateur dédié, les mêmes ports et un état de fixture neuf par campagne. Le nom d’application du build est `fr.bunnytalks.mobile.httpsqualification`, distinct du diagnostic crypto. Le port 29443 doit être accessible depuis l’émulateur sous `10.0.2.2`, avec les destinations de test sur 29444 à 29447. Garder le contrôle 29448 en boucle locale. Reporter la vérification si l’environnement ne permet pas d’établir ce trajet sans exposer les services de test.

```sh
cd apps/mobile
export BUNNY_HTTPS_WORK="$(mktemp -d /tmp/bunny-https-android.XXXXXXXX)"
bash qualification/https/certificates.sh "$BUNNY_HTTPS_WORK/certs"
mkdir -p "$BUNNY_HTTPS_WORK/resources/raw"
cp "$BUNNY_HTTPS_WORK/certs/ca.pem" \
  "$BUNNY_HTTPS_WORK/resources/raw/bunny_https_qualification_ca.pem"
BUNNY_HTTPS_STANDARD_JSON=1 FIXTURE_PORT=29443 FIXTURE_HOST=127.0.0.1 \
  node qualification/https/server.ts "$BUNNY_HTTPS_WORK/certs"
```

Dans un autre terminal, reprendre la valeur de `BUNNY_HTTPS_WORK`. Si le checkout dédié n’a pas de projet Android généré, le préparer avec `EXPO_NO_GIT_STATUS=1 pnpm exec expo prebuild --platform android --no-install` depuis `apps/mobile`. Construire la variante debug à entrée de qualification explicite.

```sh
cd apps/mobile/android
EXPO_PUBLIC_BUNNY_HTTPS_QUALIFICATION=1 BUNNY_HTTPS_STANDARD_JSON=1 \
  ./gradlew --max-workers="${BUNNY_ANDROID_WORKERS:-2}" \
  -I ../qualification/android/https-qualification.init.gradle \
  -PbunnyHttpsQualificationResources="$BUNNY_HTTPS_WORK/resources" :app:assembleDebug
```

Inspecter l’APK avant installation. Avec `BUNNY_AAPT` pointant vers `aapt` dans le SDK Android :

```sh
bunny_fixture_apk=app/build/outputs/apk/debug/app-debug.apk
"$BUNNY_AAPT" dump badging "$bunny_fixture_apk" | rg '^package:'
"$BUNNY_AAPT" dump xmltree "$bunny_fixture_apk" AndroidManifest.xml
"$BUNNY_AAPT" dump resources "$bunny_fixture_apk" | rg 'bunny_https_qualification'
unzip -Z1 "$bunny_fixture_apk" | rg '^assets/index.android.bundle$'
```

Confirmer l’identifiant dédié, la ressource XML debug, la CA publique injectée et le bundle embarqué. L’exception HTTP de la fixture est limitée à `10.0.2.2` pour observer la destination d’une redirection. Contrôler séparément que l’artefact standard produit sans l’init Gradle exclut les réglages et ressources de fixture. Sélectionner l’émulateur jetable dans `BUNNY_ANDROID_SERIAL`, vérifier son identité et l’absence de données à préserver pour le paquet dédié. Le protocole conserve les logs globaux, les données d’Expo, les stores et les APK standard.

```sh
bunny_fixture_id=fr.bunnytalks.mobile.httpsqualification
adb -s "$BUNNY_ANDROID_SERIAL" install "$bunny_fixture_apk"
bunny_installed_apk="$(adb -s "$BUNNY_ANDROID_SERIAL" shell pm path "$bunny_fixture_id" \
  | tr -d '\r' | sed -n 's/^package://p')"
adb -s "$BUNNY_ANDROID_SERIAL" pull "$bunny_installed_apk" "$BUNNY_HTTPS_WORK/installed.apk"
cmp "$bunny_fixture_apk" "$BUNNY_HTTPS_WORK/installed.apk"
adb -s "$BUNNY_ANDROID_SERIAL" shell am start -n \
  "$bunny_fixture_id/fr.bunnytalks.mobile.MainActivity"
```

Sous WSL2 avec un émulateur Windows, utiliser l’ADB du SDK Windows et vérifier que sa boucle locale atteint la fixture WSL2. Au premier lancement, si Expo affiche son lanceur, faire défiler l’onglet d’accueil jusqu’à **Load embedded bundle** et sélectionner ce bouton. La campagne utilise le bundle de l’APK sans serveur Metro. Relever le PID de cette application avec `adb -s "$BUNNY_ANDROID_SERIAL" shell pidof fr.bunnytalks.mobile.httpsqualification`. Après le marqueur `DONE`, enregistrer uniquement les marqueurs assainis du PID vérifié, puis le snapshot de la fixture. Depuis `apps/mobile`, avec ce PID dans `BUNNY_ANDROID_PID` :

```sh
adb -s "$BUNNY_ANDROID_SERIAL" logcat -d --pid="$BUNNY_ANDROID_PID" \
  | rg -F '[BunnyHttpsStandardJson] ' > "$BUNNY_HTTPS_WORK/android.log"
curl --fail --silent --show-error http://127.0.0.1:29448/runtime \
  > "$BUNNY_HTTPS_WORK/runtime.json"
node qualification/https/verify-standard-json.ts android "$BUNNY_HTTPS_WORK/android.log" \
  "$BUNNY_HTTPS_WORK/runtime.json" > "$BUNNY_HTTPS_WORK/report.json"
```

Les clés de la fixture et les traces de travail restent locales. Pour répéter l’essai, arrêter la fixture, puis arrêter uniquement le processus du paquet de qualification avec `adb -s "$BUNNY_ANDROID_SERIAL" shell am force-stop fr.bunnytalks.mobile.httpsqualification`. Démarrer une nouvelle fixture, relancer l’activité dédiée et relever le nouveau PID.

### Oracles et tests locaux

`verify-standard-json.ts ios <log-marqueurs> <snapshot-runtime>` rejoue l’oracle de la candidate avec la même structure. Le laboratoire lance `node qualification/https/verify-ios-standard-https-lab.ts fixture <phase> <certificats>` puis `node qualification/https/verify-ios-standard-https-lab.ts verify <phase> <log-marqueurs> <snapshot-runtime>`. Les phases sont `before-trust`, `wrong-name`, `refusals`, `nominal` et `loss`. Les runners Apple gèrent les changements de confiance et distinguent les rapports partiels.

```sh
for suite in apps/mobile/tests/qualification/tooling/*.test.py; do python3 -IB "$suite" || exit; done
EXPO_NO_GIT_STATUS=1 pnpm --filter @bunny-talks/mobile test
(cd apps/mobile/android && ./gradlew --offline --no-daemon :application-https:testDebugUnitTest)
```

### Contrôler les ressources Android sans build

Le contrôle Groovy exécute les callbacks des scripts `init.gradle` sur des doubles du DSL. Il vérifie la séparation des ressources et points d’entrée de qualification. Il ne lit aucun binaire et ne vérifie pas les certificats. Utiliser le répertoire `lib` d’une distribution Gradle installée. Le contrôle 6A a utilisé Gradle 9.3.1 avec Groovy 4.0.29 et Java 17.

Depuis la racine, lancer chaque profil dans un environnement sans variables de qualification héritées. Donner à `GRADLE_LIB` le chemin absolu vers `lib` et à `generated` celui du répertoire temporaire préparé pour le profil. Passer les affectations indiquées après `env -i PATH="$PATH"` et avant `java`.

```sh
env -i PATH="$PATH" java -cp "$GRADLE_LIB/*" groovy.ui.GroovyMain \
  apps/mobile/tests/qualification/tooling/verify-android-qualification-resources.groovy \
  "$PWD/apps/mobile" "$profile" "$generated"
```

| Profil           | Affectations à ajouter                                                                                 | Contenu du répertoire temporaire                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `standard`       | Aucune                                                                                                 | Vide                                                                                                                                                                                           |
| `historical`     | `EXPO_PUBLIC_BUNNY_HTTPS_QUALIFICATION=1`, `BUNNY_HTTPS_STANDARD_JSON=1`                               | `raw/bunny_https_qualification_ca.pem` factice                                                                                                                                                 |
| `synthetic`      | `BUNNY_CRYPTO_QUALIFICATION=synthetic`, `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=synthetic`             | Vide                                                                                                                                                                                           |
| `initialization` | `BUNNY_CRYPTO_QUALIFICATION=initialization`, `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION=initialization`   | Vide                                                                                                                                                                                           |
| `https`          | Variables d’`initialization` et `EXPO_PUBLIC_BUNNY_INITIALIZATION_HTTPS_ORIGIN=https://10.0.2.2:30443` | `raw/bunny_initialization_qualification_ca.pem` factice et copie du XML `qualification/android/initialization-https/res/xml/bunny_initialization_qualification_network_security.xml` du mobile |

Les fichiers PEM factices contiennent seulement du texte non vide. Préparer des répertoires distincts pour les deux profils HTTPS. Dans le profil `https`, donner la valeur `synthetic` à la seule variable `EXPO_PUBLIC_BUNNY_CRYPTO_QUALIFICATION` pour vérifier que le script refuse spécifiquement l’incohérence de profil.

### Récupérer et interpréter les rapports

Dans la page du run Actions, télécharger le rapport de preuve `ios-https-urlsession-<run>-<tentative>`, `ios-standard-runtime-c1-<run>-<tentative>`, `ios-crypto-synthetic-j2-<run>-<tentative>`, `ios-crypto-synthetic-functional-j1e-<run>-<tentative>` ou `ios-standard-https-lab-<run>-<tentative>`. Pour le télécharger en CLI, utiliser `gh run download <run> -n <nom-artefact> -D <répertoire-temporaire>`. Comparer la révision, le profil, la complétude et les étapes à la mission, puis lire `report.json`. `PASS` concerne le périmètre déclaré. `FAIL` signale une contradiction ou un critère non satisfait. `NOT_RUN` signale un essai non exécuté ou une preuve indisponible ou insuffisante. Une collecte incomplète ne valide jamais un résultat. Le laboratoire peut passer ses 16 observations HTTPS tout en restant globalement `NOT_RUN` lorsque la comparaison SwiftDriver n’est pas disponible.

En cas d’échec, l’artefact de diagnostics distinct est conservé un jour. Il reçoit les sorties techniques des commandes autorisées, dont le journal Xcode avant nettoyage, dans la limite de 512 Kio par source et de 4 Mio pour `diagnostics.txt`. Le profil synthétique garde aussi les résultats Xcode disponibles, le rapport d’inspection et les journaux de ses phases. Les commandes techniques des campagnes HTTPS reçoivent leur environnement dédié, y compris pendant l’inspection du laboratoire. Le jeton GitHub sert uniquement à télécharger l’archive source et les sorties de cette récupération restent hors de l’artefact.

## Limites et conservation

Pour une nouvelle campagne, conserver la recette et les résultats assainis nécessaires à la reproduction. La [procédure de reproductibilité](local-development.md#reproduire-une-preuve) couvre la durée de conservation des artefacts générés.

J2-D.3.2 qualifie le trajet métier Initialization sur simulateur, avec le périmètre d’ouverture défini par PV-02. La comparaison exhaustive SwiftDriver, iOS 16.4, l’appareil physique, le trajet TLS déployé, le confinement complet, la mémoire, les performances et l’énergie restent hors preuve. [Qualification Initialization](ios-initialization-https-preparation.md#cinquième-passage-codemagic) · [PV-02](technical-watchpoints.md#pv-02--verrou-métier-ios)

Le lot 0 est accepté. Le bundle `bunny-talks-https-history.bundle` et trois ZIP historiques restent dans `~/.local/share/bunny-talks/archives/https/`. Les trois rapports Apple sont conservés dans le dépôt. Le développeur a confirmé la sauvegarde indépendante hors WSL. Le bundle restauré couvre 32 révisions sur 32. Vingt-cinq des 30 révisions historiques ne sont pas ancêtres de la révision terminale du laboratoire. Les révisions, runs, empreintes et procédures de restauration figurent dans l’[index de conservation](https-archive-index.md).

Pour retrouver une source historique, utiliser une copie de travail isolée restaurée depuis le bundle et vérifier le SHA complet de la révision visée. La procédure de restauration et l’intégrité du bundle ont été confirmées par le développeur; elles n’ont pas été rejouées pendant le nettoyage. Les rapports de qualification essentiels restent dans le dépôt; les prototypes, recettes détaillées et historiques de travail résident dans les révisions protégées.

## Mémoire Android et transport historique

L’expérience 4.5B2B a observé une récupération partielle sous charge sur émulateur Android 17. La série d’attente a enregistré une baisse de 10 680 Kio du Native Heap entre deux relevés. Une trace indépendante sur le chemin gzip a attribué une copie de réponse décodée au stockage natif d’un ArrayBuffer Hermes, après transfert Kotlin/Expo/JNI. Sur les deux blocs suivis, quatre puis deux allocations de 786 443 octets ont été libérées. Les racines JS et la GC n’étaient pas observées. Les campagnes laissent ouvertes la rétention et la récupération tardive, sans démontrer une fuite imputable au transport ni un plafond RSS. Les captures brutes restent dans leur emplacement historique privé. Le protocole de mesure distinguait charge, échauffement, repos de 120 secondes, PID et état de fermeture.

Les expérimentations libcurl et les tests du prototype Android restent restaurables via l’index. URLSession et OkHttp constituent les transports maintenus. Une future mesure utile sur la version retenue doit distinguer accessibilité JS, mémoire réservée et RSS après collecte, puis observer une charge prolongée. Les profils et limites du prototype gzip ne s’appliquent pas au contrat JSON à longueur connue.
