import { supabase } from '@/integrations/supabase/client';

// GitHub frontend publishing and database migrations may arrive separately.
// Only support the legacy admin UI when the routine is absent, never when
// the database rejects access. Remove once migration 0002 is deployed.
export async function assertLegacyAdmin(error: { code?: string } | null): Promise<void> {
  if (error?.code !== 'PGRST202') throw error;
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw error;
  const { data: admin, error: roleError } = await supabase.rpc('has_role', {
    _user_id: user.id, _role: 'admin',
  });
  if (roleError || admin !== true) throw error;
}
