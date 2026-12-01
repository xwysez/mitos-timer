// =============================================================================
// login.js  —  Login page
// =============================================================================

const FIREBASE_EMAIL = 'brutaslouise@gmail.com';

const ERROR_MESSAGES = {
    'auth/invalid-credential':     'Wrong password. Please try again.',
    'auth/wrong-password':         'Wrong password. Please try again.',
    'auth/user-not-found':         'Account not found. Check Firebase Console, Authentication, Users.',
    'auth/too-many-requests':      'Too many failed attempts. Wait a few minutes and try again.',
    'auth/operation-not-allowed':  'Email/password sign-in is off. Turn it on in Firebase Console, Authentication, Sign-in method.',
    'auth/network-request-failed': 'No connection. Check your internet and try again.'
};

const errorEl = document.getElementById('errorMessage');
const btn     = document.getElementById('loginBtn');

function showError(msg) {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
}

window.Backend
    .then(b => b.onUser(user => { if (user) location.replace('index.html'); }))
    .catch(err => { console.error(err); showError('Could not connect. Check your internet and reload.'); });

document.getElementById('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    showError('');
    const password = document.getElementById('password').value;
    if (!password) { showError('Enter your password.'); return; }

    btn.disabled = true;
    btn.textContent = 'Logging in…';
    try {
        await (await window.Backend).signIn(FIREBASE_EMAIL, password);
        // the onUser listener above opens the Rooms page
    } catch (err) {
        console.error(err);
        btn.disabled = false;
        btn.textContent = 'Log in';
        showError(ERROR_MESSAGES[err.code] || 'Could not log in: ' + (err.code || err.message));
    }
});
