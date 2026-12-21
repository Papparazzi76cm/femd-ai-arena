import { supabase } from '@/integrations/supabase/client';
import { TeamRoster, Participant } from '@/types/database';
import { assertLegacyAdmin } from '@/lib/adminSecurityMigration';
import { PUBLIC_PARTICIPANT_FIELDS } from '@/lib/publicFields';

export const rosterService = {
  // Obtener plantilla de un equipo en un evento
  async getTeamRoster(eventTeamId: string): Promise<TeamRoster[]> {
    const { data, error } = await supabase
      .from('team_rosters')
      .select(`
        *,
        participant:participants(id,team_id,name,position,number,photo_url,created_at,age,matches_played,goals_scored,yellow_cards,red_cards)
      `)
      .eq('event_team_id', eventTeamId)
      .order('jersey_number', { ascending: true });

    if (error) throw error;
    const rows = (data || []) as unknown as TeamRoster[];
    if (rows.length === 0) return rows;
    let { data: privateRows, error: privateError } = await supabase.rpc('femd_admin_participants', { p_ids: rows.map(r => r.participant_id) });
    if (privateError) {
      await assertLegacyAdmin(privateError);
      ({ data: privateRows, error: privateError } = await supabase.from('participants').select('*').in('id', rows.map(r => r.participant_id)));
    }
    if (privateError) throw privateError;
    const byId = new Map((privateRows || []).map(p => [p.id, p]));
    return rows.map(r => ({ ...r, participant: byId.get(r.participant_id) || r.participant })) as TeamRoster[];
  },

  // Añadir jugador a la plantilla
  async addPlayerToRoster(
    eventTeamId: string,
    participantId: string,
    jerseyNumber?: number,
    isCaptain: boolean = false
  ): Promise<TeamRoster> {
    const { data, error } = await supabase
      .from('team_rosters')
      .insert({
        event_team_id: eventTeamId,
        participant_id: participantId,
        jersey_number: jerseyNumber,
        is_captain: isCaptain,
      })
      .select()
      .single();

    if (error) throw error;
    return data as unknown as TeamRoster;
  },

  // Actualizar datos del jugador en la plantilla
  async updateRosterEntry(
    id: string,
    updates: Partial<{ jersey_number: number; is_captain: boolean }>
  ): Promise<void> {
    const { error } = await supabase
      .from('team_rosters')
      .update(updates)
      .eq('id', id);

    if (error) throw error;
  },

  // Eliminar jugador de la plantilla
  async removePlayerFromRoster(id: string): Promise<void> {
    const { error } = await supabase
      .from('team_rosters')
      .delete()
      .eq('id', id);

    if (error) throw error;
  },

  // Buscar jugador por DNI
  async findPlayerByDNI(dni: string): Promise<Participant | null> {
    let { data, error } = await supabase.rpc('femd_admin_participants', { p_dni: dni, p_limit: 2 });
    if (error) {
      await assertLegacyAdmin(error);
      ({ data, error } = await supabase.from('participants').select('*').eq('dni', dni).limit(2));
    }
    if (error) throw error;
    if ((data || []).length > 1) throw new Error('DNI duplicado: revisa las fichas antes de continuar.');
    return (data?.[0] || null) as Participant | null;
  },

  // Crear jugador si no existe por DNI
  async findOrCreatePlayer(playerData: {
    dni: string;
    name: string;
    birth_date?: string;
    position?: string;
    photo_url?: string;
  }): Promise<Participant> {
    // Primero buscar por DNI
    const existing = await this.findPlayerByDNI(playerData.dni);
    if (existing) return existing;

    // Si no existe, crear nuevo
    const { data, error } = await supabase
      .from('participants')
      .insert(playerData)
      .select(PUBLIC_PARTICIPANT_FIELDS)
      .single();

    if (error) throw error;
    return data as unknown as Participant;
  },

  // Importar plantilla desde CSV
  async importRosterFromCSV(
    eventTeamId: string,
    players: Array<{
      dni: string;
      name: string;
      birth_date?: string;
      position?: string;
      jersey_number?: number;
    }>
  ): Promise<{ imported: number; errors: number }> {
    let imported = 0;
    let errors = 0;

    for (const player of players) {
      try {
        // Buscar o crear jugador
        const participant = await this.findOrCreatePlayer({
          dni: player.dni,
          name: player.name,
          birth_date: player.birth_date,
          position: player.position,
        });

        // Añadir a la plantilla
        await this.addPlayerToRoster(
          eventTeamId,
          participant.id,
          player.jersey_number
        );

        imported++;
      } catch (error) {
        console.error('Error importando jugador');
        errors++;
      }
    }

    return { imported, errors };
  },
};
