const db = require('../config/db');
const logger = require('../utils/dataProcessingLogger');

const create = async ({
  runId,
  sourceFilename,
  sourceSizeBytes,
  sourceSha256,
  requestedByUserId,
  requestedByUsername,
}) => {
  const { rows } = await db.query(
    `
      INSERT INTO data_processing_runs (
        run_id,
        status,
        source_filename,
        source_size_bytes,
        source_sha256,
        requested_by_user_id,
        requested_by_username
      )
      VALUES ($1, 'processing', $2, $3, $4, $5, $6)
      RETURNING *
    `,
    [
      runId,
      sourceFilename,
      sourceSizeBytes,
      sourceSha256,
      requestedByUserId,
      requestedByUsername,
    ]
  );

  return rows[0];
};

const markCompletedFromService = async ({
  runId,
  serviceRunId,
  status,
  sourceFiles,
  sourceRows,
  cleanRows,
  rejectedRows,
  droppedRows,
  modifiedRows,
  validationTotal,
  validationPassed,
  validationFailed,
  summary,
  tableManifest,
  serviceExpiresAt,
  artifactStorageKey,
}) => {
  const { rows } = await db.query(
    `
      UPDATE data_processing_runs
      SET
        service_run_id = $2,
        status = $3,
        source_files = $4,
        source_rows = $5,
        clean_rows = $6,
        rejected_rows = $7,
        dropped_rows = $8,
        modified_rows = $9,
        validation_total = $10,
        validation_passed = $11,
        validation_failed = $12,
        summary = $13::jsonb,
        table_manifest = $14::jsonb,
        service_expires_at = $15,
        artifact_storage_key = $16,
        processing_finished_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP,
        failure_code = NULL,
        failure_message = NULL
      WHERE run_id = $1
      RETURNING *
    `,
    [
      runId,
      serviceRunId,
      status,
      sourceFiles,
      sourceRows,
      cleanRows,
      rejectedRows,
      droppedRows,
      modifiedRows,
      validationTotal,
      validationPassed,
      validationFailed,
      JSON.stringify(summary),
      JSON.stringify(tableManifest),
      serviceExpiresAt,
      artifactStorageKey,
    ]
  );

  return rows[0] || null;
};

const markFailed = async ({ runId, failureCode, failureMessage }) => {
  const { rows } = await db.query(
    `
      UPDATE data_processing_runs
      SET
        status = 'failed',
        failure_code = $2,
        failure_message = $3,
        artifact_storage_key = NULL,
        processing_finished_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE run_id = $1
      RETURNING *
    `,
    [runId, failureCode, failureMessage]
  );

  return rows[0] || null;
};

const findById = async (runId) => {
  const { rows } = await db.query(
    'SELECT * FROM data_processing_runs WHERE run_id = $1',
    [runId]
  );
  return rows[0] || null;
};

const list = async ({ status, limit, offset }) => {
  await db.query(
    `
      UPDATE data_processing_runs
      SET status = 'expired', updated_at = CURRENT_TIMESTAMP
      WHERE status IN ('processing', 'needs_review')
        AND artifact_storage_key IS NULL
        AND service_expires_at IS NOT NULL
        AND service_expires_at <= CURRENT_TIMESTAMP
    `
  );

  const [itemsResult, countResult] = await Promise.all([
    db.query(
      `
        SELECT *
        FROM data_processing_runs
        WHERE ($1::VARCHAR IS NULL OR status = $1)
        ORDER BY created_at DESC, run_id DESC
        LIMIT $2 OFFSET $3
      `,
      [status, limit, offset]
    ),
    db.query(
      `
        SELECT COUNT(*)::BIGINT AS total
        FROM data_processing_runs
        WHERE ($1::VARCHAR IS NULL OR status = $1)
      `,
      [status]
    ),
  ]);

  return {
    rows: itemsResult.rows,
    total: Number(countResult.rows[0].total),
  };
};

const markExpiredIfNeeded = async (runId) => {
  await db.query(
    `
      UPDATE data_processing_runs
      SET status = 'expired', updated_at = CURRENT_TIMESTAMP
      WHERE run_id = $1
        AND status IN ('processing', 'needs_review')
        AND artifact_storage_key IS NULL
        AND service_expires_at IS NOT NULL
        AND service_expires_at <= CURRENT_TIMESTAMP
    `,
    [runId]
  );
};

const recordEvent = async ({
  runId,
  actorUserId,
  actorUsername,
  eventType,
  fromStatus,
  toStatus,
  note,
  metadata = {},
}) => {
  const { rows } = await db.query(
    `
      INSERT INTO data_processing_run_events (
        run_id,
        actor_user_id,
        actor_username,
        event_type,
        from_status,
        to_status,
        note,
        metadata
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
      RETURNING *
    `,
    [
      runId,
      actorUserId || null,
      actorUsername || null,
      eventType,
      fromStatus || null,
      toStatus || null,
      note || null,
      JSON.stringify(metadata),
    ]
  );

  return rows[0];
};

const listEvents = async (runId) => {
  const { rows } = await db.query(
    `
      SELECT
        event_id,
        run_id,
        actor_user_id,
        actor_username,
        event_type,
        from_status,
        to_status,
        note,
        metadata,
        created_at
      FROM data_processing_run_events
      WHERE run_id = $1
      ORDER BY created_at ASC, event_id ASC
      LIMIT 200
    `,
    [runId]
  );

  return rows;
};

const applyReview = async ({
  runId,
  decision,
  note,
  reviewerUserId,
  reviewerUsername,
}) => {
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query(
      `SELECT * FROM data_processing_runs WHERE run_id = $1 FOR UPDATE`,
      [runId]
    );
    const current = currentResult.rows[0];

    if (!current) {
      await client.query('ROLLBACK');
      return { notFound: true };
    }

    if (current.status !== 'needs_review') {
      await client.query('ROLLBACK');
      return { conflict: true, current };
    }

    if (!current.artifact_storage_key) {
      await client.query('ROLLBACK');
      return { artifactsMissing: true, current };
    }

    const nextStatus = decision;
    const updateResult = await client.query(
      `
        UPDATE data_processing_runs
        SET
          status = $2,
          review_decision = $2,
          review_note = $3,
          reviewed_by_user_id = $4,
          reviewed_by_username = $5,
          reviewed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE run_id = $1
        RETURNING *
      `,
      [runId, nextStatus, note, reviewerUserId || null, reviewerUsername || null]
    );

    await client.query(
      `
        INSERT INTO data_processing_run_events (
          run_id,
          actor_user_id,
          actor_username,
          event_type,
          from_status,
          to_status,
          note,
          metadata
        )
        VALUES ($1, $2, $3, $4, 'needs_review', $5, $6, $7::jsonb)
      `,
      [
        runId,
        reviewerUserId || null,
        reviewerUsername || null,
        decision === 'approved' ? 'review_approved' : 'review_rejected',
        decision,
        note,
        JSON.stringify({ rejectedRows: Number(current.rejected_rows || 0) }),
      ]
    );

    await client.query('COMMIT');
    return { row: updateResult.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError) => {
      logger.error('Gagal melakukan rollback pada transaksi review', {
        runId,
        message: rollbackError.message,
      });
    });
    throw error;
  } finally {
    client.release();
  }
};

module.exports = {
  create,
  markCompletedFromService,
  markFailed,
  findById,
  list,
  markExpiredIfNeeded,
  recordEvent,
  listEvents,
  applyReview,
};
