# Playlist downloads

Listeners can open a published playlist and select **Download playlist**. Pod saves available audio one episode at a time and keeps the playlist’s order. **Downloads → Downloaded playlists** opens the device-local copy without a listener account. Individual episode downloads stay available.

If a track fails, earlier tracks remain saved. Retry reuses any matching cached audio rather than downloading it again. A newer audio revision is fetched separately; the old revision remains usable until the new one is successfully saved. Playlist changes are applied only when a listener chooses Download again; Pod does not automatically use mobile data to refresh audio. The browser may evict storage. Removing one episode removes that episode from the offline playlist, not the rest of the playlist.

Pod keeps the original media URL as its cache key; temporary Backblaze signed redirects are not stored as playlist links. No changes to authentication or storage-provider settings are required.
