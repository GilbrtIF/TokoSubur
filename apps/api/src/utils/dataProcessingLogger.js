const write = (level, message, metadata = null) => {
  const timestamp = new Date().toISOString();
  const details = metadata ? ` ${JSON.stringify(metadata)}` : '';
  process.stderr.write(`[${timestamp}] [${level}] ${message}${details}\n`);
};

module.exports = {
  info: (message, metadata) => write('INFO', message, metadata),
  warn: (message, metadata) => write('WARN', message, metadata),
  error: (message, metadata) => write('ERROR', message, metadata),
};
