import test from 'node:test';
import assert from 'node:assert/strict';
import { safeAuthRedirect } from '../src/lib/safeAuthRedirect.ts';
const origin='https://femdtorneos.com';
test('allows local destinations and preserves OAuth parameters',()=>{
  for (const p of ['/admin','/mesa','/oauth/consent?state=x#step','/torneos?edicion=1']) assert.equal(safeAuthRedirect(p,origin),origin+p);
});
test('rejects external, backslash, scheme-relative and control-character destinations',()=>{
  for (const p of [null,'','https://outside.test','//outside.test','/\\outside.test','/\t/outside.test','/\n/outside.test','/\\outside.test/path','javascript:alert(1)',' /admin']) assert.equal(safeAuthRedirect(p,origin),null);
});
test('never returns a destination on another origin, even after path normalization',()=>{
  for (const p of ['/foo/..//outside.test','/%2e%2e//outside.test','/%5coutside.test']) {
    const result=safeAuthRedirect(p,origin);
    assert.ok(result===null || new URL(result).origin===origin);
  }
});
