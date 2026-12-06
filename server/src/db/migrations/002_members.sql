-- Tandem schema v2: any number of members. Additive only, so a v1 image can still open the file.

ALTER TABLE members ADD COLUMN provider   TEXT;            -- 'google' | 'microsoft' | NULL (dev or legacy row not yet adopted)
ALTER TABLE members ADD COLUMN email      TEXT;            -- sign-in email, lower case; NULL as above
ALTER TABLE members ADD COLUMN color      INTEGER;         -- 1..12, index into the member palette
ALTER TABLE members ADD COLUMN role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));
ALTER TABLE members ADD COLUMN removed_at TEXT;            -- soft delete; NULL = active

-- Everyone who is already in the household can manage it.
UPDATE members SET role = 'admin';
-- Slot 1 stays the blue circle, slot 2 the orange square.
UPDATE members SET color = ((slot - 1) % 12) + 1;

-- One active member per sign-in identity.
CREATE UNIQUE INDEX members_identity ON members(provider, email) WHERE removed_at IS NULL AND email IS NOT NULL;

-- "Anyone" narrowed to some people: JSON array of member ids. '[]' means the whole household, now and in future.
ALTER TABLE tasks ADD COLUMN pool_json TEXT NOT NULL DEFAULT '[]';

-- v1 stored every member in every series. Keep the list only where it is a real rotation.
UPDATE series SET rotation_members_json = '[]' WHERE rotation = 'none';
