Ad Server

Ad Server is a backend that supplies ads to the other apps. It has no home page of its own.

It picks an ad for a site, leaves out ads from that same site, and tracks views and taps. It tries different lines, icons, colors, and buttons for each ad and favors the ones that work best, with some random exploring. It keeps its counts in Redis and has an admin key.

Latest change. 2026-12-30, v2026.12.30b. The ad server no longer gives ads to anything that is sold. The 12 games for sale, copies running on itch.io or CrazyGames, and downloaded copies all get no ad.

The full history is in CHANGELOG.md.
