Ad Server

Ad Server is a backend that supplies ads to the other apps. It has no home page of its own.

It picks an ad for a site, leaves out ads from that same site, and tracks views and taps. It tries different lines, icons, colors, and buttons for each ad and favors the ones that work best, with some random exploring. It keeps its counts in Redis and has an admin key.

Latest change. 2026-12-25, v2026.12.25. The ad server now loads its list of 65 games from a file. It skips any game whose page is gone.

The full history is in CHANGELOG.md.
