-- Role-aware checklist sections and auto-assignment.
--
-- Sections can now declare the staff role they belong to ("Server",
-- "Bartender", ...). `auto_assign_checklist` prefers staff whose role
-- matches the section's role and only falls back to the previous
-- time-window-only pool when no matching role is on shift that day.
--
-- The role column is nullable: a NULL role keeps the old behaviour.

ALTER TABLE public.checklist_sections
  ADD COLUMN IF NOT EXISTS role text;

COMMENT ON COLUMN public.checklist_sections.role IS
  'Staff role this section belongs to. NULL means any role is eligible.';

-- Role vocabulary is free text in the wild ("Runer", "Buser",
-- "Bartender/Server"), so matching is case-insensitive and treats a
-- compound role like "Bartender/Server" as matching either part.
CREATE OR REPLACE FUNCTION public.checklist_role_matches(p_section_role text, p_staff_role text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT
    p_section_role IS NOT NULL
    AND btrim(p_section_role) <> ''
    AND btrim(p_staff_role) IS NOT NULL
    AND btrim(p_staff_role) <> ''
    AND (
      lower(btrim(p_staff_role)) = lower(btrim(p_section_role))
      OR lower(btrim(p_staff_role)) LIKE '%' || lower(btrim(p_section_role)) || '%'
      OR lower(btrim(p_section_role)) LIKE '%' || lower(btrim(p_staff_role)) || '%'
      OR EXISTS (
        SELECT 1 FROM unnest(string_to_array(lower(p_section_role), '/')) s_part
        WHERE s_part <> ''
          AND EXISTS (
            SELECT 1 FROM unnest(string_to_array(lower(p_staff_role), '/')) t_part
            WHERE t_part <> '' AND (t_part = s_part OR t_part LIKE '%' || s_part || '%')
          )
      )
    );
$$;

COMMENT ON FUNCTION public.checklist_role_matches(text, text) IS
  'Case-insensitive role comparison that understands compound roles such as "Bartender/Server".';

-- The auto-assignment routine, rewritten to be role aware.
--
-- Selection of eligible staff is unchanged: Opening looks at staff who
-- start before 14:00, Closing at staff who finish at or after 17:00, and
-- only published shifts count. The tenant scoping, authentication guard,
-- advisory lock, force semantics and completion-proof retention are all
-- carried over unchanged.
--
-- What changed is the pairing step. Sections are handled one role group at
-- a time. For each group the eligible staff whose role matches are shuffled
-- and handed out round-robin, so a "Server" section goes to a Server. When a
-- role group has no matching staff on shift that day, those sections fall
-- back to the remaining pool using the previous shuffle-and-round-robin
-- behaviour, so a section is never left unassigned just because the role
-- was not found.
CREATE OR REPLACE FUNCTION public.auto_assign_checklist(p_category text, p_date date, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  owner_id uuid:=public.current_store_owner();
  staff uuid[];
  sections uuid[];
  n int;
  k int;
  j int;
  tmp uuid;
  grp_sections uuid[];
  grp_staff uuid[];
  used uuid[];
  pool uuid[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  IF owner_id IS NULL THEN RAISE EXCEPTION 'no_store'; END IF;
  IF p_category IS NULL OR p_category NOT IN ('Opening','Closing') OR p_date IS NULL THEN
    RAISE EXCEPTION 'invalid_assignment_parameters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(owner_id::text||p_date::text,0));

  -- Refresh is deliberately stable; only an explicit force changes a persisted set.
  IF p_force IS NOT TRUE AND EXISTS(
    SELECT 1 FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ) THEN
    RETURN jsonb_build_object('assignments',(
      SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM checklist_assignments a
      JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
      WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    ));
  END IF;

  SELECT array_agg(id ORDER BY id) INTO staff FROM (
    SELECT DISTINCT e.id FROM employees e JOIN shifts s
      ON s.employee_id=e.id AND s.user_id=e.user_id
    WHERE e.user_id=owner_id AND s.status='published'
      AND s.week=to_char((p_date::date - (extract(dow FROM p_date)::int))::timestamp,'YYYY-MM-DD')
      AND s.day_index=extract(dow FROM p_date)::int
      AND CASE WHEN p_category='Opening' THEN s.start_time::time < time '14:00'
        ELSE s.end_time::time >= time '17:00' END
  ) eligible;
  n:=COALESCE(cardinality(staff),0);

  -- Retain assignments for sections that already have completion proof.
  DELETE FROM checklist_assignments a
  USING checklist_sections s
  WHERE a.section_id=s.id AND s.user_id=s.user_id
    AND a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
    AND NOT EXISTS(
      SELECT 1 FROM checklist_logs l
      JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
      WHERE i.section_id=a.section_id AND i.user_id=l.user_id AND l.completed_date=p_date
    );

  IF n>0 THEN
    WITH parents AS (
      SELECT s.*,
        (EXISTS(SELECT 1 FROM checklist_sections c WHERE c.parent_section_id=s.id AND c.user_id=s.user_id)
          AND NOT EXISTS(
            SELECT 1 FROM checklist_logs l
            JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
            WHERE i.section_id=s.id AND i.user_id=l.user_id AND l.completed_date=p_date
          )
          AND NOT EXISTS(
            SELECT 1 FROM checklist_assignments a
            WHERE a.user_id=s.user_id AND a.section_id=s.id AND a.assigned_date=p_date
          )
          AND (
            (s.split_at_staff IS NOT NULL AND n>=s.split_at_staff)
            OR EXISTS(
              SELECT 1 FROM checklist_sections c
              JOIN checklist_items i ON i.section_id=c.id AND i.user_id=c.user_id
              JOIN checklist_logs l ON l.item_id=i.id AND l.user_id=l.user_id
              WHERE c.parent_section_id=s.id AND c.user_id=s.user_id AND l.completed_date=p_date
            )
            OR EXISTS(
              SELECT 1 FROM checklist_sections c
              JOIN checklist_assignments a ON a.section_id=c.id AND a.user_id=c.user_id
              WHERE c.parent_section_id=s.id AND c.user_id=s.user_id AND a.assigned_date=p_date
            )
          )
        ) AS split
      FROM checklist_sections s
      WHERE s.user_id=owner_id AND s.category=p_category AND s.parent_section_id IS NULL
    ), active AS (
      SELECT id FROM parents WHERE NOT COALESCE(split,false)
      UNION ALL
      SELECT c.id FROM checklist_sections c
      JOIN parents p ON c.parent_section_id=p.id AND c.user_id=p.user_id
      WHERE p.split
    ) SELECT array_agg(id ORDER BY id) INTO sections FROM active a
      WHERE NOT EXISTS(
        SELECT 1 FROM checklist_logs l
        JOIN checklist_items i ON i.id=l.item_id AND i.user_id=l.user_id
        WHERE i.section_id=a.id AND l.completed_date=p_date
      );

    IF COALESCE(cardinality(sections),0)>0 THEN
      used:='{}'::uuid[];

      -- Pass 1: role-aware pairing. Sections are handled one role group at a
      -- time so every staff member is matched against the role they actually
      -- hold, instead of a single global shuffle.
      FOR grp_sections IN (
        SELECT array_agg(s.id ORDER BY s.id)
        FROM checklist_sections s
        WHERE s.id = ANY(sections)
        GROUP BY COALESCE(NULLIF(btrim(s.role),''), '')
        ORDER BY COALESCE(NULLIF(btrim(s.role),''), '')
      ) LOOP
        CONTINUE WHEN grp_sections IS NULL;

        SELECT array_agg(matched.id ORDER BY matched.id) INTO grp_staff FROM (
          SELECT DISTINCT e.id, e.role FROM employees e JOIN shifts sh
            ON sh.employee_id=e.id AND sh.user_id=e.user_id
          WHERE e.user_id=owner_id AND sh.status='published'
            AND sh.week=to_char((p_date::date - (extract(dow FROM p_date)::int))::timestamp,'YYYY-MM-DD')
            AND sh.day_index=extract(dow FROM p_date)::int
            AND CASE WHEN p_category='Opening' THEN sh.start_time::time < time '14:00'
              ELSE sh.end_time::time >= time '17:00' END
            AND NOT (e.id = ANY(used))
            AND public.checklist_role_matches(
              (SELECT s2.role FROM checklist_sections s2 WHERE s2.id=grp_sections[1]),
              e.role
            )
        ) matched;

        IF grp_staff IS NULL THEN CONTINUE; END IF;

        -- Shuffle the matching staff so repeated runs spread the work.
        IF cardinality(grp_staff)>1 THEN FOR k IN REVERSE cardinality(grp_staff)..2 LOOP
          j:=floor(random()*k)::int+1; tmp:=grp_staff[k]; grp_staff[k]:=grp_staff[j]; grp_staff[j]:=tmp;
        END LOOP; END IF;

        FOR k IN 1..cardinality(grp_sections) LOOP
          INSERT INTO checklist_assignments(user_id,section_id,assigned_date,employee_id)
            VALUES(owner_id,grp_sections[k],p_date,grp_staff[((k-1)%cardinality(grp_staff))+1])
            ON CONFLICT(section_id,assigned_date) DO NOTHING;
          used:=used || grp_staff[((k-1)%cardinality(grp_staff))+1];
        END LOOP;
      END LOOP;

      -- Pass 2: sections still without a person (no matching role on shift,
      -- or a role-less section) fall back to the leftover pool using the
      -- previous shuffle-and-round-robin behaviour.
      SELECT array_agg(fallback.id ORDER BY fallback.id) INTO grp_sections FROM (
        SELECT s.id FROM checklist_sections s
        WHERE s.id = ANY(sections)
          AND NOT EXISTS (
            SELECT 1 FROM checklist_assignments a
            WHERE a.user_id=owner_id AND a.section_id=s.id AND a.assigned_date=p_date
          )
      ) fallback;

      IF grp_sections IS NOT NULL THEN
        SELECT array_agg(u.id ORDER BY u.id) INTO pool FROM (
          SELECT unnest(staff) AS id
        ) u WHERE NOT (u.id = ANY(used));

        IF pool IS NOT NULL THEN
          IF cardinality(pool)>1 THEN FOR k IN REVERSE cardinality(pool)..2 LOOP
            j:=floor(random()*k)::int+1; tmp:=pool[k]; pool[k]:=pool[j]; pool[j]:=tmp;
          END LOOP; END IF;

          FOR k IN 1..cardinality(grp_sections) LOOP
            INSERT INTO checklist_assignments(user_id,section_id,assigned_date,employee_id)
              VALUES(owner_id,grp_sections[k],p_date,pool[((k-1)%cardinality(pool))+1])
              ON CONFLICT(section_id,assigned_date) DO NOTHING;
          END LOOP;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('assignments',(
    SELECT COALESCE(jsonb_agg(to_jsonb(a)),'[]'::jsonb) FROM checklist_assignments a
    JOIN checklist_sections s ON s.id=a.section_id AND s.user_id=a.user_id
    WHERE a.user_id=owner_id AND a.assigned_date=p_date AND s.category=p_category
  ));
END;
$function$;

COMMENT ON FUNCTION public.auto_assign_checklist(text,date,boolean) IS
  'Assigns checklist sections to on-shift staff, preferring staff whose role matches the section role.';

GRANT EXECUTE ON FUNCTION public.auto_assign_checklist(text,date,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checklist_role_matches(text,text) TO authenticated;
