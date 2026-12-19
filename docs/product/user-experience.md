# Bunny Talks — Expérience utilisateur

**Version :** 1.2 — consolidation J1-A du 5 décembre 2026  
**Statut :** référence des parcours cibles. L’harmonisation graphique V1.1 et les orientations de J1 sont acceptées. La consolidation J1-A est définitivement acceptée.

> Créer des liens, partager des moments et construire des choses ensemble.

## 0. Objet et références

Ce document décrit les parcours, destinations, interactions et états attendus. Le [cahier des charges](project-overview.md) fixe les règles métier et le périmètre V1. Le [design system](design-system.md) fixe les orientations graphiques. Les références de sécurité, d'architecture et de qualification décrivent les mécanismes techniques et les garanties établies. La [feuille de route](roadmap.md#9-capacités-transversales-et-traçabilité-du-périmètre-v1) rattache les parcours à leurs jalons de réalisation.

Bunny Talks est un espace de relation à deux, amicale ou amoureuse, et non une application de dating. Le Chat doit pouvoir remplacer les SMS ; les Lettres privilégient une correspondance personnelle et les Petits mots une attention spontanée. Les modules enrichissent la relation sans obligation d'usage, de réciprocité ou de fréquence. La sécurité et la durabilité priment, puis la batterie, la fluidité sur téléphone modeste, la simplicité, la maintenabilité et l'indépendance. Android et iOS bénéficient d'une parité fonctionnelle et d'une mutualisation pragmatique. Le ton est un tutoiement chaleureux, neutre quant à la nature de la relation, en français et anglais.

## 1. Conventions transversales

### Navigation et continuité

La barre principale suit l'ordre fixé dans le [cahier des charges](project-overview.md#152-navigation-et-interactions). Le profil personnel et les paramètres sont accessibles depuis l'avatar de l'Accueil. La navigation ordinaire dans un espace conserve la barre principale et utilise des raccourcis contextuels. Les conversations ouvertes, les éditeurs et les vues immersives réservent l'espace à l'action en cours. À la réouverture, reprendre le dernier écran encore autorisé.

Une destination peut être ouverte depuis plusieurs points d'entrée sans dupliquer l'écran ou ses données : par exemple une lettre depuis l'Accueil, Lettres, un espace, une notification ou Souvenirs. Les liens internes ne donnent aucun droit d'accès supplémentaire. Une destination devenue inaccessible présente un état neutre et un retour sûr. La recherche globale distingue les résultats privés disponibles localement des profils recherchés auprès du service ; les recherches contextuelles restent accessibles dans chaque domaine.

| Destination | Contenu principal                                                           | Accès complémentaires                                      |
| ----------- | --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Accueil     | Petits mots, échanges récents, relations favorites, activités et événements | Avatar, recherche globale, notifications, écrire           |
| Chat        | Conversations de toutes les relations                                       | Non lus, favoris, épingles, archives                       |
| Lettres     | Courriers de toutes les relations ou regroupés par correspondant            | Reçues, envoyées, brouillons, favoris, archives            |
| Découvrir   | Recherche, intérêts, suggestions quotidiennes                               | Profils, favoris de découverte, historique, lien personnel |
| Espaces     | Relations et leurs espaces                                                  | Invitations, favoris, archives, gestion des modules        |

### Notifications et continuité de la saisie

