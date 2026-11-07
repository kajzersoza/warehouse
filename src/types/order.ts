export type OrderStatus = 'recorded' | 'ordered' | 'arrived';

export interface ProductOrder {
  id: string; // Unique order ID (e.g. order_1731000000_abcde)
  productId: string; // Termék cikkszáma (pl. "40107.00.33")
  productName?: string; // Termék megnevezése (gyors megjelenítéshez)
  quantity?: number; // Rendelendő darabszám (alapértelmezett 1)
  status: OrderStatus; // 'recorded' (Rögzítve - piros), 'ordered' (Megrendelve - kék), 'arrived' (Megérkezett - zöld)
  note?: string; // Opcionális megjegyzés
  recordedAt: string; // Rögzítés időpontja (automatikusan most, pl. "2026.11.07 14:48")
  orderedAt?: string; // Megrendelés időpontja (automatikusan rögzül az átkerüléskor)
  arrivedAt?: string; // Megérkezés időpontja (automatikusan rögzül az átkerüléskor)
  createdAt: string; // Létrehozás ISO string
  updatedAt?: string; // Utolsó módosítás ISO string
  createdBy?: string; // Létrehozó felhasználó neve vagy emailje
}

export const ORDER_STATUS_CONFIG: Record<
  OrderStatus,
  {
    label: string;
    color: 'red' | 'blue' | 'green';
    headerBg: string;
    columnBg: string;
    columnBorder: string;
    cardBorder: string;
    cardHoverBorder: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
    dotColor: string;
    iconColor: string;
    description: string;
  }
> = {
  recorded: {
    label: 'Rögzítve',
    color: 'red',
    headerBg: 'bg-red-600',
    columnBg: 'bg-red-50/40',
    columnBorder: 'border-red-200',
    cardBorder: 'border-red-200',
    cardHoverBorder: 'hover:border-red-400',
    badgeBg: 'bg-red-100',
    badgeText: 'text-red-800',
    badgeBorder: 'border-red-300',
    dotColor: 'bg-red-500',
    iconColor: 'text-red-600',
    description: 'Igény rögzítve, még nincs leadva a rendelés'
  },
  ordered: {
    label: 'Megrendelve',
    color: 'blue',
    headerBg: 'bg-blue-600',
    columnBg: 'bg-blue-50/40',
    columnBorder: 'border-blue-200',
    cardBorder: 'border-blue-200',
    cardHoverBorder: 'hover:border-blue-400',
    badgeBg: 'bg-blue-100',
    badgeText: 'text-blue-800',
    badgeBorder: 'border-blue-300',
    dotColor: 'bg-blue-500',
    iconColor: 'text-blue-600',
    description: 'Rendelés elküldve a beszállítónak, szállításra vár'
  },
  arrived: {
    label: 'Megérkezett',
    color: 'green',
    headerBg: 'bg-emerald-600',
    columnBg: 'bg-emerald-50/40',
    columnBorder: 'border-emerald-200',
    cardBorder: 'border-emerald-200',
    cardHoverBorder: 'hover:border-emerald-400',
    badgeBg: 'bg-emerald-100',
    badgeText: 'text-emerald-800',
    badgeBorder: 'border-emerald-300',
    dotColor: 'bg-emerald-500',
    iconColor: 'text-emerald-600',
    description: 'Áru beérkezett a raktárba'
  }
};
