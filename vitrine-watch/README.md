# Vitrine on the watch

The site's Vitrine (`/vitrine.html`) as a Connect IQ app for the Garmin Venu 2:
two players pass one watch, or one plays the house, with no phone and no
network. The rules are
`source/Rules.mc`, a port of `../public/vitrine-rules.js`: sixteen vases (tall
or short, amber or jade, round or faceted, a lily or empty), a four-by-four
cabinet. You set the vase the other player chose for you, then choose one from
the shelf for them. Four alike in a row, column or long diagonal win, and
two-by-two squares can count too.

## Playing

- **Two screens, a swipe apart.** The shelf holds the vases still free, in
  order of their numbers. The cabinet holds the vases already set, with the
  vase in hand below it. The watch turns to the screen the move needs. A
  swipe up or down shows the other one, for example to look at the cabinet
  before choosing.
- **Tap to pick, tap the pick again to confirm** (the top button confirms
  too). A tap anywhere else lets go of the pick, and so does the back button,
  which otherwise leaves the app. A touch watch sends every tap as `onSelect`
  before `onTap`, so the delegate takes the top button by its key
  (`KEY_ENTER`) and declines `onSelect`.
- **Who acts is written at the top**, brass for Player 1 and rose for
  Player 2. After a vase is set, the cabinet stays up for a moment, then the
  same player chooses from the shelf.
- **The end of a game.** A win lights the line and names the traits it
  shares. Tap for a new game: the other player chooses first, and the score
  is kept.
- **The menu** (tap the three brass bars on the left edge, or hold the
  bottom button): a new game, the opponent (two players, the gentle house or
  the sharp house; choosing one starts a new game and clears the score), squares win (two small
  squares under the title when it is on; it takes effect at once before the
  first move, otherwise from the next game), and resetting the score.

## The house

The house is always the second side, in rose; it waits a moment before each
move and lights the niche it sets. Its play (`source/House.mc`) follows
`../public/vitrine-rules.js`:

- **Gentle:** it misses a win one time in four, and about one time in three
  it hands over any vase, even one you can win with.
- **Sharp:** it always takes a win and never hands one over while a safe vase
  remains. Otherwise it sets its vase where the most safe vases stay on the
  shelf. Once seven niches or fewer are left it searches to the end of the
  game. The site waits for eight, but the watch is far slower.

The search is a negamax with alpha-beta cut-offs (a game only ends in a
win, a draw or a loss, so one good-enough answer settles a position). It
keeps its own stack instead of recursing, so it can stop after any position
and carry on at the next timer tick. The watch's watchdog stops any callback
that runs too many instructions: in the simulator that was about 260
positions, so a step searches at most 80. Of thirty endgames measured with
seven niches left, the worst took about 6,000 positions. A search still
running after six seconds gives way to the safe-vase play. To tell whether
a vase wins anywhere, `Rules.threats()` sums up a board in two trait masks,
so each vase is checked in two operations instead of trying every niche.

The tests check the solver against endgames solved by the site's own search
(`SOLVED` in `source/Tests.mc`). They also check that the move it picks
keeps its value.

The game, the score, the opponent, the square rule and who starts are kept in
`Application.Storage`, so leaving the app keeps the game.

## Building and installing

```sh
sh build.sh          # bin/vitrine.prg
sh build.sh run      # and start it in the simulator
sh build.sh test     # the unit tests, in the simulator
node art/build-art.cjs   # redraw the vases (headless Chrome)
```

It signs with Maïa's developer key (`../maia-watch/developer_key.der`) unless
`DEVELOPER_KEY` says otherwise. Install: plug the watch in over USB and copy
`bin/vitrine.prg` to `GARMIN/APPS/`.

The vases in `resources/drawables` are drawn by `art/build-art.cjs`. It takes
`vase()` from `../public/vitrine.js`, between the lines `const f = n =>` and
`// The key in`, and the gradients from `../public/vitrine.html`, so the watch
shows the site's own drawing. It renders each vase at 42 × 66 for the 68 px
niches. Rerun it after changing the drawing on the site.
