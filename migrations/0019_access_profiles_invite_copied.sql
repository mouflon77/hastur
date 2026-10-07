-- Early access: optional trading-profile links for admin review.
ALTER TABLE access_requests ADD COLUMN pumpfun_url TEXT;
ALTER TABLE access_requests ADD COLUMN fomo_url TEXT;
ALTER TABLE access_requests ADD COLUMN pons_url TEXT;

-- Invite codes grey out after copy; stay grey when claimed.
ALTER TABLE invite_codes ADD COLUMN copied_at TEXT;
