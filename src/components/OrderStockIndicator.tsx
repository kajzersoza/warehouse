import React from 'react';
import { ShoppingCart, CheckCircle2, Clock } from 'lucide-react';
import { ProductOrder, ORDER_STATUS_CONFIG } from '../types/order';
import { getProductOrderStatus } from '../services/orderService';

interface OrderStockIndicatorProps {
  productId: string;
  orders: ProductOrder[];
  showLabel?: boolean;
  className?: string;
  onClick?: (productId: string) => void;
}

/**
 * Nagyon egyszerű, színhelyes kis ikon a készlet mögött, ha a termék szerepel a Megrendelésekben.
 * - Piros: Rögzítve
 * - Kék: Megrendelve
 * - Zöld: Megérkezett
 */
export const OrderStockIndicator: React.FC<OrderStockIndicatorProps> = ({
  productId,
  orders,
  showLabel = false,
  className = '',
  onClick
}) => {
  if (!productId || !orders || orders.length === 0) return null;

  const info = getProductOrderStatus(productId, orders);
  if (!info.hasOrder || !info.status || !info.order) return null;

  const cfg = ORDER_STATUS_CONFIG[info.status];
  const order = info.order;

  // Határozzuk meg a releváns dátumot a státusz alapján
  let dateText = order.recordedAt;
  if (info.status === 'ordered' && order.orderedAt) {
    dateText = order.orderedAt;
  } else if (info.status === 'arrived' && order.arrivedAt) {
    dateText = order.arrivedAt;
  }

  const tooltip = `Megrendelés: ${cfg.label} (${dateText})${order.quantity ? ` - ${order.quantity} db` : ''}${order.note ? `\nMegjegyzés: ${order.note}` : ''}`;

  const handleClick = (e: React.MouseEvent) => {
    if (onClick) {
      e.stopPropagation();
      onClick(productId);
    }
  };

  return (
    <span
      onClick={handleClick}
      title={tooltip}
      className={`inline-flex items-center gap-1 ml-1.5 px-1.5 py-0.5 rounded-md text-[11px] font-bold border transition-all ${
        onClick ? 'cursor-pointer hover:scale-105 shadow-2xs' : 'cursor-default'
      } ${
        info.status === 'recorded'
          ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
          : info.status === 'ordered'
          ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
          : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
      } ${className}`}
    >
      {info.status === 'recorded' ? (
        <Clock className="w-3 h-3 text-red-600 shrink-0" />
      ) : info.status === 'ordered' ? (
        <ShoppingCart className="w-3 h-3 text-blue-600 shrink-0" />
      ) : (
        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
      )}

      {showLabel ? (
        <span className="font-extrabold tracking-tight">{cfg.label}</span>
      ) : (
        <span className="text-[10px] font-mono leading-none opacity-90 hidden sm:inline">{cfg.label}</span>
      )}
    </span>
  );
};
