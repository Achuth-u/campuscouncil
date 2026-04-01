-- Allow staff coordinator to delete only Workshops/Seminar events.
-- Keep admin/chairman full delete access.
-- Run this in Supabase SQL Editor.

DROP POLICY IF EXISTS "Delete campus events admin only" ON public.campus_events;
DROP POLICY IF EXISTS "Delete campus events by role" ON public.campus_events;

CREATE POLICY "Delete campus events by role" ON public.campus_events
  FOR DELETE USING (
    COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') IN ('admin', 'chairman')
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = auth.uid() AND u.role IN ('admin', 'chairman')
    )
    OR (
      (
        COALESCE(auth.jwt() -> 'user_metadata' ->> 'role', '') = 'staff_coordinator'
        OR EXISTS (
          SELECT 1
          FROM public.users u
          WHERE u.id = auth.uid() AND u.role = 'staff_coordinator'
        )
      )
      AND category = 'Workshops/Seminar'
    )
  );
