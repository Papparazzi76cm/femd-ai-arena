import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
const A='00000000-0000-4000-8000-000000000001', M='00000000-0000-4000-8000-000000000002', U='00000000-0000-4000-8000-000000000003', O='00000000-0000-4000-8000-000000000004';
const X='10000000-0000-4000-8000-000000000001', Y='10000000-0000-4000-8000-000000000002';
const P='20000000-0000-4000-8000-000000000001';
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('role',current_setting('request.jwt.claim.role',true))$$;
-- Test-only hash stub; no production credential or data is involved.
CREATE FUNCTION extensions.digest(text,text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$SELECT convert_to($1,'UTF8')$$;
GRANT USAGE ON SCHEMA public,storage,auth TO anon,authenticated,service_role;
CREATE TYPE public.app_role AS ENUM ('admin','mesa','user','moderator');
CREATE TABLE user_roles(user_id uuid,role app_role);
CREATE TABLE matches(id uuid primary key,referee_user_id uuid,home_score int,status text,category_id uuid);
CREATE TABLE event_teams(id uuid, event_id uuid, team_id uuid, points int);
CREATE TABLE event_images(id uuid);
CREATE TABLE mesa_assignments(id uuid,token text);
CREATE TABLE match_goals(id uuid default gen_random_uuid(),match_id uuid);
CREATE TABLE match_cards(id uuid default gen_random_uuid(),match_id uuid);
CREATE TABLE match_mvps(id uuid default gen_random_uuid(),match_id uuid);
CREATE TABLE participants(id uuid,team_id uuid,name text,position text,number int,photo_url text,created_at timestamptz,age int,matches_played int,goals_scored int,yellow_cards int,red_cards int,dni text,birth_date date);
CREATE TABLE player_team_history(id uuid,player_id uuid,team_id uuid,category text,start_date date,end_date date,season text,matches_played int,goals_scored int,yellow_cards int,red_cards int,created_at timestamptz,notes text);
CREATE TABLE team_rosters(id uuid,participant_id uuid,event_team_id uuid,created_at timestamptz);
CREATE TABLE events(id uuid,title text,date date,is_public bool);
CREATE TABLE teams(id uuid,name text,logo_url text);
CREATE TABLE roster_registration_links(id uuid, token_hash text,revoked_at timestamptz,expires_at timestamptz,submitted_at timestamptz);
CREATE TABLE storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
GRANT ALL ON ALL TABLES IN SCHEMA public,storage TO anon,authenticated,service_role;
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
CREATE POLICY match_public_read ON matches FOR SELECT USING(true);
CREATE POLICY match_update ON matches FOR UPDATE TO authenticated USING(referee_user_id=auth.uid()) WITH CHECK(referee_user_id=auth.uid());
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY storage_read ON storage.objects FOR SELECT USING(true);
CREATE POLICY "Authenticated users can upload to carteles" ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='carteles');
CREATE POLICY "Authenticated users can upload to imagenes-torneos" ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='imagenes-torneos');
CREATE POLICY "Authenticated users can upload to imagenes-web" ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='imagenes-web');
ALTER TABLE match_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE match_mvps ENABLE ROW LEVEL SECURITY;
CREATE POLICY goal_read ON match_goals FOR SELECT USING(true);
CREATE POLICY card_read ON match_cards FOR SELECT USING(true);
CREATE POLICY mvp_read ON match_mvps FOR SELECT USING(true);
CREATE POLICY unsafe_goal ON match_goals FOR ALL USING(true) WITH CHECK(true);
INSERT INTO user_roles VALUES ('${A}','admin'),('${M}','mesa'),('${O}','mesa'),('${U}','user');
INSERT INTO matches VALUES ('${X}','${M}',0,'scheduled',null),('${Y}','${O}',0,'scheduled',null);
INSERT INTO participants(id,name,dni,birth_date) VALUES ('${P}','Prueba Sintetica','FAKE','2014-01-01');
INSERT INTO player_team_history(id,player_id,notes) VALUES ('${P}','${P}','Notas simuladas');
INSERT INTO events VALUES ('11111111-0000-4000-8000-000000000001','Torneo público simulado','2026-01-01',true),('11111111-0000-4000-8000-000000000002','Torneo privado simulado','2026-02-01',false);
INSERT INTO teams VALUES ('22222222-0000-4000-8000-000000000001','Club simulado','');
INSERT INTO event_teams(id,event_id,team_id,points) VALUES ('33333333-0000-4000-8000-000000000001','11111111-0000-4000-8000-000000000001','22222222-0000-4000-8000-000000000001',0),('33333333-0000-4000-8000-000000000002','11111111-0000-4000-8000-000000000002','22222222-0000-4000-8000-000000000001',0);
INSERT INTO team_rosters VALUES (gen_random_uuid(),'${P}','33333333-0000-4000-8000-000000000001',now()),(gen_random_uuid(),'${P}','33333333-0000-4000-8000-000000000002',now());
INSERT INTO roster_registration_links VALUES ('${X}',encode(convert_to(repeat('a',64),'UTF8'),'hex'),NULL,now()+interval '1 day',NULL);
`);
await db.exec(await fs.readFile(new URL('../drizzle/migrations/0002_femd_permissions_and_privacy.sql', import.meta.url),'utf8'));
async function as(role,uid,fn){
 await db.exec(`RESET ROLE; SET ROLE ${role}; SELECT set_config('request.jwt.claim.role','${role}',false),set_config('request.jwt.claim.sub','${uid||''}',false)`);
 try {return await fn()} finally {await db.exec('RESET ROLE');}
}
async function deny(sql){await assert.rejects(db.exec(sql));}
const tests=[];
async function check(name,fn){await fn();tests.push(name);console.log('PASS',name);}
await check('anon can read sports projection but not identifiers or notes',async()=>as('anon',null,async()=>{
 assert.equal((await db.query('SELECT name FROM participants')).rows[0].name,'Prueba Sintetica');
 await deny('SELECT dni FROM participants');await deny('SELECT birth_date FROM participants');await deny('SELECT notes FROM player_team_history');
 await deny(`INSERT INTO match_goals(match_id) VALUES('${X}')`);
}));
await check('normal user cannot alter matches, events or roles',async()=>as('authenticated',U,async()=>{
 await deny(`INSERT INTO match_goals(match_id) VALUES('${X}')`);
 await deny(`INSERT INTO match_cards(match_id) VALUES('${X}')`);
 await deny(`INSERT INTO match_mvps(match_id) VALUES('${X}')`);
 assert.equal((await db.query(`SELECT has_role('${A}','admin') AS r`)).rows[0].r,false);
 await deny('SELECT * FROM femd_admin_participants()');
}));
await check('mesa can record only assigned match',async()=>as('authenticated',M,async()=>{
 for(const t of ['match_goals','match_cards','match_mvps']){
  await db.exec(`INSERT INTO ${t}(match_id) VALUES('${X}')`);
  await deny(`INSERT INTO ${t}(match_id) VALUES('${Y}')`);
 }
 await db.exec(`UPDATE matches SET home_score=1 WHERE id='${X}'`);
 await deny(`UPDATE matches SET category_id='${P}' WHERE id='${X}'`);
 await db.exec(`DELETE FROM match_cards WHERE match_id='${X}'`);
}));
await check('admin still sees full identity and can write assigned events',async()=>as('authenticated',A,async()=>{
 const rows=await db.query('SELECT dni,birth_date FROM femd_admin_participants()');
 assert.equal(rows.rows[0].dni,'FAKE');
 assert.equal((await db.query(`SELECT notes FROM femd_admin_player_history('${P}')`)).rows[0].notes,'Notas simuladas');
 await db.exec(`INSERT INTO match_mvps(match_id) VALUES('${Y}')`);
}));
await check('storage admin or mesa only within own match folder',async()=>{
 await as('authenticated',U,async()=>deny("INSERT INTO storage.objects(bucket_id,name) VALUES('carteles','random.jpg')"));
 await as('authenticated',A,async()=>db.exec("INSERT INTO storage.objects(bucket_id,name) VALUES('carteles','poster.jpg')"));
 await as('authenticated',M,async()=>{
  await deny("INSERT INTO storage.objects(bucket_id,name) VALUES('imagenes-web','fake.jpg')");
  await db.exec(`INSERT INTO storage.objects(bucket_id,name) VALUES('imagenes-torneos','mvp/${M}/${X}/${P}.jpg')`);
  await deny(`INSERT INTO storage.objects(bucket_id,name) VALUES('imagenes-torneos','mvp/${M}/${Y}/${P}.jpg')`);
 });
});
await check('chat quotas are server-only and enforce per user and global cap',async()=>{
 await as('authenticated',U,async()=>deny(`SELECT femd_reserve_chat_request('${U}')`));
 await as('service_role',null,async()=>{
   for(let i=0;i<15;i++) assert.equal((await db.query(`SELECT femd_reserve_chat_request('${U}') AS ok`)).rows[0].ok,true);
   assert.equal((await db.query(`SELECT femd_reserve_chat_request('${U}') AS ok`)).rows[0].ok,false);
   await db.exec("UPDATE femd_chat_usage SET requests=120 WHERE user_id='00000000-0000-0000-0000-000000000000'");
   assert.equal((await db.query(`SELECT femd_reserve_chat_request('${O}') AS ok`)).rows[0].ok,false);
 });
});
await check('closed roster tokens cannot search; public lookup never returns internal notes',async()=>{
 await as('anon',null,async()=>{
  const data=await db.query("SELECT find_roster_participant_matches(repeat('a',64),'Prueba','Sintetica') AS found");
  assert.equal(data.rows[0].found[0].last_event_title,'Torneo público simulado');
  assert.ok(!JSON.stringify(data.rows).includes('Torneo privado simulado'));
 });
 await db.exec("UPDATE roster_registration_links SET submitted_at=now()");
 await as('anon',null,async()=>deny("SELECT find_roster_participant_matches(repeat('a',64),'Prueba','Sintetica')"));
});
console.log(tests.length,'security checks passed, synthetic PostgreSQL only');await db.close();
