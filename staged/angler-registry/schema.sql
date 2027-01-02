-- Private D1 database only. Never put a copy in site/ or in a static build.
-- Subject IDs come from the authentication service. No addresses or precise pins.
CREATE TABLE members (
  subject TEXT PRIMARY KEY NOT NULL,
  alias TEXT UNIQUE COLLATE NOCASE NOT NULL CHECK(length(alias) BETWEEN 3 AND 24),
  notify INTEGER NOT NULL DEFAULT 0 CHECK(notify IN (0,1)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
) STRICT;

CREATE TABLE plans (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL UNIQUE REFERENCES members(subject) ON DELETE CASCADE,
  area TEXT NOT NULL CHECK(area IN ('sound','green','washington','chelan','coast','columbia')),
  role TEXT NOT NULL CHECK(role IN ('owner','guest','bank')),
  day TEXT NOT NULL CHECK(length(day)=10)
) STRICT;
CREATE INDEX plan_lookup ON plans(area,role,day,id);
CREATE INDEX day_expiry ON plans(day);

CREATE TABLE introductions (
  id TEXT PRIMARY KEY NOT NULL,
  plan TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  guest TEXT NOT NULL REFERENCES members(subject) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted')),
  familiarity TEXT CHECK(familiarity IN ('new','familiar')),
  gear TEXT CHECK(gear IN ('bringing','need')),
  owner_grant TEXT, guest_grant TEXT,
  UNIQUE(plan,guest),
  CHECK(status='accepted' OR (owner_grant IS NULL AND guest_grant IS NULL))
) STRICT;
CREATE UNIQUE INDEX one_accept ON introductions(plan) WHERE status='accepted';
CREATE INDEX my_requests ON introductions(guest,plan);

-- Block edges survive registry-only deletion to prevent immediate re-registration
-- bypass. Account-erasure policy for this separate safety record is a launch gate.
CREATE TABLE blocks (
  blocker TEXT NOT NULL, blocked TEXT NOT NULL,
  PRIMARY KEY(blocker,blocked), CHECK(blocker<>blocked)
) STRICT;

CREATE TABLE notices (
  id TEXT NOT NULL PRIMARY KEY,
  intro TEXT NOT NULL REFERENCES introductions(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL REFERENCES members(subject) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('request','accepted','contact')),
  created INTEGER NOT NULL,
  UNIQUE(intro,recipient,kind)
) STRICT;
CREATE INDEX recipient_queue ON notices(recipient);
CREATE INDEX notice_expiry ON notices(created);

CREATE TRIGGER stop_notices AFTER UPDATE OF notify ON members WHEN NEW.notify=0 BEGIN
  DELETE FROM notices WHERE recipient=NEW.subject;
END;
CREATE TRIGGER suspend_member AFTER UPDATE OF enabled ON members WHEN NEW.enabled=0 BEGIN
  DELETE FROM plans WHERE owner=NEW.subject;
  DELETE FROM introductions WHERE guest=NEW.subject;
  DELETE FROM notices WHERE recipient=NEW.subject;
END;
CREATE TRIGGER block_pair AFTER INSERT ON blocks BEGIN
  DELETE FROM introductions
    WHERE (guest=NEW.blocked AND plan IN (SELECT id FROM plans WHERE owner=NEW.blocker))
       OR (guest=NEW.blocker AND plan IN (SELECT id FROM plans WHERE owner=NEW.blocked));
END;
CREATE TRIGGER accept_once AFTER UPDATE OF status ON introductions WHEN NEW.status='accepted' BEGIN
  DELETE FROM introductions WHERE plan=NEW.plan AND id<>NEW.id;
  DELETE FROM notices WHERE intro=NEW.id;
END;
CREATE TRIGGER cancel_grants AFTER UPDATE OF owner_grant,guest_grant ON introductions
WHEN NEW.owner_grant IS NULL OR NEW.guest_grant IS NULL BEGIN
  DELETE FROM notices WHERE intro=NEW.id AND kind='contact';
END;

CREATE VIEW current_intros AS
  SELECT i.id,i.plan,i.guest,p.owner,p.area,p.role,p.day,i.status,i.familiarity,i.gear,i.owner_grant,i.guest_grant,
         g.alias AS guest_alias,h.alias AS owner_alias
  FROM introductions i JOIN plans p ON i.plan=p.id
  JOIN members g ON g.subject=i.guest AND g.enabled=1
  JOIN members h ON h.subject=p.owner AND h.enabled=1
  WHERE g.subject<>h.subject AND NOT EXISTS (
    SELECT 1 FROM blocks b WHERE (b.blocker=p.owner AND b.blocked=i.guest)
       OR (b.blocker=i.guest AND b.blocked=p.owner));

-- Replacement always gets a fresh ID. It invalidates old replies and both grants.
CREATE TRIGGER replace_plan AFTER UPDATE OF id ON plans WHEN OLD.id<>NEW.id BEGIN
  DELETE FROM introductions WHERE plan=OLD.id;
END;

-- Leaving an accepted outing never silently makes a seat available again.
CREATE TRIGGER end_matched_plan AFTER DELETE ON introductions WHEN OLD.status='accepted' BEGIN
  DELETE FROM plans WHERE id=OLD.plan;
END;

-- Global attempt caps only. No user data in this counter.
CREATE TABLE daily_budget (lane TEXT PRIMARY KEY NOT NULL CHECK(lane IN ('action','mail')), utc_day INTEGER NOT NULL CHECK(utc_day>=0), used INTEGER NOT NULL CHECK(used>0)) STRICT;
