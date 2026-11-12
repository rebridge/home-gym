// Exercise library, warm-up moves and built-in plans.
// Shared by the browser and the server (the AI coach is scoped to this library
// and to whatever equipment is switched on in Gear).

/** eq: db = pair of dumbbells, db1 = single dumbbell, bar = pull-up bar, ball = yoga ball, body = bodyweight */
export const EX = [
  // --- dumbbells ---
  { name: 'Goblet Squat', eq: 'db1', group: 'legs', rest: 75 },
  { name: 'DB Romanian Deadlift', eq: 'db', group: 'legs', rest: 75 },
  { name: 'DB Reverse Lunge', eq: 'db', group: 'legs', rest: 60 },
  { name: 'DB Step-up', eq: 'db', group: 'legs', rest: 60 },
  { name: 'DB Floor Press', eq: 'db', group: 'push', rest: 75 },
  { name: 'DB Overhead Press', eq: 'db', group: 'push', rest: 75 },
  { name: 'DB Lateral Raise', eq: 'db', group: 'push', rest: 45 },
  { name: 'DB One-Arm Row', eq: 'db1', group: 'pull', rest: 60 },
  { name: 'DB Curl', eq: 'db', group: 'pull', rest: 45 },
  { name: 'DB Triceps Kickback', eq: 'db', group: 'push', rest: 45 },
  { name: 'Kettlebell Swing', eq: 'db1', group: 'legs', rest: 60 },
  { name: 'Farmer Carry', eq: 'db', group: 'core', rest: 60, unit: 's' },
  // --- pull-up bar ---
  { name: 'Pull-up', eq: 'bar', group: 'pull', rest: 90 },
  { name: 'Chin-up', eq: 'bar', group: 'pull', rest: 90 },
  { name: 'Negative Pull-up', eq: 'bar', group: 'pull', rest: 90 },
  { name: 'Scapular Pull-up', eq: 'bar', group: 'pull', rest: 45 },
  { name: 'Dead Hang', eq: 'bar', group: 'pull', rest: 60, unit: 's' },
  { name: 'Hanging Knee Raise', eq: 'bar', group: 'core', rest: 60 },
  // --- bodyweight: push ---
  { name: 'Push-up', eq: 'body', group: 'push', rest: 60 },
  { name: 'Knee Push-up', eq: 'body', group: 'push', rest: 45 },
  { name: 'Incline Push-up', eq: 'body', group: 'push', rest: 45 },
  { name: 'Decline Push-up', eq: 'body', group: 'push', rest: 60 },
  { name: 'Diamond Push-up', eq: 'body', group: 'push', rest: 60 },
  { name: 'Wide Push-up', eq: 'body', group: 'push', rest: 60 },
  { name: 'Pike Push-up', eq: 'body', group: 'push', rest: 60 },
  { name: 'Chair Dip', eq: 'body', group: 'push', rest: 60 },
  // --- bodyweight: legs ---
  { name: 'Bodyweight Squat', eq: 'body', group: 'legs', rest: 45 },
  { name: 'Jump Squat', eq: 'body', group: 'legs', rest: 60 },
  { name: 'Wall Sit', eq: 'body', group: 'legs', rest: 60, unit: 's' },
  { name: 'Forward Lunge', eq: 'body', group: 'legs', rest: 45 },
  { name: 'Split Squat', eq: 'body', group: 'legs', rest: 60 },
  { name: 'Step-up', eq: 'body', group: 'legs', rest: 45 },
  { name: 'Calf Raise', eq: 'body', group: 'legs', rest: 30 },
  { name: 'Glute Bridge', eq: 'body', group: 'legs', rest: 45 },
  { name: 'Single-Leg Glute Bridge', eq: 'body', group: 'legs', rest: 45 },
  { name: 'Clamshell', eq: 'body', group: 'legs', rest: 30 },
  // --- bodyweight: core ---
  { name: 'Plank', eq: 'body', group: 'core', rest: 45, unit: 's' },
  { name: 'Side Plank', eq: 'body', group: 'core', rest: 45, unit: 's' },
  { name: 'Hollow Hold', eq: 'body', group: 'core', rest: 45, unit: 's' },
  { name: 'Crunch', eq: 'body', group: 'core', rest: 30 },
  { name: 'Bicycle Crunch', eq: 'body', group: 'core', rest: 45 },
  { name: 'Sit-up', eq: 'body', group: 'core', rest: 45 },
  { name: 'V-up', eq: 'body', group: 'core', rest: 45 },
  { name: 'Lying Leg Raise', eq: 'body', group: 'core', rest: 45 },
  { name: 'Russian Twist', eq: 'body', group: 'core', rest: 45 },
  { name: 'Dead Bug', eq: 'body', group: 'core', rest: 45 },
  { name: 'Bird Dog', eq: 'body', group: 'core', rest: 45 },
  { name: 'Superman', eq: 'body', group: 'pull', rest: 45 },
  // --- bodyweight: conditioning ---
  { name: 'Burpee', eq: 'body', group: 'full', rest: 60 },
  { name: 'Mountain Climber', eq: 'body', group: 'full', rest: 45 },
  { name: 'Jumping Jack', eq: 'body', group: 'full', rest: 30 },
  { name: 'High Knees', eq: 'body', group: 'full', rest: 45, unit: 's' },
  { name: 'Inchworm', eq: 'body', group: 'full', rest: 45 },
  { name: 'Bear Crawl', eq: 'body', group: 'full', rest: 45, unit: 's' },
  // --- yoga ball ---
  { name: 'Ball Crunch', eq: 'ball', group: 'core', rest: 45 },
  { name: 'Ball Plank', eq: 'ball', group: 'core', rest: 45, unit: 's' },
  { name: 'Stir the Pot', eq: 'ball', group: 'core', rest: 45, unit: 's' },
  { name: 'Ball Pass', eq: 'ball', group: 'core', rest: 45 },
  { name: 'Ball Dead Bug', eq: 'ball', group: 'core', rest: 45 },
  { name: 'Ball Pike', eq: 'ball', group: 'core', rest: 60 },
  { name: 'Ball Back Extension', eq: 'ball', group: 'pull', rest: 45 },
  { name: 'Ball Push-up', eq: 'ball', group: 'push', rest: 60 },
  { name: 'Ball Hamstring Curl', eq: 'ball', group: 'legs', rest: 60 },
  { name: 'Ball Glute Bridge', eq: 'ball', group: 'legs', rest: 45 },
  { name: 'Ball Wall Squat', eq: 'ball', group: 'legs', rest: 60 },
];

