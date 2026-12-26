// Usage: npm run import -- <file.csv> <XAUUSD|XAGUSD> <1m|1h|1d>
// CSV header: time,open,high,low,close   (time = ISO date in UTC, or unix seconds / milliseconds)
require('dotenv/config');
const { readFileSync } = require('fs');
const { PrismaClient } = require('@prisma/client');

async function importCsv(db, file, symbol, interval) {
  if (!file || !['XAUUSD', 'XAGUSD'].includes(symbol) || !['1m', '1h', '1d'].includes(interval)) {
    throw new Error('Usage: npm run import -- <file.csv> <XAUUSD|XAGUSD> <1m|1h|1d>');
  }
  const [header, ...lines] = readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const cols = header.toLowerCase().split(',').map((c) => c.trim());
  const at = (name) => {
    const i = cols.findIndex((c) => c === name || (name === 'time' && ['date', 'timestamp'].includes(c)));
    if (i < 0) throw new Error(`Missing column: ${name}`);
    return i;
  };
  const idx = Object.fromEntries(['time', 'open', 'high', 'low', 'close'].map((n) => [n, at(n)]));
  const step = { '1m': 60, '1h': 3600, '1d': 86400 }[interval];

  const rows = lines.map((line, n) => {
    const cell = line.split(',').map((c) => c.trim());
    const raw = cell[idx.time];
    let seconds;
    if (/^\d+$/.test(raw)) seconds = raw.length > 10 ? Number(raw) / 1000 : Number(raw);
    else {
      const iso = raw.replace(' ', 'T');
      const hasZone = /(Z|[+-]\d\d:?\d\d)$/.test(iso) || !iso.includes('T');
      seconds = Date.parse(hasZone ? iso : iso + 'Z') / 1000;
    }
    const row = { source: 'live', symbol, interval, time: Math.floor(seconds / step) * step };
    for (const k of ['open', 'high', 'low', 'close']) row[k] = Number(cell[idx[k]]);
    if (!Object.values(row).slice(3).every(Number.isFinite)) throw new Error(`Bad value on line ${n + 2}`);
    return row;
  });

  if (!rows.length) return 0;
  rows.sort((x, y) => x.time - y.time);
  const unique = rows.filter((r, i) => r.time !== rows[i + 1]?.time);
  // Replace each time range in one step. This is much faster than saving row by row.
  for (let i = 0; i < unique.length; i += 2000) {
    const part = unique.slice(i, i + 2000);
    const time = { gte: part[0].time, lte: part[part.length - 1].time };
    await db.$transaction([
      db.candle.deleteMany({ where: { source: 'live', symbol, interval, time } }),
      db.candle.createMany({ data: part }),
    ]);
  }
  return unique.length;
}

async function main() {
  const [file, symbol, interval] = process.argv.slice(2);
  const db = new PrismaClient();
  const count = await importCsv(db, file, symbol, interval);
  await db.$disconnect();
  console.log(`Imported ${count} candles for ${symbol} ${interval}`);
}

module.exports = { importCsv };

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
