// Approved picker revision. Slugs are immutable historical identities.
export const activeExerciseSlugs = {
  chest: `barbell_flat_bench_press dumbbell_flat_bench_press smith_flat_bench_press machine_chest_press barbell_incline_bench_press dumbbell_incline_bench_press smith_incline_bench_press machine_incline_chest_press dumbbell_flat_fly dumbbell_incline_fly dumbbell_decline_fly pec_deck cable_standing_fly cable_low_to_high_fly cable_flat_bench_fly push_up incline_push_up chest_dip assisted_chest_dip incline_bench_cable_flies decline_push_up pec_deck_fly`.split(' '),
  back: `barbell_bent_over_row dumbbell_bent_over_row dumbbell_chest_supported_row machine_chest_supported_row t_bar_row chest_supported_t_bar_row seated_cable_row one_arm_cable_row lat_pulldown pull_up chin_up assisted_pull_up back_extension row_machine pulley_grip_lat_machine cable_partial_pullover kneeling_one_arm_incline_pulldown`.split(' '),
  shoulders: `barbell_overhead_press seated_dumbbell_press machine_shoulder_press dumbbell_lateral_raise one_arm_cable_lateral_raise reverse_pec_deck cable_reverse_fly cable_face_pull barbell_upright_row barbell_shrug dumbbell_shrug`.split(' '),
  biceps: `ez_bar_curl dumbbell_curl incline_dumbbell_curl hammer_curl ez_preacher_curl preacher_hammer_curl dumbbell_preacher_curl cable_curl cable_rope_hammer_curl spider_curl cable_reverse_curl`.split(' '),
  triceps: `ez_skull_crusher dumbbell_skull_crusher one_arm_dumbbell_overhead_extension cable_rope_pushdown cable_bar_pushdown one_arm_cable_pushdown cable_rope_overhead_extension one_arm_cable_overhead_extension`.split(' '),
  quadriceps: `barbell_back_squat smith_squat hack_squat leg_press_45 leg_extension dumbbell_bulgarian_split_squat dumbbell_walking_lunge bodyweight_squat single_leg_press`.split(' '),
  hamstrings: `barbell_romanian_deadlift dumbbell_romanian_deadlift lying_leg_curl seated_leg_curl machine_romanian_deadlift`.split(' '),
  glutes: `barbell_hip_thrust smith_hip_thrust machine_hip_thrust bodyweight_glute_bridge cable_glute_kickback machine_glute_kickback machine_hip_abduction machine_hip_adduction cable_pull_through`.split(' '),
  calves: `calf_raises standing_calf_raise_machine seated_calf_raise_machine leg_press_calf_raise smith_calf_raise single_leg_dumbbell_calf_raise`.split(' '),
  core: `crunch cable_crunch machine_crunch reverse_crunch bicycle_crunch decline_sit_up hanging_knee_raise hanging_leg_raise lying_leg_raise plank side_plank ab_wheel_rollout weighted_russian_twist russian_twist`.split(' '),
  full_body: `boxing_bag barbell_deadlift barbell_sumo_deadlift farmers_carry`.split(' '),
  cardio: `treadmill_run incline_treadmill_walk outdoor_run stationary_bike outdoor_cycling elliptical rowing_ergometer stair_climber jump_rope swimming`.split(' '),
};
export const exerciseOverrides = {
  pec_deck: { name_en: 'Pectoral Machine', name_it: 'Pectoral Machine' },
  cable_standing_fly: { name_en: 'Cable Flies', name_it: 'Croci ai cavi' },
  barbell_bent_over_row: { name_en: 'Barbell Row' },
  dumbbell_bent_over_row: { name_en: 'Dumbbell Row' },
  seated_cable_row: { name_en: 'Pulley', name_it: 'Pulley' },
  one_arm_cable_row: { name_en: 'Pistol Pulley', name_it: 'Pulley presa a pistola' },
  lat_pulldown: { name_en: 'Lat Machine', name_it: 'Lat Machine' },
  barbell_overhead_press: { name_en: 'Military Press', name_it: 'Military Press' },
  seated_dumbbell_press: { name_en: 'Dumbbell Military Press', name_it: 'Military Press con manubri' },
  ez_bar_curl: { name_en: 'Barbell Curl', name_it: 'Curl con bilanciere EZ' },
  ez_preacher_curl: { name_en: 'Preacher Curl', name_it: 'Curl panca Scott' },
  ez_skull_crusher: { name_en: 'Barbell Skull Crusher' },
  one_arm_dumbbell_overhead_extension: { name_en: 'Single Dumbbell Overhead Triceps' },
  one_arm_cable_pushdown: { name_en: 'Single Cable Pushdown' },
  one_arm_cable_overhead_extension: { name_en: 'Single Overhead Cable Triceps' },
  barbell_back_squat: { name_en: 'Squat', name_it: 'Squat' },
  leg_press_45: { name_en: 'Leg Press', name_it: 'Leg Press' },
};
// Two machines: `pec_deck` is the Pectoral Machine (elbows bent at 90 degrees), `pec_deck_fly` the one with arms extended.
// The original names of the first now lead to the second.
export const movedOriginalNames = new Set(['pec_deck']);
export const newExerciseRows = {
  chest: 'incline_bench_cable_flies|Incline Bench Cable Flies|Croci ai cavi su panca inclinata|cable\npec_deck_fly|Pec Deck|Pec Deck|machine',
  back: 'row_machine|Row Machine|Rematore alla macchina|machine\npulley_grip_lat_machine|Pulley Grip Lat Machine|Lat Machine presa pulley|cable\ncable_partial_pullover|Partial Cable Pullover|Pullover parziale al cavo|cable\nkneeling_one_arm_incline_pulldown|Kneeling One-Arm Incline Pulldown|Pulldown inclinato a un braccio in ginocchio|cable',
  biceps: 'preacher_hammer_curl|Preacher Hammer Curl|Curl a martello alla panca Scott|dumbbell\ncable_reverse_curl|Cable Reverse Curl|Curl inverso al cavo|cable',
  hamstrings: 'machine_romanian_deadlift|Machine Romanian Deadlift|Stacco rumeno alla macchina|machine',
  calves: 'calf_raises|Calf Raises|Calf Raises|unspecified',
  core: 'russian_twist|Russian Twist|Russian twist a corpo libero|bodyweight',
  full_body: 'boxing_bag|Boxing Bag|Sacco da boxe|boxing_bag',
  // Cardio sets record minutes, not repetitions (see src/utils/trainingMetrics.js).
  cardio: `treadmill_run|Treadmill Run|Corsa sul tapis roulant|machine
incline_treadmill_walk|Incline Treadmill Walk|Camminata in salita sul tapis roulant|machine
outdoor_run|Outdoor Run|Corsa all'aperto|bodyweight
stationary_bike|Stationary Bike|Cyclette|machine
outdoor_cycling|Outdoor Cycling|Bici all'aperto|unspecified
elliptical|Elliptical|Ellittica|machine
rowing_ergometer|Rowing Ergometer|Vogatore|machine
stair_climber|Stair Climber|Scala mobile fitness|machine
jump_rope|Jump Rope|Salto con la corda|rope
swimming|Swimming|Nuoto|bodyweight`,
};

