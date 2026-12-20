# Platform limitations

- Background playback and Media Session controls depend on browser, OS, power-saving policy and whether the PWA remains eligible to run.
- iOS can suspend web apps aggressively; an interruption may require the listener to press play again.
- Browser offline storage is not DRM. A technically capable listener can still extract publicly delivered media.
- Cache Storage quotas vary by device and can be evicted. `navigator.storage.persist()` is only a request, not a guarantee.
- Wi-Fi-only downloads cannot be guaranteed because the Network Information API is not universally available or precise.
- Cloudinary and browser audio-format support differ. MP3/M4A/AAC are safest for broad playback; verify each production format.
- Very large audio requires a resumable/chunked Cloudinary upload path and plan-limit verification.
- Physical Android, iOS, desktop and Bluetooth tests cannot be replaced by emulation.
