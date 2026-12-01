// =============================================================================
// script.js  —  Rooms page
// =============================================================================

let backend  = null;
let rooms    = {};      // live copy of mitos/rooms
let loaded   = false;
let filter   = 'all';
let ordersId = null;    // room whose orders are open
const drafts = {};      // start time / duration picked but not started yet

const SOON = 15 * 60000;

const STATUS = {
    available: 'Available',
    occupied:  'Occupied',
    soon:      'Ending soon',
    over:      'Time up',
    dirty:     'Needs cleaning'
};
const FILTERS = {
    all:       ['All',            () => true],
    available: ['Available',      s => s === 'available'],
    occupied:  ['Occupied',       s => s === 'occupied' || s === 'soon' || s === 'over'],
    over:      ['Time up',        s => s === 'over'],
    dirty:     ['Needs cleaning', s => s === 'dirty']
};

const tileEl     = id => document.querySelector(`[data-room="${id}"]`);
const isOccupied = r => !!(r?.startTime && r?.endTime);

function statusOf(id) {
    const r = rooms[id] || {};
    if (isOccupied(r)) {
        const left = r.endTime - Date.now();
        return left <= 0 ? 'over' : left <= SOON ? 'soon' : 'occupied';
    }
    return r.isDirty ? 'dirty' : 'available';
}

// ── Money ────────────────────────────────────────────────────────────────────
// The package price covers the whole stay; only hours added with +1 hour cost
// extra. Prices are the ones in effect when the guest checked in.
function roomCost(id) {
    const r = rooms[id];
    return (r.basePrice ?? pricesFor(id)[r.selectedDuration || 3]) + (r.addedHoursCost || 0);
}
function ordersTotal(id) {
    return (rooms[id]?.notes || []).reduce((sum, n) => sum + (n.price || 0), 0);
}

// ── Saving ───────────────────────────────────────────────────────────────────
// The screen updates right away through the live listener, so nothing here
// needs to wait for the internet.
function patchRoom(id, fields) {
    return backend.merge('rooms', { data: { [id]: fields } })
        .catch(err => toast(explain(err), true));
}

// ── Start time ───────────────────────────────────────────────────────────────
// A typed time means the closest one to now: 11:30 PM typed at 12:15 AM is last night.
function closestTime(hhmm, now = Date.now()) {
    const [h, m] = hhmm.split(':').map(Number);
    return [-1, 0, 1].map(offset => {
        const d = new Date(now);
        d.setDate(d.getDate() + offset);
        d.setHours(h, m, 0, 0);
        return d.getTime();
    }).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
}

// ── Actions ──────────────────────────────────────────────────────────────────
function startRoom(id) {
    const { time, hours } = drafts[id] || {};
    if (isOccupied(rooms[id])) return;
    if (!time)  { toast('Enter a start time first.', true); tileEl(id).querySelector('.time-input').focus(); return; }
    if (!hours) { toast('Choose 3, 8 or 12 hours first.', true); return; }

    const price = pricesFor(id);
    const start = closestTime(time);
    delete drafts[id];
    patchRoom(id, {
        sessionId:        `${id}-${Date.now()}`,
        startTime:        start,
        endTime:          start + hours * HOUR,
        duration:         hours,
        selectedDuration: hours,
        basePrice:        price[hours],
        hourlyRate:       price.hourly,
        addedHoursCost:   0
    });
}

function addHour(id) {
    const r = rooms[id];
    if (!isOccupied(r)) return;
    const rate = r.hourlyRate ?? pricesFor(id).hourly;
    patchRoom(id, {
        endTime:        backend.increment(HOUR),
        duration:       backend.increment(1),
        addedHoursCost: backend.increment(rate)
    });
    toast(`Added 1 hour (${peso(rate)}) to ${ROOMS.find(x => x.id === id).name}.`);
}

const sessionKey = id => rooms[id]?.sessionId || `${id}-${rooms[id]?.startTime}`;

