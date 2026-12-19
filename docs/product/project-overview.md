# Bunny Talks — Cahier des charges fonctionnel

**Version :** 2.5 — consolidation J1-A du 5 décembre 2026  
**Statut :** référence des règles métier et du périmètre V1. L’harmonisation graphique V2.4 et les orientations de J1 sont acceptées. La consolidation J1-A est définitivement acceptée.

> Créer des liens, partager des moments et construire des choses ensemble.
>
> Bunny Talks — More than conversations.

## Objet et lecture du document

Ce document définit les comportements attendus du produit, et non l'état de son implémentation. Les chapitres 1 à 16 décrivent la vision fonctionnelle ; le chapitre 17 fixe le périmètre de la première version publique (V1) et prévaut sur les anciennes listes de priorités. Les exigences de sécurité, de fiabilité et de conformité restent applicables à tout périmètre livré.

Les parcours, destinations et états d'interface sont décrits dans la [référence d'expérience utilisateur](user-experience.md). Le [design system](design-system.md) fixe les orientations graphiques. La [feuille de route](roadmap.md) fixe l'ordre du développement. Les documents d'architecture, ADR, de sécurité et de qualification restent les références pour les choix techniques et leur état réel. Les points ouverts sont recensés en fin de document ; une piste ou une proposition n'est pas une décision validée.

## 1. Identité et vision

### 1.1. Positionnement

Bunny Talks est une application sociale de découverte, de correspondance et de construction de relations à deux. Elle s'adresse aussi bien aux personnes qui souhaitent faire de nouvelles rencontres qu'à celles qui entretiennent des relations existantes, qu'elles soient amicales, affectives ou amoureuses.

Ce n'est ni une application de rencontres amoureuses, ni un réseau social public traditionnel, ni une simple messagerie. La relation, et non la popularité ou le volume des interactions, constitue le centre du produit.

### 1.2. Trois piliers

- **Découvrir :** trouver volontairement des personnes, notamment par affinités, langues et centres d'intérêt, sans réduire la rencontre à un classement.
- **Correspondre :** échanger des Lettres, des messages du Chat, des Petits mots et des médias privés.
- **Partager :** construire un espace commun, conserver des souvenirs, organiser des activités et développer des projets à deux.

### 1.3. Valeurs

La qualité des liens prime sur leur quantité. Bunny Talks respecte la liberté des utilisateurs, leur confidentialité, leur attention et la valeur de leur histoire personnelle. Il n'impose ni fil public d'actualité, ni abonnés, ni classement de popularité, ni balayage de profils conçu pour encourager une consultation compulsive, ni série quotidienne obligatoire.

L'expérience est chaleureuse, élégante, douce et reconnaissable grâce à son univers bleu et à son symbole du lapin. Le lapin participe à l'identité visuelle, sans être un assistant interactif imposé. L'application doit rester simple, fluide, légère et adaptée à un usage quotidien sur des appareils modestes. La consommation énergétique est une priorité, sans sacrifice de sécurité ou de fiabilité.

## 2. Public et plateformes

### 2.1. Public et disponibilité

La V1 est réservée aux personnes âgées de 18 ans ou plus. L'âge est déclaré à l'inscription ; des vérifications supplémentaires proportionnées peuvent être requises en cas de risque objectif. La collecte systématique de justificatifs d'identité n'est pas retenue. L'ouverture aux mineurs nécessiterait une étude et une conception spécifiques.

Le lancement est international, sous réserve de la capacité opérationnelle et de la conformité dans les territoires concernés. Aucune proximité géographique ni intention amoureuse n'est imposée. Les langues officielles de la V1 sont le français et l'anglais (§ 14).

### 2.2. Plateformes

Android et iOS bénéficient d'une parité fonctionnelle. Les solutions et conventions natives peuvent différer lorsque cela améliore la sécurité, l'accessibilité, les performances ou la simplicité. La prise en charge d'appareils anciens est recherchée dans les limites de la sécurité et de la maintenance. Les versions minimales sont définies et qualifiées dans la documentation technique. Une version web destinée aux utilisateurs est reportée ; l'administration web relève d'un besoin distinct (§ 13). Les grands écrans bénéficient d'une adaptation progressive (§ 15).

### 2.3. Utilisation hors ligne

Les données locales encore autorisées et disponibles peuvent être consultées sans connexion. Les Lettres et le Chat peuvent être rédigés hors ligne et mis en attente pour envoi lorsque les conditions réseau et d'autorisation le permettent. L'interface distingue ce qui est préparé, en attente, transmis ou en échec. Aucun contenu ne doit être perdu silencieusement ni envoyé plusieurs fois à la suite d'une reprise. Les téléchargements, synchronisations et mises à jour sont proportionnés aux besoins réels. Le fonctionnement hors ligne complet des modules n'est pas exigé en V1.

## 3. Comptes et authentification

### 3.1. Inscription

L'inscription nécessite une adresse e-mail valide, un mot de passe, un pseudonyme et une date de naissance complète non publiée. L'identifiant unique du profil est défini conformément au § 4. L'utilisateur vérifie son adresse e-mail et accepte les conditions applicables. Il choisit le caractère public ou privé de son profil ; les autres personnalisations initiales sont facultatives et peuvent être ignorées. Le parcours de sécurité comprend l'initialisation cryptographique, la présentation de la clé de récupération et la confirmation de sa sauvegarde, avec reprise cohérente en cas d'interruption (§ 12). À partir de J6, une question facultative sur la motivation peut orienter l’accueil vers les fonctionnalités disponibles, sans catégorisation publique ni restriction de parcours.

