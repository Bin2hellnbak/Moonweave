// Edit this file to change the site text or add games. No build step required.
window.MOONWEAVE = {
  name: 'Moonweave',
  intro: 'A growing collection of games, made to be played.',
  defaultTheme: 'system', // dark, light, or system
  defaultAccent: 'purple', // purple, blue, or rose
  games: [
    {
      title: 'Molopony',
      description: 'A board, a roll of the dice, and your next move.',
      details: {
        description: 'Roll the dice, buy properties and collect rent as you make your way around the board. Trade deeds and build holiday homes to increase your income. Win by being the last player remaining.',
        players: '2–6 players online, or 1 player against 1–5 bots',
        modes: 'Private online rooms and solo matches against bots'
      },
      tags: ['Board game', 'Multiplayer', 'Mobile'],
      platform: 'Unity Play',
      cover: 'assets/games/molopony/molopony-cover.webp',
      screenshots: [
        { src: 'assets/games/molopony/molopony-cover.webp', alt: 'Molopony cover artwork' },
        { src: 'assets/games/molopony/molopony-full-board.jpg', alt: 'Six-player Molopony board with every property owned and 110 holiday homes' },
        { src: 'assets/games/molopony/molopony-doubles.jpg', alt: 'Glowing dice rolling after a double' },
        { src: 'assets/games/molopony/molopony-buy.jpg', alt: 'Buying Ipswich and viewing its title deed' },
        { src: 'assets/games/molopony/molopony-mega-trade.jpg', alt: 'A mega trade swapping 28 developed deeds and tens of thousands in cash' },
        { src: 'assets/games/molopony/molopony-victory.jpg', alt: 'You win: a crowned player celebrating while banknotes rain over the board' }
      ],
      url: 'https://play.unity.com/en/games/ca80f454-c6a9-4d45-bdf2-18549747b6c5/molopony'
    },
    {
      title: 'Darts Together!',
      description: 'Step up to the oche, take aim and challenge the bot. Make every dart count.',
      details: {
        description: 'Step up to the oche in 301 or 501. Take turns throwing three darts, subtract your scores, and finish on a double to win the leg.',
        players: '1 player against a bot',
        modes: '301 and 501. Online multiplayer is marked Coming soon.'
      },
      tags: ['Sports', 'Multiplayer', 'Mobile'],
      platform: 'Unity Play',
      cover: 'assets/games/darts-together/darts-together-cover.svg',
      screenshots: [
        { src: 'assets/games/darts-together/darts-together-cover.svg', alt: 'Darts Together! cover artwork' },
        { src: 'assets/games/darts-together/darts-301-aim.jpg', alt: 'Lining up the first dart in a 301 match against the bot' },
        { src: 'assets/games/darts-together/darts-flight.jpg', alt: 'The chase camera follows a glowing dart toward the board' },
        { src: 'assets/games/darts-together/darts-treble-20.jpg', alt: 'A dart hits treble 20 for 60 points' },
        { src: 'assets/games/darts-together/darts-bullseye-checkout.jpg', alt: 'A 50-point bullseye brings the score to zero and wins the leg' }
      ],
      url: 'https://play.unity.com/en/games/f83290b8-8241-4da0-be8c-68585ac003c3/darts-together'
    }
  ]
};
