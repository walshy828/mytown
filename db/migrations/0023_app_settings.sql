-- Editor switches for the web app (admin → Settings). One row per town and key; the value is JSON.
CREATE TABLE IF NOT EXISTS app_settings (
  town_slug  text NOT NULL,
  key        text NOT NULL,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (town_slug, key)
);
