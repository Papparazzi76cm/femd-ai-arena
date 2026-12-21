import test from 'node:test';
import assert from 'node:assert/strict';
import { isMemorialCompetition } from '../src/lib/memorialScope.ts';
const brands = [
  { id: 'm', slug: 'memorial-cd-victoria' },
  { id: 'e', slug: 'el-espinar-summit-cup' },
  { id: 'c', slug: 'medina-cup' }
];
test('only the Memorial brand activates the local-national workflow', () => {
  assert.equal(isMemorialCompetition({ title: 'Fase local 2027', brand_id: 'm' }, brands), true);
  assert.equal(isMemorialCompetition({ title: 'Fase nacional 2027', brand_id: 'm' }, brands), true);
  for (const [title, brand_id] of [['Copa CYL',null],['Clarios Medina International Cup','c'],['El Espinar Summit Cup','e'],['Copa Rioseco',null],['Villa de Aranda',null]]) {
    assert.equal(isMemorialCompetition({ title: title!, brand_id }, brands), false);
  }
});
test('explicit non-Memorial brand overrides misleading legacy title', () => {
  assert.equal(isMemorialCompetition({title:'Memorial CD Victoria', brand_id:'e'}, brands), false);
  assert.equal(isMemorialCompetition({title:'Memorial CD Victoria', brand_id:'unknown'}, brands), false);
});
test('legacy Memorial events without a brand still work; other old tournaments do not', () => {
  assert.equal(isMemorialCompetition({title:'MEMORIAL CD VICTORIA – Fase local'}, []), true);
  assert.equal(isMemorialCompetition({title:'Memorial Santiago Álvarez – Fase nacional'}, []), true);
  assert.equal(isMemorialCompetition({title:'Memorial de Aranda'}, []), false);
});
