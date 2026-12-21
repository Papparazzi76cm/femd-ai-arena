import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { Participant } from '@/types/database';
import { Loader2, Goal, Trash2, Plus } from 'lucide-react';

interface MatchGoal {
  id: string;
  match_id: string;
  team_id: string;
  player_id: string | null;
  minute: number | null;
  is_own_goal: boolean;
  created_at: string;
}

interface GoalScorersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matchId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  eventId?: string;
  categoryId?: string;
  homeEventTeamId?: string | null;
  awayEventTeamId?: string | null;
  mesaAction?: (action: string, body: Record<string, unknown>) => Promise<any>;
}

export const GoalScorersDialog = ({
  open,
  onOpenChange,
  matchId,
  homeTeamId,
  awayTeamId,
  homeTeamName,
  awayTeamName,
  eventId,
  categoryId,
  homeEventTeamId,
  awayEventTeamId,
  mesaAction,
}: GoalScorersDialogProps) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [homePlayers, setHomePlayers] = useState<Participant[]>([]);
  const [awayPlayers, setAwayPlayers] = useState<Participant[]>([]);
  const [goals, setGoals] = useState<MatchGoal[]>([]);
  const [selectedTeam, setSelectedTeam] = useState<'home' | 'away'>('home');
  const [selectedPlayer, setSelectedPlayer] = useState<string>('');
  const [minute, setMinute] = useState<number | ''>('');

  useEffect(() => {
    if (open) {
      loadData();
    }
  }, [open, matchId]);

  const loadData = async () => {
    setLoading(true);
    try {
      // Try to load roster players first (filtered by match event_team)
      let homeRosterPlayers: Participant[] = [];
      let awayRosterPlayers: Participant[] = [];

      if (eventId) {
        const resolveEventTeamId = async (teamId: string, explicitId?: string | null) => {
          if (explicitId) return explicitId;
          const { data } = await supabase
            .from('event_teams')
            .select('id, category_id')
            .eq('event_id', eventId)
            .eq('team_id', teamId);

          if (!data || data.length === 0) return null;
          const exact = categoryId ? data.find(et => et.category_id === categoryId) : null;
          if (exact) return exact.id;
          const uncategorized = data.filter(et => !et.category_id);
          if (uncategorized.length === 1) return uncategorized[0].id;
          return data.length === 1 ? data[0].id : null;
        };

        const homeETId = await resolveEventTeamId(homeTeamId, homeEventTeamId);
        const awayETId = await resolveEventTeamId(awayTeamId, awayEventTeamId);

        if (homeETId) {
            const { data: homeRosters } = await supabase
              .from('team_rosters')
              .select('participant_id, jersey_number, roster_role')
              .eq('event_team_id', homeETId)
              .eq('roster_role', 'player');
            if (homeRosters && homeRosters.length > 0) {
              const pIds = homeRosters.map(r => r.participant_id);
              const { data } = await supabase.from('participants').select('id,team_id,name,position,number,photo_url,created_at,age,matches_played,goals_scored,yellow_cards,red_cards').in('id', pIds);
              const jerseyMap = new Map(homeRosters.map(r => [r.participant_id, r.jersey_number]));
              homeRosterPlayers = ((data || []) as Participant[])
                .map(p => ({ ...p, number: jerseyMap.get(p.id) ?? null }))
                .sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999));
            }
        }
        if (awayETId) {
            const { data: awayRosters } = await supabase
              .from('team_rosters')
              .select('participant_id, jersey_number, roster_role')
              .eq('event_team_id', awayETId)
              .eq('roster_role', 'player');
            if (awayRosters && awayRosters.length > 0) {
              const pIds = awayRosters.map(r => r.participant_id);
              const { data } = await supabase.from('participants').select('id,team_id,name,position,number,photo_url,created_at,age,matches_played,goals_scored,yellow_cards,red_cards').in('id', pIds);
              const jerseyMap = new Map(awayRosters.map(r => [r.participant_id, r.jersey_number]));
              awayRosterPlayers = ((data || []) as Participant[])
                .map(p => ({ ...p, number: jerseyMap.get(p.id) ?? null }))
                .sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999));
          }
        }
      }

      // No fallback by team_id: only the players registered in the roster of this
      // event + category should be selectable. Showing all club participants would
      // mix players from other tournaments/categories.

      const { data: goalsData } = await supabase.from('match_goals').select('*').eq('match_id', matchId).order('minute');

      setHomePlayers(homeRosterPlayers);
      setAwayPlayers(awayRosterPlayers);
      setGoals((goalsData || []) as MatchGoal[]);
    } catch (error) {
      console.error('Error loading goal scorers data:', error);
    } finally {
      setLoading(false);
    }
  };

  const syncMatchScore = async (updatedGoals: MatchGoal[]) => {
    const homeCount = updatedGoals.filter(g => g.team_id === homeTeamId).length;
    const awayCount = updatedGoals.filter(g => g.team_id === awayTeamId).length;
    try {
      await supabase
        .from('matches')
        .update({ home_score: homeCount, away_score: awayCount })
        .eq('id', matchId);
    } catch (e) {
      console.error('Error syncing match score:', e);
    }
  };

  const handleAddGoal = async () => {
    if (!selectedPlayer) return;
    
    setSaving(true);
    try {
      const teamId = selectedTeam === 'home' ? homeTeamId : awayTeamId;
      
      if (mesaAction) {
        const res = await mesaAction('add_goal', { team_id: teamId, player_id: selectedPlayer || null, minute: minute || null });
        if (!res?.success) throw new Error(res?.error || 'Error');
        setGoals([...goals, res.record as MatchGoal]);
        setSelectedPlayer('');
        setMinute('');
        return;
      }
      const { data, error } = await supabase
        .from('match_goals')
        .insert({
          match_id: matchId,
          team_id: teamId,
          player_id: selectedPlayer || null,
          minute: minute || null,
          is_own_goal: false,
        })
        .select()
        .single();

      if (error) throw error;
      
      const updated = [...goals, data as MatchGoal];
      setGoals(updated);
      await syncMatchScore(updated);
      setSelectedPlayer('');
      setMinute('');
    } catch (error) {
      console.error('Error adding goal:', error);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    try {
      if (mesaAction) {
        const res = await mesaAction('delete_goal', { id: goalId });
        if (!res?.success) throw new Error(res?.error || 'Error');
        setGoals(goals.filter(g => g.id !== goalId));
        return;
      }
      await supabase.from('match_goals').delete().eq('id', goalId);
      const updated = goals.filter(g => g.id !== goalId);
      setGoals(updated);
      await syncMatchScore(updated);
    } catch (error) {
      console.error('Error deleting goal:', error);
    }
  };

  const getPlayerName = (playerId: string | null) => {
    if (!playerId) return 'Jugador desconocido';
    const allPlayers = [...homePlayers, ...awayPlayers];
    const player = allPlayers.find(p => p.id === playerId);
    return player ? `${player.number ? `#${player.number} ` : ''}${player.name}` : 'Jugador desconocido';
  };

  const currentPlayers = selectedTeam === 'home' ? homePlayers : awayPlayers;
  const homeGoals = goals.filter(g => g.team_id === homeTeamId);
  const awayGoals = goals.filter(g => g.team_id === awayTeamId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Goal className="w-5 h-5" />
            Goleadores del Partido
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-8 h-8 animate-spin" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Current Goals Summary */}
            <div className="grid grid-cols-2 gap-4">
              <div className="border rounded-lg p-4">
                <h4 className="font-semibold mb-2">{homeTeamName}</h4>
                <div className="space-y-2">
                  {homeGoals.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Sin goles</p>
                  ) : (
                    homeGoals.map((goal) => (
                      <div key={goal.id} className="flex items-center justify-between text-sm">
                        <span>
                          ⚽ {getPlayerName(goal.player_id)}
                          {goal.minute && <span className="text-muted-foreground ml-1">({goal.minute}')</span>}
                        </span>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => handleDeleteGoal(goal.id)}>
                          <Trash2 className="w-3 h-3 text-destructive" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div className="border rounded-lg p-4">
                <h4 className="font-semibold mb-2">{awayTeamName}</h4>
                <div className="space-y-2">
                  {awayGoals.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Sin goles</p>
                  ) : (
                    awayGoals.map((goal) => (
                      <div key={goal.id} className="flex items-center justify-between text-sm">
                        <span>
                          ⚽ {getPlayerName(goal.player_id)}
                          {goal.minute && <span className="text-muted-foreground ml-1">({goal.minute}')</span>}
                        </span>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => handleDeleteGoal(goal.id)}>
                          <Trash2 className="w-3 h-3 text-destructive" />
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Add New Goal */}
            <div className="border-t pt-4">
              <h4 className="font-semibold mb-3">Añadir Gol</h4>
              
              <div className="flex gap-2 mb-4">
                <Button variant={selectedTeam === 'home' ? 'default' : 'outline'} onClick={() => { setSelectedTeam('home'); setSelectedPlayer(''); }} className="flex-1">
                  {homeTeamName}
                </Button>
                <Button variant={selectedTeam === 'away' ? 'default' : 'outline'} onClick={() => { setSelectedTeam('away'); setSelectedPlayer(''); }} className="flex-1">
                  {awayTeamName}
                </Button>
              </div>

              <div className="space-y-3">
                <Label>Seleccionar Jugador</Label>
                {currentPlayers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No hay jugadores registrados en la plantilla de este equipo para esta categoría del torneo. Añádelos desde la gestión de plantillas.</p>
                ) : (
                  <ScrollArea className="h-40 border rounded-lg p-2">
                    <div className="grid grid-cols-2 gap-2">
                      {currentPlayers.map((player) => (
                        <Button
                          key={player.id}
                          variant={selectedPlayer === player.id ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => setSelectedPlayer(player.id)}
                          className="justify-start"
                        >
                          {player.number && <Badge variant="secondary" className="mr-2">#{player.number}</Badge>}
                          {player.name}
                        </Button>
                      ))}
                    </div>
                  </ScrollArea>
                )}

                <div className="flex items-end gap-4">
                  <div className="flex-1">
                    <Label htmlFor="minute">Minuto (opcional)</Label>
                    <Input
                      id="minute"
                      type="number"
                      min="0"
                      max="120"
                      placeholder="Ej: 45"
                      value={minute}
                      onChange={(e) => setMinute(e.target.value ? Number(e.target.value) : '')}
                    />
                  </div>
                  <Button onClick={handleAddGoal} disabled={!selectedPlayer || saving} className="flex items-center gap-2">
                    <Plus className="w-4 h-4" />
                    {saving ? 'Añadiendo...' : 'Añadir Gol'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
