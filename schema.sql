-- D1 schema. Apply: npx wrangler d1 execute unibot --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,            -- Telegram user id
  first_name TEXT,
  chat_id INTEGER,                   -- where the bot writes (private chat = user id)
  ics_url TEXT,                      -- Moodle calendar export URL (deadlines)
  ics_synced_at INTEGER DEFAULT 0,
  semester_start TEXT,               -- YYYY-MM-DD
  semester_end TEXT,                 -- YYYY-MM-DD
  notify_daily INTEGER DEFAULT 1,    -- morning digest at 08:00
  notify_deadlines INTEGER DEFAULT 1,
  notify_attendance INTEGER DEFAULT 1,
  last_digest TEXT,
  moodle_token TEXT,                 -- mobile web-service token (grades sync)
  moodle_userid INTEGER,
  moodle_synced_at INTEGER DEFAULT 0,                  -- YYYY-MM-DD of last morning digest
  created_at INTEGER DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  moodle_id INTEGER,                 -- Moodle course id (grades sync)
  UNIQUE(user_id, name)
);

CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  weekday INTEGER NOT NULL,          -- 1=Mon .. 7=Sun
  start TEXT NOT NULL,               -- HH:MM
  end TEXT NOT NULL,
  kind TEXT DEFAULT 'lecture',       -- lecture | practice
  mode TEXT DEFAULT 'offline',       -- offline | online
  building TEXT DEFAULT 'main',      -- main | iec | korkem
  assembly_hall INTEGER DEFAULT 0,
  room TEXT,
  teams_link TEXT
);
CREATE INDEX IF NOT EXISTS slots_user ON slots(user_id, weekday);

CREATE TABLE IF NOT EXISTS attendance (
  user_id INTEGER NOT NULL,
  slot_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  date TEXT NOT NULL,                -- YYYY-MM-DD
  status TEXT NOT NULL,              -- present | absent
  PRIMARY KEY (user_id, slot_id, date)
);

CREATE TABLE IF NOT EXISTS prompts (  -- attendance questions already sent
  user_id INTEGER NOT NULL,
  slot_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  PRIMARY KEY (user_id, slot_id, date)
);

CREATE TABLE IF NOT EXISTS components (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  period TEXT NOT NULL,              -- mid | end | final
  name TEXT NOT NULL,
  weight REAL NOT NULL,              -- % inside its period
  score REAL,                        -- NULL = not graded yet
  max REAL DEFAULT 100,
  pos INTEGER DEFAULT 0,
  moodle_item INTEGER                -- Moodle grade item id; score auto-updates on sync
);

CREATE TABLE IF NOT EXISTS moodle_items (  -- raw grade items from Moodle, for mapping
  user_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,        -- our course id
  item_id INTEGER NOT NULL,
  name TEXT,
  score REAL,
  max REAL,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS comp_course ON components(course_id);

CREATE TABLE IF NOT EXISTS deadlines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  uid TEXT NOT NULL,                 -- ICS UID or 'manual-<ts>'
  title TEXT NOT NULL,
  course TEXT,
  due_at INTEGER NOT NULL,           -- unix seconds
  url TEXT,
  done INTEGER DEFAULT 0,
  source TEXT DEFAULT 'ics',
  notified TEXT DEFAULT '',          -- comma list of sent stages: 72,24,3
  UNIQUE(user_id, uid)
);
CREATE INDEX IF NOT EXISTS dl_due ON deadlines(due_at);
