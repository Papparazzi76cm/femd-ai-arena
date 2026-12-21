// Keep stable database references separate from the human-facing bracket code.
type BracketMatch = {
  id: string;
  event_id: string;
  category_id?: string | null;
  phase: string;
  group_name?: string | null;
  match_number?: number | null;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tier = (phase: string) => phase.match(/^(gold|silver|bronze)_/)?.[1] || 'open';
const isGroup = (phase: string) => phase === 'group' || phase.startsWith('Jornada') || phase.toLowerCase().includes('grupo');

export function bracketMatchCode(match: Pick<BracketMatch, 'group_name' | 'match_number'>): string {
  return match.group_name?.trim() || (match.match_number != null ? `P${match.match_number}` : 'Cruce sin código');
}

export function formatKnockoutPlaceholder(
  placeholder: string,
  target: BracketMatch,
  matches: readonly BracketMatch[]
): string {
  const reference = placeholder.match(/^(Ganador|Perdedor) (.+)$/);
  if (!reference || !uuid.test(reference[2])) return placeholder;
  const source = matches.find(m =>
    m.id === reference[2] &&
    m.id !== target.id &&
    m.event_id === target.event_id &&
    (m.category_id || null) === (target.category_id || null) &&
    tier(m.phase) === tier(target.phase) &&
    !isGroup(m.phase)
  );
  return source ? `${reference[1]} ${bracketMatchCode(source)}` : `${reference[1]} de cruce no identificado`;
}
