---
name: mobile-frontend
description: Concevoir, implémenter ou revoir les écrans et composants React Native/Expo de Bunny Talks, leurs parcours UX, identité visuelle, navigation, accessibilité, localisation et performances. Ne pas charger pour une modification serveur indépendante de l'interface.
---

# Frontend mobile

Appliquer [AGENTS.md](../../../AGENTS.md). Lire les sections utiles du [cahier des charges](../../../docs/product/project-overview.md), des [parcours UX](../../../docs/product/user-experience.md), du [design system](../../../docs/product/design-system.md) et de l'[architecture mobile](../../../docs/development/mobile-architecture.md). Ne pas inventer une règle produit ou une identité graphique ; soumettre les changements importants au développeur.

## Concevoir le parcours

- Penser usage réel et relation à deux : interface adulte, chaleureuse, reconnaissable ; contenu et actions au premier plan. Respecter la navigation, les états et la terminologie validés. Concevoir parcours nominal, chargement, erreur, vide, hors ligne et reprise pertinents. Pas de fonctionnalité spéculative.
- Respecter thème signature, clair/sombre et suivi système dès le lancement ; distinguer apparence personnelle, espace commun et style du contenu. Employer les ressources et styles communs avant d'en créer. Développer les variantes requises par les écrans, pas un design system exhaustif anticipé. Pas d'Atomic Design imposé.
- Prévoir petits écrans, safe areas, clavier, défilement, gestes, zones tactiles, taille de texte, contraste, lecteurs d'écran et réduction des animations. Vérifier français et anglais, longueurs de texte et formats locaux. Pas de texte métier dupliqué ou codé en dur lorsqu'un mécanisme commun existe.

## Implémenter simplement

Composer les écrans standards avec les primitives de Bunny UI avant de reconstruire des styles, dispositions ou interactions génériques. Mutualiser dès que des consommateurs réels ou des maquettes validées établissent un besoin commun. Les compositions propres aux parcours restent proches de leurs domaines. Les primitives natives restent autorisées lorsqu'elles portent une responsabilité spécifique ou évitent une abstraction inutile. Définir des props et états explicites, maîtriser les effets et éviter les états dérivés dupliqués, providers globaux, wrappers et abstractions spéculatives. Mutualiser Android/iOS, respecter les comportements natifs utiles. Ne pas introduire de bibliothèque UI, navigation, état, animation ou E2E sans comparer l'existant et le bénéfice.

Employer les conventions responsive, typographiques, tactiles, graphiques et clavier définies dans le design system. Centraliser les états récurrents dans les composants concernés, sans reconstruire leur apparence dans chaque écran. Réutiliser les vues existantes plutôt que multiplier les conteneurs. Lorsqu'une primitive évolue, examiner ses consommateurs actuels et supprimer les anciennes implémentations devenues redondantes.

Les écrans délèguent à l'application, jamais aux stores privilégiés ou au Bearer. Ne pas simuler un succès métier ou une garantie crypto indisponible. Les entrées et diagnostics de qualification restent séparés du produit.

Placer la composition d'un parcours partagé chez le propriétaire de la responsabilité générale. Une fonctionnalité spécialisée intervient lorsque ses préconditions sont établies. Préserver une source unique pour chaque état métier, sans introduire de façade, de composant intermédiaire ou d'abstraction uniquement pour transmettre une responsabilité existante.

Les qualifications réutilisent les capacités et les garanties du produit. Leurs données, adaptateurs et observations relèvent de leur assemblage, sans conditionner implicitement les règles de sécurité du produit.

Préserver la réactivité et la batterie : listes virtualisées si nécessaire, images dimensionnées, chargement différé, éviter polling, réveils, connexions, allocations et rendus inutiles. Distinguer ressources graphiques de référence conservées et ressources effectivement référencées par le produit. Nettoyer abonnements, minuteurs et opérations selon le cycle de vie. Ne pas ajouter de mémorisation systématique sans besoin observé.

## Vérifier

Privilégier Metro et les clients existants pour itérer. Tester interactions et transitions réellement utiles, pas structure privée ni captures systématiques. Réutiliser les scénarios métier qualifiés dans les vrais parcours, sans transformer les bancs en framework E2E. Vérifier visuellement les écrans concernés sur les deux plateformes lorsque possible ; distinguer cette observation d'une qualification physique. Les mesures de fluidité, mémoire et énergie nécessitent une cible représentative. Associer `native-qualification` si une garantie native est modifiée.
