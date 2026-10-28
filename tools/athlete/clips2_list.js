// The CMU takes used for the match clips (see tools/athlete/clips2_build.js). [name, take, source fps, first, last, options]
const { SOURCES } = require('./clips2_build.js');
SOURCES.push(
  // locomotion cycles (speed measured from the actor's travel, cycle found by pose similarity)
  ['M_Walk', '35_01', 120, 40, 0, { cycle: [100, 160], travel: 'loop', yaw: 'travel', loop: 3, ground: 'clip' }],
  ['M_Jog', '35_17', 120, 1, 0, { cycle: [70, 110], travel: 'loop', yaw: 'travel', loop: 3, ground: 'clip' }],
  ['M_Run', '143_01', 120, 4, 0, { cycle: [60, 95], travel: 'loop', yaw: 'travel', loop: 3, ground: 'clip' }],
);
SOURCES.push(
  // right-footed kick: two approach steps, plant, strike (~0.33 s in), follow-through and recovery
  ['M_Kick', '10_02', 120, 297, 400, { yaw: 'mean', keepZ: 0.35, keepX: 0, ground: 'clip' }],
  // getting up off the front, played 3x (a rugby pop-up); ends standing on the spot, facing +z
  ['M_GetUp', '140_01', 120, 170, 530, { speed: 3, yawFrame: -1, anchor: 'end', keepX: 0.6, keepZ: 0.6, ground: 'clip' }],
);