Au premier plan, une bannière interne signale les nouveaux messages pertinents, même pendant la consultation d’une autre conversation, la rédaction d’une Lettre ou l’usage d’un autre domaine. Elle préserve le focus, le clavier, la saisie, le brouillon et la destination courante. L’utilisateur choisit d’ouvrir le contenu associé et l’application vérifie alors les droits actuels. Appliquer les préférences, les exceptions par relation et les règles de confidentialité. [Règles de notification](project-overview.md#10-notifications-et-états-de-communication)

La bannière et la notification système signalent un événement selon que l’application est au premier plan ou non. Les compteurs de contenus non lus se mettent à jour dans la barre inférieure lorsqu’elle est visible, dans les destinations concernées, dans leurs listes et dans l’Accueil. Le centre de notifications conserve son propre historique et marquage. Le style, les durées, les animations et le regroupement précis des alertes seront définis avec les parcours concernés. La bannière reste utilisable indépendamment de la présence de la barre inférieure. [Règles de lecture](project-overview.md#106-accusés-de-lecture-et-compteurs)

### États communs

Toute destination pertinente distingue : chargement initial, état vide réel, données partielles, contenu disponible hors ligne, restauration en cours, erreur réessayable, absence d'autorisation, suppression ou expiration confirmée. Ne jamais présenter un défaut de lecture comme une absence vérifiée. Les messages en attente doivent rester identifiables et les brouillons sauvegardés ; les opérations de résultat incertain ne sont pas renvoyées aveuglément. Les conflits non fusionnables conservent leurs versions et proposent une résolution explicite. Les règles du domaine déterminent les fusions compatibles. Une suppression valide ne doit pas être annulée par une ancienne version.

Les actions ordinaires restent simples ; les actions partagées, destructives et sensibles présentent leurs conséquences et une confirmation adaptée. Les actions sensibles exigent une nouvelle authentification proportionnée. Les composants communs intègrent lecteurs d'écran, libellés, taille du texte système et réglage supplémentaire, contrastes, zones tactiles et réduction des animations. Une action essentielle ne dépend pas exclusivement d'un geste, d'une couleur ou d'un son. Préserver le clavier, la navigation et la lisibilité sur petit écran. Les animations sont ponctuelles, facultatives et sans délai artificiel.

## 2. Parcours 1 — Première ouverture et inscription

**Entrée.** Sans session, la bienvenue présente le logo Bunny Talks, son univers illustré et le slogan « Un petit monde où il fait bon se retrouver. » Elle propose **Commencer**, **Se connecter** et l’accès aux préférences locales de langue et d’apparence. La langue suit les réglages du système en l’absence de choix, avec l’anglais en repli. Le choix manuel s’applique aussi après connexion sur cette installation.

**Progression.** Commencer ouvre le carrousel facultatif Découvrir, Correspondre, Partager. Les trois slides occupent les positions 1/7, 2/7 et 3/7 dans la progression globale de 1/7 à 7/7. Passer mène directement à l’inscription 4/7. Se connecter ouvre le formulaire de connexion depuis la bienvenue.

**Formulaires.** L’étape 4/7 regroupe l’adresse e-mail, le mot de passe, la date de naissance complète (18+) et l’acceptation des conditions. Son action principale est **Continuer**. Le retour rejoint l’écran d’origine, depuis la bienvenue ou le carrousel. Changer de formulaire abandonne le brouillon de l’écran quitté. Pendant une commande, les actions concernées sont indisponibles et la soumission indique sa progression. Après vérification, la connexion indique séparément la session validée, l’autorisation de l’appareil et l’identité locale à vérifier. Tant que cet appareil attend une autorisation, la vérification peut être relancée depuis l’écran. [Découpage de J3](roadmap.md#j3--première-application-et-création-de-compte)

**Conditions d’utilisation.** Le texte versionné est embarqué en français et en anglais. Le formulaire l’ouvre dans une vue défilante qui permet de retrouver son brouillon. La case est décochée par défaut et l’acceptation porte sur la version présentée. Un refus de version retire l’acceptation du brouillon. Présenter le texte applicable et recueillir une nouvelle acceptation. Si le texte manque, expliquer comment obtenir la version à jour du client. L’issue d’une finalisation incertaine reste à vérifier avec la tentative d’origine. Le texte définitif doit être fourni et approuvé. Les conditions synthétiques sont réservées à la qualification. [Contrat de finalisation](../development/http-email-registration.md#évolution-approuvée-en-conception-pour-j3-b2)

**Correction, abandon et reprise en J3-B.2.** Tant qu’aucune finalisation n’est préparée, proposer **Modifier l’adresse** pour revenir au brouillon et **Se connecter** pour quitter la demande et ouvrir la connexion. La correction est locale jusqu’à l’envoi explicite vers la destination corrigée. La preuve précédente reste liée à la première adresse. Après confirmation de l’abandon local, le retour ou la connexion conserve l’installation. Une intention serveur déjà admise suit sa durée normale, y compris si le message est encore en cours d’acheminement. Le simple retour à la bienvenue laisse la demande reprenable. Avec une finalisation préparée ou potentiellement émise, proposer **Reprendre l’inscription**. Une réponse perdue mène à la lecture du reçu. Une absence de résultat pour une préparation courante permet de proposer une réémission explicite avec la preuve consultée. Modifier le code ou quitter la route demande une nouvelle vérification. Pour une préparation historique ou après un refus de version lors d’un rejeu, proposer la consultation du résultat. Quitter l’écran efface le code et le mot de passe du formulaire et laisse la préparation durable disponible. [Contrat de reprise](../development/http-email-registration.md#évolution-approuvée-en-conception-pour-j3-b2)

**Suite de la progression.**

| Étape | Parcours proposé                                                                                                                                                                                                                                                                              |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 5/7   | Vérifier l’adresse sur la même installation en collant la preuve. L’accusé de demande indique que la demande a été prise en compte et invite à vérifier la boîte. Après `account-created`, afficher **Compte créé** sur le même écran et proposer **Se connecter**.                           |
| 6/7   | Sur l’installation désignée, vérifier le mot de passe par une connexion fraîche, présenter la clé indépendante et obtenir la confirmation de sa sauvegarde avant de créer le coffre et de demander l’autorisation. Le 6/7 accueille aussi la reprise.                                         |
| 7/7   | **Ton identité**. Saisir le pseudonyme, confirmer ou modifier l’identifiant proposé et choisir explicitement un profil public ou privé. Le genre, le pays et la ville sont facultatifs. La personnalisation et la question de motivation restent facultatives, puis vient le premier accueil. |

Réafficher l’étape d’après les preuves disponibles. Un compte créé ouvre la connexion. La session, l’autorisation de l’appareil et la disponibilité de l’identité locale gardent leurs propres indications. Le 6/7 demande de conserver la clé hors de l’application et de confirmer explicitement cette sauvegarde. Le départ de l’écran ou le passage en arrière-plan masque la clé et invalide la saisie réutilisable. Une session retrouvée permet de vérifier un résultat déjà engagé. Revenir à la connexion avec le mot de passe pour créer un coffre. En cas de réponse perdue, proposer la vérification du reçu, puis laisser le rejeu sous contrôle explicite. Afficher la confirmation du reçu même si l’autorisation courante doit encore être vérifiée. La simple lecture du reçu laisse l’identité locale à vérifier. La copie et l’export sécurisé relèvent des parcours de gestion de la clé. [Contrat de reprise](../development/http-initial-device-bootstrap.md#intégration-j3-b3)

Les maquettes **Sécurise ton cocon** et **Ta clé de récupération** guident la finition graphique du 6/7 en Cocon jour et nuit, avec leurs illustrations du coffre ouvert et de la clé tenue par le lapin. Les actions affichées suivent le parcours d’amorçage et ses garanties actuelles. La maquette **Ton identité** guide le 7/7 dans les deux thèmes, avec l’illustration du lapin qui installe sa plaque. Conserver ses proportions, adapter le cadrage à la hauteur et appliquer les dimensions de Bunny UI. Afficher Pays et Ville côte à côte si la largeur et la taille de texte le permettent, sinon les empiler. Le formulaire défile naturellement en hauteur compacte et avec le texte agrandi. [Conventions responsive](design-system.md#611-mise-en-page-responsive)

**Mot de passe.** L’inscription affiche actuellement le nombre de critères de composition remplis et conseille de choisir une phrase de passe longue et unique. Le contrôle des fuites utilise la saisie complète au moment de la finalisation. La qualification native de son activation suit les garanties de la cible. En cas de correspondance avec une fuite, expliquer le risque et demander une confirmation explicite pour poursuivre. Si la vérification n’aboutit pas, le dire et proposer de réessayer ou de continuer. Permettre le collage et l’autoremplissage. La connexion avec un mot de passe existant garde ses propres règles et ne répète pas ce contrôle. [Règles de choix](project-overview.md#31-inscription)

**Sortie :** accueil chaleureux proposant au même niveau retrouver une personne connue et découvrir de nouvelles personnes. La question facultative (retrouver quelqu'un, découvrir, correspondre, partager) oriente uniquement ce premier accueil ; aucune catégorisation publique ni parcours obligatoire. Demander l'autorisation de notifications à la première action pertinente liée aux échanges. Explications contextuelles courtes et désactivables.

**Alternatives.** Présenter les refus d’éligibilité et les échecs de sauvegarde ou de validation à l’étape concernée. Une preuve manifestement refusée et une expiration confirmée ont des parcours de reprise distincts. Un compte déjà détenu peut rejoindre la connexion par l’action prévue, avec le même accusé de demande quel que soit l’état connu du serveur.

## 3. Parcours 2 — Identité et profil social

Au 7/7, proposer un identifiant à partir du pseudonyme jusqu’à sa première modification manuelle. Si le pseudonyme ne donne aucun identifiant valide, proposer une seule valeur neutre par brouillon. Une valeur de format valide stabilisée pendant 300 ms déclenche la consultation. Distinguer « Format invalide », « Vérification en cours », « Disponible », « Indisponible » et « Vérification impossible » sous le champ. Afficher uniquement le résultat applicable à la saisie courante. Une disponibilité affichée reste indicative jusqu’à la création du profil. Si un conflit survient à l’enregistrement, inviter à modifier l’identifiant et conserver les autres saisies. [Règles d’identité](project-overview.md#41-identité)

Le pays se choisit dans la liste localisée accessible hors ligne, et la ville se saisit librement. L’utilisateur peut laisser chacun de ces champs vide. Dans le profil, il peut aussi choisir un avatar Bunny Talks ou une photo et compléter sa biographie, ses langues, ses sections, ses intérêts, son âge affiché et ses intentions selon les règles de profil. L’édition indique quand l’identifiant peut être changé. Les centres d’intérêt personnalisés sont distingués des entrées déjà validées. Les versions linguistiques sont rédigées volontairement. [Identité et visibilité du profil](project-overview.md#4-profils-et-identité-publique)

Le choix public ou privé est explicite pendant l'inscription. Le 7/7 indique que le genre, le pays et la ville sont réservés aux contacts. Cette audience est la politique fonctionnelle par défaut. J3-C.1 donne au compte l’accès à son propre profil. Avant d’introduire les lectures entre utilisateurs, vérifier l’application de cette politique à chaque champ. En J6, l’édition indique pour chaque information facultative l’audience choisie et propose les trois vues d’aperçu. Le réglage des demandes de contact est accessible indépendamment. Les champs masqués ne doivent pas être déductibles des filtres.

## 4. Parcours 3 — Découvrir

**Entrées :** onglet Découvrir, carte discrète de l'Accueil, recherche globale. Deux intentions également légitimes : retrouver une personne précise (recherche par pseudonyme, identifiant exact, lien personnel) et faire des découvertes (intérêts, langues, suggestions).

Cartes verticales équilibrant avatar, présentation, intérêts et langues, sans swipe compulsif ni score de compatibilité. Suggestions principalement fondées sur les intérêts communs, renouvelées quotidiennement, avec diversité et part d'aléatoire conformément à la vision. Recherche manuelle indépendante de la sélection quotidienne ; filtres sur les champs autorisés, dont tranche d'âge facultative. Profils bloqués, indisponibles ou non éligibles exclus. Favoris et historique de découverte privés, synchronisés chiffrés, effaçables ; ne confèrent aucun droit de consultation ou de contact. Un changement de visibilité prévaut sur les résultats anciens.

La présence et l'activité affichées suivent les [règles de visibilité](project-overview.md#43-visibilité-et-présence). L'interface distingue la présence précise, la dernière connexion précise et l'activité approximative. Une information masquée ou indisponible ne constitue pas un indice d'inactivité. Le réglage initial de l'activité approximative et le seuil d'exclusion des suggestions restent ouverts.

**États :** aucun résultat, profil privé, invitation déjà en attente, demandes fermées, profil devenu inaccessible, catalogue d'intérêts indisponible. Ne pas révéler l'existence d'un blocage à travers une erreur détaillée.

## 5. Parcours 4 — Invitations et création de relation

Depuis un profil éligible ou un lien personnel, ouvrir la rédaction d'une invitation. Le champ indique si le message est exigé, son nombre de caractères et sa limite. Le profil personnel permet de partager, renouveler ou invalider le lien. L'obligation du message selon le point d'entrée, son chiffrement et les droits associés sont définis dans les [règles d'invitation](project-overview.md#61-demandes-de-contact).

Le destinataire peut consulter la demande, accepter, refuser, signaler ou bloquer, sans obligation de justification. L'expéditeur peut annuler une demande encore en attente. L'interface distingue refus discret, expiration et annulation. Aucun état de relation active n'est affiché avant établissement effectif des droits, y compris pour les acceptations croisées ou concurrentes.

À la première ouverture de l'espace, accueil illustré pour chacun, puis accès au Chat, aux Lettres et aux Petits mots. Nom initial affiché à partir du pseudonyme du contact ; nom commun personnalisable. Le message de rencontre est conservé séparément dans l'histoire de la relation selon les droits de suppression applicables, sans être transformé automatiquement en lettre. Souvenirs est activé automatiquement ; les trois autres modules gratuits sont proposés et activables par l'un ou l'autre. Notifications et compteurs reflètent l'état réel et non des données obsolètes.

## 6. Parcours 5 — Accueil quotidien

En haut : avatar personnel, recherche, centre de notifications. Rangée horizontale des Petits mots, non lus avant les lus, accès à l'écriture et à la vue globale Reçus/Envoyés. Bouton global « Écrire à quelqu'un » : choisir le contact et le canal, sans navigation inutile. Les nouvelles activités sont regroupées par relation et distinguées par type, puis favoris privés, prochains moments partagés et petite carte vers Découvrir. Ordre prédéfini adaptatif selon les contenus ; certaines sections sont masquables individuellement, avec accès pour les réafficher. Les accès essentiels et alertes de sécurité restent disponibles. Aucun fil public ni classement social.

Variantes : sans relation, une relation, plusieurs relations, aucun nouveau contenu, retour après longue absence, restauration partielle. L'Accueil ne doit ni télécharger tous les médias ni charger tous les modules. Les entrées ouvrent directement le contenu autorisé ; le Chat reste accessible à tout instant depuis les destinations principales. Le centre de notifications couvre invitations, événements significatifs, informations officielles et sécurité, sans recopier la boîte de réception. Filtres et marquage comme lu distinct de la lecture du contenu associé ; durée d'historique à définir.

## 7. Parcours 6 — Vie de l'espace partagé

L'onglet Espaces liste les relations actives, les favoris privés et les invitations, avec recherche, tri alphabétique ou activité récente, et accès aux archives. Un appui sur une relation ouvre son espace, non la conversation. Le profil du contact est distinct de l'espace, avec accès mutuels.

L'espace présente un en-tête illustré personnalisable et réductible, accès immédiats aux trois canaux, modules actifs et fil d'activités limité aux événements importants. Le nom commun, le thème, la couverture photo, l'ordre des modules et la date symbolique facultative sont modifiables selon les droits communs ; informer l'autre des changements. Réduction de l'en-tête individuelle recommandée. Les favoris, fonds personnels, notifications et masquages n'affectent pas l'autre. Navigation globale conservée, raccourcis contextuels sans deuxième barre inférieure.

Souvenirs est activé automatiquement. Les autres modules gratuits sont activables librement par un participant, avec information dans le fil uniquement. Le masquage individuel est réversible dans la gestion des modules. L'archivage commun d'un module contenant des données nécessite accord mutuel ; chaque participant peut le réactiver librement si la relation et les droits restent actifs. Ne pas assimiler archivage et suppression définitive. Les futurs modules commerciaux gardent les règles de droits propres à la vision produit ; pas de paiement ou architecture commerciale anticipée. Une relation terminée ou bloquée ne permet pas la réactivation isolée de ses modules. Les notifications de relation disposent d'un réglage global et d'exceptions par type.

## 8. Parcours 7 — Chat et médias

### Liste et conversation

Liste globale rapide, recherche, non lus et favoris des espaces. Les épingles personnelles de conversations dans cette liste sont distinctes des messages épinglés en commun dans une conversation. Ouverture directe de la conversation depuis Chat ; depuis l'Accueil, accès aux nouveaux messages ou choix d'écrire. Avatar et action dédiée permettent de rejoindre l'espace ; profil accessible séparément. En-tête compact, bulles lisibles, champ de rédaction stable avec clavier, pièces jointes. Fond personnel prédéfini ou photo, possibilité d'utiliser le thème commun. Pas de transfert natif de messages vers d'autres relations.

Texte, emojis, photos, vidéos et documents dès lancement. Réponses à un message, réactions avec tous les emojis, copie, enregistrement privé, épinglage commun, partage direct d'un élément de l'espace et recherche. Le menu contextuel respecte les droits de l'auteur et permet de signaler. Un contenu cité ou enregistré ne doit pas survivre artificiellement à sa suppression pour tous. Modification par l'auteur pendant 15 minutes après envoi effectif, indication « Modifié ». Suppression pour tous sans limite de durée, indication neutre « Message supprimé », y compris depuis les archives autorisées. Suppression personnelle distincte, définitive après confirmation et sans effet sur la copie légitime du contact.

### Transmission et reprise

Brouillon sauvegardé, rédaction hors connexion, file d'envoi persistante. Afficher uniquement les états établis : brouillon, en attente, transmission en cours, envoyé (acceptation durable serveur), distribué (confirmation par appareil destinataire autorisé), lu (conditions réciproques satisfaites), échec ou résultat incertain. Un accusé push ne prouve pas une distribution. L'indicateur de rédaction est activé par défaut, désactivable globalement ou par relation et temporaire. Pas d'appel réseau à chaque frappe. Réponses rapides aux notifications Chat sous réserve des garanties qualifiées.

### Médias

Proposer une qualité photo optimisée par défaut et une option « qualité originale ». Ces choix suivent les [règles des médias](project-overview.md#75-médias), notamment le retrait des métadonnées EXIF et GPS. Les paramètres de téléchargement distinguent Wi-Fi, réseau mobile et types de médias. Expliquer avant l'envoi la différence entre média ordinaire et vue unique, commune aux appareils et sans conservation interne ni export. Des captures restent possibles. Informer des captures détectées de manière fiable selon les possibilités qualifiées. Les miniatures sont protégées et les vidéos sont chargées progressivement, sans lecture automatique. Les formats, tailles, quotas, reprises et règles de consommation de la vue unique restent à qualifier. Les médias et références supprimés ne restent pas consultables dans les autres écrans.

**Après lancement :** messages vocaux (appui maintenu ou démarrage/arrêt, verrouillage de l'enregistrement), GIF et stickers. Appels audio/vidéo hors V1. Les documents joints et l'envoi de photos ne sont pas conditionnés à ces évolutions.

## 9. Parcours 8 — Lettres et correspondance

Deux modes globaux : par courrier et par correspondant. Dossiers Reçues, Envoyées, Brouillons ; favoris privés, archivage individuel, filtres et recherche. L'enveloppe d'une nouvelle lettre peut être ouverte avec une courte transition désactivable ; aucune attente artificielle. La lecture est immersive, avec accès à la réponse par lettre ou au Chat. L'affichage réel du contenu, et non de l'enveloppe, du push ou du centre de notifications, constitue la consultation. La transmission de l'accusé respecte la réciprocité.

L'éditeur riche propose sujet facultatif, tailles, couleurs, alignements, polices, styles, paragraphes, listes, papiers à lettres prédéfinis dès V1, photos intégrées au texte, pièces jointes compatibles et partage d'éléments de l'espace. Signature personnelle facultative et réutilisable. Aperçu avant envoi. L'expéditeur définit le rendu ; les adaptations nécessaires à l'accessibilité du lecteur restent possibles. L'étude de l'éditeur doit préserver la liberté d'écriture tout en maîtrisant performance, batterie, sécurité, portabilité du format et cohérence Android/iOS. Pas de choix de bibliothèque ni de limite arbitraire avant essais représentatifs.

Sauvegarde automatique chiffrée et synchronisation des brouillons ; conserver les versions conflictuelles non fusionnables. Rédaction hors ligne et transmission différée selon les autorisations. Réponse liée à la lettre précédente sans reproduction automatique de tout son contenu. Réactions avec tous les emojis, favoris privés, action de conservation dans Souvenirs communs distincte. Modification pendant 15 minutes après envoi effectif indépendamment de la lecture ; suppression pour tous sans limite de durée. Une référence vers une lettre supprimée ne dévoile plus son contenu. Aucune expiration automatique des lettres. Envoi programmé, impression et export PDF après lancement ; les mécanismes nécessaires aux droits des utilisateurs restent prévus dès qu'applicables.

## 10. Parcours 9 — Petits mots

Une attention privée destinée à une relation existante, et non une story destinée à une audience. Accès depuis la rangée de l'Accueil, la vue globale Reçus/Envoyés et l'espace. Plusieurs petits mots actifs possibles, avec protections anti-abus. Les non lus précèdent les lus, qui restent visibles jusqu'à expiration. Consultation volontaire sans défilement automatique. Notification immédiate selon préférences. Réactions avec tous les emojis ; réponse par Petit mot ou Chat, sans obligation de réciprocité.

Éditeur graphique : texte (300 caractères), illustrations, photos personnelles, couleurs et composition à positionnement libre. L'étude technique doit permettre une expérience créative satisfaisante, notamment déplacement, redimensionnement, rotation et ordre des éléments (orientations ergonomiques à qualifier). Aperçu avant envoi. Aucune suggestion de texte, ni génération automatique. Les ressources et formats doivent rester durables, légers, accessibles et indépendants de l'éditeur retenu. Les dimensions, limites de composition et alternatives aux gestes seront étudiées lors de la réalisation.

La vue distingue contenu non lu, consulté, expiré et supprimé. L'échéance et les actions d'édition et de suppression suivent les [règles des Petits mots](project-overview.md#74-petits-mots). La présentation de l'échéance et la reprise après lecture hors ligne doivent respecter la confidentialité de la lecture.

Avant l'envoi, expliquer la possibilité de conservation commune. Depuis un Petit mot actif, l'action de conservation indique clairement sa destination dans Souvenirs et informe l'auteur. Le droit de l'auteur à la suppression pour tous subsiste pour les copies conservées après expiration. Les points d'accès à cette action restent à définir selon les [règles de conservation](project-overview.md#94-souvenirs-et-contenus-temporaires). Les références expirées ou devenues inaccessibles affichent un état neutre.

## 11. Parcours 10 — Modules partagés

### 11.1. Souvenirs : mémoire de la relation

Module central de toute relation, activé automatiquement. Accès depuis l'espace et raccourcis naturels depuis le Chat, les Lettres et les Petits mots. Il complète les historiques complets de correspondance sans les dupliquer. Quatre dimensions : Notre histoire (durée, statistiques, événements fondateurs), moments partagés (chronologie et albums communs personnalisables), correspondances conservées (messages, lettres, petits mots), dates importantes. Rubrique facultative « Ce jour-là », sans pression d'engagement. Rétrospective annuelle après V1.

Créer un souvenir directement (titre, texte, photos, vidéos, date libre, lieu volontaire si pertinent, albums) ou conserver un contenu de correspondance ou une référence à un autre module. Quelques repères fondateurs automatiques, dont la rencontre et la première lettre, respectant les autorisations et suppressions ; pas de sauvegarde automatique intégrale des conversations. Les deux participants peuvent modifier les souvenirs créés directement, avec attribution des changements, et retirer librement un souvenir de la collection commune. Retirer d'un album, retirer de la collection et supprimer le contenu original sont des actions distinctes. Ne jamais donner le droit de réécrire une contribution originale d'autrui. Réactions ; partage dans Chat pour en parler, sans système de commentaires parallèle.

Distinguer à l'écran favoris privés, copies personnelles légitimes des archives, épingles communes, souvenirs communs et contenus originaux. Les actions de retrait d'un album, de retrait de la collection commune et de suppression de l'original exposent leurs conséquences respectives. [Souvenirs et contenus temporaires](project-overview.md#94-souvenirs-et-contenus-temporaires)

Notre histoire présente des statistiques agrégées au service de la relation (durée, messages et lettres échangés, souvenirs, dates repères ; autres indicateurs à définir lors du module). Pas de score de relation, classement, comparaison de contribution, temps moyen de réponse ou streak. Définir les règles de comptage, suppression, expiration et historique partiel sans créer une fuite de données privées ni de lectures masquées. Éviter la télémétrie comportementale ; les statistiques techniques facultatives du produit restent distinctes. Export des albums après V1.

### 11.2. Films et séries

Collection globale unique et plusieurs listes personnalisables. Ajouter par recherche dans un catalogue externe ou saisie manuelle ; les données existantes restent consultables en cas d'indisponibilité du fournisseur. Fiche avec informations utiles, état commun de visionnage et progression individuelle, saison et épisode pour chacun, note et avis facultatifs de chaque participant. Un film déjà vu par l'un peut rester à regarder ensemble. Partage direct dans Chat, association facultative à un événement du Calendrier dès V1. La suppression d'une référence de liste ne doit pas nécessairement supprimer l'œuvre de la collection. Règles exactes de statuts, édition, retrait et données externes à définir lors du module. Aucun fournisseur choisi ; ne pas lui communiquer inutilement les préférences privées.

### 11.3. Listes partagées

Créer plusieurs listes personnalisées : simples, à cocher, de tâches. Titre, organisation et éléments, description selon besoin ; attribution facultative à l'un ou aux deux, échéance et rappels facultatifs. Chacun choisit personnellement d'afficher ou masquer les éléments terminés. Les deux peuvent modifier et supprimer listes et éléments avec indication des modifications. Confirmer les suppressions importantes ; ne pas confondre suppression d'une liste et archivage du module. Duplication et modèles personnalisables. Le partage d'une référence dans la correspondance reste soumis aux droits. Privilégier l'ajout rapide, la lisibilité et la réorganisation plutôt qu'une gestion de projet complexe. Les conflits non fusionnables ne détruisent pas silencieusement les versions.

### 11.4. Calendrier

Vues Mois et Agenda, création directe d'événements communs. Titre, date, horaires, événements toute la journée ou sur plusieurs jours, description, lieu ou lien facultatif. Réponse individuelle facultative : présent, absent ou peut-être. Répétitions quotidiennes, hebdomadaires, mensuelles et annuelles. Rappel suggéré en commun, modifiable individuellement. Les deux participants peuvent modifier ou supprimer un événement, avec information de l'autre. Association facultative à un film dès V1 ; autres liens éventuels selon les modules. Afficher l'heure locale sans modifier l'instant de référence ; dates civiles sans heure et événements récurrents gérés distinctement. Politique précise des exceptions aux récurrences à définir (proposition : occurrence, occurrence et suivantes, série entière). Intégration aux calendriers du téléphone après V1.

### 11.5. États des modules

Chaque module dispose d'états disponible, actif, archivé et éventuellement masqué individuellement, avec accès aux données autorisées, distinction entre masquage et archivage, restauration sans ressusciter des contenus supprimés, et explication des actions destructives. Le hors-ligne complet des modules n'est pas exigé au lancement ; les données disponibles localement et encore autorisées sont consultables, les contributions locales doivent rester protégées. Ne pas charger tous les modules à l'ouverture d'un espace. Les règles précises des droits sur les données collaboratives, de l'archivage, des activités et des conflits sont étudiées par module ; pas de moteur universel anticipé.

## 12. Parcours 11 — Profil et préférences

Depuis l'avatar d'Accueil : profil personnel, bouton modifier, lien explicite « Mon profil public » (libellé adapté si privé), lien d'invitation et principaux réglages accessibles immédiatement. Prévisualiser selon trois audiences : utilisateur extérieur, personne ayant le lien, contact. Appliquer les mêmes règles effectives que pour la consultation réelle. Pas de statistiques publiques de popularité.

| Groupe                      | Réglages et destinations                                                                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identité et confidentialité | Profil, public/privé, audiences par champ, présence/dernière activité, demandes de contact, accusés, indicateur de rédaction, comptes bloqués, lien personnel           |
| Notifications               | Global, types d'activité, exceptions par relation, aperçus, sons et vibrations, notifications officielles et sécurité                                                   |
| Apparence                   | Mode clair, sombre ou système du thème signature, taille de texte supplémentaire, fonds du Chat, animations, retours haptiques désactivables, accompagnement contextuel |
| Données et stockage         | Téléchargements par réseau/type, qualité d'envoi, économie de données, cache, téléchargements locaux, stockage distant et détail par relation                           |
| Langues et accessibilité    | Langue de l'interface, langues du profil, réglages système et adaptations complémentaires                                                                               |
| Compte et sécurité          | E-mail, mot de passe, appareils, clé de récupération, sauvegardes, sécurité, déconnexion, désactivation et suppression                                                  |
| Aide et informations        | Signalements, communications officielles, assistance, conditions, confidentialité, licences et version                                                                  |

Pas de recherche dans les paramètres en V1. La confidentialité et l’organisation personnelles sont synchronisées. La langue de l’interface et l’apparence sont propres à l’installation et utilisables hors ligne. Distinguer visuellement les choix personnels et ceux qui affectent l’espace commun. Fonds du Chat personnels ou reprise du thème commun. Respect de l’accessibilité même lorsque le style d’une lettre est défini par l’expéditeur. [Langue de l’interface](project-overview.md#141-langue-de-linterface)

À la première ouverture, l'application suit l'apparence du système. Le choix d'apparence est conservé localement pour chaque installation, sans synchronisation serveur. L'application utilise ce choix dès le lancement, avant l'authentification. [Thème général signature](design-system.md#21-un-thème-général-signature)

Les réglages présentent l'effet des accusés réciproques, de l'indicateur de rédaction et des exceptions par relation. Pour les aperçus, l'utilisateur choisit entre expéditeur et contenu (par défaut), expéditeur et catégorie, ou masquage de l'expéditeur et du contenu. L'interface distingue ce réglage du repli générique lorsque le déchiffrement est impossible. Les options de sons et les alertes sensibles restent accessibles séparément. [Règles de notification](project-overview.md#10-notifications-et-états-de-communication)

La vue de stockage présente l'usage local et distant, global et par relation, en distinguant données durables, caches régénérables et téléchargements récupérables. Le nettoyage manuel explique ce qui peut être retiré et le mode économie de données précise les transferts réduits. Si le quota distant bloque un nouveau média, la rédaction et les échanges textuels restent accessibles. Afficher l'effet réel sur la sauvegarde et distinguer une sauvegarde incomplète d'une réussite. [Gestion du stockage et quotas](project-overview.md#164-stockage)

## 13. Parcours 12 — Compte, sécurité et récupération

Les parcours distinguent accès au compte, autorisation de l'appareil, récupération cryptographique et restauration. Les préconditions et effets durables suivent les [règles de récupération](project-overview.md#12-appareils-sauvegardes-et-récupération) et les [exigences de sécurité de l'archive](../security/encrypted-archive-and-recovery.md).

| Parcours                     | Étapes et résultat utilisateur                                                                                                                                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connexion ordinaire          | Renouvellement transparent en usage régulier. E-mail/mot de passe lors d’une nouvelle authentification, dont après 30 jours d’inactivité de l’appareil, puis reprise du dernier écran autorisé                                                           |
| Premier appareil             | Inscription liée au premier appareil, e-mail vérifié, session et nouvelle vérification du secret dérivé selon contrat, initialisation puis confirmation de sauvegarde                                                                                    |
| Nouvel appareil              | Authentification, validation du lien e-mail temporaire à usage unique lié à la demande et autorisation individuelle, puis accès au coffre, déverrouillage local et restauration progressive selon les conditions requises ; aucun ancien appareil requis |
| Sixième appareil             | Limite de cinq explicitée, choix de l'appareil à remplacer, vérifications avant remplacement effectif, avertissement sur données non synchronisées ; aucune révocation prématurée                                                                        |
| Perte totale                 | Parcours explicite, récupération cryptographique et activation sécurisée réussies, révocation systématique de tous les anciens appareils, alerte                                                                                                         |
| Mot de passe oublié          | Reset par e-mail, anciennes sessions et preuves temporaires invalidées, coffre et confiance locale préservés. Afficher l’accès limité, puis les moyens cryptographiques utilisables et l’état du réenveloppement                                         |
| Ancien mot de passe retrouvé | Autorisations requises, ouverture locale de l’ancien coffre, nouvelle protection avec le mot de passe courant                                                                                                                                            |
| Aucun moyen cryptographique  | Attendre en état limité ou réinitialiser explicitement l'identité après vérifications et avertissement de perte irréversible ; ne jamais présenter la réinitialisation comme une restauration                                                            |
| Changer mot de passe         | Réauthentification, protection du coffre cohérente, autres sessions et appareils conservés. Révocation distincte                                                                                                                                         |
| Changer e-mail               | Vérification du mot de passe et nouvelle adresse ; ancienne adresse conservée jusqu'au succès, politique d'alerte à préciser                                                                                                                             |
| Révoquer                     | Choisir un appareil ou tous les autres, confirmation et réauthentification, interruption des futurs accès selon modèle ; aucune promesse d'effacement distant des copies                                                                                 |
| Déconnexion                  | Contrôler la synchronisation, avertir avant effacement et permettre d’annuler. Distinguer déconnexion confirmée, en attente hors ligne et résultat serveur inconnu                                                                                       |

Une session expirée ou réinitialisée invite à s’authentifier sans effacer les données locales. Après un reset, le compte et le coffre affichent chacun leur état. Une déconnexion hors ligne peut être mise en attente ou conduire à un effacement local volontaire séparé, avec place distante encore occupée jusqu’à confirmation serveur.

Écran « Compte et sécurité » : état factuel de la confirmation de sauvegarde de la clé (pas de score ni de garantie qu'elle est encore accessible), compte, appareils, sauvegardes, activité de sécurité, déconnexion, suppression. Clé affichable selon autorisation, copie volontaire et export sécurisé à qualifier ; rappel uniquement dans cet écran. Remplacement d'une clé perdue/compromise depuis un appareil disposant des secrets et autorisations, nouvelle protection effective avant annonce de réussite, limites des anciennes copies explicitables. Ne jamais produire par défaut une copie en clair dans un répertoire public. Les méthodes exactes restent aux spécifications de sécurité.

Liste des appareils : nom automatique personnalisable, modèle, système, date d'ajout, dernière activité connue, appareil actuel, nombre autorisé sur cinq. Historique et alertes de sécurité pour événements sensibles, sans être masqués par le silencieux d'une relation. Vérification facultative d'un contact par code/QR comparé indépendamment ; alerte explicite si identité durable change, ancien statut de vérification invalidé. Ce QR ne sert pas à associer un appareil (reporté). Protection de l'aperçu du sélecteur d'applications selon référence et capacités qualifiées ; verrouillage local biométrique après V1.

Sauvegardes : date, taille, état de la dernière réussite, données restant à sauvegarder si identifiables, sauvegarde automatique quotidienne conditionnelle et manuelle, option Wi-Fi. Préserver la dernière sauvegarde valide ; les changements récents durablement synchronisés doivent être récupérables sans attendre la prochaine sauvegarde. Restauration progressive seulement après autorisations requises, indicateur de progression, données en cours de récupération, manquantes ou indisponibles distinguées ; aucune recréation d'identité si état partiel. Pas de promesse de restauration de données jamais sauvegardées ou synchronisées. Respect des suppressions, expirations et révocations actuelles. Ne pas réintroduire des sessions ou secrets éphémères consommés comme actifs. Les qualifications Android/iOS, archive durable et blocages de production demeurent à satisfaire.

## 14. Parcours 13 — Situations particulières

### Fin, blocage et reprise de relation

Depuis profil, espace ou correspondance, actions distinctes « Mettre fin à la relation », « Bloquer », « Signaler ». Fin unilatérale, confirmation des conséquences, nouveaux échanges interrompus, modules archivés, copies légitimes conservées. Information dans l'espace et centre d'activités, sans push. Archives accessibles depuis Espaces et filtres Chat/Lettres, masquage individuel réversible sans suppression ; actions collaboratives interdites en archive. Les droits résiduels de suppression de ses propres contenus restent possibles sans restaurer la relation ni déclencher de harcèlement par notification.

Blocage immédiat, sans justification ni notification dédiée, pas de signalement imposé. Interdire recherches (y compris identifiant exact), liens, suggestions, favoris/historique, présence et nouvelles interactions entre les personnes ; invalider les invitations et envois non encore acceptés incompatibles. Les copies légitimes demeurent accessibles. Déblocage ne recrée pas une relation ; il permet une nouvelle invitation sous réserve des autres restrictions. Nouvelle acceptation mutuelle : restaurer automatiquement l'espace existant, sans recréer de relation historique concurrente, sous réserve des conditions cryptographiques, commerciales et de sécurité ; ne restaurer aucune copie supprimée, expirée ou devenue inaccessible. Réconcilier les divergences légitimes sans ressusciter une suppression.

La réactivation de l'espace et le traitement des modules ont des conséquences distinctes. Les états des modules à reprendre et la conservation des masquages individuels restent à préciser. [Points ouverts de la reprise](project-overview.md#annexe-a--points-ouverts-à-traiter-avant-leur-mise-en-œuvre)

### Signalement, sanctions et modération

Choisir un motif, sélectionner volontairement le contenu signalé et un contexte limité, prévisualiser exactement les preuves et confirmer leur transmission séparée à la modération. Proposer le blocage indépendamment. Le suivi indique si le signalement est reçu, en cours ou traité et si une mesure a été prise, dans les limites de confidentialité applicables. Les preuves, sanctions, priorités, accès résiduels et démarches suivent le [chapitre de modération](project-overview.md#13-modération-et-sécurité-communautaire).

Les utilisateurs sanctionnés reçoivent une communication officielle distincte des espaces sociaux : motif communicable, portée, durée et démarches. Accès résiduels selon sanction et règles de sécurité ; ne pas permettre d'interaction interdite. L'administration web est une destination séparée de l'application publique ; outils mobiles de modération pour personnes habilitées, 2FA administrative obligatoire, moindre privilège et audit des accès. Inventaire initial : dossiers, preuves, priorités, communications, sanctions, centres d'intérêt, journal d'audit. Détails et capacité opérationnelle à préciser avant livraison, sans ouvrir de mécanisme de recours supplémentaire non décidé.

### Désactivation et suppression de compte

Désactivation temporaire distincte : profil indisponible, interactions suspendues, données et relations préservées, réactivation sécurisée. Traitement exact des communications/invitations en attente à définir. Suppression volontaire : réauthentification et explication des conséquences, compte désactivé pendant 30 jours de rétractation, annulation sécurisée possible, suppression définitive ensuite selon règles applicables. Conserver les copies légitimes des correspondants, ancien pseudonyme et mention « Compte supprimé », sans profil actif ni nouveau droit de contact. Les modules communs et médias suivent les droits et règles d'archive ; attribution économique et données personnelles résiduelles à préciser. Les preuves de modération suivent leur politique propre. Aucun mécanisme de rétractation d'une suppression personnelle de contenu n'est créé par le délai de suppression de compte.

### Erreurs, interruptions et accessibilité

Informer discrètement de la perte réseau, des envois en attente, de la restauration et des quotas ; ne pas bloquer toute l'application quand une action locale reste possible. Si une permission ou condition cryptographique manque, expliquer l'action possible sans révéler un blocage. Protéger les données locales non synchronisées en cas de stockage plein, panne, mise à jour ou session expirée. Lors d'un résultat réseau incertain, réconcilier l'opération existante plutôt que créer un doublon. Les composants communs intègrent les besoins d'accessibilité dès leur création ; les enrichissements spécifiques restent progressifs. Tester petit écran, clavier, texte agrandi, contraste, lecteurs d'écran, gestes alternatifs et réduction des animations aux jalons concernés.

## 15. Inventaire de navigation et états à compléter

Les entrées ci-dessous représentent des familles de vues, sous-vues, dialogues et états ; elles n'impliquent pas un écran indépendant ou une implémentation dupliquée.

| Famille         | Destinations et états clés                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Accès           | Bienvenue, connexion, inscription, e-mail, initialisation, clé, profil, premier accueil, interruption                                   |
| Accueil         | Vide/actif, Petits mots, recherche globale, notifications, choix contact/canal                                                          |
| Chat            | Liste, recherche, non lus, épingles, conversation, médias, vue unique, favoris, archives                                                |
| Lettres         | Courrier/correspondant, reçues/envoyées/brouillons, enveloppe, lecture, rédaction, signature, papiers, favoris, archives                |
| Petits mots     | Reçus/envoyés global et contexte, lecture, composition, aperçu, conservation, expiration                                                |
| Découvrir       | Suggestions, intérêts, recherche/filtres, profil, favoris, historique, identifiant exact, invitation                                    |
| Espaces         | Liste/favoris, invitations, premier accueil, espace, profil contact, thèmes, modules, fil, archives, gestion de relation                |
| Souvenirs       | Notre histoire, statistiques, chronologie, albums, détail/édition, correspondance conservée, dates, Ce jour-là                          |
| Films et séries | Collection/listes, recherche externe, ajout manuel, fiche, progression, avis, événement lié                                             |
| Listes          | Liste des listes, édition, simple/checklist/tâches, attribution, échéance, modèles/duplication                                          |
| Calendrier      | Mois/agenda, événement, édition, récurrence, participation, rappels                                                                     |
| Profil          | Profil personnel, édition, trois aperçus, confidentialité, lien, notifications, apparence, langues, accessibilité, stockage             |
| Sécurité        | Compte, e-mail, mot de passe, appareils, ajout/remplacement/révocation, clé, sauvegarde, récupération, vérification de contact, alertes |
| Assistance      | Fin/blocage, signalements, sanctions, communications, désactivation, suppression/rétractation, conflits, aide, informations légales     |
| Administration  | Authentification 2FA, dossiers, preuves, sanctions, communications, intérêts, audit, outils mobiles                                     |

## 16. Périmètre et points à étudier

Le [chapitre 17](project-overview.md#17-périmètre-fonctionnel-et-évolutions) fixe le périmètre de lancement, les reports et les conditions de publication. Les éditeurs riches de Lettres et de Petits mots font partie de la V1. La qualification des gestes, formats, limites et solutions techniques interviendra lors de leur réalisation.

L'[annexe des points ouverts](project-overview.md#annexe-a--points-ouverts-à-traiter-avant-leur-mise-en-œuvre) précise les décisions et qualifications attendues avant chaque réalisation. Les maquettes définitives et les critères graphiques mesurables se précisent avec les écrans. [Réalisation progressive et validation](design-system.md#9-réalisation-progressive-et-validation)
