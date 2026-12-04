'use strict';

exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE data_processing_runs
      DROP CONSTRAINT IF EXISTS data_processing_runs_status_check;

    ALTER TABLE data_processing_runs
      ADD CONSTRAINT data_processing_runs_status_check
      CHECK (status IN (
        'processing',
        'needs_review',
        'approved',
        'rejected',
        'importing',
        'completed',
        'failed',
        'expired'
      ));

    ALTER TABLE data_processing_runs
      ADD COLUMN review_decision VARCHAR(20),
      ADD COLUMN review_note TEXT,
      ADD COLUMN reviewed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN reviewed_by_username VARCHAR(50),
      ADD COLUMN reviewed_at TIMESTAMPTZ;

    UPDATE data_processing_runs
    SET
      review_decision = 'approved',
      review_note = 'Keputusan approved yang sudah ada sebelum audit review diperkenalkan.',
      reviewed_at = COALESCE(processing_finished_at, updated_at)
    WHERE status = 'approved';

    ALTER TABLE data_processing_runs
      ADD CONSTRAINT data_processing_runs_review_decision_check
      CHECK (review_decision IS NULL OR review_decision IN ('approved', 'rejected'));

    ALTER TABLE data_processing_runs
      ADD CONSTRAINT data_processing_runs_review_status_consistency_check
      CHECK (
        (status NOT IN ('approved', 'rejected') AND review_decision IS NULL)
        OR
        (status = 'approved' AND review_decision = 'approved' AND reviewed_at IS NOT NULL AND review_note IS NOT NULL)
        OR
        (status = 'rejected' AND review_decision = 'rejected' AND reviewed_at IS NOT NULL AND review_note IS NOT NULL)
        OR
        status IN ('importing', 'completed')
      );

    CREATE TABLE data_processing_run_events (
      event_id BIGSERIAL PRIMARY KEY,
      run_id UUID NOT NULL REFERENCES data_processing_runs(run_id) ON DELETE CASCADE,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_username VARCHAR(50),
      event_type VARCHAR(50) NOT NULL,
      from_status VARCHAR(20),
      to_status VARCHAR(20),
      note TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT data_processing_run_events_type_check
        CHECK (event_type IN (
          'processing_started',
          'artifacts_persisted',
          'ready_for_review',
          'processing_failed',
          'review_approved',
          'review_rejected'
        ))
    );

    CREATE INDEX idx_data_processing_runs_reviewed_at
      ON data_processing_runs (reviewed_at DESC);

    CREATE INDEX idx_data_processing_run_events_run_created
      ON data_processing_run_events (run_id, created_at ASC, event_id ASC);

    CREATE INDEX idx_data_processing_run_events_actor
      ON data_processing_run_events (actor_user_id, created_at DESC);

    COMMENT ON TABLE data_processing_run_events IS
      'Audit trail aktivitas processing dan keputusan review Data Processing.';

    COMMENT ON COLUMN data_processing_runs.artifact_storage_key IS
      'Prefix artefak persisten di Supabase Storage atau local development storage.';

    COMMENT ON COLUMN data_processing_runs.review_decision IS
      'Approval mencatat keputusan review, bukan import ke tabel operasional.';
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    UPDATE data_processing_runs
    SET
      status = 'needs_review',
      review_decision = NULL,
      review_note = NULL,
      reviewed_by_user_id = NULL,
      reviewed_by_username = NULL,
      reviewed_at = NULL
    WHERE status = 'rejected';

    DROP TABLE IF EXISTS data_processing_run_events;

    DROP INDEX IF EXISTS idx_data_processing_runs_reviewed_at;

    ALTER TABLE data_processing_runs
      DROP CONSTRAINT IF EXISTS data_processing_runs_review_status_consistency_check,
      DROP CONSTRAINT IF EXISTS data_processing_runs_review_decision_check,
      DROP COLUMN IF EXISTS review_decision,
      DROP COLUMN IF EXISTS review_note,
      DROP COLUMN IF EXISTS reviewed_by_user_id,
      DROP COLUMN IF EXISTS reviewed_by_username,
      DROP COLUMN IF EXISTS reviewed_at;

    ALTER TABLE data_processing_runs
      DROP CONSTRAINT IF EXISTS data_processing_runs_status_check;

    ALTER TABLE data_processing_runs
      ADD CONSTRAINT data_processing_runs_status_check
      CHECK (status IN (
        'processing',
        'needs_review',
        'approved',
        'importing',
        'completed',
        'failed',
        'expired'
      ));
  `);
};
