function logToBackground(msg, type = "info") {
    chrome.runtime.sendMessage({ action: 'log', msg: msg, type: type });
}

function getCountryByHostname() {
    const host = window.location.hostname;
    if (host.includes('propertyguru.com.my')) return 'Malaysia';
    if (host.includes('propertyguru.com.sg')) return 'Singapore';
    if (host.includes('ddproperty.com')) return 'Thailand';
    if (host.includes('rumah.com')) return 'Indonesia';
    return 'Unknown';
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'extract_links') {
        let links = [];
        let agentElements = document.querySelectorAll('a.profile-link, a[href*="/property-agents/"], a[href*="/agent/"]');

        let h1El = document.querySelector('h1');
        let keyword = h1El ? h1El.innerText.trim().replace(/\n/g, ' ') : window.location.pathname.split('/').pop();

        agentElements.forEach((el) => {
            if (el.href && (el.href.startsWith('http') || el.href.startsWith('https'))) {
                let url = el.href.split('?')[0].split('#')[0];
                if (!links.includes(url)) links.push(url);
            }
        });

        if (links.length === 0) {
            logToBackground("No agent links found on this page! Are you on a search results page?", "error");
            chrome.runtime.sendMessage({ action: 'stop' });
            return;
        }

        logToBackground(`Found ${links.length} agent links on page.`, "success");
        chrome.runtime.sendMessage({ action: 'links_extracted', links: links, keyword: keyword });
    }
    else if (message.action === 'jump_to_page') {
        let currentUrl = window.location.href;
        let targetPage = parseInt(message.page);
        let nextUrl = null;

        // Path based
        let pathMatch = currentUrl.match(/\/(\d+)(\?|$)/);
        if (pathMatch) {
            nextUrl = currentUrl.replace(pathMatch[0], `/${targetPage}${pathMatch[2]}`);
        }
        // Query param
        else if (currentUrl.includes('page=')) {
            nextUrl = currentUrl.replace(/page=\d+/, `page=${targetPage}`);
        }
        // First page
        else if (currentUrl.includes('property-for-sale') || currentUrl.includes('property-for-rent') || currentUrl.includes('property-agents')) {
            if (currentUrl.includes('?')) {
                nextUrl = currentUrl.replace('?', `/${targetPage}?`);
            } else {
                nextUrl = currentUrl.endsWith('/') ? currentUrl + targetPage : currentUrl + '/' + targetPage;
            }
        }

        if (nextUrl && nextUrl !== currentUrl) {
            logToBackground(`Jumping to Page ${targetPage}: ${nextUrl}`, "info");
            window.location.assign(nextUrl);
        } else {
            logToBackground(`Already on Target Page or cannot calculate URL.`, "info");
            // If we are already here or can't jump, just start extracting
            chrome.runtime.sendMessage({ action: 'links_extracted', links: [], keyword: 'Manual' }); // Trigger a re-scan
        }
    }
    else if (message.action === 'click_next_page') {
        let nextBtn = document.querySelector('a[da-id="hui-pagination-btn-next"], li.next a, li.pagination-next a, [aria-label="Next page"], [aria-label="Next"], a.pagination-next, [title="Next"] a');

        if (nextBtn) {
            let currentUrl = window.location.href;
            let nextUrl = null;

            // Scenario 1: /property-for-sale/in-penang-5qvq6/3 (Path based pagination)
            let pathMatch = currentUrl.match(/\/(\d+)(\?|$)/);
            if (pathMatch) {
                let currentPage = parseInt(pathMatch[1]);
                nextUrl = currentUrl.replace(pathMatch[0], `/${currentPage + 1}${pathMatch[2]}`);
            }
            // Scenario 2: ?page=1 or &page=1 (Query param pagination)
            else if (currentUrl.includes('page=')) {
                let pageMatch = currentUrl.match(/page=(\d+)/);
                if (pageMatch) {
                    let currentPage = parseInt(pageMatch[1]);
                    nextUrl = currentUrl.replace(`page=${currentPage}`, `page=${currentPage + 1}`);
                }
            }
            // Scenario 3: First page with no pagination marker 
            else if (currentUrl.includes('property-for-sale') || currentUrl.includes('property-for-rent') || currentUrl.includes('property-agents')) {
                // Determine insertion point
                if (currentUrl.includes('?')) {
                    nextUrl = currentUrl.replace('?', '/2?');
                } else {
                    nextUrl = currentUrl.endsWith('/') ? currentUrl + '2' : currentUrl + '/2';
                }
            }

            // Trust our mathematical URL builder over PropertyGuru's JS attributes
            if (nextUrl && nextUrl !== currentUrl) {
                logToBackground(`Navigating to Next Page: ${nextUrl}`, "info");
                window.location.assign(nextUrl);
                chrome.runtime.sendMessage({ action: 'next_page_clicked' });
            }
            // Absolute fallback to button's href if we couldn't parse it mathematically
            else if (nextBtn.href && nextBtn.href.startsWith('http') && nextBtn.href !== currentUrl) {
                logToBackground(`Fallback: Navigating via Href: ${nextBtn.href}`, "info");
                window.location.assign(nextBtn.href);
                chrome.runtime.sendMessage({ action: 'next_page_clicked' });
            }
            // Deep fallback: just click it
            else {
                logToBackground("URL parsing failed, falling back to JS click...", "warning");
                nextBtn.click();
                chrome.runtime.sendMessage({ action: 'next_page_clicked' });
            }
        } else {
            logToBackground("Reached end of search results (no next button).", "success");
            chrome.runtime.sendMessage({ action: 'stop' });
            alert("Scraping finished. Reached the last page!");
        }
    }
});

