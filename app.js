// =============================================================================
// app.js  —  Shared by the Rooms, Prices and Revenue pages
// =============================================================================

// ── Rooms and their starting prices ──────────────────────────────────────────
// These prices are only used until you save new ones on the Prices page.
const LARGE    = { 3: 300, 8: 650, 12: 950,  hourly: 100 };
const SMALL    = { 3: 200, 8: 400, 12: 600,  hourly: 50  };
const PRIVATE  = { 3: 400, 8: 800, 12: 1200, hourly: 150 };
const ROOM8    = { 3: 350, 8: 700, 12: 1050, hourly: 100 };

const ROOMS = [
    { id: 'ren1',   name: 'Ren 1',   isPrivate: true, prices: PRIVATE },
    { id: 'ren2',   name: 'Ren 2',   isPrivate: true, prices: PRIVATE },
    { id: 'room1',  name: 'Room 1',  prices: LARGE },
    { id: 'room2',  name: 'Room 2',  prices: LARGE },
    { id: 'room3',  name: 'Room 3',  prices: SMALL },
    { id: 'room4',  name: 'Room 4',  prices: LARGE },
    { id: 'room5',  name: 'Room 5',  prices: LARGE },
    { id: 'room6',  name: 'Room 6',  prices: SMALL },
    { id: 'room7',  name: 'Room 7',  prices: SMALL },
    { id: 'room8',  name: 'Room 8',  prices: ROOM8 },
    { id: 'room9',  name: 'Room 9',  prices: LARGE },
    { id: 'room10', name: 'Room 10', prices: LARGE },
    { id: 'room11', name: 'Room 11', prices: LARGE },
    { id: 'room12', name: 'Room 12', prices: LARGE }
];
const DURATIONS = [3, 8, 12];
const HOUR      = 3600000;

// Saved prices, filled in from the Firestore document mitos/prices
let savedPrices = {};

function pricesFor(roomId) {
    const room = ROOMS.find(r => r.id === roomId);
    return { ...room.prices, ...(savedPrices[roomId] || {}) };
}

// ── Formatting ───────────────────────────────────────────────────────────────
function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function peso(n) {
    const v = Number(n) || 0;
    const digits = Number.isInteger(v) ? 0 : 2;
    return '₱' + v.toLocaleString('en-PH', { minimumFractionDigits: digits, maximumFractionDigits: 2 });
}
function clock(ts) {
    return ts ? new Date(ts).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', hour12: true }) : '—';
}
function hoursLabel(h) {
    return h ? `${h} hr${h === 1 ? '' : 's'}` : '—';
}

function orderLabel(order) {
    return order.qty > 1 ? `${order.qty} × ${order.name}` : order.name;
}

// ── Header ───────────────────────────────────────────────────────────────────
function buildShell(page) {
    const link = (id, href, label) =>
        `<a href="${href}" ${id === page ? 'aria-current="page"' : ''}>${label}</a>`;
    document.getElementById('shell').innerHTML = `
        <div class="shell-inner">
            <a class="brand" href="index.html">
                <img src="logo.svg" alt="" width="40" height="40">
                <span>Mitos Pensionne</span>
            </a>
            <nav class="nav" aria-label="Main">
                ${link('rooms', 'index.html', 'Rooms')}
                ${link('prices', 'prices.html', 'Prices')}
                ${link('revenue', 'revenue.html', 'Revenue')}
            </nav>
            <div class="shell-end">
                <span class="offline" id="offline" role="status" hidden>Offline</span>
                <button class="btn btn-quiet" id="logoutBtn">Log out</button>
            </div>
        </div>`;
}

const syncStates = {};
function showSync(name, meta) {
    if (name) syncStates[name] = meta;
    // Nothing is shown while connected
    const el = document.getElementById('offline');
    if (el) el.hidden = navigator.onLine;
}
function isOffline() {
    return !navigator.onLine || Object.values(syncStates).some(m => m.offline);
}

// ── Messages ─────────────────────────────────────────────────────────────────
function toast(message, isError = false) {
    let box = document.getElementById('toasts');
    if (!box) {
        box = document.createElement('div');
        box.id = 'toasts';
        box.setAttribute('role', 'status');
        document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className   = 'toast' + (isError ? ' is-error' : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), isError ? 8000 : 3500);
}

function explain(err) {
    console.error(err);
    if (err?.code === 'permission-denied') {
        return 'Firebase refused this. Check that your Firestore rules allow signed-in users to use the "mitos" collection.';
    }
    if (err?.code === 'resource-exhausted' || /exceeds the maximum/.test(err?.message || '')) {
        return 'Firebase storage limit reached, so this was not saved.';
    }
    return 'Could not save: ' + (err?.message || 'unknown error');
}

// Asks a question. Resolves true if confirmed. `body` is trusted HTML.
function ask({ title, body, yes, danger = false, typeWord = '' }) {
    return new Promise(resolve => {
        const d = document.createElement('dialog');
        d.className = 'dialog';
        d.innerHTML = `
            <form method="dialog">
                <h2>${esc(title)}</h2>
                <div class="dialog-body">${body}</div>
                ${typeWord ? `<label class="field">Type ${esc(typeWord)} to confirm
                    <input class="input" name="word" autocomplete="off"></label>` : ''}
                <div class="dialog-actions">
                    <button class="btn" value="no" formnovalidate type="button" data-no>Cancel</button>
                    <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" value="yes">${esc(yes)}</button>
                </div>
            </form>`;
        document.body.appendChild(d);
        const ok = d.querySelector('[value=yes]');
        if (typeWord) {
            ok.disabled = true;
            d.querySelector('[name=word]').addEventListener('input', e => {
                ok.disabled = e.target.value.trim().toUpperCase() !== typeWord;
            });
        }
        d.querySelector('[data-no]').onclick = () => d.close('no');
        d.querySelector('form').addEventListener('submit', () => resolve(true));
        d.addEventListener('close', () => { d.remove(); resolve(false); });
        d.showModal();
    });
}

// ── Page start: checks the login, then hands over the backend ────────────────
async function startPage(page, run) {
    buildShell(page);
    let backend;
    try {
        backend = await window.Backend;
        if (!await backend.user()) { location.replace('login.html'); return; }
    } catch (err) {
        console.error(err);
        document.body.classList.add('ready');
        document.querySelector('main').innerHTML =
            '<div class="empty"><h2>Could not connect</h2><p>Check your internet connection, then reload this page.</p></div>';
        return;
    }

    backend.onUser(user => { if (!user) location.replace('login.html'); });
    document.getElementById('logoutBtn').onclick = async () => {
        if (Object.values(syncStates).some(m => m.pending)) {
            const go = await ask({
                title: 'Some changes are still saving',
                body:  '<p>They will finish sending after you log in again on this device.</p>',
                yes:   'Log out anyway'
            });
            if (!go) return;
        }
        backend.signOut();
    };
    window.addEventListener('online',  () => showSync());
    window.addEventListener('offline', () => showSync());

    const watch = (name, cb) => backend.watch(
        name,
        (data, meta) => { showSync(name, meta); cb(data, meta); },
        err => toast(explain(err), true)
    );
    document.body.classList.add('ready');
    run(backend, watch);
}
