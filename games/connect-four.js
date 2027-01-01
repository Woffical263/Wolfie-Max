const games = new Map();
const GAME_TTL_MS = 30 * 60 * 1000;
const ROWS = 6;
const COLS = 7;
const BOT_ID = "WOLFIE";

function createGame({ player1, player2 = null }) {
  const id = Math.random().toString(36).slice(2, 10);
  const game = { id, board: Array.from({ length: ROWS }, () => Array(COLS).fill(null)),
    player1Id: player1.id, player1Name: player1.globalName || player1.username,
    player2Id: player2 ? player2.id : BOT_ID, player2Name: player2 ? (player2.globalName || player2.username) : "Wolfie (Bot)",
    vsBot: !player2, currentPlayerId: player1.id, status: "playing", winnerId: null, winningCells: [], createdAt: Date.now() };
  games.set(id, game);
  return game;
}
function getGame(id) {
  const game = games.get(id);
  if (!game) return null;
  if (Date.now() - game.createdAt > GAME_TTL_MS) { games.delete(id); return null; }
  return game;
}
function getOpenRow(board, column) {
  for (let row = ROWS - 1; row >= 0; row--) if (!board[row][column]) return row;
  return -1;
}
function findWinner(board, row, column, mark) {
  for (const [dr, dc] of [[0,1],[1,0],[1,1],[1,-1]]) {
    const cells = [[row, column]];
    for (const sign of [-1, 1]) {
      let r = row + dr * sign, c = column + dc * sign;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r][c] === mark) { cells.push([r,c]); r += dr * sign; c += dc * sign; }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}
function drop(game, column, mark, userId) {
  if (!Number.isInteger(column) || column < 0 || column >= COLS) return { ok: false, error: "Choose a column from 1 to 7." };
  const row = getOpenRow(game.board, column);
  if (row < 0) return { ok: false, error: "That column is full. Choose another column." };
  game.board[row][column] = mark;
  const winningCells = findWinner(game.board, row, column, mark);
  if (winningCells) { game.status = "won"; game.winnerId = userId; game.winningCells = winningCells; }
  else if (game.board.every(line => line.every(Boolean))) game.status = "draw";
  return { ok: true, row };
}
function playMove(gameId, userId, column) {
  const game = getGame(gameId);
  if (!game) return { ok: false, error: "This game has expired." };
  if (game.status !== "playing") return { ok: false, error: "This game has already finished." };
  if (game.currentPlayerId !== userId) return { ok: false, error: "It is not your turn." };
  const mark = userId === game.player1Id ? "🔴" : "🟡";
  const result = drop(game, column, mark, userId);
  if (!result.ok) return result;
  if (game.status === "playing") game.currentPlayerId = mark === "🔴" ? game.player2Id : game.player1Id;
  return { ok: true, botMove: game.vsBot && game.currentPlayerId === BOT_ID };
}
function chooseBotColumn(game) {
  const available = Array.from({ length: COLS }, (_, c) => c).filter(c => getOpenRow(game.board, c) >= 0);
  for (const c of available) { const r = getOpenRow(game.board,c); game.board[r][c] = "🟡"; const wins = Boolean(findWinner(game.board,r,c,"🟡")); game.board[r][c] = null; if (wins) return c; }
  for (const c of available) { const r = getOpenRow(game.board,c); game.board[r][c] = "🔴"; const blocks = Boolean(findWinner(game.board,r,c,"🔴")); game.board[r][c] = null; if (blocks) return c; }
  return available.sort((a,b) => Math.abs(3-a)-Math.abs(3-b))[0] ?? null;
}
function playBotMove(gameId) {
  const game = getGame(gameId);
  if (!game || !game.vsBot || game.status !== "playing" || game.currentPlayerId !== BOT_ID) return null;
  const column = chooseBotColumn(game);
  if (column === null) return null;
  const result = drop(game,column,"🟡",BOT_ID);
  if (result.ok && game.status === "playing") game.currentPlayerId = game.player1Id;
  return column;
}
function renderPayload(game, ActionRowBuilder, StringSelectMenuBuilder) {
  const lines = ["**CONNECT 4**", "🔴 " + game.player1Name + "   ·   🟡 " + game.player2Name, ""];
  for (let row = 0; row < ROWS; row++) lines.push(game.board[row].map(cell => cell || "⚫").join(" "));
  lines.push("1  2  3  4  5  6  7", "");
  if (game.status === "won") lines.push("🏆 **" + (game.winnerId === game.player1Id ? game.player1Name : game.player2Name) + " wins!**");
  else if (game.status === "draw") lines.push("🤝 **Draw game**");
  else lines.push("▶ **" + (game.currentPlayerId === game.player1Id ? game.player1Name : game.player2Name) + "'s turn** " + (game.currentPlayerId === game.player1Id ? "🔴" : "🟡"), "Choose a column:");
  const availableColumns = Array.from({ length: COLS }, (_, column) => column).filter(column => getOpenRow(game.board, column) >= 0);
  const menu = new StringSelectMenuBuilder()
    .setCustomId("wolfc4:" + game.id)
    .setPlaceholder(game.status === "playing" ? "Choose a column (1–7)" : "Game finished")
    .setMinValues(1)
    .setMaxValues(1)
    .setDisabled(game.status !== "playing" || availableColumns.length === 0)
    .addOptions(availableColumns.map(column => ({
      label: "Column " + (column + 1),
      value: String(column),
      description: "Drop your piece into column " + (column + 1)
    })));
  const components = [new ActionRowBuilder().addComponents(menu)];
  return { content: lines.join("\n"), components, allowedMentions: { parse: [] } };
}
module.exports = { createGame, getGame, playMove, playBotMove, renderPayload };