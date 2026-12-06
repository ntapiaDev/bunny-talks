# 3C3 — connexions HTTPS inactives sur Android

D3 a observé sur JVM un premier GET sans réception HTTP après fermeture par Node de la connexion utilisée par le POST. D4 a reproduit la signature avec le pont Expo, OkHttp et la pile TLS Android sur l’AVD `Bunny_Talks_Qualification_API_37` (API 37 x86_64). L’effet d’une socket fermée, une ouverture TLS en échec et un refus du pont peuvent tous remonter sous `HTTP_NETWORK`. La qualification D5 vérifie la politique de reprise retenue. L’attribution à l’appel métier antérieur reste ouverte. [Reproduction D3](current-milestone.md#3c3--campagne-d2-sur-android-et-investigation-d3)

## Preuve historique D4

La référence a exercé huit cas sur le pont Expo et OkHttp, avec et sans Bearer factice. Chaque cas amorçait la connexion sur A par un POST JSON, puis exerçait un GET immédiat, après 1 200 ms, après 2 400 ms avec fermeture attestée par B, ou sur connexion neuve après `Connection: close`. D4-B reste consultable avec le binaire et les éléments de provenance de cette campagne. Son mode d’exécution a été retiré du banc actif.

### Référence D4-B acceptée

Sur `Bunny_Talks_Qualification_API_37` (API 37, x86_64), l’oracle du développeur donne `PASS`, 8/8 et `appCompleted=true`. Le rejeu de l’oracle sur les marqueurs et le snapshot conservés redonne le rapport à l’identique. Les quatre cas immédiats et à 1 200 ms comptent une réception sur la connexion réutilisée. Les deux cas à 2 400 ms donnent `idle-close-then-no-reception` et zéro réception. La fermeture serveur est observée après 2 003 ms sans Bearer et 2 002 ms avec Bearer. Les deux témoins sur connexion neuve comptent une réception. Cette preuve reproduit sur Android la signature du mécanisme D3. L’attribution individuelle des anciens échecs métier reste indéterminée.

| Empreinte SHA-256                                                                | Valeur                                                             |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| APK Debug `fr.bunnytalks.mobile.httpsqualification` 0.1.0, code 1, compileSdk 36 | `18687b050da38f0d9481d87e4d0d50627483aa365a5cce459d7b922a269a3171` |
| Bundle Hermes, version de bytecode 98                                            | `0295836249c3affd44e82f7086d61463518820a9d409c7f46d6df9ebd9895cc1` |
| CA publique de fixture                                                           | `6a405bd2c96085a8a90e1aeafaa00ffb9e77cf2a76f3ca2ccead183fba709c4f` |
| Certificat signataire, provenance déclarée                                       | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |

La provenance de la campagne donne Node 24.22.2, OkHttp 4.12.1, Okio 3.16.4 et le PID 8942. Les artefacts de travail restent temporaires. La preuve synthétique ci-dessus conserve les identifiants nécessaires à la traçabilité du résultat.

### Qualifier la candidate sur l’AVD existant

Le banc conserve une seule matrice pour la reprise OkHttp. Elle couvre les huit cas d’inactivité et les treize cas de reprise ou de refus. À 2 400 ms, après confirmation du timeout et de la fermeture effective de A par B, le GET avec Bearer doit réussir sur une connexion neuve et être reçu une seule fois. Le témoin sans Bearer doit échouer côté natif avec zéro réception et zéro nouvelle connexion sur A. Les autres cas d’inactivité vérifient la réutilisation à chaud et le témoin sur connexion neuve.

1. Reprendre la [procédure Android commune](native-https-foundation.md#préparer-la-fixture-et-requalifier-android) pour la CA jetable, l’init Gradle, l’inspection, l’installation et la collecte. Pour compiler, utiliser une copie privée sur le disque WSL, préparée avec `qualification/android/stage-android.sh` et un `TMPDIR` privé hors du tmpfs `/tmp`. Exécuter le prébuild hors ligne avec `EXPO_OFFLINE=1 EXPO_NO_GIT_STATUS=1 EXPO_NO_DOTENV=1`. Utiliser JDK 17, Gradle 9.3.1 déjà en cache et le SDK Android 36. Ajouter `--offline --no-daemon --info -PreactNativeArchitectures=x86_64` à Gradle et `EXPO_PUBLIC_BUNNY_HTTPS_IDLE_MATRIX=retry` à l’environnement du build. Appliquer les [règles de stabilité WSL](local-development.md#construire-un-apk-android).
2. Inspecter le paquet Debug `fr.bunnytalks.mobile.httpsqualification`, l’ABI x86_64, le manifeste et les références aux ressources TLS de fixture. Vérifier la signature, l’identité de la CA injectée, l’absence de clés privées dans le ZIP et le bundle Hermes embarqué (`--dev false`). Consigner les empreintes APK, Hermes, CA et certificat signataire, ainsi que les versions Node, OkHttp et Okio.
3. Vérifier le serial Windows, le nom `Bunny_Talks_Qualification_API_37`, l’API 37 et l’ABI x86_64. Installer le seul paquet dédié avec `adb install -r` et comparer l’APK relu à celui inspecté. Les copies destinées à l’ADB Windows passent par un répertoire temporaire privé et un chemin converti par `wslpath -w`.
4. Lancer la fixture avec les certificats du build et la commande ci-dessous. Vérifier la joignabilité des ports 29443, 29444, 29446 et 29447 depuis l’AVD sous `10.0.2.2`, puis contrôler que le snapshot initial a zéro réception HTTP et `overflow=false`. Relancer uniquement le processus du paquet dédié. Collecter ses marqueurs sur le PID vérifié jusqu’à `DONE` et le snapshot de la fixture selon la procédure commune. Contrôler `PASS`, 21/21 et `appCompleted=true` avec l’oracle D5. Conserver le rapport et la provenance assainis, puis retirer les fichiers de travail après revue.

Depuis `apps/mobile`, avec `BUNNY_HTTPS_WORK` défini comme dans la procédure commune, lancer la fixture dans un terminal dédié.

```sh
BUNNY_HTTPS_STANDARD_JSON=1 BUNNY_HTTPS_IDLE_MATRIX=retry \
  FIXTURE_PORT=29443 FIXTURE_HOST=127.0.0.1 \
  node qualification/https/server.ts "$BUNNY_HTTPS_WORK/certs"
```

Après collecte des marqueurs et du snapshot, exécuter l’oracle.

```sh
node qualification/https/verify-standard-json.ts android-retry "$BUNNY_HTTPS_WORK/android.log" \
  "$BUNNY_HTTPS_WORK/runtime.json" > "$BUNNY_HTTPS_WORK/report.json"
```

## Politique de reprise approuvée en D4-B

Autoriser une seule reprise native de `GET /v1/session` avec Bearer explicite sur le chemin canonique exact, sans query. Conserver `retry: 'never'` côté TypeScript. Le second appel réutilise la requête et le délai absolu et impose un pool isolé. Le suivi porte sur les appels éligibles. Un statut complet ou un échec de lecture du corps est terminal. Un 401 tronqué suit les critères d’éligibilité de l’EOF typé pendant les en-têtes. La première réponse est alors rejetée et le serveur répète tous ses contrôles. Les chemins factices restent confinés au profil de qualification. [ADR-004](../architecture/decisions/004-bounded-mobile-api-responses.md#reprises-transparentes-des-get-autorisés) · [Contrat HTTP mobile](mobile-application-http.md#état-dintégration)

## Candidate D5

Sur OkHttp 4.12.1, `responseHeadersStart` suit une première lecture réussie des en-têtes. L’implémentation exige donc `responseFailed` avec EOF typé après `requestHeadersEnd`, une acquisition HTTP/1.1 sans nouvelle connexion observée et aucun événement d’en-têtes lus avec succès. Un échec d’écriture et les phases ambiguës rendent l’appel inéligible. Le callback et le verrou de slot lient le remplacement au premier `Call`. L’intercepteur du second appel vérifie sous le même verrou que le slot est actif, appartient encore à ce Call, dispose de son budget et ne porte aucun arrêt enregistré. Il libère le verrou avant l’I/O. Un arrêt enregistré avant l’autorisation bloque l’émission même si OkHttp n’a pas encore reçu Call.cancel(). Après l’autorisation, une annulation peut intervenir pendant l’échange.

La [procédure commune](#qualifier-la-candidate-sur-lavd-existant) sélectionne les huit cas d’inactivité et les treize cas de reprise. Le booléen `qualificationRetried` signale l’engagement d’un second `Call` dans le banc. L’oracle le relie aux réceptions et à leur connexion.

Le délai du cas `retry-timeout` est de 1 400 ms pour les deux appels. La fixture retarde le premier EOF de 450 ms, puis maintient le corps du second appel. L’oracle exige une fermeture avant la fin d’écriture de ce corps et un retour dans la fenêtre de l’échéance initiale. Le cas d’annulation interrompt le second appel à 650 ms. Les tests de slot vérifient l’égalité exacte des échéances et les fenêtres de concurrence. La politique nominale utilise 60 s côté Nest et cinq sockets inactifs au plus pendant 30 s côté Android. La fixture conserve le délai court pour provoquer le défaut. [Contrat HTTP mobile](mobile-application-http.md#état-dintégration)

### Preuves locales D5

- JDK 17, Kotlin 2.2.21 et les JAR locaux OkHttp 4.12.1 et Okio 3.16.4. Les 12 tests JUnit passent. Le témoin déterministe exerce le garde pendant que le slot est arrêté ou retiré et que le drapeau OkHttp reste désactivé. Il couvre aussi l’échéance et l’autorisation unique sur un slot actif.
- Un pilote JVM temporaire a exercé les 21 cas de la fixture HTTPS du dépôt. Le pilote redirige uniquement la socket de `10.0.2.2` vers loopback et conserve le nom TLS et les vérifications de certificat. Son oracle donne 21/21. Le GET après inactivité longue compte zéro réception sans Bearer et une réception sur connexion neuve avec Bearer après la reprise. La perte après traitement et le 401 tronqué comptent deux réceptions. Le 401 complet, le corps tronqué, le GET hors liste et les écritures comptent une réception. Les deux refus TLS comptent zéro réception HTTP. La fixture a observé la fermeture sur le second appel avec un résultat en 652 ms pour l’annulation et en 1 401 ms pour l’échéance.
- Les 60 tests API et 128 tests mobiles ciblés passent. Le témoin Node 24 annonce 60 s et réutilise le même socket après 2 400 ms. Le typecheck API et mobile, ESLint et Prettier ont été exécutés. Les commandes de qualification Android s’appliquent après revue. Le pilote JVM exerce OkHttp et la fixture sans traverser Hermes ni le pont Expo sur l’AVD.

### Qualification finale D5 acceptée

Sur `Bunny_Talks_Qualification_API_37` (API 37, x86_64), le paquet Debug `fr.bunnytalks.mobile.httpsqualification` 0.1.0, code 1, compileSdk 36, a donné **21/21, PASS, `appCompleted=true`**. La provenance indique Node 24.22.2, OkHttp 4.12.1, Okio 3.16.4 et le PID 10331. L’oracle relu hors ligne sur les marqueurs et le snapshot reproduit à l’identique le rapport conservé. Le snapshot initial compte zéro réception HTTP. Le final comporte 44 réceptions HTTP, y compris les sondes d’amorçage et de contrôle, et 35 connexions, avec `overflow=false`.

| Cas                                                 | Observation                                                                                                                              |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| GET immédiat ou après 1 200 ms, avec ou sans Bearer | Une réception sur la connexion réutilisée. Les témoins sur connexion neuve comptent aussi une réception chacun.                          |
| Fermeture inactive à 2 001 ms                       | Avec Bearer, reprise réussie sur connexion neuve et une réception. Sans Bearer, zéro réception et aucune reprise.                        |
| Perte de réponse et panne persistante               | Deux réceptions dans chaque cas. Succès après perte unique, issue réseau terminale après panne persistante.                              |
| Annulation et échéance initiale                     | Issues conformes. Le serveur a observé la fermeture du second échange avant réponse complète dans les deux cas.                          |
| Authentification et cadrage                         | 401 complet, corps tronqué et GET hors liste, une réception sans reprise. 401 tronqué éligible, succès après reprise et deux réceptions. |
| Écritures et redirection                            | POST et DELETE, une réception chacun malgré la perte de réponse. Redirection refusée, aucune réception à la destination.                 |
| TLS                                                 | Zéro réception HTTP pour le refus de CA inconnue et celui de nom d’hôte incorrect.                                                       |

| Empreinte SHA-256                          | Valeur                                                             |
| ------------------------------------------ | ------------------------------------------------------------------ |
| APK du banc                                | `abb0de968521ce007d300accf1674795a24fd15cf5ddfa1deda7493f45f7cd16` |
| Bundle Hermes                              | `22bd2869c9465aa9b7609aec06c92f12d8d22e464a839f6d332e0cb145b6fb70` |
| CA publique jetable de fixture             | `ae688003dc1d4da50496c545347c18f8449599b9d121b9a7ceb7b32a1c89118f` |
| Certificat signataire, provenance déclarée | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |

Cette clôture couvre le transport Android dans le banc D5, avec la matrice et les versions consignées. La qualification sur appareils physiques, la charge serveur et les intermédiaires réseau restent ouvertes. Le verrou iOS demeure et les autres catégories de défaillances réseau restent hors du périmètre de reprise qualifié. L’attribution exacte des anciens échecs métier demeure indéterminée. La CA et le binaire du banc servent uniquement à cette preuve. La reprise métier utilise le profil Initialization HTTPS et sa CA durable.