async function checkOut(id) {
    const name = ROOMS.find(x => x.id === id).name;
    const key  = sessionKey(id);
    const row  = (label, value, cls = '') => `<div class="bill-row ${cls}"><span>${label}</span><span>${value}</span></div>`;
    const r    = rooms[id];
    const ok   = await ask({
        title: `Check out ${name}?`,
        body:  `<div class="bill">
            ${row(`Room, ${hoursLabel(r.duration)}`, peso(roomCost(id)))}
            ${(r.notes || []).map(n => row(esc(orderLabel(n)), peso(n.price))).join('')}
            ${row('Total', peso(roomCost(id) + ordersTotal(id)), 'is-total')}
        </div>`,
        yes: 'Check out'
    });
    if (!ok) return;

    // Another device may have changed this room while the question was open
    if (!isOccupied(rooms[id]) || sessionKey(id) !== key) {
        toast(`${name} was already checked out on another device.`, true);
        return;
    }

    const now    = rooms[id];
    const cost   = roomCost(id);
    const orders = ordersTotal(id);
    const entry  = {
        id:          key,   // same on every device, so a session is never counted twice
        roomId:      id,
        roomName:    name,
        timeIn:      now.startTime,
        timeOut:     Date.now(),
        duration:    now.duration ?? null,
        roomCost:    cost,
        orders:      (now.notes || []).map(n => ({ name: n.name, qty: n.qty ?? 1, unitPrice: n.unitPrice ?? n.price, price: n.price })),
        ordersTotal: orders,
        totalBill:   cost + orders
    };

    // Saving the sale and freeing the room happen together or not at all
    backend.mergeMany([
        ['revenue', { entries: backend.arrayUnion(entry) }],
        ['rooms', { data: { [id]: {
            sessionId: null, startTime: null, endTime: null, duration: null,
            selectedDuration: null, basePrice: null, hourlyRate: null,
            addedHoursCost: 0, notes: [], isDirty: true
        } } }]
    ]).catch(err => toast(explain(err), true));
    toast(`${name} checked out. ${peso(entry.totalBill)} added to revenue. The room now needs cleaning.`);
}

async function resetRooms() {
    const busy = ROOMS.filter(r => isOccupied(rooms[r.id])).length;
    const ok = await ask({
        title: 'Reset all rooms?',
        body:  `<p>This clears every timer, order and cleaning status.${busy
            ? ` <strong>${busy} occupied room${busy === 1 ? '' : 's'} will be cleared without being added to revenue.</strong>` : ''}
            </p><p>Your revenue log is kept.</p>`,
        yes: 'Reset rooms',
        danger: true
    });
    if (!ok) return;
    Object.keys(drafts).forEach(k => delete drafts[k]);
    backend.replace('rooms', { data: {} }).catch(err => toast(explain(err), true));
}

// ── Orders ───────────────────────────────────────────────────────────────────
// Each order is { id, name, qty, unitPrice, price }, where price is the line
// total (qty × unitPrice). Orders saved before quantities existed only have price.
const lineTotal = (qty, unitPrice) => Math.round(qty * unitPrice * 100) / 100;

function focusQty() {
    const el = document.getElementById('orderQty');
    el.focus();
    el.select();
}

function openOrders(id) {
    ordersId = id;
    document.getElementById('ordersRoom').textContent = ROOMS.find(r => r.id === id).name;
    document.getElementById('orderForm').reset();
    showOrderError('');
    renderOrders();
    document.getElementById('ordersDialog').showModal();
    focusQty();
}

function renderOrders() {
    if (!ordersId) return;
    const notes = rooms[ordersId]?.notes || [];
    document.getElementById('ordersList').innerHTML = notes.length
        ? notes.map(n => `
            <li>
                <span class="order-name">${esc(orderLabel(n))}${n.qty > 1 ? `<small>${peso(n.unitPrice)} each</small>` : ''}</span>
                <span class="num">${peso(n.price)}</span>
                <button class="btn btn-quiet" data-order="${esc(n.id)}" aria-label="Remove ${esc(n.name)}">Remove</button>
            </li>`).join('')
        : '<li class="orders-empty">No orders yet.</li>';
    document.getElementById('ordersTotal').textContent = peso(ordersTotal(ordersId));
}

