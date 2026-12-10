import test from 'node:test';
import assert from 'node:assert/strict';
import { D1 } from './helpers/d1.mjs';
import { now } from './helpers/finance-fixture.mjs';
import { authorizeFinanceReader, readExpenses, ingestExpenses } from '../server/expense-sync.mjs';
import { readBudgets } from '../server/budget-sync.mjs';
import { readSponsorships } from '../server/sponsorship-sync.mjs';
import { readDashboardData } from '../server/dashboard-data.mjs';
import { copySyncKey } from '../server/sync-setup.mjs';
const get = () => new Request('https://dashboard.test/api/expenses');
const env = () => ({ DB: new D1(), FICTIONAL_TEST_PUBLIC_READ: 'true' });
test('explicit public flag permits anonymous reads on all four endpoints and is reversible', async () => {
  const e = env();
  for (const read of [readExpenses, readBudgets, readSponsorships, readDashboardData]) {
    assert.equal((await read(get(), e, null, now)).status, 200);
    assert.equal((await read(get(), {...e, FICTIONAL_TEST_PUBLIC_READ:'false'}, null, now)).status, 401);
  }
  for (const value of [undefined, 'TRUE', '1']) assert.equal(authorizeFinanceReader(get(), {...e, FICTIONAL_TEST_PUBLIC_READ:value}, null).status, 401);
  assert.equal(authorizeFinanceReader(new Request(get(), {method:'POST'}), e, null).status, 405);
  assert.equal(authorizeFinanceReader(get(), {FICTIONAL_TEST_PUBLIC_READ:'true'}, null).status, 503);
});
test('public mode never grants synchronization or key retrieval', async () => {
  const e = env(); e.EXPENSES_SYNC_SECRET = 'x'.repeat(43);
  assert.notEqual((await ingestExpenses(new Request('https://dashboard.test/api/sync/expenses', {method:'POST', body:'{}'}), e, now)).status, 200);
  const request = new Request('https://dashboard.test/api/sync/setup-key', {method:'POST', headers:{origin:'https://dashboard.test','content-type':'application/json'},body:'{}'});
  assert.equal(copySyncKey(request, e, null).status, 401);
  assert.equal(copySyncKey(request, e, {userId:'visitor',email:'visitor@example.test'}).status, 403);
});
test('public reads refuse unsupported stored payloads', async () => {
  const e = env();
  // Match the real schema, deliberately simulate a future non-test snapshot.
  e.DB.sql.prepare('INSERT INTO expense_snapshots (dataset,payload_json,content_hash,source_updated_at,source_updated_ms,received_at) VALUES (?,?,?,?,?,?)')
    .run('fictional-expenses-v1',JSON.stringify({dataMode:'real',currency:'USD',expenses:[]}), 'hash',new Date(now).toISOString(),now,new Date(now).toISOString());
  assert.equal((await readExpenses(get(),e,null,now)).status,503);
  assert.equal((await readDashboardData(get(),e,null,now)).status,503);
});
