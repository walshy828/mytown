-- A catalog of every file the town has posted (Document Center IDs, Archive Center items), listed from titles
-- alone, without downloading. Triage (rules, then a small model) decides what is worth reading later.

CREATE TABLE doc_catalog (
  town_slug     text NOT NULL REFERENCES towns(slug) ON DELETE CASCADE,
  source        text NOT NULL CHECK (source IN ('documentcenter', 'archive')),
  item_id       int  NOT NULL,                -- Document Center ID or Archive ADID
  url           text NOT NULL,
  slug_title    text,                         -- as in the URL, e.g. FY27-Select-Board-Goalspdf
  title         text NOT NULL,                -- readable, e.g. "FY27 Select Board Goals"
  file_ext      text,                         -- pdf, docx, jpg... when the slug shows it
  collection    text,                         -- Archive Center list name, e.g. "Select Board - Annual Town Reports"
  status        text NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'gone')),
  first_seen    timestamptz NOT NULL DEFAULT now(),
  last_checked  timestamptz NOT NULL DEFAULT now(),
  gone_since    timestamptz,
  -- triage
  doc_type      text,                         -- plan, report, study, budget, audit, policy, decision, warrant, minutes, agenda, packet, bid,
                                              -- legal_notice, map, form, flyer, log, tax_record, newsletter, image, other
  board         text,                         -- board or department the file belongs to, free text (slug when matched)
  year          int,
  keep          boolean,                      -- worth downloading and reading
  high_value    boolean,                      -- must-read (annual reports, plans, budgets...): read in full, keep every page image
  triage_by     text,                         -- rule:<name> | model:<model> | human
  triage_note   text,
  triaged_at    timestamptz,
  document_id   bigint REFERENCES documents(id) ON DELETE SET NULL,  -- once downloaded
  PRIMARY KEY (town_slug, source, item_id)
);

CREATE INDEX doc_catalog_type ON doc_catalog (town_slug, doc_type, keep);
CREATE INDEX doc_catalog_year ON doc_catalog (town_slug, year DESC);
CREATE INDEX doc_catalog_untriaged ON doc_catalog (town_slug) WHERE doc_type IS NULL AND status = 'live';
