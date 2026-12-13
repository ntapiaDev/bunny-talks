# J1-B — CI, qualité et observabilité

**J1-B est définitivement accepté après revue indépendante favorable de `7991741`.** Cette acceptation clôture le premier ensemble J1-A/B sous le message `feat(dev): establish security contracts, CI and observability`. Les revues du socle sur `9d7366d` et de l’intégration quotidienne sur `0ea127d` conservent leurs périmètres respectifs. À la clôture de J1-B, l’ouverture de J1-C attendait l’autorisation explicite du développeur. [Critères de J1-B](milestone-history.md#j1--authentification-et-disponibilité) · [Qualification finale](#qualification-finale)

## CI et qualité

| Contrôle               | Déclenchement                                                                    | Exécution                                                                                                                                                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quality                | Toute PR vers `main` et lancement manuel                                         | Runner Ubuntu, versions Node et pnpm déclarées par le workflow et le manifest, installation gelée et `pnpm check all`. La recette inclut la validation Compose, les suites Python d’outillage et les vecteurs cryptographiques indépendants. |
| PostgreSQL integration | PR vers `main` touchant les chemins déclarés par le workflow et lancement manuel | `pnpm check postgres` sur PostgreSQL 18.7 au digest épinglé, avec migrations, rôles séparés et deux suites. Projet, réseau et volume jetables, port loopback dynamique et vérification de leur propriété par le pilote.                      |
| iOS spécialisé         | Lancement manuel avec révision approuvée                                         | Campagnes sur macOS avec verdict d’orchestration séparé de la preuve. Les scénarios absents valent `NOT_RUN`. Une invocation interrompue sans rapport vaut `INCONCLUSIVE`.                                                                   |

Les deux workflows Linux utilisent `contents: read`, un checkout sans conservation d’identifiants, des actions épinglées au SHA et le cache pnpm de setup-node. Ils annulent les anciens jobs pour la même référence et ont chacun un plafond de 18 min. Quality couvre aussi les PR documentaires. Une protection de branche qui rendrait le statut PostgreSQL filtré obligatoire pourrait laisser une PR hors périmètre en `Pending`. [Quality](../../.github/workflows/quality.yml) · [Intégration PostgreSQL](../../.github/workflows/postgres.yml) · [Contrôles obligatoires](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#handling-skipped-but-required-checks)

Les deux définitions Linux conservent `workflow_dispatch`. Pour rétablir leur lancement manuel, le développeur doit publier les deux fichiers existants sur `main`, branche par défaut, lors d’une publication autorisée. Une clôture exigeant les deux preuves lance les suites complètes sur la référence revue et vérifie le SHA du run. [Lancement manuel GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

Les preuves Kotlin/JUnit avec Gradle, PowerShell/Windows, exports Metro, builds natifs, simulateurs et appareils restent sur leurs recettes dédiées. Les suites Python exécutent notamment les doubles de toolchain Apple et le repli autonome sans checkout. Les vérificateurs Python mettent à l’épreuve les mêmes formats que les packages TypeScript avec des implémentations indépendantes. [Périmètres spécialisés](../audits/README.md#revues-archivées)

Le lint typé couvre tout le code API et les domaines `auth` et `vault` du mobile. Les règles contrôlent les promesses abandonnées, les callbacks asynchrones employés dans un contrat synchrone et l’exhaustivité des unions dans les `switch`. Les trois violations introduites ensemble sur une source temporaire du projet API ont produit les trois erreurs attendues. Aucune anomalie de ces familles n’a été relevée sur les sources existantes. Un passage ESLint sans cache sur le même arbre, avec et sans le bloc typé, a pris 12,18 s et 7,56 s respectivement sous WSL. Le surcoût observé est de 4,62 s. [Configuration ESLint](../../eslint.config.mjs)

Coût hors allocation selon GitHub au 5 décembre. Linux standard x64 à 0,006 USD/min et macOS standard à 0,062 USD/min. À titre d’ordre de grandeur, 6 min de Quality et 5 min de PostgreSQL coûtent 0,066 USD par révision exécutant les deux. Les deux plafonds représentent 0,216 USD par exécution. Une campagne macOS de 50 min représente 3,10 USD et une campagne de 100 min représente 6,20 USD. Les durées observées à froid figurent dans les résultats hébergés. La consommation facturée au compte privé reste à vérifier. [Preuves hébergées](#preuves-hébergées-sur-7991741) · [Tarifs et arrondis GitHub](https://docs.github.com/en/billing/reference/actions-runner-pricing) · [Allocation selon le compte](https://docs.github.com/en/actions/concepts/billing-and-usage)

La stratégie transitoire utilise `feature/crypto` pour J1 et J2 et conserve `main` comme référence stable. L’intégration des fondations dans `main` sera examinée après qualification. Des branches fonctionnelles courtes sont prévues ensuite. Le développeur conserve la gestion Git et la configuration GitHub. Le premier ensemble J1-A/B a fourni la preuve hébergée avant J1-C. [Preuves hébergées](#preuves-hébergées-sur-7991741)

Les procédures Apple communes et les conditions de réutilisation des preuves sont maintenues dans le guide de qualification iOS. Le pilotage indique l’état des workflows Linux et l’historique conserve les preuves hébergées de J2 bis. [Procédures Apple](native-https-foundation.md#exécuter-le-même-runtime-sur-codemagic) · [Pilotage](current-milestone.md) · [Preuves E1](milestone-history.md#e1--qualification-linux-hébergée)

## Diagnostic de l’API

Le point d’entrée active une sortie JSON Node de `TRACE` à `FATAL` via `API_LOG_LEVEL`. Par défaut, `INFO` journalise les événements d’exploitation et les fins de requêtes hors liveness. `DEBUG` inclut les sondes simples et `TRACE` inclut le début des requêtes. Les événements structurés utilisent une famille d’URL prédéfinie, un UUID du serveur, un état, le statut HTTP et une durée entière. L’UUID peut servir à rechercher une requête dans Loki. Le nombre de séries HTTP est borné par six familles, quatre résultats et dix seuils finis de latence.

Le filtre HTTP connaît la réponse publique et l’issue inconnue. Les adaptateurs PostgreSQL connaissent les catégories de connexion, délai et contention et ne projettent que des codes autorisés. L’orchestration de l’inscription distingue la vérification SMTP indisponible et la soumission incertaine derrière un 202. Les limites et le fournisseur KDF signalent leurs refus et indisponibilités là où ils sont observables. Les événements sortent des frontières qui possèdent ces informations. Les transactions, réponses, quotas et reçus conservent leur sémantique. Les journaux constituent des diagnostics techniques. Les reçus et les états métier restent les sources des faits durables. [HTTP et métriques](../../apps/api/src/shared/observability/http-diagnostics.ts) · [Projection et débit des diagnostics](../../apps/api/src/shared/observability/diagnostics.ts) · [Distinction audit et diagnostic](../security/threat-model.md#10-journalisation-et-audit)

Les écritures asynchrones ont un seuil de 16 Kio. Le limiteur autorise jusqu’à 100 événements par fenêtre d’une seconde, dont une réserve de 20 pour les avertissements ou niveaux supérieurs. Un flux engorgé fait compter les abandons côté Node. Le processus de l’API conserve uniquement des compteurs bornés. Le port `API_METRICS_PORT` reste facultatif et écoute exclusivement sur 127.0.0.1.

## Supervision quotidienne

L’observabilité est démarrée explicitement pour le profil standard. Le flux de l’API est activé avec `pnpm dev:api --observe`. Le profil qualification garde sa base, ses écouteurs et sa chaîne HTTPS. [Guide local](local-development.md#supervision-du-profil-standard) · [Compose](../../observability/compose.yaml)

L’API standard publie les événements JSON dans deux fichiers bornés à 2 Mio chacun et écrit un fichier Prometheus atomique toutes les 15 s. Le répertoire est privé, sur le volume borné et monté en lecture seule par Alloy. Le transfert s’appuie sur les collecteurs fichier et textfile d’Alloy. Le trajet `host.docker.internal` a été refusé sur l’écouteur WSL loopback en essai. La collecte par fichiers conserve les adresses de l’API et le chemin HTTPS de qualification. En cas de pression, les écritures peuvent être perdues et le fichier de métriques devient périmé. Le compteur d’abandons et l’alerte sur la fraîcheur rendent visibles ces écarts. Le fichier transmis contient déjà une projection fermée à la source. Alloy filtre les lignes invalides, conserve l’horodatage et borne les labels à leurs valeurs prévues. [Projection de l’API](../../apps/api/src/shared/observability/diagnostics.ts) · [Fichiers locaux](../../apps/api/src/shared/observability/local-telemetry.ts) · [Collecte Alloy](../../observability/config.alloy)

Seul Alloy rejoint le réseau du PostgreSQL standard. Le rôle `bunny_observer` ouvre deux connexions au plus dans la base administrative `postgres`. Sa seule autorisation applicative est d’exécuter une fonction sans paramètre qui renvoie les connexions, verrous, compteurs et octets de la base de développement. Les ACL effectives, y compris les droits de `PUBLIC`, contrôlent l’accès aux deux bases applicatives et aux objets persistants protégés de `postgres`. Le réglage de lecture seule par défaut peut être désactivé par le rôle. L’initialisation vérifie les ACL avant de valider la création du rôle et de la fonction. Chaque conteneur reçoit uniquement ses propres fichiers et secrets. [Fonction d’agrégation](../../observability/postgres-observer.sql) · [Initialisation gardée](../../apps/api/scripts/provision-observer.mjs)

| Composant   | Version et licence | Usage local                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grafana OSS | 13.3.2, AGPL-3.0   | Quatre tableaux dans le dossier Bunny Talks, Explore et deux sources provisionnées. Les avis Grafana du 24 novembre incluent des correctifs dans cette version. [Version](https://github.com/grafana/grafana/releases/tag/v13.3.2) · [Avis](https://grafana.com/security/security-advisories/cve-2026-107561/)                   |
| Loki        | 3.7.11, AGPL-3.0   | Index TSDB/v13, stockage local persistant et compaction. [Version](https://github.com/grafana/loki/releases/tag/v3.7.11) · [Licence](https://grafana.com/docs/loki/latest/community/faqs/)                                                                                                                                       |
| Prometheus  | 3.13.6, Apache-2.0 | Le tag corrigé était absent des registres consultés. L’image locale emploie les deux binaires amont amd64 vérifiés par SHA-256, sur la base de l’image officielle 3.13.5 épinglée. [Version et correctifs](https://github.com/prometheus/prometheus/releases/tag/v3.13.6) · [Recette](../../observability/prometheus.Dockerfile) |
| Alloy       | 1.22.0, Apache-2.0 | Filtre les journaux JSON/API et expose les collecteurs intégrés Unix et PostgreSQL. [Version](https://github.com/grafana/alloy/releases/tag/v1.22.0) · [Licence](https://github.com/grafana/alloy/blob/v1.22.0/LICENSE)                                                                                                          |

| Tableau        | Signaux                                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Infrastructure | CPU et mémoire visibles de la VM Linux, espace overlay du collecteur, trafic de son interface, disponibilité, CPU/RSS des services |
| API            | Débit HTTP, latences p50/p95, erreurs et interruptions, RSS, tas et boucle Node, abandons observables                              |
| PostgreSQL     | Connexions, commits, rollbacks, verrous en attente, tuples lus et modifiés, taille de la base                                      |
| Logs           | Période, service, niveau, événement et UUID de corrélation. Explore permet d’interroger les mêmes sources.                         |

### Démarrer et vérifier

Préparer le [montage persistant sous WSL](#préparer-le-montage-persistant-sous-wsl) et obtenir l’autorisation explicite de provisionner le PostgreSQL standard. La commande d’observabilité vérifie un montage dédié de 4 Gio au maximum et au moins 64 Mio libres. Le montage borne aussi le WAL, les index, SQLite et les écritures intermédiaires. Lors de l’essai Docker Desktop, `storage-opt` a laissé écrire 96 Mio dans un conteneur déclaré à 64 Mio. [Limites documentées du pilote Docker](https://docs.docker.com/reference/cli/dockerd)

```bash
pnpm dev:observe setup
```

Cette initialisation crée les deux fichiers privés dans `~/.config/bunny-talks/observability`, provisionne le rôle et la fonction après identification du PostgreSQL standard, puis prépare les images. Démarrer ensuite les conteneurs avec `pnpm dev:observe up`, consulter leurs états avec `pnpm dev:observe ps`, puis les arrêter avec `pnpm dev:observe stop`. L’API se lance dans son propre terminal.

Si Docker Desktop refuse un ancien chemin de montage WSL alors que le chemin source existe sur le montage dédié, identifier le conteneur concerné. Sur décision du développeur, recréer ce seul conteneur avec les mêmes montages persistants. Lors du contrôle final WSL, cette opération a rétabli Alloy avec ses données existantes.

Ouvrir <http://127.0.0.1:13001> et se connecter sous `admin` avec le mot de passe du fichier local `grafana-password` en mode 0600. Dans le dossier **Bunny Talks**, ouvrir **Infrastructure**, **API**, **PostgreSQL** ou **Logs**. Utiliser le mobile comme d’habitude et choisir les 15 dernières minutes pour suivre l’activité. Deux collectes peuvent être nécessaires avant l’affichage des taux. Dans Explore, `ALERTS` affiche les alertes Prometheus en attente ou actives. Enregistrer un tableau personnalisé comme copie pour le conserver dans le stockage de Grafana.

Loki et Prometheus disposent d’une rétention de 24 h. Prometheus limite ses blocs à 96 Mio, séparément de la borne du système de fichiers. Les fichiers de collecte de l’API, les données de Grafana, Loki et Prometheus et les positions de lecture d’Alloy partagent cette borne physique. Une installation dotée d’un chemin de stockage différent isole ses fichiers par racine de dépôt. [Stockage et limites](../../observability/compose.yaml) · [Alertes locales](../../observability/alerts.yaml)

La rétention reste à 24 h pour les logs et métriques. Sept jours sous 4 Gio laissent au maximum 585 Mio par jour à l’ensemble du stockage, avant l’espace occupé par Grafana, les WAL, les index et la marge de fonctionnement. Les mesures courtes n’établissent pas que Loki puisse tenir ce budget en usage soutenu. La limite de 96 Mio peut aussi écourter la fenêtre réelle des métriques. Un premier relevé en usage quotidien est nécessaire avant de proposer sept jours comme option.

### Préparer le montage persistant sous WSL

La distribution `Ubuntu` sous WSL2 démarre avec systemd. Son disque Linux est en ext4, les périphériques loop sont disponibles et son `/etc/fstab` ne contient aucune entrée de montage lors du relevé. WSL lit normalement ce fichier au démarrage. Une image ext4 de taille fixe sur le disque Linux permet un montage automatique sans ajouter de service. Les opérations avec `sudo` créent une nouvelle image et un montage, puis changent les droits du seul répertoire racine de cette image. Elles nécessitent l’accord du développeur. [Configuration WSL et `mountFsTab`](https://learn.microsoft.com/fr-fr/windows/wsl/wsl-config)

Vérifier avec `df -h /var/lib "$HOME"` la disponibilité de 4 Gio et d’une marge pour WSL, ainsi que l’espace disponible sur le disque Windows qui héberge son VHD. Les commandes suivantes s’arrêtent si le chemin cible ou le répertoire de l’image existe déjà. En cas d’interruption, inventorier ce qui a été créé avant toute reprise.

```bash
(
  set -eu
  target="$HOME/.local/state/bunny-talks/observability"
  backing=/var/lib/bunny-talks-observability
  test ! -e "$target" && test ! -L "$target" || exit 1
  test ! -e "$backing" && test ! -L "$backing" || exit 1
  if findmnt --fstab --mountpoint "$target" >/dev/null; then exit 1; fi
  mkdir -p -- "$(dirname "$target")"
  mkdir -m 0700 -- "$target"
  sudo mkdir -m 0700 -- "$backing"
  sudo sh -ec 'set -C; umask 077; : > "$1"; fallocate -l 4GiB "$1";
    mkfs.ext4 -E nodiscard -L bunny-obs -m 1 "$1"' sh "$backing/storage.ext4"
)
```

Ajouter cette seule entrée avec `sudoedit /etc/fstab`. Adapter le chemin absolu du domicile si nécessaire.

```fstab
/var/lib/bunny-talks-observability/storage.ext4 /home/nicolas/.local/state/bunny-talks/observability ext4 loop,nofail,nodev,nosuid,noexec 0 0
```

Vérifier avec `sudo findmnt --verify` puis effectuer le premier montage et rendre le volume accessible sous le compte de développement. Le contrôle de configuration peut signaler que la source est un fichier régulier, ce qui est attendu pour `loop`.

```bash
(
  set -eu
  target="$HOME/.local/state/bunny-talks/observability"
  sudo systemctl daemon-reload
  sudo mount -- "$target"
  device=$(findmnt -rn -t ext4 -o SOURCE --mountpoint "$target")
  test "$(sudo losetup -n -O BACK-FILE "$device")" = /var/lib/bunny-talks-observability/storage.ext4
  sudo chown "$(id -u):$(id -g)" "$target"
  sudo chmod 0700 "$target"
  df -h "$target"
)
```

Pour qualifier la remontée automatique, arrêter l’API dans son terminal et les conteneurs avec `pnpm dev:observe stop`, puis terminer la distribution concernée depuis PowerShell avec `wsl --terminate Ubuntu` après accord du développeur. Au retour dans WSL, `findmnt --mountpoint "$HOME/.local/state/bunny-talks/observability"` doit indiquer le volume ext4 avant `pnpm dev:observe up`. Vérifier ensuite une copie personnalisée de tableau et un journal de moins de 24 h enregistré avant l’arrêt.

### Veille des dépendances

Reprendre la veille hebdomadaire OpenE2EE. Relever les avis avec `pnpm audit`, les versions directes avec `pnpm -r outdated` et un chemin transitif avec `pnpm why -r <package>`. Pour les modules natifs et crypto, examiner séparément manifests et provenance. Pour Docker et GitHub Actions, examiner digest ou SHA, licence et avis amont. [Audit pnpm](https://pnpm.io/cli/audit) · [Veille OpenE2EE](j2-crypto-foundations.md#critères-dacceptation-de-j2-b-et-preuves)

| Avis initiaux                                                            | Chemins et décision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trois avis `cross-spawn`, dont GHSA-ghv9-86vm-4v8m critique              | Le verrou résolvait 7.0.6. Ces avis concernent Windows, notamment l’appel de fichiers batch. Les chemins identifiés sont des dépendances d’outillage dont ESLint. Le verrou compatible 7.1.2 couvre aussi les deux avis élevés. [Avis critique](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Avis élevés](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) · [Autre avis élevé](https://github.com/advisories/GHSA-w3gc-668g-rf8f)                                                                      |
| `effect` élevé, GHSA-7589-6fvf-x4pw                                      | `prisma → @prisma/config@7.10.1 → effect@3.20.0`. L’amont fixe exactement cette dépendance. Un override limité à cet importeur fait passer à 3.22.1. Le retirer lorsqu’un CLI compatible intègre le correctif. Le moteur Prisma et les fournisseurs crypto conservent leurs versions. [Avis Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw)                                                                                                                                                             |
| `terser` modéré, `node-forge` faible et branche 11 de `minimatch` faible | `terser` est utilisé par Vite, `node-forge` par le CLI Expo, et `minimatch` 11 par Glob dans ce CLI. Les versions compatibles 5.51.4, 1.4.4 et 11.0.10 sont résolues dans le lockfile sans nouveaux overrides. [Terser](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) · [Node Forge](https://github.com/advisories/GHSA-w73w-hhm4-q25p) · [Minimatch](https://github.com/advisories/GHSA-3924-r96c-gp9w)                                                                                                      |
| Deux avis modérés `minimatch@10.2.6`                                     | Restent sur la chaîne du lint. Les correctifs publiés sont 11.0.1 puis 11.0.8. Forcer la version majeure dans les importeurs actuels changerait leurs contrats. La résolution testée avec un ESLint plus récent a aussi proposé un renouvellement de la chaîne Rolldown et de ses binaires. Garder la correction de ces deux avis pour une mise à jour isolée de l’outillage. [Premier avis](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [Second avis](https://github.com/advisories/GHSA-c859-jr93-m5j4) |

Le relevé après installation figée ne rapporte plus d’avis critique ou élevé. Deux avis modérés restent. Les alertes Dependabot peuvent centraliser les avis si le développeur le décide. Les outils de mise à jour automatique restent hors du processus de revue.

### Revue de clôture J2 bis du 13 décembre 2026

Le lock de `e4f1aeb` contient 826 couples npm nom/version, soit 747 noms. Depuis le lock accepté de J1-B (`7991741`), le seul couple ajouté est le SDK OpenE2EE 15.1.0. Les 99 avis npm de la base publique GitHub revus et modifiés du 4 au 13 décembre ont été comparés localement au verrou. Les plages concernant des paquets présents (Glob, minimatch, cross-spawn et node-forge) excluent leurs versions résolues dans ce relevé daté. Les requêtes distinctes par version ci-dessous couvrent aussi les avis antérieurs. Cette vérification ciblée porte sur les avis publiés et les paquets npm. [Flux public daté](https://api.github.com/advisories?ecosystem=npm&modified=2026-12-04..2026-12-13&per_page=100)

- **Outillage.** Les deux avis modérés historiques restent applicables à la version 10.2.6. ESLint, `@eslint/config-array`, `@typescript-eslint/typescript-estree` **et** `@expo/fingerprint@0.20.16` la résolvent. Expo 57.0.25 déclare son outil d’empreinte en dépendance ordinaire. Cet outil lit des motifs du projet avec le niveau d’optimisation par défaut, alors que le premier avis nécessite un niveau d’au moins 2. Le second concerne la transformation d’un littéral en motif par `escape()`. Aucun trajet identifié depuis une requête métier vers ces importeurs. Glob résout la branche corrigée 11.0.10. Le report reste limité à la prochaine mise à jour isolée de l’outillage. [Amplification](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [Échappement](https://github.com/advisories/GHSA-c859-jr93-m5j4)
- **CLI Prisma.** Le manifest installé de `@prisma/config@7.10.1` exige encore exactement `effect@3.20.0`. L’override limité à cet importeur résout 3.22.1, première version corrigée de l’avis élevé. Les consultations par version d’Effect, de Prisma et du client Prisma résolus n’ont retourné aucun avis npm revu. Conserver l’override jusqu’à ce qu’un CLI compatible intègre le correctif. [Avis Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- **Mobile et cryptographie.** Les consultations npm par version d’OpenE2EE 15.1.0 et d’Expo Argon2 0.1.1 n’ont retourné aucun avis revu. Les deux SHA-256 des patches locaux correspondent au lock et leurs modifications ont été retrouvées dans les modules installés par vérification inverse à blanc. Le SDK 14.4.0 garde son rôle d’écrivain de test historique. Le SHA-256 du Podfile.lock extrait du TAR E3 et les checksums des Pods Argon2Swift et ExpoArgon2 concordent avec l’inspection archivée. Les preuves natives et les restrictions de PV-01, PV-03/04 et PV-17 restent applicables. [Verrou et patches](../../pnpm-workspace.yaml) · [Registre](technical-watchpoints.md)

## Contrôle local de l’historique

Gitleaks 8.30.1, binaire Linux vérifié avec l’empreinte officielle. Lecture de `HEAD`, des 33 références locales accessibles et des reflogs, historique non superficiel et sans promisor configuré. 86 commits atteignables par les références, 401 avec les reflogs et un commit non atteignable ajouté après inventaire local. Les patches incluent l’historique complet, les commits racine et les diffs des merges par parent. La lecture limite sa couverture aux objets locaux, avec accès réseau Git et écriture d’index désactivés. Les rapports temporaires sont privés et assainis. Les références distantes absentes localement et les objets non commités restent hors couverture. [Version Gitleaks](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)

Les 231 occurrences `generic-api-key` se répartissent sur 10 emplacements historiques. Le triage attribue 187 occurrences aux vecteurs cryptographiques fixes, six à des fixtures de test et 38 à un sélecteur textuel de stockage local mobile sous deux anciens chemins. Aucun secret réel confirmé dans cette passe. Les blobs binaires et les formats que les règles Gitleaks ne détectent pas restent une limite du contrôle.

**Contrôle de clôture J2 bis.** Le 13 décembre 2026, Gitleaks 8.30.1, vérifié contre le manifeste SHA-256 de la release, a relu l’historique local complet jusqu’à `e4f1aeb`, y compris racines et diffs de fusion par parent. L’inventaire comptait 36 références, 550 commits avec les reflogs et un commit supplémentaire, soit 551 commits effectivement analysés. Les 334 occurrences de `generic-api-key` se répartissent entre 280 valeurs de vecteurs fixes, 12 fixtures de test, 40 occurrences d’un sélecteur textuel de diagnostic et deux empreintes SHA-256 d’une ressource XCTest. La passe distincte sur les documents de clôture modifiés a aussi été incluse dans le contrôle local. Aucun secret réel confirmé dans cette couverture. Les objets distants absents, les binaires et les formats échappant aux règles restent hors preuve. [Version du scanner](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)

## Qualification finale

Sur `0ea127d`, les deux runs ont échoué avant les preuves métier car les lanceurs filtrés perdaient `PNPM_HOME` après l’installation initiale. La correction a été vérifiée sur un store vide puis en CI. Les vérifications WSL, dont la remise en route de la supervision après redémarrage, figurent dans ce même fichier à la révision publiée `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`. Le lot WSL/CI a depuis remplacé les recettes d’alors. [Configuration actuelle](local-development.md#ci-et-hygiène-dune-intervention)

### Preuves hébergées sur 7991741

La revue indépendante de ChatGPT a vérifié les deux workflows et leurs journaux sur `feature/crypto`, à la révision `799174140688ba4880f56644b306e75f29ee1810`. Les deux exécutions ont démarré sans cache pnpm.

| Exécution              | Run / job                                                                                                            | Orchestration | Preuves métier | Durée observée     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------- | -------------- | ------------------ |
| Quality                | `47574398276` / [`145844310105`](https://github.com/ntapiaDev/bunny-talks/actions/runs/47574398276/job/145844310105) | `PASS`        | `PASS`         | Environ 5 min 46 s |
| PostgreSQL integration | `47574398338` / [`145844309978`](https://github.com/ntapiaDev/bunny-talks/actions/runs/47574398338/job/145844309978) | `PASS`        | `PASS`         | Environ 2 min 38 s |

Quality a validé 1 235 tests des scripts et workspaces, 2 tests de l’API ESM compilée, 79 tests Python, les quatre vérificateurs cryptographiques indépendants, le typage, le lint, le formatage, les frontières architecturales et la configuration Compose. PostgreSQL integration a validé 174 tests de persistance et 144 tests HTTP.

Le développeur accepte les limites documentées de la supervision locale, la rétention initiale de 24 h et le stockage borné à 4 Gio. Le report des deux avis modérés `minimatch` est accepté pour une mise à jour isolée de l’outillage. L’override `effect` reste temporaire, avec retrait lorsqu’une version compatible du CLI Prisma intègre le correctif. Les preuves spécialisées iOS restent dans leurs périmètres respectifs. SEC-CRYPTO-002 et SEC-CRYPTO-003 restent ouverts et bloquants avant production. Les conditions de l’ADR-003 et le verrou métier iOS restent applicables. [Veille des dépendances](#veille-des-dépendances) · [Conditions de l’ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md#conditions-pour-la-messagerie-et-les-consommateurs-concurrents)
