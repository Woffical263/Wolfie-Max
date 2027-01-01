const CHOICES = Object.freeze(["rock", "paper", "scissors"]);

function play(playerChoice) {
  if (!CHOICES.includes(playerChoice)) {
    throw new TypeError("Choose rock, paper, or scissors.");
  }

  const botChoice = CHOICES[Math.floor(Math.random() * CHOICES.length)];
  let result = "tie";

  if (playerChoice !== botChoice) {
    const playerWins =
      (playerChoice === "rock" && botChoice === "scissors") ||
      (playerChoice === "paper" && botChoice === "rock") ||
      (playerChoice === "scissors" && botChoice === "paper");
    result = playerWins ? "win" : "loss";
  }

  return { playerChoice, botChoice, result };
}

module.exports = { play };