// Owner-confirmed corrections, NOT global aliases or inference rules for other users.
export const ownerExerciseMappings = {
  'Incline Bench Press': 'barbell_incline_bench_press',
  'Triceps Pulldown': 'cable_rope_pushdown',
  'Incline Row': 'chest_supported_t_bar_row',
  'Pectoral Machine': 'pec_deck',
  'Triceps Overhead': 'one_arm_cable_overhead_extension',
  'Lateral Raises': 'dumbbell_lateral_raise',
  'Leg Press': 'leg_press_45',
  'Military Press': 'barbell_overhead_press',
  'Incline Cable Flies': 'incline_bench_cable_flies',
  'Pulley': 'seated_cable_row',
  'Leg Curl': 'lying_leg_curl',
  'Cable Flies': 'cable_standing_fly',
  'Romanian Deadlifts': 'barbell_romanian_deadlift',
  'Pushdown tricipiti': 'cable_rope_pushdown',
  'Boxing Bag': 'boxing_bag',
  'Lat Machine': 'lat_pulldown',
  'Macchinario pettorali': 'pec_deck',
  'Multipower Incline': 'smith_incline_bench_press',
  'Overhead tricipiti': 'one_arm_cable_overhead_extension',
  'Panca Inclinata': 'barbell_incline_bench_press',
  'Panca Piana': 'dumbbell_flat_bench_press',
  'Pulley Grip Lat Machine': 'pulley_grip_lat_machine',
  'Rear Delt Cable': 'cable_reverse_fly',
  'Romanian Deadlifts Machine': 'machine_romanian_deadlift',
  'Row Machine': 'row_machine',
  'T Bar': 'chest_supported_t_bar_row',
  'Dumbbell Split Squat': 'dumbbell_bulgarian_split_squat',
  // Separately confirmed template/snapshot-only names.
  'Single Pushdown': 'one_arm_cable_pushdown',
  'Single Tricep Overhead': 'one_arm_cable_overhead_extension',
};
