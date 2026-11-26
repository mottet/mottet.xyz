# Vitrine on the watch

The site's Vitrine (`/vitrine.html`) as a Connect IQ app for the Garmin Venu 2:
two players pass one watch, with no phone and no network. The rules are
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
  bottom button): a new game, squares win (two small
  squares under the title when it is on; it takes effect at once before the
  first move, otherwise from the next game), and resetting the score.

The game, the score, the square rule and who starts are kept in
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
