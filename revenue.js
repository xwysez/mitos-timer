// =============================================================================
// revenue.js  —  Revenue page. Reads the Firestore document mitos/revenue
// =============================================================================

startPage('revenue', (backend, watch) => {
    let entries = [];
    let loaded  = false;

    const sum = (list, field) => list.reduce((s, e) => s + (e[field] || 0), 0);
    const day = ts => new Date(ts).toLocaleDateString('en-PH', {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });

    function row(e) {
        const orders = e.orders || [];
        const line = `
            <span class="rev-room">${esc(e.roomName)}</span>
            <span class="rev-time">${clock(e.timeIn)} to ${clock(e.timeOut)}<small>${hoursLabel(e.duration)}${
                orders.length ? `, ${orders.length} order${orders.length === 1 ? '' : 's'}` : ''}</small></span>
            <strong class="rev-total num">${peso(e.totalBill)}</strong>`;
        if (!orders.length) return `<li class="rev-row"><div class="rev-line">${line}</div></li>`;
        return `<li class="rev-row"><details>
            <summary class="rev-line">${line}</summary>
            <div class="bill">
                <div class="bill-row"><span>Room</span><span>${peso(e.roomCost)}</span></div>
                ${orders.map(o => `<div class="bill-row"><span>${esc(orderLabel(o))}</span><span>${peso(o.price)}</span></div>`).join('')}
                <div class="bill-row is-total"><span>Total</span><span>${peso(e.totalBill)}</span></div>
            </div>
        </details></li>`;
    }

    function render() {
        document.getElementById('statRevenue').textContent  = peso(sum(entries, 'totalBill'));
        document.getElementById('statRooms').textContent    = peso(sum(entries, 'roomCost'));
        document.getElementById('statOrders').textContent   = peso(sum(entries, 'ordersTotal'));
        document.getElementById('statSessions').textContent = entries.length;

        const days = new Map();
        entries.forEach(e => {
            const key = day(e.timeOut);
            if (!days.has(key)) days.set(key, []);
            days.get(key).push(e);
        });
        document.getElementById('revenueList').innerHTML = entries.length
            ? [...days].map(([label, list]) => `
                <section class="rev-day">
                    <h2><span>${label}</span><span class="num">${peso(sum(list, 'totalBill'))}</span></h2>
                    <ul>${list.map(row).join('')}</ul>
                </section>`).join('')
            : '<div class="empty"><h2>No sessions yet</h2><p>Rooms you check out will be listed here.</p></div>';
    }

    watch('revenue', data => {
        // Keyed by id, so a session checked out on two devices is counted once
        const unique = new Map((data.entries || []).map(e => [e.id, e]));
        const next   = [...unique.values()].sort((a, b) => b.timeOut - a.timeOut);
        const same   = loaded && JSON.stringify(next) === JSON.stringify(entries);
        entries = next;
        loaded  = true;
        if (!same) render();
    });

    document.getElementById('clearBtn').onclick = async () => {
        if (!loaded || !entries.length) { toast('There is nothing to clear.'); return; }
        const ok = await ask({
            title: 'Clear the revenue log?',
            body:  `<p>This permanently deletes ${entries.length} session${entries.length === 1 ? '' : 's'} worth ${peso(sum(entries, 'totalBill'))} on every device. It cannot be undone.</p>`,
            yes: 'Clear log', danger: true, typeWord: 'CLEAR'
        });
        if (ok) backend.replace('revenue', { entries: [] }).catch(err => toast(explain(err), true));
    };
});
