const fs = require('node:fs');
const path = require('node:path');
const { INSTANCE_FILE_NAME, parseInstanceSettings } = require('./instance-settings.cjs');

function readInstanceSettings(projectRoot) {
  let bytes;

  try {
    bytes = fs.readFileSync(path.join(projectRoot, INSTANCE_FILE_NAME));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    bytes = new Uint8Array();
  }

  return parseInstanceSettings(bytes, INSTANCE_FILE_NAME);
}

module.exports = { readInstanceSettings };
