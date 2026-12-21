import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { categoryService } from '@/services/categoryService';
import { eventService } from '@/services/eventService';
import { tournamentService } from '@/services/tournamentService';
import { localQualifiers } from '@/services/localQualification';
import { isMemorialCompetition } from '@/lib/memorialScope';
import { tournamentBrandService } from '@/services/tournamentBrandService';
import type { Event, EventCategory } from '@/types/database';
import type { EventTeam } from '@/types/tournament';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Save, ArrowRight, Trophy } from 'lucide-react';
type Rule = { id: string; source_category_id: string; target_category_id: string; qualifiers_per_group: number };
export function LocalQualificationManager({ eventId, categories }: { eventId: string; categories: EventCategory[] }) {
  const [eligibleEventId, setEligibleEventId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setEligibleEventId(null);
    void (async () => {
      try {
        const { data: event, error } = await supabase.from('events').select('id,title,brand_id').eq('id', eventId).maybeSingle();
        if (error || !event || !active) return;
        const brands = event.brand_id
          ? await supabase.from('tournament_brands').select('id,slug').eq('id', event.brand_id).maybeSingle()
          : null;
        if (!active || brands?.error) return;
        if (isMemorialCompetition(event, brands?.data ? [brands.data] : [])) setEligibleEventId(event.id);
      } catch {
        // Fail closed; ordinary tournaments must never load the special workflow.
      }
    })();
    return () => { active = false; };
  }, [eventId]);
  if (eligibleEventId !== eventId) return null;
  return <MemorialQualificationManager key={eventId} eventId={eventId} categories={categories} />;
}

