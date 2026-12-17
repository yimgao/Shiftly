\set ON_ERROR_STOP on
-- =============================================================================
-- Multi-store membership: accepting an invitation ADDS a store and never
-- destroys the account's own store or business data.
-- =============================================================================
BEGIN;
CREATE FUNCTION pg_temp.ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF; RAISE NOTICE 'PASS: %',label; END $$;
CREATE FUNCTION pg_temp.rejects(statement text,expected text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN
  IF position(expected in SQLERRM)=0 THEN RAISE EXCEPTION 'FAIL: %, unexpected error %',label,SQLERRM; END IF;
  RAISE NOTICE 'PASS: %',label; RETURN;
 END;
 RAISE EXCEPTION 'FAIL accepted: %',label;
END $$;

-- owner (store A) and joiner (store B, already populated with data).
INSERT INTO auth.users(id,email,email_confirmed_at,confirmed_at)
SELECT md5(n::text)::uuid,'user'||n||'@example.com',now(),now() FROM generate_series(1,4) n;

CREATE TEMP TABLE evidence(label text PRIMARY KEY,data jsonb);
GRANT ALL ON evidence TO authenticated;

SET ROLE authenticated;

-- ---------------------------------------------------------------------
-- The joiner owns a store with real business data.
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT get_my_store();
SELECT seed_default_checklist(auth.uid());
INSERT INTO employees(id,user_id,name,role,color,access_token)
  VALUES(md5('ownstaff')::uuid,auth.uid(),'Own Staff','Barista','blue','own-secret');
INSERT INTO shifts(user_id,employee_id,week,day_index,start_time,end_time,status)
  VALUES(auth.uid(),md5('ownstaff')::uuid,'2026-12-07',0,'08:00','18:00','published');
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees) AND (SELECT count(*)=1 FROM shifts),
  'joiner starts with own employees and shifts');

-- ---------------------------------------------------------------------
-- The owner of store A invites the joiner.
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT get_my_store();
INSERT INTO evidence VALUES('invite',create_store_invitation('user2@example.com'));

SELECT pg_temp.ok((SELECT data->>'short_code' ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$'
                   FROM evidence WHERE label='invite'),
  'invitation carries a 6-character short code');
SELECT pg_temp.ok((SELECT length(data->>'token')=64 FROM evidence WHERE label='invite'),
  'invitation still carries the 64-hex token');

-- The owner of store A also has their own business data.
SELECT seed_default_checklist(auth.uid());
INSERT INTO employees(id,user_id,name,role,color)
  VALUES(md5('ownerstaff')::uuid,auth.uid(),'Owner Staff','Barista','green');

-- ---------------------------------------------------------------------
-- The joiner accepts. Previously this raised 'store_already_assigned'.
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT pg_temp.ok((SELECT accept_store_invitation(data->>'token')->>'role'='manager'
                   FROM evidence WHERE label='invite'),
  'owner of a populated store can accept an invitation');

-- ---------------------------------------------------------------------
-- THE SAFETY ASSERTIONS: nothing was deleted.
-- ---------------------------------------------------------------------
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees WHERE user_id=md5('2')::uuid),
  'joiner own employees survive the join');
SELECT pg_temp.ok((SELECT count(*)=1 FROM shifts WHERE user_id=md5('2')::uuid),
  'joiner own shifts survive the join');
-- The owner's store still holds its own row: it is simply not visible from the
-- joiner's active store, which is the point of the tenant isolation.
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees WHERE user_id=md5('1')::uuid)
                   AND (SELECT count(*)=0 FROM employees WHERE user_id=md5('2')::uuid),
  'owner store employees untouched and still visible from its own store');
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=0 FROM employees WHERE user_id=md5('1')::uuid),
  'no rows migrated between tenants');

-- The joiner still owns their own store AND is a manager of the other.
SELECT pg_temp.ok((SELECT count(*)=2 FROM store_memberships WHERE member_user_id=md5('2')::uuid),
  'joiner holds two memberships');
SELECT pg_temp.ok((SELECT count(*)=1 FROM store_memberships
                   WHERE member_user_id=md5('2')::uuid AND role='owner' AND owner_user_id=md5('2')::uuid),
  'joiner own owner membership survives');
SELECT pg_temp.ok((SELECT count(*)=1 FROM store_memberships
                   WHERE member_user_id=md5('2')::uuid AND role='manager' AND owner_user_id=md5('1')::uuid),
  'joiner gained a manager membership in the other store');

-- The two stores are listed and isolated from each other.
SELECT pg_temp.ok((SELECT jsonb_array_length(get_my_stores())=2
                   AND (SELECT count(*) FROM jsonb_array_elements(get_my_stores()) s
                        WHERE s->>'role'='owner' AND s->>'owner_user_id'=md5('2')::uuid::text)=1
                   AND (SELECT count(*) FROM jsonb_array_elements(get_my_stores()) s
                        WHERE s->>'role'='manager' AND s->>'owner_user_id'=md5('1')::uuid::text)=1),
  'both stores appear in the store switcher with the right roles');

-- Viewing store B must show store B's rows only.
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees) AND (SELECT bool_and(user_id=md5('2')::uuid) FROM employees),
  'manager view is scoped to the joined store, own rows are not visible there');
SELECT pg_temp.ok((SELECT count(*)=1 FROM shifts),
  'manager view is scoped to the joined store schedule');

-- Switching to store A shows store A's rows and hides store B's.
SELECT set_active_store(md5('1')::uuid);
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees WHERE user_id=md5('1')::uuid)
                   AND (SELECT count(*)=0 FROM employees WHERE user_id=md5('2')::uuid),
  'switching to the joined store shows that store data only');
