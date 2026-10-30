// Match presentation: try replays, commentary lines, the pre-match line-up card and player of the match.
// Reads Game state only; main.js wires it into the loop.
(function (root) {
  'use strict';
  const R = root.Rugby;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const surname = (n) => { const parts = String(n || '').split(' '); return parts.length > 1 && parts[parts.length - 1].length > 2 ? parts.slice(1).join(' ') : n; };
  const lerp = (a, b, t) => a + (b - a) * t;
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : e);

  // ---------- replay: a rolling buffer of snapshots, played back through proxy Game objects ----------
  const P_KEYS = ['x', 'y', 'vx', 'vy', 'fx', 'fy', 'phase', 'down', 'dive', 'step', 'kickCharge', 'fend', 'bind', 'isSprinting', 'sprint', 'stamina', 'passAnim', 'passSide'];
  const P_LERP = ['x', 'y', 'vx', 'vy', 'phase'];
  const B_KEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'state', 'spin', 'tx', 'ty', 'kicked', 'lastTeam'];
  const B_LERP = ['x', 'y', 'z', 'spin'];
  class Replay {
    constructor(seconds = 8) { this.keep = seconds; this.frames = []; }
    reset() { this.frames = []; }
    record(g) {
      if (this.frames.length && this.frames[this.frames.length - 1].t === g.time) return;
      const b = g.ball;
      const f = {
        t: g.time, state: g.state, stateT: g.stateT,
        players: g.players.map((p) => { const o = {}; for (const k of P_KEYS) o[k] = p[k]; return o; }),
        ball: Object.assign(Object.fromEntries(B_KEYS.map((k) => [k, b[k]])), { carrierId: b.carrier ? b.carrier.id : null, targetId: b.target ? b.target.id : null }),
        ruck: g.ruck ? { x: g.ruck.x, y: g.ruck.y, team: g.ruck.team, shId: g.ruck.sh && g.ruck.sh.id } : null,
        restart: g.restart ? { x: g.restart.x, y: g.restart.y, team: g.restart.team, kind: g.restart.kind, gap: g.restart.gap, recId: g.restart.rec && g.restart.rec.id } : null,
        ctrl: g.controlled ? g.controlled.id : null,
      };
      this.frames.push(f);
      while (this.frames.length && f.t - this.frames[0].t > this.keep) this.frames.shift();
    }
    // the clip ending at the try: [start, end] in game time
    clip(endT, len = 5) {
      const fr = this.frames.filter((f) => f.t <= endT + 0.6);
      if (fr.length < 20) return null;
      const t1 = fr[fr.length - 1].t, t0 = Math.max(fr[0].t, t1 - len);
      return { frames: fr.filter((f) => f.t >= t0), t0, t1 };
    }
    // a Game-like object for time t inside the clip (interpolated)
    proxy(g, clip, t) {
      const fr = clip.frames;
      let i = 0;
      while (i < fr.length - 2 && fr[i + 1].t < t) i++;
      const a = fr[i], b = fr[i + 1] || a, u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
      const q = Object.create(g);
      q.__base = g;
      q.state = a.state === 'try' ? 'play' : a.state; q.stateT = a.stateT;
      q.players = g.players.map((p, k) => {
        const o = Object.create(p), pa = a.players[k], pb = b.players[k];
        for (const key of P_KEYS) o[key] = pa[key];
        for (const key of P_LERP) o[key] = lerp(pa[key], pb[key], u);
        return o;
      });
      const ball = Object.create(g.ball);
      for (const key of B_KEYS) ball[key] = a.ball[key];
      for (const key of B_LERP) ball[key] = lerp(a.ball[key], b.ball[key], u);
      ball.carrier = a.ball.carrierId != null ? q.players[a.ball.carrierId] : null;
      ball.target = a.ball.targetId != null ? q.players[a.ball.targetId] : null;
      q.ball = ball;
      q.ruck = a.ruck ? Object.assign({}, a.ruck, { sh: q.players[a.ruck.shId] || q.players[0], tackled: null }) : null;
      q.restart = a.restart ? Object.assign({}, a.restart, { rec: q.players[a.restart.recId] || q.players[0] }) : null;
      q.controlled = a.ctrl != null ? q.players[a.ctrl] : null;
      return q;
    }
  }

  // ---------- commentary ----------
  const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];
  const LINES = {
    try: ['TRY! {name} goes over for {team}!', '{name} dots it down — what a finish!', 'Over the line! {name} scores for {team}!', 'Nobody stops {name} — try {team}!', 'Five points! {name} crashes over!', 'Corner-flag stuff from {name} — try {team}!'],
    try_created: ['The finish belongs to {name}, but {creator} made it!', '{name} dots it down — all started by {creator}!', 'Simple run for {name} — {creator} did the hard yards!', '{creator} breaks their hearts and {name} is on the end of it!'],
    try_close: ['Huge moment — this one swings the whole match!', 'You can feel the stands rise — a massive score for {team}!', 'What a time to strike — nothing between these sides!'],
    try_blow: ['The floodgates are open — {name} strolls in!', 'A procession now — {name} adds another for {team}.', 'No mercy — {team} keep coming and {name} finishes it.'],
    try_golden: ['GOLDEN POINT! {name} wins it for {team}!', 'Sudden death settled — {name} is the hero for {team}!'],
    linebreak: ['{name} is through the line!', 'Clean break from {name}!', '{name} finds the gap and is away!', 'Space opens up — {name} takes it!', 'The defence parts and {name} is into the open!'],
    tackle: ['Huge hit from {name}!', '{name} puts {carrier} on the deck!', 'Crunching tackle by {name}!', 'What a shot from {name}!', 'Wrapped up by {name}!', 'Textbook tackle — {name} on {carrier}!'],
    tackle_rush: ['Slow ball and {name} is straight onto him!', 'No time on the ball — {name} arrives at full tilt!', '{name} smells the slow ball and shoots up!'],
    fend: ['{name} hands the defender off!', 'Brutal fend from {name}!', '{name} brushes the tackler aside!'],
    break: ['{name} breaks the tackle!', '{name} bounces off the first defender!', 'Can\'t hold {name}!'],
    intercept: ['Intercepted! {name} picks it off!', '{name} reads it and steals the pass!', '{name} steps in front of it — gone!'],
    turnover: ['Turnover! {team} win it back.', '{team} pinch the ball at the breakdown!', 'Turnover {team} — against the run of play!'],
    penalty: ['Penalty {team} — {reason}.', 'The referee\'s arm goes up for {team}: {reason}.', 'Arm out — penalty {team}, {reason}.'],
    scrum: ['Scrum, {team} feed.', 'Set piece — scrum to {team}.', 'Scrum down — {team} with the put-in.'],
    lineout: ['Clean take at the {call} — {team} win their own throw.', '{name} rises at the {call} and takes it.', 'Lineout won by {team}, {name} at the {call}.'],
    lineoutsteal: ['Stolen! {name} pinches the {opp} throw!', '{name} reads it and steals the lineout!', 'Lineout steal from {name} — {team} have it!'],
    notstraight: ['Not straight! Scrum to {opp}.', 'The throw is crooked — {opp} get the scrum.', 'Crooked throw — {opp} scrum, no contest.'],
    fifty22: ['50:22! {name} finds touch and {team} keep the throw!', 'What a kick from {name} — 50:22, {team} throw in!', 'Bounced and out inside the 22: 50:22 to {team}!'],
    dropkick: ['{name} goes for the drop goal!', 'Drop at goal from {name}…', '{name} drops into the pocket — he\'s having a shot!'],
    dropgoal: ['DROP GOAL! {name} slots it for {team}!', 'Three points! {name} with the drop goal!', '{name} bisects the posts — drop goal {team}!'],
    dropgolden: ['Golden point drop goal! {name} wins it for {team}!', '{name} drops the winner — golden point to {team}!'],
    dropmiss_short: ['{name}\'s drop goal falls short.', 'Not enough on it from {name} — short.', '{name} didn\'t have the legs — short of the posts.'],
    dropmiss_wide: ['Drop goal from {name}… wide!', '{name} pulls the drop goal wide.', 'Hooked wide by {name}.'],
    chargedown: ['Charged down! {name} gets a hand to it!', '{name} smothers the drop goal!', 'Blocked! {name} charges down the kick!'],
    conversion: ['{name} with the conversion — a drop kick, as always in sevens.', 'Conversion attempt from {name}.', 'The kick from {name} to add the two.'],
    kick: ['{team} put boot to ball.', 'Up and under from {team}!', 'Kick downfield by {team}.', 'Long one from {name}, chase is on.'],
    chip: ['Cheeky chip from {name}!', '{name} dinks it over the top!', 'Little chip in behind — can they regather?', 'Chip into the open grass — nobody home!', 'Dinked into space by {name} — perfect weight!'],
    grubber: ['Grubber from {name}, through the legs!', '{name} rolls it in behind!', 'Low kick in behind the line from {name}.', 'Grubber into the empty acres — the chase is on!', 'Rolled into open grass by {name}!'],
    cross: ['Cross-field kick! {name} looks for the far wing.', '{name} goes cross-field!', 'Wide kick to the touchline from {name}!'],
    box: ['Box kick from {name}.', '{name} puts it up from the base.', '{name} boxes it clear from the base.'],
    touch: ['{team} kick for touch.', 'Into the corner from the penalty — {team} keep the throw.', 'Raked into touch — {team} will throw in.'],
    offload: ['Lovely offload from {name}!', '{name} keeps it alive in the tackle!', 'Out the back door from {name}!', 'Sevens magic — offload from {name}!', 'Deliberate and deadly — {name} puts a man into space!', 'Draws the defender, offloads to the support — vision from {name}!', 'Out of contact and into open grass — magnifique, {name}!'],
    gang: ['Two in the tackle — {team} swarm him.', 'Gang tackle from {team}!', 'Nowhere to go, {team} hold him up.'],
    dominant: ['Dominant tackle from {name}! Driven back!', '{name} drives {carrier} backwards!', 'Monster hit from {name}, back he goes!'],
    steal: ['{name} is over the ball — penalty!', 'Jackal! {name} wins the penalty!', 'Brilliant poach from {name}!'],
    jackal: ['{name} gets his hands on it…', '{name} is in over the ball!', 'Over the ball — {name} wants this one!'],
    blitz: ['{team} rush up in a blitz!', 'Line speed from {team} — they\'re flying up!', '{team} come off the line hard.'],
    yellow: ['Yellow card! {name} sent to the sin bin.', 'That\'s yellow — {name} has to go, two minutes.', '{team} down to six, {name} sin-binned.'],
    warning: ['The referee has a word with the {team} captain — final warning.', '{team} are on a final warning for repeated infringements.'],
    return: ['{name} is back from the bin.', '{team} back to seven.', 'Back to a full complement for {team}.'],
    quicktap: ['Quick tap from {name}!', '{name} taps and goes — they\'re not back ten!', 'No waiting — quick tap {team}!'],
    regather: ['{name} gathers his own kick!', 'And {name} has it back!', 'Regathered by {name} — beautiful!'],
    momentum: ['{team} have all the momentum now.', 'The crowd feel it — {team} are on a roll.', 'Everything is going {team}\'s way.'],
    golden: ['Level at full time — we go to golden point. Next score wins!', 'Sudden death! Golden point extra time.'],
    counter: ['{name} fields it — {team} counter from deep!', 'Counter-attack! {name} is away and the field is open!', '{team} go end to end — {name} launches the break!', 'Broken field, and {name} hits the afterburners!'],
    counterruck: ['{team} counter-ruck, driving over the ball!', '{team} hammer over the ball — big counter-ruck!'],
    poppass: ['Off the floor and gone — {team} sweep it wide!', 'Pop pass off the deck — the defence is nowhere!', 'Quick ball off the top — {team} are out of the gate!'],
    slowball: ['Slow ball — {opp} fly up off the line.', 'No pace on it, and {opp} come hard around the corner.', '{team} keep it slow, and {opp} are all over the ruck.'],
    spill_dive: ['{tackler} jars it loose in the dive — ball\'s to ground!', 'The hit knocks it free — {name} has spilled it!', 'Loose ball! {tackler} rips it away in the dive!'],
    spill_wet: ['It squirts out of {name}\'s hands — wet leather!', 'Slippery out there — {name} can\'t gather it!', 'Through the fingers of {name} — it skids on!'],
    offside_gate: ['Not through the gate — {name} takes the lazy line!', '{name} is caught on the wrong side of the tackle!', 'In from the corner, {name} — the referee\'s seen it!'],
    offside_tail: ['{name} is caught offside at the tail of the ruck!', 'Ahead of the ball — {name} has to retreat!', 'Too keen — {name} is on the wrong side!'],
    advantage: ['Knock-on — but the referee plays advantage!', 'Advantage being played — {team} have a free shot here.', 'Arm out from the referee — advantage!'],
    advantageback: ['Nothing gained — back for the scrum.', 'Advantage over, nothing came of it — scrum.', 'The referee brings it back for the knock-on.'],
    heldup: ['Held up! They can\'t get the ball down!', 'Driven over — but held up over the line!', 'Superb defence — held up in goal!'],
    kickdead: ['{name} boots it dead — that\'s the game.', 'Into the stands — {team} close it out!', 'Ball off the park — the hooter had already gone!'],
    mark: ['Brilliant take under the chase — that\'s the mark!', '{name} calls the mark — free kick inside the 22!', 'Clean catch, hands straight up — the mark to {name}!'],
    quickthrow: ['{name} doesn\'t wait — the quick throw is on!', 'Slung straight back in by {name} — the lineout never forms!', 'Quick throw from {name} — {team} are up and running!'],
    scrumwheel: ['The scrum\'s gone — they spin it away!', 'It\'s wheeling — the whole pack turns!', 'The set piece revolves — slow ball coming away!'],
    scrumsteal: ['Against the head! {name} hooks it back and {team} have it!', 'Stolen at the scrum — {name} strikes against the feed!', 'Pinched at the set piece — {name} is onto it for {team}!'],
    dropout: ['{name} drops it away from the 22 — back underway.', 'The drop-out from {name}, long and deep.', '{name} puts the drop-out downfield.'],
  };
  // French commentary: same keys and placeholders as LINES
  const LINES_FR = {
    try: ['ESSAI ! {name} aplatit pour {team} !', '{name} aplatit — quelle finition !', 'Derrière la ligne ! {name} marque pour {team} !', 'Personne n\'arrête {name} — essai de {team} !', 'Cinq points ! {name} perce et aplatit !', 'Dans le coin du terrain, {name} — essai de {team} !'],
    try_created: ['C\'est {name} qui aplatit, mais tout le mérite revient à {creator} !', '{name} aplatit — et tout part de {creator} !', 'Course facile pour {name} — {creator} a fait le plus dur !', '{creator} déchire la défense et {name} est au bout !'],
    try_close: ['Moment énorme — cet essai peut faire basculer le match !', 'Le stade se lève — essai capital pour {team} !', 'Quel moment pour frapper — rien ne sépare ces deux équipes !'],
    try_blow: ['Les vannes sont ouvertes — {name} se promène !', 'C\'est une démonstration — {name} en ajoute un pour {team}.', 'Aucune pitié — {team} insistent et {name} conclut.'],
    try_golden: ['POINT EN OR ! {name} offre la victoire à {team} !', 'Mort subite tranchée — {name} est le héros de {team} !'],
    linebreak: ['{name} perce la ligne !', 'Franchissement net de {name} !', '{name} trouve l\'intervalle et s\'échappe !', 'L\'espace s\'ouvre — {name} s\'y engouffre !', 'La défense s\'écarte et {name} file dans le champ libre !'],
    tackle: ['Énorme plaquage de {name} !', '{name} envoie {carrier} au tapis !', 'Plaquage dévastateur de {name} !', 'Quel impact de {name} !', '{name} ceinture le porteur !', 'Plaquage d\'école — {name} sur {carrier} !'],
    tackle_rush: ['Ballon lent et {name} est déjà sur lui !', 'Aucun temps pour jouer — {name} arrive plein pot !', '{name} sent le ballon lent et monte comme une flèche !'],
    fend: ['{name} raffute le défenseur !', 'Raffut brutal de {name} !', '{name} écarte le plaqueur d\'une main !'],
    break: ['{name} casse le plaquage !', '{name} rebondit sur le premier défenseur !', 'Impossible d\'arrêter {name} !'],
    intercept: ['Interception ! {name} chipe le ballon !', '{name} lit le jeu et intercepte la passe !', '{name} se glisse devant — parti !'],
    turnover: ['Ballon récupéré ! {team} le reprennent.', '{team} gratte le ballon dans le ruck !', 'Récupération de {team} — contre le cours du jeu !'],
    penalty: ['Pénalité pour {team} — {reason}.', 'Le bras de l\'arbitre se lève pour {team} : {reason}.', 'Bras tendu — pénalité pour {team}, {reason}.'],
    scrum: ['Mêlée, introduction {team}.', 'Phase statique — mêlée pour {team}.', 'Mêlée — introduction pour {team}.'],
    lineout: ['Prise nette {call} — {team} conservent leur lancer.', '{name} s\'envole {call} et capte le ballon.', 'Touche gagnée par {team}, {name} {call}.'],
    lineoutsteal: ['Volée ! {name} chipe le lancer de {opp} !', '{name} lit le lancer et vole la touche !', 'Touche volée par {name} — ballon {team} !'],
    notstraight: ['Pas droit ! Mêlée pour {opp}.', 'Le lancer est de travers — mêlée pour {opp}.', 'Lancer pas droit — mêlée {opp}, sans contestation.'],
    fifty22: ['50-22 ! {name} trouve la touche et {team} gardent le lancer !', 'Quel coup de pied de {name} — 50-22, touche pour {team} !', 'Rebond et sortie dans les 22 : 50-22 pour {team} !'],
    dropkick: ['{name} tente le drop !', 'Drop de {name}…', '{name} se met dans la poche — il tente sa chance !'],
    dropgoal: ['DROP ! {name} le passe pour {team} !', 'Trois points ! Drop de {name} !', '{name} coupe les poteaux en deux — drop pour {team} !'],
    dropgolden: ['Drop en or ! {name} offre la victoire à {team} !', '{name} passe le drop de la gagne — point en or pour {team} !'],
    dropmiss_short: ['Le drop de {name} est trop court.', 'Pas assez de puissance pour {name} — court.', '{name} n\'avait pas les jambes — court devant les poteaux.'],
    dropmiss_wide: ['Drop de {name}… à côté !', '{name} rate son drop sur le côté.', 'Tiré à côté par {name}.'],
    chargedown: ['Contré ! {name} met la main dessus !', '{name} étouffe le drop !', 'Bloqué ! {name} contre le coup de pied !'],
    conversion: ['{name} pour la transformation — en drop, comme toujours à 7.', 'Tentative de transformation de {name}.', 'Le coup de pied de {name} pour ajouter les deux points.'],
    kick: ['{team} jouent au pied.', 'Chandelle de {team} !', 'Dégagement de {team}.', 'Long coup de pied de {name}, la chasse est lancée.'],
    chip: ['Petit par-dessus coquin de {name} !', '{name} le glisse par-dessus !', 'Petit par-dessus dans le dos — vont-ils le récupérer ?', 'Par-dessus dans l\'herbe libre — personne à la maison !', 'Déposé dans l\'espace par {name} — dosage parfait !'],
    grubber: ['Coup de pied rasant de {name}, entre les jambes !', '{name} le fait rouler dans le dos !', 'Rasant derrière la ligne de {name}.', 'Rasant dans le désert — la chasse est lancée !', 'Roulé dans l\'herbe libre par {name} !'],
    cross: ['Coup de pied par-dessus en travers ! {name} cherche l\'aile opposée.', '{name} tente le jeu au pied en travers !', 'Coup de pied vers la touche opposée de {name} !'],
    box: ['Chandelle de {name} derrière la mêlée.', '{name} monte la chandelle depuis la base.', '{name} dégage en chandelle depuis la base.'],
    touch: ['{team} cherchent la touche.', 'Dans le coin sur pénalité — {team} gardent le lancer.', 'Trouvé la touche — lancer pour {team}.'],
    offload: ['Superbe passe après contact de {name} !', '{name} fait vivre le ballon dans le plaquage !', 'Passe dans le dos de {name} !', 'La magie du 7 — passe après contact de {name} !', 'Juste et mortel — {name} lance un coéquipier dans l\'espace !', 'Fixe et donne au soutien — quelle vista de {name} !', 'Sorti du contact et dans l\'espace — magnifique, {name} !'],
    gang: ['Deux au plaquage — {team} l\'enferment.', 'Plaquage à plusieurs de {team} !', 'Nulle part où aller, {team} le tiennent debout.'],
    dominant: ['Plaquage dominant de {name} ! Repoussé !', '{name} fait reculer {carrier} !', 'Impact monstrueux de {name}, il recule !'],
    steal: ['{name} est sur le ballon — pénalité !', 'Grattage ! {name} obtient la pénalité !', 'Superbe grattage de {name} !'],
    jackal: ['{name} met les mains sur le ballon…', '{name} est au-dessus du ballon !', 'Sur le ballon — {name} veut celui-là !'],
    blitz: ['{team} montent en blitz !', 'Quelle vitesse de montée de {team} — ils volent !', '{team} sortent fort de la ligne.'],
    yellow: ['Carton jaune ! {name} file au banc de touche.', 'C\'est jaune — {name} doit sortir, deux minutes.', '{team} à six, {name} exclu temporairement.'],
    warning: ['L\'arbitre parle au capitaine de {team} — dernier avertissement.', '{team} ont un dernier avertissement pour fautes répétées.'],
    return: ['{name} revient de son exclusion.', '{team} de nouveau à sept.', '{team} retrouvent l\'effectif au complet.'],
    quicktap: ['Pénalité jouée vite par {name} !', '{name} joue vite à la main — ils ne sont pas à dix mètres !', 'Pas d\'attente — {team} jouent vite !'],
    regather: ['{name} récupère son propre coup de pied !', 'Et {name} le récupère !', 'Récupéré par {name} — magnifique !'],
    momentum: ['{team} ont tout le momentum maintenant.', 'Le public le sent — {team} sont lancés.', 'Tout sourit à {team}.'],
    golden: ['Égalité à la fin du temps réglementaire — place au point en or. Le prochain score l\'emporte !', 'Mort subite ! Prolongation au point en or.'],
    counter: ['{name} réceptionne — {team} contre-attaquent de loin !', 'Contre-attaque ! {name} est parti et le terrain est ouvert !', '{team} remontent tout le terrain — {name} lance l\'offensive !', 'Jeu déstructuré, et {name} met le turbo !'],
    counterruck: ['Contre-ruck de {team}, qui passent sur le ballon !', '{team} écrasent le ruck — gros contre-ruck !'],
    poppass: ['Ramassé et parti — {team} écartent vite !', 'Petite passe au ras du sol — la défense n\'est pas là !', 'Ballon rapide — {team} sortent du regroupement en trombe !'],
    slowball: ['Ballon lent — {opp} montent fort de la ligne.', 'Aucun rythme, et {opp} débordent autour du ruck.', '{team} ralentissent le jeu, et {opp} sont partout sur le ruck.'],
    spill_dive: ['{tackler} fait sauter le ballon en plongeant — il est au sol !', 'L\'impact libère le ballon — {name} l\'a lâché !', 'Ballon libre ! {tackler} l\'arrache en plongeant !'],
    spill_wet: ['Il glisse des mains de {name} — ballon mouillé !', 'Ça glisse — {name} ne peut pas le ramasser !', 'Entre les doigts de {name} — il file !'],
    offside_gate: ['Pas entré par la porte — {name} arrive sur le côté !', '{name} est pris du mauvais côté du plaquage !', 'Arrivé de côté, {name} — l\'arbitre l\'a vu !'],
    offside_tail: ['{name} est hors-jeu au bout du ruck !', 'Devant le ballon — {name} doit reculer !', 'Trop pressé — {name} est du mauvais côté !'],
    advantage: ['En-avant — mais l\'arbitre laisse l\'avantage !', 'Avantage en cours — {team} ont une carte à jouer.', 'Bras tendu de l\'arbitre — avantage !'],
    advantageback: ['Rien de gagné — on revient à la mêlée.', 'Avantage terminé sans rien — mêlée.', 'L\'arbitre revient à l\'en-avant.'],
    heldup: ['Tenu en l\'air ! Impossible d\'aplatir !', 'Ils passent la ligne — mais le ballon est tenu !', 'Superbe défense — ballon tenu dans l\'en-but !'],
    kickdead: ['{name} dégage en touche — c\'est terminé.', 'Dans les tribunes — {team} plient le match !', 'Ballon dehors — la sirène avait retenti !'],
    mark: ['Superbe réception sous la pression — arrêt de volée !', '{name} réclame l\'arrêt de volée — coup franc dans les 22 !', 'Réception propre, bras tendus — arrêt de volée pour {name} !'],
    quickthrow: ['{name} n\'attend pas — touche rapide !', 'Relancé tout de suite par {name} — l\'alignement ne se forme même pas !', 'Touche rapide de {name} — {team} sont lancés !'],
    scrumwheel: ['La mêlée tourne — ils la font pivoter !', 'Elle tourne — tout le pack pivote !', 'La phase statique tourne — ballon lent qui sort !'],
    scrumsteal: ['Contre le pied ! {name} talonne et {team} récupèrent !', 'Volée en mêlée — {name} talonne contre l\'introduction !', 'Chipée en phase statique — {name} récupère pour {team} !'],
    dropout: ['{name} renvoie depuis les 22 — on repart.', 'Le renvoi de {name}, long et profond.', '{name} renvoie loin dans le camp adverse.'],
  };
  const PRIORITY = { try: 3, intercept: 3, linebreak: 2, penalty: 2, fend: 1, break: 1, tackle: 1, turnover: 2, scrum: 0, lineout: 0, kick: 0,
    chip: 1, grubber: 1, cross: 2, box: 0, touch: 1, offload: 2, gang: 0, dominant: 2, steal: 3, jackal: 1, blitz: 1, yellow: 3, warning: 2, return: 1, quicktap: 2, regather: 2, momentum: 2, golden: 3, counter: 2, counterruck: 1, poppass: 1, slowball: 0,
    lineoutsteal: 3, notstraight: 2, fifty22: 3, dropkick: 2, dropgoal: 3, dropgolden: 3, dropmiss_short: 2, dropmiss_wide: 2, chargedown: 3, conversion: 0,
    spill_dive: 2, spill_wet: 0, offside_gate: 1, offside_tail: 1, mark: 2, quickthrow: 2, scrumwheel: 1, scrumsteal: 3, dropout: 0, advantage: 1, advantageback: 0, heldup: 3, kickdead: 1 };
  class Commentary {
    constructor() { this.next = 0; this.last = ''; this.creator = null; this.rnd = Math.random; }
    line(e, g, now) {
      const fr = !!(R.I18n && R.I18n.lang === 'fr'), LL = fr ? LINES_FR : LINES, X = (t) => (R.I18n ? R.I18n.x(t) : t);
      let key = e.type;
      if (key === 'tackle' && e.dominant) key = 'dominant';
      else if (key === 'tackle' && !e.big) return null;
      if (key === 'kick' && e.kind && LL[e.kind]) key = e.kind;
      if (key === 'break' && e.fend) key = 'fend';
      if (key === 'turnover' && e.kind !== 'jackal' && e.kind !== 'counter') { /* plain ruck turnover */ }
      if (key === 'popup' && /^TURNOVER/.test(e.text)) key = 'turnover';
      if (key === 'restart') return null;
      if (key === 'dropmiss') { if (e.how === 'charged') return null; key = e.how === 'short' ? 'dropmiss_short' : 'dropmiss_wide'; }
      if (key === 'dropgoal' && e.golden) key = 'dropgolden';
      // the counter event doubles up: named = counter-attack launched off a won kick, nameless = counter-ruck over the ball
      if (key === 'counter' && !e.name) key = 'counterruck';
      // the ruck pop pass: the passer is still marked as fresh off the ruck floor, swing in his arms
      if (key === 'pass' && g && g.players && e.team != null && g.players.some((p) => p.team === e.team && p.fromRuck > 1 && p.passAnim > 0.2)) key = 'poppass';
      // the half-back sweeps up slow ball: the defence will be flying up
      if (key === 'catch' && e.how === 'ruck' && g && g.tempo && g.tempo.slow && g.tempo.team === e.team) key = 'slowball';
      // the loose ball: jolted out in a dive tackle (the tackler does the ripping), or a wet pick-up fumble
      if (key === 'spill') key = e.kind === 'dive' ? 'spill_dive' : 'spill_wet';
      // offside comes in kinds — at the ruck gate or the tail of the play (unknown kinds stay silent)
      if (key === 'offside' && e.kind) key = 'offside_' + e.kind;
      // creator memory: the last break or offload, to share the credit when a support runner scores
      if ((e.type === 'linebreak' || e.type === 'offload' || (e.type === 'break' && e.name) || (e.type === 'counter' && e.name)) && e.name != null && e.team != null) {
        this.creator = { name: e.name, team: e.team, t: now };
      }
      let lines = LL[key];
      if (!lines) return null;
      const creator = this.creator && this.creator.team === e.team && this.creator.name !== (e.name || '') && now - this.creator.t < 6 ? this.creator : null;
      if (e.type === 'try') this.creator = null;
      if (key === 'try') {
        if (e.golden) lines = LL.try_golden;
        else if (creator && this.rnd() < 0.55) lines = LL.try_created;
        else {
          const s = g && g.teams ? Math.abs(g.teams[0].score - g.teams[1].score) : 0;
          if (s >= 19) lines = lines.concat(LL.try_blow);
          else if (s <= 5 && g && (g.half === 2 || g.golden)) lines = lines.concat(LL.try_close);
        }
      }
      // slow ball: the defence is rushing off the line — extra flavour on the tackles it produces
      if ((key === 'tackle' || key === 'dominant') && g && g.tempo && g.tempo.slow && e.team != null && g.tempo.team !== e.team) lines = lines.concat(LL.tackle_rush);
      const pr = PRIORITY[key] || 0;
      if (pr < 2 && now < this.next) return null;
      if (pr === 0 && this.rnd() < 0.5) return null;
      const teamName = (t) => (t == null ? '' : g.teamDefs[t].name);
      let s = pick(lines, this.rnd);
      if (s === this.last) s = lines[(lines.indexOf(s) + 1) % lines.length];
      this.last = s;
      this.next = now + (pr >= 2 ? 3.2 : 2.6);
      return s.replace('{name}', surname(e.name || (fr ? 'Le porteur' : 'The carrier'))).replace('{carrier}', surname(e.carrier || (fr ? 'le porteur' : 'the carrier'))).replace('{tackler}', surname(e.tackler || ''))
        .replace('{team}', teamName(e.team)).replace('{reason}', X(e.reason || '').toLowerCase())
        .replace('{opp}', e.team == null ? (fr ? 'l\'adversaire' : 'the opposition') : teamName(1 - e.team)).replace('{call}', (fr ? ['devant', 'au milieu', 'au fond'] : ['front', 'middle', 'back'])[e.call] || (fr ? 'au milieu' : 'middle'))
        .replace('{creator}', creator ? surname(creator.name) : '');
    }
  }

  // ---------- player of the match ----------
  function playerOfMatch(g) {
    let best = null, bs = -1e9;
    for (const p of g.players) {
      const s = p.st || {};
      const score = (s.tries || 0) * 10 + (s.breaks || 0) * 4 + (s.tackles || 0) * 1.3 + Math.max(0, s.metres || 0) * 0.07 + (s.offloads || 0) * 2.5 + (s.turnovers || 0) * 3.5 + (s.drops || 0) * 6 - (s.missed || 0) + (p.team === (g.teams[0].score >= g.teams[1].score ? 0 : 1) ? 2 : 0);
      if (score > bs) { bs = score; best = p; }
    }
    return best;
  }
  function potmHTML(g) {
    const p = playerOfMatch(g);
    if (!p) return '';
    const s = p.st, team = g.teamDefs[p.team];
    const bits = [s.tries ? (s.tries > 1 ? tr('{n} essais', '{n} tries', { n: s.tries }) : tr('1 essai', '1 try')) : '', `${Math.round(Math.max(0, s.metres))} m`, tr('{n} plaquages', '{n} tackles', { n: s.tackles }), s.breaks ? tr('{n} franchissement(s)', s.breaks > 1 ? '{n} line breaks' : '{n} line break', { n: s.breaks }) : '', s.offloads ? tr('{n} passe(s) après contact', s.offloads > 1 ? '{n} offloads' : '{n} offload', { n: s.offloads }) : ''].filter(Boolean);
    return `<div class="potm"><div class="potm-k">${tr('Homme du match', 'Player of the match')}</div><div class="potm-n" style="--c:${team.colors.primary}">${esc(p.name)}</div><div class="potm-s">${esc(team.name)} · ${esc(p.pos)} · ${bits.join(' · ')}</div></div>`;
  }

  // ---------- pre-match line-up card ----------
  const SLOT_ORDER = [2, 3, 4, 1, 5, 0, 6];
  // the card's own styling, scoped to #intro: the shared stylesheet only carries the base rules, and
  // generic class names there (and in other stylesheets) must never leak into the broadcast card.
  const INTRO_CSS = `<style>
#intro{animation:lu-fade .4s ease both}
@keyframes lu-fade{from{opacity:0}}
#intro .intro-card{max-height:100%;overflow-y:auto}
#intro .lu-side li .lu-pos{color:var(--muted);font-size:12px;font-weight:800}
#intro .lu-side li{grid-template-columns:26px minmax(0,1fr) 34px 34px}
@media (max-width:760px){
#intro .intro-top{letter-spacing:3px;margin-bottom:10px}
#intro .intro-sides{gap:10px}
#intro .lu-side{padding:12px 14px}
#intro .lu-head{gap:10px;margin-bottom:8px}
#intro .lu-head .crest{width:36px;height:41px}
#intro .lu-name{font-size:22px}
#intro .lu-side li{font-size:12px;padding:4px 0;gap:6px;grid-template-columns:22px minmax(0,1fr) 30px 30px}
#intro .lu-side li .n{font-size:15px}
#intro .intro-vs{font-size:34px;margin:2px 0}
#intro .intro-go{margin-top:12px}
}
</style>`;
  // a team accent that reads on the navy panels: dark primaries (the player's own club is navy) are
  // lifted toward ivory in steps — same hue, readable on the card
  const lumHex = (h) => { const n = parseInt(String(h || '#000').replace('#', ''), 16) || 0; return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255; };
  const mixHex = (a, b, t) => {
    const pa = parseInt(String(a).replace('#', ''), 16) || 0, pb = parseInt(String(b).replace('#', ''), 16) || 0;
    const mix = (sa) => Math.round((pa >> sa & 255) + t * ((pb >> sa & 255) - (pa >> sa & 255)));
    return '#' + ((mix(16) << 16) | (mix(8) << 8) | mix(0)).toString(16).padStart(6, '0');
  };
  const accentOf = (def) => {
    const p = (def.colors || {}).primary;
    if (!p) return '#E8B64C';
    let hex = p;
    for (let i = 0; i < 3 && lumHex(hex) < 0.36; i++) hex = mixHex(hex, '#F4EFE6', 0.35);
    return lumHex(hex) >= 0.32 ? hex : '#E8B64C';
  };
  function introHTML(g) {
    const side = (t) => {
      const def = g.teamDefs[t], ps = g.players.filter((p) => p.team === t);
      const crest = R.Cards ? R.Cards.crest(def) : '';
      return `<div class="lu-side" style="--c:${accentOf(def)}">
        <div class="lu-head">${crest}<div><div class="lu-name">${esc(def.name)}</div><div class="lu-meta">${t === 0 && !g.autopilot ? esc((R.Save && R.Save.nickname) || tr('Toi', 'You')) : tr('Adversaire', 'Opponent')} · ${tr('note', 'rating')} ${def.rating || '—'}</div></div></div>
        <ol>${SLOT_ORDER.map((i) => { const p = ps[i]; return `<li><span class="n">${p.num}</span><span class="nm">${esc(p.name)}</span><span class="lu-pos">${esc(R.Cards && R.Cards.posAbbr ? R.Cards.posAbbr(p.pos) : p.pos)}</span><span class="ov">${p.ovr}</span></li>`; }).join('')}</ol></div>`;
    };
    return `${INTRO_CSS}<div class="intro-card"><div class="intro-top">${tr('Rugby à 7', 'Rugby Sevens')} · ${(R.I18n ? R.I18n.diff(g.diffName) : g.diffName).toUpperCase()}</div>
      <div class="intro-sides">${side(0)}<div class="intro-vs">VS</div>${side(1)}</div>
      <div class="intro-go">${root.matchMedia && matchMedia('(pointer: coarse)').matches ? tr('Touche pour donner le coup d’envoi', 'Tap to kick off') : tr('Appuie sur <kbd>ESPACE</kbd> ou clique pour donner le coup d’envoi', 'Press <kbd>SPACE</kbd> or click to kick off')}</div></div>`;
  }

  R.Broadcast = { Replay, Commentary, playerOfMatch, potmHTML, introHTML, surname };
})(globalThis);
