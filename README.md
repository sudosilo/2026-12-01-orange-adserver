Ad Server

Ad Server is a backend that supplies ads to the other apps. It has no home page of its own.

It picks an ad for a site, leaves out ads from that same site, and tracks views and taps. It tries different lines, icons, colors, and buttons for each ad and favors the ones that work best, with some random exploring. It keeps its counts in Redis and has an admin key.

Latest change. 2026-12-30, v2026.12.30. The ad server now runs campaigns by date. It reads the ad list and calendar that ClipRig publishes every 5 minutes, gives each running campaign its share of the ad turns, tests which store works best for each game, and counts views and taps by campaign, store and site.

The full history is in CHANGELOG.md.