if (window.location.href.includes('/property-agents/') || window.location.href.includes('/agent/')) {
    chrome.storage.local.get(['isScraping'], (res) => {
        if (res.isScraping) {
            let delayMs = 100 + (Math.random() * 2600);
            logToBackground(`Injected into profile. Waiting ${(delayMs / 1000).toFixed(2)}s to imitate human...`, "info");
            setTimeout(extractProfileData, delayMs);
        }
    });
} else if (window.location.href.includes('/property-for-') || window.location.href.includes('/property-agents')) {
    // Only trigger if we are in scraping mode
    chrome.storage.local.get(['isScraping'], (res) => {
        if (res.isScraping) {
            logToBackground("Navigated to listing page. Waiting for load to extract links...", "info");
            setTimeout(() => {
                // We reuse the existing logic in the message listener by just sending ourselves a message 
                // or calling the logic. Better to just trigger background re-scan.
                chrome.runtime.sendMessage({ action: 'log', msg: "Listing page loaded. Auto-starting extraction.", type: "info" });
                // We can't call extract_links directly here easily without refactoring, 
                // but background.js already sends 'extract_links' after 6s in next_page_clicked.
                // However, for Manual Start Page, we need this.
                // Let's just trigger the link extraction logic here.
                triggerManualExtraction();
            }, 5000);
        }
    });
}

function triggerManualExtraction() {
    // This replicates the 'extract_links' logic
    let links = [];
    let agentElements = document.querySelectorAll('a.profile-link, a[href*="/property-agents/"], a[href*="/agent/"]');
    let h1El = document.querySelector('h1');
    let keyword = h1El ? h1El.innerText.trim().replace(/\n/g, ' ') : window.location.pathname.split('/').pop();

    agentElements.forEach((el) => {
        if (el.href && (el.href.startsWith('http') || el.href.startsWith('https'))) {
            let url = el.href.split('?')[0].split('#')[0];
            if (!links.includes(url)) links.push(url);
        }
    });

    if (links.length > 0) {
        chrome.runtime.sendMessage({ action: 'links_extracted', links: links, keyword: keyword });
    }
}

