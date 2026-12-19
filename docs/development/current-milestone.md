# Pilotage courant — J3

**J3-B.3 et J3-B sont définitivement clos.** Le développeur accepte le lot d’amorçage sécurisé du premier appareil après la revue indépendante favorable de `9cb6b26966ea986f0725db4d349b7b8b099a89db`. [Clôture et portée des preuves](milestone-history.md#clôture-définitive-de-j3-b3-et-de-j3-b)

**J3-C.1 — Ton identité est définitivement clos.** Le développeur accepte le lot et ses consolidations architecturales après revue indépendante finale favorable sur `42e3403da66c3da98db0e6848bd1a1d6bf78b79d`. Le commit conservé est `feat(mobile): introduce social identity`. La cause de l’échec historique du rejeu à chaud reste indéterminée et le diagnostic reste disponible. [Clôture, preuves et réserves](milestone-history.md#clôture-définitive-de-j3-c1)

**J3-C.2 et J3-C sont définitivement clos.** Le développeur accepte le lot après la revue indépendante favorable de `e0fc9d27f9a19328f7e89565bfb9260cf2490085` et la vérification ciblée de la reprise au premier plan pendant une opération d’authentification. Le commit conservé est `feat(mobile): complete onboarding and add first home`. [Clôture, preuves et réserves](milestone-history.md#clôture-définitive-de-j3-c2-et-de-j3-c)

**Le lot `chore(mobile): prepare standard debug for product testing` est définitivement clos.** Le développeur accepte les preuves de compilation sur `151827a3f8cd8d8289768b4de2ff2e4b55df5717`, de publication, d’inspection, d’installation et de démarrage. Android Standard Debug est la candidate durable de recette synthétique sur `Pixel_8` avec Metro. [Clôture et portée des preuves](milestone-history.md#clôture-définitive-de-la-préparation-de-standard-debug) · [Candidate et relevés](evidence/android-sdk58/README.md#j3-d1--candidate-standard-debug-durable)

**La recette personnelle de J3-D.1 est ouverte.** Les corrections sont regroupées dans `fix(mobile): refine onboarding and home experience`. Le développeur valide le rendu général de la bienvenue et demande d’en affiner l’équilibre vertical. L’acceptation personnelle du rendu et de l’ergonomie fait partie des critères de clôture de J3. La consolidation de Bunny UI relève de J3-D.2. Le texte définitif approuvé des conditions d’utilisation et les preuves propres à la cible conditionnent l’usage réel. [Feuille de route](../product/roadmap.md#j3--première-application-et-création-de-compte) · [Protocole de recette](mobile-qualification-prerequisites.md#recette-utilisateur-et-socle-bunny-ui) · [Verrous d’activation](technical-watchpoints.md#blocages-et-restrictions-dactivation)

## Qualifications standard en fin de J3

Android Standard Release et iOS standard restent `NOT_RUN` à J3-D.3. Les mesures sur appareils physiques restent `NOT_RUN` à J3-D.4. Les compilations natives finales suivent l’acceptation du rendu et du socle Bunny UI. Chaque build requiert une autorisation distincte. La revue indépendante de J3-D.5 précède la clôture définitive. [Périmètre des qualifications standard](mobile-qualification-prerequisites.md#qualifications-standard-après-la-consolidation-de-bunny-ui) · [Protocole physique](mobile-qualification-prerequisites.md#mesures-physiques-de-j3-d)

## Sous-lots approuvés de J3-B

1. **J3-B.1 — Politique de session, connexion et reprise.** Lot accepté. L’observation native du raccordement produit reste `NOT_RUN`. [Clôture et portée des preuves](milestone-history.md#clôture-définitive-de-j3-b1)
2. **J3-B.2 — Inscription et vérification e-mail.** Lot accepté. L’observation interactive HTTPS du 5/7 reste `NOT_RUN`. [Clôture et portée des preuves](milestone-history.md#clôture-définitive-de-j3-b2)
3. **J3-B.3 — Amorçage sécurisé du premier appareil.** Lot accepté. L’observation native du parcours produit reste `NOT_RUN`. [Clôture et portée des preuves](milestone-history.md#clôture-définitive-de-j3-b3-et-de-j3-b) · [Contrat et budgets](http-initial-device-bootstrap.md#intégration-j3-b3)

La [consolidation HTTP et diagnostics](milestone-history.md#clôture-définitive-de-la-consolidation-http-et-diagnostics) est également close.

## Références et points actifs

J1, J2 et J2 bis sont définitivement clos. Le développeur confirme la fusion de la PR #2 dans `main` et la référence technique interne `v0.1.0` sur le commit de fusion `cddda20677d31927027396071c28f189eedbb3d1`. Les preuves historiques gardent leurs verdicts et leur portée. [Clôture de J2 bis](milestone-history.md#clôture-définitive-de-j2-bis) · [Bilan des preuves](milestone-history.md#e4-et-bilan-de-j2-bis) · [Conservation des audits](../audits/README.md)

**J3-A.0 est définitivement clos.** Le développeur accepte le lot de maintenance après revue indépendante finale favorable sur `8aa7863a2781934c55266e78b9675cc8fe8b667e`. Le libellé du commit de maintenance reste `chore: update dependencies and development tooling`. [Historique de clôture](milestone-history.md#clôture-définitive-de-j3-a0)

**Preuves Expo 58 acceptées.** Android Synthetic Release et Initialization HTTPS sur AVD jetable API 37 x86_64, et iOS Initialization Release arm64 sur iPhone 17 simulé avec iOS 26.5, dans leurs périmètres synthétiques. Les deux APK Android sont à conserver. L’alerte Firefox reste inexpliquée. Sur iOS, le run `49317198311` garde son `FAIL` d’orchestration à l’arrêt des services. La réserve est non bloquante et reportée au prochain passage utile. Le réemploi entre deux runs GitHub reste `NOT_RUN`. [Preuves Android](evidence/android-sdk58/README.md) · [Preuves iOS](evidence/ios-initialization-sdk58-49317198311/README.md) · [Limites actives](technical-watchpoints.md)

**Nomenclature Docker acceptée.** Projet standard `bunny-talks`, volume `bunny-talks-data`. Projet de qualification `bunny-talks-qualification`, volume `bunny-talks-qualification-data`. Projet de supervision `bunny-talks-observability`, avec stockage persistant réutilisé. Le PostgreSQL de qualification est jetable. Vérifier sa vacuité avant chaque campagne et retirer son conteneur et son volume après consolidation des preuves. La première recréation sur le nouveau nom est reportée à la prochaine campagne utile. [Cycle de vie PostgreSQL de qualification](local-development.md#cycle-de-vie-du-postgresql-de-qualification)

**Échéance migrations.** Consolider les migrations avant la première bêta avec données à conserver, avec preuve d’équivalence du schéma PostgreSQL effectif. [Feuille de route](../product/roadmap.md#j13--qualification-finale-et-publication-v1)

**J3-A.1 est définitivement clos.** Le développeur accepte l’intégration d’Expo Router 58.1.0, les vérifications hors compilation native, le passage Android Standard Debug et le checkout dédié après revue indépendante finale favorable sur `2c5b7458ca0356ed56dc08a5a3c4a1cea9a8625d`. Le client installé sur `Pixel_8` est accepté pour le développement de J3-A.2. [Clôture et réserves](milestone-history.md#clôture-définitive-de-j3-a1) · [Relevé Android Standard Debug](evidence/android-sdk58/README.md#j3-a1--android-standard-debug)
