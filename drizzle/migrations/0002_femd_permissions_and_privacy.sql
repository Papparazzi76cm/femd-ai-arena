-- FEMD: explicit write authorization and protection of confidential fields.
-- Does not modify any competition, result, schedule, roster, or ranking.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT CASE
  WHEN _user_id IS NULL THEN false
  WHEN _user_id = auth.uid()
    OR auth.jwt()->>'role' = 'service_role'
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin')
  THEN EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
  ELSE false
 END;
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated, service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.femd_can_edit_match(p_match_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND (
   public.has_role(auth.uid(),'admin') OR
   (public.has_role(auth.uid(),'mesa') AND EXISTS (
     SELECT 1 FROM public.matches m WHERE m.id = p_match_id AND m.referee_user_id = auth.uid()
   ))
 );
$$;
REVOKE ALL ON FUNCTION public.femd_can_edit_match(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.femd_can_edit_match(uuid) TO authenticated, service_role;
--> statement-breakpoint
DO $block$ DECLARE t text; p record; BEGIN
 FOREACH t IN ARRAY ARRAY['match_goals','match_cards','match_mvps'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname='public' AND tablename=t AND cmd IN ('ALL','INSERT','UPDATE','DELETE') LOOP
   EXECUTE format('DROP POLICY %I ON public.%I',p.policyname,t);
  END LOOP;
  EXECUTE format('CREATE POLICY "FEMD assigned match insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.femd_can_edit_match(match_id))',t);
  EXECUTE format('CREATE POLICY "FEMD assigned match update" ON public.%I FOR UPDATE TO authenticated USING (public.femd_can_edit_match(match_id)) WITH CHECK (public.femd_can_edit_match(match_id))',t);
  EXECUTE format('CREATE POLICY "FEMD assigned match delete" ON public.%I FOR DELETE TO authenticated USING (public.femd_can_edit_match(match_id))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['matches','event_teams','event_images','match_goals','match_cards','match_mvps','mesa_assignments','participants','player_team_history','team_rosters','user_roles'] LOOP
  EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM anon',t);
  EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM authenticated',t);
 END LOOP;
END $block$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.femd_guard_mesa_match_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(),'admin') AND public.has_role(auth.uid(),'mesa') THEN
  IF (to_jsonb(NEW) - ARRAY['home_score','away_score','home_yellow_cards','home_red_cards','away_yellow_cards','away_red_cards','status','started_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['home_score','away_score','home_yellow_cards','home_red_cards','away_yellow_cards','away_red_cards','status','started_at']) THEN
    RAISE EXCEPTION 'La mesa solo puede modificar marcador, tarjetas, estado y hora de inicio.' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.femd_guard_mesa_match_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS femd_guard_mesa_match_update ON public.matches;
CREATE TRIGGER femd_guard_mesa_match_update BEFORE UPDATE ON public.matches FOR EACH ROW EXECUTE FUNCTION public.femd_guard_mesa_match_update();
--> statement-breakpoint
-- An ordinary user cannot upload gallery/poster files. Administrators retain
-- their editorial access; a mesa can insert only a new MVP asset of its own match.
DROP POLICY IF EXISTS "Authenticated users can upload to carteles" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload to imagenes-torneos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload to imagenes-web" ON storage.objects;
DROP POLICY IF EXISTS "FEMD admin upload app images" ON storage.objects;
CREATE POLICY "FEMD admin upload app images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
 bucket_id IN ('carteles','imagenes-torneos','imagenes-web') AND public.has_role(auth.uid(),'admin')
);
DROP POLICY IF EXISTS "FEMD mesa upload own MVP image" ON storage.objects;
CREATE POLICY "FEMD mesa upload own MVP image" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
 bucket_id = 'imagenes-torneos'
 AND public.has_role(auth.uid(),'mesa')
 AND split_part(name,'/',1) = 'mvp'
 AND split_part(name,'/',2) = auth.uid()::text
 AND split_part(name,'/',3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 AND public.femd_can_edit_match(CASE WHEN split_part(name,'/',3) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN split_part(name,'/',3)::uuid END)
 AND split_part(name,'/',4) ~ '^[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$'
 AND split_part(name,'/',5) = ''
);
--> statement-breakpoint
-- The public profiles keep their sports data; DNI, full DOB and internal notes
-- are available through administrator-only RPCs.
REVOKE SELECT ON public.participants FROM PUBLIC, anon, authenticated;
GRANT SELECT (id,team_id,name,position,number,photo_url,created_at,age,matches_played,goals_scored,yellow_cards,red_cards) ON public.participants TO anon,authenticated;
REVOKE SELECT ON public.player_team_history FROM PUBLIC,anon,authenticated;
GRANT SELECT (id,player_id,team_id,category,start_date,end_date,season,matches_played,goals_scored,yellow_cards,red_cards,created_at) ON public.player_team_history TO anon,authenticated;
CREATE OR REPLACE FUNCTION public.femd_admin_participants(
 p_search text DEFAULT NULL, p_team_id uuid DEFAULT NULL, p_dni text DEFAULT NULL,
 p_ids uuid[] DEFAULT NULL, p_offset integer DEFAULT 0, p_limit integer DEFAULT 1000)
RETURNS SETOF public.participants LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT p.* FROM public.participants p WHERE
 (p_team_id IS NULL OR p.team_id=p_team_id) AND (p_dni IS NULL OR p.dni=p_dni)
 AND (p_ids IS NULL OR p.id=ANY(p_ids))
 AND (p_search IS NULL OR p.name ILIKE '%'||p_search||'%' OR p.dni ILIKE '%'||p_search||'%')
 ORDER BY p.name,p.id OFFSET greatest(p_offset,0) LIMIT least(greatest(p_limit,1),1000);
END $$;
REVOKE ALL ON FUNCTION public.femd_admin_participants(text,uuid,text,uuid[],integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.femd_admin_participants(text,uuid,text,uuid[],integer,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.femd_admin_player_history(p_player_id uuid)
RETURNS SETOF public.player_team_history LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Solo administradores' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT ph.* FROM public.player_team_history ph WHERE ph.player_id=p_player_id ORDER BY ph.start_date DESC;
END $$;
REVOKE ALL ON FUNCTION public.femd_admin_player_history(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.femd_admin_player_history(uuid) TO authenticated;
--> statement-breakpoint
-- Durable per-account and global daily AI limits; no anonymous requests or
-- direct client access to the budget table or reservation procedure.
CREATE TABLE IF NOT EXISTS public.femd_chat_usage (
 day date NOT NULL, user_id uuid NOT NULL, requests integer NOT NULL DEFAULT 0,
 PRIMARY KEY (day,user_id), CHECK (requests>=0)
);
ALTER TABLE public.femd_chat_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.femd_chat_usage FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.femd_chat_usage TO service_role;
CREATE OR REPLACE FUNCTION public.femd_reserve_chat_request(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE d date := (now() AT TIME ZONE 'UTC')::date; global_id uuid := '00000000-0000-0000-0000-000000000000'; u integer; g integer;
BEGIN
 IF p_user_id IS NULL OR p_user_id=global_id THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(92345901);
 SELECT requests INTO u FROM public.femd_chat_usage WHERE day=d AND user_id=p_user_id;
 SELECT requests INTO g FROM public.femd_chat_usage WHERE day=d AND user_id=global_id;
 IF coalesce(u,0)>=15 OR coalesce(g,0)>=120 THEN RETURN false; END IF;
 INSERT INTO public.femd_chat_usage(day,user_id,requests) VALUES (d,p_user_id,1),(d,global_id,1)
 ON CONFLICT(day,user_id) DO UPDATE SET requests=public.femd_chat_usage.requests+1;
 DELETE FROM public.femd_chat_usage WHERE day<d-7;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.femd_reserve_chat_request(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.femd_reserve_chat_request(uuid) TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.find_roster_participant_matches(
  p_token text,
  p_first_name text,
  p_last_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_link public.roster_registration_links%ROWTYPE;
  v_full_name text;
  v_result jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Enlace no válido.';
  END IF;
  SELECT * INTO v_link FROM public.roster_registration_links
    WHERE token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
      AND revoked_at IS NULL AND submitted_at IS NULL AND expires_at > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El enlace ha caducado o ha sido cerrado. Solicita uno nuevo al organizador.';
  END IF;
  v_full_name := initcap(lower(btrim(regexp_replace(coalesce(p_first_name, '') || ' ' || coalesce(p_last_name, ''), '\s+', ' ', 'g'))));
  IF v_full_name = '' OR length(v_full_name) > 250 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'participant_id', candidate.id,
    'participant_name', candidate.name,
    'last_event_title', candidate.title,
    'last_team_name', candidate.team_name,
    'last_team_logo_url', candidate.logo_url
  ) ORDER BY candidate.event_date DESC NULLS LAST), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT p.id, p.name, latest.title, latest.event_date, latest.team_name, latest.logo_url
    FROM public.participants p
    LEFT JOIN LATERAL (
      SELECT e.title, e.date AS event_date, t.name AS team_name, t.logo_url
      FROM public.team_rosters r
      JOIN public.event_teams et ON et.id = r.event_team_id
      JOIN public.events e ON e.id = et.event_id
      JOIN public.teams t ON t.id = et.team_id
      WHERE r.participant_id = p.id AND e.is_public = true
      ORDER BY e.date DESC, r.created_at DESC
      LIMIT 1
    ) latest ON true
    WHERE lower(btrim(regexp_replace(p.name, '\s+', ' ', 'g'))) = lower(v_full_name)
    ORDER BY latest.event_date DESC NULLS LAST
    LIMIT 10
  ) candidate;
  RETURN v_result;
END;
$$;


REVOKE ALL ON FUNCTION public.find_roster_participant_matches(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_roster_participant_matches(text,text,text) TO anon,authenticated;
