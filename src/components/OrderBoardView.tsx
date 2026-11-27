import React, { useState, useMemo } from 'react';
import {
  ShoppingCart,
  Plus,
  Search,
  ArrowRight,
  ArrowLeft,
  Package,
  Calendar,
  Clock,
  CheckCircle2,
  Edit2,
  Trash2,
  ExternalLink,
  Layers,
  Filter,
  X
} from 'lucide-react';
import { Product } from '../types/product';
import { ProductOrder, OrderStatus, ORDER_STATUS_CONFIG } from '../types/order';
import { OrderModal } from './OrderModal';

interface OrderBoardViewProps {
  orders: ProductOrder[];
  products: Product[];
  onSaveOrder: (order: ProductOrder) => Promise<void>;
  onDeleteOrder: (id: string) => Promise<void>;
  onMoveOrderStatus: (id: string, newStatus: OrderStatus) => Promise<void>;
  onSelectProduct?: (product: Product) => void;
  onGoBack: () => void;
  canEdit?: boolean;
}

export const OrderBoardView: React.FC<OrderBoardViewProps> = ({
  orders,
  products,
  onSaveOrder,
  onDeleteOrder,
  onMoveOrderStatus,
  onSelectProduct,
  onGoBack,
  canEdit = true
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<ProductOrder | null>(null);
  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [orderToDelete, setItemToDelete] = useState<ProductOrder | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Products lookup map
  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (p.productId) map.set(p.productId.trim().toLowerCase(), p);
    });
    return map;
  }, [products]);

  // Filtered orders
  const filteredOrders = useMemo(() => {
    if (!searchTerm.trim()) return orders;
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      const matchId = o.productId ? o.productId.toLowerCase().includes(q) : false;
      const matchNote = o.note ? o.note.toLowerCase().includes(q) : false;
      const matchName = o.productName ? o.productName.toLowerCase().includes(q) : false;
      const prod = productMap.get(o.productId.toLowerCase());
      const matchFactory = prod?.factoryCode ? prod.factoryCode.toLowerCase().includes(q) : false;
      const matchCat = prod?.category ? prod.category.toLowerCase().includes(q) : false;
      return matchId || matchNote || matchName || matchFactory || matchCat;
    });
  }, [orders, searchTerm, productMap]);

  // Statistics
  const stats = useMemo(() => {
    let recorded = 0;
    let ordered = 0;
    let arrived = 0;
    orders.forEach((o) => {
      if (o.status === 'recorded') recorded++;
      else if (o.status === 'ordered') ordered++;
      else if (o.status === 'arrived') arrived++;
    });
    return {
      total: orders.length,
      recorded,
      ordered,
      arrived
    };
  }, [orders]);

  // Columns definition: Rögzítve (Piros), Megrendelve (Kék), Megérkezett (Zöld)
  const columns: {
    status: OrderStatus;
    title: string;
    items: ProductOrder[];
  }[] = [
    {
      status: 'recorded',
      title: 'Rögzítve',
      items: filteredOrders.filter((o) => o.status === 'recorded')
    },
    {
      status: 'ordered',
      title: 'Megrendelve',
      items: filteredOrders.filter((o) => o.status === 'ordered')
    },
    {
      status: 'arrived',
      title: 'Megérkezett',
      items: filteredOrders.filter((o) => o.status === 'arrived')
    }
  ];

  // Drag & drop handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedOrderId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetStatus: OrderStatus) => {
    e.preventDefault();
    const id = draggedOrderId || e.dataTransfer.getData('text/plain');
    if (id) {
      onMoveOrderStatus(id, targetStatus);
    }
    setDraggedOrderId(null);
  };

  const handleOpenNew = () => {
    setEditingOrder(null);
    setModalOpen(true);
  };

  const handleEdit = (order: ProductOrder) => {
    setEditingOrder(order);
    setModalOpen(true);
  };

  const handleProductClick = (productId: string) => {
    if (!onSelectProduct) return;
    const prod = productMap.get(productId.trim().toLowerCase());
    if (prod) {
      onSelectProduct(prod);
    }
  };

  const confirmDelete = async () => {
    if (!orderToDelete) return;
    setIsDeleting(true);
    try {
      await onDeleteOrder(orderToDelete.id);
      setItemToDelete(null);
    } catch (err) {
      console.error('Failed to delete order:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 pb-20 animate-fadeIn">
      {/* Top Header Card */}
      <div className="bg-white p-4 sm:p-6 rounded-3xl border border-[#DBD8D5] shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onGoBack}
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm transition-colors cursor-pointer border border-slate-300"
            title="Vissza a terméklistához"
          >
            <ArrowLeft className="w-4 h-4 text-blue-900" />
            <span>Vissza</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-900 via-blue-800 to-indigo-950 flex items-center justify-center text-white shadow-md">
              <ShoppingCart className="w-6 h-6 text-blue-200" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">
                  Megrendelések Tábla
                </h1>
                <span className="text-xs bg-blue-100 text-blue-900 font-extrabold px-2.5 py-0.5 rounded-full border border-blue-200">
                  {stats.total} tétel
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Termékek megrendelési folyamata dátumkövetéssel: <strong className="text-red-700">Rögzítve</strong> → <strong className="text-blue-700">Megrendelve</strong> → <strong className="text-emerald-700">Megérkezett</strong>
              </p>
            </div>
          </div>
        </div>

        {/* Header Actions: Search & Add Order Button */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Keresés (cikkszám, név, megjegyzés)..."
              className="w-full pl-9 pr-3.5 py-2 bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:outline-hidden rounded-xl text-xs sm:text-sm font-medium text-slate-900 transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {canEdit ? (
            <button
              type="button"
              onClick={handleOpenNew}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white font-black text-xs sm:text-sm transition-all cursor-pointer shadow-md shadow-blue-900/20 active:scale-95 shrink-0"
            >
              <Plus className="w-4 h-4 text-blue-200" />
              <span>+ Új Megrendelés</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold text-xs sm:text-sm shrink-0">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span>Csak olvasás mód</span>
            </div>
          )}
        </div>
      </div>

      {/* Summary KPI Pills */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-red-50 to-white border-2 border-red-200 shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-3 h-3 rounded-full bg-red-500 shadow-xs" />
            <div>
              <div className="text-xs font-black text-red-950 uppercase tracking-wide">Rögzítve</div>
              <div className="text-[11px] text-red-700">Megrendelésre vár</div>
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-red-700">{stats.recorded} db</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-blue-50 to-white border-2 border-blue-200 shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-3 h-3 rounded-full bg-blue-500 shadow-xs" />
            <div>
              <div className="text-xs font-black text-blue-950 uppercase tracking-wide">Megrendelve</div>
              <div className="text-[11px] text-blue-700">Szállítás alatt</div>
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-blue-700">{stats.ordered} db</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-50 to-white border-2 border-emerald-200 shadow-2xs flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-3 h-3 rounded-full bg-emerald-500 shadow-xs" />
            <div>
              <div className="text-xs font-black text-emerald-950 uppercase tracking-wide">Megérkezett</div>
              <div className="text-[11px] text-emerald-700">Raktárba beérkezett</div>
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-emerald-700">{stats.arrived} db</div>
        </div>
      </div>

      {/* 3 Kanban Columns */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-start">
        {columns.map((col) => {
          const cfg = ORDER_STATUS_CONFIG[col.status];
          return (
            <div
              key={col.status}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, col.status)}
              className={`rounded-3xl border-2 ${cfg.columnBorder} ${cfg.columnBg} p-4 flex flex-col min-h-[580px] shadow-sm transition-colors`}
            >
              {/* Column Header */}
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200/80">
                <div className="flex items-center gap-2">
                  <span className={`w-3 h-3 rounded-full ${cfg.dotColor} shadow-xs`} />
                  <h2 className="font-black text-base text-slate-900 tracking-tight">
                    {col.title}
                  </h2>
                  <span className={`text-xs font-mono font-black px-2 py-0.5 rounded-full ${cfg.badgeBg} ${cfg.badgeText}`}>
                    {col.items.length}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleOpenNew}
                  className="p-1 rounded-lg text-slate-400 hover:text-blue-900 hover:bg-white transition-colors cursor-pointer"
                  title="Új tétel rögzítése"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Cards List */}
              <div className="space-y-3 flex-1 overflow-y-auto">
                {col.items.length === 0 ? (
                  <div className="h-44 flex flex-col items-center justify-center text-center p-4 rounded-2xl border-2 border-dashed border-slate-300/80 text-slate-400">
                    <ShoppingCart className="w-8 h-8 mb-2 opacity-30" />
                    <p className="text-xs font-bold text-slate-500">Nincs tétel ebben az oszlopban</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Húzz ide egy kártyát, vagy rögzíts újat!
                    </p>
                  </div>
                ) : (
                  col.items.map((order) => {
                    const prod = productMap.get(order.productId.toLowerCase());
                    const thumb = prod?.images && prod.images.length > 0 ? prod.images[0] : null;

                    return (
                      <div
                        key={order.id}
                        draggable={canEdit}
                        onDragStart={canEdit ? (e) => handleDragStart(e, order.id) : undefined}
                        className={`bg-white rounded-2xl p-4 border-2 ${cfg.cardBorder} ${cfg.cardHoverBorder} shadow-2xs hover:shadow-md transition-all ${
                          canEdit ? 'cursor-grab active:cursor-grabbing' : ''
                        } space-y-3 group`}
                      >
                        {/* Card Top: Product Info & Quick Link */}
                        <div className="flex items-start justify-between gap-2.5">
                          <div
                            onClick={() => handleProductClick(order.productId)}
                            className="flex items-center gap-2.5 min-w-0 cursor-pointer group-hover:text-blue-900"
                            title="Termék adatlap megnyitása"
                          >
                            <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                              {thumb ? (
                                <img src={thumb} alt="" className="w-full h-full object-cover" />
                              ) : (
                                <Package className="w-6 h-6 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-mono font-black text-sm text-slate-900 hover:text-blue-900 truncate flex items-center gap-1">
                                <span>{order.productId}</span>
                                <ExternalLink className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                              </div>
                              <div className="text-xs text-slate-600 font-bold truncate">
                                {order.productName || prod?.name || 'Termék'}
                              </div>
                              {prod?.category && (
                                <div className="text-[10px] text-slate-400 uppercase font-black truncate">
                                  {prod.category}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Order Quantity Badge */}
                          <div className="text-right shrink-0">
                            <span className="inline-block px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-950 font-black text-xs font-mono">
                              {order.quantity || 1} db
                            </span>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Készlet: {prod?.stockQuantity ?? 0} db
                            </div>
                          </div>
                        </div>

                        {/* Note if any */}
                        {order.note && (
                          <div className="text-xs text-slate-700 bg-slate-50 p-2 rounded-xl border border-slate-100 leading-snug break-words">
                            {order.note}
                          </div>
                        )}

                        {/* Dates Tracking - PROMINENT AUTOMATIC DATES */}
                        <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
                          {col.status === 'recorded' && (
                            <div className="flex items-center gap-1.5 text-red-800 font-bold bg-red-50/80 px-2 py-1 rounded-lg border border-red-200">
                              <Clock className="w-3.5 h-3.5 text-red-600 shrink-0" />
                              <span>Rögzítve:</span>
                              <strong className="font-mono">{order.recordedAt}</strong>
                            </div>
                          )}

                          {col.status === 'ordered' && (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 text-blue-900 font-bold bg-blue-50/80 px-2 py-1 rounded-lg border border-blue-200">
                                <ShoppingCart className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                <span>Megrendelve:</span>
                                <strong className="font-mono">{order.orderedAt || order.recordedAt}</strong>
                              </div>
                              {order.recordedAt && (
                                <div className="text-[10px] text-slate-400 pl-2">
                                  Előzmény: Rögzítve {order.recordedAt}
                                </div>
                              )}
                            </div>
                          )}

                          {col.status === 'arrived' && (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 text-emerald-900 font-bold bg-emerald-50/80 px-2 py-1 rounded-lg border border-emerald-200">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Megérkezett:</span>
                                <strong className="font-mono">{order.arrivedAt || order.recordedAt}</strong>
                              </div>
                              {order.orderedAt && (
                                <div className="text-[10px] text-slate-400 pl-2">
                                  Megrendelve: {order.orderedAt}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Card Bottom: Status Transition Buttons & Edit/Delete (only for editors) */}
                        {canEdit && (
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1 flex-wrap">
                            <div className="flex items-center gap-1">
                              {/* Move Backward button */}
                              {col.status === 'ordered' && (
                                <button
                                  type="button"
                                  onClick={() => onMoveOrderStatus(order.id, 'recorded')}
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-600 text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                  title="Visszahelyezés: Rögzítve (Piros)"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                  <span>Vissza</span>
                                </button>
                              )}
                              {col.status === 'arrived' && (
                                <button
                                  type="button"
                                  onClick={() => onMoveOrderStatus(order.id, 'ordered')}
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-600 text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                  title="Visszahelyezés: Megrendelve (Kék)"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                  <span>Megrendelve</span>
                                </button>
                              )}

                              {/* Move Forward button (One click with auto timestamp!) */}
                              {col.status === 'recorded' && (
                                <button
                                  type="button"
                                  onClick={() => onMoveOrderStatus(order.id, 'ordered')}
                                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="Áthelyezés Megrendelve állapotba (Dátum automatikusan rögzül: Most)"
                                >
                                  <span>Megrendelve</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                              {col.status === 'ordered' && (
                                <button
                                  type="button"
                                  onClick={() => onMoveOrderStatus(order.id, 'arrived')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                  title="Áthelyezés Megérkezett állapotba (Dátum automatikusan rögzül: Most)"
                                >
                                  <span>Megérkezett</span>
                                  <CheckCircle2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1 ml-auto">
                              <button
                                type="button"
                                onClick={() => handleEdit(order)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-blue-900 hover:bg-slate-100 transition-colors cursor-pointer"
                                title="Szerkesztés"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setItemToDelete(order)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                                title="Törlés"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Delete Confirmation Modal */}
      {orderToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 space-y-4 border border-red-200">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-base font-black text-slate-900">Megrendelés Törlése</h3>
              <p className="text-xs text-slate-500">
                Biztosan törölni szeretnéd a(z) <strong className="font-mono text-slate-900">{orderToDelete.productId}</strong> termék megrendelési tételét?
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="flex-1 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Mégse
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={isDeleting}
                className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs transition-colors cursor-pointer shadow-sm"
              >
                {isDeleting ? 'Törlés...' : 'Igen, Törlöm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Modal (Add / Edit) */}
      {modalOpen && (
        <OrderModal
          isOpen={modalOpen}
          onClose={() => {
            setModalOpen(false);
            setEditingOrder(null);
          }}
          initialOrder={editingOrder}
          products={products}
          onSave={onSaveOrder}
          onDelete={onDeleteOrder}
        />
      )}
    </div>
  );
};
