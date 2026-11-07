import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Search,
  ShoppingCart,
  Check,
  AlertCircle,
  Package,
  Clock,
  Trash2,
  Calendar,
  CheckCircle2
} from 'lucide-react';
import { Product } from '../types/product';
import { ProductOrder, OrderStatus, ORDER_STATUS_CONFIG } from '../types/order';
import { generateOrderId, formatOrderDate } from '../services/orderService';

interface OrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialProductId?: string;
  initialOrder?: ProductOrder | null;
  products: Product[];
  onSave: (order: ProductOrder) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export const OrderModal: React.FC<OrderModalProps> = ({
  isOpen,
  onClose,
  initialProductId,
  initialOrder,
  products = [],
  onSave,
  onDelete
}) => {
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [status, setStatus] = useState<OrderStatus>('recorded');
  const [quantity, setQuantity] = useState<number>(1);
  const [note, setNote] = useState<string>('');
  const [productSearch, setProductSearch] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Initialize form state
  useEffect(() => {
    if (initialOrder) {
      setSelectedProductId(initialOrder.productId || '');
      setStatus(initialOrder.status || 'recorded');
      setQuantity(typeof initialOrder.quantity === 'number' ? initialOrder.quantity : 1);
      setNote(initialOrder.note || '');
    } else {
      setSelectedProductId(initialProductId || '');
      setStatus('recorded');
      setQuantity(1);
      setNote('');
    }
    setProductSearch('');
    setErrorMessage(null);
    setShowDeleteConfirm(false);
  }, [initialOrder, initialProductId, isOpen]);

  // Lookup map for products
  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (p.productId) map.set(p.productId.trim().toLowerCase(), p);
    });
    return map;
  }, [products]);

  const selectedProduct = useMemo(() => {
    if (!selectedProductId) return null;
    return productMap.get(selectedProductId.trim().toLowerCase()) || null;
  }, [selectedProductId, productMap]);

  // Search results for selecting product
  const searchResults = useMemo(() => {
    if (!productSearch.trim()) return [];
    const query = productSearch.trim().toLowerCase();

    return products
      .filter((p) => {
        const idMatch = p.productId.toLowerCase().includes(query);
        const nameMatch = p.name ? p.name.toLowerCase().includes(query) : false;
        const factoryMatch = p.factoryCode ? p.factoryCode.toLowerCase().includes(query) : false;
        const catMatch = p.category ? p.category.toLowerCase().includes(query) : false;
        return idMatch || nameMatch || factoryMatch || catMatch;
      })
      .slice(0, 10);
  }, [productSearch, products]);

  if (!isOpen) return null;

  const handleSelectProduct = (p: Product) => {
    setSelectedProductId(p.productId);
    setProductSearch('');
  };

  const handleClearSelectedProduct = () => {
    setSelectedProductId('');
    setProductSearch('');
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId.trim()) {
      setErrorMessage('Kérjük, válassz ki egy terméket a megrendeléshez!');
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      const nowFormatted = formatOrderDate();
      const nowIso = new Date().toISOString();

      let recordedAt = initialOrder?.recordedAt || nowFormatted;
      let orderedAt = initialOrder?.orderedAt;
      let arrivedAt = initialOrder?.arrivedAt;

      // Update date based on status
      if (status === 'recorded') {
        if (!recordedAt) recordedAt = nowFormatted;
      } else if (status === 'ordered') {
        if (!orderedAt || initialOrder?.status !== 'ordered') {
          orderedAt = nowFormatted;
        }
      } else if (status === 'arrived') {
        if (!arrivedAt || initialOrder?.status !== 'arrived') {
          arrivedAt = nowFormatted;
        }
      }

      const orderItem: ProductOrder = {
        id: initialOrder?.id || generateOrderId(),
        productId: selectedProductId.trim(),
        productName: selectedProduct?.name || initialOrder?.productName || '',
        quantity: Math.max(1, Number(quantity) || 1),
        status,
        note: note.trim(),
        recordedAt,
        orderedAt,
        arrivedAt,
        createdAt: initialOrder?.createdAt || nowIso,
        updatedAt: nowIso
      };

      await onSave(orderItem);
      onClose();
    } catch (err) {
      console.error('Error saving order:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Hiba történt a megrendelés mentése során.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialOrder || !onDelete) return;
    setIsSaving(true);
    try {
      await onDelete(initialOrder.id);
      onClose();
    } catch (err) {
      console.error('Error deleting order:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Hiba történt a törlés során.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-fadeIn overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full overflow-hidden border border-blue-200 my-auto flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-950 text-white p-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center text-white shadow-inner">
              <ShoppingCart className="w-5 h-5 text-blue-200" />
            </div>
            <div>
              <h3 className="text-lg font-black leading-tight flex items-center gap-2">
                <span>{initialOrder ? 'Megrendelés Szerkesztése' : 'Új Megrendelés Rögzítése'}</span>
                {initialOrder && (
                  <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold uppercase ${ORDER_STATUS_CONFIG[initialOrder.status].badgeBg} ${ORDER_STATUS_CONFIG[initialOrder.status].badgeText}`}>
                    {ORDER_STATUS_CONFIG[initialOrder.status].label}
                  </span>
                )}
              </h3>
              <p className="text-xs text-blue-100">
                Termék kiválasztása, automatikus dátum rögzítéssel
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="Bezárás"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {errorMessage && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. Termék kiválasztása */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
              1. Kiválasztott Termék <span className="text-red-500">*</span>
            </label>

            {selectedProduct || selectedProductId ? (
              <div className="p-3.5 bg-blue-50/70 border-2 border-blue-200 rounded-2xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-white border border-blue-200 overflow-hidden flex items-center justify-center shrink-0">
                    {selectedProduct?.images && selectedProduct.images.length > 0 ? (
                      <img
                        src={selectedProduct.images[0]}
                        alt={selectedProduct.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-6 h-6 text-blue-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono font-black text-sm text-blue-950 truncate">
                      {selectedProductId}
                    </div>
                    <div className="text-xs text-slate-700 font-bold truncate">
                      {selectedProduct?.name || 'Termék azonosító'}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                      <span>Készlet: <strong>{selectedProduct?.stockQuantity ?? 0} db</strong></span>
                      {selectedProduct?.location && (
                        <span>• Polc: <strong>{selectedProduct.location}</strong></span>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleClearSelectedProduct}
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 text-xs font-bold border border-slate-200 transition-colors cursor-pointer shrink-0"
                  title="Másik termék kiválasztása"
                >
                  Módosítás
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Termék keresése cikkszám, név vagy kód alapján..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-2 border-slate-200 focus:bg-white focus:border-blue-600 focus:outline-hidden rounded-2xl text-xs sm:text-sm font-medium text-slate-900 transition-all"
                  />
                </div>

                {searchResults.length > 0 && (
                  <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white shadow-lg">
                    {searchResults.map((p) => (
                      <button
                        key={p.productId}
                        type="button"
                        onClick={() => handleSelectProduct(p)}
                        className="w-full text-left p-2.5 hover:bg-blue-50/80 transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                            {p.images && p.images.length > 0 ? (
                              <img src={p.images[0]} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="font-mono font-black text-xs text-blue-950 group-hover:text-blue-700 mr-2">
                              {p.productId}
                            </span>
                            <span className="text-xs text-slate-600 truncate">{p.name}</span>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          Készlet: {p.stockQuantity ?? 0} db
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 2. Állapot választó (Rögzítve - Megrendelve - Megérkezett) */}
          <div className="space-y-2">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
              2. Megrendelés Állapota & Dátum
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Rögzítve (Piros) */}
              <button
                type="button"
                onClick={() => setStatus('recorded')}
                className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  status === 'recorded'
                    ? 'border-red-500 bg-red-50 text-red-950 shadow-xs ring-2 ring-red-300'
                    : 'border-slate-200 bg-white hover:bg-red-50/40 text-slate-700'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5 font-black text-xs text-red-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                    <span>Rögzítve</span>
                  </div>
                  {status === 'recorded' && <Check className="w-3.5 h-3.5 text-red-600" />}
                </div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  {initialOrder?.recordedAt || `Most: ${formatOrderDate()}`}
                </div>
              </button>

              {/* Megrendelve (Kék) */}
              <button
                type="button"
                onClick={() => setStatus('ordered')}
                className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  status === 'ordered'
                    ? 'border-blue-500 bg-blue-50 text-blue-950 shadow-xs ring-2 ring-blue-300'
                    : 'border-slate-200 bg-white hover:bg-blue-50/40 text-slate-700'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5 font-black text-xs text-blue-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                    <span>Megrendelve</span>
                  </div>
                  {status === 'ordered' && <Check className="w-3.5 h-3.5 text-blue-600" />}
                </div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  {status === 'ordered'
                    ? initialOrder?.orderedAt || `Most: ${formatOrderDate()}`
                    : 'Átkerüléskor rögzül'}
                </div>
              </button>

              {/* Megérkezett (Zöld) */}
              <button
                type="button"
                onClick={() => setStatus('arrived')}
                className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  status === 'arrived'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950 shadow-xs ring-2 ring-emerald-300'
                    : 'border-slate-200 bg-white hover:bg-emerald-50/40 text-slate-700'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5 font-black text-xs text-emerald-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <span>Megérkezett</span>
                  </div>
                  {status === 'arrived' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                </div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  {status === 'arrived'
                    ? initialOrder?.arrivedAt || `Most: ${formatOrderDate()}`
                    : 'Átkerüléskor rögzül'}
                </div>
              </button>
            </div>

            {/* Dátum infó banner */}
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2 text-xs text-slate-600">
              <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                A dátum <strong>automatikusan mostani időbélyeggel</strong> kerül mentésre, és bármilyen állapotváltozáskor automatikusan frissül.
              </span>
            </div>
          </div>

          {/* 3. Mennyiség és Megjegyzés */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1 sm:col-span-1">
              <label className="block text-xs font-bold text-slate-700">
                Rendelendő db
              </label>
              <input
                type="number"
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 focus:outline-hidden rounded-xl text-sm font-bold text-slate-900"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700">
                Megjegyzés (opcionális)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Pl. Beszállító, sürgős, projekt kód..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 focus:outline-hidden rounded-xl text-sm font-medium text-slate-900"
              />
            </div>
          </div>

          {/* Modal Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
            {initialOrder && onDelete ? (
              showDeleteConfirm ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={isSaving}
                    className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Biztosan törlöd?
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(false)}
                    className="px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Mégsem
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Törlés</span>
                </button>
              )
            ) : <div />}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                Mégse
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white font-black text-xs sm:text-sm transition-colors cursor-pointer shadow-sm flex items-center gap-2"
              >
                {isSaving ? (
                  <span>Mentés...</span>
                ) : (
                  <>
                    <Check className="w-4 h-4 text-blue-200" />
                    <span>{initialOrder ? 'Módosítás Mentése' : 'Megrendelés Rögzítése'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
