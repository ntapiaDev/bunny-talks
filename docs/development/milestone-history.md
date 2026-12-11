# Jalons clos et décisions de passage

Les rapports liés portent les révisions, conditions et limites. Le [pilotage](current-milestone.md) indique la seule intervention actuellement autorisée.

## Référence produit et technique

Les orientations produit et UX ont été acceptées le 4 décembre 2026 après comparaison de `db853b4` et `1e2f746`. Les orientations graphiques, les références harmonisées et la feuille de route ont été acceptées le 5 décembre. [Produit](../product/project-overview.md) · [UX](../product/user-experience.md) · [Design system](../product/design-system.md)

Les lots structurels 4A, 4B, 5, 6A, 6A bis et 6B ont consolidé la garde du journal, les frontières du monorepo et la validation locale. La clôture documentaire du 3 décembre a suivi la revue de `da4ba0f`. Le nettoyage autorisé a préservé les deux PostgreSQL, les deux AVD utiles, la CA et les candidates de référence. Les gains constatés étaient de 33,81 Gio sur C:, 4,47 Gio dans Ubuntu et 161 Mio sur `/tmp`. [Campagnes et provenance](../audits/README.md#revues-archivées) · [Conservation HTTPS](https-archive-index.md)

## J1 — Authentification et disponibilité

| Lot    | Acceptation et preuve                                                                                                                                                                                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A et B | Contrats acceptés sur `679ab1e`, CI et supervision sur `7991741`. Les échecs de `0ea127d` restent historiques. [Contrats et rapprochement des audits](j1-foundations.md) · [Qualification CI](j1-b-quality-observability.md#qualification-finale)                                                                         |
| C      | Acceptation sur `8dba56a`. Les reproductions S1, S2 et S11 restent `NOT_RUN`. [Arbitrage et limites](j1-c-availability.md#acceptation-définitive)                                                                                                                                                                         |
| D      | Acceptation sur `257d178`. Quality `47690167400` et PostgreSQL integration `47690167666` avaient passé. [Sessions et appareils](j1-d-session-lifecycle.md)                                                                                                                                                                |
| F      | Les parcours Android synthétiques de F.4.3 et les reports acceptés ont permis la clôture. Les preuves Quality équivalentes sont locales et le run `48411661606` garde son échec de formatage. PostgreSQL `48411661554` a passé. [Clôture et rapports](j1-foundations.md#j1-f43--qualification-android-et-préparation-ios) |

### J1-E — Acceptation définitive

Le développeur a accepté Argon2id sur `7a2042722bcccfd8474425c0d005a49063336079` dans le périmètre monoprocessus arbitré, avec les reports de cycle de vie et de mesures physiques. [Qualification native](native-argon2-qualification.md) · [Consolidation](../audits/README.md#revues-archivées)

## J2 — Identité et viabilité expérimentale

- Fondations logicielles et séparation archive/relais acceptés, puis composition native acceptée sur `3c6cc2bb8d21a6690da8c5ffe29185d7b395d0fc`. La candidate expérimentale retient OpenE2EE 15.1.0 patché. [Fondations J2](j2-crypto-foundations.md)
- Préparation native acceptée sur `e1d21ce8c77fd2e6f491221991004f899ee51339`. Android D.2 accepté sur `efc207b927095303c2d7fd74ba4184bec943312d`, avec reprise à froid, diagnostics et reçu après perte de réponse. Les refus HTTPS sont côté client pour cette candidate. [Preuves Android](j2-crypto-foundations.md#j2-d22--qualification-native-android)
- D.3.1 accepté sur `b743a931f598c1b5f678615a0af6ae071bf927cb`. Les observations crypto réussies gardent leur portée. L’oracle HIBP révisé reste `NOT_RUN` en natif et le dixième passage garde son verdict historique `FAIL`. [Arbitrage HIBP](j2-crypto-foundations.md#dixième-passage-codemagic-et-arbitrage-hibp-final)
- D.3.2 établit le parcours Initialization avec session d’origine et reçu relu sur un autre PID. Build Codemagic `6b1c6728dbc5e1154478eb3c` sur `51e3de9f8eb41aa9b4d4ddfc5270358acf9040a3`. La référence de clôture publiée est `3acc74d9a64dd2b856e5f211a024f12a7fe14ec2`. [Preuve iOS](ios-initialization-https-preparation.md#cinquième-passage-codemagic)

La revue indépendante de D.1 a retrouvé dans cet arbre les six rapports JSON retirés, les deux anciens documents Android/OpenE2EE et les versions antérieures des principaux rapports. Les autres documents retirés ou condensés se consultent à cette révision lorsqu’ils y figurent. [Documentation à la clôture de J2](https://github.com/ntapiaDev/bunny-talks/tree/3acc74d9a64dd2b856e5f211a024f12a7fe14ec2/docs)

## J2 bis — Acceptations

L’ancien J3 bis, centré sur l’outillage, est devenu J2 bis avant J3, avec un périmètre élargi au code, à l’architecture, à la sécurité résiduelle et à la documentation, tandis que les travaux nécessitant les premiers écrans ou des mesures représentatives du produit ont rejoint J3.

- A accepté sur `9228f9faa3d9e71cd911dead21b89905d7454db4`.
- B accepté sur `c2728f602639e1fdbc09d4bd6ab2fc4ddf9447a6`.
- C accepté sur `27ee23c5f6cc3ee9d7ae021ff031b5cc93c267c7`, puis D.1 seul autorisé. [Revues archivées](../audits/README.md#revues-archivées)
- D.1 accepté sur `059d7b8644f3df0d5890653a8a4753f0c02113e3`. Le développeur a ensuite autorisé un complément B/C avant D.2.
- Le lot WSL, workspaces et CI est définitivement accepté sur `21f0892758ab3c9d32d70c77455478c79cb42f6b` après revue indépendante favorable. La validation WSL a confirmé API et Metro sous verrou partagé, quatre tableaux Grafana, Prometheus, un journal corrélé Loki et Fast Refresh sous le même PID. Le contrôle PostgreSQL ciblé a confirmé la lecture avec le rôle jetable et le nettoyage après interruption, avec conservation des deux instances persistantes. [Procédure d’observation](local-development.md#vérification-courte-de-la-session-standard)
- Lot Android accepté sur `945566593e9da91f1e99165d2521a4ef957db708`. Apple I1 accepté sur `6add42ceee539d5c2c8c4aeb55765d94dc4be791` et I2 sur `9d18ed680d90cc39033d63521dacc931b2ce24c8`. [Recettes courantes](native-https-foundation.md)

### Complément transversal B/C

La revue de `253ee5874b9ab2245472c7fee2aa24c244a9eec7` est défavorable. B, C et D.1 gardent leurs acceptations respectives. Le lot WSL/CI remplace la préparation et l’exécution Linux décrites dans le complément. Le lot Android remplace la recette et les contrôles d’installation décrits alors. I1 et I2 remplacent la chaîne Apple et sa politique de réemploi. Les validations HTTP et d’entrée directe, les refus d’états partiels, les frontières de transaction et la reprise par reçu sont présents dans le socle courant. Le transport natif conserve ses bornes et son contrôle d’origine. La portabilité du lock CocoaPods, la preuve de réemploi hébergé et le rejeu HIBP éventuel restent ouverts dans le périmètre E. [Guide local](local-development.md) · [Contrat d’amorçage](http-initial-device-bootstrap.md) · [Matrice E](mobile-qualification-prerequisites.md#matrice-minimale-proposée-pour-e)
