# Environnement local Bunny Talks

Dans un terminal Ubuntu/WSL, partir de la racine du dépôt avec Node 24, pnpm 10.34.9 et les dépendances installées. Démarrer Docker Desktop et l’émulateur depuis Windows. Préparer `apps/api/.env` pour le standard ou le fichier privé `$HOME/.config/bunny-talks/qualification/api.env` pour la qualification. La [préparation PostgreSQL](postgresql-prisma-foundation.md) et les [prérequis du profil de qualification](mobile-qualification-prerequisites.md#3c2-b--procédure-opérationnelle-conservée) décrivent la création initiale, la génération Prisma et la migration gardée. Réexécuter la génération après une modification du schéma, puis appliquer les migrations explicitement après vérification de leur destination.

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

Le démarrage compare le schéma embarqué dans le client Prisma à une copie du schéma courant mise en forme par `prisma format`. En cas d’écart, relancer explicitement `pnpm --filter @bunny-talks/api prisma:generate` avec la configuration du profil. Les profils standard et qualification partagent les mêmes sorties de compilation de l’API et de ses dépendances de workspace. L’API est compilée au premier démarrage, puis uniquement si les entrées ou sorties ont changé. Après une modification des sources API, redémarrer chaque session active concernée.

Le garde lance chaque commande ponctuelle dans son propre groupe de processus et sa propre session Linux. Même après la disparition du superviseur, il conserve le verrou jusqu’à ce que le groupe de la commande ne contienne plus de processus vivant. Une nouvelle session attend que le verrou se libère. Un descendant qui quitte ce groupe ou cette session sort du périmètre du garde. Docker reste responsable des opérations reçues par son daemon et de la gestion des conteneurs et volumes PostgreSQL.

`dev:down` et `Ctrl-C` arrêtent les services gérés par le superviseur. La boîte SMTP est vidée à l’arrêt. Les migrations, les tests, les installations et les builds mobiles sont des commandes distinctes.

Ouvrir la boîte SMTP locale dans le navigateur à l’adresse `http://127.0.0.1:8025/messages`. Le corps des e-mails de vérification est affiché en texte brut décodé. Copier la ligne du jeton telle quelle. Actualiser la page après une nouvelle demande. La boîte reste en mémoire et suit le cycle du service de qualification.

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
  node --experimental-strip-types qualification/server.ts "$BUNNY_FIXTURE_WORK/certs"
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

Gradle utilise deux workers par défaut et un daemon à usage unique si son lancement est nécessaire. Sur cet environnement WSL, privilégier `BUNNY_ANDROID_WORKERS=1 pnpm android:build initialization-https` lorsque les ressources sont contraintes. Le script annonce les étapes et affiche les sorties Expo et Gradle en direct sur la sortie d’erreur. Une copie temporaire sert aux contrôles. Il copie le workspace mobile et les dépendances dans un stage privé, désactive l’injection d’`.env`, puis inspecte le manifeste, les ressources et le ZIP APK. Pour le HTTPS, il contrôle aussi le bundle Hermes embarqué, l’export `--dev false`, la politique réseau compilée et l’identité de la CA publique incorporée. Il affiche la synthèse, les empreintes et le chemin. Seul l’APK inspecté remplace le précédent dans `$HOME/.cache/bunny-talks/android/<profil>.apk`. Les stages et journaux temporaires sont nettoyés, y compris après un échec. Les builds n’installent aucun APK et laissent le lancement des services à l’utilisateur.

Le mode natif Debug pilote notamment le débogage Android. La compilation JavaScript décide de `__DEV__`. Le profil explicite `initialization` sélectionne l’entrée `qualification/crypto/entry.tsx` via Gradle et active le parcours hôte Android avec l’origine exacte de qualification même si `__DEV__` vaut `false`. L’entrée produit est `index.ts`. Pour la qualification Android, démarrer l’APK HTTPS avec son bundle embarqué. Pour un contrôle visuel des sources, suivre l’[essai Metro du banc Initialization](mobile-qualification-prerequisites.md#essai-visuel-metro-avec-lapk-existant). Le Development Build standard utilise Metro via ADB reverse sur 8082. L’APK standard `fr.bunnytalks.mobile` et le diagnostic `fr.bunnytalks.mobile.cryptoinitialization` s’installent et s’utilisent indépendamment, avec des espaces de stockage Android distincts. Les deux builds Initialization partagent l’identifiant du diagnostic.

Avant toute commande ADB opérationnelle, relever le serial de la session, vérifier l’état `device`, puis demander le nom avec `adb -s <serial> emu avd name`. Pour le diagnostic, vérifier le nom de l’AVD prévu par la campagne, par exemple `Bunny_Talks_Qualification_API_37` ou `Bunny_Talks_Qualification_003` pour 3C3, ainsi que l’API 37 et l’ABI x86_64. Un serial tel que `emulator-5554` peut être réutilisé après redémarrage ou attribué à `Pixel_8`. Lors d’une qualification, extraire l’APK installé et comparer son SHA-256 à celui affiché par le build.

Pour ouvrir le produit dans le Development Build standard, définir `BUNNY_SERIAL` au serial vérifié depuis le terminal qui accède à l’ADB Windows.

```sh
adb -s "$BUNNY_SERIAL" reverse tcp:8082 tcp:8082
adb -s "$BUNNY_SERIAL" shell am start -a android.intent.action.VIEW \
  -d 'exp+bunny-talks://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8082' fr.bunnytalks.mobile
```

## Reproduire une preuve

Conserver la configuration, les commandes, les versions, les empreintes et les résultats assainis nécessaires pour comprendre la portée de l’essai. Une nouvelle preuve résulte d’une reconstruction et d’une exécution sur la cible décrite. Une empreinte publiée identifie le binaire effectivement utilisé dans une campagne donnée. Les APK, IPA, bundles, ZIP CI, captures, logs complets et sorties intermédiaires peuvent rester le temps d’une investigation. Les données non reproductibles, clés de récupération et preuves de sécurité indispensables relèvent d’une conservation protégée. L’[index historique](https-archive-index.md) conserve les références des preuves antérieures.