function MemorialQualificationManager({ eventId, categories }: { eventId: string; categories: EventCategory[] }) {
  // This component (including its rule queries and state) is not mounted in any other tournament.
  const [events, setEvents] = useState<Event[]>([]);
  const [source, setSource] = useState('__none__');
  const [targetEvent, setTargetEvent] = useState('__none__');
  const [targets, setTargets] = useState<EventCategory[]>([]);
  const [target, setTarget] = useState('__none__');
  const [rules, setRules] = useState<Rule[]>([]);
  const [preview, setPreview] = useState<EventTeam[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [groups, setGroups] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const fail = (e: any) => toast({ title: 'No se pudo completar', description: e.message, variant: 'destructive' });
  const load = async () => {
    const [all, brands, response] = await Promise.all([eventService.getAll(), tournamentBrandService.getAll(), supabase.from('local_qualification_rules').select('*').in('source_category_id', categories.map(c => c.id))]);
    if (response.error) throw response.error;
    setEvents(all.filter(event => isMemorialCompetition(event, brands)));
    setRules(response.data ?? []);
  };
  useEffect(() => { if (categories.length) void load().catch(fail); }, [eventId, categories]);
  useEffect(() => {
    setTargets([]); setTarget('__none__');
    let active = true;
    if (targetEvent !== '__none__') void categoryService.getEventCategories(targetEvent).then(result => { if (active) setTargets(result); }).catch(error => { if (active) fail(error); });
    return () => { active = false; };
  }, [targetEvent]);
  const run = async (action: () => Promise<void>) => { setBusy(true); try { await action(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const targetIsMemorial = events.some(e => e.id === targetEvent && e.id !== eventId);
  const rule = targetIsMemorial ? rules.find(r => r.source_category_id === source && r.target_category_id === target && r.qualifiers_per_group === 1) : undefined;
  return <section className="space-y-4 border-t border-border pt-6">
    <h3 className="text-xl font-bold flex gap-2 items-center"><Trophy />Fase local → Fase nacional</h3>
    <div className="grid sm:grid-cols-2 gap-4">
      <div><Label>Categoría local</Label><Select value={source} onValueChange={v => { setSource(v); setPreview([]); }}><SelectTrigger aria-label="Categoría local"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__none__">Seleccionar</SelectItem>{categories.map(c => <SelectItem key={c.id} value={c.id}>{c.category?.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Competición nacional</Label><Select value={targetEvent} onValueChange={setTargetEvent}><SelectTrigger aria-label="Competición nacional"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__none__">Seleccionar</SelectItem>{events.filter(e => e.id !== eventId).map(e => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Categoría nacional</Label><Select value={target} onValueChange={setTarget}><SelectTrigger aria-label="Categoría nacional"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__none__">Seleccionar</SelectItem>{targets.map(c => <SelectItem key={c.id} value={c.id}>{c.category?.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Clasificados por grupo</Label><p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">1 equipo (primero de cada grupo)</p></div>
    </div>
    <div className="flex flex-wrap gap-3">
      <Button disabled={busy || source === '__none__' || target === '__none__'} onClick={() => void run(async () => {
        const a = categories.find(c => c.id === source); const b = targets.find(c => c.id === target);
        if (!targetIsMemorial || !a || !b || a.category_id !== b.category_id) throw new Error('Las categorías local y nacional deben coincidir.');
        const { error } = await supabase.from('local_qualification_rules').upsert({ source_category_id: source, target_category_id: target, qualifiers_per_group: 1 }, { onConflict: 'source_category_id' });
        if (error) throw error; await load(); setPreview([]); toast({ title: 'Fases vinculadas' });
      })}><Save />Guardar fases</Button>
      <Button variant="outline" disabled={busy || !rule} onClick={() => void run(async () => {
        if (!rule) return;
        const [teams, matches, details] = await Promise.all([tournamentService.getEventTeams(eventId), tournamentService.getMatches(eventId), tournamentService.getEventTeamsWithClubData(eventId)]);
        const localTeams = teams.filter(team => team.category_id === source);
        const localGroups = new Map<string, number>();
        localTeams.forEach(team => { const group = (team.group_name ?? '').trim(); if (group) localGroups.set(group, (localGroups.get(group) ?? 0) + 1); });
        if (localTeams.length < 24 || localTeams.length > 30 || localGroups.size !== 6 || [...localGroups.values()].some(size => size < 4 || size > 5)) {
          throw new Error('La Fase Local del Memorial debe tener entre 24 y 30 equipos, distribuidos en exactamente 6 grupos de 4 o 5 equipos. Revisa los grupos antes de calcular.');
        }
        const nationalTeams = await tournamentService.getEventTeams(targetEvent);
        const directTeams = nationalTeams.filter(team => team.category_id === target);
        const nationalGroups = new Map<string, number>();
        directTeams.forEach(team => { const group = (team.group_name ?? '').trim(); if (group) nationalGroups.set(group, (nationalGroups.get(group) ?? 0) + 1); });
        const localTeamIds = new Set(localTeams.map(team => team.team_id));
        if (directTeams.length !== 18 || directTeams.some(team => localTeamIds.has(team.team_id)) || nationalGroups.size !== 6 || [...nationalGroups.values()].some(size => size !== 3)) {
          throw new Error('Antes de calcular, la Fase Nacional debe tener los 18 equipos nuevos repartidos en 6 grupos de 3. Los 6 clasificados completarán los grupos de 4.');
        }
        setNames(Object.fromEntries(details.map((t: any) => [t.id, `${t.team?.name ?? t.team_id}${t.team_letter ? ` ${t.team_letter}` : ''}`])));
        const qualifiers = localQualifiers(teams, matches, source, 1);
        if (qualifiers.length !== 6) throw new Error('Debe clasificarse exactamente el primer equipo de cada uno de los 6 grupos locales.');
        setPreview(qualifiers); setGroups({});
      })}><Trophy />Calcular clasificados</Button>
    </div>
    {rule && <p className="text-sm text-muted-foreground">1 clasificado por grupo · Memorial CD Victoria. Los 18 equipos nuevos se mantienen y se incorpora un clasificado a cada grupo nacional.</p>}
    {preview.length > 0 && <div className="space-y-3">{preview.map(t => <div key={t.id} className="flex flex-wrap gap-3 items-center border-b border-border pb-3"><span className="flex-1 min-w-0 font-medium">{names[t.id]} · Grupo local {t.group_name}</span><Input className="w-36" aria-label={`Grupo nacional de ${names[t.id]}`} placeholder="Grupo nacional" value={groups[t.id] ?? ''} onChange={e => setGroups({ ...groups, [t.id]: e.target.value })} /></div>)}
      <Button disabled={busy || preview.some(t => !groups[t.id]?.trim())} onClick={() => void run(async () => {
        if (!rule) return;
        const currentTeams = await tournamentService.getEventTeams(eventId);
        const current = localQualifiers(currentTeams, await tournamentService.getMatches(eventId), source, 1);
        const directTeams = (await tournamentService.getEventTeams(targetEvent)).filter(team => team.category_id === target);
        const directGroups = new Set(directTeams.map(team => (team.group_name ?? '').trim()).filter(Boolean));
        const assignedGroups = current.map(team => (groups[team.id] ?? '').trim());
        const localTeamIds = new Set(currentTeams.filter(team => team.category_id === source).map(team => team.team_id));
        if (directTeams.length !== 18 || directTeams.some(team => localTeamIds.has(team.team_id)) || directGroups.size !== 6 || assignedGroups.length !== 6 || new Set(assignedGroups).size !== 6 || assignedGroups.some(group => !directGroups.has(group))) {
          throw new Error('Asigna exactamente un clasificado a cada uno de los 6 grupos nacionales que ya contienen 3 equipos.');
        }
        if (current.map(t => t.id).sort().join() !== preview.map(t => t.id).sort().join()) throw new Error('Los resultados han cambiado. Calcula los clasificados de nuevo.');
        const { data, error } = await supabase.rpc('transfer_local_qualifiers', { p_rule_id: rule.id, p_assignments: current.map(t => ({ source_id: t.id, group_name: groups[t.id] })) });
        if (error) throw error; setPreview([]); toast({ title: `${data} equipos incorporados a la fase nacional` });
      })}><ArrowRight />Confirmar paso a fase nacional</Button>
    </div>}
  </section>;
}
