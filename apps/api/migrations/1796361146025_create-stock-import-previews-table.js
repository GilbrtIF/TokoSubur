
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE stock_import_previews (
      preview_id UUID PRIMARY KEY,

      requested_by_user_id INTEGER NOT NULL,
      requested_by_username VARCHAR(50) NOT NULL,

      nama_berkas VARCHAR(200) NOT NULL,
      preview_data JSONB NOT NULL,

      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,

      CONSTRAINT fk_stock_import_previews_user
        FOREIGN KEY (requested_by_user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

      CONSTRAINT chk_stock_import_previews_data
        CHECK (jsonb_typeof(preview_data) = 'object'),

      CONSTRAINT chk_stock_import_previews_expiration
        CHECK (expires_at > created_at),

      CONSTRAINT chk_stock_import_previews_consumed
        CHECK (
          consumed_at IS NULL OR consumed_at >= created_at
        )
    );

    CREATE INDEX idx_stock_import_previews_owner_expires
      ON stock_import_previews (
        requested_by_user_id,
        expires_at
      );

    CREATE INDEX idx_stock_import_previews_unconsumed
      ON stock_import_previews (expires_at)
      WHERE consumed_at IS NULL;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP TABLE IF EXISTS stock_import_previews;
  `);
};
