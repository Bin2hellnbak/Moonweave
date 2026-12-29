// Edit this file to change the site text or add games. No build step required.
window.MOONWEAVE = {
  name: 'Moonweave',
  intro: 'A growing collection of games, made to be played.',
  defaultTheme: 'system', // dark, light, or system
  defaultAccent: 'purple', // purple, blue, or rose
  // Add a genre to a game's tags (e.g. 'Arcade') to show its filter. Unused genres stay hidden.
  // Genres come first, including custom tags, then play styles and platforms.
  genreTags: ['Arcade', 'Board game', 'Sports'],
  playStyleTags: ['Single player', 'Multiplayer', 'Co-op'],
  platformTags: ['Mobile', 'Desktop', 'Controller'],
  games: [
    {
      title: 'Molopony',
      description: 'A board, a roll of the dice, and your next move.',
      details: {
        description: 'Roll the dice, buy properties and collect rent as you make your way around the board. Trade deeds and build holiday homes to increase your income. Win by being the last player remaining.',
        players: '2–6 players online, or 1 player against 1–5 bots',
        credit: 'Mr Pockets designed the rules and created most of the artwork for the Molopony board.'
      },
      tags: ['Board game', 'Multiplayer', 'Mobile'],
      platform: 'Web browser',
      showPlatformBadge: false,
      cover: 'assets/games/molopony/molopony-key-art.jpg?v=20261229-matching-spaces',
      screenshots: [
        { src: 'assets/games/molopony/molopony-key-art.jpg?v=20261229-matching-spaces', alt: 'The purple-hatted wizard rises over the top row of the mint-green Molopony board, flanked by Communal Cache and Lottery cards' },
        { src: 'assets/games/molopony/molopony-full-board.jpg?v=20261229-gallery', alt: 'Six players on a developed Molopony board, ready to roll from Bristol' },
        { src: 'assets/games/molopony/molopony-doubles.jpg?v=20261229-gallery', alt: 'Two glowing fives extend a doubles streak to two' },
        { src: 'assets/games/molopony/molopony-buy.jpg?v=20261229-gallery', alt: 'London title deed with the purchase price, rents and holiday home costs' },
        { src: 'assets/games/molopony/molopony-mega-trade.jpg?v=20261229-gallery', alt: 'Trading two colour sets and cash for five properties including London and Leeds' },
        { src: 'assets/games/molopony/molopony-hats.jpg?v=20261229-gallery', alt: 'Customise shows the rare Umbrella Hat on a green counter beside two hat crates' },
        { src: 'assets/games/molopony/molopony-victory.jpg?v=20261229-gallery', alt: 'A crowned green counter celebrates a win as banknotes fall over the board' }
      ],
      url: 'games/molopony/',
      webBuild: {
        folder: 'build/20261212/',
        dataParts: 68,
        wasmParts: 13,
        downloadBytes: 72110559,
        framework: 'framework-audio.js?v=20261212',
        viewportRecoveryFlag: 'claudeopolyViewportRecovery',
        accountSaves: true // The single-player match saves to Moonweave accounts (MoloponyMatchSync.cs)
      }
    },
    {
      title: 'Darts Together!',
      description: 'Step up to the oche, take aim and challenge the bot. Make every dart count.',
      details: {
        description: 'Aim and flick to throw your darts. Finish on a double in 301 or 501, close out 15 through 20 and the bull in Cricket, or go from 1 to 20 in order and finish on the bull in Around the Clock.',
        players: '2 players online, or 1 player against a bot'
      },
      tags: ['Sports', 'Multiplayer', 'Mobile'],
      platform: 'Web browser',
      cover: 'assets/games/darts-together/darts-together-cover.webp?v=20261228-a1',
      screenshots: [
        { src: 'assets/games/darts-together/darts-together-cover.webp?v=20261228-a1', alt: 'Darts Together! cover artwork' },
        { src: 'assets/games/darts-together/darts-301-aim.jpg', alt: 'Lining up the first dart in a 301 match against the bot' },
        { src: 'assets/games/darts-together/darts-flight.jpg', alt: 'The chase camera follows a glowing dart toward the board' },
        { src: 'assets/games/darts-together/darts-treble-20.jpg', alt: 'A dart hits treble 20 for 60 points' },
        { src: 'assets/games/darts-together/darts-bullseye-checkout.jpg', alt: 'A 50-point bullseye brings the score to zero and wins the leg' }
      ],
      url: 'games/darts-together/',
      webBuild: {
        folder: 'build/20261209/',
        dataParts: 19,
        wasmParts: 12,
        downloadBytes: 27094913,
        framework: 'framework-audio.js?v=20261209',
        viewportRecoveryFlag: 'dartsTogetherViewportRecovery',
        accountSaves: true // Progress saves to Moonweave accounts (MoonweaveProgress.cs)
      }
    }
  ]
};
