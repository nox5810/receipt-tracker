const DB_NAME = 'ReceiptTrackerDB';
const DB_VERSION = 1;
const STORE_RECEIPTS = 'receipts';

let db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains(STORE_RECEIPTS)) {
        const store = d.createObjectStore(STORE_RECEIPTS, { keyPath: 'id', autoIncrement: true });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('yearMonth', 'yearMonth', { unique: false });
        store.createIndex('year', 'year', { unique: false });
      }
    };
    req.onsuccess = (e) => { db = e.target.result; resolve(db); };
    req.onerror = (e) => reject(e.target.error);
  });
}

function saveReceipt(receipt) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
    const store = tx.objectStore(STORE_RECEIPTS);
    const req = receipt.id ? store.put(receipt) : store.add(receipt);
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function deleteReceipt(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
    const store = tx.objectStore(STORE_RECEIPTS);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = (e) => reject(e.target.error);
  });
}

function getAllReceipts() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, 'readonly');
    const store = tx.objectStore(STORE_RECEIPTS);
    const req = store.getAll();
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function getReceiptsByDate(date) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, 'readonly');
    const store = tx.objectStore(STORE_RECEIPTS);
    const index = store.index('date');
    const req = index.getAll(date);
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function getReceiptsByYearMonth(yearMonth) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, 'readonly');
    const store = tx.objectStore(STORE_RECEIPTS);
    const index = store.index('yearMonth');
    const req = index.getAll(yearMonth);
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function getReceiptsByYear(year) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, 'readonly');
    const store = tx.objectStore(STORE_RECEIPTS);
    const index = store.index('year');
    const req = index.getAll(year);
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}
