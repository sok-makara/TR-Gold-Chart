# Gold and Silver Charts

Vue 3 + NestJS 11 + Prisma 6 (SQLite) + TradingView Lightweight Charts.

## Run (Node.js 20.19+ or 22.12+)

Terminal 1, API:

    cd api
    cp .env.example .env      # Windows: copy .env.example .env
    npm install
    npm run setup             # creates the database
    npm run dev

Terminal 2, website:

    cd web
    npm install
    npm run dev

Open http://localhost:5173

## Features
- Gold (XAUUSD) and silver (XAGUSD), light theme
- 1m, 3m, 5m, 15m, 30m, 45m, 1h, 2h, 3h, 4h, 1d, 1w, 1M (month), 1y candles
- Price updates without reloading
- Scroll left to load older candles
- ICT menu: newest bullish and bearish MSS, BOS, FVG, QM and CISD by default, gold/silver divergence (SMC line) on the gold chart, plus an uptrend/downtrend label; BOS, IFVG, order blocks, liquidity, previous day and sessions are optional
- Live mode fills missing candles from Dukascopy at start and every 30 minutes; no candles while the market is closed
- Magnet button: snap drawing points to open, high, low, close
- SMA 20, EMA 50
- Drawing tools: lines, channels, pitchforks, Fibonacci, Gann, positions, brushes, arrows, shapes
- Click a drawing to move, resize or style it (color, text, width, line style, lock, clone, alert); double-click opens settings. Delete removes it. Multi-point tools end with double-click or Enter.

## Sample data and real data
`DATA_SOURCE=sample` uses simulated prices. They are rebuilt on each start.

`DATA_SOURCE=live` (default) reads the price from gold-api.com every 5 seconds.
- The chart starts empty and collects candles only while the API is running.
- When the market is closed (weekend), you may see flat candles.
- Before you show prices to the public, check the data provider's license.

## Add real history
All history for all timeframes (stop the API first; needs a long time and several GB of free disk):

    npm install
    npm run history

Or import your own file:
CSV columns: `time,open,high,low,close` (time in UTC). Imported rows appear in live mode.

    npm run import -- gold_1h.csv XAUUSD 1h

1m to 45m use 1m data, 1h to 4h use 1h data, and 1d to 1y use 1d data. Import all three.

## Production (one server)

    cd web && npm run build
    cd ../api && npm run build && npm start

Open http://localhost:3000. The API has no login or rate limit; add them before a public launch.

## License note
The on-chart TradingView logo is off. The footer carries the attribution notice and link
that the license requires instead. Do not remove the footer.
