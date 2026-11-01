// Language layer: French / English. Loaded first; no dependency on the rest of the game.
//   Rugby.I18n.lang            'fr' | 'en' (saved in Save.data.lang; default: browser language, French otherwise)
//   Rugby.I18n.t(key, vars)    dictionary lookup, {name} placeholders
//   Rugby.I18n.tr(fr, en, vars) inline pair for one-off strings in JS
//   Rugby.I18n.apply(root)     fills [data-i18n] (innerHTML) and [data-i18n-attr="title:key;aria-label:key"]
//   Rugby.I18n.set(lang)       switches instantly (no reload, entrance animations suppressed for a frame)
//   Rugby.I18n.onChange(fn)    screens re-render themselves on a switch
// Node-loaded modules must not require this file: they use `R.I18n ? R.I18n.tr(fr, en) : en`.
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});
  const KEY = 'rugby7.save.v1';

  let lang = 'fr';
  try {
    const raw = root.localStorage && root.localStorage.getItem(KEY);
    const saved = raw && JSON.parse(raw).lang;
    if (saved === 'fr' || saved === 'en') lang = saved;
    else if (root.navigator && root.navigator.language) lang = /^fr\b/i.test(root.navigator.language) ? 'fr' : /^en\b/i.test(root.navigator.language) ? 'en' : 'fr';
  } catch (e) { /* private mode */ }

  const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)) : s);

  // [fr, en]
  const D = {
    // boot / page
    'boot.tip': ['Échauffement…', 'Warming up…'],
    'page.title': ['SEVENS — Rugby à 7', 'SEVENS — Rugby Sevens'],
    // common
    'back': ['‹ Retour', '‹ Back'],
    'credits': ['Crédits', 'Credits'],
    'settings': ['Réglages', 'Settings'],
    'achievements': ['Trophées', 'Trophies'],
    'achievements.title': ['TROPHÉES', 'ACHIEVEMENTS'],
    'lang.label': ['Langue', 'Language'],
    // hub
    'art.pint1': ['LA 3ÈME MI-TEMPS', 'THE THIRD HALF'], 'art.pint2': ['DEMI · PINTE · BELLE', 'HALF · PINT · DECIDER'], 'art.pint3': ['DÉFIE JEAN-MI', 'TAKE ON JEAN-MI'], 'art.pint4': ['CUL SEC ×2', 'DOWN IT ×2'],
    'hub.sheet': ['Feuille de match', 'Team sheet'],
    'hub.play.k': ["Coup d'envoi", 'Kick-off'],
    'hub.play': ['Jouer', 'Play'],
    'hub.play.sub': ['Match, saison Top 14, entraînement', 'Match, Top 14 season, training'],
    'hub.modes': ['Mode de jeu', 'Game mode'],
    'hub.quick': ['Match rapide', 'Quick match'],
    'hub.quick.sub': ['Choisis deux équipes et joue', 'Pick two teams and play'],
    'hub.season': ['Saison Top 14', 'Top 14 season'],
    'hub.season.sub': ['Championnat puis phases finales', 'League, then the play-offs'],
    'hub.training': ['Entraînement', 'Training'],
    'hub.training.sub': ['7 ateliers pour apprendre', '7 drills to learn the game'],
    'hub.online': ['En ligne 1v1', 'Online 1v1'],
    'hub.online.sub': ['Défie un ami avec un code', 'Take on a friend with a code'],
    'online.title': ['EN LIGNE 1V1', 'ONLINE 1V1'],
    'hub.pint.k': ['Au bar du club', 'At the club bar'],
    'hub.pint': ['3ème mi-temps', 'Third half'],
    'hub.pint.sub': ['Duel de pintes contre les habitués', 'Pint duels against the regulars'],
    'hub.packs.k': ['Recrutement', 'Recruitment'],
    'hub.packs': ['Packs', 'Packs'],
    'hub.packs.sub': ['Ouvre des packs, signe des joueurs', 'Open packs, sign players'],
    'hub.bench': ['Remplaçants', 'Bench'],
    'hub.club': ['Mon club', 'My club'],
    'hub.challenges': ['Défis', 'Challenges'],
    'hub.trophies': ['Trophées', 'Trophies'],
    'hub.demo': ['Regarder un match d’exhibition', 'Watch an exhibition match'],
    'hub.howto': ['Comment jouer', 'How to play'],
    'hub.about': ['À propos du jeu', 'About the game'],
    // team select
    'teams.you': ['TOI', 'YOU'],
    // nickname (registration screen, hub chip, Settings)
    'reg.k': ['Bienvenue au club', 'Welcome to the club'],
    'reg.title': ['Choisis ton pseudo', 'Pick a nickname'],
    'reg.ph': ['Ton pseudo', 'Your nickname'],
    'reg.rule': ['3 à 16 caractères : lettres, chiffres, espace, _ ou -', '3 to 16 characters: letters, digits, space, _ or -'],
    'nick.edit': ['Changer de pseudo', 'Change nickname'],
    'you': ['Toi', 'You'],
    'teams.opp': ['ADVERSAIRE', 'OPPONENT'],
    'teams.club': ['Mon club', 'My club'],
    'teams.random': ['🎲 Adversaire au hasard', '🎲 Random opponent'],
    'teams.diff': ['Difficulté', 'Difficulty'],
    'teams.half': ['Mi-temps', 'Half'],
    'teams.speed': ['Vitesse', 'Speed'],
    'easy': ['Facile', 'Easy'], 'normal': ['Normal', 'Normal'], 'hard': ['Difficile', 'Hard'],
    'slow': ['Lent', 'Slow'], 'fast': ['Rapide', 'Fast'],
    'kickoff': ["COUP D'ENVOI", 'KICK OFF'],
    // packs
    'packs.title': ['BOUTIQUE DE PACKS', 'PACK STORE'],
    'packs.sub': ['Gagne des crédits en jouant des matchs. Les doublons sont reconvertis en crédits.', 'Win credits by playing matches. Duplicates are converted back into credits.'],
    'packs.revealAll': ['Tout révéler', 'Reveal all'],
    'continue': ['Continuer', 'Continue'],
    // club
    'club.title': ['MON CLUB', 'MY CLUB'],
    'club.seven': ['LE SEPT DE DÉPART', 'STARTING SEVEN'],
    'club.play': ['JOUER AVEC MON CLUB', 'PLAY WITH MY CLUB'],
    'club.coll': ['COLLECTION', 'COLLECTION'],
    'club.stad': ['STADE', 'STADIUM'],
    'club.ident': ['IDENTITÉ DU CLUB', 'CLUB IDENTITY'],
    'f.all': ['Tous', 'All'], 'f.icon': ['Légendes', 'Icons'], 'f.gold': ['Or', 'Gold'], 'f.silver': ['Argent', 'Silver'], 'f.bronze': ['Bronze', 'Bronze'],
    // challenges
    'chal.title': ['DÉFIS', 'CHALLENGES'],
    'chal.sub': ["Des défis de construction d'équipe : aligne la bonne composition et gagne pour encaisser.", 'Squad-building challenges: field the right seven and win to collect.'],
    // other screens
    'cup.title': ['COUPE SEVENS', 'SEVENS CUP'],
    'season.title': ['SAISON TOP 14', 'TOP 14 SEASON'],
    'training.title': ['ENTRAÎNEMENT', 'TRAINING'],
    'settings.title': ['RÉGLAGES', 'SETTINGS'],
    'pint.title': ['3ème mi-temps', 'Third half'],
    // pause / end
    'pause.k': ['Match en pause', 'Match paused'],
    'pause.resume': ['REPRENDRE', 'RESUME'],
    'pause.quit': ['Quitter vers le menu', 'Quit to menu'],
    'end.k': ['Fin du match', 'Full time'],
    'end.title': ['FIN DU MATCH', 'FULL TIME'],
    'end.stats': ['Statistiques du match', 'Match stats'],
    'end.menu': ['Menu principal', 'Main menu'],
    'end.again': ['REJOUER', 'PLAY AGAIN'],
    // help
    'help.title': ['COMMENT JOUER', 'HOW TO PLAY'],
    'help.aim.h': ['Le but', 'The aim'],
    'help.aim': ["Porte le ballon derrière la ligne d'essai adverse (la zone ombrée que montre la flèche) pour un <b>essai : 5 points</b>, puis tape la transformation pour <b>+2</b> (en drop, comme au rugby à 7). Un <b>drop</b> dans le jeu vaut <b>3</b>.",
      "Carry the ball over the opponent's try line (the shaded zone the arrow points to) for a <b>try: 5 points</b>, then kick the conversion for <b>+2</b> (a drop kick, as in real sevens). A <b>drop goal</b> in open play is worth <b>3</b>."],
    'help.pass.h': ['La passe', 'Passing'],
    'help.pass': ['Les passes se font <b>vers l’arrière</b>. La ligne pointillée montre à qui passe <kbd>Espace</kbd>. <kbd>J</kbd>/<kbd>K</kbd> passent vers le haut/le bas de l’écran.',
      'Passes must go <b>backwards</b>. The dotted line shows who <kbd>Space</kbd> passes to. <kbd>J</kbd>/<kbd>K</kbd> pass up/down the screen.'],
    'help.beat.h': ['Déborder les défenseurs', 'Beating defenders'],
    'help.beat': ['<kbd>E</kbd> crochet juste avant le contact, <kbd>F</kbd> raffut sur un défenseur en face. <kbd>Maj</kbd> pour sprinter, mais ça fatigue (barre verte). Maintiens <kbd>L</kbd> pour taper devant.',
      '<kbd>E</kbd> sidestep just before contact, <kbd>F</kbd> hand-off a defender in front of you. <kbd>Shift</kbd> sprints but tires you (green bar). Hold <kbd>L</kbd> to kick ahead.'],
    'help.drop.h': ['Les drops', 'Drop goals'],
    'help.drop': ['À portée des poteaux, maintiens <kbd>H</kbd> pour armer la frappe et relâche quand la barre de puissance est dans l’or : trop tôt, c’est court ; trop tard, ça part à côté. Plus près, plus centré et plus d’espace = une fenêtre plus large.',
      'In range of the posts, hold <kbd>H</kbd> to swing the boot and let go while the power bar is in the gold: too early falls short, too late hooks wide. Closer, more central and more space = a bigger window.'],
    'help.lo.h': ['Touches &amp; 50-22', 'Lineouts &amp; 50:22'],
    'help.lo': ['Ton lancer : <kbd>J</kbd> devant, <kbd>Espace</kbd> milieu ou <kbd>K</kbd> fond quand le curseur passe dans l’or (les extrémités, c’est <b>pas droit</b>). Leur lancer : devine le sauteur pour contester. Tape depuis ta moitié pour que le ballon rebondisse et sorte dans leurs 22 : <b>50-22</b>, touche pour toi.',
      'Your throw: press <kbd>J</kbd> front, <kbd>Space</kbd> middle or <kbd>K</kbd> back as the marker crosses the gold (the ends are <b>not straight</b>). Their throw: guess the jumper to contest. Kick from your own half so it bounces and goes out inside their 22: <b>50:22</b>, your throw.'],
    'help.def.h': ['La défense', 'Defending'],
    'help.def': ['Tu contrôles le joueur à l’<b>anneau jaune</b>. Touche le porteur pour plaquer, <kbd>L</kbd> pour plonger, <kbd>Espace</kbd> pour changer de joueur. Lâche les touches et l’IA te place.',
      'You control the player with the <b>yellow ring</b>. Touch the carrier to tackle, <kbd>L</kbd> to dive, <kbd>Space</kbd> to switch. Let go of the keys and the AI positions you.'],
    'help.ruck.h': ['Les rucks', 'Rucks'],
    'help.ruck': ['Après un plaquage, le ballon est recyclé automatiquement. Les défenseurs restent derrière la ligne de hors-jeu en pointillés.',
      'After a tackle the ball is recycled automatically. Defenders must stay behind the dashed offside line.'],
    'help.cred.h': ['Les crédits', 'Credits'],
    'help.cred': ['Chaque match rapporte des crédits (plus pour une victoire, des essais et les niveaux difficiles). Dépense-les en packs pour construire ton club.',
      'Every match earns credits (more for wins, tries and harder levels). Spend them on packs to build your own club.'],
    'help.keys': ['<kbd>←↑→↓</kbd>/<kbd>ZQSD</kbd> (WASD en QWERTY) déplacement · <kbd>P</kbd> pause · <kbd>M</kbd> son · manette compatible',
      '<kbd>←↑→↓</kbd>/<kbd>WASD</kbd> (ZQSD on AZERTY) move · <kbd>P</kbd> pause · <kbd>M</kbd> mute · gamepad supported'],
    'help.train': ['Nouveau ? Essaie l’ENTRAÎNEMENT', 'New here? Try TRAINING'],
    'help.ok': ["C'EST PARTI", 'GOT IT'],
    // touch
    'touch.step': ['CROCHET', 'STEP'], 'touch.pass': ['PASSE', 'PASS'], 'touch.fend': ['RAFFUT', 'FEND'],
    'touch.sprint': ['SPRINT', 'SPRINT'], 'touch.kick': ['PIED<br>PLONGEON', 'KICK<br>DIVE'], 'touch.drop': ['DROP', 'DROP<br>GOAL'],
  };


  // in-match phrasebook: English source (engine popups, HUD canvas text) -> French. Engine stays English.
  const PB = {"22 DROP-OUT": "RENVOI DES 22", "50:22!": "50-22 !", "AGAINST THE HEAD!": "CONTRE LE PIED !", "BALL SECURED": "BALLON SÉCURISÉ", "BALL SPILLED!": "BALLON ÉCHAPPÉ !", "CHARGED DOWN!": "CONTRÉ !", "CONVERSION GOOD!": "TRANSFORMATION RÉUSSIE !", "COUNTER-RUCK WON!": "CONTRE-RUCK GAGNÉ !", "COUNTER-RUCK!": "CONTRE-RUCK !", "CROSS-KICK TAKEN!": "PAR-DESSUS CAPTÉ !", "REGATHERED!": "RÉCUPÉRÉ !", "DOMINANT TACKLE!": "PLAQUAGE DOMINANT !", "DRIVEN OVER!": "ESSAI EN FORCE !", "DROP GOAL FALLS SHORT": "DROP TROP COURT", "DROP GOAL — WIDE!": "DROP — À CÔTÉ !", "FINAL WARNING": "DERNIER AVERTISSEMENT", "FOUND TOUCH": "TOUCHE TROUVÉE", "GOLDEN POINT — NEXT SCORE WINS": "POINT EN OR — LE PROCHAIN SCORE GAGNE", "GOLDEN POINT!": "POINT EN OR !", "DROP GOAL!": "DROP !", "TRY!": "ESSAI !", "HALF TIME": "MI-TEMPS", "HAND-OFF!": "RAFFUT !", "BROKEN TACKLE!": "PLAQUAGE CASSÉ !", "HANDS IN THE RUCK": "MAINS DANS LE RUCK", "HIGH TACKLE": "PLAQUAGE HAUT", "HOLDING ON": "NON-LÂCHER DU BALLON", "INTERCEPT!": "INTERCEPTION !", "JACKAL TURNOVER!": "GRATTAGE RÉUSSI !", "JACKAL!": "GRATTAGE !", "KICK TO TOUCH": "EN TOUCHE", "KNOCK-ON!": "EN-AVANT !", "LEVEL — GOLDEN POINT": "ÉGALITÉ — POINT EN OR", "LINE BREAK!": "FRANCHISSEMENT !", "LINEOUT STOLEN!": "TOUCHE VOLÉE !", "LINEOUT": "TOUCHE", "MARK!": "ARRÊT DE VOLÉE !", "MOMENTUM!": "TEMPS FORT !", "NO SUPPORT FOR THE OFFLOAD": "PAS DE SOUTIEN POUR LA PASSE", "NOT BACK 5 METRES": "PAS À 5 MÈTRES", "NOT STRAIGHT!": "PAS DROIT !", "NOT THROUGH THE GATE": "PAS ENTRÉ PAR LA PORTE", "OFFLOAD SMOTHERED": "PASSE ÉTOUFFÉE", "OFFLOAD!": "PASSE APRÈS CONTACT !", "OFFSIDE": "HORS-JEU", "OUT OF DROP-GOAL RANGE": "HORS DE PORTÉE DE DROP", "PENALTY": "PÉNALITÉ", "QUICK BALL!": "BALLON RAPIDE !", "QUICK TAP!": "JOUÉE VITE !", "QUICK THROW!": "TOUCHE RAPIDE !", "SCRUM": "MÊLÉE", "SLIPPED!": "GLISSADE !", "TIME UP – NEXT STOPPAGE": "TEMPS ÉCOULÉ – PROCHAIN ARRÊT DE JEU", "TOO FAR TO JACKAL": "TROP LOIN POUR GRATTER", "TOUCHED DOWN": "APLATI EN BUT", "TURNOVER!": "BALLON RÉCUPÉRÉ !", "WIDE!": "À CÔTÉ !", "KICK-OFF": "COUP D’ENVOI", "KICK OFF": "COUP D’ENVOI", "CONVERSION": "TRANSFORMATION", "5M SCRUM": "MÊLÉE À 5 M", "DROP-OUT": "RENVOI", "FREE KICK": "COUP FRANC", "GOAL-LINE DROP-OUT": "RENVOI DE L’EN-BUT", "TOUCH": "TOUCHE", "50:22 — YOUR THROW!": "50-22 — TOUCHE POUR TOI !", "50:22 — THEIR THROW": "50-22 — TOUCHE POUR EUX", "YOUR BALL — ATTACK!": "TON BALLON — ATTAQUE !", "DEFEND!": "DÉFENDS !", "NOBODY BEHIND YOU TO PASS TO": "PERSONNE DERRIÈRE TOI POUR LA PASSE", "LIVE": "DIRECT", "RUGBY SEVENS ARENA": "ARÈNE RUGBY À 7", "THE TEAMS ARE OUT": "LES ÉQUIPES ENTRENT", "K I C K - O F F": "C O U P   D ’ E N V O I", "Under the floodlights": "Sous les projecteurs", "Evening kick-off": "Coup d’envoi en soirée", "Afternoon kick-off": "Coup d’envoi l’après-midi", " · Heavy rain": " · Forte pluie", " · Showers": " · Averses", "Tap to skip": "Touche pour passer", "Press any key to skip": "Appuie sur une touche pour passer", "TIME": "FIN", "GP": "OR", "1H": "1MT", "2H": "2MT", "REPLAY": "RALENTI", "TAP TO SKIP": "TOUCHE POUR PASSER", "SPACE TO SKIP": "ESPACE POUR PASSER", "CHIP": "PETIT PAR-DESSUS", "PUNT": "CHANDELLE", "BOX KICK": "CHANDELLE DU DEMI", "CROSS-FIELD KICK": "PAR-DESSUS EN TRAVERS", "KICK POWER": "PUISSANCE DU COUP DE PIED", "POSSESSION": "POSSESSION", "TERRITORY": "OCCUPATION", "METRES": "MÈTRES", "TACKLES": "PLAQUAGES", "LINE BREAKS": "FRANCHISSEMENTS", "OFFLOADS": "PASSES APRÈS CONTACT", "TURNOVERS WON": "BALLONS RÉCUPÉRÉS", "PENALTIES CONCEDED": "PÉNALITÉS CONCÉDÉES", "Tap to start the second half": "Touche pour lancer la seconde période", "Press SPACE for the second half · ends swap": "ESPACE pour la seconde période · changement de côté", "Ends swap for the second half": "Changement de côté pour la seconde période", "GOLDEN POINT": "POINT EN OR", "Tap to kick off extra time": "Touche pour lancer la prolongation", "Next score wins · press SPACE": "Le prochain score gagne · ESPACE", "Next score wins": "Le prochain score gagne", "CONVERSION — PRESS SPACE IN THE GREEN": "TRANSFORMATION — ESPACE DANS LE VERT", "OFFSIDE LINE": "LIGNE DE HORS-JEU", "TRY ZONE": "EN-BUT", "1ST HALF": "1RE MI-TEMPS", "2ND HALF": "2E MI-TEMPS", " · TIME UP": " · TEMPS ÉCOULÉ", "Pass": "Passe", "Step": "Crochet", "Fend": "Raffut", "Kick": "Pied", "Offload": "Passe après contact", "Leg drive": "Pousser", "Cross-kick": "Par-dessus en travers", "Let go": "Relâcher", "Dive": "Plonger", "Switch": "Changer", "Jackal": "Gratter", "Counter-ruck": "Contre-ruck", "Quick ball": "Ballon rapide", "Secure": "Sécuriser", "Quick tap": "Jouer vite", "Kick to touch": "En touche", "Strike": "Frapper", "CONVERSION — press SPACE in the green": "TRANSFORMATION — ESPACE dans le vert", "Front": "Devant", "Middle": "Milieu", "Back": "Fond", "CALL THE THROW": "ANNONCE LE LANCER", "Their lineout": "Leur touche", "READ THE THROW · CONTEST A JUMPER": "LIS LE LANCER · CONTESTE UN SAUTEUR", "Guess right and your jumper competes for the ball": "Devine juste et ton sauteur dispute le ballon", "TIME THE FEED": "DOSE L’INTRODUCTION", "LET GO IN THE GOLD": "RELÂCHE DANS L’OR", "Drop goal": "Drop", "SPACE": "ESPACE"};
  const PB_RE = [
    [/^PENALTY — (.+)$/, (m) => 'PÉNALITÉ — ' + (PB[m[1]] || m[1])],
    [/^YELLOW CARD — (.+)$/, (m) => 'CARTON JAUNE — ' + m[1]],
    [/^(.+) IS BACK ON$/, (m) => m[1] + ' EST DE RETOUR'],
    [/^(.+) CONVERSION( · .+)?$/, (m) => 'TRANSFORMATION ' + m[1] + (m[2] || '')],
  ];
  const DIFF = { easy: ['Facile', 'Easy'], normal: ['Normal', 'Normal'], hard: ['Difficile', 'Hard'] };

  // pub game phrasebook: French source -> English (the bar is written in French first)
  const PUB = {"PARFAIT": "PERFECT", "BIEN": "GOOD", "RATÉ": "MISSED", "GO !": "GO!", "REPRISE": "BACK ON", "ÇA PIQUE": "STINGS", "GLOUGLOU": "GLUG-GLUG", "RECRACHÉ": "SPAT OUT", "PRÊT": "READY", "VISE": "AIM", "KOF !": "COUGH!", "RESPIRE !": "BREATHE!", "INSPIRE…": "BREATHE IN…", "GONFLÉ À BLOC": "FULL LUNGS", "Souffle": "Breath", "Succès débloqué": "Achievement unlocked", "La belle · manche 3": "The decider · round 3", "Manche ": "Round ", "CUL SEC ×2": "DOWN IT ×2", "EN RYTHME !": "IN RHYTHM!", "ÇA DESCEND !": "GOING DOWN!", "MACHINE !": "MACHINE!", "BOIS !": "DRINK!", "DÉPART CANON !": "ROCKET START!", "FAUX DÉPART !": "FALSE START!", "Oups…": "Oops…", "GRANDE INSPIRATION": "DEEP BREATH", "ATTENTION, BULLE !": "WATCH OUT, BUBBLE!", "GLOUGLOU !": "GLUG-GLUG!", "GLOU ! GLOU ! GLOU !": "GLUG! GLUG! GLUG!", "BULLE ÉVITÉE": "BUBBLE DODGED", "PILE !": "SPOT ON!", "ÇA BRÛLE !": "IT BURNS!", "HIC !": "HIC!", "KOF KOF !": "COUGH COUGH!", "OHHHH !": "OHHHH!", "CUL SEC !": "DOWN IT!", "CUL SEC ! CUL SEC !": "DOWN IT! DOWN IT!", "SHOT ! SHOT ! SHOT !": "SHOT! SHOT! SHOT!", "ALLEZ ! ALLEZ ! ALLEZ !": "COME ON! COME ON! COME ON!", "ET BOIS ! ET BOIS !": "DRINK! DRINK! DRINK!", "ET C'EST GAGNÉ !": "AND THAT'S THE WIN!", "RECORD PERSO !": "PERSONAL BEST!", "VERROUILLÉ": "LOCKED", "J1 ! J1 ! J1 !": "P1! P1! P1!", "J2 ! J2 ! J2 !": "P2! P2! P2!", "J1 : touche à gauche · J2 : à droite": "P1: tap left · P2: tap right", "J1 : ESPACE · J2 : ENTRÉE": "P1: SPACE · P2: ENTER", "Appuie quand le curseur passe dans la zone": "Press as the marker crosses the zone", "Tu t'étouffes ! Respire entre les gorgées.": "You're choking! Breathe between gulps.", "Faux départ : attends « BOIS ! » la prochaine fois.": "False start: wait for “DRINK!” next time.", "Glouglou ! Lâche quand le verre gronde.": "Glug-glug! Let go when the glass rumbles.", "Une bulle remonte : arrête de boire !": "A bubble is coming up: stop drinking!", "Hoquet ! Tu tapais trop vite.": "Hiccup! You were tapping too fast.", "Plus de souffle : lâche la touche une seconde !": "Out of breath: let go of the key for a second!", "Reprends quand le souffle est dans la zone dorée !": "Go again when your breath is in the gold zone!", "CUL SEC : reste en rythme, chaque gorgée compte double !": "DOWN IT: stay in rhythm, every gulp counts double!", "Trop vite : ralentis jusqu'à la zone dorée.": "Too fast: slow down to the gold zone.", "Plus vite : vise la zone dorée.": "Faster: aim for the gold zone.", "Tape l'écran en rythme": "Tap the screen in rhythm", "Tape ESPACE en rythme": "Tap SPACE in rhythm", "Attends « BOIS ! »… pas avant !": "Wait for “DRINK!”… not before!", "TOUCHE GAUCHE": "TAP LEFT", "TOUCHE DROITE": "TAP RIGHT", "ESPACE": "SPACE", "ENTRÉE": "ENTER", "TAPE L'ÉCRAN": "TAP THE SCREEN", "✕ QUITTER": "✕ QUIT", "Moitié gauche": "Left half", "Moitié droite": "Right half", "Touche Espace": "Space key", "Touche Entrée": "Enter key", "Ailier · n°7": "Winger · no. 7", "Joueur 1": "Player 1", "Joueur 2": "Player 2", "Toi": "You"};
  const listeners = [];
  const I = {
    get lang() { return lang; },
    D,
    add(o) { Object.assign(D, o); },
    has: (k) => k in D,
    t(key, vars) { const e = D[key]; return fill(e ? (lang === 'fr' ? e[0] : e[1]) : key, vars); },
    tr(fr, en, vars) { return fill(lang === 'fr' ? fr : en, vars); },
    // English in-match text -> current language
    x(s) {
      if (lang !== 'fr' || s == null) return s;
      const k = String(s);
      if (PB[k] != null) return PB[k];
      for (const [re, f] of PB_RE) { const m = re.exec(k); if (m) return f(m); }
      return k;
    },
    p(s) { if (lang === 'fr' || s == null) return s; const k = String(s); return PUB[k] != null ? PUB[k] : k; },
    diff: (d) => (DIFF[d] ? DIFF[d][lang === 'fr' ? 0 : 1] : d),
    fr: () => lang === 'fr',
    locale: () => (lang === 'fr' ? 'fr-FR' : 'en-GB'),
    apply(el) {
      const host = el || (root.document && root.document);
      if (!host || !host.querySelectorAll) return;
      for (const n of host.querySelectorAll('[data-i18n]')) n.innerHTML = I.t(n.dataset.i18n);
      for (const n of host.querySelectorAll('[data-i18n-attr]')) {
        for (const part of n.dataset.i18nAttr.split(';')) { const [a, k] = part.split(':'); if (a && k) n.setAttribute(a.trim(), I.t(k.trim())); }
      }
      I.syncSwitches(host);
    },
    syncSwitches(host) {
      for (const b of (host || root.document).querySelectorAll('[data-lang]')) { const on = b.dataset.lang === lang; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    },
    // FR | EN segmented switch
    switchHTML(cls) {
      return `<div class="lang-sw ${cls || ''}" role="group" aria-label="${I.t('lang.label')}"><button type="button" data-lang="fr" class="${lang === 'fr' ? 'on' : ''}">FR</button><button type="button" data-lang="en" class="${lang === 'en' ? 'on' : ''}">EN</button></div>`;
    },
    onChange(fn) { listeners.push(fn); },
    set(l) {
      if ((l !== 'fr' && l !== 'en') || l === lang) return;
      lang = l;
      if (R.Save && R.Save.set) R.Save.set('lang', l);
      const doc = root.document;
      if (!doc) { for (const f of listeners) f(l); return; }
      const html = doc.documentElement;
      html.classList.add('i18n-swap');   // no entrance animations / transitions while screens rebuild
      html.lang = l;
      doc.title = I.t('page.title');
      I.apply(doc);
      for (const f of listeners) { try { f(l); } catch (e) { console.error(e); } }
      I.apply(doc);
      requestAnimationFrame(() => requestAnimationFrame(() => html.classList.remove('i18n-swap')));
    },
  };
  R.I18n = I;

  if (root.document) {
    const doc = root.document;
    doc.documentElement.lang = lang;
    const boot = () => { doc.title = I.t('page.title'); I.apply(doc); };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
    doc.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-lang]');
      if (b) { e.preventDefault(); I.set(b.dataset.lang); }
    });
  }
})(globalThis);
