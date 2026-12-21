import { supabase } from '@/integrations/supabase/client';
import { Participant } from '@/types/database';
import { assertLegacyAdmin } from '@/lib/adminSecurityMigration';
import { PUBLIC_PARTICIPANT_FIELDS } from '@/lib/publicFields';

export const participantService = {
  async getAll(): Promise<Participant[]> {
    const pageSize = 1000;
    let from = 0;
    const all: Participant[] = [];
    while (true) {
      let { data, error } = await supabase
        .rpc('femd_admin_participants', { p_offset: from, p_limit: pageSize });
      if (error) {
        await assertLegacyAdmin(error);
        ({ data, error } = await supabase.from('participants').select('*').order('name').order('id').range(from, from + pageSize - 1));
      }
      if (error) throw error;
      if (!data || data.length === 0) break;
      all.push(...data);
      if (data.length < pageSize) break;
      from += pageSize;
    }
    return all;
  },

  async getByTeam(teamId: string): Promise<Participant[]> {
    const { data, error } = await supabase
      .from('participants')
      .select(PUBLIC_PARTICIPANT_FIELDS)
      .eq('team_id', teamId)
      .order('number');
    
    if (error) throw error;
    return data || [];
  },

  async getAdminByTeam(teamId: string): Promise<Participant[]> {
    let { data, error } = await supabase.rpc('femd_admin_participants', { p_team_id: teamId });
    if (error) {
      await assertLegacyAdmin(error);
      ({ data, error } = await supabase.from('participants').select('*').eq('team_id', teamId).order('number'));
    }
    if (error) throw error;
    return (data || []) as Participant[];
  },

  async searchAdmin(search: string): Promise<Participant[]> {
    let { data, error } = await supabase.rpc('femd_admin_participants', { p_search: search, p_limit: 20 });
    if (error) {
      await assertLegacyAdmin(error);
      // Avoid constructing an unescaped PostgREST filter from user input.
      const byName = await supabase.from('participants').select('*').ilike('name', '%' + search + '%').limit(20);
      if (byName.error) throw byName.error;
      const byDni = await supabase.from('participants').select('*').ilike('dni', '%' + search + '%').limit(20);
      if (byDni.error) throw byDni.error;
      data = Array.from(new Map([...(byName.data || []), ...(byDni.data || [])].map(p => [p.id, p])).values()).slice(0,20);
      error = null;
    }
    if (error) throw error;
    return (data || []) as Participant[];
  },

  async create(participant: Omit<Participant, 'id' | 'created_at'>): Promise<Participant> {
    const { data, error } = await supabase
      .from('participants')
      .insert(participant)
      .select(PUBLIC_PARTICIPANT_FIELDS)
      .single();
    
    if (error) throw error;
    return data;
  },

  async update(id: string, participant: Partial<Participant>): Promise<Participant> {
    const { data, error } = await supabase
      .from('participants')
      .update(participant)
      .eq('id', id)
      .select(PUBLIC_PARTICIPANT_FIELDS)
      .single();
    
    if (error) throw error;
    return data;
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('participants')
      .delete()
      .eq('id', id);
    
    if (error) throw error;
  }
};
