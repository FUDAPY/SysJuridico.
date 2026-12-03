#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
require('dotenv').config();

const uri = process.env.STAGING_DATABASE_URL;
const productionUri = process.env.DATABASE_URL;
if (!uri) throw new Error('STAGING_DATABASE_URL no definida');
if (productionUri && uri === productionUri) throw new Error('El URI de staging coincide con DATABASE_URL; backup abortado');

const outputDir = path.resolve(process.env.STAGING_BACKUP_DIR || 'backups/staging');
fs.mkdirSync(outputDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const archive = path.join(outputDir, `sysjuridico-staging-${stamp}.gz`);

const result = spawnSync(process.env.MONGODUMP_PATH || 'mongodump', ['--uri', uri, '--gzip', '--archive', archive], {
  stdio: 'inherit',
  timeout: 60 * 60 * 1000,
});

if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`mongodump terminó con estado ${result.status}`);
console.log(`[Backup staging] Creado: ${archive}`);
