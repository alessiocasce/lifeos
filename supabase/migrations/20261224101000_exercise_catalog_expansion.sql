-- Forward-only catalog expansion: calves, core, glutes, deadlifts and cardio.
-- Identities stay immutable; no workout, template or snapshot row is touched.
-- Cardio sets store minutes in workout_sets.reps (src/utils/trainingMetrics.js).
do $$ begin
  if (select count(*) from public.exercise_catalog where slug in ('seated_leg_curl','barbell_hip_thrust','smith_hip_thrust','machine_hip_thrust','bodyweight_glute_bridge','cable_glute_kickback','machine_glute_kickback','machine_hip_abduction','machine_hip_adduction','cable_pull_through','standing_calf_raise_machine','seated_calf_raise_machine','leg_press_calf_raise','smith_calf_raise','single_leg_dumbbell_calf_raise','reverse_crunch','cable_crunch','machine_crunch','decline_sit_up','hanging_knee_raise','hanging_leg_raise','lying_leg_raise','plank','side_plank','ab_wheel_rollout','weighted_russian_twist','bicycle_crunch','barbell_deadlift','barbell_sumo_deadlift'))<>29 then
    raise exception 'Exercise catalog baseline mismatch: apply the earlier catalog migrations first';
  end if;
end $$;
insert into public.exercise_catalog(id,slug,name_en,name_it,category,primary_muscle_group,equipment,load_type,uses_external_load,is_unilateral,leaderboard_eligible,active,display_order) values
('e98d0afd-85ea-5a9c-a390-0d34a83971ab','treadmill_run','Treadmill Run','Corsa sul tapis roulant','cardio','cardio','machine','none',false,false,false,true,224),
('1b6028c9-c5e7-5362-ab42-3a77ff994f9f','incline_treadmill_walk','Incline Treadmill Walk','Camminata in salita sul tapis roulant','cardio','cardio','machine','none',false,false,false,true,225),
('e4490f02-3d37-5b0a-a6bf-6227bad01566','outdoor_run','Outdoor Run','Corsa all''aperto','cardio','cardio','bodyweight','none',false,false,false,true,226),
('a58b0319-9e60-5f7e-a0e3-6d79b21bec83','stationary_bike','Stationary Bike','Cyclette','cardio','cardio','machine','none',false,false,false,true,227),
('50d77ae6-43c5-5f8e-a8c4-2545bbc3777d','outdoor_cycling','Outdoor Cycling','Bici all''aperto','cardio','cardio','unspecified','none',false,false,false,true,228),
('ba20ba71-9c7a-5ad0-adad-5b22b53b1466','elliptical','Elliptical','Ellittica','cardio','cardio','machine','none',false,false,false,true,229),
('8799175d-9a92-54da-aae8-cda34de44be6','rowing_ergometer','Rowing Ergometer','Vogatore','cardio','cardio','machine','none',false,false,false,true,230),
('a7614193-34ee-5514-a952-b1e271b08219','stair_climber','Stair Climber','Scala mobile fitness','cardio','cardio','machine','none',false,false,false,true,231),
('c492e4dd-4f84-59f3-abab-8737873c829f','jump_rope','Jump Rope','Salto con la corda','cardio','cardio','rope','none',false,false,false,true,232),
('77c6e45c-75e7-5662-a11f-4b29aabcec64','swimming','Swimming','Nuoto','cardio','cardio','bodyweight','none',false,false,false,true,233)
on conflict(id) do nothing;
insert into public.exercise_aliases(alias,exercise_id) values
('treadmill run','e98d0afd-85ea-5a9c-a390-0d34a83971ab'),
('corsa sul tapis roulant','e98d0afd-85ea-5a9c-a390-0d34a83971ab'),
('incline treadmill walk','1b6028c9-c5e7-5362-ab42-3a77ff994f9f'),
('camminata in salita sul tapis roulant','1b6028c9-c5e7-5362-ab42-3a77ff994f9f'),
('outdoor run','e4490f02-3d37-5b0a-a6bf-6227bad01566'),
('corsa all''aperto','e4490f02-3d37-5b0a-a6bf-6227bad01566'),
('stationary bike','a58b0319-9e60-5f7e-a0e3-6d79b21bec83'),
('cyclette','a58b0319-9e60-5f7e-a0e3-6d79b21bec83'),
('outdoor cycling','50d77ae6-43c5-5f8e-a8c4-2545bbc3777d'),
('bici all''aperto','50d77ae6-43c5-5f8e-a8c4-2545bbc3777d'),
('elliptical','ba20ba71-9c7a-5ad0-adad-5b22b53b1466'),
('ellittica','ba20ba71-9c7a-5ad0-adad-5b22b53b1466'),
('rowing ergometer','8799175d-9a92-54da-aae8-cda34de44be6'),
('vogatore','8799175d-9a92-54da-aae8-cda34de44be6'),
('stair climber','a7614193-34ee-5514-a952-b1e271b08219'),
('scala mobile fitness','a7614193-34ee-5514-a952-b1e271b08219'),
('jump rope','c492e4dd-4f84-59f3-abab-8737873c829f'),
('salto con la corda','c492e4dd-4f84-59f3-abab-8737873c829f'),
('swimming','77c6e45c-75e7-5662-a11f-4b29aabcec64'),
('nuoto','77c6e45c-75e7-5662-a11f-4b29aabcec64')
on conflict do nothing;
update public.exercise_catalog set active=true,updated_at=now() where not active and slug in (
  'seated_leg_curl',
  'barbell_hip_thrust',
  'smith_hip_thrust',
  'machine_hip_thrust',
  'bodyweight_glute_bridge',
  'cable_glute_kickback',
  'machine_glute_kickback',
  'machine_hip_abduction',
  'machine_hip_adduction',
  'cable_pull_through',
  'standing_calf_raise_machine',
  'seated_calf_raise_machine',
  'leg_press_calf_raise',
  'smith_calf_raise',
  'single_leg_dumbbell_calf_raise',
  'reverse_crunch',
  'cable_crunch',
  'machine_crunch',
  'decline_sit_up',
  'hanging_knee_raise',
  'hanging_leg_raise',
  'lying_leg_raise',
  'plank',
  'side_plank',
  'ab_wheel_rollout',
  'weighted_russian_twist',
  'bicycle_crunch',
  'barbell_deadlift',
  'barbell_sumo_deadlift'
);
