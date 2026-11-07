import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ProductOrder, OrderStatus } from '../types/order';
import { sanitizeDocId } from './productService';

const ORDERS_COLLECTION = 'product_orders';
const LOCAL_STORAGE_KEY = 'raktar_product_orders_v1';

/**
 * Formats date into readable Hungarian standard: "YYYY.MM.DD HH:mm"
 */
export function formatOrderDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}.${m}.${d} ${hh}:${mm}`;
}

/**
 * Read Orders from localStorage fallback
 */
export function getLocalStoredOrders(): ProductOrder[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read Product Orders from localStorage:', err);
  }
  return [];
}

/**
 * Save Orders to localStorage
 */
export function saveLocalOrders(items: ProductOrder[]): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.warn('Could not save Product Orders to localStorage:', err);
  }
}

/**
 * Generate a unique ID for an order
 */
export function generateOrderId(): string {
  const timestamp = Date.now();
  const randomStr = Math.random().toString(36).substring(2, 7);
  return `order_${timestamp}_${randomStr}`;
}

/**
 * Real-time listener for Product Orders with offline localStorage fallback
 */
export function subscribeToOrders(
  onUpdate: (items: ProductOrder[]) => void,
  onError?: (error: Error) => void
): () => void {
  try {
    const colRef = collection(db, ORDERS_COLLECTION);
    const unsubscribe = onSnapshot(
      colRef,
      (snapshot) => {
        const items: ProductOrder[] = [];
        snapshot.forEach((d) => {
          const data = d.data();
          items.push({
            id: d.id,
            productId: data.productId || '',
            productName: data.productName || '',
            quantity: typeof data.quantity === 'number' ? data.quantity : 1,
            status: (data.status as OrderStatus) || 'recorded',
            note: data.note || '',
            recordedAt: data.recordedAt || formatOrderDate(),
            orderedAt: data.orderedAt,
            arrivedAt: data.arrivedAt,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt,
            createdBy: data.createdBy
          });
        });

        // Sort: newest first
        items.sort((a, b) => {
          const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return timeB - timeA;
        });

        saveLocalOrders(items);
        onUpdate(items);
      },
      (error) => {
        console.warn('Orders real-time subscription error, using local storage:', error);
        onUpdate(getLocalStoredOrders());
        if (onError) onError(error);
        try {
          handleFirestoreError(error, OperationType.LIST, ORDERS_COLLECTION);
        } catch (_) {}
      }
    );
    return unsubscribe;
  } catch (err) {
    console.warn('Failed to subscribe to Orders, using local storage:', err);
    onUpdate(getLocalStoredOrders());
    return () => {};
  }
}

export function toOrderFirestorePayload(item: ProductOrder): Record<string, any> {
  const payload: Record<string, any> = {
    id: item.id,
    productId: (item.productId || '').trim(),
    status: item.status || 'recorded',
    recordedAt: item.recordedAt || formatOrderDate(),
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: item.updatedAt || new Date().toISOString()
  };

  if (item.productName && item.productName.trim()) {
    payload.productName = item.productName.trim();
  }
  if (typeof item.quantity === 'number' && !isNaN(item.quantity)) {
    payload.quantity = item.quantity;
  }
  if (item.note && item.note.trim()) {
    payload.note = item.note.trim();
  }
  if (item.orderedAt && item.orderedAt.trim()) {
    payload.orderedAt = item.orderedAt.trim();
  }
  if (item.arrivedAt && item.arrivedAt.trim()) {
    payload.arrivedAt = item.arrivedAt.trim();
  }
  if (item.createdBy && item.createdBy.trim()) {
    payload.createdBy = item.createdBy.trim();
  }

  return payload;
}

/**
 * Save or update an order item
 */
export async function saveOrder(item: ProductOrder): Promise<void> {
  const cleanId = sanitizeDocId(item.id.trim()) || generateOrderId();
  const nowIso = new Date().toISOString();
  const nowFormatted = formatOrderDate();

  const toSave: ProductOrder = {
    ...item,
    id: cleanId,
    productId: item.productId.trim(),
    status: item.status || 'recorded',
    recordedAt: item.recordedAt || nowFormatted,
    createdAt: item.createdAt || nowIso,
    updatedAt: nowIso
  };

  // If status is ordered and orderedAt is missing, set it automatically
  if (toSave.status === 'ordered' && !toSave.orderedAt) {
    toSave.orderedAt = nowFormatted;
  }
  // If status is arrived and arrivedAt is missing, set it automatically
  if (toSave.status === 'arrived' && !toSave.arrivedAt) {
    toSave.arrivedAt = nowFormatted;
  }

  // 1. Update localStorage immediately for responsive UI
  const local = getLocalStoredOrders();
  const existingIndex = local.findIndex((k) => k.id === cleanId);
  let updatedLocal: ProductOrder[];
  if (existingIndex >= 0) {
    updatedLocal = [...local];
    updatedLocal[existingIndex] = toSave;
  } else {
    updatedLocal = [toSave, ...local];
  }
  saveLocalOrders(updatedLocal);

  // 2. Persist to Firestore
  try {
    const docRef = doc(db, ORDERS_COLLECTION, cleanId);
    const firestorePayload = toOrderFirestorePayload(toSave);
    await setDoc(docRef, firestorePayload, { merge: true });
  } catch (err) {
    console.warn('Failed to save Order to Firestore, saved locally:', err);
    try {
      handleFirestoreError(err, OperationType.WRITE, `${ORDERS_COLLECTION}/${cleanId}`);
    } catch (_) {}
  }
}

/**
 * Delete an order
 */
export async function deleteOrder(id: string): Promise<void> {
  const rawId = (id || '').trim();
  const cleanId = sanitizeDocId(rawId);

  // 1. Remove from localStorage
  const local = getLocalStoredOrders();
  const filtered = local.filter(
    (k) => k.id !== cleanId && k.id !== rawId && k.id.trim() !== rawId
  );
  saveLocalOrders(filtered);

  // 2. Remove from Firestore
  try {
    const docRef = doc(db, ORDERS_COLLECTION, cleanId);
    await deleteDoc(docRef);
    if (cleanId !== rawId && rawId) {
      try {
        await deleteDoc(doc(db, ORDERS_COLLECTION, rawId));
      } catch (_) {}
    }
  } catch (err) {
    console.warn('Failed to delete Order from Firestore, removed locally:', err);
    try {
      handleFirestoreError(err, OperationType.DELETE, `${ORDERS_COLLECTION}/${cleanId}`);
    } catch (_) {}
  }
}

/**
 * Move order status and automatically record current date/time for the transition
 */
export async function moveOrderStatus(id: string, newStatus: OrderStatus): Promise<void> {
  const local = getLocalStoredOrders();
  const found = local.find((k) => k.id === id);
  if (!found) return;

  const nowFormatted = formatOrderDate();
  const nowIso = new Date().toISOString();

  const updated: ProductOrder = {
    ...found,
    status: newStatus,
    updatedAt: nowIso
  };

  // Automatically record the date when status changes
  if (newStatus === 'recorded') {
    if (!updated.recordedAt) {
      updated.recordedAt = nowFormatted;
    }
  } else if (newStatus === 'ordered') {
    updated.orderedAt = nowFormatted;
  } else if (newStatus === 'arrived') {
    updated.arrivedAt = nowFormatted;
  }

  await saveOrder(updated);
}

/**
 * Helper to get all orders for a specific product
 */
export function getOrdersForProduct(productId: string, orders: ProductOrder[]): ProductOrder[] {
  if (!productId) return [];
  const normalized = productId.trim().toLowerCase();
  return orders.filter(
    (order) => order.productId && order.productId.trim().toLowerCase() === normalized
  );
}

/**
 * Returns the most relevant order status for a product:
 * Priority: 'ordered' (kék) > 'recorded' (piros) > 'arrived' (zöld)
 */
export function getProductOrderStatus(
  productId: string,
  orders: ProductOrder[]
): {
  hasOrder: boolean;
  order?: ProductOrder;
  status?: OrderStatus;
  allOrders: ProductOrder[];
} {
  const matching = getOrdersForProduct(productId, orders);
  if (matching.length === 0) {
    return { hasOrder: false, allOrders: [] };
  }

  // Active orders first
  const orderedItem = matching.find((m) => m.status === 'ordered');
  if (orderedItem) {
    return { hasOrder: true, order: orderedItem, status: 'ordered', allOrders: matching };
  }

  const recordedItem = matching.find((m) => m.status === 'recorded');
  if (recordedItem) {
    return { hasOrder: true, order: recordedItem, status: 'recorded', allOrders: matching };
  }

  const arrivedItem = matching.find((m) => m.status === 'arrived');
  if (arrivedItem) {
    return { hasOrder: true, order: arrivedItem, status: 'arrived', allOrders: matching };
  }

  return { hasOrder: true, order: matching[0], status: matching[0].status, allOrders: matching };
}
