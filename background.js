// Helper to log actions visibly in the extension
function logAction(msg, type = "info") {
    const timestamp = new Date().toLocaleTimeString();
    const logEntry = `[${timestamp}] ${msg}`;

    console.log(`[${type.toUpperCase()}]`, logEntry);

    chrome.storage.local.get(['activityLogs'], (res) => {
        let logs = res.activityLogs || [];
        logs.push({ text: logEntry, type: type });
        if (logs.length > 50) logs.shift();
        chrome.storage.local.set({ activityLogs: logs });
    });
}

importScripts("db.js");

let scrapingState = {
    searchTabId: null,
    activeTabs: new Map() // tabId -> { url: string, openedAt: timestamp }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'start') {
        const mode = message.mode || 'discovery';
        logAction(`Scraper Mode: ${mode.toUpperCase()}`, "info");

        chrome.storage.local.set({ isScraping: true, scrapingMode: mode, activityLogs: [] }, () => {
            if (mode === 'discovery') {
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs.length > 0) {
                        scrapingState.searchTabId = tabs[0].id;
                        const startPage = message.startPage;

                        if (startPage && parseInt(startPage) > 1) {
                            logAction(`Jumping to Page ${startPage}...`, "info");
                            chrome.tabs.sendMessage(scrapingState.searchTabId, { action: 'jump_to_page', page: startPage }).catch(() => {
                                logAction("Discovery failed. Ensure search tab is active.", "error");
                            });
                        } else {
                            logAction("Discovery scan starting...", "info");
                            chrome.tabs.sendMessage(scrapingState.searchTabId, { action: 'extract_links' }).catch(e => {
                                logAction("Connect failed. Refresh search page.", "error");
                            });
                        }
                    } else {
                        logAction("No search results tab found.", "error");
                    }
                });
            } else if (mode === 'extraction') {
                logAction("Conversion worker active. Slow/Humanized speed.", "success");
                setTimeout(processNextInQueue, 1500);
            }
            sendResponse({ status: "started" });
        });
        return true;
    }
    else if (message.action === 'stop') {
        logAction("Stopping current tasks...", "error");
        chrome.storage.local.set({ isScraping: false }, () => {
            scrapingState.activeTabs.forEach((val, id) => {
                try { chrome.tabs.remove(id); } catch (e) { }
            });
            scrapingState.activeTabs.clear();
            sendResponse({ status: "stopped" });
        });
        return true;
    }
    else if (message.action === 'log') {
        logAction(message.msg, message.type || "info");
    }
    else if (message.action === 'links_extracted') {
        chrome.storage.local.get(['isScraping', 'scrapingMode'], (res) => {
            if (!res.isScraping) return;

            chrome.storage.local.set({ currentKeyword: message.keyword });

            const country = (sender.tab ? sender.tab.url : '').includes('.sg') ? 'Singapore' : 'Malaysia';

            // CRITICAL: Immediately save profiles to DB during discovery
            discoverAgents(message.links, country, message.keyword).then(() => {
                logAction(`DB: Inserted ${message.links.length} profile UUIDs.`, "success");

                const delay = 5000 + (Math.random() * 5000);
                logAction(`Pause for detection: ${(delay / 1000).toFixed(1)}s...`, "info");

                setTimeout(() => {
                    if (scrapingState.searchTabId) {
                        chrome.tabs.sendMessage(scrapingState.searchTabId, { action: 'click_next_page' }).catch(e => {
                            logAction("Search tab lost.", "error");
                        });
                    }
                }, delay);
            });
        });
        sendResponse({ ok: true });
    }
    else if (message.action === 'profile_scraped') {
        const data = message.data;

        if (sender && sender.tab) {
            let tabId = sender.tab.id;
            scrapingState.activeTabs.delete(tabId);
            try { chrome.tabs.remove(tabId); } catch (e) { }
        }

        // Enrich the existing entry
        updateAgentData(data.url, data).then(() => {
            if (data.phone) {
                logAction(`Extracted: ${data.name} (${data.phone})`, "success");
            } else {
                logAction(`No phone found for: ${data.url}`, "error");
            }
        });

        chrome.storage.local.get(['isScraping', 'scrapingMode'], (res) => {
            if (res.isScraping && res.scrapingMode === 'extraction') {
                const humanDelay = 5000 + (Math.random() * 7000);
                setTimeout(processNextInQueue, humanDelay);
            }
        });

        sendResponse({ ok: true });
    }
    else if (message.action === 'next_page_clicked') {
        logAction("Navigating discovery tab...", "info");
        setTimeout(() => {
            chrome.storage.local.get(['isScraping'], (res) => {
                if (res.isScraping && scrapingState.searchTabId) {
                    chrome.tabs.sendMessage(scrapingState.searchTabId, { action: 'extract_links' });
                }
            });
        }, 8000 + Math.random() * 4000);
        sendResponse({ ok: true });
    }
});

function processNextInQueue() {
    chrome.storage.local.get(['isScraping', 'scrapingMode'], (res) => {
        if (!res.isScraping || res.scrapingMode !== 'extraction') return;

        if (scrapingState.activeTabs.size >= 1) return; // Stealth: 1 at a time

        getPendingAgents(1).then(items => {
            if (items.length === 0) {
                logAction("Conversion Queue Finished!", "success");
                chrome.runtime.sendMessage({ action: 'stop' });
                return;
            }
            items.forEach(item => {
                logAction(`Visiting Profile: ${item.url}`, "info");
                chrome.tabs.create({ url: item.url, active: false }, (tab) => {
                    scrapingState.activeTabs.set(tab.id, { url: item.url, openedAt: Date.now() });
                });
            });
        });
    });
}

// Janitor for stuck tabs
setInterval(() => {
    const now = Date.now();
    scrapingState.activeTabs.forEach((val, id) => {
        if (now - val.openedAt > 60000) {
            logAction(`Closing stuck profile tab ${id}`, "warning");
            scrapingState.activeTabs.delete(id);
            try { chrome.tabs.remove(id); } catch (e) { }
            processNextInQueue();
        }
    });
}, 10000);