function extractProfileData() {
    logToBackground("Extracting profile data elements...", "info");

    let nameEl = document.querySelector('.agent-name, h1, .agent-profile-name, [data-testid="agent-name"], .h3.text-capitalize');
    let name = nameEl ? nameEl.innerText.trim() : 'Unknown Name';

    let agencyEl = document.querySelector('.agent-agency, .agency-name, [data-testid="agency-name"], .text-muted.mb-1');
    let agency = agencyEl ? agencyEl.innerText.trim() : 'Unknown Agency';

    const finishExtraction = (phoneNum) => {
        chrome.storage.local.get(['currentKeyword'], (res) => {
            const data = {
                name: name,
                agency: agency,
                phone: phoneNum,
                country: getCountryByHostname(),
                keyword: res.currentKeyword || 'Unknown Search',
                url: window.location.href
            };
            chrome.runtime.sendMessage({ action: 'profile_scraped', data: data });
        });
    };

    let phone = '';
    let waLinks = document.querySelectorAll('a[href*="wa.me/"], a[href*="api.whatsapp.com/"]');
    if (waLinks.length > 0) {
        let match = waLinks[0].href.match(/(?:wa\.me\/|phone=)(\d+)/);
        if (match && match[1]) {
            return finishExtraction(match[1]);
        }
    }

    // PropertyGuru often hides the WhatsApp link behind a button click event
    let waButton = document.querySelector('div[da-id="enquiry-widget-whatsapp-btn"], button[data-testid="whatsapp-button"], a[class*="whatsapp"]');
    if (waButton) {
        logToBackground("Found WhatsApp button, attempting to trigger it...", "info");
        // We temporarily intercept window.open to catch the URL generated by the click
        let originalWindowOpen = window.open;
        window.open = function (url, target, features) {
            logToBackground("Intercepted window.open: " + url, "info");
            let match = url.match(/(?:wa\.me\/|phone=)(\d+)/);
            if (match && match[1]) {
                phone = match[1];
            }
            // Restore original to not break the page completely
            window.open = originalWindowOpen;
            return null; // Prevents the actual tab from opening
        };

        // Try to capture link clicks immediately
        document.body.addEventListener('click', function _listener(e) {
            let target = e.target.closest('a');
            if (target && target.href && (target.href.includes('whatsapp') || target.href.includes('wa.me'))) {
                e.preventDefault(); // Stop navigation
                let match = target.href.match(/(?:wa\.me\/|phone=)(\d+)/);
                if (match && match[1]) {
                    phone = match[1];
                }
            }
            document.body.removeEventListener('click', _listener); // Only listen once
        }, true);

        // Click the element to trigger the logic
        try {
            waButton.click();
        } catch (e) { /* ignore */ }

        // Give it a second to generate the URL or execute the click handler
        setTimeout(() => {
            // Restore just in case it wasn't caught
            window.open = originalWindowOpen;

            // If we still didn't get it via intercept, try fallback scraping techniques
            if (!phone) {
                let telLinks = document.querySelectorAll('a[href^="tel:"]');
                for (let el of telLinks) {
                    let htmlContent = el.innerHTML.toLowerCase();
                    let classNames = el.className.toLowerCase();
                    if (htmlContent.includes('whatsapp') || classNames.includes('whatsapp') || classNames.includes('btn-success')) {
                        phone = el.href.replace('tel:', '').replace(/\D/g, '');
                        break;
                    }
                }
            }

            if (!phone) {
                let firstTel = document.querySelector('a[href^="tel:"]');
                if (firstTel) phone = firstTel.href.replace('tel:', '').replace(/\D/g, '');
            }

            // ULTIMATE FALLBACK: Search the entire page's raw HTML or Next.js state for a wa.me or phone link
            if (!phone) {
                let pageSource = document.documentElement.innerHTML;
                let deepWaMatch = pageSource.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\?(?:text=[^&]*&)?phone=)(\d{8,15})/);
                if (deepWaMatch && deepWaMatch[1]) {
                    phone = deepWaMatch[1];
                } else {
                    let deepTelMatch = pageSource.match(/"phone(?:Number)?":"\+?(\d{8,15})"/i) || pageSource.match(/"mobile":"\+?(\d{8,15})"/i);
                    if (deepTelMatch && deepTelMatch[1]) {
                        phone = deepTelMatch[1];
                    }
                }
            }

            finishExtraction(phone);
        }, 1500);
    } else {
        // Fallback techniques if no button found
        let telLinks = document.querySelectorAll('a[href^="tel:"]');
        for (let el of telLinks) {
            let htmlContent = el.innerHTML.toLowerCase();
            let classNames = el.className.toLowerCase();
            if (htmlContent.includes('whatsapp') || classNames.includes('whatsapp') || classNames.includes('btn-success')) {
                phone = el.href.replace('tel:', '').replace(/\D/g, '');
                break;
            }
        }

        if (!phone) {
            let firstTel = document.querySelector('a[href^="tel:"]');
            if (firstTel) phone = firstTel.href.replace('tel:', '').replace(/\D/g, '');
        }

        if (!phone) {
            let pageSource = document.documentElement.innerHTML;
            let deepWaMatch = pageSource.match(/(?:wa\.me\/|api\.whatsapp\.com\/send\?(?:text=[^&]*&)?phone=)(\d{8,15})/);
            if (deepWaMatch && deepWaMatch[1]) {
                phone = deepWaMatch[1];
            } else {
                let deepTelMatch = pageSource.match(/"phone(?:Number)?":"\+?(\d{8,15})"/i) || pageSource.match(/"mobile":"\+?(\d{8,15})"/i);
                if (deepTelMatch && deepTelMatch[1]) {
                    phone = deepTelMatch[1];
                }
            }
        }

        finishExtraction(phone);
    }
}