export const EQ_NAMES = { db: 'dumbbells', db1: 'one dumbbell', bar: 'pull-up bar', ball: 'yoga ball', body: 'bodyweight' };

/** Equipment that can be switched on or off in Gear. Bodyweight (and a chair) is always available. */
export const EQUIPMENT = [
  { key: 'db', label: 'Adjustable dumbbells' },
  { key: 'bar', label: 'Pull-up bar' },
  { key: 'ball', label: 'Yoga ball' },
];

/** Plate sizes (lb) for the adjustable dumbbells, largest first. */
export const PLATE_SIZES = [4.5, 3.5, 2.5];

export const ALIASES = {
  pullups: 'Pull-up', pullup: 'Pull-up', chinups: 'Chin-up', chinup: 'Chin-up', negatives: 'Negative Pull-up', scappulls: 'Scapular Pull-up',
  hang: 'Dead Hang', hangs: 'Dead Hang', deadhangs: 'Dead Hang', kneeraises: 'Hanging Knee Raise', hangingkneeraises: 'Hanging Knee Raise',
  pushups: 'Push-up', pushup: 'Push-up', pressups: 'Push-up', kneepushups: 'Knee Push-up', inclinepushups: 'Incline Push-up',
  declinepushups: 'Decline Push-up', diamondpushups: 'Diamond Push-up', widepushups: 'Wide Push-up', pikepushups: 'Pike Push-up',
  dips: 'Chair Dip', tricepdips: 'Chair Dip', benchdips: 'Chair Dip',
  squats: 'Bodyweight Squat', squat: 'Bodyweight Squat', airsquats: 'Bodyweight Squat', bwsquats: 'Bodyweight Squat',
  jumpsquats: 'Jump Squat', wallsits: 'Wall Sit', wallsit: 'Wall Sit', lunges: 'Forward Lunge', lunge: 'Forward Lunge',
  reverselunges: 'DB Reverse Lunge', splitsquats: 'Split Squat', bulgariansplitsquats: 'Split Squat', stepups: 'Step-up',
  calfraises: 'Calf Raise', calves: 'Calf Raise', bridges: 'Glute Bridge', glutebridges: 'Glute Bridge', hipthrusts: 'Glute Bridge',
  singlelegbridges: 'Single-Leg Glute Bridge', clamshells: 'Clamshell',
  planks: 'Plank', sideplanks: 'Side Plank', hollowholds: 'Hollow Hold', hollowbody: 'Hollow Hold',
  crunches: 'Crunch', bicycles: 'Bicycle Crunch', bicyclecrunches: 'Bicycle Crunch', situps: 'Sit-up', situp: 'Sit-up',
  vups: 'V-up', legraises: 'Lying Leg Raise', lyinglegraises: 'Lying Leg Raise', russiantwists: 'Russian Twist',
  deadbugs: 'Dead Bug', birddogs: 'Bird Dog', supermans: 'Superman', backextensions: 'Ball Back Extension',
  burpees: 'Burpee', mountainclimbers: 'Mountain Climber', climbers: 'Mountain Climber', jumpingjacks: 'Jumping Jack',
  jacks: 'Jumping Jack', highknees: 'High Knees', inchworms: 'Inchworm', bearcrawls: 'Bear Crawl',
  gobletsquats: 'Goblet Squat', rdl: 'DB Romanian Deadlift', rdls: 'DB Romanian Deadlift', romaniandeadlifts: 'DB Romanian Deadlift',
  rows: 'DB One-Arm Row', row: 'DB One-Arm Row', dbrows: 'DB One-Arm Row', ohp: 'DB Overhead Press', press: 'DB Overhead Press',
  overheadpress: 'DB Overhead Press', shoulderpress: 'DB Overhead Press', floorpress: 'DB Floor Press', benchpress: 'DB Floor Press',
  curls: 'DB Curl', bicepcurls: 'DB Curl', kickbacks: 'DB Triceps Kickback', lateralraises: 'DB Lateral Raise',
  swings: 'Kettlebell Swing', kbswing: 'Kettlebell Swing', kbswings: 'Kettlebell Swing', carries: 'Farmer Carry', farmerscarry: 'Farmer Carry',
  ballcrunches: 'Ball Crunch', stirthepot: 'Stir the Pot', ballpasses: 'Ball Pass', ballpikes: 'Ball Pike',
  hamstringcurls: 'Ball Hamstring Curl', ballcurls: 'Ball Hamstring Curl', ballbridges: 'Ball Glute Bridge', wallsquats: 'Ball Wall Squat',
};

