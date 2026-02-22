document.addEventListener('DOMContentLoaded', () => {
    const tableBody = document.getElementById('tableBody');
    const countSpan = document.getElementById('totalAgents');
    const searchInput = document.getElementById('searchInput');
    const exportBtn = document.getElementById('exportBtn');
    const clearBtn = document.getElementById('clearBtn');

    let allAgents = [];

    // Load initialized data from IndexedDB
    function loadData() {
        getAllAgents().then(data => {
            allAgents = data;
            // Sort: completed first, then by date
            allAgents.sort((a, b) => {
                if (a.status === 'completed' && b.status !== 'completed') return -1;
                if (a.status !== 'completed' && b.status === 'completed') return 1;
                return (new Date(b.scrapedAt || b.discoveredAt) - new Date(a.scrapedAt || a.discoveredAt));
            });
            renderTable(allAgents);
            // Count only completed for the big display usually, or total?
            // Let's show completed count for the badge.
            countSpan.textContent = allAgents.filter(a => a.status === 'completed').length;
        }).catch(console.error);
    }

    // Render HTML table
    function renderTable(data) {
        if (data.length === 0) {
            tableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#888;">No agents found. Start discovery mode!</td></tr>`;
            return;
        }

        tableBody.innerHTML = data.map(agent => `
      <tr class="${agent.status === 'pending' ? 'row-pending' : ''}">
        <td style="font-weight: ${agent.status === 'completed' ? '500' : 'normal'};">
            ${agent.status === 'pending' ? '<i>[Pending Discovery]</i>' : escapeHTML(agent.name)}
        </td>
        <td style="color: #64748b;">${escapeHTML(agent.agency)}</td>
        <td>
          ${agent.status === 'completed' ? `
          <a href="https://wa.me/${agent.phone}" target="_blank" class="whatsapp-link">
             ${escapeHTML(agent.phone)}
          </a>` : '-'}
        </td>
        <td><span class="country-badge">${escapeHTML(agent.country)}</span></td>
        <td style="font-size:11px; color:#555;">${escapeHTML(agent.keyword)}</td>
        <td><a href="${agent.url}" target="_blank" style="color:#3b82f6; text-decoration:none; font-size:11px;">View Profile</a></td>
        <td>
          <button class="btn-delete" data-url="${agent.url}">Delete</button>
        </td>
      </tr>
    `).join('');

        // Attach delete listeners
        document.querySelectorAll('.btn-delete').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const url = e.target.getAttribute('data-url');
                if (confirm(`Remove this record from database?`)) {
                    deleteAgent(url).then(() => loadData());
                }
            });
        });
    }

    // Search Filter
    searchInput.addEventListener('input', (e) => {
        const term = e.target.value.toLowerCase();
        const filtered = allAgents.filter(ag =>
            (ag.name || '').toLowerCase().includes(term) ||
            (ag.phone || '').includes(term) ||
            (ag.agency || '').toLowerCase().includes(term) ||
            (ag.country || '').toLowerCase().includes(term) ||
            (ag.keyword || '').toLowerCase().includes(term) ||
            (ag.url || '').toLowerCase().includes(term)
        );
        renderTable(filtered);
    });

    // Export CSV
    exportBtn.addEventListener('click', () => {
        // Only export completed agents
        const exportData = allAgents.filter(a => a.status === 'completed');
        if (exportData.length === 0) {
            alert("No completed agents to export!");
            return;
        }

        const rows = [['Name', 'Phone', 'Agency', 'Country', 'Search Term', 'Profile URL', 'Scraped At']];
        for (const ag of exportData) {
            rows.push([
                ag.name,
                ag.phone,
                ag.agency,
                ag.country,
                ag.keyword || '',
                ag.url,
                ag.scrapedAt || ''
            ]);
        }

        let csvContent = "data:text/csv;charset=utf-8,";
        rows.forEach(rowArray => {
            let row = rowArray.map(item => `"${(item || '').toString().replace(/"/g, '""')}"`).join(",");
            csvContent += row + "\r\n";
        });

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        const dateStr = new Date().toISOString().slice(0, 10);
        link.setAttribute("download", `propertyguru_leads_${dateStr}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    });

    // Clear Database
    clearBtn.addEventListener('click', () => {
        if (confirm("Permanently delete ALL discovery links and saved agents?")) {
            clearAllAgents().then(() => {
                loadData();
            });
        }
    });

    // Initial Load
    loadData();
});

// Helper to prevent XSS
function escapeHTML(str) {
    if (!str) return '';
    return str.toString().replace(/[&<>'"]/g,
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag])
    );
}
