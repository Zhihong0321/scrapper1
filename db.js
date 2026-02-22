const DB_NAME = "PropertyAgentDB";
const DB_VERSION = 3;

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;

            // Recreate table with URL as primary key UUID
            if (db.objectStoreNames.contains("agents")) {
                db.deleteObjectStore("agents");
            }
            if (db.objectStoreNames.contains("queue")) {
                db.deleteObjectStore("queue");
            }

            const store = db.createObjectStore("agents", { keyPath: "url" });
            store.createIndex("status", "status", { unique: false }); // 'pending', 'completed'
            store.createIndex("phone", "phone", { unique: false });
            store.createIndex("scrapedAt", "scrapedAt", { unique: false });
        };

        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

// Discovery: Immediately save profile link as entry
async function discoverAgents(links, country, keyword) {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readwrite");
        const store = transaction.objectStore("agents");

        links.forEach(url => {
            const req = store.get(url);
            req.onsuccess = () => {
                if (!req.result || req.result.status !== 'completed') {
                    store.put({
                        url: url,
                        country: country,
                        keyword: keyword,
                        status: 'pending',
                        name: 'Awaiting Extraction...',
                        phone: '-',
                        agency: '-',
                        discoveredAt: Date.now()
                    });
                }
            };
        });

        transaction.oncomplete = () => resolve(true);
    });
}

// Extraction: Get next pending agents
async function getPendingAgents(limit = 1) {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readonly");
        const store = transaction.objectStore("agents");
        const index = store.index("status");
        const request = index.getAll(IDBKeyRange.only('pending'), limit);
        request.onsuccess = () => resolve(request.result);
    });
}

// Extraction: Update with full data
async function updateAgentData(url, data) {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readwrite");
        const store = transaction.objectStore("agents");
        const request = store.get(url);

        request.onsuccess = () => {
            const agent = request.result || { url: url };
            Object.assign(agent, data, { status: 'completed', scrapedAt: new Date().toISOString() });
            store.put(agent);
        };
        transaction.oncomplete = () => resolve(true);
    });
}

async function getAgentCount() {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readonly");
        const store = transaction.objectStore("agents");
        const request = store.index("status").count(IDBKeyRange.only('completed'));
        request.onsuccess = () => resolve(request.result);
    });
}

async function getQueueCount() {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readonly");
        const store = transaction.objectStore("agents");
        const request = store.index("status").count(IDBKeyRange.only('pending'));
        request.onsuccess = () => resolve(request.result);
    });
}

async function getAllAgents() {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readonly");
        const store = transaction.objectStore("agents");
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
    });
}

async function deleteAgent(url) {
    const db = await openDatabase();
    return new Promise((resolve) => {
        const transaction = db.transaction(["agents"], "readwrite");
        const store = transaction.objectStore("agents");
        store.delete(url);
        transaction.oncomplete = () => resolve(true);
    });
}

async function clearAllAgents() {
    const db = await openDatabase();
    const transaction = db.transaction(["agents"], "readwrite");
    transaction.objectStore("agents").clear();
}

async function resetProcessingToPending() {
    return Promise.resolve();
}
