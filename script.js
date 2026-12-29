// GitHub's API sees a new commit within about a minute, but allows each visitor
// only 60 requests an hour. The raw file has no such limit, but can be five
// minutes behind (and ignores ?v= tricks), so it is just the backup.
const REPO_API = 'https://api.github.com/repos/davedrave/physical-movie-repo/contents/';
const REPO_RAW = 'https://raw.githubusercontent.com/davedrave/physical-movie-repo/main/';
const API_TIMEOUT_MS = 5000;

// Every section a file may have; each entry's own `type` says which it is
const SECTIONS = ['Movies', 'Shows', 'Games', 'Records'];

const lists = { owned: [], wishlist: [] };
const loadFailed = { owned: false, wishlist: false };
let currentTab = 'owned';

async function fetchText(url, options) {
    // no-cache: check with the server instead of reusing the browser's own copy
    const response = await fetch(url, { cache: 'no-cache', ...options });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.text();
}

async function fetchFile(name) {
    try {
        return await fetchText(REPO_API + name, {
            headers: { Accept: 'application/vnd.github.raw+json' },
            signal: AbortSignal.timeout(API_TIMEOUT_MS)
        });
    } catch (error) {
        console.warn(`GitHub API unavailable for ${name}, using the raw file`, error);
        return fetchText(REPO_RAW + name);
    }
}

async function fetchList(name) {
    const data = jsyaml.load(await fetchFile(name)) || {};
    return SECTIONS.flatMap(section => data[section] || []);
}

async function loadData() {
    // Load both files at once; if one fails the other tab still works
    const [owned, wishlist] = await Promise.allSettled([
        fetchList('movies.yml'),
        fetchList('wishlist.yml')
    ]);

    if (owned.status === 'fulfilled') {
        lists.owned = owned.value;
    } else {
        loadFailed.owned = true;
        console.error('CLI_ERROR: Access Denied to Database', owned.reason);
    }

    if (wishlist.status === 'fulfilled') {
        lists.wishlist = wishlist.value;
    } else {
        loadFailed.wishlist = true;
        console.error('CLI_ERROR: Wishlist unavailable', wishlist.reason);
    }

    updateCounts();
    render();
    loadCovers([...lists.owned, ...lists.wishlist], render);
}

// Escape text before it goes into the table's HTML
function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// The cover, or an empty frame while it loads or when there isn't one
function coverHtml(m) {
    const url = covers.get(coverKey(m));
    const image = url ? `<img src="${esc(url)}" alt="" loading="lazy">` : '';
    return `<div class="cover cover-${esc(kindOf(m))}">${image}</div>`;
}

function displayMedia(items) {
    const tbody = document.getElementById('movie-rows');

    if (loadFailed[currentTab]) {
        tbody.innerHTML = '<tr><td colspan="5" class="loading">ERROR_LOADING_DATA</td></tr>';
        return;
    }

    if (items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="loading">NO_MATCHES</td></tr>';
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
        const note = m.condition
            ? `<span class="condition condition-${esc(m.condition.toLowerCase())}">${esc(m.condition)}</span>`
            : '';

        return `
            <tr>
                <td class="cover-cell">${coverHtml(m)}</td>
                <td class="type-cell">[${esc((m.type || '').toUpperCase())}]</td>
                <td style="color: #888;">${esc(m.year ?? '—')}</td>
                <td style="font-weight: 500;">
                    ${esc(fullTitle)}
                    <span class="type-under">[${esc((m.type || '').toUpperCase())}]</span>
                </td>
                <td class="format-cell">
                    <span class="format-pill ${format.toLowerCase().includes('4k') ? 'tag-4k' : 'tag-blu'}">${esc(format)}</span>
                    ${note}
                </td>
            </tr>
        `;
    }).join('');
}

// Show the current tab, filtered by whatever is in the search box
function render() {
    const term = document.getElementById('search').value.toLowerCase();
    const items = lists[currentTab].filter(m =>
        [m.title, m.artist, m.type, m.format, m.condition, m.year]
            .some(field => field !== undefined && field !== null &&
                String(field).toLowerCase().includes(term))
    );
    displayMedia(items);
}

function updateCounts() {
    for (const tab of ['owned', 'wishlist']) {
        document.getElementById(`count-${tab}`).textContent =
            loadFailed[tab] ? '· !' : `· ${lists[tab].length}`;
    }
}

function setTab(tab, { updateHash = true } = {}) {
    if (!(tab in lists)) tab = 'owned';
    currentTab = tab;

    document.querySelectorAll('.tab').forEach(button => {
        const active = button.dataset.tab === tab;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
    });

    const search = document.getElementById('search');
    search.value = '';
    search.placeholder = tab === 'wishlist' ? 'Search wishlist...' : 'Search collection...';

    // Remember the tab in the address so #wishlist can be bookmarked
    if (updateHash) {
        history.replaceState(null, '', tab === 'owned' ? location.pathname + location.search : '#wishlist');
    }

    render();
}

document.querySelectorAll('.tab').forEach(button => {
    button.addEventListener('click', () => setTab(button.dataset.tab));
});

window.addEventListener('hashchange', () => {
    setTab(location.hash === '#wishlist' ? 'wishlist' : 'owned', { updateHash: false });
});

document.getElementById('search').addEventListener('input', render);

// Open on the tab named in the address, then fetch the data
setTab(location.hash === '#wishlist' ? 'wishlist' : 'owned', { updateHash: false });
document.getElementById('movie-rows').innerHTML =
    '<tr><td colspan="5" class="loading">Fetching latest data...</td></tr>';
loadData();
