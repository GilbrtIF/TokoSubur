// apps/api/src/config/db.js

const fs = require('node:fs');
const path = require('node:path');

const { Pool, types } = require('pg');
const { databaseUrl } = require('./env');

// PostgreSQL DATE (OID 1082) tetap dikembalikan sebagai YYYY-MM-DD.
// Mencegah tanggal mundur satu hari akibat konversi timezone WIB.
types.setTypeParser(1082, (value) => value);

// SSL configuration
const sslEnabled = process.env.DB_SSL === 'true';
const sslCaPath = process.env.DB_SSL_CA_PATH;

let sslConfig;

if (sslEnabled) {
  if (!sslCaPath) {
    throw new Error(
      'DB_SSL_CA_PATH wajib diisi ketika DB_SSL=true.'
    );
  }

  const resolvedCaPath = path.isAbsolute(sslCaPath)
    ? sslCaPath
    : path.resolve(__dirname, '../../', sslCaPath);

  if (!fs.existsSync(resolvedCaPath)) {
    throw new Error(
      `PostgreSQL CA certificate tidak ditemukan: ${resolvedCaPath}`
    );
  }

  sslConfig = {
    ca: fs.readFileSync(resolvedCaPath, 'utf8'),
    rejectUnauthorized: true,
  };
}

// Pool configuration
const configuredPoolMax = Number.parseInt(
  process.env.DB_POOL_MAX || '3',
  10
);

const pool = new Pool({
  connectionString: databaseUrl,

  max: Number.isInteger(configuredPoolMax) && configuredPoolMax > 0
    ? configuredPoolMax
    : 3,

  connectionTimeoutMillis: 10000,

  // Pertahankan idle timeout default node-postgres.
  idleTimeoutMillis: 10000,

  // TCP keep-alive untuk membantu mendeteksi koneksi yang terputus.
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,

  ...(sslConfig ? { ssl: sslConfig } : {}),
});

// Menangani error pada koneksi idle di dalam pool.
pool.on('error', (error) => {
  console.error(
    'Unexpected PostgreSQL pool error:',
    error.message
  );
});

module.exports = pool;