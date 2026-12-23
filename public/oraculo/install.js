window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  window.oraclePrompt = event
  window.dispatchEvent(new Event('oracle-install-ready'))
})
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{})