Ad Server changelog

2026-12-30, v2026.12.30b. The ad server no longer gives ads to anything that is sold. The 12 games for sale, copies running on itch.io or CrazyGames, and downloaded copies all get no ad.

2026-12-30, v2026.12.30. The ad server now runs campaigns by date. It reads the ad list and calendar that ClipRig publishes every 5 minutes, gives each running campaign its share of the ad turns, tests which store works best for each game, and counts views and taps by campaign, store and site.

2026-12-28, v2026.12.28. The ad server now makes 3 database reads per ad instead of 139, so it answers much faster. It also has a front page, shown to everything except programs that ask for json.

2026-12-25, v2026.12.25. The ad server now loads its list of 65 games from a file. It skips any game whose page is gone.

2026-12-01, v2026.12.01. Created the ad server. It serves ads to other sites, counts views and taps, and tests different lines, icons, colors, and buttons to favor the ones people tap most.
