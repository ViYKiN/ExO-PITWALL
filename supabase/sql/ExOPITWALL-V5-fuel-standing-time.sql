-- Optional fuel-standing setting and Minimum refuel preset.
-- Existing version-1 snapshots remain valid. Absence of fuelStanding means No.
-- Only the internal validator changes; no access grants or data updates.
BEGIN;
CREATE OR REPLACE FUNCTION public.exo_strategy_config_valid(p_config jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; v jsonb; r jsonb; expected text[]:=ARRAY[
 'carClass','car','track','duration','lap','fuel','tank','reserve','formation',
 'stops','refuel','tyres','window','open','close','category','drivers','swaps','max'
];
BEGIN
 IF p_config IS NULL OR jsonb_typeof(p_config) IS DISTINCT FROM 'object'
 OR octet_length(p_config::text)>16384 THEN RETURN false; END IF;
 IF NOT (p_config ?& ARRAY['version','mode','race','preset','fuelMode','custom','manual'])
 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_config) AS x(key)
 WHERE key NOT IN ('version','mode','race','preset','fuelMode','custom','manual'))
 OR p_config->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_config->'mode') IS DISTINCT FROM 'string'
 OR p_config->>'mode' NOT IN ('Standard','Advanced')
 OR jsonb_typeof(p_config->'preset') IS DISTINCT FROM 'string'
 OR p_config->>'preset' NOT IN ('Balanced','Long first','Short first','Long final','Minimum refuel','Custom')
 OR jsonb_typeof(p_config->'fuelMode') IS DISTINCT FROM 'string'
 OR p_config->>'fuelMode' NOT IN ('Automatic','Manual')
 THEN RETURN false; END IF;
 r:=p_config->'race';
 IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF NOT (r ?& expected) OR EXISTS(SELECT 1 FROM jsonb_object_keys(r) AS x(key) WHERE NOT (key=ANY(expected)) AND key<>'fuelStanding')
 THEN RETURN false; END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each(r) LOOP
  IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR char_length(v #>> '{}')>128 THEN RETURN false; END IF;
 END LOOP;
 IF r->>'category' NOT IN ('Solo Race','Driver Swap Race')
 OR r->>'formation' NOT IN ('Short','Full')
 OR r->>'reserve' NOT IN ('0','1','2','3')
 OR (r ? 'fuelStanding' AND r->>'fuelStanding' NOT IN ('Yes','No'))
 OR r->>'refuel' NOT IN ('Yes','No') OR r->>'tyres' NOT IN ('Yes','No') OR r->>'window' NOT IN ('Yes','No')
 OR r->>'stops' !~ '^(0|[1-9]|10)$' OR r->>'lap' !~ '^[0-9]{1,2}:[0-5][0-9]\.[0-9]{3}$'
 THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['duration','fuel','tank','open','close','drivers','swaps','max'] LOOP
  IF (r->>k) !~ '^[0-9]{0,7}(\.[0-9]{1,6})?$' THEN RETURN false; END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['custom','manual'] LOOP
  IF jsonb_typeof(p_config->k) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p_config->k)>100 THEN RETURN false; END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(p_config->k) LOOP
   IF v='null'::jsonb THEN CONTINUE; END IF;
   IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR (v #>> '{}') !~ '^[0-9]{1,6}$' THEN RETURN false; END IF;
  END LOOP;
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_strategy_config_valid(jsonb) FROM PUBLIC,anon,authenticated;
COMMIT;
SELECT true AS fuel_standing_schema_ready;