export const WARMUP = [
  { name: 'March in place', cue: 'Big arm swings, get warm' },
  { name: 'Arm circles', cue: 'Small to big, both directions' },
  { name: 'Cat-cow', cue: 'On all fours, slow waves through the spine' },
  { name: 'Hip circles', cue: 'Hands on hips, big slow circles each way' },
  { name: 'Leg swings', cue: 'Hold a wall, swing front to back' },
  { name: 'Bodyweight squats', cue: 'Slow, chest up' },
  { name: 'Hip hinges', cue: 'Hands on hips, flat back' },
  { name: 'Ball hip rocks', cue: 'Sit on the ball, rock the hips in circles', eq: 'ball' },
  { name: 'Dead hang', cue: 'Relax the shoulders, breathe', eq: 'bar' },
  { name: 'Scapular pull-ups', cue: 'Shoulders down, no elbow bend', eq: 'bar' },
  { name: 'Handle-only presses', cue: 'Empty dumbbell handles, full range', eq: 'db' },
];

export const BUILTIN_TEMPLATES = [
  { id: 'b-fba', builtin: true, name: 'Full Body A', group: 'Full Body A / B', exercises: [
    { name: 'Goblet Squat', sets: 3, reps: 10, weightLb: 22.5 }, { name: 'DB Floor Press', sets: 3, reps: 10, weightLb: 15.5 }, { name: 'DB One-Arm Row', sets: 3, reps: 10, weightLb: 22.5 }, { name: 'Plank', sets: 3, reps: 30, unit: 's' }] },
  { id: 'b-fbb', builtin: true, name: 'Full Body B', group: 'Full Body A / B', exercises: [
    { name: 'DB Romanian Deadlift', sets: 3, reps: 10, weightLb: 22.5 }, { name: 'DB Overhead Press', sets: 3, reps: 8, weightLb: 10.5 }, { name: 'Negative Pull-up', sets: 3, reps: 4 }, { name: 'Glute Bridge', sets: 3, reps: 12 }] },
  { id: 'b-push', builtin: true, name: 'Upper Push', group: 'Push / Pull / Legs', exercises: [
    { name: 'Push-up', sets: 3, reps: 12 }, { name: 'DB Floor Press', sets: 3, reps: 10, weightLb: 15.5 }, { name: 'DB Overhead Press', sets: 3, reps: 8, weightLb: 10.5 }, { name: 'DB Lateral Raise', sets: 3, reps: 12, weightLb: 6.5 }, { name: 'Chair Dip', sets: 2, reps: 10 }] },
  { id: 'b-pull', builtin: true, name: 'Upper Pull', group: 'Push / Pull / Legs', exercises: [
    { name: 'Pull-up', sets: 4, reps: 5 }, { name: 'DB One-Arm Row', sets: 3, reps: 10, weightLb: 22.5 }, { name: 'DB Curl', sets: 3, reps: 10, weightLb: 10.5 }, { name: 'Dead Hang', sets: 2, reps: 30, unit: 's' }] },
  { id: 'b-legs', builtin: true, name: 'Legs & Core', group: 'Push / Pull / Legs', exercises: [
    { name: 'Goblet Squat', sets: 4, reps: 10, weightLb: 22.5 }, { name: 'DB Reverse Lunge', sets: 3, reps: 8, weightLb: 10.5 }, { name: 'DB Romanian Deadlift', sets: 3, reps: 10, weightLb: 22.5 }, { name: 'Hanging Knee Raise', sets: 3, reps: 8 }, { name: 'Plank', sets: 2, reps: 45, unit: 's' }] },
  { id: 'b-bw', builtin: true, name: 'Bodyweight Circuit', group: 'No equipment', exercises: [
    { name: 'Push-up', sets: 3, reps: 12 }, { name: 'Bodyweight Squat', sets: 3, reps: 15 }, { name: 'Forward Lunge', sets: 3, reps: 10 }, { name: 'Mountain Climber', sets: 3, reps: 20 }, { name: 'Side Plank', sets: 2, reps: 30, unit: 's' }, { name: 'Hollow Hold', sets: 2, reps: 20, unit: 's' }] },
  { id: 'b-ball', builtin: true, name: 'Ball Core & Stability', group: 'Core & stability', exercises: [
    { name: 'Ball Glute Bridge', sets: 3, reps: 12 }, { name: 'Ball Hamstring Curl', sets: 3, reps: 10 }, { name: 'Ball Crunch', sets: 3, reps: 15 }, { name: 'Stir the Pot', sets: 3, reps: 20, unit: 's' }, { name: 'Ball Back Extension', sets: 3, reps: 12 }, { name: 'Dead Bug', sets: 3, reps: 10 }] },
  { id: 'b-q15', builtin: true, name: 'Quick 15', group: 'Short on time', exercises: [
    { name: 'Kettlebell Swing', sets: 3, reps: 15, weightLb: 22.5, rest: 30 }, { name: 'Push-up', sets: 3, reps: 10, rest: 30 }, { name: 'Goblet Squat', sets: 3, reps: 10, weightLb: 22.5, rest: 30 }, { name: 'Pull-up', sets: 3, reps: 3, rest: 30 }] },
];

export const BUILTIN_GROUPS = [
  { id: 'g-ab', name: 'Full Body A / B', templateIds: ['b-fba', 'b-fbb'] },
  { id: 'g-ppl', name: 'Push / Pull / Legs', templateIds: ['b-push', 'b-pull', 'b-legs'] },
  { id: 'g-short', name: 'Short on time', templateIds: ['b-q15'] },
  { id: 'g-bw', name: 'No equipment', templateIds: ['b-bw'] },
  { id: 'g-ball', name: 'Core & stability', templateIds: ['b-ball'] },
];

export const DEFAULT_SETTINGS = {
  plates: { 4.5: 4, 3.5: 4, 2.5: 4 },
  handleLb: 1.5,
  restS: 60,
  warmS: 30,
  goal: '',
  equipment: { db: true, bar: true, ball: true },
  lastPlanId: null,
};
