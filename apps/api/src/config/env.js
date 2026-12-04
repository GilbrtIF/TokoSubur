// apps/api/src/config/env.js

require('dotenv').config();

const requiredVariables = ['DATABASE_URL', 'JWT_SECRET'];

const missingVariables = requiredVariables.filter(
  (variable) => !process.env[variable]
);

if (missingVariables.length > 0) {
  throw new Error(
    `Environment variables belum dikonfigurasi: ${missingVariables.join(', ')}`
  );
}

module.exports = {
  databaseUrl: process.env.DATABASE_URL,
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  mlServiceUrl: process.env.ML_SERVICE_URL
    ? process.env.ML_SERVICE_URL.replace(/\/+$/, '')
    : null,
  mlServiceTimeoutMs: Number(process.env.ML_SERVICE_TIMEOUT_MS) || 30000,
  // Kunci rahasia untuk panggilan service-to-service (ML service -> API ini)
  serviceApiKey: process.env.SERVICE_API_KEY || null,
  dataProcessingServiceUrl: process.env.DATA_PROCESSING_SERVICE_URL
    ? process.env.DATA_PROCESSING_SERVICE_URL.replace(/\/+$/, '')
    : null,
  dataProcessingServiceApiKey:
    process.env.DATA_PROCESSING_SERVICE_API_KEY || null,
  dataProcessingServiceTimeoutMs:
    Number(process.env.DATA_PROCESSING_TIMEOUT_MS) || 300000,
  dataProcessingUploadMaxBytes:
    Number(process.env.DATA_PROCESSING_UPLOAD_MAX_BYTES) || 52428800,
  supabaseUrl: process.env.SUPABASE_URL
    ? process.env.SUPABASE_URL.replace(/\/+$/, '')
    : null,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || null,
  dataProcessingStorageBucket:
    process.env.DATA_PROCESSING_STORAGE_BUCKET || 'data-processing-artifacts',
  dataProcessingArtifactDir:
    process.env.DATA_PROCESSING_ARTIFACT_DIR || '.data-processing-artifacts',
  dataProcessingArtifactMaxBytes:
    Number(process.env.DATA_PROCESSING_ARTIFACT_MAX_BYTES) || 314572800,
};
