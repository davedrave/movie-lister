// Cover art, looked up on Wikipedia from each entry's title, year and type.
// Nothing to maintain when the lists change: new entries are found the same way.
const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const COVER_CACHE_KEY = 'covers-v1';
const COVER_CACHE_DAYS = 30;
const TITLES_PER_REQUEST = 50; // Wikipedia's limit

// Entries whose Wikipedia article can't be worked out from the title
const ARTICLE_OVERRIDES = {
    'Blade Runner: The Final Cut': 'Blade Runner',
    'Leon: The Professional': 'Léon: The Professional',
    'Terminator 2: Judgement Day': 'Terminator 2: Judgment Day',
    '1962-1966': '1962–1966'
};

// What the article's short description must say for it to be the right thing
const KIND_PATTERNS = {
    movie: /film/i,
    show: /television|\btv\b|series|sitcom|episode/i,
    game: /video game/i,
    record: /album|soundtrack/i
};

const covers = new Map();

function kindOf(m) {
    return String(m.type || '').toLowerCase();
}

function coverKey(m) {
    return [kindOf(m), m.title, m.artist, m.year].join('|');
}

// Article names to try, most specific first
function articleCandidates(m) {
    const title = String(m.title);
    const override = ARTICLE_OVERRIDES[title];
    if (override) return [override];

    switch (kindOf(m)) {
        case 'movie':
            return [`${title} (${m.year} film)`, `${title} (film)`, title];
        case 'show':
            return [
                `${title} (TV series)`,
                `${title} (miniseries)`,
                title,
                // "The Royle Family: The New Sofa" falls back to the show itself
                ...(title.includes(':') ? [title.split(':')[0]] : [])
            ];
        case 'game':
            return [`${title} (${m.year} video game)`, `${title} (video game)`, title];
        case 'record':
            return [`${title} (${m.artist} album)`, `${title} (album)`, title];
        default:
            return [];
    }
}

// Guard against same-named articles: better no cover than the wrong one
function isRightArticle(m, page) {
    const description = page.description || '';
    const kind = kindOf(m);
    if (!KIND_PATTERNS[kind]?.test(description)) return false;
    if (kind === 'show') return true; // the year is the season's, not the show's

    const year = description.match(/\b(?:19|20)\d\d\b/);
    if (year && m.year && Math.abs(Number(year[0]) - m.year) > 1) return false;

    const by = description.match(/\bby (.+)$/);
    if (kind === 'record' && by && m.artist &&
        !by[1].toLowerCase().includes(String(m.artist).toLowerCase())) return false;

    return true;
}

// Returns a Map from each requested title to its article
async function fetchArticles(titles) {
    const params = new URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        origin: '*',
        redirects: '1',
        prop: 'pageimages|description',
        piprop: 'thumbnail',
        pithumbsize: '250',
        pilimit: '50',
        pilicense: 'any', // posters and sleeves are non-free images
        titles: titles.join('|')
    });
    const response = await fetch(`${WIKI_API}?${params}`);
    if (!response.ok) throw new Error(`HTTP ${response.status} from Wikipedia`);
    const { query = {}, error } = await response.json();
    if (error) throw new Error(error.info);

    const renamed = new Map([...(query.normalized || []), ...(query.redirects || [])]
        .map(({ from, to }) => [from, to]));
    const pages = new Map((query.pages || []).map(page => [page.title, page]));

    return new Map(titles.map(title => {
        let name = title;
        for (let hops = 0; renamed.has(name) && hops < 5; hops++) name = renamed.get(name);
        return [title, pages.get(name)];
    }));
}

function readCoverCache() {
    try {
        const cache = JSON.parse(localStorage.getItem(COVER_CACHE_KEY));
        const age = Date.now() - cache.savedAt;
        if (age < COVER_CACHE_DAYS * 24 * 60 * 60 * 1000) return cache;
    } catch { /* nothing saved yet, or storage is off */ }
    return { savedAt: Date.now(), urls: {} };
}

// Fill `covers` for every item, calling onUpdate whenever more are ready
async function loadCovers(items, onUpdate) {
    const cache = readCoverCache();
    const pending = new Map();
    for (const m of items) {
        const key = coverKey(m);
        if (cache.urls[key]) covers.set(key, cache.urls[key]);
        else pending.set(key, { item: m, candidates: articleCandidates(m) });
    }
    if (covers.size) onUpdate();

    // Each round tries the next candidate for whatever is still missing
    for (let round = 0; pending.size; round++) {
        for (const [key, { candidates }] of pending) {
            if (!candidates[round]) pending.delete(key);
        }
        const titles = [...new Set([...pending.values()].map(p => p.candidates[round]))];
        const batches = [];
        for (let i = 0; i < titles.length; i += TITLES_PER_REQUEST) {
            batches.push(titles.slice(i, i + TITLES_PER_REQUEST));
        }

        // One request at a time, as Wikipedia asks; if it refuses, try again next visit
        const articles = new Map();
        let failed = false;
        for (const batch of batches) {
            try {
                (await fetchArticles(batch)).forEach((page, title) => articles.set(title, page));
            } catch (error) {
                console.error('CLI_ERROR: Cover lookup failed', error);
                failed = true;
                break;
            }
        }

        for (const [key, { item, candidates }] of pending) {
            const page = articles.get(candidates[round]);
            if (page?.thumbnail && isRightArticle(item, page)) {
                covers.set(key, page.thumbnail.source);
                cache.urls[key] = page.thumbnail.source;
                pending.delete(key);
            }
        }
        onUpdate();
        if (failed) break;
    }

    try {
        localStorage.setItem(COVER_CACHE_KEY, JSON.stringify(cache));
    } catch { /* storage is off or full; look them up again next time */ }
}
