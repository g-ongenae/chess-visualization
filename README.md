# Chess Visualization

![425,573 master games as one graph of opening positions](docs/graph.png)

See chess openings as a graph. Every position from the first moves of the games is a node and every move is an edge. Different move orders that reach the same position meet in one node.

**[chess-visualization.joshuadam.com](https://chess-visualization.joshuadam.com)** shows 425,573 over-the-board games where both players are rated 2000 or higher. **Your games** makes the same graph from your own Lichess or Chess.com games. The Node.js server analyzes the positions with the [Rust engine from g-ongenae/Stockfish](https://github.com/g-ongenae/Stockfish/tree/master/rust).

## The website

- The graph starts from the starting position in the middle and fans out move by move. Node size is the number of games, color is the opening family.
- Click a position to see its board, results, next moves and the positions that lead to it. The path from the start is drawn in the graph.
- Play moves on the board by clicking or dragging. If the position is in the graph, the graph follows. If not, the board keeps going so you can find your way back.
- Search openings by name or ECO code, for example "Najdorf" or "C42".
- Scroll to zoom, drag the background to move and drag a position to pull it around. Use ← and → to step back or play the most played move, and F to flip the board.
- The address bar keeps the current moves, so a link opens the same position.
- The theme follows the system setting. The button in the header switches between system, light and dark.

![The viewer with the Nimzo-Indian Defense selected](docs/viewer.png)

### Your games

Click **Your games** in the header to make the graph from your own games:

- The **Chess.com** tab loads the saved archive for **gongenae**. **Download full PGN** exports all available PGN records with their full move lists. The move limit in the dialog applies to the opening graph and Stockfish analysis. You can also import from Lichess or a PGN file.
- Every position from the first moves of your games is a node and every move is an edge. **Both**, the default, shows all your games in one graph. **White** and **Black** show only the games where you had that color. Only your own moves are judged; your opponents' moves stay gray.
- The browser sends the server each position as FEN and the requested depth. Stockfish evaluates the position so the page can color your moves as best, good, inaccuracy, mistake or blunder, using the Lichess win-chance thresholds. Colors appear as results come in. The controls at the top right pause new requests or change how many positions the page submits at once, starting with one. **Hide positions reached once** keeps big graphs easier to read and always shows the line to the selected position.
- The board shows Stockfish's best move as a green arrow, and your inaccuracies, mistakes and blunders from that position as arrows in their colors. **Next moves** shows the judgement of each of your moves and the best move if you never played it. **Your moves** shows how your moves in the first moves of your games split into best, good, inaccuracy, mistake and blunder, and in how many games you made a mistake or a blunder. **Your most common mistakes** lists the mistakes you made most often; the ?!, ? and ?? buttons show or hide inaccuracies, mistakes and blunders. Point at one to see the position with both arrows; click it to go there.
- The server keeps the Chess.com archive between visits. Lichess and file imports live in the current page. Evaluations are cached in the browser in IndexedDB.

### Chess.com archive sync

The user systemd timer runs daily at noon in Europe/Paris. Install both units alongside the viewer service and start the first backfill with:

```sh
install -m 644 chess-visualization-sync.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now chess-visualization-sync.timer
systemctl --user start --no-block chess-visualization-sync.service
```

The sync writes Chess.com's complete monthly game records to `input/chesscom/gongenae/`, including game records for which Chess.com supplies no PGN. It requests archives serially, waits at least one second between requests, and backs off on throttling. Finished months are saved individually, so rerunning the service resumes an interrupted backfill. Daily runs refresh the current and previous months and fetch any missing months. Follow progress with `journalctl --user -u chess-visualization-sync.service -f`.

### Options in the address

| Option                        | Description                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `embed`                       | Show only the graph, without the header and the side panel.                  |
| `legend=off`                  | Hide the color legend.                                                       |
| `theme=light` or `theme=dark` | Use this theme instead of the system setting.                                |
| `still`                       | Lay out the graph at once, without animation.                                |
| `zoom=3`                      | Zoom in on the selected position. The number is relative to the whole graph. |
| `#e4,c5,Nf3`                  | Select the position after these moves.                                       |

For example `https://chess-visualization.joshuadam.com/?embed&theme=dark#e4,c5`.

## Make a graph from PGN files

The command line makes the big graph from any number of games, for example a master database. Requires Node.js 18 or newer.

```
npm install
npm start
npm run view
```

1. Put one or more `.pgn` files in `input/`.
2. Run `npm start`. It writes the graph to `output/graph.json`.
3. Run `npm run view` and open `http://127.0.0.1:4174`.

### Install the analysis engine

Build the [Rust engine](https://github.com/g-ongenae/Stockfish/tree/master/rust) from the Stockfish checkout. Keep its NNUE network beside the executable. These commands use the network already installed in the Stockfish shared folder.

```sh
stockfish_checkout="$HOME/Documents/Stockfish"
stockfish_bin="$HOME/.local/opt/stockfish-rust/bin"
stockfish_shared=${STOCKFISH_SHARED:-"$HOME/.local/share/stockfish-fork"}
RUSTFLAGS="-C target-cpu=native" cargo build --manifest-path "$stockfish_checkout/rust/Cargo.toml" --release --locked --bin stockfish
install -Dm755 "$stockfish_checkout/rust/target/release/stockfish" "$stockfish_bin/stockfish"
ln -s "$stockfish_shared/oracle/nn-18cd32e11a9c.nnue" "$stockfish_bin/nn-18cd32e11a9c.nnue"
```

### Run the viewer as a systemd user service

Run `npm ci`, generate `output/graph.json`, and install the Rust engine as above. The unit assumes a checkout at `~/Documents/chess-visualization` and Node.js 24.21.0 installed through fnm. Edit the paths and graph source attribution to match your setup.

```sh
mkdir -p ~/.config/systemd/user
install -m 644 chess-visualization.service ~/.config/systemd/user/chess-visualization.service
systemctl --user daemon-reload
systemctl --user enable --now chess-visualization.service
```

The service listens on `127.0.0.1:4174`.

### Getting games

- **Master games**: any PGN database works. The [Lichess broadcast database](https://database.lichess.org/#broadcasts) has over a million games from official over-the-board tournaments under a license that allows you to publish what you make from it (CC BY-SA 4.0). Big databases load faster when the games are cut to their first moves.
- **Chess.com**: open your game archive (`https://www.chess.com/games/archive`), select games and click download. Or download one month at a time from `https://api.chess.com/pub/player/<username>/games/<year>/<month>/pgn`.
- **Lichess**: open `https://lichess.org/api/games/user/<username>` in your browser to download all your games.

Variant games (Chess960, From Position and similar) are skipped.

### Options

```
npm start -- --plies 20 --min-games 2 --max-positions 5000
```

| Option            | Default  | Description                                                  |
| ----------------- | -------- | ------------------------------------------------------------ |
| `--plies`         | `20`     | How deep to go, in half-moves. 20 plies = 10 moves.          |
| `--min-games`     | `2`      | Skip positions that occur in fewer games.                    |
| `--max-positions` | `5000`   | Keep only the most played positions. The website uses 5,000. |
| `--input`         | `input`  | Folder with `.pgn` files.                                    |
| `--output`        | `output` | Folder for `graph.json`. It is replaced on every run.        |

Big databases work too. 1.4 million games take about 30 seconds and 400 MB of memory.

Every game is followed for `--plies` half-moves. The game count of a position is the number of games that reached it, by any move order. A position can be popular even when every move order that leads to it is rare. Then the graph has no path of moves to it from the starting position. Opening names and ECO codes come from the [Lichess opening list](https://github.com/lichess-org/chess-openings).

`npm run view` takes these options:

| Option             | Default                                         | Description                                                                    |
| ------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| `--output`         | `output`                                        | Folder with `graph.json`.                                                      |
| `--port`           | `4174`                                          | Port of the web server.                                                        |
| `--engine`         | `~/.local/opt/stockfish-rust/bin/stockfish`     | Path or command name of the Stockfish UCI executable.                          |
| `--engine-workers` | Available CPU threads minus one, bounded to 1–4 | Maximum concurrent engine searches across all visitors. Supports 1–16 workers. |
| `--source`         |                                                 | Name of the source of the games, shown under About.                            |
| `--source-url`     |                                                 | Link for the source.                                                           |
| `--source-note`    |                                                 | One sentence about the games, shown under the source.                          |

```
npm run view -- --port 8080
```

## Static website

`npm run export` writes the viewer, Your games, their libraries and the data to one folder of static files. Put that folder on a static host to browse the master graph or import a personal graph. Serve `npm run view` to enable Stockfish analysis for Your games.

```
npm run export -- --out site --source "Lichess broadcasts" --source-url https://database.lichess.org/#broadcasts
```

It takes the same `--output` and `--source` options as `npm run view`. The data file of 5,000 positions is about 2 MB, or about 400 KB compressed. The export also writes `data/openings.json` with the opening names for Your games.

## License

MIT. Opening names come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0). The chess pieces in `viewer/pieces` are by [Colin M.L. Burnett](https://commons.wikimedia.org/wiki/User:Cburnett) ([CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)). The viewer uses [chess.js](https://github.com/jhlywa/chess.js) (BSD 2-Clause) and [d3-force](https://d3js.org/d3-force) (ISC). `npm run export` copies their licenses next to them. The server runs the [Stockfish Rust port](https://github.com/g-ongenae/Stockfish/tree/master/rust) (GPL 3.0 or later) as a separate program.

This is an independent project. It is not affiliated with or endorsed by Lichess or Chess.com. Your games reads games through their public APIs.

The pictures in `docs/` show 425,573 over-the-board games from the [Lichess broadcast database](https://database.lichess.org/#broadcasts) (CC BY-SA 4.0), 2020 to 2026, where both players are rated 2000 or higher.
