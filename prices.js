// =============================================================================
// prices.js  —  Prices page. Saves to the Firestore document mitos/prices:
//   { rooms: { room1: { 3: 300, 8: 650, 12: 950, hourly: 100 }, … } }
// =============================================================================

const FIELDS = [
    ['3', '3 hours'], ['8', '8 hours'], ['12', '12 hours'], ['hourly', 'Extra hour']
];

startPage('prices', (backend, watch) => {
    const form  = document.getElementById('pricesForm');
    const body  = document.getElementById('pricesBody');
    const bar   = document.getElementById('saveBar');
    const edits = {};     // "room1|3" → text typed but not saved yet
    let loaded  = false;
    let saving  = false;

    body.innerHTML = ROOMS.map(room => `
        <tr>
            <th scope="row">${room.name}${room.isPrivate ? ' <span class="tag">Private</span>' : ''}</th>
            ${FIELDS.map(([key, label]) => `
                <td data-label="${label}">
                    <span class="peso-input"><span aria-hidden="true">₱</span><input class="num" type="number" inputmode="decimal" min="0" step="0.01"
                        data-key="${room.id}|${key}" aria-label="${room.name}, ${label}, pesos" disabled></span>
                </td>`).join('')}
        </tr>`).join('');

    const inputs = [...body.querySelectorAll('input')];
    const saved  = key => { const [id, f] = key.split('|'); return pricesFor(id)[f]; };
    const valid  = text => text.trim() !== '' && Number.isFinite(Number(text)) && Number(text) >= 0;

    function refresh() {
        inputs.forEach(input => {
            const key  = input.dataset.key;
            const text = edits[key];
            if (text === undefined) input.value = saved(key);
            input.disabled = !loaded || saving;
            input.parentElement.classList.toggle('is-changed', text !== undefined);
            input.parentElement.classList.toggle('is-bad', text !== undefined && !valid(text));
        });
        const n = Object.keys(edits).length;
        bar.hidden = n === 0;
        document.getElementById('saveText').textContent = `${n} unsaved change${n === 1 ? '' : 's'}`;
        document.getElementById('saveBtn').disabled = document.getElementById('discardBtn').disabled = saving;
    }

    body.addEventListener('input', e => {
        const { key } = e.target.dataset;
        // Invalid number text reads as ''; keep it as an edit so it gets flagged
        if (valid(e.target.value) && Number(e.target.value) === saved(key)) delete edits[key];
        else edits[key] = e.target.value;
        refresh();
    });

    // Typing replaces the old price, and scrolling never changes one by accident
    body.addEventListener('focusin', e => { if (e.target.matches('input')) e.target.select(); });
    body.addEventListener('wheel', e => { if (e.target === document.activeElement) e.target.blur(); }, { passive: true });

    document.getElementById('discardBtn').onclick = () => {
        Object.keys(edits).forEach(k => delete edits[k]);
        refresh();
    };

    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (saving) return;
        const bad = inputs.find(i => edits[i.dataset.key] !== undefined && !valid(edits[i.dataset.key]));
        if (bad) { toast('Every price must be a number, 0 or more.', true); bad.focus(); return; }

        const changes = {};
        Object.entries(edits).forEach(([key, text]) => {
            const [id, field] = key.split('|');
            (changes[id] ||= {})[field] = Number(text);
        });
        if (!Object.keys(changes).length) return;

        const kept = { ...edits };
        const done = () => { Object.keys(kept).forEach(k => delete edits[k]); };
        const write = backend.merge('prices', { rooms: changes });

        // Offline, Firebase keeps the change on this device and sends it later
        if (isOffline()) {
            write.catch(err => toast(explain(err), true));
            done();
            refresh();
            toast('Saved on this device. Other devices get it once you are back online.');
            return;
        }
        saving = true;
        refresh();
        // If the connection drops mid-save, don't leave the page stuck
        const slow = new Promise(resolve => setTimeout(resolve, 10000, 'slow'));
        try {
            const result = await Promise.race([write, slow]);
            if (result === 'slow') write.catch(err => toast(explain(err), true));
            done();
            toast(result === 'slow'
                ? 'Still sending. Other devices get the new prices once the connection recovers.'
                : 'Prices saved.');
        } catch (err) {
            toast(explain(err), true);
        }
        saving = false;
        refresh();
    });

    window.addEventListener('beforeunload', e => {
        if (Object.keys(edits).length) e.preventDefault();
    });

    watch('prices', data => {
        savedPrices = data.rooms || {};
        loaded = true;
        refresh();
    });
});
