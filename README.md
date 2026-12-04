Ad Server

Ad Server is a backend that supplies ads to the other apps. It has no home page of its own.

It picks an ad for a site, leaves out ads from that same site, and tracks views and taps. It tries different lines, icons, colors, and buttons for each ad and favors the ones that work best, with some random exploring. It keeps its counts in Redis and has an admin key.

Latest change. 2026-12-01, v2026.12.01. Created the ad server. It serves ads to other sites, counts views and taps, and tests different lines, icons, colors, and buttons to favor the ones people tap most.

The full history is in CHANGELOG.md.