function addOrder(e) {
    e.preventDefault();
    const qtyEl   = document.getElementById('orderQty');
    const nameEl  = document.getElementById('orderName');
    const priceEl = document.getElementById('orderPrice');
    const qty       = Number(qtyEl.value);
    const name      = nameEl.value.trim();
    const unitPrice = priceEl.value === '' ? 0 : Number(priceEl.value);
    if (!Number.isInteger(qty) || qty < 1) { showOrderError('Enter a quantity of 1 or more.', qtyEl); return; }
    if (!name) { showOrderError('Enter a product name.', nameEl); return; }
    // An unreadable number also comes back as '', so it is told apart from a blank price
    if (priceEl.validity.badInput || !Number.isFinite(unitPrice) || unitPrice < 0) { showOrderError('Enter a price of 0 or more.', priceEl); return; }
    patchRoom(ordersId, {
        notes: backend.arrayUnion({ id: Date.now(), name, qty, unitPrice, price: lineTotal(qty, unitPrice) })
    });
    e.target.reset();
    showOrderError('');
    focusQty();
}

// Shown inside the dialog, because toasts are hidden behind it
function showOrderError(message, el) {
    const box = document.getElementById('orderError');
    box.textContent = message;
    box.hidden = !message;
    el?.focus();
}

function removeOrder(orderId) {
    const note = (rooms[ordersId]?.notes || []).find(n => String(n.id) === orderId);
    if (note) patchRoom(ordersId, { notes: backend.arrayRemove(note) });
}

