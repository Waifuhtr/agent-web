// After a successful MCP sign-in the tab that Agent Web opened closes itself.
setTimeout(() => {
  try {
    window.close();
  } catch {
    // acilan sekme degilse kapanmaz; sayfadaki baglanti kalir
  }
}, 1500);
