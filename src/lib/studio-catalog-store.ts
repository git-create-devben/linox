import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { assertDocId, updateDocInTransaction } from '@/lib/firestore-transact';
import { MAISON_PRODUCTS } from './maison-data';
import { deleteProductAssets } from './studio-asset-storage';
import {
  frontOrder,
  missingBuiltinDocs,
  sortByOrder,
  type StoredStudioProduct,
} from './studio-catalog-order';
import { normalizeStudioProduct, type StudioProduct } from './studio-types';

export const STUDIO_PRODUCTS_COLLECTION = 'studio_products';

function productsCol() {
  return getFirebaseAdminDb().collection(STUDIO_PRODUCTS_COLLECTION);
}

function productRef(key: string) {
  return productsCol().doc(assertDocId(key));
}

async function readAllStored(): Promise<StoredStudioProduct[]> {
  const snap = await productsCol().get();
  return snap.docs.map((d) => d.data() as StoredStudioProduct);
}

/** Load the catalog, seeding any built-in products that are not stored yet. */
async function loadCatalog(): Promise<StoredStudioProduct[]> {
  const stored = await readAllStored();
  const missing = missingBuiltinDocs(stored, MAISON_PRODUCTS, new Date().toISOString());
  if (missing.length > 0) {
    const batch = getFirebaseAdminDb().batch();
    for (const doc of missing) batch.set(productRef(doc.product.key), doc);
    await batch.commit();
  }
  return sortByOrder([...stored, ...missing]);
}

export async function getStudioProducts(options?: {
  includeUnpublished?: boolean;
}): Promise<StudioProduct[]> {
  const products = (await loadCatalog()).map((d) => normalizeStudioProduct(d.product));
  return options?.includeUnpublished ? products : products.filter((p) => p.published);
}

export async function getStudioProductMap(options?: {
  includeUnpublished?: boolean;
}): Promise<Record<string, StudioProduct>> {
  const products = await getStudioProducts(options);
  return Object.fromEntries(products.map((p) => [p.key, p]));
}

export async function getStudioProductByKey(key: string): Promise<StudioProduct | null> {
  const products = await getStudioProducts({ includeUnpublished: true });
  return products.find((p) => p.key === key) ?? null;
}

export async function upsertStudioProduct(product: StudioProduct): Promise<StudioProduct> {
  const updated: StudioProduct = { ...normalizeStudioProduct(product), updatedAt: new Date().toISOString() };
  const ref = productRef(product.key);
  await getFirebaseAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    let order: number;
    if (snap.exists) {
      order = (snap.data() as StoredStudioProduct).order;
    } else {
      const first = await tx.get(productsCol().orderBy('order', 'asc').limit(1));
      order = frontOrder(
        first.empty ? undefined : (first.docs[0].data() as StoredStudioProduct).order
      );
    }
    tx.set(ref, { order, product: updated } satisfies StoredStudioProduct);
  });
  return updated;
}

export async function updateStudioProduct(
  key: string,
  updater: (product: StudioProduct) => StudioProduct
): Promise<StudioProduct | null> {
  // Built-ins are seeded lazily, so make sure the target exists before updating it.
  await loadCatalog();
  const next = await updateDocInTransaction<StoredStudioProduct>(productRef(key), (doc) => ({
    ...doc,
    product: { ...updater(doc.product), updatedAt: new Date().toISOString() },
  }));
  return next?.product ?? null;
}

/** Delete an admin-created product and its stored assets. Built-ins cannot be deleted. */
export async function deleteStudioProduct(key: string): Promise<boolean> {
  const ref = productRef(key);
  const deleted = await getFirebaseAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || (snap.data() as StoredStudioProduct).product.source !== 'admin') {
      return false;
    }
    tx.delete(ref);
    return true;
  });
  if (deleted) await deleteProductAssets(key);
  return deleted;
}