// ── Drawing ──────────────────────────────────────────────────────────────────
const LIST_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>`;

function tileBody(room, status, r) {
    const price = pricesFor(room.id);
    const count = (r.notes || []).length;
    const orders = `<button class="btn" data-action="orders">Orders${count ? ` <span class="count">${count}</span>` : ''}</button>`;

    if (isOccupied(r)) {
        const extra = ordersTotal(room.id);
        return `
            <div class="timer" role="timer"><span class="timer-value num"></span><span class="timer-note"></span></div>
            <div class="bar"><span></span></div>
            <div class="stay"><span>${clock(r.startTime)}</span><span>${hoursLabel(r.duration)}</span><span>${clock(r.endTime)}</span></div>
            <div class="cost">
                <strong class="num">${peso(roomCost(room.id) + extra)}</strong>
                <span>${extra ? `Room ${peso(roomCost(room.id))}, orders ${peso(extra)}` : 'Room only'}</span>
            </div>
            <div class="actions">
                <button class="btn" data-action="hour">+1 hour <span class="sub">${peso(r.hourlyRate ?? price.hourly)}</span></button>
                ${orders}
                <button class="btn btn-primary wide" data-action="checkout">Check out</button>
            </div>`;
    }
    if (status === 'dirty') {
        return `
            <div class="actions"><button class="btn btn-primary wide" data-action="dirty">Mark clean</button></div>`;
    }
    const draft = drafts[room.id] || {};
    return `
        <div class="durations" role="group" aria-label="Duration">
            ${DURATIONS.map(h => `
                <button data-action="duration" data-hours="${h}" aria-pressed="${draft.hours === h}">
                    <span>${h} hrs</span><strong class="num">${peso(price[h])}</strong>
                </button>`).join('')}
        </div>
        <div class="rate-line">Extra hour ${peso(price.hourly)}</div>
        <label class="field">Start time
            <input class="input time-input" type="time" value="${esc(draft.time || '')}">
        </label>
        <div class="actions">${orders}<button class="btn btn-primary" data-action="start">Start</button></div>`;
}

function renderTile(room) {
    const r      = rooms[room.id] || {};
    const status = statusOf(room.id);
    const el     = tileEl(room.id);
    const focused = el.contains(document.activeElement) ? document.activeElement.dataset.action : null;

    el.dataset.status = status;
    el.innerHTML = `
        <div class="tile-head">
            <div class="tile-name">
                <h2>${room.name}${room.isPrivate ? ' <span class="tag">Private</span>' : ''}</h2>
                ${status === 'dirty' ? '' : `<button class="list-btn" data-action="list" title="Add products" aria-label="Add products to ${room.name}">${LIST_ICON}</button>`}
            </div>
            <span class="status">${STATUS[status]}</span>
        </div>
        ${tileBody(room, status, r)}
        ${status === 'available' ? '<button class="clean-toggle" data-action="dirty">Mark as needs cleaning</button>' : ''}`;
    if (focused) el.querySelector(`[data-action="${focused}"]`)?.focus();
    tick(room.id);
}

function tick(id) {
    const r = rooms[id];
    if (!isOccupied(r)) return;
    const el    = tileEl(id);
    const now   = Date.now();
    const early = now < r.startTime;
    const ms    = early ? r.startTime - now : Math.abs(r.endTime - now);
    const s     = Math.floor(ms / 1000);
    const text  = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(v => String(v).padStart(2, '0')).join(':');
    el.querySelector('.timer-value').textContent = text;
    el.querySelector('.timer-note').textContent  = early ? 'until start' : now >= r.endTime ? 'past checkout' : 'left';
    const done = Math.min(1, Math.max(0, (now - r.startTime) / (r.endTime - r.startTime)));
    el.querySelector('.bar span').style.transform = `scaleX(${done})`;
}

function renderFilters() {
    const states = ROOMS.map(r => [statusOf(r.id), rooms[r.id] || {}]);
    document.getElementById('filters').innerHTML = Object.entries(FILTERS).map(([key, [label, test]]) => `
        <button data-filter="${key}" aria-pressed="${filter === key}">
            ${label} <span class="num">${states.filter(([s, r]) => test(s, r)).length}</span>
        </button>`).join('');
    ROOMS.forEach((r, i) => { tileEl(r.id).hidden = !FILTERS[filter][1](...states[i]); });
}

function renderAll() {
    if (!loaded) return;
    ROOMS.forEach(renderTile);
    renderFilters();
    renderOrders();
}

function everySecond() {
    if (!loaded) return;
    let changed = false;
    ROOMS.forEach(room => {
        if (tileEl(room.id).dataset.status !== statusOf(room.id)) { renderTile(room); changed = true; }
        else tick(room.id);
    });
    if (changed) renderFilters();
}

// ── Start ────────────────────────────────────────────────────────────────────
startPage('rooms', (be, watch) => {
    backend = be;
    const grid = document.getElementById('rooms');
    grid.innerHTML = ROOMS.map(r => `<article class="tile" data-room="${r.id}"><div class="skeleton"></div></article>`).join('');

    const signature = id => JSON.stringify([rooms[id] || {}, pricesFor(id)]);
    let last = {};
    const update = () => {
        if (!loaded) return;
        // Redraw only rooms that changed, so typing in another room isn't interrupted
        ROOMS.forEach(room => {
            const sig = signature(room.id);
            if (last[room.id] !== sig) { last[room.id] = sig; renderTile(room); }
        });
        renderFilters();
        renderOrders();
    };
    watch('rooms',  data => { rooms = data.data || {}; loaded = true; update(); });
    watch('prices', data => { savedPrices = data.rooms || {}; update(); });

    grid.addEventListener('click', e => {
        const btn  = e.target.closest('[data-action]');
        const tile = e.target.closest('[data-room]');
        if (!btn || !tile || !loaded) return;
        const id = tile.dataset.room;
        switch (btn.dataset.action) {
            case 'duration': {
                (drafts[id] ||= {}).hours = Number(btn.dataset.hours);
                tile.querySelectorAll('[data-hours]').forEach(b => b.setAttribute('aria-pressed', b === btn));
                break;
            }
            case 'start':    startRoom(id); break;
            case 'hour':     addHour(id); break;
            case 'checkout': checkOut(id); break;
            case 'list':
            case 'orders':   openOrders(id); break;
            case 'dirty':    patchRoom(id, { isDirty: !rooms[id]?.isDirty }); break;
        }
    });
    grid.addEventListener('input', e => {
        if (e.target.matches('.time-input')) {
            (drafts[e.target.closest('[data-room]').dataset.room] ||= {}).time = e.target.value;
        }
    });
    document.getElementById('filters').addEventListener('click', e => {
        const btn = e.target.closest('[data-filter]');
        if (!btn || !loaded) return;
        filter = btn.dataset.filter;
        renderFilters();
    });
    document.getElementById('resetBtn').onclick = () => { if (loaded) resetRooms(); };

    const dialog = document.getElementById('ordersDialog');
    dialog.addEventListener('close', () => { ordersId = null; });
    document.getElementById('ordersClose').onclick = () => dialog.close();
    document.getElementById('orderForm').addEventListener('submit', addOrder);
    document.getElementById('ordersList').addEventListener('click', e => {
        const btn = e.target.closest('[data-order]');
        if (btn) removeOrder(btn.dataset.order);
    });

    setInterval(everySecond, 1000);
});
