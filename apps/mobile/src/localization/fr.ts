export const fr = {
  common: {
    dismiss: 'Fermer',
    retry: 'Réessayer',
    returnHome: 'Revenir à l’accueil',
    preferences: 'Préférences',
  },
  welcome: {
    slogan: 'Un petit monde où il fait bon se retrouver.',
    start: 'Commencer',
    signIn: 'Se connecter',
  },
  onboarding: {
    back: 'Retour',
    skip: 'Passer',
    next: 'Suivant',
    createAccount: 'Créer mon compte',
    progress: 'Étape {{current}} sur {{total}}',
    discover: {
      title: 'Découvrir',
      description: 'Retrouvez vos proches ou faites connaissance à votre rythme.',
    },
    correspond: {
      title: 'Correspondre',
      description: 'Discutez, écrivez des lettres et laissez-vous des petits mots.',
    },
    share: {
      title: 'Partager',
      description: 'Gardez vos souvenirs à deux et choisissez votre prochain film.',
    },
  },
  appearance: {
    title: 'Apparence',
    system: 'Système',
    light: 'Clair',
    dark: 'Sombre',
    readNotice: 'Impossible de lire l’apparence enregistrée. Réessayez dans le réglage Apparence.',
    unavailable: 'L’apparence enregistrée est inaccessible. L’application suit celle du système.',
    saveFailure: 'Impossible d’enregistrer l’apparence. Votre choix précédent reste sélectionné.',
  },
  language: {
    title: 'Langue',
    unavailable:
      'La langue enregistrée est inaccessible. L’application utilise une langue disponible.',
    saveFailure: 'Impossible d’enregistrer la langue. La langue précédente est toujours utilisée.',
  },
  errors: {
    startup: 'Bunny Talks n’a pas pu ouvrir cet écran.',
    notFound: 'Page introuvable',
  },
} as const;
