import { getFirebaseAdminDb } from '@/lib/firebase-admin';
import { assertDocId } from '@/lib/firestore-transact';
import { runRecognisedTransaction } from '@/lib/save-receipt';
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
  const products = (await loadCatalog())
    .map((d) => normalizeStudioProduct(d.product))
    .filter((p) => !p.deleted);
  return options?.includeUnpublished
    ? products
    : products.filter((p) => p.published && !p.archived);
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
  const ref = productRef(key);
  return runRecognisedTransaction<StudioProduct | null>(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { wrote: false, result: null };
    const doc = snap.data() as StoredStudioProduct;
    const product: StudioProduct = {
      ...normalizeStudioProduct(updater(doc.product)),
      updatedAt: new Date().toISOString(),
    };
    tx.set(ref, { ...doc, product } satisfies StoredStudioProduct);
    return { wrote: true, result: product };
  });
}

/**
 * Delete any product. Admin uploads are hard-deleted; built-ins are tombstoned so they do not re-seed.
 * `guard` sees the stored product inside the transaction and throws to refuse the delete.
 * With `onAssetError`, failing to remove files after the delete is reported there, not thrown.
 */
export async function deleteStudioProduct(
  key: string,
  options?: { guard?: (product: StudioProduct) => void; onAssetError?: () => void }
): Promise<boolean> {
  await loadCatalog();
  const ref = productRef(key);
  const outcome = await runRecognisedTransaction<'hard' | 'tombstone' | null>(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { wrote: false, result: null };
    const doc = snap.data() as StoredStudioProduct;
    options?.guard?.(doc.product);
    if (doc.product.source === 'admin') {
      tx.delete(ref);
      return { wrote: true, result: 'hard' };
    }
    tx.set(ref, {
      ...doc,
      product: {
        ...doc.product,
        deleted: true,
        published: false,
        updatedAt: new Date().toISOString(),
      },
    } satisfies StoredStudioProduct);
    return { wrote: true, result: 'tombstone' };
  });
  if (outcome) {
    try {
      await deleteProductAssets(key);
    } catch (err) {
      if (!options?.onAssetError) throw err;
      options.onAssetError();
    }
    return true;
  }
  return false;
}
