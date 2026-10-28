// "3ème mi-temps": pint-drinking duel at the club bar. PintSim / PintBot / PintMatch and the ladder of
// bar regulars (REGULARS) are DOM-free and run headless in Node (tests/pint.js). PintGame2D is the
// Canvas 2D fallback; src/pint3d.js provides the three.js PintGame. Load after src/engine.js.
(function (root) {
  'use strict';
  const Rugby = root.Rugby = root.Rugby || {};

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------------------------------------------------------------- drinks
  // kind 'beer': tap in rhythm, breathe, finish first. kind 'shots': a timing mini-game, one press per shot.
  const DRINKS = {
    demi: { key: 'demi', name: 'Le Demi', vol: '25 cl', kind: 'beer', size: 0.5,
      tip: 'Un sprint de 25 cl : pars au quart de tour et ne lâche rien.' },
    pinte: { key: 'pinte', name: 'La Pinte', vol: '50 cl', kind: 'beer', size: 1,
      tip: 'Lâche pour respirer, et reprends quand le souffle passe dans la zone dorée.' },
    girafe: { key: 'girafe', name: 'La Girafe', vol: '1 litre', kind: 'beer', size: 1.6, bubbles: 3,
      tip: 'Quand le verre gronde « GLOUGLOU », arrête de boire : une bulle d\'air remonte !' },
    shots: { key: 'shots', name: 'La Tournée', vol: '5 shots', kind: 'shots', count: 5,
      tip: 'Une pression par shot, quand le curseur traverse la zone. Pile au centre : PARFAIT.' },
  };
  const FORMATS = {
    classique: { key: 'classique', name: 'Classique', desc: 'Demi, pinte, puis la girafe en belle', drinks: ['demi', 'pinte', 'girafe'] },
    apero: { key: 'apero', name: 'L\'Apéro', desc: 'Demi, tournée de shots, pinte', drinks: ['demi', 'shots', 'pinte'] },
    shooters: { key: 'shooters', name: 'Shooters', desc: 'Trois tournées de shots, nerfs d\'acier', drinks: ['shots', 'shots', 'shots'] },
    marathon: { key: 'marathon', name: 'Marathon', desc: 'Pinte, girafe, girafe : pour les gosiers en pente', drinks: ['pinte', 'girafe', 'girafe'] },
  };
  // legacy: the default best-of-three
  const ROUNDS = FORMATS.classique.drinks.map((k) => DRINKS[k]);

  const TUNE = {
    sip: 1 / 50,          // fraction of a 50 cl pint per perfect gulp
    band: [5.6, 8.4],     // sweet-spot tempo (taps per second)
    perfect: [6.3, 7.9],  // an in-band tap this close to the ideal 7/s, and steady, is PARFAIT
    slowAt: 2.5, slowEff: 0.4, // efficiency falls linearly below the band down to slowEff at slowAt
    fastEffMin: 0.55, fastSlope: 0.12, missMul: 0.7, // and above it, to fastEffMin
    breathCost: 1 / 22,   // breath used per gulp
    breathRegen: 1.6,     // breath per second while not drinking...
    breathDelay: 0.16,    // ...once you've stopped for this long
    chokeTime: 1.1, chokeRefill: 0.4, // breath at 0: you choke (stuck), then partial breath
    hicTime: 0.8, bloatOver: 9.4, bloatK: 0.26, bloatDecay: 0.45, // mashing past bloatOver bloats you
    culSec: 0.2, culMul: 2, // under 20% left, in-rhythm gulps count double
    combo: [10, 20, 30], comboMul: [1.04, 1.08, 1.12], // combo tiers and their gulp multipliers
    inspire: [0.8, 0.95], inspireTo: 1.22, // resume drinking with breath in this window: lungs overfill
    startPerfect: 0.15, falseWin: 0.6, falseLock: 0.75, startBreath: 1.15, startCombo: 5,
    bubbleWarn: 0.55, bubbleOpen: 0.4, glouLock: 0.9, // girafe: warning, then the air bubble window
    shotCost: { perfect: 0.28, good: 0.45, near: 0.95, miss: 1.6 }, // seconds lost per shot by accuracy
  };
  const HIC_TIME = TUNE.hicTime;
  // AI drinkers. tempo = mean taps/s, jitter = interval CV, breathAt = pause when breath falls under,
  // refill = breath it pauses until, careless = chance per breath cycle to forget to pause (choke),
  // react = extra pause slack, start = reaction to "BOIS !" (startSd spread: can false-start),
  // inspire = chance to time the resume into the gold window, bubbleRead = chance to dodge a girafe
  // bubble, shotSigma = timing error on shots (s).
  const DIFF = {
    easy: { tempo: 5.8, jitter: 0.2, breathAt: 0.14, refill: 0.85, careless: 0.4, react: 0.3, start: 0.45, form: 0.06, inspire: 0.1, bubbleRead: 0.35, shotSigma: 0.12 },
    normal: { tempo: 6.75, jitter: 0.095, breathAt: 0.14, refill: 0.9, careless: 0.15, react: 0.2, start: 0.32, form: 0.06, inspire: 0.35, bubbleRead: 0.6, shotSigma: 0.075 },
    hard: { tempo: 7.55, jitter: 0.09, breathAt: 0.12, refill: 0.92, careless: 0.05, react: 0.1, start: 0.22, form: 0.05, inspire: 0.65, bubbleRead: 0.85, shotSigma: 0.05 },
  };
  // global level chosen in the menu, applied on top of each regular's own style
  const LEVEL_MOD = {
    easy: { tempo: 0.95, jitter: 1.35, inspire: 0.5, bubbleRead: 0.6, shotSigma: 1.5, start: 0.07, careless: 1.5 },
    normal: { tempo: 1, jitter: 1, inspire: 1, bubbleRead: 1, shotSigma: 1, start: 0, careless: 1 },
    hard: { tempo: 1.035, jitter: 0.85, inspire: 1.25, bubbleRead: 1.15, shotSigma: 0.8, start: -0.03, careless: 0.6 },
  };

  // ---------------------------------------------------------------- the regulars (career ladder)
  // look: overrides for Rugby.Athlete.lookFor; kit: jersey colours; trait: per-drinker sim modifiers
  const REGULARS = [
    { id: 'kevin', name: 'Kévin', nick: 'Le Bizut', role: 'Ailier des espoirs, 19 ans', stars: 1, reward: 15,
      bio: 'Première saison chez les grands. Il boit comme il plaque : avec du cœur et n\'importe comment.',
      style: 'Irrégulier · oublie de respirer', format: ['demi', 'demi', 'pinte'],
      bot: { tempo: 5.85, jitter: 0.24, breathAt: 0.1, refill: 0.97, careless: 0.45, react: 0.3, start: 0.42, startSd: 0.09, inspire: 0.05, bubbleRead: 0.25, shotSigma: 0.13, form: 0.07 },
      look: { skin: '#f0c4a2', hair: '#c9a46a', style: 'medium', beard: 'clean', heavy: 0.05, height: 0.97, iris: '#4f78a8', face: 0.2 },
      kit: { main: '#8E1F2F', hoop: '#E8B64C', trim: '#E8B64C', pattern: 'band' }, num: 14,
      banter: { up: ['Attends… j\'ai gagné, là ?', 'C\'est facile en fait !'], down: ['Ça pique le nez…', 'J\'ai bu de travers, je crois.'], mock: ['Même moi je fais pas ça !'], belle: ['Ma mère va me tuer.'] },
      taunt: 'Euh… on a le droit de respirer ?', win: 'J\'ai gagné ?! Je l\'écris à ma mère !', lose: 'Vous m\'aviez dit que c\'était du sirop…' },
    { id: 'titi', name: 'Titi', nick: 'Le Tonneau', role: 'Intendant du club depuis 1994', stars: 2, reward: 20,
      bio: 'Il lave les maillots, il tient la buvette, il ne se presse jamais. Mais il ne s\'étouffe jamais non plus.',
      style: 'Lent et régulier · ne s\'étouffe jamais', format: ['demi', 'pinte', 'pinte'],
      bot: { tempo: 6.6, jitter: 0.08, breathAt: 0.2, refill: 1.0, careless: 0.0, react: 0.15, start: 0.4, startSd: 0.05, inspire: 0.15, bubbleRead: 0.7, shotSigma: 0.09, form: 0.04 },
      trait: { chokeTime: 0.6, lungs: 1.05 }, traitName: 'Coffre de tonneau',
      look: { skin: '#e2a888', hair: '#7a7068', style: 'bald', beard: 'full', heavy: 1, height: 0.95, iris: '#5b3a20', face: 0.8 },
      kit: { main: '#2E7D4F', hoop: '#F4EFE6', trim: '#F4EFE6', pattern: 'hoops' }, num: 0,
      banter: { up: ['Lentement mais sûrement.', 'Pas de précipitation, pas de mousse sur le maillot.'], down: ['Hé, pas mal le gamin.', 'Ça me rappelle 1996.'], mock: ['On ne court pas après une bière, petit.'], belle: ['Bon. Je remonte mes manches.'] },
      taunt: 'Doucement, petit. La bière, ça se respecte.', win: 'Trente ans de buvette, ça ne s\'invente pas.', lose: 'Bon. Tu laveras les maillots demain.' },
    { id: 'seb', name: 'Seb', nick: 'La Tornade', role: 'Demi de mêlée, hyperactif', stars: 3, reward: 25,
      bio: 'Le plus rapide du club, sur le terrain comme au comptoir. Il part avant le coup de sifflet… et le paie parfois.',
      style: 'Très rapide · hoquets · faux départs', format: ['demi', 'shots', 'pinte'],
      bot: { tempo: 8.3, jitter: 0.12, breathAt: 0.13, refill: 0.88, careless: 0.25, react: 0.12, start: 0.04, startSd: 0.11, inspire: 0.35, bubbleRead: 0.5, shotSigma: 0.055, form: 0.05 },
      look: { skin: '#c98b62', hair: '#1a120c', style: 'buzz', beard: 'clean', heavy: 0.1, height: 0.94, iris: '#3a2616', face: 0.4 },
      kit: { main: '#E8B64C', hoop: '#0A0E1A', trim: '#0A0E1A', pattern: 'band' }, num: 9,
      banter: { up: ['Déjà fini ! Déjà fini !', 'Trop rapide pour toi !'], down: ['Hic ! … C\'était un échauffement !', 'Revanche, revanche, revanche !'], mock: ['Ha ! Tu pars avant moi, toi ?'], belle: ['Allez allez allez, la belle !'] },
      taunt: 'Allez allez allez, on y va, on y va !', win: 'Trop lent, trop lent, trop lent !', lose: 'Hic ! … Revanche. Hic !' },
    { id: 'doc', name: 'Doc Marchal', nick: 'Le Métronome', role: 'Médecin du club', stars: 4, reward: 35,
      bio: 'Il a calculé le débit optimal d\'une gorge humaine. Sept gorgées par seconde, pas une de plus.',
      style: 'Métronome · respiration parfaite', format: ['pinte', 'shots', 'girafe'],
      bot: { tempo: 6.5, jitter: 0.05, breathAt: 0.15, refill: 0.88, careless: 0.03, react: 0.08, start: 0.28, startSd: 0.04, inspire: 0.6, bubbleRead: 0.8, shotSigma: 0.05, form: 0.03 },
      look: { skin: '#ecbc9c', hair: '#bdb6ac', style: 'short', beard: 'clean', heavy: 0.2, height: 1.0, iris: '#4a6a5a', face: 0.6 },
      kit: { main: '#F4EFE6', hoop: '#3B6CFF', trim: '#0A0E1A', pattern: 'hoops' }, num: 23,
      banter: { up: ['Rythme optimal. Comme prévu.', 'Note pour plus tard : tu respires mal.'], down: ['Variance statistique.', 'Hum. Je recalcule.'], mock: ['Départ anticipé : réflexe nerveux classique.'], belle: ['Respire par le ventre. Conseil gratuit.'] },
      taunt: 'Pouls à 62. Le tien a l\'air un peu élevé.', win: 'Diagnostic : défaite. Repos et hydratation.', lose: 'Intéressant. Je n\'avais pas prévu ça.' },
    { id: 'bernard', name: 'Bernard', nick: 'L\'Apnéiste', role: 'Ancien 2e ligne, 2,03 m', stars: 4, reward: 45,
      bio: 'Des poumons comme des soufflets de forge. Il peut finir une pinte sans reprendre son souffle.',
      style: 'Énormes poumons · ne s\'arrête jamais', format: ['pinte', 'girafe', 'girafe'],
      bot: { tempo: 6.56, jitter: 0.08, breathAt: 0.07, refill: 0.92, careless: 0.08, react: 0.15, start: 0.3, startSd: 0.05, inspire: 0.45, bubbleRead: 0.7, shotSigma: 0.07, form: 0.04 },
      trait: { lungs: 1.35 }, traitName: 'Poumons XXL',
      look: { skin: '#e6b294', hair: '#3a2a1e', style: 'short', beard: 'full', heavy: 0.55, height: 1.06, iris: '#5b3a20', face: 0.5 },
      kit: { main: '#0A0E1A', hoop: '#E5484D', trim: '#E5484D', pattern: 'hoops' }, num: 5,
      banter: { up: ['Une seule respiration. Pour toute la manche.', 'Tu entends ? C\'est le silence de mes poumons.'], down: ['Mmh. Tu as du souffle.', 'Je n\'avais pas encore chauffé le coffre.'], mock: ['Calme-toi, respire. Ah non, toi tu peux pas.'], belle: ['Je prends une grande inspiration… et c\'est tout.'] },
      taunt: 'Respirer ? C\'est pour les trois-quarts.', win: 'Même pas essoufflé.', lose: 'Tu as du coffre, petit.' },
    { id: 'jeanmi', name: 'Jean-Mi', nick: 'Le Pilier', role: 'Pilier, capitaine, légende du comptoir', stars: 5, reward: 60, boss: true,
      bio: 'Vingt saisons en première ligne, invaincu au comptoir depuis 2009. Il t\'attend, la moustache pleine de mousse.',
      style: 'Rapide, précis, départs canon', format: ['pinte', 'shots', 'girafe'],
      bot: { tempo: 6.65, jitter: 0.13, breathAt: 0.12, refill: 0.88, careless: 0.1, react: 0.11, start: 0.16, startSd: 0.05, inspire: 0.78, bubbleRead: 0.85, shotSigma: 0.05, form: 0.05 },
      trait: { gulp: 1.02 }, traitName: 'Gosier en pente',
      look: { skin: '#d9a07e', hair: '#8a4f2c', style: 'bald', beard: 'full', heavy: 1, height: 0.98, iris: '#5b3a20', face: 0.9, nose: 0.8 },
      kit: { main: '#E5484D', hoop: '#0A0E1A', trim: '#F4EFE6', pattern: 'hoops' }, num: 3,
      banter: { up: ['Encore un peu de mousse dans la moustache.', 'Le comptoir, c\'est chez moi.'], down: ['Pas mal… pas mal du tout.', 'Tiens tiens. Il a des épaules, le petit.'], mock: ['Un faux départ ? À mon comptoir ?'], belle: ['La belle. Mon terrain préféré.'] },
      taunt: 'Petit, j\'ai bu ma première pinte avant ta naissance.', win: 'Reviens quand tu auras de la moustache.', lose: 'Tu… tu m\'as battu. Paye ta tournée, champion !' },
  ];
  const regular = (id) => REGULARS.find((r) => r.id === id) || REGULARS[REGULARS.length - 1];
  // bot parameters for a regular at a menu level
  function regularBot(reg, level) {
    const m = LEVEL_MOD[level] || LEVEL_MOD.normal, b = Object.assign({}, reg.bot);
    // a fast drinker gets wilder on easy and more controlled on hard; the others just speed up or slow down
    if (b.tempo > 8) b.tempo += m.tempo < 1 ? 0.45 : m.tempo > 1 ? -0.4 : 0; else b.tempo *= m.tempo;
    b.jitter *= m.jitter; b.inspire = clamp(b.inspire * m.inspire, 0, 1);
    b.bubbleRead = clamp(b.bubbleRead * m.bubbleRead, 0, 1); b.shotSigma *= m.shotSigma; b.start += m.start;
    b.careless = clamp(b.careless * m.careless, 0, 1);
    return b;
  }

  // achievements: checked by the game after each duel (see pint3d.js), credited once
  const ACHIEVEMENTS = [
    { id: 'first', name: 'Première tournée', desc: 'Gagne ton premier duel', reward: 10 },
    { id: 'combo', name: 'Métronome', desc: 'Atteins un combo de 30 gorgées', reward: 15 },
    { id: 'inspire', name: 'Grande inspiration', desc: '4 inspirations parfaites dans un duel', reward: 15 },
    { id: 'canon', name: 'Départ canon', desc: '2 départs parfaits dans un duel', reward: 15 },
    { id: 'girafe', name: 'Cou de girafe', desc: 'Gagne une girafe sans un seul glouglou', reward: 20 },
    { id: 'shots', name: 'Tournée parfaite', desc: '5 shots sans rater, dont 3 parfaits', reward: 20 },
    { id: 'clean', name: 'Sans bavure', desc: 'Gagne un duel sans hoquet, étouffement ni glouglou', reward: 25 },
    { id: 'blank', name: 'Fanny', desc: 'Gagne un duel 2-0 contre un habitué', reward: 15 },
    { id: 'boss', name: 'Patron du comptoir', desc: 'Bats Jean-Mi, le pilier', reward: 50 },
    { id: 'legend', name: 'Légende du club', desc: 'Bats tous les habitués en Difficile', reward: 100 },
  ];

  // English text for the bar (the French is the source above); fields follow Rugby.I18n when loaded
  const EN_TXT = {"drinks": {"demi": {"name": "The Half", "vol": "25 cl", "tip": "A 25 cl sprint: get off the mark fast and never let go."}, "pinte": {"name": "The Pint", "vol": "50 cl", "tip": "Let go to breathe, and go again when your breath crosses the gold zone."}, "girafe": {"name": "The Giraffe", "vol": "1 litre", "tip": "When the glass rumbles “GLUG-GLUG”, stop drinking: an air bubble is coming up!"}, "shots": {"name": "The Round", "vol": "5 shots", "tip": "One press per shot, as the marker crosses the zone. Dead centre: PERFECT."}}, "formats": {"classique": {"name": "Classic", "desc": "Half, pint, then the giraffe as the decider"}, "apero": {"name": "The Apéro", "desc": "Half, a round of shots, pint"}, "shooters": {"name": "Shooters", "desc": "Three rounds of shots, nerves of steel"}, "marathon": {"name": "Marathon", "desc": "Pint, giraffe, giraffe: for the seasoned throats"}}, "regulars": {"kevin": {"nick": "The Rookie", "role": "Academy winger, 19", "bio": "First season with the seniors. He drinks the way he tackles: all heart and no technique.", "style": "Erratic · forgets to breathe", "taunt": "Er… are we allowed to breathe?", "win": "I won?! I'm texting my mum!", "lose": "You told me it was squash…", "banter": {"up": ["Wait… did I just win?", "This is easy actually!"], "down": ["It's going up my nose…", "I think it went down the wrong way."], "mock": ["Even I don't do that!"], "belle": ["My mum is going to kill me."]}}, "titi": {"nick": "The Barrel", "role": "Club kit man since 1994", "bio": "He washes the shirts, runs the clubhouse bar and never rushes. But he never chokes either.", "style": "Slow and steady · never chokes", "traitName": "Barrel chest", "taunt": "Easy, lad. Beer deserves respect.", "win": "Thirty years behind the bar, you can't fake that.", "lose": "Right. You're washing the shirts tomorrow.", "banter": {"up": ["Slow and sure.", "No rush, no froth on the shirt."], "down": ["Hey, not bad, kid.", "Reminds me of 1996."], "mock": ["You don't chase a beer, lad."], "belle": ["Right. Sleeves up."]}}, "seb": {"nick": "The Tornado", "role": "Scrum-half, hyperactive", "bio": "The fastest man at the club, on the pitch and at the bar. He goes before the whistle… and sometimes pays for it.", "style": "Very fast · hiccups · false starts", "taunt": "Come on come on come on, let's go, let's go!", "win": "Too slow, too slow, too slow!", "lose": "Hic! … Rematch. Hic!", "banter": {"up": ["Done already! Done already!", "Too quick for you!"], "down": ["Hic! … That was a warm-up!", "Rematch, rematch, rematch!"], "mock": ["Ha! You go before me, do you?"], "belle": ["Come on come on come on, the decider!"]}}, "doc": {"nick": "The Metronome", "role": "Club doctor", "bio": "He has calculated the optimal flow rate of a human throat. Seven gulps a second, not one more.", "style": "Metronome · perfect breathing", "taunt": "Pulse at 62. Yours looks a little high.", "win": "Diagnosis: defeat. Rest and fluids.", "lose": "Interesting. I hadn't predicted that.", "banter": {"up": ["Optimal rhythm. As predicted.", "Note for later: your breathing is poor."], "down": ["Statistical variance.", "Hmm. Recalculating."], "mock": ["Early start: a classic nervous reflex."], "belle": ["Breathe from the belly. Free advice."]}}, "bernard": {"nick": "The Free-diver", "role": "Former lock, 2.03 m", "bio": "Lungs like a blacksmith's bellows. He can finish a pint without coming up for air.", "style": "Huge lungs · never stops", "traitName": "XXL lungs", "taunt": "Breathing? That's for the backs.", "win": "Not even out of breath.", "lose": "You've got a big chest, kid.", "banter": {"up": ["One breath. For the whole round.", "Hear that? That's the silence of my lungs."], "down": ["Hmm. You've got wind.", "I hadn't warmed up the bellows yet."], "mock": ["Calm down, breathe. Oh wait, you can't."], "belle": ["I take one big breath… and that's it."]}}, "jeanmi": {"nick": "The Prop", "role": "Prop, captain, legend of the bar", "bio": "Twenty seasons in the front row, unbeaten at the bar since 2009. He's waiting for you, moustache full of froth.", "style": "Fast, precise, rocket starts", "traitName": "Bottomless throat", "taunt": "Kid, I drank my first pint before you were born.", "win": "Come back when you've grown a moustache.", "lose": "You… you beat me. Get the round in, champion!", "banter": {"up": ["A bit more froth in the moustache.", "This bar is my home."], "down": ["Not bad… not bad at all.", "Well well. The kid has shoulders."], "mock": ["A false start? At my bar?"], "belle": ["The decider. My favourite ground."]}}}, "ach": {"first": ["First round", "Win your first duel"], "combo": ["Metronome", "Reach a 30-gulp combo"], "inspire": ["Deep breath", "4 perfect breaths in one duel"], "canon": ["Rocket start", "2 perfect starts in one duel"], "girafe": ["Giraffe neck", "Win a giraffe without a single glug"], "shots": ["Perfect round", "5 shots without a miss, 3 of them perfect"], "clean": ["Spotless", "Win a duel without a hiccup, choke or glug"], "blank": ["Whitewash", "Win a duel 2-0 against a regular"], "boss": ["King of the bar", "Beat Jean-Mi, the prop"], "legend": ["Club legend", "Beat every regular on Hard"]}};
  const isEN = () => !!(Rugby.I18n && Rugby.I18n.lang === 'en');
  const localize = (o, en, keys) => {
    if (!en) return;
    for (const k of keys) {
      if (!(k in o) || en[k] == null) continue;
      const fr = o[k];
      Object.defineProperty(o, k, { get: () => (isEN() ? en[k] : fr), enumerable: true, configurable: true });
    }
  };
  for (const k of Object.keys(DRINKS)) localize(DRINKS[k], EN_TXT.drinks[k], ['name', 'vol', 'tip']);
  for (const k of Object.keys(FORMATS)) localize(FORMATS[k], EN_TXT.formats[k], ['name', 'desc']);
  for (const r of REGULARS) localize(r, EN_TXT.regulars[r.id], ['nick', 'role', 'bio', 'style', 'traitName', 'taunt', 'win', 'lose', 'banter']);
  for (const a of ACHIEVEMENTS) { const e = EN_TXT.ach[a.id]; if (e) localize(a, { name: e[0], desc: e[1] }, ['name', 'desc']); }

  function effOf(tempo) {
    const T = TUNE;
    if (tempo < T.band[0]) return clamp(lerp(T.slowEff, 1, (tempo - T.slowAt) / (T.band[0] - T.slowAt)), T.slowEff, 1);
    if (tempo > T.band[1]) return Math.max(T.fastEffMin, 1 - (tempo - T.band[1]) * T.fastSlope);
    return 1;
  }
  const comboMul = (c) => { const T = TUNE; let m = 1; for (let k = 0; k < T.combo.length; k++) if (c >= T.combo[k]) m = T.comboMul[k]; return m; };
  const comboTier = (c) => { let n = 0; for (const x of TUNE.combo) if (c >= x) n++; return n; };

  // mulberry32 + gaussian, shared by the sim and the bots
  function mkRand(seed) {
    let s = seed >>> 0;
    const r = () => {
      let a = s = (s + 0x6D2B79F5) >>> 0;
      a = Math.imul(a ^ (a >>> 15), a | 1);
      a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
      return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
    };
    r.gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.283185307 * r());
    return r;
  }

  // shots: the marker bounces 0→1→0 with period P; returns its position at time u since the shot began
  const tri = (u, P) => { const f = ((u / P) % 1 + 1) % 1; return f < 0.5 ? f * 2 : 2 - f * 2; };

  // A scripted drinker: decides its next tap after each one, looking at its own breath like a player
  // watching the gauge would. Used for the AI opponent and by tests/pint.js for "human" strategies.
  class PintBot {
    constructor(prm, rand) {
      this.prm = Object.assign({ tempo: 7, jitter: 0.1, breathAt: 0.15, refill: 0.9, careless: 0, react: 0.2, start: 0.3, startSd: 0.05,
        inspire: 0, bubbleRead: 0, shotSigma: 0.08 }, prm);
      this.rand = rand;
      this.next = this.prm.start + rand.gauss() * this.prm.startSd;
      this.forget = false;
      // day-to-day form: nobody drinks at exactly the same pace every round
      this.form = 1 + clamp(rand.gauss() * (this.prm.form == null ? 0.05 : this.prm.form), -0.12, 0.12);
    }
    // called right after this bot's press at time t has been applied to player state p
    advance(t, p, sim) {
      const q = this.prm, r = this.rand;
      if (sim && sim.drink.kind === 'shots') { this.next = sim.botShotTime(p, q, r); return; }
      if (p.breath <= 0.02 || p.choke > 0) this.forget = false; // choked: it'll remember next time
      if (!this.forget && q.breathAt > 0 && p.breath < q.breathAt) {
        // pause until the breath comes back: either aiming for the gold "inspiration" window, or by feel
        const aim = r() < q.inspire, L = p.lungs || 1;
        const target = (aim ? 0.875 + r.gauss() * 0.035 : q.refill + q.react * (0.5 + r()) * TUNE.breathRegen) * L;
        const need = Math.max(0, target - Math.max(0, p.breath)) / (TUNE.breathRegen * L);
        this.next = t + TUNE.breathDelay + need + (p.choke > 0 ? p.choke : 0) + (aim ? 0 : 0.02);
        this.forget = r() < q.careless;
        return;
      }
      let iv = (1 / (q.tempo * this.form)) * Math.max(0.45, 1 + r.gauss() * q.jitter);
      if (p.cul && q.culTempo) iv *= q.tempo / q.culTempo;
      this.next = t + iv;
      if (p.lock > 0) this.next = Math.max(this.next, t + p.lock + q.react * 0.5);
    }
    // a girafe bubble is coming: maybe hold off until it has passed
    bubble(t, p, b) {
      const q = this.prm, r = this.rand;
      if (r() < q.bubbleRead) this.next = Math.max(this.next, b.close + 0.03 + q.react * r() * 0.6);
    }
  }

  class PintSim {
    // opts: { mode: 'cpu'|'duo', difficulty, seed, drink (key or def), size (legacy: 1 = 50 cl beer),
    //         countdown (s of "3-2-1" simulated before BOIS; presses in its last falseWin s are false starts),
    //         bots: [prm|null, prm|null], traits: [obj|null, obj|null] }
    constructor(opts) {
      opts = opts || {};
      this.mode = opts.mode === 'duo' ? 'duo' : 'cpu';
      this.difficulty = DIFF[opts.difficulty] ? opts.difficulty : 'normal';
      this.drink = typeof opts.drink === 'string' ? DRINKS[opts.drink] : opts.drink || null;
      if (!this.drink) this.drink = Object.assign({}, DRINKS.pinte, { size: opts.size || 1 });
      this.size = this.drink.size || 1;
      this.countdown = opts.countdown || 0;
      const def = [null, this.mode === 'cpu' ? DIFF[this.difficulty] : null];
      this.botPrm = def.map((d, i) => opts.bots && opts.bots[i] !== undefined ? opts.bots[i] : d);
      this.traits = (opts.traits || [null, null]).map((t) => Object.assign({ lungs: 1, chokeTime: TUNE.chokeTime, gulp: 1 }, t || {}));
      this.seed = (opts.seed == null ? (Math.random() * 4294967296) : opts.seed) >>> 0;
      this.reset();
    }
    reset(drink) {
      if (drink) { this.drink = typeof drink === 'string' ? DRINKS[drink] : drink; this.size = this.drink.size || 1; }
      this.seed = (this.seed + 0x9e3779b9) >>> 0;
      this.rand = mkRand(this.seed);
      this.t = -this.countdown; this.over = false; this.winner = -1;
      this.events = [];
      this.p = [this._mk(0), this._mk(1)];
      // the same course for both drinkers: girafe bubble levels, shot zones
      const r = this.rand, d = this.drink;
      this.bubbleAt = [];
      for (let k = 0; k < (d.bubbles || 0); k++) this.bubbleAt.push(clamp(1 - (k + 1) / (d.bubbles + 1) + (r() - 0.5) * 0.08, 0.1, 0.92));
      this.shots = [];
      if (d.kind === 'shots') for (let k = 0; k < d.count; k++) {
        const f = k / Math.max(1, d.count - 1);
        this.shots.push({ c: 0.3 + r() * 0.5, w: lerp(0.34, 0.2, f), P: lerp(1.4, 0.95, f) });
      }
      this.bots = this.botPrm.map((b) => b ? new PintBot(b, this.rand) : null);
      if (d.kind === 'shots') this.bots.forEach((b, i) => { if (b) b.next = Math.max(b.next, this.botShotTime(this.p[i], b.prm, this.rand)); });
      this.cpu = this.bots[1]; // legacy alias
    }
    _mk(i) {
      const tr = this.traits[i];
      return { level: 1, bloat: 0, hic: 0, choke: 0, lock: 0, lockKind: '', breath: 1, lungs: tr.lungs, tempo: 0, rate: 0, eff: 0, inBand: false,
        lastT: -9, lastInt: 9, steady: 0, sips: 0, presses: 0, wasted: 0, foam: 0.25, time: null, done: false, started: false,
        hiccups: 0, chokes: 0, cul: false, culT: 0, combo: 0, maxCombo: 0, judge: '', judgeT: -9,
        perfects: 0, goods: 0, misses: 0, inspires: 0, pauses: 0, falseStart: false, perfectStart: false,
        bubble: null, bubbleIdx: 0, glouglous: 0, dodges: 0,
        shot: 0, shotT0: 0, shotJudges: [], doneAt: null };
    }
    gauss() { return this.rand.gauss(); }
    shotPos(p, t) { const s = this.shots[Math.min(p.shot, this.shots.length - 1)]; return t < p.shotT0 ? 0 : tri(t - p.shotT0, s.P); }
    // when a bot will press for its current shot: the first pass of the marker over the zone centre
    botShotTime(p, q, r) {
      if (p.shot >= this.shots.length) return Infinity;
      const s = this.shots[p.shot], t0 = Math.max(p.shotT0, 0) + 0.18;
      let best = Infinity;
      for (let n = 0; n < 4 && best === Infinity; n++) for (const u of [s.P * s.c / 2, s.P * (1 - s.c / 2)]) {
        const tt = p.shotT0 + u + n * s.P; if (tt >= t0 && tt < best) best = tt;
      }
      return best + r.gauss() * q.shotSigma;
    }

    press(i, tp) {
      const p = this.p[i], T = TUNE, d = this.drink;
      if (this.over || p.done || p.doneAt != null) return;
      // before "BOIS !": a press in the last moments is a false start, earlier ones are ignored
      if (tp < 0) {
        if (tp >= -T.falseWin && !p.falseStart) {
          p.falseStart = true; p.lock = T.falseLock - tp; p.lockKind = 'false';
          this.events.push({ type: 'falsestart', p: i });
        }
        return;
      }
      p.presses++;
      if (d.kind === 'shots') return this._shot(i, tp);
      if (p.hic > 0 || p.choke > 0 || p.lock > 0) { p.wasted++; return; } // stuck: hiccup, choking, false start, glouglou
      const iv = tp - p.lastT;
      if (iv < 0.03) return;                     // ignore double-fired inputs
      // girafe: drinking while the air bubble passes = GLOUGLOU (beer up the nose, stuck a moment)
      if (p.bubble && tp >= p.bubble.open && tp <= p.bubble.close) {
        p.bubble = null; p.glouglous++; p.lock = T.glouLock; p.lockKind = 'glouglou'; p.combo = 0; p.steady = 0;
        p.lastT = tp;
        this.events.push({ type: 'glouglou', p: i });
        return;
      }
      let judge;
      const first = !p.started;
      if (first) {
        p.started = true;
        if (tp <= T.startPerfect && !p.falseStart) {
          p.perfectStart = true; p.breath = Math.max(p.breath, T.startBreath * p.lungs); p.combo = T.startCombo;
          this.events.push({ type: 'perfectstart', p: i });
        }
        judge = 'start';
      } else if (iv >= 0.35) {
        // back from a breath: resuming with the gauge in the gold window fills the lungs past full
        judge = 'resume'; p.pauses++;
        const lo = T.inspire[0] * p.lungs, hi = T.inspire[1] * p.lungs;
        if (p.breath >= lo && p.breath <= hi) {
          p.breath = T.inspireTo * p.lungs; p.inspires++;
          this.events.push({ type: 'inspire', p: i });
        }
      }
      // tempo: an EMA of tap intervals. One long gap (a breath) keeps your rhythm; two in a row
      // means you really are tapping slowly.
      if (iv < 0.4 || (p.lastInt >= 0.4 && iv < 1.2)) {
        const inst = 1 / iv;
        p.tempo = p.tempo > 0 ? p.tempo * 0.6 + inst * 0.4 : inst * 0.7;
        if (p.lastInt < 0.6 && Math.abs(iv - p.lastInt) < 0.25 * p.lastInt) p.steady = Math.min(8, p.steady + 1);
        else p.steady = Math.max(0, p.steady - 2);
      }
      if (!judge) {
        const inst = 1 / iv;
        if (inst < T.band[0] || inst > T.band[1]) judge = 'miss';
        else if (inst >= T.perfect[0] && inst <= T.perfect[1] && (p.lastInt >= 0.35 || Math.abs(iv - p.lastInt) < 0.22 * p.lastInt)) judge = 'perfect';
        else judge = 'good';
      }
      const tier0 = comboTier(p.combo);
      if (judge === 'perfect') { p.perfects++; p.combo++; }
      else if (judge === 'good') { p.goods++; p.combo++; }
      else if (judge === 'miss') { p.misses++; p.combo = 0; }
      p.maxCombo = Math.max(p.maxCombo, p.combo);
      p.judge = judge; p.judgeT = tp;
      const tier = comboTier(p.combo);
      if (tier > tier0) this.events.push({ type: 'combo', p: i, tier, combo: p.combo });
      p.lastInt = iv; p.lastT = tp;
      p.rate = p.tempo;
      const eff = effOf(p.tempo);
      p.eff = eff;
      p.inBand = p.tempo >= T.band[0] && p.tempo <= T.band[1];
      const cm = comboMul(p.combo);
      const mul = (p.cul && p.inBand ? T.culMul : 1) * cm * this.traits[i].gulp * (judge === 'miss' ? T.missMul : 1);
      const sip = T.sip / this.size * eff * mul;
      p.level -= sip; p.sips++;
      p.foam = Math.min(1, p.foam + 0.1);
      p.breath -= T.breathCost;
      this.events.push({ type: 'sip', p: i, sip, eff, rate: p.tempo, inBand: p.inBand, steady: p.steady, double: p.cul && p.inBand, judge, combo: p.combo, mul: cm });
      if (p.level <= 0) {
        p.level = 0; p.done = true; p.time = tp;
        this.over = true; this.winner = i;
        this.events.push({ type: 'finish', p: i, time: tp });
        return;
      }
      if (!p.cul && p.level <= T.culSec) { p.cul = true; p.culT = tp; this.events.push({ type: 'culsec', p: i }); }
      // girafe: the next air bubble starts rumbling when the level passes its mark
      if (p.bubbleIdx < this.bubbleAt.length && p.level <= this.bubbleAt[p.bubbleIdx]) {
        p.bubbleIdx++;
        const b = p.bubble = { warn: tp, open: tp + T.bubbleWarn, close: tp + T.bubbleWarn + T.bubbleOpen };
        this.events.push({ type: 'bubblewarn', p: i, open: b.open, close: b.close });
        if (this.bots[i]) this.bots[i].bubble(tp, p, b);
      }
      if (p.breath <= 0) {
        p.breath = 0; p.choke = this.traits[i].chokeTime; p.chokes++; p.steady = 0; p.combo = 0; p.bloat = Math.max(0, p.bloat - 0.3);
        this.events.push({ type: 'choke', p: i });
      }
    }
    _shot(i, tp) {
      const p = this.p[i], T = TUNE;
      if (p.lock > 0 || tp < p.shotT0) { p.wasted++; return; }
      const s = this.shots[p.shot], pos = this.shotPos(p, tp), dd = Math.abs(pos - s.c);
      const judge = dd <= s.w * 0.2 ? 'perfect' : dd <= s.w / 2 ? 'good' : dd <= s.w / 2 + 0.09 ? 'near' : 'miss';
      const cost = T.shotCost[judge];
      p.shotJudges.push(judge);
      if (judge === 'perfect') { p.perfects++; p.combo++; } else if (judge === 'good') { p.goods++; p.combo++; } else { p.misses++; p.combo = 0; }
      p.maxCombo = Math.max(p.maxCombo, p.combo);
      p.judge = judge; p.judgeT = tp; p.started = true;
      p.shot++; p.level = 1 - p.shot / this.shots.length;
      p.lock = cost; p.lockKind = 'shot'; p.shotT0 = tp + cost; p.lastT = tp;
      this.events.push({ type: 'shot', p: i, judge, idx: p.shot - 1, pos, cost });
      if (p.shot >= this.shots.length) p.doneAt = tp + cost * 0.5;
    }

    // presses: [n0, n1] counts of key presses during this dt (human players), spread evenly.
    step(dt, presses) {
      const t0 = this.t, t1 = t0 + dt, T = TUNE;
      if (!this.over) {
        const list = [];
        for (let i = 0; i < 2; i++) {
          const n = presses && presses[i] | 0;
          for (let k = 0; k < n; k++) list.push(t0 + dt * (k + 1) / n, i);
        }
        let h = 0;
        for (;;) {
          // earliest of: next human press, each bot's next press
          let bt = Infinity, bi = -1;
          for (let i = 0; i < 2; i++) { const b = this.bots[i]; if (b && b.next <= t1 && b.next < bt) { bt = b.next; bi = i; } }
          const ht = h < list.length ? list[h] : Infinity;
          if (bi < 0 && ht === Infinity) break;
          if (ht <= bt) { this.press(list[h + 1], ht); h += 2; } else {
            const tp = Math.max(t0, bt);
            this.press(bi, tp);
            const b = this.bots[bi];
            if (b.next === bt) b.advance(tp, this.p[bi], this);
          }
          if (this.over) break;
        }
        // shots: the last one has to go down before you've finished
        if (!this.over) {
          let wi = -1, wt = Infinity;
          for (let i = 0; i < 2; i++) { const p = this.p[i]; if (p.doneAt != null && p.doneAt <= t1 && p.doneAt < wt) { wt = p.doneAt; wi = i; } }
          if (wi >= 0) {
            const p = this.p[wi];
            p.done = true; p.time = wt; this.over = true; this.winner = wi;
            this.events.push({ type: 'finish', p: wi, time: wt });
          }
        }
      }
      this.t = t1;
      const live = this.t > 0;
      for (let i = 0; i < 2; i++) {
        const p = this.p[i];
        const active = this.t - p.lastT < 0.4;
        if (p.hic > 0) { p.hic = Math.max(0, p.hic - dt); }
        if (p.choke > 0) { p.choke = Math.max(0, p.choke - dt); if (p.choke === 0) p.breath = T.chokeRefill; }
        if (p.lock > 0) { p.lock = Math.max(0, p.lock - dt); if (p.lock === 0) p.lockKind = ''; }
        if (p.bubble && this.t > p.bubble.close) {
          // the bubble passed while you held off
          p.bubble = null; p.dodges++;
          this.events.push({ type: 'bubbledodge', p: i });
        }
        if (this.drink.kind === 'shots') { p.rate = 0; continue; }
        // gauge needle: shows tempo while drinking, sinks when idle
        p.rate = active && p.hic <= 0 && p.choke <= 0 ? p.tempo : p.rate * Math.exp(-6 * dt);
        if (p.rate < 0.3) p.rate = 0;
        if (this.t - p.lastT > 0.6) p.steady = 0;
        if (live && !p.done && p.choke <= 0 && this.t - p.lastT > T.breathDelay && p.breath < p.lungs) p.breath = Math.min(p.lungs, p.breath + T.breathRegen * p.lungs * dt);
        if (live && !p.done && p.hic <= 0) {
          if (active && p.tempo > T.bloatOver) p.bloat += (p.tempo - T.bloatOver) * T.bloatK * dt;
          else p.bloat -= T.bloatDecay * dt;
          p.bloat = clamp(p.bloat, 0, 1);
          if (p.bloat >= 1) {
            p.hic = T.hicTime; p.bloat = 0.35; p.steady = 0; p.hiccups++; p.combo = 0;
            this.events.push({ type: 'hiccup', p: i });
          }
        } else if (p.hic > 0) {
          p.bloat = Math.max(0.35, p.bloat - 0.1 * dt);
        }
        p.foam = Math.max(0.12, p.foam - 0.3 * dt);
      }
    }
    drainEvents() { const e = this.events; this.events = []; return e; }
  }

  // Best-of-three bookkeeping (no timing): which round, who has won what. format: drink keys per manche.
  class PintMatch {
    constructor(format) { this.format = (format || FORMATS.classique.drinks).slice(0, 3); this.reset(); }
    reset() { this.round = 0; this.score = [0, 0]; this.results = []; }
    get def() { return DRINKS[this.format[this.round]] || DRINKS.pinte; }
    record(winner, times, extra) {
      this.score[winner]++;
      this.results.push(Object.assign({ round: this.round, drink: this.def.key, winner, times: times.slice() }, extra || {}));
    }
    get over() { return this.score[0] >= 2 || this.score[1] >= 2; }
    get winner() { return this.score[0] >= 2 ? 0 : this.score[1] >= 2 ? 1 : -1; }
    nextRound() { this.round = Math.min(this.format.length - 1, this.round + 1); }
  }

  // which achievements a finished duel unlocks (stats: per-round player-0 stats from the game)
  function checkAchievements(ctx) {
    // ctx: { won, score, rounds: [{drink, winner, stats}], opponent, level, progress }
    const got = [];
    const r = ctx.rounds || [], me = r.map((x) => x.stats || {});
    const sum = (k) => me.reduce((a, s) => a + (s[k] || 0), 0);
    if (ctx.won) got.push('first');
    if (me.some((s) => s.maxCombo >= 30)) got.push('combo');
    if (sum('inspires') >= 4) got.push('inspire');
    if (sum('perfectStarts') >= 2) got.push('canon');
    if (r.some((x, i) => x.drink === 'girafe' && x.winner === 0 && !me[i].glouglous)) got.push('girafe');
    if (me.some((s) => s.shotJudges && s.shotJudges.length === 5 && s.shotJudges.every((j) => j === 'perfect' || j === 'good') && s.shotJudges.filter((j) => j === 'perfect').length >= 3)) got.push('shots');
    if (ctx.won && sum('hiccups') + sum('chokes') + sum('glouglous') === 0) got.push('clean');
    if (ctx.won && ctx.opponent && ctx.score && ctx.score[1] === 0) got.push('blank');
    if (ctx.won && ctx.opponent === 'jeanmi') got.push('boss');
    if (ctx.progress && REGULARS.every((g) => ctx.progress[g.id] && ctx.progress[g.id].hard)) got.push('legend');
    return got;
  }


  // ---------------------------------------------------------------- career progress (Save.data.pint)
  const LEVEL_FR = { get easy() { return isEN() ? 'Easy' : 'Facile'; }, normal: 'Normal', get hard() { return isEN() ? 'Hard' : 'Difficile'; } };
  const LEVEL_REWARD = { easy: 0.7, normal: 1, hard: 1.5 };
  const LOSS_REWARD = 5;
  const freshProg = () => ({ beaten: {}, ach: {}, duels: 0, wins: 0, best: {}, tut: false });
  function loadProg(data) { return Object.assign(freshProg(), data ? JSON.parse(JSON.stringify(data)) : {}); }
  const isBeaten = (prog, id) => { const b = prog && prog.beaten && prog.beaten[id]; return !!(b && (b.easy || b.normal || b.hard)); };
  const isUnlocked = (prog, i) => i <= 0 || isBeaten(prog, REGULARS[i - 1].id);
  // the next regular to beat (or the boss once everyone is beaten)
  const currentIdx = (prog) => { const k = REGULARS.findIndex((r, i) => isUnlocked(prog, i) && !isBeaten(prog, r.id)); return k >= 0 ? k : REGULARS.length - 1; };
  // credits for beating a regular at a level; the first win against him counts double
  const rewardFor = (reg, level, first) => Math.round(reg.reward * (LEVEL_REWARD[level] || 1) * (first ? 2 : 1));
  // book a finished duel against a regular into prog (mutated): returns { reward, first, unlocked, achs }
  function settleDuel(prog, ctx) {
    // ctx: { regIdx, level, won, score, rounds: [{drink, winner, stats}] }
    const r = REGULARS[ctx.regIdx], won = !!ctx.won;
    const res = { reward: 0, achs: [], first: false, unlocked: null };
    prog.duels++; if (won) prog.wins++;
    const rec = prog.beaten[r.id] || (prog.beaten[r.id] = {});
    res.first = won && !(rec.easy || rec.normal || rec.hard);
    if (won) rec[ctx.level] = (rec[ctx.level] || 0) + 1;
    res.reward = won ? rewardFor(r, ctx.level, res.first) : LOSS_REWARD;
    if (res.first && ctx.regIdx + 1 < REGULARS.length) res.unlocked = REGULARS[ctx.regIdx + 1];
    const got = checkAchievements({ won, score: ctx.score, rounds: ctx.rounds || [], opponent: r.id, level: ctx.level, progress: prog.beaten });
    for (const id of got) {
      if (prog.ach[id]) continue;
      const a = ACHIEVEMENTS.find((x) => x.id === id);
      prog.ach[id] = Date.now(); res.achs.push(a); res.reward += a.reward;
    }
    return res;
  }

  // ---------------------------------------------------------------- rendering
  let PintGame;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const W = 1600, H = 900;
    const FONT = '"Marker Felt","Chalkboard SE","Comic Sans MS","Trebuchet MS",system-ui,sans-serif';
    const SKIN = ['#f3c6a0', '#e2a97c'];
    const HAIR = ['#3b281c', '#c2571d'];
    const COUNTER_Y = 650;
    const GLASS_HW_TOP = 50, GLASS_HW_BOT = 36, GLASS_H = 95;
    const GLASS = [[-GLASS_HW_TOP, -GLASS_H], [GLASS_HW_TOP, -GLASS_H], [GLASS_HW_BOT, GLASS_H], [-GLASS_HW_BOT, GLASS_H]];
    const MOUTH = [14, 418];

    const polyArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; };
    const clipGE = (poly, u, c) => {
      const out = [], n = poly.length;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        const da = a[0] * u[0] + a[1] * u[1] - c, db = b[0] * u[0] + b[1] * u[1] - c;
        if (da >= 0) out.push(a);
        if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      }
      return out;
    };
    const rr = (ctx, x, y, w, h, r) => {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    };
    const polyPath = (ctx, p) => { ctx.beginPath(); p.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); };
    const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; };

    PintGame = class PintGame {
      constructor(container, opts) {
        opts = opts || {};
        this.container = container;
        this.mode = opts.mode === 'duo' ? 'duo' : 'cpu';
        this.difficulty = opts.difficulty || 'normal';
        this.names = opts.names || (this.mode === 'duo' ? ['Joueur 1', 'Joueur 2'] : ['Toi', 'Jean-Mi']);
        this.colors = opts.colors || ['#2f6fe0', '#d8343a'];
        this.audio = opts.audio || null;
        this.onFinish = opts.onFinish || null;
        this.onQuit = opts.onQuit || null;
        this.sim = new PintSim({ mode: this.mode, difficulty: this.difficulty });
        this.dead = false;
        this.phase = 'intro'; this.phaseT = 0; this.time = 0;
        this.pending = [0, 0];
        this.parts = []; this.texts = [];
        this.shake = 0; this.santeT = 0; this.cdLast = -1; this.cheerDone = false;
        this.vis = [this._mkVis(0), this._mkVis(1)];
        this.sndT = [-9, -9];

        const cv = this.canvas = document.createElement('canvas');
        cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none;user-select:none;-webkit-user-select:none;';
        container.appendChild(cv);
        this.ctx = cv.getContext('2d');
        this.dpr = 1; this.cw = 0; this.ch = 0;
        this._resize();

        this._onKey = (e) => this._keydown(e);
        this._onPtr = (e) => this._pointer(e);
        this._onResize = () => this._resize();
        window.addEventListener('keydown', this._onKey, true);
        window.addEventListener('resize', this._onResize);
        cv.addEventListener('pointerdown', this._onPtr);
        this._last = 0;
        this._loop = (ts) => {
          if (this.dead) return;
          this.raf = requestAnimationFrame(this._loop);
          const dt = this._last ? Math.min(0.05, (ts - this._last) / 1000) : 0;
          this._last = ts;
          this.step(dt); this.render();
        };
        this.raf = requestAnimationFrame(this._loop);
      }

      _mkVis(i) {
        const bubbles = [];
        for (let k = 0; k < 16; k++) bubbles.push({ x: Math.random() * 1.6 - 0.8, y: Math.random(), s: 1.5 + Math.random() * 2.5, sp: 0.15 + Math.random() * 0.25 });
        return { tilt: 0, raise: 0, sad: 0, pulse: 0, keyDown: 0, rate: 0, bloat: 0, hic: 0, bubbles, nod: 0, lastLevel: 1, steadyFlash: 0 };
      }

      destroy() {
        if (this.dead) return;
        this.dead = true;
        if (this.raf) cancelAnimationFrame(this.raf);
        window.removeEventListener('keydown', this._onKey, true);
        window.removeEventListener('resize', this._onResize);
        if (this.canvas) {
          this.canvas.removeEventListener('pointerdown', this._onPtr);
          if (this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
        }
      }

      _snd(type) { try { if (this.audio && this.audio.play) this.audio.play(type); } catch (e) { /* ignore */ } }

      // ---------------------------------------------------------- input
      _keydown(e) {
        if (this.dead) return;
        const c = e.code;
        if (c === 'Escape') { e.preventDefault(); if (this.onQuit) this.onQuit(); return; }
        if (c !== 'Space' && c !== 'Enter' && c !== 'NumpadEnter') return;
        e.preventDefault();
        if (e.repeat) return;
        if (c === 'Space') this._press(0);
        else this._press(this.mode === 'duo' ? 1 : -1);
      }
      _pointer(e) {
        if (this.dead) return;
        e.preventDefault();
        const r = this.canvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        if (x > r.width - 110 && y < 46) { if (this.onQuit) this.onQuit(); return; }
        this._press(this.mode === 'duo' ? (x < r.width / 2 ? 0 : 1) : 0);
      }
      _press(i) {
        if (this.phase === 'intro') { this._startRound(); return; }
        if (this.phase === 'result') { if (this.phaseT > 1.0) this._startRound(); return; }
        if (this.phase === 'drinking' && i >= 0) { this.pending[i]++; this.vis[i].keyDown = 1; }
        else if (this.phase === 'countdown' && i >= 0) this.vis[i].keyDown = 1;
      }
      _startRound() {
        this.phase = 'countdown'; this.phaseT = 0; this.cdLast = -1; this.cheerDone = false;
        this.pending = [0, 0]; this.parts.length = 0; this.texts.length = 0; this.shake = 0;
        this.sim.reset();
        this.vis = [this._mkVis(0), this._mkVis(1)];
      }
      _resize() {
        const r = this.container.getBoundingClientRect();
        const w = Math.max(1, r.width | 0 || this.container.clientWidth || 800);
        const h = Math.max(1, r.height | 0 || this.container.clientHeight || 450);
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        if (w === this.cw && h === this.ch && dpr === this.dpr) return;
        this.cw = w; this.ch = h; this.dpr = dpr;
        this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      }

      // ---------------------------------------------------------- update
      step(dt) {
        if (this.dead) return;
        this.time += dt; this.phaseT += dt;
        const sim = this.sim;
        if (this.phase === 'countdown') {
          const n = Math.floor(this.phaseT / 0.8);
          if (n !== this.cdLast && n <= 3) {
            this.cdLast = n;
            if (n < 3) this._snd('countdown');
            else { this._snd('clink'); this._snd('go'); this._beginDrinking(); }
          }
        }
        if (this.phase === 'drinking') {
          const pr = this.pending; this.pending = [0, 0];
          sim.step(dt, pr);
          this._events();
          if (sim.over) this._finish();
        } else if (this.phase === 'result') {
          sim.step(dt, null); sim.drainEvents();
          if (this.phaseT < 3.5) for (let k = 0; k < 2; k++) this._confetti(1);
        }
        this.santeT = Math.max(0, this.santeT - dt);
        this._updateVis(dt);
        this._updateParts(dt);
        this.shake *= Math.exp(-6 * dt);
      }
      _beginDrinking() {
        this.phase = 'drinking'; this.phaseT = 0; this.santeT = 0.9; this.pending = [0, 0];
        this.sim.reset();
      }
      _events() {
        for (const ev of this.sim.drainEvents()) {
          const v = this.vis[ev.p];
          if (ev.type === 'sip') {
            v.pulse = 1;
            if (this.time - this.sndT[ev.p] >= 1 / 12) { this.sndT[ev.p] = this.time; this._snd('gulp'); }
            this._spray(ev.p, 1);
            if (ev.steady >= 6 && v.steadyFlash <= 0 && this.sim.p[ev.p].sips % 10 === 0) {
              v.steadyFlash = 1; this._popup(ev.p, 'RYTHME !', '#F5D58A', 210);
            }
          } else if (ev.type === 'hiccup') {
            this._spray(ev.p, 14); this.shake = Math.max(this.shake, 9);
            this._popup(ev.p, 'HIC !', '#ffe14d', 250);
            this._snd('groan');
          }
        }
      }
      _finish() {
        const sim = this.sim, w = sim.winner;
        this.phase = 'result'; this.phaseT = 0;
        this.shake = 22;
        this._snd('burp');
        this._confetti(150);
        const times = [sim.p[0].time, sim.p[1].time];
        if (this.onFinish) { try { this.onFinish({ winner: w, times, mode: this.mode }); } catch (e) { /* ignore */ } }
      }
      _updateVis(dt) {
        const sim = this.sim;
        for (let i = 0; i < 2; i++) {
          const v = this.vis[i], p = sim.p[i];
          let target = 0, raise = 0, sad = 0;
          if (this.phase === 'drinking') {
            const active = !p.done && p.hic <= 0 && (sim.t - p.lastT) < 0.3;
            target = p.hic > 0 ? 0.08 : (active ? 1 : 0.12);
          } else if (this.phase === 'result') {
            if (sim.winner === i) raise = 1; else { sad = 1; target = 0.1; }
          }
          v.tilt += (target - v.tilt) * Math.min(1, dt * 12);
          v.raise += (raise - v.raise) * Math.min(1, dt * 7);
          v.sad += (sad - v.sad) * Math.min(1, dt * 4);
          v.pulse = Math.max(0, v.pulse - dt * 7);
          v.keyDown = Math.max(0, v.keyDown - dt * 9);
          v.steadyFlash = Math.max(0, v.steadyFlash - dt);
          v.rate += (p.rate - v.rate) * Math.min(1, dt * 10);
          v.bloat += (p.bloat - v.bloat) * Math.min(1, dt * 10);
          v.hic = p.hic > 0 ? p.hic / HIC_TIME : 0;
          for (const b of v.bubbles) { b.y += b.sp * dt * (1 + v.pulse * 2); if (b.y > 1) { b.y = 0; b.x = Math.random() * 1.6 - 0.8; } }
        }
      }
      _charX(i) { return i === 0 ? 400 : 1200; }
      _spray(i, n) {
        const cx = this._charX(i), sx = i === 0 ? 1 : -1;
        const hic = n > 3;
        for (let k = 0; k < n; k++) {
          const a = hic ? (-Math.PI / 2 + (Math.random() - 0.5) * 2.6) : (-Math.PI / 2 + (Math.random() - 0.3) * 1.4);
          const sp = hic ? 220 + Math.random() * 320 : 90 + Math.random() * 160;
          this.parts.push({ x: cx + sx * (hic ? MOUTH[0] : -60 + 0), y: hic ? MOUTH[1] : 400, vx: Math.cos(a) * sp * sx * (hic ? 1 : 0.8), vy: Math.sin(a) * sp,
            life: 0.7 + Math.random() * 0.5, age: 0, r: hic ? 4 + Math.random() * 7 : 2 + Math.random() * 3.5,
            col: Math.random() < 0.65 ? '#fff6dc' : '#f4b633', kind: 'drop' });
        }
      }
      _popup(i, text, col, y) { this.texts.push({ x: this._charX(i) + (i ? -30 : 30), y, vy: -60, life: 1.1, age: 0, text, col }); }
      _confetti(n) {
        const cols = ['#E8B64C', '#F4EFE6', this.colors[0], this.colors[1], '#F5D58A', '#E8B64C'];
        for (let k = 0; k < n; k++) this.parts.push({ x: Math.random() * W, y: -20 - Math.random() * 200, vx: (Math.random() - 0.5) * 160, vy: 80 + Math.random() * 200,
          life: 3.5 + Math.random() * 1.5, age: 0, r: 5 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10,
          col: cols[(Math.random() * cols.length) | 0], kind: 'conf' });
      }
      _updateParts(dt) {
        for (const p of this.parts) {
          p.age += dt;
          if (p.kind === 'drop') { p.vy += 900 * dt; } else { p.vy = Math.min(p.vy + 60 * dt, 260); p.rot += p.vr * dt; p.vx *= (1 - dt * 0.4); p.x += Math.sin(p.age * 4 + p.rot) * 30 * dt; }
          p.x += p.vx * dt; p.y += p.vy * dt;
        }
        this.parts = this.parts.filter(p => p.age < p.life);
        if (this.parts.length > 700) this.parts.splice(0, this.parts.length - 700);
        for (const t of this.texts) { t.age += dt; t.y += t.vy * dt; }
        this.texts = this.texts.filter(t => t.age < t.life);
      }

      // ---------------------------------------------------------- drawing
      render() {
        if (this.dead) return;
        this._resize();
        const ctx = this.ctx, cw = this.cw, ch = this.ch, dpr = this.dpr;
        const s = Math.min(cw / W, ch / H);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#2a1a10'; ctx.fillRect(0, 0, cw, ch);
        ctx.save();
        const sh = this.shake;
        ctx.translate((cw - W * s) / 2 + (sh ? (Math.random() - 0.5) * sh : 0), (ch - H * s) / 2 + (sh ? (Math.random() - 0.5) * sh : 0));
        ctx.scale(s, s);
        this._scene(ctx);
        for (let i = 0; i < 2; i++) this._drinker(ctx, i);
        this._drawParts(ctx, 'drop');
        this._counter(ctx);
        for (let i = 0; i < 2; i++) this._gauges(ctx, i);
        this._drawParts(ctx, 'conf');
        this._popups(ctx);
        this._overlay(ctx);
        ctx.restore();
        // quit pill in screen space
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(ctx, cw - 100, 8, 92, 30, 15); ctx.fill();
        ctx.fillStyle = '#f3e6d0'; ctx.font = 'bold 14px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('ÉCHAP  ✕', cw - 54, 24);
      }

      _text(ctx, str, x, y, size, col, o) {
        o = o || {};
        ctx.font = (o.weight || 'bold') + ' ' + size + 'px ' + FONT;
        ctx.textAlign = o.align || 'center'; ctx.textBaseline = o.base || 'middle';
        if (o.stroke) { ctx.lineWidth = o.sw || Math.max(3, size / 8); ctx.strokeStyle = o.stroke; ctx.lineJoin = 'round'; ctx.strokeText(str, x, y); }
        ctx.fillStyle = col; ctx.fillText(str, x, y);
      }

      _scene(ctx) {
        const X0 = -3000, X1 = 4600;
        // wallpaper
        let g = ctx.createLinearGradient(0, 0, 0, 440);
        g.addColorStop(0, '#3a1a1e'); g.addColorStop(1, '#4a2226');
        ctx.fillStyle = g; ctx.fillRect(X0, -2000, X1 - X0, 2440);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        for (let x = -3000; x < 4600; x += 80) for (let y = 20; y < 440; y += 80) {
          ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x + 14, y); ctx.lineTo(x, y + 14); ctx.lineTo(x - 14, y); ctx.fill();
        }
        // wainscot
        g = ctx.createLinearGradient(0, 440, 0, 700);
        g.addColorStop(0, '#6b4429'); g.addColorStop(1, '#4a2d1a');
        ctx.fillStyle = g; ctx.fillRect(X0, 440, X1 - X0, 300);
        ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 3;
        for (let x = -3000; x < 4600; x += 90) { ctx.beginPath(); ctx.moveTo(x, 452); ctx.lineTo(x, 700); ctx.stroke(); }
        ctx.fillStyle = '#8a5a35'; ctx.fillRect(X0, 430, X1 - X0, 14);
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(X0, 444, X1 - X0, 5);

        // frames
        this._frame(ctx, 70, 170, 150, 190, (c) => { // trophy
          c.fillStyle = '#e6b94a'; c.beginPath(); c.moveTo(-30, -40); c.lineTo(30, -40); c.quadraticCurveTo(30, 5, 0, 12); c.quadraticCurveTo(-30, 5, -30, -40); c.fill();
          c.fillRect(-5, 10, 10, 28); c.fillRect(-24, 36, 48, 10);
          c.strokeStyle = '#e6b94a'; c.lineWidth = 6; c.beginPath(); c.arc(-33, -24, 14, Math.PI / 2, Math.PI * 1.5); c.stroke(); c.beginPath(); c.arc(33, -24, 14, -Math.PI / 2, Math.PI / 2); c.stroke();
        });
        this._frame(ctx, 1380, 170, 150, 190, (c) => { // posts + ball
          c.strokeStyle = '#f2ead4'; c.lineWidth = 6; c.beginPath(); c.moveTo(-34, -52); c.lineTo(-34, 6); c.moveTo(34, -52); c.lineTo(34, 6); c.moveTo(-34, 6); c.lineTo(34, 6); c.moveTo(0, 6); c.lineTo(0, 44); c.stroke();
          c.fillStyle = '#a3521f'; c.beginPath(); c.ellipse(0, 40, 26, 15, -0.4, 0, 6.3); c.fill();
          c.strokeStyle = '#f2ead4'; c.lineWidth = 2; c.beginPath(); c.moveTo(-12, 47); c.lineTo(12, 33); c.stroke();
        });

        // bunting
        const cols = [this.colors[0], '#ffffff', this.colors[1], '#E8B64C'];
        ctx.strokeStyle = '#d9c9a3'; ctx.lineWidth = 3; ctx.beginPath();
        for (let u = 0; u <= 1.001; u += 0.02) { const x = u * W, y = 20 + 62 * (1 - Math.pow(2 * u - 1, 2)); u ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        ctx.stroke();
        for (let k = 0; k < 23; k++) {
          const u = (k + 0.5) / 23, x = u * W, y = 20 + 62 * (1 - Math.pow(2 * u - 1, 2));
          const sway = Math.sin(this.time * 1.5 + k) * 0.05;
          ctx.save(); ctx.translate(x, y); ctx.rotate(sway);
          ctx.fillStyle = cols[k % 4]; ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(26, 0); ctx.lineTo(0, 54); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 2; ctx.stroke();
          ctx.restore();
        }

        // lamps + glow
        for (const lx of [210, 1390]) {
          ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, 108); ctx.stroke();
          ctx.fillStyle = '#111A2E'; ctx.beginPath(); ctx.moveTo(lx - 16, 108); ctx.lineTo(lx + 16, 108); ctx.lineTo(lx + 46, 150); ctx.lineTo(lx - 46, 150); ctx.fill();
          ctx.fillStyle = '#ffe9a6'; ctx.beginPath(); ctx.ellipse(lx, 151, 30, 7, 0, 0, 6.3); ctx.fill();
        }
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (const lx of [210, 1390, 800]) {
          const gg = ctx.createRadialGradient(lx, 160, 10, lx, 220, 380);
          gg.addColorStop(0, 'rgba(255,190,90,0.38)'); gg.addColorStop(1, 'rgba(255,170,60,0)');
          ctx.fillStyle = gg; ctx.fillRect(lx - 400, -200, 800, 900);
        }
        ctx.restore();

        this._chalkboard(ctx);
      }
      _frame(ctx, x, y, w, h, draw) {
        ctx.fillStyle = '#2c1b10'; rr(ctx, x - 6, y - 6, w + 12, h + 12, 6); ctx.fill();
        ctx.fillStyle = '#e8dcc0'; rr(ctx, x, y, w, h, 3); ctx.fill();
        ctx.fillStyle = '#111A2E'; ctx.fillRect(x + 12, y + 12, w - 24, h - 24);
        ctx.save(); ctx.translate(x + w / 2, y + h / 2); draw(ctx); ctx.restore();
      }
      _chalkboard(ctx) {
        const x = 560, y = 112, w = 480, h = 168;
        ctx.fillStyle = '#4b2e1b'; rr(ctx, x - 12, y - 12, w + 24, h + 24, 10); ctx.fill();
        ctx.fillStyle = '#16202a'; rr(ctx, x, y, w, h, 6); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(x + 30, y + h - 20); ctx.lineTo(x + 200, y + h - 28); ctx.stroke();
        const chalk = '#f1efe4';
        this._text(ctx, '3ÈME MI-TEMPS', 800, y + 42, 46, chalk);
        ctx.strokeStyle = 'rgba(241,239,228,0.6)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(620, y + 74); ctx.lineTo(980, y + 74); ctx.stroke();
        const sim = this.sim;
        if (this.phase === 'drinking' || this.phase === 'result') {
          const t = this.phase === 'result' && sim.winner >= 0 ? sim.p[sim.winner].time : sim.t;
          ctx.save(); ctx.font = 'bold 66px system-ui, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd86b'; ctx.fillText(t.toFixed(2) + ' s', 800, y + 120); ctx.restore();
        } else {
          this._text(ctx, 'Le premier qui finit sa pinte !', 800, y + 120, 28, chalk);
        }
      }

      _counter(ctx) {
        const X0 = -3000, X1 = 4600;
        let g = ctx.createLinearGradient(0, COUNTER_Y, 0, COUNTER_Y + 50);
        g.addColorStop(0, '#c58a4e'); g.addColorStop(1, '#9a6434');
        ctx.fillStyle = g; ctx.fillRect(X0, COUNTER_Y, X1 - X0, 48);
        ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(X0, COUNTER_Y, X1 - X0, 5);
        ctx.fillStyle = '#d4a53a'; ctx.fillRect(X0, COUNTER_Y + 48, X1 - X0, 8);
        g = ctx.createLinearGradient(0, COUNTER_Y + 56, 0, 1100);
        g.addColorStop(0, '#5a361d'); g.addColorStop(1, '#2e1a0e');
        ctx.fillStyle = g; ctx.fillRect(X0, COUNTER_Y + 56, X1 - X0, 700);
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 3;
        for (let x = -3000; x < 4600; x += 120) { ctx.beginPath(); ctx.moveTo(x, COUNTER_Y + 60); ctx.lineTo(x, 1100); ctx.stroke(); }
        // tap + crisps
        ctx.fillStyle = '#b9bcc2'; rr(ctx, 780, 590, 40, 62, 8); ctx.fill();
        ctx.fillStyle = '#d4a53a'; rr(ctx, 766, 580, 68, 22, 8); ctx.fill();
        ctx.fillStyle = '#8f9399'; ctx.fillRect(793, 560, 14, 30);
        ctx.fillStyle = '#7a4a28'; ctx.beginPath(); ctx.ellipse(800, 650, 46, 9, 0, 0, 6.3); ctx.fill();
        for (const cx of [380, 1220]) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(cx, COUNTER_Y + 22, 70, 9, 0, 0, 6.3); ctx.fill(); }
      }

      _gauges(ctx, i) {
        const cx = this._charX(i), v = this.vis[i], p = this.sim.p[i];
        const x = cx - 250, y = 716, w = 500, h = 160;
        ctx.fillStyle = 'rgba(15,8,4,0.62)'; rr(ctx, x, y, w, h, 18); ctx.fill();
        ctx.strokeStyle = this.colors[i]; ctx.lineWidth = 4; rr(ctx, x, y, w, h, 18); ctx.stroke();
        // keycap
        const cpu = this.mode === 'cpu' && i === 1;
        const label = cpu ? 'JEAN-MI' : (i === 0 ? 'ESPACE' : 'ENTRÉE');
        const kx = x + 20, ky = y + 24 + v.keyDown * 7;
        ctx.fillStyle = '#26130a'; rr(ctx, kx, y + 38, 112, 100, 14); ctx.fill();
        const kg = ctx.createLinearGradient(0, ky, 0, ky + 92);
        kg.addColorStop(0, '#fbf3e2'); kg.addColorStop(1, '#d9c9a8');
        ctx.fillStyle = kg; rr(ctx, kx, ky + 14, 112, 92 - v.keyDown * 7, 14); ctx.fill();
        this._text(ctx, label, kx + 56, ky + 58, label.length > 5 ? 23 : 30, '#3a2412');
        if (!cpu) this._text(ctx, 'ou tape', kx + 56, ky + 86, 14, '#7a6040', { weight: 'normal' });
        // bars
        const bx = x + 156, bw = 322;
        this._text(ctx, 'RYTHME', bx, y + 34, 17, '#f3e6d0', { align: 'left' });
        this._text(ctx, Math.max(0, Math.round(p.level * 100)) + ' %', bx + bw, y + 34, 17, '#ffd86b', { align: 'right' });
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(ctx, bx, y + 46, bw, 24, 12); ctx.fill();
        const maxR = 15;
        // zones
        ctx.save(); rr(ctx, bx, y + 46, bw, 24, 12); ctx.clip();
        ctx.fillStyle = 'rgba(232,182,76,0.3)'; ctx.fillRect(bx + bw * 6.5 / maxR, y + 46, bw * 3.5 / maxR, 24);
        ctx.fillStyle = 'rgba(230,70,60,0.25)'; ctx.fillRect(bx + bw * 10.5 / maxR, y + 46, bw * (maxR - 10.5) / maxR, 24);
        const rf = clamp(v.rate / maxR, 0, 1);
        ctx.fillStyle = v.rate > 10.5 ? '#ff6a4a' : (v.rate >= 6.5 ? '#E8B64C' : '#ffd25a');
        ctx.fillRect(bx, y + 46, bw * rf, 24);
        ctx.restore();
        this._text(ctx, 'GONFLETTE', bx, y + 98, 17, '#f3e6d0', { align: 'left' });
        if (v.hic > 0) this._text(ctx, 'HOQUET !', bx + bw, y + 98, 20, '#ffe14d', { align: 'right' });
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(ctx, bx, y + 110, bw, 24, 12); ctx.fill();
        ctx.save(); rr(ctx, bx, y + 110, bw, 24, 12); ctx.clip();
        const b = clamp(v.bloat, 0, 1);
        const bg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
        bg.addColorStop(0, '#ffd25a'); bg.addColorStop(0.6, '#ff9a3c'); bg.addColorStop(1, '#ee3b30');
        ctx.fillStyle = bg;
        const flash = b > 0.8 && Math.sin(this.time * 24) > 0;
        ctx.fillRect(bx, y + 110, bw * b, 24);
        if (flash) { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(bx, y + 110, bw * b, 24); }
        ctx.restore();
      }

      // glass: transform handled by caller, draws only inside glass frame
      _glass(ctx, v, level, foam, a) {
        const u = [Math.sin(a), Math.cos(a)];
        ctx.save();
        ctx.fillStyle = 'rgba(210,235,255,0.12)'; polyPath(ctx, GLASS); ctx.fill();
        if (level > 0.003) {
          const total = polyArea(GLASS);
          let lo = -200, hi = 200;
          for (let k = 0; k < 14; k++) {
            const mid = (lo + hi) / 2;
            if (polyArea(clipGE(GLASS, u, mid)) > level * total) lo = mid; else hi = mid;
          }
          const c = (lo + hi) / 2;
          const ft = 5 + 26 * foam;
          const foamPoly = clipGE(GLASS, u, c - ft);
          const liq = clipGE(GLASS, u, c);
          if (foamPoly.length > 2) { polyPath(ctx, foamPoly); ctx.fillStyle = '#fff6dc'; ctx.fill(); }
          if (liq.length > 2) {
            const bg = ctx.createLinearGradient(-40, 0, 40, 0);
            bg.addColorStop(0, '#f8b723'); bg.addColorStop(0.55, '#e48d0f'); bg.addColorStop(1, '#c46d08');
            polyPath(ctx, liq); ctx.fillStyle = bg; ctx.fill();
            ctx.save(); polyPath(ctx, liq); ctx.clip();
            ctx.fillStyle = 'rgba(255,240,180,0.55)';
            for (const b of v.bubbles) {
              const hw = GLASS_HW_BOT + (GLASS_HW_TOP - GLASS_HW_BOT) * b.y;
              ctx.beginPath(); ctx.arc(b.x * hw * 0.9, GLASS_H - 2 * GLASS_H * b.y, b.s, 0, 6.3); ctx.fill();
            }
            ctx.restore();
          }
        }
        ctx.restore();
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(235,248,255,0.75)'; ctx.lineWidth = 5; polyPath(ctx, GLASS); ctx.stroke();
        ctx.fillStyle = 'rgba(235,248,255,0.35)'; ctx.beginPath(); ctx.moveTo(-36, 95); ctx.lineTo(36, 95); ctx.lineTo(34, 76); ctx.lineTo(-34, 76); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-34, -64); ctx.lineTo(-27, 62); ctx.stroke();
        ctx.restore();
      }

      _drinker(ctx, i) {
        const v = this.vis[i], p = this.sim.p[i], sim = this.sim;
        const col = this.colors[i], skin = SKIN[i], hair = HAIR[i];
        const sx = i === 0 ? 1 : -1;
        const hicA = v.hic, bloat = clamp(v.bloat, 0, 1);
        const win = v.raise, sad = v.sad;
        const drinkT = v.tilt;
        const puff = Math.max(hicA * 1, bloat * 0.55);
        const slump = sad * 16 + Math.sin(this.time * 40) * hicA * 3 + v.pulse * 2;
        ctx.save();
        ctx.translate(this._charX(i), 0); ctx.scale(sx, 1);

        // glass pose
        const thetaMax = 1.5 + (1 - p.level) * 0.5;
        let a = -(0.06 + drinkT * (thetaMax - 0.06));
        const rimVec = (aa) => [95 * Math.sin(aa), -95 * Math.cos(aa)];
        const rv = rimVec(-thetaMax);
        const A1 = [MOUTH[0] - rv[0], MOUTH[1] - rv[1] + slump];
        const A0 = [150, 585 + slump];
        let ax = lerp(A0[0], A1[0], drinkT), ay = lerp(A0[1], A1[1], drinkT);
        ax = lerp(ax, 110 + Math.sin(this.time * 7) * 6, win); ay = lerp(ay, 275 + Math.cos(this.time * 9) * 8, win);
        a = lerp(a, -0.1 + Math.sin(this.time * 7) * 0.12, win);
        ay += v.pulse * 3;

        // far arm
        ctx.lineCap = 'round';
        ctx.strokeStyle = col; ctx.lineWidth = 40;
        ctx.beginPath(); ctx.moveTo(-92, 500 + slump); ctx.lineTo(-122, 600 + slump); ctx.stroke();
        ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(-124, 618 + slump, 20, 0, 6.3); ctx.fill();

        // torso
        ctx.save(); ctx.translate(0, slump);
        const w = 1 + bloat * 0.12 + hicA * 0.04;
        ctx.beginPath(); ctx.moveTo(-100 * w, 525); ctx.quadraticCurveTo(-106 * w, 468, -60, 462); ctx.lineTo(60, 462);
        ctx.quadraticCurveTo(106 * w, 468, 100 * w, 525); ctx.lineTo(116 * w, 720); ctx.lineTo(-116 * w, 720); ctx.closePath();
        ctx.fillStyle = col; ctx.fill();
        ctx.save(); ctx.clip();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        for (let yy = 548; yy < 720; yy += 64) ctx.fillRect(-140, yy, 280, 26);
        const sg = ctx.createLinearGradient(-110, 0, 110, 0);
        sg.addColorStop(0, 'rgba(0,0,0,0.25)'); sg.addColorStop(0.45, 'rgba(255,255,255,0.08)'); sg.addColorStop(1, 'rgba(0,0,0,0.3)');
        ctx.fillStyle = sg; ctx.fillRect(-140, 440, 280, 300);
        ctx.restore();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(-34, 460); ctx.lineTo(34, 460); ctx.lineTo(0, 512); ctx.closePath(); ctx.fill();
        ctx.fillStyle = skin; ctx.beginPath(); ctx.moveTo(-24, 462); ctx.lineTo(24, 462); ctx.lineTo(0, 498); ctx.closePath(); ctx.fill();
        ctx.restore();

        // neck
        ctx.fillStyle = skin; ctx.fillRect(-22, 425 + slump, 44, 50);
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(-22, 425 + slump, 44, 14);

        // head
        const headRot = -0.22 * drinkT - 0.08 * win + 0.2 * sad + Math.sin(this.time * 38) * 0.06 * hicA + v.pulse * -0.03;
        ctx.save();
        ctx.translate(0, 452 + slump); ctx.rotate(headRot); ctx.translate(Math.sin(this.time * 33) * 3 * hicA, -66 + sad * 6);
        // ears
        ctx.fillStyle = skin;
        ctx.beginPath(); ctx.ellipse(-58, 6, 13, 17, 0, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.ellipse(58, 6, 13, 17, 0, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(190,90,70,0.35)'; ctx.beginPath(); ctx.ellipse(-58, 6, 6, 10, 0, 0, 6.3); ctx.fill();
        // face
        ctx.fillStyle = skin; ctx.beginPath(); ctx.ellipse(0, 0, 58, 64, 0, 0, 6.3); ctx.fill();
        // cheeks puff
        if (puff > 0.05) {
          const pr = 8 + puff * 20;
          ctx.fillStyle = skin;
          ctx.beginPath(); ctx.arc(-52, 24, pr, 0, 6.3); ctx.fill();
          ctx.beginPath(); ctx.arc(52, 24, pr, 0, 6.3); ctx.fill();
        }
        // redness
        const red = clamp(bloat * 0.75 + hicA * 0.25, 0, 0.85);
        if (red > 0.02) {
          ctx.fillStyle = 'rgba(225,45,40,' + red + ')';
          ctx.beginPath(); ctx.ellipse(0, 0, 58, 64, 0, 0, 6.3); ctx.fill();
          if (puff > 0.05) { const pr = 8 + puff * 20; ctx.beginPath(); ctx.arc(-52, 24, pr, 0, 6.3); ctx.fill(); ctx.beginPath(); ctx.arc(52, 24, pr, 0, 6.3); ctx.fill(); }
        }
        // hair
        ctx.fillStyle = hair; ctx.beginPath(); ctx.ellipse(0, -8, 62, 62, 0, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-58, -14); ctx.quadraticCurveTo(-30, -44, 4, -26); ctx.quadraticCurveTo(30, -40, 58, -14); ctx.lineTo(58, -30); ctx.lineTo(-58, -30); ctx.fill();
        if (i === 1) { // ginger stubble beard
          ctx.fillStyle = 'rgba(194,87,29,0.55)'; ctx.beginPath(); ctx.ellipse(0, 36, 44, 26, 0, 0, Math.PI); ctx.fill();
        }
        // blush + nose
        ctx.fillStyle = 'rgba(255,120,120,0.35)';
        ctx.beginPath(); ctx.ellipse(-34, 16, 12, 8, 0, 0, 6.3); ctx.fill(); ctx.beginPath(); ctx.ellipse(34, 16, 12, 8, 0, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(160,80,50,0.35)'; ctx.beginPath(); ctx.ellipse(2, 8, 8, 10, 0, 0, 6.3); ctx.fill();

        // eyes
        const closed = drinkT > 0.55 && hicA <= 0 && win < 0.3 && sad < 0.3;
        const happy = win > 0.4;
        ctx.lineCap = 'round';
        for (const ex of [-22, 22]) {
          if (closed || happy) {
            ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 4.5; ctx.beginPath();
            if (happy) ctx.arc(ex, -6, 9, Math.PI * 1.1, Math.PI * 1.9); else ctx.arc(ex, -12, 9, Math.PI * 0.15, Math.PI * 0.85);
            ctx.stroke();
          } else {
            const big = hicA > 0 ? 1.35 : 1;
            ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, -10, 10.5 * big, 12.5 * big, 0, 0, 6.3); ctx.fill();
            ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
            ctx.fillStyle = '#2a1a10';
            const px = hicA > 0 ? Math.sin(this.time * 50) * 3 : 3, py = sad * 3 + 1;
            ctx.beginPath(); ctx.arc(ex + px, -10 + py, hicA > 0 ? 3.2 : 5, 0, 6.3); ctx.fill();
          }
        }
        // brows
        ctx.strokeStyle = hair; ctx.lineWidth = 5;
        const bt = sad * 7 - (hicA > 0 ? 6 : 0);
        ctx.beginPath(); ctx.moveTo(-36, -30 - 2 + bt * 0.2); ctx.lineTo(-12, -30 - bt); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(36, -30 - 2 + bt * 0.2); ctx.lineTo(12, -30 - bt); ctx.stroke();

        // mouth
        ctx.strokeStyle = '#7a2a1c'; ctx.lineWidth = 4.5;
        if (happy) {
          ctx.fillStyle = '#6b1d14'; ctx.beginPath(); ctx.moveTo(-24, 28); ctx.quadraticCurveTo(0, 62, 24, 28); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#ff7f8a'; ctx.beginPath(); ctx.ellipse(0, 44, 10, 6, 0, 0, 6.3); ctx.fill();
        } else if (sad > 0.4) {
          ctx.beginPath(); ctx.moveTo(-16, 42); ctx.quadraticCurveTo(0, 28, 16, 42); ctx.stroke();
          ctx.fillStyle = 'rgba(120,200,255,0.85)'; const ty = ((this.time * 40) % 40);
          ctx.beginPath(); ctx.ellipse(-26, 2 + ty, 4, 6, 0, 0, 6.3); ctx.fill();
        } else if (hicA > 0) {
          ctx.beginPath(); ctx.moveTo(-14, 34); ctx.quadraticCurveTo(-7, 40, 0, 34); ctx.quadraticCurveTo(7, 28, 14, 34); ctx.stroke();
        } else if (drinkT < 0.5) {
          ctx.beginPath(); ctx.arc(0, 26, 14, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
        }
        ctx.restore();

        // glass
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
        this._glass(ctx, v, p.level, p.foam, a);
        ctx.restore();

        // near arm (2-bone IK) to hand on glass
        const hx = ax + 6 * Math.cos(a) - 48 * Math.sin(a), hy = ay + 6 * Math.sin(a) + 48 * Math.cos(a);
        const sxp = 84, syp = 500 + slump, L = 112;
        let dx = hx - sxp, dy = hy - syp, d = Math.hypot(dx, dy);
        const dd = Math.min(d, 2 * L - 2);
        const ux = dx / (d || 1), uy = dy / (d || 1);
        const hh = Math.sqrt(Math.max(L * L - dd * dd / 4, 0));
        let ex1 = sxp + ux * dd / 2 + uy * hh, ey1 = syp + uy * dd / 2 - ux * hh;
        const ex2 = sxp + ux * dd / 2 - uy * hh, ey2 = syp + uy * dd / 2 + ux * hh;
        if (ey2 + ex2 * 0.3 > ey1 + ex1 * 0.3) { ex1 = ex2; ey1 = ey2; }
        const hx2 = sxp + ux * dd, hy2 = syp + uy * dd;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = skin; ctx.lineWidth = 30; ctx.beginPath(); ctx.moveTo(ex1, ey1); ctx.lineTo(hx2, hy2); ctx.stroke();
        ctx.strokeStyle = col; ctx.lineWidth = 42; ctx.beginPath(); ctx.moveTo(sxp, syp); ctx.lineTo(ex1, ey1); ctx.stroke();
        ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(hx2, hy2, 21, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.restore();

        // name plaque (unflipped)
        const cx = this._charX(i);
        ctx.font = 'bold 30px ' + FONT;
        const nw = Math.max(120, ctx.measureText(this.names[i] || '').width + 44);
        ctx.fillStyle = 'rgba(15,8,4,0.7)'; rr(ctx, cx - nw / 2, 282, nw, 44, 22); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 4; rr(ctx, cx - nw / 2, 282, nw, 44, 22); ctx.stroke();
        this._text(ctx, this.names[i] || '', cx, 305, 28, '#fff6e6');
      }

      _drawParts(ctx, kind) {
        for (const p of this.parts) {
          if (p.kind !== kind) continue;
          const f = 1 - p.age / p.life;
          ctx.globalAlpha = kind === 'drop' ? clamp(f * 1.6, 0, 1) : clamp(f * 3, 0, 1);
          ctx.fillStyle = p.col;
          if (kind === 'drop') { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.fill(); }
          else { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r); ctx.restore(); }
        }
        ctx.globalAlpha = 1;
      }
      _popups(ctx) {
        for (const t of this.texts) {
          const f = 1 - t.age / t.life;
          ctx.globalAlpha = clamp(f * 2, 0, 1);
          this._text(ctx, t.text, t.x, t.y, 44 + (1 - f) * 8, t.col, { stroke: '#2a1408', sw: 7 });
        }
        ctx.globalAlpha = 1;
      }

      _card(ctx, x, y, w, h) {
        ctx.fillStyle = 'rgba(12,6,3,0.82)'; rr(ctx, x, y, w, h, 26); ctx.fill();
        ctx.strokeStyle = '#d4a53a'; ctx.lineWidth = 5; rr(ctx, x, y, w, h, 26); ctx.stroke();
      }
      _overlay(ctx) {
        const ph = this.phase;
        if (ph === 'intro') {
          ctx.fillStyle = 'rgba(10,5,2,0.45)'; ctx.fillRect(-3000, -2000, 7600, 4000);
          this._card(ctx, 470, 190, 660, 520);
          this._text(ctx, '3ÈME MI-TEMPS', 800, 262, 66, '#ffd86b', { stroke: '#2a1408', sw: 8 });
          this._text(ctx, 'Le troisième rendez-vous du rugby :', 800, 322, 23, '#f3e6d0', { weight: 'normal' });
          this._text(ctx, 'finis ta pinte avant l\'autre !', 800, 354, 23, '#f3e6d0', { weight: 'normal' });
          const lines = this.mode === 'duo'
            ? [['J1 :  ESPACE', this.colors[0]], ['J2 :  ENTRÉE', this.colors[1]], ['(ou touche la moitié gauche / droite de l\'écran)', '#cbb998']]
            : [['Martèle ESPACE pour boire', '#fff6e6'], ['(ou tape sur l\'écran)', '#cbb998']];
          let yy = 420;
          for (const [t, c] of lines) { this._text(ctx, t, 800, yy, t[0] === '(' ? 19 : 34, c); yy += t[0] === '(' ? 34 : 46; }
          this._text(ctx, 'Un rythme régulier boit plus vite.', 800, 560, 22, '#F5D58A', { weight: 'normal' });
          this._text(ctx, 'Trop vite, trop longtemps : HOQUET !', 800, 592, 22, '#ffb347', { weight: 'normal' });
          const pulse = 0.65 + 0.35 * Math.sin(this.time * 4);
          ctx.globalAlpha = pulse;
          this._text(ctx, this.mode === 'duo' ? 'Appuyez sur ESPACE ou ENTRÉE' : 'Appuie sur ESPACE pour commencer', 800, 662, 28, '#ffffff');
          ctx.globalAlpha = 1;
        } else if (ph === 'countdown') {
          const n = Math.min(3, Math.floor(this.phaseT / 0.8)), f = (this.phaseT % 0.8) / 0.8;
          const label = ['3', '2', '1'][n];
          if (label) {
            const sc = 1.5 - 0.5 * Math.min(1, f * 3);
            ctx.save(); ctx.translate(800, 470); ctx.scale(sc, sc);
            ctx.globalAlpha = 1 - Math.max(0, f - 0.7) * 3;
            this._text(ctx, label, 0, 0, 220, '#ffd86b', { stroke: '#2a1408', sw: 16 });
            ctx.restore(); ctx.globalAlpha = 1;
          }
        } else if (ph === 'drinking') {
          if (this.santeT > 0) {
            const f = 1 - this.santeT / 0.9;
            const sc = 1 + 0.25 * Math.sin(Math.min(1, f * 2) * Math.PI);
            ctx.save(); ctx.translate(800, 470); ctx.scale(sc, sc); ctx.globalAlpha = clamp(this.santeT * 3, 0, 1);
            this._text(ctx, 'SANTÉ !', 0, 0, 130, '#ffd86b', { stroke: '#2a1408', sw: 12 });
            ctx.restore(); ctx.globalAlpha = 1;
          }
        } else if (ph === 'result') {
          const sim = this.sim, w = sim.winner;
          const k = clamp(this.phaseT / 0.35, 0, 1);
          ctx.save(); ctx.translate(800, 470); ctx.scale(0.6 + 0.4 * k, 0.6 + 0.4 * k); ctx.globalAlpha = k; ctx.translate(-800, -470);
          this._card(ctx, 565, 330, 470, 310);
          let banner, bcol = '#ffd86b';
          if (this.mode === 'cpu') { banner = w === 0 ? 'VICTOIRE !' : 'DÉFAITE...'; if (w !== 0) bcol = '#ff8f80'; }
          else banner = (this.names[w] || 'Joueur ' + (w + 1)).toUpperCase() + ' GAGNE !';
          this._text(ctx, banner, 800, 385, banner.length > 12 ? 40 : 60, bcol, { stroke: '#2a1408', sw: 8 });
          for (let i = 0; i < 2; i++) {
            const p = sim.p[i], yy = 460 + i * 48;
            const str = p.done ? p.time.toFixed(2) + ' s' : 'il reste ' + Math.round(p.level * 100) + ' %';
            this._text(ctx, this.names[i] || '', 600, yy, 26, this.colors[i] === '#ffffff' ? '#eee' : '#fff6e6', { align: 'left' });
            this._text(ctx, str, 1000, yy, 26, p.done ? '#ffd86b' : '#cbb998', { align: 'right' });
          }
          this._text(ctx, 'Espace : rejouer  ·  Échap : quitter', 800, 600, 22, this.phaseT > 1 ? '#ffffff' : 'rgba(255,255,255,0.35)');
          ctx.restore(); ctx.globalAlpha = 1;
        }
      }
    };
  }

  Rugby.PintSim = PintSim;
  Rugby.PintBot = PintBot;
  Rugby.PintMatch = PintMatch;
  const PROG = { LEVEL_FR, LEVEL_REWARD, LOSS_REWARD, freshProg, loadProg, isBeaten, isUnlocked, currentIdx, rewardFor, settleDuel };
  Rugby.PINT = Object.assign({ ROUNDS, DRINKS, FORMATS, REGULARS, ACHIEVEMENTS, TUNE, DIFF, LEVEL_MOD, effOf, comboMul, comboTier, mkRand, regular, regularBot, checkAchievements, tri }, PROG);
  if (PintGame) { Rugby.PintGame2D = PintGame; Rugby.PintGame = PintGame; } // pint3d.js upgrades PintGame
  if (typeof module !== 'undefined' && module.exports) module.exports = Object.assign({ PintSim, PintBot, PintMatch, ROUNDS, DRINKS, FORMATS, REGULARS, ACHIEVEMENTS, TUNE, DIFF, LEVEL_MOD, effOf, comboMul, comboTier, mkRand, regular, regularBot, checkAchievements, PintGame }, PROG);
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
