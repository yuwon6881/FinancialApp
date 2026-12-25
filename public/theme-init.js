(function () {
  try {
    // Theme preferences are account-scoped. The last signed-in username is
    // available before React starts, so use the same key the app will resolve
    // after session bootstrap and avoid a light/dark flash in an installed PWA.
    var owner = localStorage.getItem('auth_username')
    var stored = owner ? localStorage.getItem('dark_mode:' + owner) : null
    var isDark = stored === 'true'
      ? true
      : stored === 'false'
        ? false
        : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
    var surface = isDark ? '#090b11' : '#f5f6f8'
    // The launch tile is Iris in both themes, a step brighter on the Night canvas.
    var accent = isDark ? '#5e5eef' : '#4f49e6'
    var root = document.documentElement
    if (isDark) root.classList.add('dark')
    // The sidebar's fold decides where the page starts, so it is set before the first frame.
    if (localStorage.getItem('lumen:sidebar-collapsed') === '1') root.dataset.sidebar = 'collapsed'
    root.style.setProperty('--launch-surface', surface)
    root.style.setProperty('--launch-accent', accent)
    root.style.backgroundColor = surface
    root.style.colorScheme = isDark ? 'dark' : 'light'
    var meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', surface)
  } catch {
    // Storage can be unavailable; the inline CSS retains the launch fallback.
  }
})()
