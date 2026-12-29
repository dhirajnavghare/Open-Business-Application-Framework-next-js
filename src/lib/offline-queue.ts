"use client";

/**
 * Lightweight IndexedDB offline queue for Logistics trip expenses / driver bhatta.
 * - Scoped by `tenantId` & `userId` to prevent cross-user leakage on shared devices.
 * - Always closes IDBDatabase handles so logout `deleteDatabase()` is never blocked.
 * - Uses UUID idempotency keys so retries never create duplicate ledger rows.
 */
export type OfflineExpenseRecord = {
  idempotencyKey: string;
  tenantId: string;
  userId: string;
  expenseType: "DIESEL" | "TOLL" | "DRIVER_BHATTA" | "REPAIR" | "LOADING" | "MISC";
  amount: number;
  location: string;
  notes: string;
  queuedAt: string;
};

const DB_NAME = "obaf_offline_db";
const STORE_NAME = "trip_expenses";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "idempotencyKey" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineExpense(item: OfflineExpenseRecord): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Offline save aborted"));
    });
  } finally {
    db.close();
  }
}

export async function listOfflineExpenses(scope?: {
  tenantId: string;
  userId: string;
}): Promise<OfflineExpenseRecord[]> {
  const db = await openDb();
  try {
    const all = await new Promise<OfflineExpenseRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result ?? []) as OfflineExpenseRecord[]);
      req.onerror = () => reject(req.error);
    });
    if (!scope) return all;
    return all.filter((r) => r.tenantId === scope.tenantId && r.userId === scope.userId);
  } finally {
    db.close();
  }
}

export async function removeOfflineExpense(idempotencyKey: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(idempotencyKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Offline delete aborted"));
    });
  } finally {
    db.close();
  }
}

export async function clearOfflineExpensesDb(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}