Un nouveau mot de passe exige au moins 12 points de code Unicode. De 12 à 14, il faut une majuscule, une minuscule, un chiffre et un caractère spécial. Dès 15, la composition est libre dans les bornes d’encodage du contrat. Les espaces, Unicode, phrases de passe, gestionnaires et collage sont permis. Un espace ne remplit pas à lui seul le critère du caractère spécial. Le client officiel indique les exigences restantes et contrôle les fuites après saisie complète. Une fuite connue déclenche un avertissement et une confirmation volontaire. Si le service de contrôle est indisponible, l’utilisateur peut réessayer ou poursuivre après en avoir été informé. Aucun renouvellement périodique obligatoire pour un compte ordinaire. [Contrat de politique et de confidentialité](../security/authentication-j1.md#1-représentation-du-mot-de-passe-et-politique-locale)

### 3.2. Connexion et session

La connexion ordinaire repose uniquement sur l'adresse e-mail et un mot de passe unique. Aucun numéro de téléphone, connexion Google ou Apple, ni double authentification classique obligatoire pour les comptes ordinaires n'est prévu en V1. L'autorisation individuelle des appareils reste obligatoire : elle est distincte de l'authentification de compte. La connexion se maintient pendant l’usage régulier par renouvellement transparent. Après 30 jours d’inactivité de l’appareil, une nouvelle authentification est requise et les données locales et la confiance de l’appareil sont préservées. Les notifications passives et tâches automatiques ne prolongent pas la connexion. La saisie du mot de passe est réservée à une nouvelle authentification ou à une opération sensible.

La récupération par e-mail ne constitue pas un moyen de déchiffrer les anciennes données privées. Les règles du coffre, du changement de mot de passe, des appareils et de la récupération sont définies au § 12.

### 3.3. Gestion du compte

Le changement d'adresse e-mail nécessite une session valide, la vérification du mot de passe et la validation de la nouvelle adresse. L'ancienne adresse reste active tant que le changement n'a pas abouti. Une alerte sur l'ancienne adresse est une mesure proposée ; les modalités de sécurité doivent être précisées.

Le verrouillage local facultatif est reporté après la V1. Il pourra utiliser les mécanismes de l'appareil, notamment la biométrie ou le verrouillage système, sans collecte par Bunny Talks de données biométriques. La déconnexion ne supprime pas le compte et suit les règles d'effacement local du § 12.

### 3.4. Inactivité, désactivation et suppression

L'inactivité seule ne provoque pas de suppression automatique du compte ni des historiques durables, sous réserve des obligations applicables. L'utilisateur peut désactiver temporairement son compte : son profil devient indisponible à la découverte, les nouvelles interactions sont suspendues, ses données et relations sont préservées. Une réactivation sécurisée reste possible. Le traitement des invitations et communications en attente doit être précisé.

Une suppression définitive peut être demandée depuis l'application après réauthentification et présentation de ses conséquences. Un délai de rétractation de 30 jours permet d'annuler la demande de manière sécurisée ; pendant cette période le compte est désactivé. À l'issue de ce délai, les données propres au compte sont supprimées conformément aux règles applicables. Les copies légitimes des correspondants suivent le § 9. La désactivation et la suppression sont des actions distinctes d'une sanction de modération.

## 4. Profils et identité publique

### 4.1. Identité

Chaque utilisateur possède un pseudonyme libre, modifiable sous réserve de protections contre les abus, et un identifiant unique de type `@identifiant`, suggéré automatiquement à partir du pseudonyme. L'identifiant public peut être modifié, avec un délai de 30 jours entre deux modifications. Les règles de réattribution et les protections contre l'usurpation restent à définir. Les identifiants techniques durables ne dépendent pas du pseudonyme ou de l'identifiant public.

L’identifiant comporte de 3 à 24 caractères alphanumériques ASCII en minuscules, avec des tirets entre groupes. Le `@` sert à l’affichage. La disponibilité est vérifiée pendant la saisie lorsque son format est valide. Cette indication est ponctuelle. L’unicité est garantie par le serveur et PostgreSQL lors de l’enregistrement du profil. La consultation ne réserve aucun identifiant et ne révèle aucune information du profil qui l’occupe.

Le prénom et l'affichage de l'âge exact sont facultatifs. La date de naissance complète n'est pas publiée. L'utilisateur peut renseigner volontairement son genre, sa biographie, ses langues, ses centres d'intérêt, ses favoris culturels et des sections de présentation. Le pays et la ville sont facultatifs et saisis indépendamment. Le pays est déclaré à partir d’un référentiel commun, localisé en français et en anglais, disponible hors ligne et représenté par un code stable. La ville est une saisie textuelle. Ces champs se remplissent manuellement, sans géolocalisation, permission de localisation, cartographie ni service tiers. L'utilisateur peut également indiquer des intentions sociales, par exemple amitié, correspondance, échanges culturels ou passions communes. Il n'est pas tenu de renseigner des caractéristiques physiques ou un statut amoureux.

### 4.2. Personnalisation

Le profil peut comporter une photographie, un avatar lapin personnalisable, des couleurs, une galerie, des sections et des textes de présentation. Les versions linguistiques sont décrites au § 14. Les limites de médias et les options graphiques sont définies ultérieurement en fonction de la lisibilité, de la sécurité, du stockage et des performances. L'avatar ne doit pas introduire de jeu obligatoire ou de pénalité liée à l'inactivité.

Les centres d'intérêt sont suggérés à partir d'un catalogue commun multilingue. Les utilisateurs peuvent proposer des intérêts personnalisés, normalisés et rendus recherchables après validation et déduplication, y compris entre langues.

### 4.3. Visibilité et présence

Le caractère public ou privé du profil est choisi à l'inscription et modifiable ensuite. Un profil public est éligible à la découverte selon ses réglages et autorisations. Un profil privé est accessible à ses contacts, exclu des suggestions et de la recherche générale, et peut être retrouvé par identifiant exact ou lien personnel dans les limites des autorisations et blocages. Pour les informations facultatives, les audiences sont « Tout le monde », « Contacts » ou « Personne ». Le genre, le pays et la ville sont visibles des contacts par défaut, indépendamment du choix public ou privé. Les réglages individuels de ces audiences relèvent de J6. Le profil peut être prévisualisé comme utilisateur extérieur, personne ayant le lien ou contact, selon les permissions effectives de chaque perspective.

La présence et la dernière connexion précises sont réservées aux contacts par défaut. L'utilisateur peut les masquer ou les partager plus largement. Hors relation, une activité approximative peut être affichée selon les préférences et la visibilité effective : moins d'un jour, entre un jour et moins d'une semaine, d'une semaine à moins d'un mois, ou un mois et davantage. Un état masqué ne signifie pas que le compte est inactif. Ces indications ne nécessitent ni suivi permanent ni réveil d'arrière-plan ; une synchronisation technique ne constitue pas une connexion humaine. Aucun compteur de visites publiques, de likes, d'abonnés ou de popularité n'est prévu. L'utilisateur peut désactiver les demandes de contact tout en gardant son profil visible (§ 13).

## 5. Découverte

### 5.1. Modes de découverte

La découverte combine recherche de profils, notamment par pseudonyme et selon les règles de visibilité applicables, exploration thématique sous forme de cartes et suggestions personnalisées. Les suggestions associent affinités, diversité et une part d'aléatoire, sans score public de compatibilité ni classement de valeur des personnes. Les centres d'intérêt et langues communes peuvent être mis en évidence.

Les filtres peuvent porter sur les informations volontairement rendues accessibles, notamment l'âge, le genre, les langues, les centres d'intérêt et, facultativement, la géographie déclarée. Ils ne doivent pas révéler indirectement un champ masqué. Aucune localisation continue n'est nécessaire.

### 5.2. Suggestions et visibilité

Une petite sélection renouvelée quotidiennement privilégie les intérêts communs et valorise aussi la découverte de nouveaux membres. Les comptes inactifs sont exclus des suggestions selon un seuil à définir, sans suppression du compte ni de ses relations. La recherche manuelle est indépendante de la sélection quotidienne et reste soumise aux règles de visibilité. La taille des sélections et leurs règles précises restent à définir. La découverte manuelle ne doit pas être transformée en mécanisme de balayage compulsif ou en quota commercial artificiel.

Les profils privés, indisponibles, bloqués ou soumis à une restriction de découverte ne doivent pas être proposés en violation de leurs autorisations. Aucun avantage de visibilité ou de classement ne peut être acheté (§ 16).

### 5.3. Favoris et historique de découverte

L'utilisateur peut enregistrer des profils dans ses favoris privés et retrouver les profils précédemment consultés. Ces actions ne déclenchent pas de notification au propriétaire du profil et ne créent aucun droit de contact. L'historique est conservé sans expiration automatique, effaçable individuellement ou intégralement, et les favoris restent modifiables. Ces données sont synchronisées avec chiffrement de bout en bout (§ 11). Les autorisations actuelles et les blocages priment toujours sur un accès historique (§ 9).

## 6. Relations et contacts

### 6.1. Demandes de contact

La relation résulte d'une acceptation réciproque. Le message de présentation, limité à 300 caractères et chiffré de bout en bout (§ 11), est obligatoire en découverte et facultatif via le lien personnel. Ce lien est réutilisable, renouvelable et invalidable. Il ne vaut ni acceptation ni accès à des données privées. Les règles des demandes issues d'une recherche exacte hors découverte et hors lien restent à préciser.

Le destinataire peut accepter, refuser explicitement, laisser la demande en attente, signaler ou bloquer. L'expéditeur peut annuler une demande encore en attente. Elle expire au bout de 30 jours. Le refus a un statut discret, sans notification push ni motif obligatoire, distinct de l'expiration. Une nouvelle demande après refus est possible après 30 jours, sous réserve des protections contre les abus et des autorisations actuelles.

Deux invitations croisées créent une seule relation lorsque toutes les conditions d'autorisation et d'établissement des droits sont satisfaites. Le traitement concurrent et la reprise ne créent aucun doublon. Le message de rencontre est conservé séparément dans l'histoire de la relation, selon les droits de suppression applicables, sans conversion automatique en Lettre.

### 6.2. Contacts et espace de relation

Les contacts sont réciproques. L'utilisateur dispose d'une liste consultable, d'une recherche et de favoris personnels. Aucun surnom privé de contact n'est prévu. Chaque relation possède un seul espace, avec ses trois canaux de correspondance et ses modules partagés. Les identités affichées restent rattachées aux comptes concernés.

### 6.3. Personnalisation et organisation commune

Le nom initial affiché s'appuie sur le pseudonyme du contact. Chaque participant peut modifier le nom commun, le thème, la couverture illustrée ou photographique, l'ordre des modules actifs et la date symbolique facultative. Les changements sont visibles des deux, signalés et synchronisés, sans validation à chaque modification ordinaire. Les préférences individuelles d'accessibilité priment sur les choix esthétiques communs.

Les droits d'activation, d'archivage et de suppression d'un module suivent le § 8. Les masquages, favoris et fonds de conversation personnels ne modifient pas l'organisation commune.

### 6.4. Fin de relation

Chaque participant peut mettre fin à une relation unilatéralement après confirmation des conséquences. Le correspondant en est informé dans l'espace et le centre d'activités, sans notification push. Les communications sont interrompues, les modules archivés et chaque participant conserve les copies auxquelles il a droit (§ 9). Les archives peuvent être masquées individuellement et ne permettent pas de poursuivre les interactions.

Après une nouvelle acceptation mutuelle, l'espace existant est automatiquement réactivé dès que les autorisations actuelles, les conditions cryptographiques et les droits commerciaux applicables le permettent. La reprise ne crée pas de relation historique concurrente et ne restaure aucun contenu supprimé, expiré ou devenu inaccessible. La réconciliation des éventuelles divergences des données collaboratives doit être précisée.

### 6.5. Blocage

Le blocage est immédiat, unilatéral et sans notification dédiée à la personne bloquée. Les personnes concernées ne peuvent plus se retrouver dans la découverte ni reprendre contact, y compris via l'identifiant exact, les favoris ou l'historique. Cette restriction s'applique également aux suggestions, résultats en cache, liens de profil, recherches globales et états de présence ; elle ne supprime pas les copies privées légitimes des correspondances. Les interactions existantes cessent et les modules sont archivés. Les invitations et envois en attente incompatibles avec le blocage ne peuvent plus aboutir. Le déblocage ne rétablit pas automatiquement la relation. Les anciennes copies restent régies par le § 9 ; la suppression de ses propres contenus pour tous demeure possible sans rétablissement des communications.

## 7. Correspondance et médias

### 7.1. Trois canaux distincts

Les Lettres, le Chat et les Petits mots offrent des expériences différentes mais cohérentes au sein d'une même relation. Tous les contenus privés sont chiffrés de bout en bout. Les canaux conservent leur identité, leurs règles et leurs états de consultation.

L'auteur peut modifier un message, une Lettre ou un Petit mot pendant les 15 minutes suivant son envoi effectif, indépendamment de la lecture. Les modifications sont identifiables, synchronisées et ne relancent aucun délai. Les trois canaux acceptent des réactions avec tous les émojis. Le transfert natif de messages vers une autre relation n'est pas prévu. Les références aux éléments des espaces peuvent être partagées directement dans la correspondance, dans les limites des autorisations, suppressions et durées applicables.

### 7.2. Lettres

La Lettre favorise une correspondance personnelle et soignée. Le sujet est facultatif. La présentation de la nouvelle Lettre sous forme d'enveloppe et la transition d'ouverture sont désactivables. L'enveloppe, la notification et son aperçu ne constituent pas une consultation du contenu.

L'éditeur riche propose dès V1 des polices, tailles, couleurs, alignements, styles, paragraphes, titres et listes, des papiers à lettres prédéfinis, des illustrations et des images intégrées, des pièces jointes compatibles et une signature facultative réutilisable. Un aperçu est disponible avant l'envoi. Le rendu choisi par l'expéditeur respecte les adaptations d'accessibilité du lecteur. Les brouillons sont sauvegardés et synchronisés de manière chiffrée (§ 7.6).

Les Lettres restent conservées durablement, sous réserve des suppressions autorisées (§ 9). Elles peuvent être archivées individuellement, mises en favoris privés ou volontairement conservées dans Souvenirs communs. Une réponse peut être liée à la Lettre précédente sans reproduction automatique de tout son contenu. L'envoi programmé, l'impression et l'export PDF fonctionnels sont reportés après la V1.

### 7.3. Chat

Le Chat est destiné aux échanges ordinaires et spontanés, avec l'objectif de pouvoir remplacer les SMS. La V1 prend en charge texte, émojis, photos, vidéos, documents, réactions, réponses, citations, copie, favoris privés et épinglage commun des messages. Un fond personnel prédéfini ou photographique peut remplacer le thème commun pour un seul participant. Les messages vocaux, GIF et stickers sont reportés après la V1. La recherche dans l'historique privé ne doit pas exposer un index déchiffrable au serveur.

L'indicateur de rédaction est activé par défaut, configurable globalement et par relation. Il est temporaire, ne révèle pas le texte saisi et n'impose ni transfert à chaque frappe ni traitement permanent en arrière-plan. Les services de contenus externes éventuels ne doivent pas recevoir de correspondances privées inutilement.

### 7.4. Petits mots

Les Petits mots sont des attentions privées destinées à une relation existante. Plusieurs peuvent être actifs simultanément, chacun avec sa propre échéance et sous réserve des protections anti-abus. L'éditeur graphique propose dès V1 une composition à positionnement libre, du texte limité à 300 caractères, des émojis, des illustrations et des photos personnelles. Un aperçu précède l'envoi. Aucune suggestion de texte ni génération automatique n'est prévue.

| Accusés de lecture pour la relation | Échéance de l'original                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Activés des deux côtés              | 24 heures après la première consultation effective du destinataire. Sans consultation, 7 jours après l'envoi effectif. |
| Désactivés d'au moins un côté       | 24 heures après l'envoi effectif, indépendamment de la consultation.                                                   |

Lorsque les accusés sont activés des deux côtés, les sept jours concernent uniquement un Petit mot non consulté. Une première consultation effective avant cette échéance déclenche les 24 heures après lecture. La durée totale peut ainsi approcher huit jours.

Une modification, une réaction ou une réponse ne redémarre jamais l'échéance. Le destinataire peut répondre par Petit mot ou par Chat. Les changements d'accusés en cours de vie, les consultations hors ligne et concurrentes, la preuve de première consultation et la présentation de l'échéance restent à concevoir et qualifier sans révéler un état de lecture masqué. Un contenu expiré ne redevient pas accessible.

Chaque participant peut choisir de conserver un Petit mot avant son expiration, directement dans Souvenirs communs. L'auteur est informé, sans accord préalable, et la possibilité de conservation est expliquée avant l'envoi. L'auteur peut supprimer l'original pour tous avant expiration et faire appliquer ce droit aux copies internes conservées, y compris après expiration (§ 9). Les médias à vue unique sont exclus de la conservation. Une notification, une citation ou une sauvegarde ne doit pas conserver implicitement l'original temporaire.

### 7.5. Médias

L'expéditeur peut choisir, pour les médias compatibles, entre un média conservable et un média à vue unique. Les médias ordinaires suivent les règles de conservation de leur canal et le périmètre d'export du § 9.6. Pour les photos, la qualité est optimisée par défaut et un envoi en qualité originale est possible sur demande dans les limites retenues, sans compression supplémentaire lorsque cela est possible. Les métadonnées EXIF et GPS sont retirées dans les deux cas. La qualité originale ne garantit pas une identité binaire avec le fichier source. Les téléchargements peuvent être configurés par type de média et réseau. Le chargement est progressif et les vidéos ne se lisent pas automatiquement.

La vue unique doit s'appliquer à l'ensemble des appareils du destinataire et ne doit pas être réinitialisée par une restauration. L'export et la conservation interne d'un média à vue unique ne sont pas autorisés. Les cas de consultation interrompue, de concurrence et d'expiration doivent être définis avant l'implémentation. Les captures détectables donnent lieu à l'information prévue au § 11, sans garantie d'impossibilité de copie.

Les médias privés et pièces jointes sont chiffrés localement avant envoi ; les clés de médias sont transmises dans des messages chiffrés et les miniatures sont chiffrées. L'accès aux fichiers chiffrés est contrôlé, sans URL publique permanente. La suppression des données EXIF et GPS des photographies partagées est obligatoire, y compris pour les variantes à vue unique et les dérivés concernés. Une localisation ajoutée volontairement à un souvenir reste distincte des métadonnées extraites automatiquement. Voir le [modèle de menaces, § 6.3](../security/threat-model.md#63-médias). Les formats, tailles, compression et règles de téléchargement sont à définir en privilégiant la qualité utile, la confidentialité, l'autonomie et la maîtrise du stockage.

### 7.6. Brouillons et transmission

Les brouillons privés sont sauvegardés automatiquement et synchronisés de manière chiffrée entre appareils autorisés. La synchronisation évite les transferts inutiles à chaque frappe et conserve les versions non fusionnables pour résolution explicite. Les Lettres et messages du Chat peuvent être mis en attente hors ligne dans une file persistante ; leur envoi reprend lorsqu'il est légitimement possible. Un envoi en attente ne doit pas contourner une rupture, un blocage, une révocation ou une restriction intervenue entre-temps. Les états de transmission sont définis au § 10. Une reprise après une issue incertaine doit conserver l'identité de l'opération : elle ne crée ni second envoi ni nouvelle fenêtre de modification ou d'expiration.

## 8. Espaces partagés et modules

### 8.1. Principes et périmètre

Les modules permettent de construire des activités, souvenirs et projets communs au-delà de la correspondance. Ils sont intégrés à l'espace de chaque relation. Quatre modules sont retenus pour la première version publique : **Souvenirs, Films et séries, Listes partagées et Calendrier partagé**. Notre carte et Journal partagé restent des priorités fonctionnelles après la V1 ; Jeux à deux est également reporté. Le chapitre 17 fixe le périmètre de livraison.

### 8.2. Souvenirs (V1)

Souvenirs est la mémoire centrale de la relation, accessible depuis l'espace et depuis les trois canaux de correspondance. Le module réunit l'histoire de la relation (durée, statistiques et événements fondateurs, dont la rencontre et la première Lettre), les dates importantes, une chronologie et plusieurs albums communs personnalisables, ainsi que des correspondances volontairement conservées. Une rubrique facultative « Ce jour-là » peut rappeler des moments, sans pression d'engagement. La rétrospective annuelle et l'export des albums sont reportés après la V1.

Un souvenir peut être créé directement avec titre, texte, photos, vidéos, illustrations, date libre, lieu volontaire et album, ou être issu d'une conservation explicite depuis la correspondance ou d'une référence à un autre module. Les deux participants peuvent modifier les souvenirs créés directement dans le module, avec attribution des changements, et retirer un souvenir de la collection commune. Retirer d'un album, retirer de la collection et supprimer le contenu original sont des actions distinctes. Les réactions et le partage dans le Chat permettent d'en parler sans espace de commentaires parallèle.

Les favoris privés, les copies personnelles légitimes des archives, les épingles communes, les souvenirs communs et les contenus d'origine restent distincts, sans duplication injustifiée des données. Les Petits mots conservés dans les Souvenirs communs y sont identifiés par leur auteur, date et origine. Les références et copies respectent les autorisations, l'expiration applicable et les suppressions (§ 9). Aucun média à vue unique ne peut être conservé.

Les statistiques agrégées éclairent l'histoire partagée : durée, messages et Lettres échangés, souvenirs et dates repères. Elles ne servent ni au classement, ni à la comparaison des participants, ni à un score d'engagement ou à une pression comportementale. Les règles de comptage doivent respecter suppressions, expirations, historique partiel et confidentialité des lectures.

### 8.3. Films et séries (V1)

Une collection commune regroupe les œuvres et permet plusieurs listes personnalisables. L'ajout se fait par recherche dans un catalogue externe ou saisie manuelle. Les données existantes restent consultables en cas d'indisponibilité du fournisseur. Une fiche peut présenter des informations de catalogue, un état commun de visionnage, la progression de chacun, y compris saison et épisode, et des notes et avis individuels facultatifs. Une œuvre déjà vue par l'un peut rester à regarder ensemble.

Les œuvres peuvent être partagées directement dans le Chat ou associées à un événement du Calendrier dès la V1. Retirer une référence d'une liste ne supprime pas automatiquement l'œuvre de la collection. Les statuts détaillés et les règles d'édition et de retrait restent à préciser. Aucun fournisseur externe n'est choisi ; les listes et préférences privées ne doivent pas lui être transmises inutilement.

### 8.4. Listes partagées (V1)

Plusieurs listes simples, à cocher ou de tâches permettent d'organiser activités, idées, achats, souhaits, voyages ou projets. Elles peuvent être réorganisées, dupliquées et créées à partir de modèles personnalisables. Les listes et éléments peuvent avoir un titre et une description ; une tâche peut être attribuée à l'un ou aux deux, avec échéance et rappels facultatifs. L'affichage des éléments terminés est individuel.

Les deux participants peuvent modifier et supprimer listes et éléments, avec indication des modifications et confirmation des suppressions importantes. Une suppression de liste est distincte de l'archivage du module. Les conflits non fusionnables conservent leurs versions et les références partagées restent soumises aux autorisations. L'ajout et la réorganisation restent simples.

### 8.5. Calendrier partagé (V1)

Les vues Mois et Agenda donnent accès aux événements communs. Un événement peut avoir un titre, une date, des horaires, couvrir une journée entière ou plusieurs jours, et inclure une description, un lieu ou un lien facultatif. Les répétitions quotidiennes, hebdomadaires, mensuelles et annuelles sont prévues ; le traitement des exceptions reste à définir. La réponse individuelle est facultative (présent, absent ou peut-être). Un rappel commun peut être suggéré et modifié individuellement.

Les deux participants peuvent modifier ou supprimer un événement en informant l'autre. Il peut être associé à une œuvre de Films et séries dès la V1. L'affichage de l'heure locale préserve l'instant de référence ; les dates civiles et récurrences suivent le § 14. L'intégration aux calendriers du système est reportée après la V1.

### 8.6. Notre carte (après V1)

Enregistrer volontairement des lieux à découvrir ou visités, créer des collections géographiques, préparer des voyages et associer des souvenirs, descriptions ou notes à des endroits. Aucun partage permanent de position en temps réel n'est prévu. La localisation de l'appareil, si utilisée, est facultative et limitée à une action demandée. Les informations privées associées aux lieux restent chiffrées ; le fournisseur cartographique éventuel ne reçoit que les données nécessaires à son service.

### 8.7. Journal partagé (après V1)

Construire un carnet commun dans la durée, distinct des Lettres adressées à l'autre personne. Les participants peuvent créer des entrées, rédiger des textes, ajouter photos et illustrations et organiser plusieurs carnets ou collections. Les contributions personnelles restent attribuées à leur auteur ; une modification ne doit pas être présentée comme une contribution originale d'autrui. Les conflits de modification ne doivent pas provoquer de perte silencieuse.

### 8.8. Activation, organisation et collaboration

Souvenirs est activé automatiquement dans chaque nouvelle relation. Chaque participant peut activer les autres modules gratuits, avec information dans le seul fil d'activités. Les futurs modules payants conservent leurs règles propres, notamment l'accord commun d'activation et les droits commerciaux (§ 16). Il n'existe qu'une instance de chaque type par relation, pouvant contenir plusieurs listes, albums, collections ou projets. L'ordre des modules actifs est commun et modifiable par chaque participant (§ 6).

Chaque participant peut masquer personnellement un module de façon réversible, sans le désactiver pour son correspondant ni supprimer ses données. L'archivage commun d'un module contenant des données nécessite un accord mutuel. Un participant peut réactiver un module gratuit archivé lorsque la relation et les autorisations le permettent. L'archivage conserve les données autorisées et reste distinct de la suppression définitive. La suppression commune d'un module déjà utilisé nécessite un accord mutuel, sans priver l'auteur de ses droits sur ses propres contributions. Les conséquences doivent être expliquées avant toute suppression.

Les deux participants collaborent selon les droits propres à chaque type de contenu. Les contributions et modifications importantes sont attribuées ; un historique exhaustif de toutes les modifications mineures n'est pas exigé. Les droits de modification des contenus personnels et conjointement édités doivent être précisés module par module. Les conflits et interruptions sont traités sans écrasement silencieux ni doublon.

### 8.9. Événements, notifications et cycle de vie

Les participants peuvent choisir les dates qui ont un sens pour leur relation (rencontre, voyage, anniversaire, événement personnel), notamment via Souvenirs et Calendrier. Aucune obligation d'interaction, série quotidienne ou récompense d'ancienneté n'est prévue.

Seules les activités importantes déclenchent des notifications, selon les préférences individuelles. Les activités mineures peuvent être visibles dans l'espace sans notification push. Une rupture ou un blocage archive les modules et interrompt la collaboration. Une reprise mutuelle respecte les données conservées, les suppressions, les droits actuels et les divergences éventuelles.

Les modules privés bénéficient du chiffrement de bout en bout. Ils sont chargés et synchronisés selon les besoins, sans charger tous les médias ou modules à l'ouverture d'une relation. L'ajout d'un module ne doit pas déstabiliser le socle de correspondance.

## 9. Données, historique et conservation

### 9.1. Principes

Les Lettres, le Chat, les médias conservés et les contributions durables sont destinés à être conservés sans expiration automatique. L'inactivité ne justifie pas à elle seule une suppression. Les suppressions volontaires, les contenus explicitement temporaires, les mesures légitimes de modération et les obligations applicables constituent des cas distincts.

Chaque participant dispose de sa propre copie fonctionnelle des correspondances auxquelles il a légitimement participé, sans que cela impose une duplication physique inutile. La fin de relation, le blocage, la désactivation ou la suppression du compte du correspondant ne détruisent pas automatiquement cette copie.

### 9.2. Archivage et suppression personnelle

L'archivage retire un contenu ou une relation de l'organisation active sans le supprimer. Les archives restent protégées et ne permettent pas de reprendre une interaction interrompue.

La suppression personnelle retire définitivement la copie de l'utilisateur après confirmation, sans corbeille de restauration et sans affecter la copie légitime du correspondant. Elle est propagée aux appareils et prise en compte dans les sauvegardes. Une copie volontairement supprimée ne doit pas réapparaître à l'occasion d'une synchronisation, d'une restauration ou d'une reprise de relation.

### 9.3. Suppression pour tous

L'auteur d'un contenu durable compatible, notamment un message, une Lettre ou une contribution personnelle, peut demander sa suppression pour tous sans limite de durée, y compris après lecture, rupture ou blocage. Pour les Petits mots et leurs copies conservées, les règles du § 7.4 s'appliquent. Cette opération n'est pas une nouvelle interaction : elle ne rétablit aucun contact ni droit de consultation du profil et ne doit pas devenir un canal de harcèlement par notification.

Dès la prise d'effet d'une suppression pour tous valablement acceptée, le serveur refuse tout accès ordinaire au contenu concerné, y compris sa consultation directe, sa distribution et sa récupération par les mécanismes de restauration des copies d'archive concernées. Elle se propage aux appareils concernés dès que les conditions de communication le permettent et s'applique aux copies internes dérivées, notamment dans Souvenirs, aux miniatures, citations reproduisant le texte et index de recherche. Les médias associés sont retirés dans le périmètre concerné ; les autres contenus légitimement indépendants ne sont pas supprimés arbitrairement.

Dans l'historique de correspondance, une indication neutre telle que « Ce message a été supprimé » remplace le contenu. Aucun aperçu ni média original ne doit rester accessible par cette indication. Les droits propres aux contenus collaboratifs sont définis par module ; personne ne peut supprimer arbitrairement les contributions personnelles d'autrui. Un dossier de modération légitimement constitué peut conserver ses preuves selon les règles du § 13.

### 9.4. Souvenirs et contenus temporaires

Une copie de Petit mot conservée volontairement relève des Souvenirs communs (§ 7.4). La provenance et la liaison fiable avec l'original doivent subsister au-delà de son expiration afin d'appliquer les suppressions pour tous aux copies internes. L'expiration de l'original ne détruit pas une copie volontairement conservée selon les règles applicables. Le masquage d'un module ou l'archivage d'une relation ne supprime pas le droit de consulter une copie légitimement conservée, sous réserve de ses autorisations effectives. L'accès à l'action de suppression pour tous après expiration reste à concevoir, notamment après masquage, suppression personnelle, rupture ou blocage. Cette action ne rétablit aucune communication et ne confère aucun nouveau droit de consultation.

L'original d'un Petit mot expire selon le § 7.4, même s'il a été conservé dans Souvenirs. Les médias à vue unique deviennent indisponibles après consommation de leur droit de consultation. Les droits expirés, les contenus supprimés et les restrictions de consultation doivent être respectés dans les caches, les autres écrans, les sauvegardes et les restaurations. Les autorisations et données techniques temporaires suivent leurs propres échéances. Aucune expiration automatique des conversations ordinaires n'est proposée.

### 9.5. Suppression du compte

Après suppression définitive du compte (§ 3), les correspondants conservent leurs copies légitimes et le dernier pseudonyme connu, accompagné de la mention « Compte supprimé ». Cette identité historique n'est pas un profil actif et ne doit permettre ni interaction ni accès aux anciennes informations privées du profil. La réutilisation d'un pseudonyme ne doit pas confondre deux comptes distincts. Les informations encore nécessaires à des fins légitimes (modération, obligations applicables) suivent des règles distinctes.

### 9.6. Export

L'export fonctionnel sélectif des Lettres, conversations, médias conservés, albums et souvenirs est reporté après la V1. Il vise des formats lisibles en dehors de Bunny Talks, sans transmission inutile de contenus déchiffrés à un service externe. Les médias à vue unique et données devenues inaccessibles sont exclus de l'export ordinaire. L'utilisateur est averti que les fichiers exportés ne bénéficient plus nécessairement des protections de l'application. Les mécanismes nécessaires à l'exercice des droits légaux, notamment l'accès et la portabilité, sont prévus dès qu'applicables, indépendamment de ce report.

### 9.7. Limites et fiabilité

La suppression dans Bunny Talks ne garantit pas l'effacement des captures, fichiers exportés, copies externes, données détenues par un appareil compromis ou encore présentes sur un appareil déconnecté. Les délais d'effacement physique doivent être maîtrisés et documentés. Les suppressions et expirations doivent rester effectives lors de la restauration de sauvegardes anciennes, à partir d'informations authentifiées et actuelles. Les contenus en cours de restauration dont l'autorisation actuelle ou l'état de suppression ne peut être établi restent indisponibles jusqu'à vérification. Cette règle ne constitue pas une interdiction générale de consulter hors ligne des données locales déjà légitimement disponibles. Une restauration partielle ou une donnée manquante identifiable ne doit pas être présentée comme une restauration complète.

L'historique personnel de découverte est conservé sans expiration automatique et effaçable (§ 5), sous réserve de validation des obligations applicables. Les données privées durables et les ressources techniques régénérables sont distinguées ; l'élimination d'un cache ne doit jamais provoquer la perte de données uniques. La conservation durable reste une exigence de protection autant que de fiabilité (§ 11 et 12).

## 10. Notifications et états de communication

### 10.1. Catégories et préférences

Les notifications couvrent les Lettres, le Chat, les Petits mots, les invitations, les événements de relation, les activités importantes des modules, les communications officielles et les alertes de sécurité. Elles doivent être réactives, fiables, personnalisables et économes en ressources, sans sollicitation artificielle.

Les préférences sont configurables globalement, par relation et par type de contenu. Les réglages particuliers complètent les préférences générales sans contourner les restrictions explicitement imposées par l'utilisateur ou le système. Une relation peut être mise en silencieux temporairement ou sans limite de durée ; ce réglage reste personnel et n'interrompt pas les communications.

### 10.2. Heures silencieuses et sons

Les heures silencieuses propres à Bunny Talks sont reportées après la V1. Pour cette évolution, elles restent désactivées par défaut et personnalisables selon les jours de la semaine. Pendant ces périodes, les notifications ordinaires apparaissent immédiatement, sans son ni vibration, sous réserve des capacités du système. La fin d'une période silencieuse ne déclenche pas de nouvelles alertes pour les notifications déjà présentées. Les réglages du système restent prioritaires ; la gestion précise des changements de fuseau horaire doit être cohérente avec les préférences locales.

Les Lettres, le Chat et les Petits mots ont des sons distincts, courts et désactivables, avec possibilité d'utiliser les sons système. Les préférences de son et de vibration respectent les capacités et réglages du système, à qualifier sur les deux plateformes.

### 10.3. Prévisualisations et confidentialité

Trois niveaux sont disponibles : contenu complet (par défaut), expéditeur et catégorie seulement, ou aucune prévisualisation du contenu et de l'expéditeur. Les réglages de l'écran verrouillé du système restent applicables. La prévisualisation ne constitue pas automatiquement une lecture explicite et ne doit pas contourner les règles de vue unique.

Les contenus privés destinés aux notifications sont transmis chiffrés et déchiffrés localement sur un appareil autorisé. Les services de notification ne doivent pas recevoir de contenu privé en clair. En cas d'impossibilité de déchiffrement, si une notification est présentée, elle utilise un repli générique sans divulgation du contenu privé ni perte du contenu réel. Une notification push ne constitue pas une preuve de distribution effective du contenu.

### 10.4. Présentation et réponses rapides

Lorsque Bunny Talks est en arrière-plan ou fermé, les alertes éligibles utilisent les notifications système, y compris sur téléphone verrouillé, selon les permissions, les préférences, la confidentialité et les possibilités du système. Au premier plan, des notifications internes transversales signalent les nouveaux contenus pertinents. Éviter les alertes redondantes si le contenu concerné est effectivement consulté. Le regroupement des alertes rapprochées ne retarde pas la distribution des messages. Les Lettres et Petits mots sont notifiés dès leur disponibilité selon les conditions applicables. Les activités mineures des modules ne déclenchent pas systématiquement de push. [Présentation au premier plan](user-experience.md#notifications-et-continuité-de-la-saisie)

Les réponses rapides depuis les notifications sont prévues pour le Chat uniquement. Elles bénéficient des mêmes protections et vérifications d'autorisation que dans l'application. Si ces conditions ne peuvent être satisfaites, l'utilisateur doit ouvrir l'application. Elles ne doivent pas contourner un blocage, une rupture, une révocation ou une restriction de sécurité.

### 10.5. États des contenus

| État                     | Signification                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Brouillon                | Contenu en préparation, sans demande d'envoi.                                                                             |
| En attente               | Envoi demandé, contenu pas encore accepté par le serveur.                                                                 |
| En cours de transmission | Opération de transmission en cours.                                                                                       |
| Envoyé                   | Le serveur a accepté durablement le contenu et pris en charge sa distribution ; cet événement constitue l'envoi effectif. |
| Distribué                | Au moins un appareil autorisé du destinataire a reçu le contenu et confirmé cette réception selon les règles applicables. |
| Lu                       | Le destinataire a consulté le contenu et les conditions de transmission de l'accusé sont satisfaites.                     |
| Échec                    | La transmission a échoué ou nécessite une intervention ; un résultat incertain doit être distingué d'un échec définitif.  |

Aucun état ne doit être présenté comme confirmé sans preuve appropriée. Les accusés de lecture sont authentifiés cryptographiquement et les autres confirmations privées bénéficient des protections adaptées. Le dépôt et la distribution durables fonctionnent indépendamment du push. Un accusé du fournisseur push ne prouve ni la distribution du contenu ni sa lecture.

### 10.6. Accusés de lecture et compteurs

Les accusés de lecture sont activés par défaut, avec un réglage général et des exceptions par relation. Ils sont réciproques : pour recevoir de nouveaux accusés, les deux participants doivent les avoir activés pour cette relation. Une désactivation ne modifie pas les états techniques d'envoi et de distribution ni la synchronisation des lectures entre ses propres appareils. Les transitions de réglage doivent éviter toute divulgation rétroactive non souhaitée ou divulgation indirecte d'une lecture masquée, notamment via l'expiration des Petits mots (§ 7.4). La fenêtre de modification est indépendante de la lecture (§ 7.1).

Les compteurs de contenus non lus existent par canal et relation, avec masquage possible du compteur global. Le compteur Chat indique le total de messages non lus et la boîte aux lettres indique les Lettres non lues. Les lectures sont synchronisées entre appareils et les contenus supprimés ou expirés ne maintiennent pas artificiellement un compteur. Les compteurs de navigation, listes et vues concernées, dont l’Accueil, reflètent automatiquement le même état après une modification locale confirmée ou une synchronisation.

### 10.7. Centre de notifications

Le centre intégré présente les événements récents et leur historique, avec filtres, identification des notifications non lues, possibilité de les marquer comme lues et accès aux espaces encore autorisés. Marquer une notification comme lue n'est pas nécessairement consulter le contenu associé. Les aperçus ne doivent pas survivre indéfiniment aux suppressions ou expirations. La durée précise de l'historique reste à définir.

### 10.8. Multi-appareils et alertes de sécurité

Les notifications visent les appareils de confiance autorisés et éligibles. Les notifications devenues inutiles sont actualisées ou retirées lorsque le système le permet. Gérer les jetons push par appareil, de leur enregistrement à leur invalidation, selon ses droits actuels. Les appareils révoqués ne reçoivent plus de nouvelles notifications privées ni de secrets permettant de les déchiffrer.

Les alertes de sécurité (ajout ou révocation d’appareil, récupération, changement sensible, activité inhabituelle) restent consultables indépendamment du push. Le silencieux d’une relation ne les masque pas. L’application affiche les alertes dans la langue de l’installation. Les alertes expédiées par le serveur suivent les règles de leur canal (§ 14.6). Les notifications passives ne prolongent pas la session (§ 3).

La réception temps réel, le push et la synchronisation peuvent perdre, dupliquer, retarder ou réordonner des événements. Dédupliquer entre ces voies et réconcilier automatiquement à la reprise et à la reconnexion, y compris après une période hors ligne ou un téléphone éteint. Chaque responsabilité, dont les événements, les lectures et leurs compteurs, conserve une source de référence cohérente. La réception peut être différée tant que le téléphone est hors connexion, éteint ou soumis à des restrictions du système.

Au premier plan, privilégier les connexions temps réel mutualisées et proportionnées, sans connexion par écran ni polling permanent. En arrière-plan, utiliser les mécanismes natifs adaptés en limitant les réveils, calculs, requêtes et abonnements, sans maintenir artificiellement le processus actif. Le choix du fournisseur et de l’intégration push (Expo Push Service ou APNs/FCM directement), de la synchronisation et des bibliothèques reste ouvert jusqu’au jalon concerné. [Progression et qualification](roadmap.md#j7--chat-et-médias)

## 11. Confidentialité et sécurité

### 11.1. Catégories de données

Les informations de découverte volontairement accessibles peuvent être traitées pour les recherches et suggestions autorisées. Les informations personnelles du compte (adresse e-mail, date de naissance, autorisations, appareils) et données techniques nécessaires bénéficient de protections et de restrictions d'accès appropriées. Les preuves volontairement transmises pour un signalement sont traitées séparément (§ 13). Les protections essentielles restent gratuites.

### 11.2. Chiffrement de bout en bout

Le chiffrement de bout en bout (E2EE) couvre les contenus privés : Lettres, Chat, Petits mots, messages de présentation des invitations, médias et pièces jointes, brouillons synchronisés, Souvenirs, contenus privés des modules, favoris, historique personnel de découverte et sauvegardes privées. Les clés nécessaires à leur consultation restent sous le contrôle des utilisateurs et de leurs appareils autorisés ; le serveur ne doit pas disposer, dans son fonctionnement normal, des secrets permettant de les déchiffrer directement.

Les invitations doivent être protégées même avant l'établissement d'une relation. Leur transmission ne confère aucun accès aux autres données privées du destinataire. Les abus sont traités sans consultation généralisée des contenus privés par le serveur ; le destinataire peut transmettre volontairement une preuve en cas de signalement.

### 11.3. Stockage local et métadonnées

Les historiques, brouillons, médias privés, index de recherche, caches et autres données locales privées sont protégés par un stockage chiffré. Les secrets cryptographiques locaux utilisent les mécanismes de sécurité appropriés du système. Les mots de passe, clés et contenus privés ne doivent pas apparaître dans les journaux, diagnostics ou rapports d'erreur. Les fichiers temporaires sensibles sont limités et protégés ; la déconnexion suit le § 12.

L'E2EE ne masque pas nécessairement les métadonnées nécessaires au service : identifiants de distribution, relations entre comptes, autorisations, dates techniques, volumes et informations utiles à la prévention des abus. Leur collecte, conservation et exploitation sont limitées à leur finalité. La synchronisation chiffrée des favoris et de l'historique de découverte ne rend pas invisibles au serveur toutes les requêtes de consultation. Bunny Talks ne revendique pas un anonymat complet et n'utilise pas ces données pour établir inutilement des profils comportementaux.

### 11.4. Captures et aperçus

Les captures d'écran de contenus ordinaires sont autorisées sans notification particulière à l'auteur. Pour les médias à vue unique, l'auteur est informé lorsqu'une capture est détectée de manière fiable ; les enregistrements d'écran suivent ce principe lorsqu'une détection fiable est possible. L'absence de signalement n'est pas une preuve d'absence de copie. Les possibilités diffèrent selon les systèmes et doivent être qualifiées ; aucune protection absolue contre la copie n'est promise. Les alertes ne contournent pas les blocages.

Une protection de l'aperçu dans le sélecteur d'applications est proposée, activée par défaut et désactivable. Elle est distincte du verrouillage local et dépend des capacités du système.

### 11.5. Identité cryptographique et vérification des contacts

L'identité cryptographique durable du compte est commune à ses appareils de confiance (§ 12). L'ajout d'un appareil, le renouvellement des sessions, le changement ordinaire de mot de passe et une récupération normale ne doivent pas provoquer inutilement un changement d'identité.

Un changement de l'identité durable d'un contact donne lieu à une alerte explicite, avec possibilité de vérifier manuellement sa nouvelle identité. La confirmation manuelle n'est pas systématiquement obligatoire pour continuer les échanges, mais aucune identité modifiée ne doit être acceptée silencieusement et toutes les conditions cryptographiques nécessaires restent applicables. Une vérification devenue invalide ne doit pas être conservée.

La vérification manuelle est facultative, par code de sécurité ou QR code à comparer par un moyen indépendant. Le statut de vérification doit être clair ; les codes n'exposent aucun secret privé. Ce QR code de vérification des contacts est distinct de l'association directe d'appareils par QR code, reportée après la V1.

### 11.6. Infrastructure et services externes

Bunny Talks maîtrise son propre relais de communications. Les fonctions essentielles ne dépendent pas du relais d'un fournisseur de bibliothèque cryptographique. Les services externes nécessaires à certaines fonctions (notifications mobiles, catalogues, carte ou traduction future) sont isolés et ne reçoivent que les informations nécessaires à leur prestation. Une éventuelle transmission de contenu privé en clair nécessite justification, information et consentement approprié ; elle ne doit pas être présentée comme demeurant intégralement dans le périmètre E2EE.

### 11.7. Diagnostics et statistiques

Les données techniques strictement nécessaires au fonctionnement, à la fiabilité et à la sécurité peuvent être collectées, sans contenus privés ni secrets. Les statistiques d'utilisation anonymisées sont facultatives, désactivées par défaut, soumises à consentement préalable et révocables. Un refus ne restreint pas les usages ordinaires. L'anonymisation doit être réelle ; la pseudonymisation ne suffit pas à elle seule.

### 11.8. Transparence, limites et qualification

Une documentation publique détaillée doit expliquer les garanties, leur périmètre, les protocoles, les appareils, la récupération, les métadonnées et les limites. Des synthèses des audits indépendants seront publiées lorsqu'ils auront été réalisés, avec leur périmètre, conclusions et limites, sans divulgation prématurée de vulnérabilités non corrigées.

Les appareils compromis, les copies externes, le vol de secrets et une compromission de l’infrastructure ou des mises à jour restent des risques. Dans la cible J1, le téléphone transmet uniquement un secret d’authentification dérivé. Ce secret peut être réutilisé s’il est capturé et permet des essais hors ligne, même s’il est distinct du secret d’ouverture du coffre. L’implémentation historique transmet encore le mot de passe lors de certaines opérations. Les copies déjà obtenues restent exposées aux risques de leur format et de leurs secrets. [Modèle de menaces](../security/threat-model.md#61-comptes-et-authentification)

Bunny Talks utilise des protocoles et primitives reconnus, sans algorithme cryptographique maison. Les composants et choix expérimentaux ne sont pas des garanties de production. Les références de sécurité, ADR et documents de qualification définissent les mécanismes techniques et conditions de mise en production. La qualification d'OpenE2EE, le relais propre, l'archivage durable et les autres blocages techniques de sécurité ne sont pas levés par ce cahier des charges. La simplicité et l'autonomie ne justifient jamais un affaiblissement silencieux d'une protection essentielle.

## 12. Appareils, sauvegardes et récupération

### 12.1. Distinctions fondamentales

L'accès au compte, l'autorisation de l'appareil, la récupération cryptographique et la restauration des données sont des opérations distinctes. La réussite de l'une n'implique pas automatiquement celle des autres. Une identité récupérable ne doit jamais être remplacée silencieusement.

### 12.2. Appareils de confiance

Un compte accepte jusqu'à cinq appareils de confiance simultanément, partageant une identité cryptographique durable avec des autorisations et secrets locaux propres à chaque appareil. Le premier appareil est lié à l’inscription par une preuve individuelle. Son initialisation exige l’e-mail déjà vérifié, une session valide de cet appareil et une nouvelle vérification du secret d’authentification dérivé. Les appareils en attente ont des limites propres et ne consomment pas les cinq places. Une seconde validation systématique de l'adresse déjà vérifiée n'est pas nécessaire. L'initialisation doit rester cohérente en cas d'interruption et ne jamais recréer une identité simplement parce qu'un état local est absent.

L'ajout d'un appareil supplémentaire repose sur la connexion e-mail/mot de passe, une autorisation individuelle par lien e-mail temporaire, à usage unique et lié à la demande, le déverrouillage local du coffre et la restauration/synchronisation. Aucun ancien appareil n'est requis ; aucune donnée privée n'est accessible avant les autorisations et conditions cryptographiques requises. Une alerte de sécurité est émise. L'association directe par QR code est reportée.

### 12.3. Gestion et remplacement

La liste des appareils présente leur nom suggéré automatiquement et personnalisable, modèle, système, date d'ajout et dernière activité connue, lorsque ces informations sont disponibles. L'appareil actuel et le nombre d'appareils autorisés sur cinq sont affichés. L'activité de sécurité liée au compte est consultable depuis les réglages. La dernière activité ne nécessite pas de suivi permanent ; la géolocalisation des appareils n'est pas exigée.

Si cinq appareils sont autorisés, le parcours d'ajout explique la limite et permet de sélectionner explicitement un appareil à remplacer. Pas de révocation automatique du plus ancien. Les vérifications nécessaires doivent précéder la révocation effective ; la limite de cinq et la cohérence en cas d'interruption restent garanties. L'utilisateur est averti du risque de perte de données non synchronisées sur l'appareil remplacé.

### 12.4. Révocation et déconnexion

L'utilisateur peut révoquer un appareil individuellement ou tous les autres appareils en conservant celui qu'il utilise. Ces opérations nécessitent confirmation et vérification du mot de passe selon les règles applicables. La révocation invalide les autorisations et sessions, exclut l'appareil des futures distributions et notifications privées et entraîne le renouvellement des secrets lorsque nécessaire. Une alerte de sécurité est émise. La révocation ne garantit pas l'effacement à distance des copies déjà obtenues.

Une déconnexion volontaire efface les données privées et secrets locaux du compte sur l'appareil. Avant l'effacement, l'application vérifie autant que possible la synchronisation et avertit de tout risque identifiable de perte (brouillons, envois en attente, médias, contributions, données à sauvegarder). L'utilisateur peut annuler l'opération. La place est libérée lorsque la révocation serveur est confirmée. Hors ligne ou si le résultat reste inconnu, l’application indique l’état en attente. L’utilisateur peut choisir un effacement seulement local après avertissement qu’il n’a plus la preuve de déconnexion serveur sur cet appareil. Le compte et les copies des autres appareils ne sont pas supprimés ; les fichiers exportés restent hors périmètre.

### 12.5. Mot de passe et coffre

Un seul mot de passe choisi par l'utilisateur sert à l'authentification du compte et, lorsque nécessaire, au déverrouillage local du coffre. Les mécanismes de protection de l'authentification et du coffre sont cryptographiquement distincts. Le changement ordinaire du mot de passe nécessite une réauthentification et préserve l’identité, les données, les relations, les autres sessions et appareils autorisés ; leur révocation est une action distincte. La protection du coffre doit être cohérente avec le nouveau mot de passe.

Le coffre est protégé par des mécanismes permettant une récupération à l'aide du mot de passe ou d'une clé de récupération indépendante, aléatoire et présentée à l'inscription. Celle-ci doit être conservée de manière sûre hors du seul téléphone. Elle n'est ni un identifiant de connexion ni un secret accessible en clair au serveur. Sa possession ne remplace pas les autorisations requises pour une opération auprès du service.

L'utilisateur peut afficher la clé après les vérifications requises, la copier volontairement ou l'exporter de façon sécurisée. Aucun fichier en clair dans un répertoire public ne doit être produit par défaut. Les méthodes d'export et de sauvegarde restent à concevoir et qualifier dans les références de sécurité. L'état de confirmation et les rappels figurent dans « Compte et sécurité » ; ils ne prouvent pas que la copie indépendante reste accessible. Un éventuel report de la confirmation nécessite une validation de sécurité explicite.

### 12.6. Remplacement de la clé de récupération

Depuis un appareil autorisé disposant des secrets nécessaires, l'utilisateur peut remplacer une clé perdue ou compromise après vérification de sécurité. L'ancienne clé devient inutilisable pour les futures restaurations effectuées par le service, sans perte des données ou de l'identité encore accessibles. La nouvelle protection doit être effective avant confirmation de la réussite.

Ce remplacement ne neutralise pas nécessairement une ancienne copie du coffre déjà obtenue par un tiers. Une compromission peut nécessiter un renouvellement supplémentaire des secrets ; elle ne doit pas être confondue avec un remplacement ordinaire de clé.

### 12.7. Sauvegardes et synchronisation

La synchronisation ordinaire et les sauvegardes de récupération sont conçues conjointement. Une sauvegarde automatique quotidienne est prévue lorsque des données ont changé et que les conditions le permettent. Une sauvegarde manuelle est disponible. Les changements durablement synchronisés, les sauvegardes périodiques et les données encore exclusivement locales doivent être distingués. Les changements récents durablement conservés doivent pouvoir être récupérés sans attendre la prochaine sauvegarde quotidienne ; une perte systématique des dernières 24 heures n'est pas acceptable.

Les sauvegardes privées sont chiffrées de bout en bout. Elles préservent l'identité durable, les correspondances, médias conservés, souvenirs, modules, brouillons synchronisés, favoris, historique de découverte et préférences nécessaires. Les contenus expirés non conservés, médias à vue unique consommés et données supprimées ne doivent pas être restaurés. Les sessions actives, les états de transport et les secrets éphémères consommés ne sont pas restaurés comme des états actifs ; les mécanismes nécessaires aux nouveaux échanges sont recréés selon les références de sécurité. L'archivage durable ne doit pas dépendre des formats internes d'un SDK cryptographique. Voir [archive chiffrée et récupération](../security/encrypted-archive-and-recovery.md).

### 12.8. État et consommation des sauvegardes

L'utilisateur voit la date de la dernière sauvegarde réussie, son état, sa taille et les données restant à sauvegarder lorsqu'elles sont identifiables. Une sauvegarde incomplète ne doit pas rendre inutilisable la dernière sauvegarde valide. Les états en cours, en attente, partiels ou en échec ne sont pas présentés comme une réussite complète.

Les transferts s'adaptent à leur taille, au réseau et aux ressources de l'appareil. L'utilisateur peut limiter les sauvegardes automatiques au Wi-Fi, sans interrompre les communications ordinaires. Les transferts inutiles, traitements permanents et retransmissions de données inchangées sont évités lorsque cela est sûr. Les sauvegardes en arrière-plan restent soumises aux capacités des systèmes.

### 12.9. Parcours de récupération

La réinitialisation par e-mail invalide les anciennes sessions et preuves temporaires, tout en préservant la confiance cryptographique des appareils, leurs clés locales et la publication du coffre. Le compte reste en accès limité tant que les autorisations requises et les conditions cryptographiques ne sont pas satisfaites. Un ancien mot de passe retrouvé peut être utilisé localement pour ouvrir l’ancien coffre, puis le protéger avec le nouveau mot de passe après les vérifications requises.

| Situation                                            | Comportement attendu                                                                                                                                                                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changement ordinaire de téléphone                    | Authentification, autorisation e-mail, récupération du coffre avec le mot de passe, restauration/synchronisation ; pas de révocation systématique des autres appareils.                                                                       |
| Perte de tous les appareils, mot de passe connu      | Autorisation du nouvel appareil et récupération du coffre avec le mot de passe ; application de la règle commune de révocation systématique après réussite du parcours de perte totale, définie ci-dessous.                                   |
| Mot de passe oublié, clé disponible                  | Récupération du compte par e-mail, récupération du coffre avec la clé, protection avec le nouveau mot de passe ; en cas de parcours explicite de perte totale, application de la règle commune de révocation systématique définie ci-dessous. |
| Ancien mot de passe retrouvé après reset             | Ouvrir localement l’ancien coffre avec les autorisations requises, puis le protéger avec le nouveau mot de passe.                                                                                                                             |
| Mot de passe et clé perdus, appareil encore autorisé | Récupération sécurisée si les secrets nécessaires sont disponibles et les vérifications appropriées satisfaites ; parcours à qualifier.                                                                                                       |
| Aucun moyen cryptographique valide                   | Accès au compte éventuellement récupérable par e-mail, mais anciennes données privées potentiellement irrécupérables ; choix explicite entre attendre et réinitialiser l'identité.                                                            |

Lorsque l'utilisateur choisit explicitement le parcours de perte totale, la récupération cryptographique réussie et l'activation sécurisée du nouvel appareil entraînent systématiquement la révocation de tous les anciens appareils. Une tentative échouée ne provoque aucune révocation prématurée. Le nouvel appareil est conservé, les anciens sont exclus des accès et distributions futurs, et une alerte est émise. La limite de cinq appareils de confiance, les autorisations nécessaires à la tentative, la transition d'activation et la reprise après interruption restent des exigences de conception et de qualification ; aucun accès protégé ne peut précéder l'autorisation requise. Voir [archive chiffrée et récupération, § 6](../security/encrypted-archive-and-recovery.md#6-récupération-après-perte-de-tous-les-appareils).

Si aucun moyen cryptographique ne subsiste, l'utilisateur peut attendre dans un état limité sans destruction automatique des données potentiellement récupérables, ou décider explicitement de réinitialiser son identité après vérifications renforcées et avertissement de la perte irréversible des données dépendant des secrets perdus. Les contacts sont avertis du changement d'identité selon le § 11. La réinitialisation d’identité est présentée comme irréversible et distincte de la récupération. Ses modalités relèvent de J4. Les copies légitimes des correspondants restent régies par le § 9.

### 12.10. Restauration et qualification

La restauration progresse après satisfaction des conditions d'autorisation et d'accès cryptographique requises. Elle respecte les sauvegardes disponibles, les données synchronisées, les suppressions, expirations, révocations et autorisations actuelles. L'interface distingue progression, données en cours de récupération, données manquantes et données indisponibles. Les opérations interrompues ne doivent pas corrompre les données récupérées ou créer de doublons ; la reprise doit être cohérente. L'application ne promet pas ce qui n'a jamais été sauvegardé ou synchronisé durablement.

La récupération depuis un appareil autorisé, les remplacements d'appareils ou de clé, la coordination des sauvegardes, les restaurations partielles et les situations concurrentes nécessitent des validations spécifiques sur Android et iOS. Ces parcours sont des exigences cibles, non des capacités toutes démontrées. Les détails et blocages techniques restent dans la documentation de sécurité.

## 13. Modération et sécurité communautaire

### 13.1. Principes et règles communautaires

Bunny Talks protège les utilisateurs contre le harcèlement, les menaces, discriminations, comportements prédateurs, abus et exploitation sexuels, diffusion non consentie de contenus intimes, usurpation, escroquerie, spam et contenus illicites. Les règles communautaires et conditions d'utilisation doivent être accessibles et cohérentes. Les mesures sont proportionnées, les sanctions décidées après examen humain, les signalements confidentiels et les décisions traçables. Il n'existe pas de surveillance généralisée des communications privées.

### 13.2. Signalement et protection individuelle

Un utilisateur peut signaler un compte, un profil, une photo, une invitation, un message, une Lettre, un Petit mot, un média, un contenu de module ou un comportement général. Il choisit un motif et peut apporter des informations complémentaires. Le nombre de signalements ou une accusation non vérifiée ne constitue pas une preuve de culpabilité.

Le blocage est proposé au moment du signalement mais n'est jamais imposé du seul fait de celui-ci. Il est également possible de bloquer sans signaler. Le traitement ne dépend pas du maintien d'une relation active.

L'utilisateur peut désactiver la réception des nouvelles demandes de contact tout en conservant son profil visible. Ce réglage est indépendant de la visibilité du profil, ne rompt pas les relations existantes et peut être réactivé. L'indisponibilité des demandes doit être compréhensible sans révéler d'informations privées ni contourner les blocages.

### 13.3. Confidentialité et preuves

L'identité du déclarant n'est pas communiquée à la personne signalée dans le traitement ordinaire. Le contexte peut toutefois permettre de déduire l'origine d'un signalement ; aucune garantie d'anonymat absolu n'est donnée. Les obligations applicables de communication d'informations sont prises en compte.

L'utilisateur sélectionne volontairement le contenu signalé, les médias associés, un contexte limité et les informations complémentaires utiles. Il peut vérifier précisément ce qui sera transmis avant confirmation. La transmission n'autorise aucun accès généralisé aux historiques chiffrés ni aux clés privées. Les preuves sont protégées et conservées dans un stockage distinct des correspondances privées ; leur intégrité et leur provenance sont prises en compte, et leurs accès limités aux personnes habilitées. Voir le [modèle de menaces, § 6.8](../security/threat-model.md#68-modération). Les suppressions ordinaires n'effacent pas automatiquement les preuves légitimement conservées pour un dossier.

### 13.4. Dossiers et priorités

Les signalements portant sur une même situation peuvent être regroupés après validation humaine. Chaque signalement conserve son auteur, motif, preuves, date et suivi ; il ne relève que d'un seul dossier actif simultanément. Les états des dossiers sont Nouveau, En cours de traitement, En attente et Décision rendue. Les informations complémentaires ajoutées pendant l'ouverture sont datées et attribuées. Un dossier clôturé n'est pas modifié arbitrairement ; les nouveaux faits peuvent donner lieu à un nouveau dossier référencé. Les corrections administratives sont traçables.

| Priorité | Objectif de première revue | Objectif de résolution |
| -------- | -------------------------- | ---------------------- |
| Critique | Moins de 2 h               | Moins de 24 h          |
| Haute    | Moins de 24 h              | Moins de 72 h          |
| Normale  | Moins de 72 h              | Moins de 7 jours       |
| Faible   | Moins de 7 jours           | Moins de 15 jours      |

Les situations critiques peuvent notamment comprendre des menaces graves, risques immédiats, exploitation de mineurs ou diffusion non consentie de contenus intimes. Les délais sont des objectifs indicatifs, non des garanties de disponibilité permanente ; leur faisabilité doit être établie avant lancement.

### 13.5. Examen humain et mesures de protection

Le modérateur examine les faits, le contexte, les preuves, les antécédents pertinents et les mesures déjà prises. Une sanction nécessite une décision humaine proportionnée. Des mesures automatiques temporaires et traçables peuvent protéger le service contre des risques objectifs (spam, invitations massives, automatisation, contournement de restrictions). Elles ne constituent pas une décision de culpabilité et ne doivent pas contourner l'examen humain.

Les profils accessibles à la découverte font l'objet de signalements et contrôles automatiques ciblés, sans validation préalable systématique de chaque modification. Un contenu problématique peut être retiré provisoirement lorsque nécessaire ; sa correction est possible si la situation le justifie. Le modérateur informe l'auteur des mesures et corrections attendues lorsque possible. Les communications privées chiffrées ne font pas l'objet de ces contrôles généralisés.

En cas de risque objectif qu'un utilisateur soit mineur, les interactions peuvent être temporairement restreintes pendant des vérifications complémentaires proportionnées. Un simple signalement ne justifie pas automatiquement un bannissement définitif. Un abus délibéré du système de signalement peut être sanctionné après examen humain ; un signalement non retenu ou une inquiétude sincère ne sont pas assimilés automatiquement à un abus.

### 13.6. Sanctions et accès résiduels

Les sanctions sont l'avertissement (sans durée), la restriction de fonctionnalités, la suspension temporaire et le bannissement définitif. Les durées temporaires de référence sont de 24 h, 72 h, 7 jours et 30 jours. Une sanction principale peut être accompagnée de mesures complémentaires sur des contenus ou fonctionnalités spécifiques. Les restrictions peuvent notamment viser les invitations, la découverte, la modification du profil, les communications ou les médias. Plusieurs sanctions restent individuellement identifiables ; elles ne s'empilent pas automatiquement dans le temps. L'expiration de l'une ne lève pas les autres restrictions encore actives.

Pendant une suspension complète, aucune nouvelle interaction sociale n'est permise. L'utilisateur conserve la consultation de son historique privé et de ses données personnelles déjà disponibles, la gestion de la sécurité et de ses appareils, l'accès aux communications officielles, la possibilité de contacter la modération et d'effectuer les démarches relatives à son compte. Ces accès ne permettent pas de contourner la suspension. Les restrictions légales ou de sécurité nécessaires restent applicables.

Le bannissement définitif interdit durablement la participation communautaire et ne se confond pas avec une suppression volontaire de compte. Les accès résiduels et démarches nécessaires doivent être définis spécifiquement. La prévention des contournements reste proportionnée et ne justifie pas une surveillance généralisée ou une collecte excessive.

### 13.7. Décision, information et recours

Un seul modérateur habilité peut décider d'une sanction, y compris d'un bannissement ; une validation à plusieurs n'est pas systématiquement requise. En cas de conflit d'intérêts, le dossier doit être réattribué à une personne indépendante autorisée, avec retrait des accès injustifiés. L'organisation opérationnelle doit prévoir une solution si aucune personne indépendante n'est immédiatement disponible.

La personne sanctionnée reçoit une information compréhensible sur la mesure, son motif communicable, sa portée, sa durée, ses conséquences et les démarches disponibles. Le déclarant peut suivre l'avancement et recevoir une information générale sur l'issue de son signalement, sans accéder automatiquement aux sanctions détaillées ou données personnelles d'autrui.

Un canal officiel de modération, distinct des espaces sociaux et des comptes personnels des modérateurs, permet les demandes d'informations, notifications de décisions et réponses nécessaires. Le silence ou l'absence de réponse de l'utilisateur ne constitue pas une preuve de culpabilité.

**Recours :** aucune procédure interne volontaire supplémentaire n'est prévue dans la conception initiale. La décision du 9 novembre 2026 d'écarter le recours interne remplace le délai de contestation de 30 jours antérieurement envisagé. Cette orientation reste soumise à la validation juridique des obligations applicables avant lancement ; tout mécanisme légalement requis doit être mis en place. Elle ne limite aucun droit légal de contestation. Les durées de conservation tiennent compte des démarches applicables.

### 13.8. Conservation des preuves et sanctions

| Situation                          | Durée de conservation de référence            |
| ---------------------------------- | --------------------------------------------- |
| Dossier clôturé sans sanction      | 30 jours après clôture.                       |
| Sanction temporaire                | Jusqu'à 30 jours après la fin de la sanction. |
| Avertissement                      | 30 jours après la décision.                   |
| Bannissement définitif             | 30 jours après la décision.                   |
| Historique ordinaire des sanctions | 12 mois, distinct des preuves détaillées.     |

Ces durées sont soumises aux recours et obligations légales applicables. Les éventuelles prolongations doivent être justifiées, documentées et limitées à leur finalité. L'expiration de l'historique ne réactive pas un compte définitivement banni ; seules les informations minimales nécessaires à l'application d'une sanction encore active suivent une politique de conservation distincte et justifiée. Les données administratives minimales de dossier et les journaux d'audit ne doivent pas devenir des copies permanentes des preuves.

### 13.9. Administration web et mobile

Une interface web distincte constitue l'environnement principal d'administration et de modération : dossiers, priorités, preuves, communications officielles, sanctions, droits administratifs, propositions de centres d'intérêt et informations techniques nécessaires à l'exploitation.

Des outils de modération sont également intégrés à l'application mobile pour les personnes habilitées. Leur périmètre peut privilégier les interventions rapides ; il n'est pas nécessaire de reproduire intégralement les fonctions web. L'espace administratif reste distinct de l'usage personnel et applique les mêmes contrôles et exigences de traçabilité.

La **double authentification est obligatoire pour les accès administratifs et de modération**, y compris sur mobile. Les droits suivent les responsabilités réelles et le principe du moindre privilège. Les opérations sensibles peuvent nécessiter une nouvelle authentification. Les accès aux preuves et les actions sensibles sont enregistrés dans un journal d'audit protégé en ajout seulement (acteur, action, date, ressource ou dossier, modifications importantes), conformément au [modèle de menaces](../security/threat-model.md). Les durées et protections des journaux restent à définir. Aucun accès administratif ne donne un moyen général de déchiffrer les communications privées.

### 13.10. Organisation opérationnelle et conformité

Avant lancement, des procédures adaptées aux ressources réelles doivent couvrir les situations urgentes, contenus illicites, personnes vulnérables, vérifications d'âge, mesures temporaires, décisions, preuves, demandes des autorités et recours applicables. Les obligations varient selon les territoires et doivent être validées. La modération doit évoluer avec la communauté sans surveillance cachée des communications privées.

## 14. Internationalisation et langues

### 14.1. Langue de l'interface

Le français et l'anglais bénéficient d'une couverture équivalente en V1 (interfaces, notifications, sécurité, paramètres et parcours). La langue de l’interface est propre à chaque installation, comme l’apparence. En l’absence de choix manuel, l’application suit la première langue système prise en charge, avec l’anglais en repli. Le choix manuel est conservé localement et s’applique dès le lancement, hors ligne et quel que soit le compte utilisé. Chaque appareil garde son propre réglage.

Tous les messages visibles ou annoncés utilisent la langue active de l’interface, y compris les erreurs, les messages de récupération et de démarrage et les libellés accessibles. Si la préférence de langue est indisponible, utiliser la langue du système si elle est prise en charge, puis l’anglais. Les responsabilités techniques exposent des états ou des identifiants indépendants de la traduction. Les composants de présentation reçoivent les textes localisés. Les exceptions, messages SQLite et réponses brutes du serveur restent dans les diagnostics techniques selon les règles de protection applicables et ne sont jamais présentés directement. Le lot de localisation couvrira aussi les textes provisoires déjà visibles ou annoncés dans le réglage de l’apparence.

La langue de l'interface n'impose ni la langue des contenus, ni celle des personnes découvertes, ni les formats régionaux. Les contenus originaux sont préservés.

### 14.2. Langues et profils multilingues

Chaque utilisateur peut déclarer les langues parlées ou comprises avec un niveau de maîtrise par langue, autoévalué et non certifié. La grille de niveaux reste à préciser. Les informations sont facultatives et suivent les règles de visibilité du profil. Les langues et niveaux accessibles peuvent contribuer à la découverte.

Le propriétaire peut rédiger volontairement plusieurs versions linguistiques de ses textes de présentation, biographies ou sections libres. Les informations communes (identifiants, médias) ne sont pas dupliquées inutilement. La version correspondant à la langue du visiteur peut être affichée en priorité ; les autres restent consultables. En l'absence de correspondance, une version existante est présentée sans traduction automatique. Le catalogue des centres d'intérêt identifie les mêmes intérêts indépendamment des traductions.

### 14.3. Traduction (après V1)

Aucune traduction intégrée des communications privées n'est prévue en V1 ; aucun contenu privé n'est transmis à un service de traduction dans son fonctionnement ordinaire.

Une évolution future privilégiera la traduction sur l'appareil lorsque sa qualité et son coût en ressources le permettent. Le recours externe ne sera possible qu'après information claire sur les données, prestataire, finalité et limites, avec consentement éclairé approprié. Les règles de consentement des personnes concernées par le contenu restent à définir. Le refus de transmettre un texte ne doit pas rendre son original inaccessible.

L'utilisateur pourra basculer entre l'original et une traduction clairement identifiée, sans modifier ni attribuer à l'auteur une traduction automatique. Les traductions pourront être conservées localement sous forme chiffrée pour éviter des traitements répétés, sans synchronisation systématique. Elles sont invalidées lorsque l'original est modifié, supprimé ou expiré et ne doivent pas contourner les restrictions de consultation.

### 14.4. Formats régionaux et fuseaux horaires

Les dates, heures, nombres, unités et conventions locales (dont le premier jour de la semaine) suivent les paramètres régionaux et le fuseau horaire de chaque appareil. Ils restent indépendants de la langue de l’interface. Les événements associés à un instant sont distingués des dates civiles sans heure, notamment les anniversaires. Les fuseaux de référence, récurrences et changements d'heure doivent rester cohérents ; changer de fuseau sur un appareil ne modifie pas involontairement les événements définis.

### 14.5. Qualité et évolutivité

Les interfaces acceptent des longueurs de texte différentes, caractères et conventions linguistiques appropriés ; les recherches et tris tiennent compte de ces particularités. Les futures langues de droite à gauche peuvent être anticipées sans être déclarées prises en charge en V1. Traductions, terminologie et règles communes sont mutualisées entre Android et iOS. L'application respecte la diversité culturelle et ne classe pas la valeur des personnes selon leur langue ou leur origine.

### 14.6. Langue des communications envoyées par le serveur

Le serveur peut recevoir la langue nécessaire à un message transactionnel dans l’opération qui le déclenche. Une langue transmise pour cet envoi sert au choix du message, avec l’anglais en repli. Pour une alerte émise sans demande en cours, déterminer au jalon du canal si une langue doit être conservée pour la destination. Pour le courriel, une éventuelle langue de correspondance relève de l’adresse vérifiée et son actualisation requiert une action autorisée. Le réglage de l’interface reste sous l’autorité de l’installation.

## 15. Expérience utilisateur et accessibilité

### 15.1. Identité graphique et accueil

L'expérience est chaleureuse, intuitive, fluide et accessible. [Identité visuelle](design-system.md#1-identité-visuelle)

L'Accueil suit un ordre prédéfini qui s'adapte aux contenus disponibles : Petits mots, écriture vers un contact, échanges et activités par relation, favoris, moments à venir et accès à Découvrir. Certaines sections peuvent être masquées individuellement et réaffichées. Il reste utile sans contact existant et durant une restauration partielle. Les accès essentiels et alertes de sécurité restent disponibles.

### 15.2. Navigation et interactions

La barre principale comprend, dans cet ordre, **Accueil, Chat, Lettres, Découvrir, Espaces**. Le profil et les préférences sont accessibles depuis l'avatar de l'Accueil. La barre reste disponible dans la navigation ordinaire des espaces et disparaît dans les conversations ouvertes, les éditeurs et les écrans immersifs. Chaque relation donne accès à sa correspondance, ses modules, ses informations et ses paramètres. Les liens internes ne confèrent aucun droit d'accès supplémentaire. Le retour et la réouverture préservent le contexte accessible. [Navigation et continuité](user-experience.md#navigation-et-continuité)

Les interactions similaires ont des comportements cohérents. Les actions importantes, partagées, privées, réversibles ou destructives sont clairement distinguées. Les confirmations sont proportionnées aux conséquences. Les états vides, chargements, données indisponibles, interruptions réseau, opérations en attente, erreurs et synchronisations partielles sont représentés de manière compréhensible. Une erreur technique ne doit pas être confondue avec une suppression ou une absence définitive.

### 15.3. Thèmes, mouvement et retours haptiques

La V1 propose un thème général signature unique, avec choix du mode clair, sombre ou système. Les ambiances et couvertures des espaces partagés (§ 6.3), les fonds personnels du Chat (§ 7.3) et les options créatives des Lettres et des Petits mots (§ 7.2 et 7.4) restent prévus. Les choix graphiques partagés restent soumis aux préférences individuelles d'accessibilité. [Apparence et personnalisation](design-system.md#2-apparence-et-personnalisation)

Le mode d'apparence initial suit le système. Le choix est conservé localement pour chaque installation, sans synchronisation serveur, et s'applique dès le lancement de l'application, avant l'authentification.

Les animations ponctuelles laissent les contenus accessibles sans attente artificielle. Les fonctions restent utilisables avec mouvement réduit ou désactivé. Les retours haptiques sont désactivables et toute information essentielle reste accessible par un autre moyen. [Animations et retours haptiques](design-system.md#7-animations-et-retours-haptiques)

### 15.4. Accompagnement et continuité

Les premières utilisations peuvent présenter des explications contextuelles et désactivables : différences entre les canaux, contacts, modules, personnalisation, confidentialité. L'autorisation système de notifications est demandée à la première action pertinente liée aux échanges. Aucun parcours de présentation complet n'est imposé. Les étapes indispensables à la sécurité et à la compréhension d'une opération irréversible suivent leurs propres règles.

Les interruptions ne doivent pas obliger à recommencer inutilement une action ; brouillons, envois en attente, progression, préférences et contexte de consultation sont préservés lorsque cela reste pertinent et autorisé. Aucun ancien état visuel ne doit réintroduire des données devenues inaccessibles.

### 15.5. Accessibilité

Les lecteurs d'écran, tailles de textes adaptables, contrastes, typographies lisibles, zones tactiles appropriées, libellés accessibles, navigation assistée, réduction des animations et différences de perception des couleurs sont pris en compte dès la conception des composants. Une information essentielle n'est jamais transmise uniquement par couleur, son, mouvement ou vibration.

L'application respecte les réglages système et propose des options complémentaires de lisibilité et de réduction des animations. La personnalisation d'une Lettre, d'un profil ou d'un espace partagé ne doit jamais être imposée au détriment de l'accessibilité de son lecteur. Les critères précis seront définis lors de la réalisation. [Accessibilité intégrée](design-system.md#62-accessibilité-intégrée)

### 15.6. Recherche

Une recherche globale permet de retrouver contacts, profils accessibles, Lettres, Chat, souvenirs et contenus de modules selon les droits et données disponibles. Les résultats sont organisés par nature et permettent d'accéder à leur espace. Des recherches contextuelles sont disponibles dans les espaces concernés (relation, canal, album, module, collection). Les conventions sont cohérentes. Les index privés ne sont pas déchiffrables par le serveur ; les résultats privés locaux sont distingués de la recherche de profils. Les éventuelles limites dues aux données non synchronisées doivent être compréhensibles.

La recherche dans les paramètres est reportée après la V1. Les préférences de confidentialité et d'organisation sont synchronisées ; celles propres à un appareil restent locales. Les préférences de langue suivent le § 14.

### 15.7. Écrans, plateformes et système graphique

La conception donne la priorité aux smartphones Android et iOS, sans compromis pour un futur client Web. L'adaptation aux écrans plus grands et aux tablettes est progressive et tient compte de la taille du texte, de l'espace et des zones système. Une interface tablette entièrement spécialisée n'est pas exigée en V1. [Mobile First et plateformes](design-system.md#5-mobile-first-et-plateformes)

Les éditeurs riches de Lettres et de Petits mots sont des objectifs V1. Les solutions restent à étudier et qualifier pour préserver liberté créative, accessibilité, fluidité, autonomie, sécurité, pérennité des formats et maintenabilité sur les deux plateformes.

### 15.8. Fluidité, autonomie et attention

La navigation et les interactions ordinaires doivent être réactives sur des appareils modestes. Les traitements graphiques, téléchargements, chargements bloquants, synchronisations, actualisations, mémoire et réveils de l'appareil sont limités aux besoins réels. Les performances et l'autonomie sont évaluées en usage représentatif. La recherche d'efficacité ne doit pas compromettre la sécurité ou l'historique.

Aucun mécanisme de captation artificielle de l'attention, série quotidienne obligatoire, classement de popularité ou pression à l'engagement n'est prévu. Les animations, personnalisations et notifications servent les relations, et non le temps passé dans l'application.

## 16. Modèle économique

### 16.1. Principes et gratuité

Bunny Talks cherche à financer durablement son développement, l'infrastructure, la sécurité, le stockage et la modération par des fonctionnalités complémentaires. Aucune publicité, y compris pour les comptes gratuits, et aucune commercialisation des données personnelles ou relations à des fins publicitaires. La capacité financière ne doit pas influer sur la visibilité ou le classement en découverte.

Le socle de communication essentielle reste gratuit durablement : compte, profil de base, découverte, invitations, Lettres, Chat, Petits mots, conservation des correspondances, sécurité, appareils, sauvegarde et récupération essentielles, blocage et signalement. Les limites techniques raisonnables de sécurité et de capacité ne constituent pas des quotas artificiels de communication destinés à imposer un abonnement.

### 16.2. Offre hybride

Le modèle combine achats définitifs de modules, fonctionnalités ou collections graphiques et abonnement facultatif donnant accès à des avantages supplémentaires. Certains modules restent gratuits, les autres peuvent être achetés ou inclus dans un abonnement. La répartition et les tarifs restent à définir. Les fonctions indispensables pour accéder à ses contenus personnels, les conserver ou les supprimer ne doivent pas devenir inaccessibles du seul fait de leur rattachement à un module payant ; en particulier, l'accès aux Petits mots conservés dans Souvenirs reste gratuit.

Des collections esthétiques facultatives peuvent être vendues (avatars lapins, papiers à lettres, illustrations, ambiances, fonds). L'offre gratuite doit rester suffisamment riche, agréable et accessible. Les éléments payants respectent le système graphique, l'accessibilité et les performances.

### 16.3. Droits d'utilisation et partage

Un module acheté définitivement est associé au compte acheteur et activable dans plusieurs relations, sous réserve de l'accord commun d'activation. Si un seul participant dispose d'un droit valide, les deux utilisent pleinement ce module dans leur espace commun. Cela ne confère pas au second un droit personnel d'activation dans d'autres relations.

Les achats acquis restent associés au compte malgré un changement d'appareil, une restauration ou une fin de relation. La reprise d'une relation tient compte des droits encore disponibles. Les droits commerciaux sont distincts des autorisations de sécurité : payer n'accorde aucun droit sur un contenu ou une relation non autorisés.

À l'expiration de l'abonnement, les fonctionnalités gratuites et achats définitifs restent accessibles. Les contenus créés ne sont pas automatiquement supprimés. Leur consultation et leur suppression restent possibles dans les limites des autorisations légitimes. Les possibilités d'export respectent ces autorisations et le [périmètre défini au § 9.6](#96-export). Les nouvelles opérations payantes peuvent être limitées si aucun participant n'a de droit valide. Les comportements précis sont à définir par module. Un problème temporaire de vérification commerciale ne provoque aucune destruction irréversible.

### 16.4. Stockage

Une capacité gratuite généreuse est prévue pour les médias et sauvegardes, avec des extensions payantes introduites progressivement. Les capacités, coûts, tarifs, comptabilisation du stockage partagé et modalités commerciales restent à définir. L'utilisateur peut consulter son usage local et distant, global et par relation, en distinguant données durables, caches régénérables et téléchargements récupérables. Il peut gérer ses contenus et les supprimer volontairement ; les exports fonctionnels suivent le § 9.6.

Le nettoyage du cache est automatique et manuel, sous réserve de préserver les brouillons non synchronisés, les envois en attente, les contributions uniques et les secrets nécessaires. Un téléchargement local ne peut être retiré que si sa récupération légitime est établie. Le mode économie de données réduit les préchargements et transferts non indispensables, sans compromettre la sécurité, la réception ni la conservation.

Lorsque le quota distant est atteint, les nouveaux médias qui augmenteraient l'usage de ce quota sont bloqués. Un dépassement ou l'expiration d'une capacité supplémentaire ne déclenche aucune suppression automatique de l'historique. Les échanges textuels ordinaires et protections essentielles restent accessibles sans paiement. Une sauvegarde partielle ou empêchée par un quota ne doit jamais être présentée comme réussie. Le financement durable du stockage déjà utilisé au-delà des droits reste à résoudre avant l'introduction de limites commerciales.

### 16.5. Transparence et évolutions commerciales

Les prix, droits, durée, fonctionnalités, partage et conséquences de résiliation ou remboursement doivent être présentés clairement. Aucun mécanisme artificiel de rareté, urgence, pression ou peur de perdre des souvenirs ne doit encourager un achat. La gestion des droits tient compte des deux plateformes, appareils, réinstallations et interruptions ; les obligations commerciales applicables seront vérifiées avant mise en œuvre.

La possibilité d'offrir un module ou une personnalisation à autrui est reportée après la V1. Elle doit préserver la liberté du destinataire, sans obligation de réciprocité et sans contourner les blocages.

La monétisation est introduite progressivement après le lancement, en fonction des coûts et usages. Il faut anticiper les besoins sans construire prématurément une infrastructure commerciale complexe. Les choix de tarifs et d'offre doivent tenir compte des coûts de serveur, médias, sauvegardes, services externes, développement, sécurité et modération. Aucun prix ni quota commercial n'est arrêté ici.

## 17. Périmètre fonctionnel et évolutions

### 17.1. Première version publique

La V1 est centrée sur la correspondance, la découverte, les relations et quelques modules essentiels. Les exigences de sécurité, confidentialité, fiabilité et conservation ne sont pas réduites par le choix d'un périmètre initial limité. Le tableau ci-dessous prévaut sur les anciennes listes de modules prioritaires.

| Domaine                  | Périmètre de lancement                                                                                                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comptes et profils       | Inscription, authentification, identité, profils personnalisables et multilingues, confidentialité.                                                                                                                                                                           |
| Découverte               | Recherche, exploration, suggestions quotidiennes, favoris et historique personnels, invitations.                                                                                                                                                                              |
| Relations                | Contacts réciproques, espace unique à deux, personnalisation, fin, blocage, reprise.                                                                                                                                                                                          |
| Correspondance           | Lettres et Petits mots avec éditeurs riches, Chat, médias conservables ou à vue unique, brouillons, recherche, notifications avec repli générique, états de communication, rédaction hors ligne et transmission différée (§ 7 et 10).                                         |
| Modules                  | Souvenirs, Films et séries, Listes partagées, Calendrier partagé.                                                                                                                                                                                                             |
| Sécurité et conservation | E2EE des contenus privés, y compris les invitations, vérification facultative des contacts, cinq appareils de confiance, stockage local protégé, sauvegardes, récupération, révocation, conservation, suppression et mécanismes d'exercice des droits légaux (§ 9, 11 et 12). |
| Modération               | Signalements, protections, sanctions après examen humain, administration web et outils mobiles, double authentification administrative.                                                                                                                                       |
| Expérience               | Android et iOS, français et anglais, Accueil adaptatif, cinq destinations principales, thème général signature unique avec modes clair, sombre et système, préférences, gestion de l'usage des données et du stockage, accessibilité, fluidité et autonomie.                  |

Souvenirs est activé automatiquement et chaque participant peut activer les trois autres modules gratuits (§ 8.8). Les détails de réalisation seront définis dans les spécifications associées. La [feuille de route](roadmap.md#j11--modules-et-vie-partagée) fixe l'ordre de développement des modules. Une réduction importante du périmètre validé nécessite une décision explicite.

### 17.2. Méthode de développement

Le développement procède par parcours complets de bout en bout, intégrant règles métier, serveur, contrats, sécurité, persistance, interfaces et validations. Il ne consiste pas à développer l'ensemble du backend avant les interfaces ni l'ensemble des interfaces avant le backend. Les fondations et abstractions communes répondent à des besoins identifiés. Les deux plateformes progressent de manière cohérente, avec mutualisation des contrats, politiques, ressources et tests, et recours aux solutions natives adaptées lorsque cela améliore simplicité, sécurité ou autonomie.

Le design system se construit avec les écrans de ces parcours. [Réalisation progressive](design-system.md#91-construire-le-système-avec-les-écrans-réels)

Le développement et les validations sont internes, puis le lancement est directement public, sans alpha externe ni bêta publique préalable. Les versions expérimentales et qualifications internes ne sont pas des versions de production.

### 17.3. Conditions de publication

Le lancement public est simultané sur Android et iOS, après disponibilité de toutes les fonctionnalités du périmètre V1 et réussite des validations internes correspondantes. Celles-ci couvrent la sécurité, la fiabilité des communications, les interruptions réseau, le multi-appareils, la récupération, la conservation, la stabilité, les performances, l'autonomie, la protection communautaire et les parcours utilisateurs.

Les blocages techniques de production doivent être levés et les obligations légales, réglementaires et de distribution applicables respectées. Le choix de validations internes n'annule pas ces conditions. Le [modèle de menaces, § 13](../security/threat-model.md#13-critères-avant-mise-en-production) exige notamment un audit indépendant avant une mise en production significative. Cette exigence existante et les conditions actives de l'[ADR-003](../architecture/decisions/003-open-e2ee-evaluation.md) restent applicables ; les validations internes seules ne prouvent pas l'aptitude à la production.

### 17.4. Après la V1

- Notre carte, Journal partagé et Jeux à deux.
- Version web destinée aux utilisateurs, notamment pour faciliter la correspondance sur ordinateur.
- Traduction intégrée des communications, selon le § 14.
- Association directe d'appareils par QR code (distincte de la vérification des contacts, prévue en V1).
- Appels audio et vidéo, avec confidentialité de bout en bout, fiabilité, maîtrise de l'infrastructure et des ressources.
- Messages vocaux, GIF et stickers.
- Envoi programmé des Lettres et exports fonctionnels des contenus privés, dont impression, PDF et albums. Les droits légaux restent couverts dès qu'applicables.
- Rétrospective annuelle et intégration au calendrier système.
- Heures silencieuses propres à Bunny Talks, verrouillage local et recherche dans les paramètres.
- Monétisation progressive et cadeaux à d'autres utilisateurs.
- Fonctionnement hors ligne complet des modules et expérience tablette spécialisée : évolutions non exigées en V1.
- Éventuelles conversations ou activités de groupe à long terme, sans remettre en cause l'identité des espaces à deux ; pas d'infrastructure de groupe anticipée sans besoin.

Les connexions Google/Apple, la double authentification classique des comptes ordinaires et l'ouverture aux mineurs ne sont pas retenues en V1. Leur éventuelle introduction nécessiterait une décision spécifique. Les fonctionnalités reportées ne constituent pas des engagements de date.

### 17.5. Évolutions et compatibilité

Après le lancement, le produit combine petites améliorations régulières et versions fonctionnelles plus importantes lorsque nécessaire. Les migrations préservent les comptes, identités cryptographiques, relations, historiques, sauvegardes, préférences et droits acquis. Les appareils utilisant temporairement des versions différentes sont pris en compte. Les évolutions ne doivent pas provoquer de perte silencieuse de données. La feuille de route organise les jalons, dépendances et priorités ; les modifications importantes du périmètre sont explicites.

## Annexe A — Points ouverts à traiter avant leur mise en œuvre

Cette annexe ne rouvre pas les décisions validées. Elle distingue les paramètres encore non fixés, les choix de détail et les validations nécessaires. Les points sont à traiter au moment pertinent, et non par anticipation systématique.

| Domaine et échéance                                                                     | Points à préciser ou vérifier                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Comptes — avant les parcours concernés                                                  | États d'inscription interrompue, ordre des étapes de publication et éligibilité cryptographique du profil, validation d'un éventuel report de confirmation de sauvegarde de la clé, changement d'e-mail et alerte à l'ancienne adresse, interactions en attente lors d'une désactivation, modalités de rétractation et d'effacement. Configuration du verrouillage local lors de son étude après V1.                                                                                                                                                             |
| Profils — avant découverte et modification d'identité                                   | Informations minimales visibles d'un profil privé pour un non-contact, réattribution du @identifiant et protections anti-usurpation, visibilité effective par champ, limites de galerie et personnalisation.                                                                                                                                                                                                                                                                                                                                                     |
| Découverte — avant conception des recherches et suggestions                             | Portée de l'exclusion du swipe, nombre de suggestions, définition de l'activité réelle et réglage initial de l'affichage approximatif (proposition à confirmer : activation pour les profils publics, désactivable par l'utilisateur), seuil d'inactivité des suggestions (30 jours à l'étude), règles de classement et diversité, anti-abus, comportement des favoris après changement de visibilité.                                                                                                                                                           |
| Relations — avant invitations et gestion des contacts                                   | Règle du message pour une recherche exacte hors découverte et hors lien, effets d'une désactivation, d'un blocage ou d'un changement d'autorisation entre dépôt et traitement, reprise après expiration ou refus, concurrence avec l'annulation, réconciliation des divergences collaboratives. À la reprise, distinguer les modules actifs avant rupture, les modules déjà archivés volontairement, les masquages individuels et les droits commerciaux éventuellement expirés. La réactivation de l'espace ne règle pas à elle seule le sort de chaque module. |
| Correspondance — avant les parcours concernés                                           | Consultation hors ligne et édition concurrente, coordination multi-appareils et consommation de la vue unique, formats, compression et limites de médias, conflits de brouillons et reprise après issue incertaine.                                                                                                                                                                                                                                                                                                                                              |
| Petits mots — avant conception du cycle de vie                                          | Changement d'accusés en cours de vie, consultation hors ligne ou concurrente, preuve authentifiée de première consultation et gestion de l'échéance sans fuite de lecture masquée, références dans les réactions et réponses, accès et propagation de la suppression pour tous aux copies communes après expiration (§ 9.4).                                                                                                                                                                                                                                     |
| Éditeurs — avant réalisation des Lettres et Petits mots                                 | Formats durables et portables, gestes et alternatives accessibles, polices, composition, sécurité, maîtrise de la mémoire, fluidité, autonomie et parité Android/iOS. Choix de moteur et limites après essais représentatifs.                                                                                                                                                                                                                                                                                                                                    |
| Modules — avant chaque module                                                           | Droits résiduels d'archive, conséquences d'une suppression commune, autorisations sur les collections et références, conflits, changements de récurrences, calcul des statistiques sans divulgation de données privées, choix éventuel d'un fournisseur pour le catalogue. Pour Souvenirs, vérifier si une fonctionnalité de souvenirs privés distincte des favoris et copies personnelles d'archive a été arbitrée.                                                                                                                                             |
| Conservation — avant correspondance, archives et suppressions                           | Droits résiduels de suppression lors d'une suspension ou d'une demande de suppression de compte, concurrence, effacement effectif, propagation et non-réapparition en restauration, modalités légales de conservation et de portabilité, formats d'export fonctionnel après la V1.                                                                                                                                                                                                                                                                               |
| Notifications — avant conception et qualification native                                | Priorité des réglages, durée du centre de notifications, prévisualisations, réponses rapides et actualisations multi-appareils. Fuseaux horaires pour les heures silencieuses propres à Bunny Talks lors de leur étude après V1.                                                                                                                                                                                                                                                                                                                                 |
| Sécurité — avant mise en service des parcours concernés                                 | Éligibilité cryptographique du destinataire d'une invitation et changements d'identité ou d'autorisation ; qualification E2EE (y compris invitations), intégrité de l'identité et vérification, détection des captures, protection des aperçus, minimisation des métadonnées et diagnostics ; conditions de production documentées séparément.                                                                                                                                                                                                                   |
| Appareils et sauvegardes — avant chaque parcours d'autorisation et de récupération      | Remplacement atomique, autorisation limitée à la tentative, limite de cinq et transition sans révocation prématurée, déconnexion et réautorisation, récupération depuis un appareil, export sécurisé de la clé, réponse à une compromission, coordination sauvegarde/synchronisation, restauration progressive, révocation et reprise après interruption.                                                                                                                                                                                                        |
| Modération — avant conception des outils et lancement                                   | Validation juridique de la politique de recours et conformité par territoire ; périmètre des corrections d'un dossier clôturé ; faisabilité des délais ; accès résiduels après bannissement ; procédure en cas de conflit d'intérêts ; protections et durées des journaux ; moyens de contrôle d'âge et mesures urgentes.                                                                                                                                                                                                                                        |
| Internationalisation — avant parcours linguistiques et calendrier ; traduction après V1 | Échelle des niveaux linguistiques, choix de langue de repli des profils, règles de récurrence des événements ; consentement et fournisseur d'une traduction future.                                                                                                                                                                                                                                                                                                                                                                                              |
| UX et graphisme — lors de la conception des parcours et composants                      | Comportements de personnalisation non arrêtés, critères mesurables d'accessibilité et [décisions graphiques à préciser lors des réalisations](design-system.md#10-décisions-restant-à-préciser-lors-des-réalisations).                                                                                                                                                                                                                                                                                                                                           |
| Économie — avant monétisation ; coûts à mesurer dès la conception des archives          | Capacités, coûts, attribution du stockage partagé après rupture, expiration, remboursement ou suppression de compte, répartition gratuit/payant, tarifs, quotas et protections anti-abus, financement du dépassement sans destruction d'historique, droits sur les plateformes et transition commerciale.                                                                                                                                                                                                                                                        |
| Lancement — avant publication                                                           | Périmètre détaillé de chaque parcours V1, critères mesurables de qualification, capacité opérationnelle, conformité par territoire et conditions de distribution (y compris les voies de demande de suppression de compte requises) ; satisfaction des critères de sécurité existants, dont l'audit indépendant avant une mise en production significative.                                                                                                                                                                                                      |
