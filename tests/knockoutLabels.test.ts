import test from 'node:test';
import assert from 'node:assert/strict';
import { bracketMatchCode, formatKnockoutPlaceholder } from '../src/lib/knockoutLabels.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const match = (n: number, phase: string, code: string | null, category_id = 'cat', event_id = 'event') => ({
  id: id(n), phase, group_name: code, category_id, event_id, match_number: n
});
const o1 = match(1, 'gold_round_of_8', 'O1');
const o2 = match(2, 'gold_round_of_8', 'O2');
const c1 = match(3, 'gold_quarter_final', 'C1');
const c2 = match(4, 'gold_quarter_final', 'C2');
const s1 = match(5, 'gold_semi_final', 'S1');
const f1 = match(6, 'gold_final', 'F1');
const all = [o1, o2, c1, c2, s1, f1];

test('octavos, cuartos and semifinal winners display real source bracket codes', () => {
  assert.equal(formatKnockoutPlaceholder(`Ganador ${o1.id}`, c1, all), 'Ganador O1');
  assert.equal(formatKnockoutPlaceholder(`Ganador ${o2.id}`, c2, all), 'Ganador O2');
  assert.equal(formatKnockoutPlaceholder(`Ganador ${c1.id}`, s1, all), 'Ganador C1');
  assert.equal(formatKnockoutPlaceholder(`Ganador ${s1.id}`, f1, all), 'Ganador S1');
});
test('loser codes, ordinary group positions and pre-existing match-code labels are preserved', () => {
  assert.equal(formatKnockoutPlaceholder(`Perdedor ${s1.id}`, f1, all), 'Perdedor S1');
  for (const label of ['1er Mejor 1º', '1º Grupo A', 'Ganador O1', 'Perdedor C1']) {
    assert.equal(formatKnockoutPlaceholder(label, f1, all), label);
  }
});
test('same codes from different categories or tiers cannot replace an exact ID', () => {
  const wrongTier = match(7, 'silver_round_of_8', 'O1');
  const wrongCat = match(8, 'gold_round_of_8', 'O1', 'other');
  const wrongEvent = match(9, 'gold_round_of_8', 'O1', 'cat', 'other');
  for (const source of [wrongTier, wrongCat, wrongEvent, c1, match(10,'group','O1')]) {
    assert.equal(formatKnockoutPlaceholder(`Ganador ${source.id}`, c1, [...all,source]), 'Ganador de cruce no identificado');
  }
  assert.equal(formatKnockoutPlaceholder(`Ganador ${o1.id}`, c1, [wrongTier, wrongCat, wrongEvent, ...all]), 'Ganador O1');
  assert.equal(formatKnockoutPlaceholder(`Ganador ${id(99)}`, c1, all), 'Ganador de cruce no identificado');
});
test('a missing bracket code has a human-readable fallback rather than a UUID', () => {
  const unnamed = match(11, 'gold_round_of_8', null);
  assert.equal(bracketMatchCode(unnamed), 'P11');
  assert.equal(formatKnockoutPlaceholder(`Ganador ${unnamed.id}`, c1, [unnamed]), 'Ganador P11');
  assert.equal(bracketMatchCode({group_name: null, match_number: null}), 'Cruce sin código');
});
test('label formatting is read-only and does not change match dependencies or data', () => {
  const frozen = all.map(m => Object.freeze({...m}));
  const reference = `Ganador ${o1.id}`;
  assert.equal(formatKnockoutPlaceholder(reference, c1, frozen), 'Ganador O1');
  assert.equal(reference, `Ganador ${o1.id}`);
  assert.deepEqual(frozen, all);
});
