const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const multer = require('multer');
const { ClientError } = require('../exceptions');
const { dataProcessingUploadMaxBytes } = require('../config/env');

const uploadDirectory = path.join(
  process.env.DATA_PROCESSING_UPLOAD_DIR || os.tmpdir(),
  'tokosubur-data-processing-uploads'
);

fs.mkdirSync(uploadDirectory, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDirectory),
  filename: (_req, _file, callback) =>
    callback(null, `${crypto.randomUUID()}.zip`),
});

const fileFilter = (_req, file, callback) => {
  const normalizedName = String(file.originalname || '').replace(/\\/g, '/');
  const extension = path.extname(normalizedName).toLowerCase();

  if (extension !== '.zip') {
    return callback(
      new ClientError('Arsip Data Processing harus menggunakan format .zip', 415)
    );
  }

  return callback(null, true);
};

const upload = multer({
  storage,
  limits: {
    fileSize: dataProcessingUploadMaxBytes,
    files: 1,
  },
  fileFilter,
});

const uploadDataProcessingArchive = (req, res, next) => {
  upload.single('file')(req, res, (error) => {
    if (!error) {
      if (!req.file) {
        return next(new ClientError('Berkas ZIP wajib diunggah', 400));
      }
      return next();
    }

    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        const maxMb = Math.floor(dataProcessingUploadMaxBytes / (1024 * 1024));
        return next(
          new ClientError(`Ukuran arsip maksimal ${maxMb} MB`, 413)
        );
      }
      return next(
        new ClientError(`Gagal menerima arsip: ${error.message}`, 400)
      );
    }

    return next(error);
  });
};

module.exports = {
  uploadDataProcessingArchive,
};
