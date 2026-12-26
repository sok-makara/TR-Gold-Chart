// Downloads and imports all history, one year at a time.
// Usage: npm run history            (from 2005)
//        npm run history -- 2020    (from 2020)
// If it stops, run it again: finished files are not downloaded twice.
require('dotenv/config');
const { execFileSync } = require('child_process');
const { existsSync } = require('fs');
const { join } = require('path');
const { PrismaClient } = require('@prisma/client');
const { importCsv } = require('./import-csv');

const root = join(__dirname, '..');
const cli = join(root, 'node_modules', 'dukascopy-node', 'dist', 'cli', 'index.js');
const now = new Date().getUTCFullYear();
const first = Number(process.argv[2]) || 2005;

async function main() {
  const db = new PrismaClient();
  const failed = [];
  for (const symbol of ['XAUUSD', 'XAGUSD']) {
    for (const [interval, code] of [['1d', 'd1'], ['1h', 'h1'], ['1m', 'm1']]) {
      for (let year = now; year >= first; year--) {
        const name = `${symbol}-${code}-${year}`;
        const file = join(root, 'download', `${name}.csv`);
        try {
          if (year === now || !existsSync(file)) {
            const to = year === now ? 'now' : `${year + 1}-01-01`;
            execFileSync(
              process.execPath,
              [cli, '-i', symbol.toLowerCase(), '-from', `${year}-01-01`, '-to', to,
                '-t', code, '-f', 'csv', '-fn', name, '-dir', 'download', '-r', '3'],
              { cwd: root, stdio: 'inherit' },
            );
          }
          console.log(`${name}: imported ${await importCsv(db, file, symbol, interval)} candles`);
        } catch (e) {
          failed.push(name);
          console.error(`${name}: ${e.message}`);
        }
      }
    }
  }
  await db.$disconnect();
  console.log(failed.length ? `Failed: ${failed.join(', ')}. Run the command again.` : 'All done.');
}

main();
