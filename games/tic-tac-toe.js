const games = new Map();
const GAME_TTL_MS = 30 * 60 * 1000;

function createGame({ player1, player2 = null }) {
  const id = Math.random().toString(36).slice(2, 10);
  const game = {
    id,
    board: Array(9).fill(null),
    player1Id: player1.id,
    player1Name: player1.globalName || player1.username,
    player2Id: player2?.id || null,
    player2Name: player2 ? (player2.globalName || player2.username) : "Wolfie",
    vsBot: !player2,
    currentPlayerId: player1.id,
    status: "playing",
    winnerId: null,
    winningLine: null,
    createdAt: Date.now()
  };
  games.set(id, game);
  return game;
}

function getGame(id) {
  const game = games.get(id);
  if (!game) return null;
  if (Date.now() - game.createdAt > GAME_TTL_MS) {
    games.delete(id);
    return null;
  }
  return game;
}

function winner(board) {
  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const line of lines) {
    if (board[line[0]] && board[line[0]] === board[line[1]] && board[line[1]] === board[line[2]]) {
      return { mark: board[line[0]], line };
    }
  }
  return null;
}

function finishIfNeeded(game) {
  const result = winner(game.board);
  if (result) {
    game.status = "won";
    game.winnerId = result.mark === "X" ? game.player1Id : game.player2Id;
    game.winningLine = result.line;
  } else if (game.board.every(Boolean)) {
    game.status = "draw";
  }
}

function playMove(gameId, userId, cell) {
  const game = getGame(gameId);
  if (!game) return { ok: false, error: "This game has expired." };
  if (game.status !== "playing") return { ok: false, error: "This game has already finished." };
  if (game.currentPlayerId !== userId) return { ok: false, error: "It's not your turn." };
  if (!Number.isInteger(cell) || cell < 0 || cell > 8 || game.board[cell]) return { ok: false, error: "That square is already taken. Choose an empty square." };
  const mark = userId === game.player1Id ? "X" : "O";
  game.board[cell] = mark;
  finishIfNeeded(game);
  if (game.status === "playing") game.currentPlayerId = mark === "X" ? game.player2Id : game.player1Id;
  return { ok: true, botMove: game.vsBot && game.currentPlayerId === null ? null : (game.vsBot && game.currentPlayerId === "WOLFIE" ? null : null) };
}

function playBotMove(gameId) {
  const game = getGame(gameId);
  if (!game || !game.vsBot || game.status !== "playing" || game.currentPlayerId !== "WOLFIE") return null;
  const empty = game.board.map((value, index) => value === null ? index : -1).filter(index => index >= 0);
  if (!empty.length) return null;
  const cell = empty[Math.floor(Math.random() * empty.length)];
  game.board[cell] = "O";
  finishIfNeeded(game);
  if (game.status === "playing") game.currentPlayerId = game.player1Id;
  return cell;
}

function renderPayload(game, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle) {
  const marks = { X: "❌", O: "⭕" };
  const rows = [];
  for (let row = 0; row < 3; row++) {
    const buttons = [];
    for (let col = 0; col < 3; col++) {
      const cell = row * 3 + col;
      const mark = game.board[cell];
      const style = mark === "X" ? ButtonStyle.Danger : mark === "O" ? ButtonStyle.Primary : ButtonStyle.Secondary;
      buttons.push(new ButtonBuilder()
        .setCustomId("wolfttt:" + game.id + ":" + cell)
        .setLabel(mark ? marks[mark] : "\u200b")
        .setStyle(style)
        .setDisabled(Boolean(mark) || game.status !== "playing"));
    }
    rows.push(new ActionRowBuilder().addComponents(buttons));
  }
  let description;
  if (game.status === "won") {
    description = game.winnerId === game.player1Id
      ? "🎉 **" + game.player1Name + " wins!**"
      : "🏆 **" + game.player2Name + " wins!**";
  } else if (game.status === "draw") {
    description = "🤝 **It's a draw!**";
  } else {
    const name = game.currentPlayerId === game.player1Id ? game.player1Name : game.player2Name;
    const mark = game.currentPlayerId === game.player1Id ? "❌" : "⭕";
    description = "**" + name + "'s turn** (" + mark + ")";
  }
  const embed = new EmbedBuilder()
    .setColor(game.status === "won" ? 0x2ecc71 : game.status === "draw" ? 0xf1c40f : 0x5865f2)
    .setTitle("⭕ Tic-Tac-Toe")
    .setDescription("❌ **X:** " + game.player1Name + "\n⭕ **O:** " + game.player2Name + "\n\n" + description)
    .setFooter({ text: "Game controls • Games expire after 30 minutes" });
  return { embeds: [embed], components: rows };
}

module.exports = { createGame, getGame, playMove, playBotMove, renderPayload };
