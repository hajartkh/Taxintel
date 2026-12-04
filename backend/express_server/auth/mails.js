/** Mail texts per language. Plain text only, so a name can never inject HTML. */
const MAILS = {
  en: {
    reset: (name, link, minutes) => ({
      subject: 'Reset your TaxIntel password',
      text: `Hi ${name},\n\nChoose a new password with this link. It works once and expires in ${minutes} minutes:\n\n${link}\n\nDid you not ask for this? Then you can ignore this mail: your password stays the same.\n\nTaxIntel`,
    }),
    changed: (name) => ({
      subject: 'Your TaxIntel password was changed',
      text: `Hi ${name},\n\nYour password was just changed and you were signed out on all devices.\n\nWas this not you? Then request a new password right away with "Forgot password?" on the sign-in page.\n\nTaxIntel`,
    }),
  },
  nl: {
    reset: (name, link, minutes) => ({
      subject: 'Stel je TaxIntel-wachtwoord opnieuw in',
      text: `Dag ${name},\n\nKies een nieuw wachtwoord via deze link. Hij werkt één keer en vervalt na ${minutes} minuten:\n\n${link}\n\nHeb je dit niet gevraagd? Dan mag je deze mail negeren: je wachtwoord blijft hetzelfde.\n\nTaxIntel`,
    }),
    changed: (name) => ({
      subject: 'Je TaxIntel-wachtwoord is gewijzigd',
      text: `Dag ${name},\n\nJe wachtwoord is net gewijzigd en je bent op alle toestellen afgemeld.\n\nWas jij dit niet? Vraag dan meteen een nieuw wachtwoord aan via "Wachtwoord vergeten?" op de aanmeldpagina.\n\nTaxIntel`,
    }),
  },
  fr: {
    reset: (name, link, minutes) => ({
      subject: 'Réinitialisez votre mot de passe TaxIntel',
      text: `Bonjour ${name},\n\nChoisissez un nouveau mot de passe avec ce lien. Il fonctionne une seule fois et expire après ${minutes} minutes :\n\n${link}\n\nVous n'avez rien demandé ? Ignorez ce mail : votre mot de passe reste le même.\n\nTaxIntel`,
    }),
    changed: (name) => ({
      subject: 'Votre mot de passe TaxIntel a été modifié',
      text: `Bonjour ${name},\n\nVotre mot de passe vient d'être modifié et vous avez été déconnecté de tous vos appareils.\n\nCe n'était pas vous ? Demandez tout de suite un nouveau mot de passe via « Mot de passe oublié ? » sur la page de connexion.\n\nTaxIntel`,
    }),
  },
};

export const mailTexts = (lang) => (Object.hasOwn(MAILS, lang) ? MAILS[lang] : MAILS.en);
