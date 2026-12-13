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

Composants proches du domaine ; extraire vers le design system seulement les responsabilités réellement communes. Props et états explicites, effets maîtrisés ; éviter état dérivé dupliqué, providers globaux, wrappers et abstractions sans besoin. Mutualiser Android/iOS, respecter les comportements natifs utiles. Ne pas introduire de bibliothèque UI, navigation, état, animation ou E2E sans comparer l'existant et le bénéfice.

Les écrans délèguent à l'application, jamais aux stores privilégiés ou au Bearer. Ne pas simuler un succès métier ou une garantie crypto indisponible. Les entrées et diagnostics de qualification restent séparés du produit.

Préserver la réactivité et la batterie : listes virtualisées si nécessaire, images dimensionnées, chargement différé, éviter polling, réveils, connexions, allocations et rendus inutiles. Nettoyer abonnements, minuteurs et opérations selon le cycle de vie. Ne pas ajouter de mémorisation systématique sans besoin observé.

## Vérifier

Privilégier Metro et les clients existants pour itérer. Tester interactions et transitions réellement utiles, pas structure privée ni captures systématiques. Réutiliser les scénarios métier qualifiés dans les vrais parcours, sans transformer les bancs en framework E2E. Vérifier visuellement les écrans concernés sur les deux plateformes lorsque possible ; distinguer cette observation d'une qualification physique. Les mesures de fluidité, mémoire et énergie nécessitent une cible représentative. Associer `native-qualification` si une garantie native est modifiée.
