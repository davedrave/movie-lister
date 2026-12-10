let allMedia = [];
const DATA_URL = 'https://raw.githubusercontent.com/davedrave/physical-movie-repo/main/movies.yml?v=' + Date.now();

async function loadData() {
    try {
        const response = await fetch(DATA_URL);
        const text = await response.text();
        
        // Use js-yaml to parse the text
        const data = jsyaml.load(text);
        
        // Merge every section into one array; each entry's own `type`
        // (Movie, Show, Game, Record) says which is which
        allMedia = [
            ...(data.Movies || []),
            ...(data.Shows || []),
            ...(data.Games || []),
            ...(data.Records || [])
        ];
        
        displayMedia(allMedia);
    } catch (error) {
        console.error('CLI_ERROR: Access Denied to Database', error);
        document.getElementById('movie-rows').innerHTML = '<tr><td colspan="4">ERROR_LOADING_DATA</td></tr>';
    }
}

// Escape text before it goes into the table's HTML
function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function displayMedia(items) {
    const tbody = document.getElementById('movie-rows');

    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="loading">NO_MATCHES</td></tr>';
        return;
    }

    tbody.innerHTML = items.map(m => {
        // Numbered seasons read "[Season 2]"; anything else (e.g. "Miniseries") as-is
        let seasonSuffix = '';
        if (m.season !== undefined && m.season !== null) {
            seasonSuffix = typeof m.season === 'number'
                ? ` [Season ${m.season}]`
                : ` [${m.season}]`;
        }

        // Records show their artist before the album title
        const artistPrefix = m.artist ? `${m.artist} — ` : '';
        const fullTitle = `${artistPrefix}${m.title}${seasonSuffix}`;

        const format = m.format || '';
        const condition = m.condition
            ? `<span class="condition condition-${esc(m.condition.toLowerCase())}">${esc(m.condition)}</span>`
            : '';

        return `
            <tr>
                <td class="type-cell">[${esc((m.type || '').toUpperCase())}]</td>
                <td style="color: #888;">${esc(m.year ?? '—')}</td>
                <td style="font-weight: 500;">${esc(fullTitle)}</td>
                <td>
                    <span class="format-pill ${format.toLowerCase().includes('4k') ? 'tag-4k' : 'tag-blu'}">${esc(format)}</span>
                    ${condition}
                </td>
            </tr>
        `;
    }).join('');
}

// Search logic: matches title, artist, type, format, condition or year
document.getElementById('search').addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    const filtered = allMedia.filter(m =>
        [m.title, m.artist, m.type, m.format, m.condition, m.year]
            .some(field => field !== undefined && field !== null &&
                String(field).toLowerCase().includes(term))
    );
    displayMedia(filtered);
});

loadData();
