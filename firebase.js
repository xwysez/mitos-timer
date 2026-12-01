// =============================================================================
// firebase.js  —  The only file that talks to Firebase
//
// Exposes window.Backend, a promise that resolves to:
//   user()                        current user, once the session is restored
//   onUser(cb) / signIn / signOut
//   watch(name, onData, onError)  live updates of the document mitos/<name>
//   merge(name, data)             change only the given fields
//   replace(name, data)           overwrite the whole document
//   mergeMany([[name, data], …])  several merges that succeed or fail together
//   arrayUnion / arrayRemove / increment
//
// Merging single fields (instead of saving whole documents) is what stops two
// devices from erasing each other's work.
// =============================================================================

window.Backend = (async () => {
    const SDK = 'https://www.gstatic.com/firebasejs/11.0.0/';
    const [appSdk, fs, authSdk] = await Promise.all([
        import(SDK + 'firebase-app.js'),
        import(SDK + 'firebase-firestore.js'),
        import(SDK + 'firebase-auth.js')
    ]);

    const app = appSdk.initializeApp({
        apiKey:            'AIzaSyCQVbMpW5CRZJHLBZmN5yH4uygR7mUSwb4',
        authDomain:        'mitos-pensionne.firebaseapp.com',
        projectId:         'mitos-pensionne',
        storageBucket:     'mitos-pensionne.firebasestorage.app',
        messagingSenderId: '63535680420',
        appId:             '1:63535680420:web:2ab864afc876492f410f31'
    });

    // Keeps a copy on the device, so changes made offline are sent later
    // even if the page is closed and reopened in between.
    const db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() })
    });
    const auth = authSdk.getAuth(app);
    const ref  = name => fs.doc(db, 'mitos', name);

    return {
        async user() { await auth.authStateReady(); return auth.currentUser; },
        onUser:  cb => authSdk.onAuthStateChanged(auth, cb),
        signIn:  (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
        signOut: () => authSdk.signOut(auth),

        watch: (name, onData, onError) => fs.onSnapshot(
            ref(name),
            { includeMetadataChanges: true },
            snap => onData(snap.exists() ? snap.data() : {}, {
                offline: snap.metadata.fromCache,
                pending: snap.metadata.hasPendingWrites
            }),
            onError
        ),
        merge:   (name, data) => fs.setDoc(ref(name), data, { merge: true }),
        replace: (name, data) => fs.setDoc(ref(name), data),
        mergeMany(list) {
            const batch = fs.writeBatch(db);
            list.forEach(([name, data]) => batch.set(ref(name), data, { merge: true }));
            return batch.commit();
        },

        arrayUnion:  fs.arrayUnion,
        arrayRemove: fs.arrayRemove,
        increment:   fs.increment
    };
})();
