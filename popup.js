document.addEventListener('DOMContentLoaded', () => {
  const startDiscBtn = document.getElementById('startDiscoveryBtn');
  const startExtBtn = document.getElementById('startExtractionBtn');
  const stopBtn = document.getElementById('stopBtn');
  const dashboardBtn = document.getElementById('dashboardBtn');
  const statusEl = document.getElementById('status');
  const countEl = document.getElementById('count');
  const logConsole = document.getElementById('logConsole');

  function renderLogs(logs) {
    if (!logs || logs.length === 0) return;

    let html = '';
    logs.forEach(log => {
      const cssClass = `log-${log.type}`;
      html += `<div class="log-entry ${cssClass}">${log.text}</div>`;
    });

    if (logConsole.innerHTML !== html) {
      logConsole.innerHTML = html;
      requestAnimationFrame(() => {
        logConsole.scrollTop = logConsole.scrollHeight;
      });
    }
  }

  function updateStatus() {
    chrome.storage.local.get(['isScraping', 'activityLogs', 'scrapingMode'], (res) => {
      const isScraping = res.isScraping || false;
      const mode = res.scrapingMode || '';

      statusEl.textContent = 'Status: ' + (isScraping ? `Running ${mode}...` : 'Idle');

      if (isScraping) {
        startDiscBtn.parentElement.style.display = 'none';
        stopBtn.style.display = 'block';
      } else {
        startDiscBtn.parentElement.style.display = 'flex';
        stopBtn.style.display = 'none';
      }

      renderLogs(res.activityLogs);
    });

    // Fetch counts from IndexedDB via db.js
    getAgentCount().then(count => {
      countEl.textContent = count;
    });
    getQueueCount().then(qCount => {
      document.getElementById('queueCount').textContent = qCount;
    });
  }

  updateStatus();
  setInterval(updateStatus, 1000); // refresh every 1s

  startDiscBtn.addEventListener('click', () => {
    const startPage = document.getElementById('startPageInput').value;
    chrome.runtime.sendMessage({ action: 'start', mode: 'discovery', startPage: startPage }, () => {
      updateStatus();
    });
  });

  startExtBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'start', mode: 'extraction' }, () => {
      updateStatus();
    });
  });

  stopBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'stop' }, () => {
      updateStatus();
    });
  });

  dashboardBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'dashboard.html' });
  });
});
