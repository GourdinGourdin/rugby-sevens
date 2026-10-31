// TRAINING: guided drills that run on the real Game (autopilot off). Everything is driven from outside the engine:
// players are placed / pinned each sub-step, the ball is handed over directly, and engine events decide success.
(function (root) {
  'use strict';
  const R = (root.Rugby = root.Rugby || {});
  const $ = (id) => document.getElementById(id);

  const mk = (name, pos, o) => Object.assign({ name, pos, ovr: 78, pac: 80, pow: 75, tac: 75, han: 78, kic: 70 }, o);
  const SQUAD_A = [mk('Rookie W1', 'WG', { pac: 86 }), mk('Rookie SH', 'SH'), mk('Rookie PR', 'PR', { pow: 86, pac: 62 }), mk('Rookie HK', 'HK', { pow: 82, pac: 64 }), mk('Rookie FL', 'FL', { pow: 78 }), mk('Rookie FH', 'FH', { kic: 84, pac: 82 }), mk('Rookie W2', 'WG', { pac: 86 })];
  const TEAM_A = { id: 'trainees', name: 'Training Squad', short: 'YOU', league: 'club', rating: 78, colors: { primary: '#1e5bff', secondary: '#f5c542', shorts: '#0a1d55', socks: '#1e5bff', text: '#ffffff' }, players: SQUAD_A };
  const TEAM_B = { id: 'dummies', name: 'Sparring Partners', short: 'OPP', league: 'club', rating: 70, colors: { primary: '#d8343a', secondary: '#ffffff', shorts: '#1c1c22', socks: '#d8343a', text: '#ffffff' }, players: SQUAD_A.map((p) => Object.assign({}, p, { name: p.name.replace('Rookie', 'Partner') })) };

  const S = { on: false, game: null, idx: 0, flags: {}, obj: {}, pins: new Map(), arr: null, seen: 0, t: 0, doneAt: null, failAt: null, failMsg: '', attempts: 0, hooks: null, finished: false, me: null, foe: null, start: 0, diveT: -9, offX: 0, knocked: false, smothered: false, badKick: false, phases: 0, lastRuck: null };

  // ---------- layout helpers ----------
  const T0 = (g, slot) => g.players[slot], T1 = (g, slot) => g.players[7 + slot];
  function put(g, p, x, y, face) { g.place(p, x, y); p.fx = face == null ? (p.team === 0 ? 1 : -1) : face; p.fy = 0; p.svx = p.svy = 0; }
  function pin(g, p, x, y, face) { put(g, p, x, y, face); S.pins.set(p, { x, y }); }
  // players not needed by the drill: team 0 wait in their own in-goal (never passing targets), team 1 along the touchline
  function parkRest(g, used) {
    let i = 0;
    for (const p of g.players) {
      if (used.has(p)) continue;
      if (p.team === 0) pin(g, p, 4, 8 + (i++ % 7) * 8);
      else pin(g, p, 28 + (i++ % 7) * 11, -3.5, 0);
    }
  }
  function giveTo(g, p) {
    const b = g.ball;
    Object.assign(b, { state: 'carried', carrier: p, target: null, kicked: false, rolled: new Set(), noCatch: null, noCatchT: 0, lastTeam: p.team, vx: 0, vy: 0, vz: 0, z: 1 });
    b.x = p.x + p.fx * 0.35; b.y = p.y;
    p.kickCharge = 0; p.kickArmed = false; p.lbDone = false;
    g.lastPossTeam = p.team;
    if (p.team === 0) g.setControlled(p);
  }

  // ---------- the lessons ----------
  // layout(g): stage the scene and return {used}; update(g, evs): mark objectives; fail(g, evs): message when the attempt is lost
  const SIDESTEP_TIP = 'Tackled. Wait until the defender is a couple of metres away, then press E.';
  // French text for the lessons, keyed by the English source (lesson data stays in English for the logic)
  const FR_TXT = {"Tackled. Press F just as the defender is about to hit you, with him in front of you.": "Plaqué. Appuie sur F juste avant que le défenseur ne te percute, quand il est face à toi.", "Run & sprint": "Course & sprint", "Move with the arrow keys or WASD (ZQSD on AZERTY). Hold SHIFT to sprint, but sprinting drains the green stamina bar. Carry the ball over the try line at the far end.": "Déplace-toi avec les flèches ou ZQSD (WASD en QWERTY). Maintiens MAJ pour sprinter, mais le sprint vide la barre d’endurance verte. Porte le ballon derrière la ligne d’essai, tout au bout.", "Run towards the try line": "Cours vers la ligne d’essai", "Sprint with SHIFT": "Sprinte avec MAJ", "Score a try": "Marque un essai", "Pass to a team-mate": "Passe à un coéquipier", "Passes only go backwards. Press SPACE to pass to the best-placed team-mate (the dotted line shows who). J passes to the player up the screen, K down the screen. Pass before the defender reaches you.": "Les passes se font uniquement vers l’arrière. Appuie sur ESPACE pour servir le coéquipier le mieux placé (la ligne pointillée le montre). J passe au joueur vers le haut de l’écran, K vers le bas. Passe avant que le défenseur ne t’arrive dessus.", "Pass with SPACE": "Passe avec ESPACE", "Team-mate catches the ball": "Le coéquipier attrape le ballon", "Sidestep": "Le crochet", "A defender is charging at you. Press E just before contact to step off your line (up or down the screen with the stick) and leave him grasping at air.": "Un défenseur fonce sur toi. Appuie sur E juste avant le contact pour changer d’appui (vers le haut ou le bas avec le stick) et le laisser plaquer le vide.", "Sidestep with E": "Crochet avec E", "Get past the defender": "Passe le défenseur", "Hand-off": "Le raffut", "When a defender is right in front of you, press F to fend him off with a hand-off. Time it as he arrives; there is a short cooldown, so you cannot spam it.": "Quand un défenseur est juste devant toi, appuie sur F pour le repousser d’un raffut. Déclenche-le à son arrivée ; il y a un court temps de recharge, impossible de le répéter en boucle.", "Hand-off with F": "Raffut avec F", "Break through the defender": "Perce le défenseur", "Kick ahead & chase": "Coup de pied à suivre", "Hold L to charge a kick: the longer you hold, the further it goes. Release to kick, then chase the ball and catch it. Steer up or down to angle the kick; keep it in the field.": "Maintiens L pour armer la frappe : plus tu maintiens, plus le ballon va loin. Relâche pour taper, puis suis le ballon et rattrape-le. Oriente vers le haut ou le bas pour donner un angle ; garde-le dans le terrain.", "Hold L, then release to kick": "Maintiens L, puis relâche pour taper", "Chase and catch your kick": "Suis et rattrape ton coup de pied", "Drop goal": "Le drop", "A drop goal is worth 3 points. Hold H to swing your boot: the power bar fills. Let go while the marker is inside the gold window and the ball splits the posts. Too early falls short, too late hooks it wide. Closer, more central and with nobody on you, the window is bigger.": "Un drop vaut 3 points. Maintiens H pour armer la frappe : la barre de puissance se remplit. Relâche quand le curseur est dans la fenêtre dorée et le ballon passe entre les poteaux. Trop tôt, c’est court ; trop tard, ça part à côté. Plus près, plus centré et sans personne sur toi, la fenêtre est plus large.", "Hold H to line up the drop goal": "Maintiens H pour préparer le drop", "Split the posts: 3 points": "Entre les poteaux : 3 points", "Defend": "Défendre", "The yellow ring marks the defender you control. Press SPACE to switch to the one nearest the ball, run into the carrier to tackle, and press L to dive when he is just out of reach.": "L’anneau jaune marque le défenseur que tu contrôles. Appuie sur ESPACE pour prendre celui qui est le plus près du ballon, fonce sur le porteur pour le plaquer et appuie sur L pour plonger quand il est juste hors de portée.", "Switch player with SPACE": "Change de joueur avec ESPACE", "Tackle the ball carrier": "Plaque le porteur du ballon", "Make a dive tackle with L": "Réussis un plaquage plongé avec L", "Offload out of the tackle": "La passe après contact", "Take the tackle and keep the move alive. Press SPACE while you are being brought down — but only in the first moments of contact, while your arms are still free. Your support runner is on your inside shoulder: offload to him and he takes it upfield.": "Prends le plaquage et fais vivre le ballon. Appuie sur ESPACE pendant que tu es amené au sol, mais seulement dans les premiers instants du contact, tant que tes bras sont libres. Ton soutien arrive à l’intérieur : fais-lui la passe et il file vers l’avant.", "Offload with SPACE in the tackle": "Passe après contact avec ESPACE", "The receiver takes it upfield": "Le receveur file vers l’avant", "Grubber & regather": "Coup de pied rasant & récupération", "A grubber is a low kick that skids along the ground. The defender blocks the straight run, so steer up or down with the stick and press G to kick into the open grass past him — then run onto the ball and regather it. A chip (a quick tap of L) works too.": "Le coup de pied rasant fuse au ras du sol. Le défenseur bloque la course droite : oriente vers le haut ou le bas avec le stick et appuie sur G pour taper dans l’espace libre derrière lui, puis cours sur le ballon et récupère-le. Un petit par-dessus (L tapé brièvement) marche aussi.", "Grubber into the gap with G": "Rasant dans l’intervalle avec G", "Regather your own kick": "Récupère ton propre coup de pied", "Tempo: recycle the ball": "Tempo : recycler le ballon", "Matches are won at the breakdown. When you are tackled, press F to secure the ball — safe, but slow, and the defence sets. At the next ruck press SPACE for quick ball: the half-back sweeps it off the floor while the defence is still scattered. Score within 4 phases — every extra ruck lets their line reset.": "Les matchs se gagnent dans les rucks. Quand tu es plaqué, appuie sur F pour sécuriser le ballon : c’est sûr, mais lent, et la défense se replace. Au ruck suivant, appuie sur ESPACE pour une sortie rapide : le demi de mêlée sort le ballon pendant que la défense est encore désorganisée. Marque en 4 temps de jeu maximum, chaque ruck de plus laisse leur ligne se reformer.", "Secure the ball with F at the ruck": "Sécurise le ballon avec F au ruck", "Quick ball with SPACE at the next ruck": "Sortie rapide avec ESPACE au ruck suivant", "Score within 4 phases": "Marque en 4 temps de jeu maximum", "A punt cannot be regathered. Use G for a grubber (or a quick tap of L for a chip).": "Une chandelle ne se récupère pas ici. Utilise G pour un rasant (ou L tapé brièvement pour un petit par-dessus).", "Attempt lost. Run at the defender to take the tackle, then recycle.": "Tentative perdue. Fonce sur le défenseur pour prendre le plaquage, puis recycle.", "Good finish — but this drill is about the recycle: take the tackle, secure with F, then quick ball with SPACE.": "Belle finition, mais cet atelier porte sur le recyclage : prends le plaquage, sécurise avec F, puis sortie rapide avec ESPACE.", "He scored. Tackle him before the line.": "Il a marqué. Plaque-le avant la ligne.", "Hooked wide. Let go a touch earlier, while the marker is in the gold.": "À côté. Relâche un peu plus tôt, quand le curseur est dans l’or.", "Intercepted. Pass earlier, before the defender is close.": "Interception. Passe plus tôt, avant que le défenseur soit proche.", "Keep the ball in hand here. Press G to grubber into the gap.": "Garde le ballon en main ici. Appuie sur G pour un rasant dans l’intervalle.", "Keep the ball in hand — this drill is about the offload.": "Garde le ballon en main : cet atelier porte sur la passe après contact.", "Keep the ball in hand — this drill is about the recycle.": "Garde le ballon en main : cet atelier porte sur le recyclage.", "Knocked on in the contact. Press SPACE just as the tackle lands — early, while your arms are still free.": "En-avant dans le contact. Appuie sur ESPACE au moment où le plaquage arrive, tôt, tant que tes bras sont libres.", "Lesson complete. Next drill coming up...": "Atelier réussi. Le suivant arrive…", "Lost it. Take the tackle and offload with SPACE while your arms are free.": "Ballon perdu. Prends le plaquage et fais la passe avec ESPACE tant que tes bras sont libres.", "Lost the ball. Kick into the gap, then run onto it and pick it up.": "Ballon perdu. Tape dans l’intervalle, puis cours dessus et ramasse-le.", "Lost the ball. Release L, then run onto it and catch it.": "Ballon perdu. Relâche L, puis cours dessus et attrape-le.", "Missed. Watch the power bar and let go of H inside the gold window.": "Raté. Surveille la barre de puissance et relâche H dans la fenêtre dorée.", "Out of play. Keep it in the field: steer the grubber into the gap with the stick.": "Hors du terrain. Garde-le dans le jeu : oriente le rasant dans l’intervalle avec le stick.", "Out of play. Keep the ball in hand and go forward: take the tackle, then recycle.": "Hors du terrain. Garde le ballon en main et avance : prends le plaquage, puis recycle.", "Out of play. Stay inside the touchlines and keep running.": "Hors du terrain. Reste entre les lignes de touche et continue de courir.", "Short. Hold H a little longer before letting go.": "Trop court. Maintiens H un peu plus longtemps avant de relâcher.", "Tackled and the ball died. Press SPACE during the tackle — early, while your arms are still free.": "Plaqué et le ballon est mort. Appuie sur ESPACE pendant le plaquage, tôt, tant que tes bras sont libres.", "Tackled before passing. Press SPACE while a team-mate is behind you.": "Plaqué avant la passe. Appuie sur ESPACE quand un coéquipier est derrière toi.", "Tackled. Do not take the contact here: kick past him with G, then chase.": "Plaqué. Ne prends pas le contact ici : tape derrière lui avec G, puis suis.", "That was a pass, not an offload. Take the tackle first, then press SPACE in contact.": "C’était une passe, pas une passe après contact. Prends d’abord le plaquage, puis appuie sur ESPACE dans le contact.", "The ball went into touch. Keep the stick centred to kick down the middle.": "Le ballon est sorti en touche. Garde le stick au centre pour taper dans l’axe.", "The defender gathered it. Steer away from him with the stick, then press G.": "Le défenseur l’a récupéré. Écarte-toi de lui avec le stick, puis appuie sur G.", "The offload was smothered. Press SPACE the moment the tackle starts, not after it bites.": "La passe a été étouffée. Appuie sur ESPACE dès que le plaquage commence, pas une fois qu’il est appuyé.", "Too many phases — the defence has reset. Secure with F, then SPACE right away for quick ball.": "Trop de temps de jeu : la défense s’est replacée. Sécurise avec F, puis ESPACE tout de suite pour une sortie rapide.", "Turnover. Keep your support close to the ball at every breakdown.": "Ballon perdu au ruck. Garde ton soutien près du ballon à chaque regroupement.", "You scored on your own — nice step, but this drill is about the kick. Grubber with G into the gap.": "Tu as marqué tout seul, joli appui, mais cet atelier porte sur le jeu au pied. Rasant avec G dans l’intervalle.", "You went solo. This drill is about keeping the ball alive: offload with SPACE in the tackle.": "Tu es parti en solo. Cet atelier porte sur la continuité : passe après contact avec ESPACE.", "Your team-mate got there first. Press SPACE to take control of the defender nearest the ball and tackle him yourself.": "Ton coéquipier est arrivé le premier. Appuie sur ESPACE pour prendre le défenseur le plus proche du ballon et plaque-le toi-même."};
  const tx = (s) => (R.I18n && R.I18n.lang === 'fr' && FR_TXT[s]) || s;
  const tr = (f, e, v) => (R.I18n ? R.I18n.tr(f, e, v) : (v ? e.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : e));
  const LESSONS = [
    {
      id: 'run', title: 'Run & sprint', keys: ['WASD', 'SHIFT'],
      text: 'Move with the arrow keys or WASD (ZQSD on AZERTY). Hold SHIFT to sprint, but sprinting drains the green stamina bar. Carry the ball over the try line at the far end.',
      objectives: [['run', 'Run towards the try line'], ['sprint', 'Sprint with SHIFT'], ['try', 'Score a try']],
      layout(g) { const me = T0(g, 5); S.start = 40; pin(g, me, 40, 35); S.pins.delete(me); giveTo(g, me); return new Set([me]); },
      update(g, evs) {
        if (S.me.x > S.start + 6) ok('run');
        if (S.me.isSprinting) ok('sprint');
        if (evs.some((e) => e.type === 'try' && e.team === 0)) ok('try');
      },
      fail: () => 'Out of play. Stay inside the touchlines and keep running.',
    },
    {
      id: 'pass', title: 'Pass to a team-mate', keys: ['SPACE', 'J', 'K'],
      text: 'Passes only go backwards. Press SPACE to pass to the best-placed team-mate (the dotted line shows who). J passes to the player up the screen, K down the screen. Pass before the defender reaches you.',
      objectives: [['pass', 'Pass with SPACE'], ['catch', 'Team-mate catches the ball']],
      layout(g) {
        const me = T0(g, 5), a = T0(g, 1), b = T0(g, 4), e = T1(g, 3);
        pin(g, me, 62, 35); S.pins.delete(me); giveTo(g, me);
        pin(g, a, 53, 22); pin(g, b, 53, 48);
        put(g, e, 84, 35); e.tac = 25; e.str = 0.85;
        return new Set([me, a, b, e]);
      },
      update(g, evs) {
        if (evs.some((e) => e.type === 'pass' && e.team === 0)) ok('pass');
        const c = g.ball.carrier;
        if (S.obj.pass && c && c.team === 0 && c !== S.me) ok('catch');
      },
      fail: (g) => (g.ball.carrier && g.ball.carrier.team === 1 ? 'Intercepted. Pass earlier, before the defender is close.' : 'Tackled before passing. Press SPACE while a team-mate is behind you.'),
    },
    {
      id: 'sidestep', title: 'Sidestep', keys: ['E'],
      text: 'A defender is charging at you. Press E just before contact to step off your line (up or down the screen with the stick) and leave him grasping at air.',
      objectives: [['step', 'Sidestep with E'], ['past', 'Get past the defender']],
      layout(g) {
        const me = T0(g, 5), e = T1(g, 3);
        pin(g, me, 40, 35); S.pins.delete(me); giveTo(g, me);
        put(g, e, 80, 35); e.tac = S.attempts >= 3 ? 0 : 25; e.str = 0.85;
        S.foe = e;
        return new Set([me, e]);
      },
      update(g, evs) {
        if (evs.some((e) => e.type === 'sidestep' && e.team === 0)) ok('step');
        if (S.obj.step && g.ball.carrier === S.me && S.me.x - S.foe.x > 1.2) ok('past');
      },
      fail: () => SIDESTEP_TIP,
    },
    {
      id: 'handoff', title: 'Hand-off', keys: ['F'],
      text: 'When a defender is right in front of you, press F to fend him off with a hand-off. Time it as he arrives; there is a short cooldown, so you cannot spam it.',
      objectives: [['fend', 'Hand-off with F'], ['past', 'Break through the defender']],
      layout(g) {
        const me = T0(g, 5), e = T1(g, 3);
        pin(g, me, 40, 35); S.pins.delete(me); giveTo(g, me);
        put(g, e, 80, 35); e.tac = S.attempts >= 3 ? 0 : 25; e.str = 0.85;
        S.foe = e;
        return new Set([me, e]);
      },
      update(g, evs) {
        if (evs.some((e) => e.type === 'fend' && e.team === 0)) ok('fend');
        if (S.obj.fend && g.ball.carrier === S.me && S.me.x - S.foe.x > 1.2) ok('past');
      },
      fail: () => 'Tackled. Press F just as the defender is about to hit you, with him in front of you.',
    },
    {
      id: 'kick', title: 'Kick ahead & chase', keys: ['L (hold)'],
      text: 'Hold L to charge a kick: the longer you hold, the further it goes. Release to kick, then chase the ball and catch it. Steer up or down to angle the kick; keep it in the field.',
      objectives: [['kick', 'Hold L, then release to kick'], ['chase', 'Chase and catch your kick']],
      layout(g) { const me = T0(g, 5); pin(g, me, 38, 35); S.pins.delete(me); giveTo(g, me); return new Set([me]); },
      update(g, evs) {
        if (evs.some((e) => e.type === 'kick' && e.team === 0)) ok('kick');
        const c = g.ball.carrier;
        if (S.obj.kick && c && c.team === 0 && g.ball.state === 'carried') ok('chase');
      },
      fail: (g) => (g.state === 'restart' ? 'The ball went into touch. Keep the stick centred to kick down the middle.' : 'Lost the ball. Release L, then run onto it and catch it.'),
    },
    {
      id: 'drop', title: 'Drop goal', keys: ['H (hold)'],
      text: 'A drop goal is worth 3 points. Hold H to swing your boot: the power bar fills. Let go while the marker is inside the gold window and the ball splits the posts. Too early falls short, too late hooks it wide. Closer, more central and with nobody on you, the window is bigger.',
      objectives: [['set', 'Hold H to line up the drop goal'], ['goal', 'Split the posts: 3 points']],
      layout(g) {
        const me = T0(g, 5), d = g.dir(0);
        pin(g, me, d > 0 ? 86 : 34, 35); S.pins.delete(me); giveTo(g, me);
        return new Set([me]);
      },
      update(g, evs) {
        if (evs.some((e) => e.type === 'dropset' && e.team === 0)) ok('set');
        if (evs.some((e) => e.type === 'dropgoal' && e.team === 0)) ok('goal');
      },
      failOn: ['dropmiss'],
      fail: (g) => (g.ball.drop && g.ball.drop.res === 'short' ? 'Short. Hold H a little longer before letting go.' : g.ball.drop && g.ball.drop.res === 'wide' ? 'Hooked wide. Let go a touch earlier, while the marker is in the gold.' : 'Missed. Watch the power bar and let go of H inside the gold window.'),
    },
    {
      id: 'defend', title: 'Defend', keys: ['SPACE', 'L'],
      text: 'The yellow ring marks the defender you control. Press SPACE to switch to the one nearest the ball, run into the carrier to tackle, and press L to dive when he is just out of reach.',
      objectives: [['switch', 'Switch player with SPACE'], ['tackle', 'Tackle the ball carrier'], ['dive', 'Make a dive tackle with L']],
      layout(g) {
        const foe = T1(g, 5), far = T0(g, 3), mid = T0(g, 4);
        pin(g, foe, 92, 35, -1); S.pins.delete(foe); giveTo(g, foe);
        pin(g, mid, 66, 35, 1);
        pin(g, far, 62, 10, 1); S.pins.delete(far); g.setControlled(far); g.controlled = far;
        g.lastPossTeam = 1;
        S.foe = foe;
        return new Set([foe, mid, far]);
      },
      update(g, evs) {
        for (const e of evs) {
          if (e.type === 'switch') ok('switch');
          if (e.type === 'dive') S.diveT = g.time;
          if (e.type === 'tackle' && e.team === 0 && S.prevCtrl && e.name === S.prevCtrl.name) { // control moves to the ruck on contact, so use who we controlled a moment ago
            ok('tackle');
            if (g.time - S.diveT < 0.9) ok('dive');
          }
        }
      },
      fail: (g) => (g.state === 'try' ? 'He scored. Tackle him before the line.' : 'Your team-mate got there first. Press SPACE to take control of the defender nearest the ball and tackle him yourself.'),
    },
    {
      id: 'offload', title: 'Offload out of the tackle', keys: ['SPACE'],
      text: 'Take the tackle and keep the move alive. Press SPACE while you are being brought down — but only in the first moments of contact, while your arms are still free. Your support runner is on your inside shoulder: offload to him and he takes it upfield.',
      objectives: [['offload', 'Offload with SPACE in the tackle'], ['gain', 'The receiver takes it upfield']],
      layout(g) {
        const me = T0(g, 5), a = T0(g, 1), e = T1(g, 5);
        pin(g, me, 46, 35); S.pins.delete(me); giveTo(g, me);
        me.han = 92; // soft hands: a clean, early offload nearly always comes off
        pin(g, a, 50.5, 31.5); // the support runner: just off the shoulder, inside the offload window
        pin(g, e, 54, 35); e.tac = 99; e.str = 1.25; // a sure, never-dominant tackler
        S.offX = 0; S.knocked = false; S.smothered = false;
        return new Set([me, a, e]);
      },
      update(g, evs) {
        for (const e of evs) {
          if (e.type === 'offload' && e.team === 0) { ok('offload'); S.offX = g.ball.x; }
          else if (e.type === 'knockon' && e.team === 0) S.knocked = true;
          else if (e.type === 'popup' && e.text === 'OFFLOAD SMOTHERED') S.smothered = true;
        }
        const c = g.ball.carrier;
        if (S.obj.offload && c && c.team === 0 && c !== S.me && c.x > S.offX + 2) ok('gain');
      },
      failIf(g, evs) {
        if (!S.obj.offload) {
          if (evs.some((e) => e.type === 'pass' && e.team === 0)) return 'That was a pass, not an offload. Take the tackle first, then press SPACE in contact.';
          if (evs.some((e) => e.type === 'kick' && e.team === 0)) return 'Keep the ball in hand — this drill is about the offload.';
        }
        return null;
      },
      fail(g) {
        if (S.knocked) return 'Knocked on in the contact. Press SPACE just as the tackle lands — early, while your arms are still free.';
        if (S.smothered || g.state === 'ruck') return 'The offload was smothered. Press SPACE the moment the tackle starts, not after it bites.';
        if (g.state === 'try') return 'You went solo. This drill is about keeping the ball alive: offload with SPACE in the tackle.';
        if (g.ball.carrier && g.ball.carrier.team === 1) return 'Lost it. Take the tackle and offload with SPACE while your arms are free.';
        return 'Tackled and the ball died. Press SPACE during the tackle — early, while your arms are still free.';
      },
    },
    {
      id: 'chase', title: 'Grubber & regather', keys: ['G'],
      text: 'A grubber is a low kick that skids along the ground. The defender blocks the straight run, so steer up or down with the stick and press G to kick into the open grass past him — then run onto the ball and regather it. A chip (a quick tap of L) works too.',
      objectives: [['kick', 'Grubber into the gap with G'], ['gather', 'Regather your own kick']],
      layout(g) {
        const me = T0(g, 5), a = T1(g, 5), b = T1(g, 3), c = T1(g, 4);
        pin(g, me, 52, 30); S.pins.delete(me); giveTo(g, me);
        pin(g, a, 60, 30); a.tac = 99; // right in the lane: he blocks the run and the straight kick
        pin(g, b, 70, 18);
        pin(g, c, 70, 42);
        S.badKick = false;
        return new Set([me, a, b, c]);
      },
      update(g, evs) {
        for (const e of evs) {
          if (e.type === 'kick' && e.team === 0) {
            if (e.kind === 'grubber' || e.kind === 'chip' || e.kind === 'cross') { ok('kick'); S.badKick = false; }
            else S.badKick = true; // a punt cannot be regathered
          } else if (e.type === 'regather' && e.team === 0) ok('gather');
        }
      },
      failIf(g, evs) {
        if (evs.some((e) => e.type === 'pass' && e.team === 0)) return 'Keep the ball in hand here. Press G to grubber into the gap.';
        if (S.badKick && g.ball.state === 'carried' && g.ball.carrier && g.ball.carrier.team === 0)
          return 'A punt cannot be regathered. Use G for a grubber (or a quick tap of L for a chip).';
        return null;
      },
      fail(g) {
        if (g.state === 'restart') return 'Out of play. Keep it in the field: steer the grubber into the gap with the stick.';
        if (g.state === 'try') return 'You scored on your own — nice step, but this drill is about the kick. Grubber with G into the gap.';
        if (g.state === 'ruck') return 'Tackled. Do not take the contact here: kick past him with G, then chase.';
        if (g.ball.carrier && g.ball.carrier.team === 1) return 'The defender gathered it. Steer away from him with the stick, then press G.';
        return 'Lost the ball. Kick into the gap, then run onto it and pick it up.';
      },
    },
    {
      id: 'tempo', title: 'Tempo: recycle the ball', keys: ['F', 'SPACE'],
      text: 'Matches are won at the breakdown. When you are tackled, press F to secure the ball — safe, but slow, and the defence sets. At the next ruck press SPACE for quick ball: the half-back sweeps it off the floor while the defence is still scattered. Score within 4 phases — every extra ruck lets their line reset.',
      objectives: [['secure', 'Secure the ball with F at the ruck'], ['quick', 'Quick ball with SPACE at the next ruck'], ['try', 'Score within 4 phases']],
      ruckOK: true, // the drill lives in the ruck state: recycling IS the lesson
      layout(g) {
        const me = T0(g, 5), sh = T0(g, 1), w1 = T0(g, 0), fl = T0(g, 4), e1 = T1(g, 5), e2 = T1(g, 6);
        pin(g, me, 48, 35); S.pins.delete(me); giveTo(g, me);
        put(g, sh, 44, 32); put(g, w1, 42, 28); put(g, fl, 43, 40); // support: bodies at the ruck mean quick ball
        put(g, e1, 63, 34); e1.tac = 99; // a sure first tackler
        pin(g, e2, 78, 38); e2.tac = 99; // the second contact: recycle again behind him
        S.phases = 0; S.lastRuck = null;
        return new Set([me, sh, w1, fl, e1, e2]);
      },
      update(g, evs) {
        if (g.state === 'ruck' && g.ruck && g.ruck !== S.lastRuck) { S.lastRuck = g.ruck; if (g.ruck.team === 0) S.phases++; }
        if (g.ruck && g.ruck.team === 0) {
          if (g.ruck.att === 'secure') ok('secure');
          if (S.obj.secure && g.ruck.att === 'quick') ok('quick');
        }
        if (evs.some((e) => e.type === 'try' && e.team === 0)) ok('try');
      },
      failIf(g, evs) {
        if (S.phases > 4) return 'Too many phases — the defence has reset. Secure with F, then SPACE right away for quick ball.';
        if (evs.some((e) => e.type === 'kick' && e.team === 0)) return 'Keep the ball in hand — this drill is about the recycle.';
        return null;
      },
      fail(g) {
        if (g.state === 'try') return 'Good finish — but this drill is about the recycle: take the tackle, secure with F, then quick ball with SPACE.';
        if (g.state === 'restart') return 'Out of play. Keep the ball in hand and go forward: take the tackle, then recycle.';
        if (g.ball.carrier && g.ball.carrier.team === 1) return 'Turnover. Keep your support close to the ball at every breakdown.';
        return 'Attempt lost. Run at the defender to take the tackle, then recycle.';
      },
    },
  ];

  const ok = (k) => { if (!S.obj[k]) { S.obj[k] = true; S.dirty = true; } };

  // ---------- staging ----------
  function stage(keepProgress) {
    const g = S.game, L = LESSONS[S.idx];
    S.pins = new Map();
    if (!keepProgress) S.obj = {};
    g.state = 'play'; g.stateT = 0; g.clock = 0; g.timeUp = false; g.half = 1; g.restart = null; g.ruck = null; g.tryInfo = null; g.passRead = null; g.tryReplayed = false;
    g.events = [];
    for (const p of g.players) {
      Object.assign(p, { down: 0, dive: 0, cooldown: 0, step: 0, stepCd: 0, juke: 0, fend: 0, fendCd: 0, stamina: 1, maxSt: 1, fat: 0, kickCharge: 0, bind: null, vx: 0, vy: 0, svx: 0, svy: 0, isSprinting: false });
      const base = p.team === 0 ? SQUAD_A : TEAM_B.players;
      p.tac = base[p.slot].tac; p.str = 0.7 + base[p.slot].pow * 0.0058;
    }
    Object.assign(g.ball, { carrier: null, state: 'dead', target: null, kicked: false });
    S.me = T0(g, 5);
    g.controlled = S.me;
    const used = L.layout(g);
    parkRest(g, used);
    S.arr = null; S.seen = 0; S.failAt = null; S.diveT = -9;
    render();
  }

  // ---------- per-sub-step hook (called by main.js after every game.update) ----------
  function tick(g, dt) {
    if (!S.on || g !== S.game) return;
    S.t += dt;
    if (S.finished) return;
    const L = LESSONS[S.idx];
    if (S.doneAt != null) { if (S.t >= S.doneAt) next(); return; }
    if (S.failAt != null) { if (S.t >= S.failAt) stage(true); return; }
    // keep frozen players where they are; the player you control is never pinned and downed ones fall over
    for (const [p, a] of S.pins) {
      if (p === g.controlled && !g.autopilot) { a.x = p.x; a.y = p.y; continue; }
      if (p.down > 0 || p.dive > 0) continue;
      p.x = p.tx = a.x; p.y = p.ty = a.y; p.vx = p.vy = 0;
    }
    if (g.events !== S.arr) { S.arr = g.events; S.seen = 0; }
    const evs = g.events.slice(S.seen); S.seen = g.events.length;
    L.update(g, evs);
    S.prevCtrl = g.controlled;
    if (L.objectives.every((o) => S.obj[o[0]])) { complete(); return; }
    // the attempt is lost when play stops for anything that is not a success
    const foeBall = g.ball.carrier && g.ball.carrier.team === (L.id === 'defend' ? 0 : 1);
    const badState = g.state !== 'play' && !(L.ruckOK && g.state === 'ruck'); // the tempo drill lives in the ruck
    const why = L.failIf ? L.failIf(g, evs) : null; // a lesson can flag its own loss with its own message
    const lost = (L.failOn && evs.some((e) => L.failOn.includes(e.type))) || badState || foeBall || !!why;
    if (lost) { S.attempts++; S.failAt = S.t + 1.3; S.failMsg = why || L.fail(g); render(); }
    else if (S.dirty) render();
  }

  function complete() {
    const L = LESSONS[S.idx];
    S.doneAt = S.t + 1.9;
    S.pending = true;
    const d = R.Save.data.training || { done: [], rewarded: false };
    if (!d.done.includes(L.id)) R.Save.set('training', Object.assign({}, d, { done: d.done.concat([L.id]) }));
    if (S.hooks && S.hooks.cheer) S.hooks.cheer();
    render();
  }
  function next() {
    S.doneAt = null; S.attempts = 0;
    if (S.idx + 1 >= LESSONS.length) { allDone(); return; }
    S.idx++; stage(false);
  }
  function allDone() {
    S.finished = true;
    const d = R.Save.data.training;
    let bonus = 0;
    if (!d.rewarded && LESSONS.every((l) => d.done.includes(l.id))) { bonus = 100; R.Save.set('training', Object.assign({}, d, { rewarded: true })); R.Save.addCredits(bonus); if (S.hooks && S.hooks.coin) S.hooks.coin(); }
    S.bonus = bonus;
    render();
  }

  // ---------- HUD card ----------
  function card() {
    let el = $('practice');
    if (!el) { el = document.createElement('div'); el.id = 'practice'; el.className = 'practice hidden'; document.body.appendChild(el); }
    return el;
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function render() {
    S.dirty = false;
    const el = card(), L = LESSONS[S.idx];
    el.classList.remove('hidden');
    if (S.finished) {
      el.className = 'practice finished';
      el.innerHTML = `<div class="pr-kicker">${tr('Entraînement terminé', 'Training complete')}</div><h3>${tr('PRÊT POUR LE MATCH', 'YOU\'RE MATCH READY')}</h3>
        <p class="pr-text">${tr('Les {n} ateliers sont faits.', 'All {n} drills done.', { n: LESSONS.length })}${S.bonus ? ` <b class="pr-bonus"><i class="coin"></i>${tr('+{c} crédits', '+{c} credits', { c: S.bonus })}</b> ${tr('pour avoir terminé le parcours.', 'for finishing the course.')}` : ' ' + tr('Rejoue n’importe quel atelier depuis l’écran Entraînement.', 'Replay any lesson from the Training screen.')}</p>
        <div class="pr-actions"><button class="btn" data-pr="play">${tr('JOUER UN MATCH', 'PLAY A MATCH')}</button><button class="btn alt" data-pr="menu">${tr('Retour à l’entraînement', 'Back to training')}</button></div>`;
      return;
    }
    el.className = 'practice' + (S.doneAt != null ? ' ok' : S.failAt != null ? ' bad' : '');
    const dots = LESSONS.map((l, i) => `<i class="${i < S.idx || (i === S.idx && S.doneAt != null) ? 'done' : i === S.idx ? 'on' : ''}"></i>`).join('');
    el.innerHTML = `<div class="pr-head"><span class="pr-kicker">${tr('Atelier {i} sur {n}', 'Lesson {i} of {n}', { i: S.idx + 1, n: LESSONS.length })}</span><span class="pr-dots">${dots}</span></div>
      <h3>${esc(tx(L.title).toUpperCase())}</h3>
      <p class="pr-text">${esc(tx(L.text))}</p>
      <ul class="pr-obj">${L.objectives.map((o) => `<li class="${S.obj[o[0]] ? 'done' : ''}"><i></i>${esc(tx(o[1]))}</li>`).join('')}</ul>
      <div class="pr-msg" role="status">${S.doneAt != null ? tx('Lesson complete. Next drill coming up...') : S.failAt != null ? esc(tx(S.failMsg)) : ''}</div>
      <div class="pr-actions"><button class="link" data-pr="skip">${tr('Passer l’atelier', 'Skip lesson')}</button><button class="link" data-pr="menu">${tr('Quitter', 'Exit')}</button></div>`;
  }

  function onClick(e) {
    const b = e.target.closest('[data-pr]'); if (!b) return;
    const k = b.dataset.pr;
    if (k === 'menu') S.hooks.exit('training');
    else if (k === 'play') S.hooks.exit('teams');
    else if (k === 'skip') { S.doneAt = null; S.attempts = 0; if (S.idx + 1 >= LESSONS.length) { S.finished = true; S.bonus = 0; render(); } else { S.idx++; stage(false); } }
  }

  R.Practice = {
    LESSONS, TEAM_A, TEAM_B, tx,
    get active() { return S.on; },
    get lesson() { return S.idx; },
    // main.js calls this right after creating the Game for a practice session
    attach(game, idx, hooks) {
      S.on = true; S.game = game; S.idx = Math.max(0, Math.min(LESSONS.length - 1, idx | 0)); S.hooks = hooks || {}; S.finished = false; S.doneAt = null; S.attempts = 0; S.t = 0; S.bonus = 0;
      const el = card(); if (!el._wired) { el.addEventListener('click', onClick); el._wired = true; }
      stage(false);
    },
    tick,
    stop() { S.on = false; S.game = null; const el = $('practice'); if (el) el.classList.add('hidden'); },
    progress() { const d = R.Save.data.training || { done: [] }; return { done: d.done.length, total: LESSONS.length, rewarded: !!d.rewarded }; },
  };
})(globalThis);
