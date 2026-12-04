'use strict';

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE data_processing_runs (
      run_id UUID PRIMARY KEY,
      service_run_id UUID UNIQUE,
      status VARCHAR(20) NOT NULL DEFAULT 'processing',
      source_filename VARCHAR(255) NOT NULL,
      source_size_bytes BIGINT NOT NULL,
      source_sha256 CHAR(64) NOT NULL,
      requested_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      requested_by_username VARCHAR(50),
      source_files INTEGER,
      source_rows BIGINT,
      clean_rows BIGINT,
      rejected_rows BIGINT,
      dropped_rows BIGINT,
      modified_rows BIGINT,
      validation_total INTEGER,
      validation_passed INTEGER,
      validation_failed INTEGER,
      summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      table_manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
      service_expires_at TIMESTAMPTZ,
      artifact_storage_key TEXT,
      failure_code VARCHAR(100),
      failure_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      processing_finished_at TIMESTAMPTZ,
      CONSTRAINT data_processing_runs_status_check
        CHECK (status IN (
          'processing',
          'needs_review',
          'approved',
          'importing',
          'completed',
          'failed',
          'expired'
        )),
      CONSTRAINT data_processing_runs_size_check
        CHECK (source_size_bytes >= 0),
      CONSTRAINT data_processing_runs_counts_check
        CHECK (
          (source_files IS NULL OR source_files >= 0) AND
          (source_rows IS NULL OR source_rows >= 0) AND
          (clean_rows IS NULL OR clean_rows >= 0) AND
          (rejected_rows IS NULL OR rejected_rows >= 0) AND
          (dropped_rows IS NULL OR dropped_rows >= 0) AND
          (modified_rows IS NULL OR modified_rows >= 0) AND
          (validation_total IS NULL OR validation_total >= 0) AND
          (validation_passed IS NULL OR validation_passed >= 0) AND
          (validation_failed IS NULL OR validation_failed >= 0)
        )
    );

    CREATE INDEX idx_data_processing_runs_created_at
      ON data_processing_runs (created_at DESC);

    CREATE INDEX idx_data_processing_runs_status_created_at
      ON data_processing_runs (status, created_at DESC);

    CREATE INDEX idx_data_processing_runs_requested_by
      ON data_processing_runs (requested_by_user_id, created_at DESC);

    COMMENT ON TABLE data_processing_runs IS
      'Metadata full-batch processing yang dijalankan melalui Data Processing FastAPI. Tidak menyimpan isi CSV hasil processing.';

    COMMENT ON COLUMN data_processing_runs.run_id IS
      'ID internal Main Back-End yang digunakan oleh frontend.';

    COMMENT ON COLUMN data_processing_runs.service_run_id IS
      'ID run yang dikembalikan oleh Data Processing FastAPI.';

    COMMENT ON COLUMN data_processing_runs.table_manifest IS
      'Metadata tabel dan kolom hasil processing dari FastAPI; bukan data CSV.';

    COMMENT ON COLUMN data_processing_runs.artifact_storage_key IS
      'Disediakan untuk penyimpanan artefak persisten pada tahap integrasi berikutnya.';
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE IF EXISTS data_processing_runs;
  `);
};
