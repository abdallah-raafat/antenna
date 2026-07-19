ALTER TABLE users
  ADD COLUMN IF NOT EXISTS occupation text;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_occupation_check;

ALTER TABLE users
  ADD CONSTRAINT users_occupation_check CHECK (
    occupation IS NULL OR occupation IN (
      'student',
      'engineer',
      'educator',
      'researcher',
      'developer',
      'designer',
      'professional',
      'hobbyist',
      'other'
    )
  );
