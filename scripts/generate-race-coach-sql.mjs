import fs from 'node:fs'
import {coachTopics,coachContexts} from '../supabase/seed/raceCoachSeed.mjs'

const quote=value=>"'"+String(value).replaceAll("'","''")+"'"
const topics=coachTopics.map(([id,category,title,aliases,answer,source])=>
 `(${[id,category,title].map(quote).join(',')},ARRAY[${aliases.map(quote).join(',')}]::text[],${quote(answer)},${quote(source)})`).join(',\n')
const contexts=coachContexts.map(([id,aliases,advice])=>
 `(${quote(id)},ARRAY[${aliases.map(quote).join(',')}]::text[],${quote(advice)})`).join(',\n')
const sql=`-- Race Coach: private scripted knowledge and member reports. Install only with approval.
BEGIN;
CREATE TABLE IF NOT EXISTS public.race_coach_topics(id text PRIMARY KEY,category text NOT NULL,title text NOT NULL,aliases text[] NOT NULL,answer text NOT NULL,source text NOT NULL);
CREATE TABLE IF NOT EXISTS public.race_coach_contexts(id text PRIMARY KEY,aliases text[] NOT NULL,advice text NOT NULL);
CREATE TABLE IF NOT EXISTS public.race_coach_custom_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),question text NOT NULL,aliases text[] NOT NULL,answer text NOT NULL,source text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.race_coach_reports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,kind text NOT NULL CHECK(kind IN ('unanswered','unhelpful')),question text NOT NULL,answer_key text,reason text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),reviewed_at timestamptz);
ALTER TABLE public.race_coach_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_coach_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_coach_custom_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_coach_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.race_coach_topics,public.race_coach_contexts,public.race_coach_custom_answers,public.race_coach_reports FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.race_coach_topics,public.race_coach_contexts,public.race_coach_custom_answers,public.race_coach_reports TO service_role;
INSERT INTO public.race_coach_topics(id,category,title,aliases,answer,source) VALUES
${topics}
ON CONFLICT(id) DO UPDATE SET category=excluded.category,title=excluded.title,aliases=excluded.aliases,answer=excluded.answer,source=excluded.source;
INSERT INTO public.race_coach_contexts(id,aliases,advice) VALUES
${contexts}
ON CONFLICT(id) DO UPDATE SET aliases=excluded.aliases,advice=excluded.advice;
CREATE OR REPLACE FUNCTION public.exo_race_coach_bank() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object(
  'topics',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'category',category,'title',title,'aliases',aliases,'answer',answer,'source',source) ORDER BY id) FROM public.race_coach_topics),'[]'::jsonb),
  'contexts',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'aliases',aliases,'advice',advice) ORDER BY id) FROM public.race_coach_contexts),'[]'::jsonb),
  'custom',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'question',question,'aliases',aliases,'answer',answer,'source',source) ORDER BY created_at DESC) FROM public.race_coach_custom_answers),'[]'::jsonb));
END;$$;
REVOKE ALL ON FUNCTION public.exo_race_coach_bank() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_race_coach_bank() TO authenticated;
CREATE OR REPLACE FUNCTION public.exo_race_coach_report(p_kind text,p_question text,p_answer_key text DEFAULT NULL,p_reason text DEFAULT '') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE report_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 IF p_kind NOT IN ('unanswered','unhelpful') OR char_length(btrim(coalesce(p_question,''))) NOT BETWEEN 5 AND 500 OR char_length(coalesce(p_answer_key,''))>100 OR char_length(coalesce(p_reason,''))>500 THEN RAISE EXCEPTION 'Invalid coach report.'; END IF;
 IF EXISTS(SELECT 1 FROM public.race_coach_reports WHERE user_id=auth.uid() AND created_at>now()-interval '30 seconds') THEN RAISE EXCEPTION 'Please wait before sending another report.'; END IF;
 INSERT INTO public.race_coach_reports(user_id,kind,question,answer_key,reason) VALUES(auth.uid(),p_kind,btrim(p_question),nullif(btrim(coalesce(p_answer_key,'')),''),btrim(coalesce(p_reason,''))) RETURNING id INTO report_id;
 RETURN report_id;
END;$$;
REVOKE ALL ON FUNCTION public.exo_race_coach_report(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_race_coach_report(text,text,text,text) TO authenticated;
COMMIT;
`
fs.writeFileSync('supabase/sql/ExOPITWALL-V5-race-coach.sql',sql)
console.log(`${coachTopics.length} topics × ${coachContexts.length} situations = ${coachTopics.length*coachContexts.length} scripted answers`)
