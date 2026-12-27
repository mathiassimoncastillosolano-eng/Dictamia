CREATE TABLE cases (
  id uuid PRIMARY KEY,
  owner text NOT NULL,
  alias text NOT NULL,
  expediente text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cases_owner ON cases (owner);

CREATE TABLE reports (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES cases (id),
  owner text NOT NULL,
  template_id text NOT NULL,
  template_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('dictado', 'preguntas', 'borrador', 'revisado')),
  rev integer NOT NULL CHECK (rev >= 1),
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_owner ON reports (owner, updated_at DESC);

CREATE TABLE report_versions (
  report_id uuid NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  rev integer NOT NULL,
  status text NOT NULL,
  data jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_id, rev)
);

CREATE TABLE annexes (
  id uuid PRIMARY KEY,
  report_id uuid NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
  owner text NOT NULL,
  content_type text NOT NULL,
  size integer NOT NULL,
  sha256 text NOT NULL,
  bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX annexes_report ON annexes (report_id);