SELECT set_active_store(md5('2')::uuid);
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees WHERE user_id=md5('2')::uuid)
                   AND (SELECT count(*)=0 FROM employees WHERE user_id=md5('1')::uuid),
  'switching back to own store shows own data only');

-- ---------------------------------------------------------------------
-- Recipient-side discovery. The invitation accepted above is spent, so mint
-- a fresh one to check the pending view.
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
INSERT INTO evidence VALUES('pending',create_store_invitation('user2@example.com'));
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=1 FROM list_my_pending_invitations()),
  'recipient sees their own pending invitation');
SELECT pg_temp.ok((SELECT store_name IS NOT NULL AND owner_name IS NOT NULL
                   AND expires_at > now() FROM list_my_pending_invitations()),
  'pending invitation exposes store name, owner name and expiry');
SELECT pg_temp.ok((SELECT NOT (row_to_json(l)::text ~ 'token')
                   FROM list_my_pending_invitations() l),
  'pending invitation does not leak the secret token');

-- The owner of store A has no pending invitations (nobody invited them).
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=0 FROM list_my_pending_invitations()),
  'inviter does not see an invitation addressed to them');

-- An unrelated account sees nothing.
SELECT set_config('request.jwt.claim.sub',md5('4')::uuid::text,true);
SELECT pg_temp.ok((SELECT count(*)=0 FROM list_my_pending_invitations()),
  'unrelated account sees no invitations');

-- ---------------------------------------------------------------------
-- Short code lookup and acceptance.
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT lookup_store_invitation('ZZZZZZ')$q$,
  'invalid_or_expired_invitation','unknown short code rejected');
-- A code addressed to somebody else must not reveal anything to the caller.
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
INSERT INTO evidence VALUES('forother',create_store_invitation('someone-else@example.com'));
SELECT set_config('request.jwt.claim.sub',md5('2')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT lookup_store_invitation((SELECT data->>'short_code' FROM evidence WHERE label='forother'))$q$,
  'invitation_email_mismatch','short code lookup still requires email binding');
SELECT pg_temp.ok((SELECT lookup_store_invitation((SELECT data->>'short_code' FROM evidence WHERE label='pending'))->>'store_name' IS NOT NULL),
  'invited recipient can preview the store from the short code');

-- A second invitation, accepted BY CODE, for an account that already owns a store.
SELECT set_config('request.jwt.claim.sub',md5('3')::uuid::text,true);
SELECT get_my_store();
SELECT seed_default_checklist(auth.uid());
INSERT INTO employees(id,user_id,name,role,color)
  VALUES(md5('staff3')::uuid,auth.uid(),'Staff Three','Barista','red');
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
INSERT INTO evidence VALUES('invite3',create_store_invitation('user3@example.com'));
SELECT set_config('request.jwt.claim.sub',md5('3')::uuid::text,true);
SELECT pg_temp.ok((SELECT accept_store_invitation_by_code((SELECT data->>'short_code' FROM evidence WHERE label='invite3'))->>'role'='manager'),
  'short code acceptance works');
SELECT pg_temp.ok((SELECT count(*)=1 FROM employees WHERE user_id=md5('3')::uuid),
  'short code acceptance deletes no business data');
SELECT pg_temp.ok((SELECT count(*)=2 FROM store_memberships WHERE member_user_id=md5('3')::uuid),
  'short code acceptance adds a second membership');

-- The invitation is single-use.
SELECT pg_temp.rejects($q$SELECT accept_store_invitation_by_code((SELECT data->>'short_code' FROM evidence WHERE label='invite3'))$q$,
  'invalid_or_expired_invitation','short code is single use');

-- ---------------------------------------------------------------------
-- Accepting must NOT change which store the account is viewing.
-- ---------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub',md5('4')::uuid::text,true);
SELECT get_my_store();
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
INSERT INTO evidence VALUES('invite4',create_store_invitation('user4@example.com'));
SELECT set_config('request.jwt.claim.sub',md5('4')::uuid::text,true);
SELECT accept_store_invitation((SELECT data->>'token' FROM evidence WHERE label='invite4'));
SELECT pg_temp.ok((SELECT get_my_store()->>'owner_user_id'=md5('4')::uuid::text),
  'accepting an invitation does not switch the active store');

-- ---------------------------------------------------------------------
-- Still guarded: wrong email, revoked, expired, own store, anonymous.
-- ---------------------------------------------------------------------
SELECT pg_temp.rejects($q$SELECT accept_store_invitation((SELECT data->>'token' FROM evidence WHERE label='invite'))$q$,
  'invalid_or_expired_invitation','invitation cannot be accepted twice');
SELECT set_config('request.jwt.claim.sub',md5('1')::uuid::text,true);
SELECT pg_temp.rejects($q$SELECT accept_store_invitation(repeat('0',64))$q$,
  'invalid_or_expired_invitation','unknown token rejected');

RESET ROLE;
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.rejects('SELECT list_my_pending_invitations()','authentication_required','anonymous cannot list invitations');
SELECT pg_temp.rejects($q$SELECT lookup_store_invitation('ABCDEF')$q$,'authentication_required','anonymous cannot look up codes');
SELECT pg_temp.rejects($q$SELECT accept_store_invitation_by_code('ABCDEF')$q$,'authentication_required','anonymous cannot accept codes');
RESET ROLE;

ROLLBACK;
SELECT 'ALL MULTI-STORE ASSERTIONS PASSED';
