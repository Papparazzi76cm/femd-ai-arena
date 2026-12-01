DROP POLICY IF EXISTS "Anon can delete cards" ON public.match_cards;
DROP POLICY IF EXISTS "Anon can insert cards" ON public.match_cards;
DROP POLICY IF EXISTS "Anon can update cards" ON public.match_cards;
DROP POLICY IF EXISTS "Anon can delete goals" ON public.match_goals;
DROP POLICY IF EXISTS "Anon can insert goals" ON public.match_goals;
DROP POLICY IF EXISTS "Anon can update goals" ON public.match_goals;
DROP POLICY IF EXISTS "Anon can insert MVPs" ON public.match_mvps;
DROP POLICY IF EXISTS "Anon can update MVPs" ON public.match_mvps;

DROP POLICY IF EXISTS "Anyone can accept/reject via token" ON public.mesa_assignments;
DROP POLICY IF EXISTS "Anyone can read assignment by token" ON public.mesa_assignments;
CREATE POLICY "Admins can read assignments" ON public.mesa_assignments FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['event_teams','event_images','player_team_history'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Authenticated users can delete ' || replace(t,'_',' '), t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Authenticated users can insert ' || replace(t,'_',' '), t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Authenticated users can update ' || replace(t,'_',' '), t);
    EXECUTE format('CREATE POLICY "Admins can insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), ''admin''))', t);
    EXECUTE format('CREATE POLICY "Admins can update" ON public.%I FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), ''admin'')) WITH CHECK (public.has_role(auth.uid(), ''admin''))', t);
    EXECUTE format('CREATE POLICY "Admins can delete" ON public.%I FOR DELETE TO authenticated USING (public.has_role(auth.uid(), ''admin''))', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Team rosters are viewable by everyone" ON public.team_rosters;
CREATE POLICY "Rosters of public events are viewable" ON public.team_rosters FOR SELECT USING (
  public.has_role(auth.uid(), 'admin') OR EXISTS (
    SELECT 1 FROM public.event_teams et JOIN public.events e ON e.id = et.event_id
    WHERE et.id = team_rosters.event_team_id AND e.is_public));

DROP POLICY IF EXISTS "Authenticated users can update carteles" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update imagenes-torneos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update imagenes-web" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete from carteles" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete from imagenes-torneos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete from imagenes-web" ON storage.objects;
CREATE POLICY "Admins can update app images" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id IN ('carteles','imagenes-torneos','imagenes-web') AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (bucket_id IN ('carteles','imagenes-torneos','imagenes-web') AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can delete app images" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id IN ('carteles','imagenes-torneos','imagenes-web') AND public.has_role(auth.uid(), 'admin'));