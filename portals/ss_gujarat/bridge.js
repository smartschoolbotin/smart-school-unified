/**
 * SS Gujarat Storage Bridge (Isolated World)
 * Bridges chrome.storage.local for MAIN world scripts on ssgujarat.org.
 */
window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data || event.data.sender !== 'SSA_MAIN') return;
  if (event.data.action === 'GET') {
    chrome.storage.local.get([event.data.key], (res) => {
      window.postMessage({ sender: 'SSA_BRIDGE', action: 'GET_RES', value: res[event.data.key] || {} }, '*');
    });
  } else if (event.data.action === 'SET') {
    chrome.storage.local.set({ [event.data.key]: event.data.value });
  }
});
