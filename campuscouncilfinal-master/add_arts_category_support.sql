-- Remove Arts and Cultural categories from existing campus_events tables.
-- Run this in Supabase SQL Editor.
-- NOTE: This removes existing Arts/Cultural events and cascades related registrations/results/certificates.

DELETE FROM campus_events
WHERE category IN ('Arts', 'Cultural');

ALTER TABLE campus_events
  DROP CONSTRAINT IF EXISTS campus_events_category_check;

ALTER TABLE campus_events
  ADD CONSTRAINT campus_events_category_check
  CHECK (category IN ('Workshops/Seminar', 'Technical', 'Fest/College Day', 'Sports'));
