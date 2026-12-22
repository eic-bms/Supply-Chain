-- Retain single/all access and add explicit selected-division membership.
ALTER TABLE users ADD COLUMN divisions_json TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(divisions_json) AND json_type(divisions_json) = 'array');
UPDATE users SET divisions_json = json_array(division)
WHERE role = 'sales' AND all_divisions = 0;
