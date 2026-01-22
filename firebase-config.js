// Firebase Integration & Sync Logic
// NOTE: Replace with your Firebase configuration

const firebaseConfig = {
    apiKey: "YOUR_API_KEY_HERE",
    authDomain: "your-project.firebaseapp.com",
    projectId: "your-project-id",
    storageBucket: "your-project.appspot.com",
    messagingSenderId: "123456789",
    appId: "your-app-id"
};

// Initialize Firebase
let app;
let db;

async function initFirebase() {
    try {
        if (!firebaseConfig.apiKey || firebaseConfig.apiKey === "YOUR_API_KEY_HERE") {
            console.warn('Firebase not configured. Using offline mode only.');
            return false;
        }
        
        const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js");
        const { getFirestore } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
        
        app = initializeApp(firebaseConfig);
        db = getFirestore(app);
        console.log('Firebase initialized');
        return true;
    } catch (error) {
        console.error('Firebase initialization error:', error);
        return false;
    }
}

// Sync single sale to Firebase
async function syncSaleToFirebase(saleData) {
    if (!db) return;
    
    try {
        const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
        
        await setDoc(doc(db, 'sales', saleData.date), {
            ...saleData,
            synced: true,
            lastSynced: new Date().toISOString()
        });
        
        // Update local IndexedDB sync status
        const sale = AppState.salesData.find(s => s.date === saleData.date);
        if (sale) {
            sale.synced = true;
            await saveSale(sale);
        }
        
        console.log('Synced sale:', saleData.date);
    } catch (error) {
        console.error('Sync error:', error);
        // Add to sync queue for retry
        if (!AppState.syncQueue.some(s => s.date === saleData.date)) {
            AppState.syncQueue.push(saleData);
        }
    }
}

// Sync all local sales to Firebase
async function syncAllToFirebase() {
    if (!db) return;
    
    for (const sale of AppState.salesData) {
        if (!sale.synced) {
            await syncSaleToFirebase(sale);
        }
    }
}

// Fetch all sales from Firebase
async function syncFromFirebase() {
    if (!db) return;
    
    try {
        const { collection, query, orderBy, getDocs } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
        
        const q = query(collection(db, 'sales'), orderBy('date', 'desc'));
        const querySnapshot = await getDocs(q);
        
        const updates = [];
        
        querySnapshot.forEach((docSnapshot) => {
            const firebaseSale = docSnapshot.data();
            updates.push(firebaseSale);
        });
        
        // Process updates
        for (const firebaseSale of updates) {
            const localSale = AppState.salesData.find(s => s.date === firebaseSale.date);
            
            // If local doesn't exist or Firebase is newer, update local
            if (!localSale || new Date(firebaseSale.updatedAt) > new Date(localSale.updatedAt)) {
                await saveSale(firebaseSale);
                
                // Update state
                const index = AppState.salesData.findIndex(s => s.date === firebaseSale.date);
                if (index >= 0) {
                    AppState.salesData[index] = firebaseSale;
                } else {
                    AppState.salesData.push(firebaseSale);
                }
            }
        }
        
        // Refresh UI
        renderCurrentTab();
        showToast('Data synced from cloud', 'success');
    } catch (error) {
        console.error('Sync from Firebase error:', error);
    }
}

// Sync settings to Firebase
async function syncSettingsToFirebase(settings) {
    if (!db) return;
    
    try {
        const { doc, setDoc } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
        
        await setDoc(doc(db, 'settings', AppState.deviceId), {
            ...settings,
            deviceId: AppState.deviceId,
            updatedAt: new Date().toISOString()
        });
    } catch (error) {
        console.error('Settings sync error:', error);
    }
}

// Delete sale from Firebase
async function deleteSaleFromFirebase(date) {
    if (!db) return;
    
    try {
        const { doc, deleteDoc } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
        
        await deleteDoc(doc(db, 'sales', date));
    } catch (error) {
        console.error('Delete from Firebase error:', error);
    }
}

// Clear all Firebase data
async function clearFirebaseData() {
    if (!db) return;
    
    try {
        const { collection, getDocs, doc, deleteDoc } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
        
        const querySnapshot = await getDocs(collection(db, 'sales'));
        const deletions = [];
        
        querySnapshot.forEach((docSnapshot) => {
            deletions.push(deleteDoc(doc(db, 'sales', docSnapshot.id)));
        });
        
        await Promise.all(deletions);
        console.log('Firebase data cleared');
    } catch (error) {
        console.error('Clear Firebase error:', error);
    }
}

// Export functions globally
window.initFirebase = initFirebase;
window.syncSaleToFirebase = syncSaleToFirebase;
window.syncAllToFirebase = syncAllToFirebase;
window.syncFromFirebase = syncFromFirebase;
window.syncSettingsToFirebase = syncSettingsToFirebase;
window.deleteSaleFromFirebase = deleteSaleFromFirebase;
window.clearFirebaseData = clearFirebaseData;