export interface ProductPromotion {
  label: string;
  variant: "new" | "sale" | "popular" | "limited" | "soon" | string;
}

export interface Product {
  id: string;
  slug: string;
  sortOrder?: number;        // lower = first. Leave undefined to sort by array order
  categories?: string[];     // e.g. ["PO", "EP-133"] — drives the filter pills
  name: string;
  shortDescription: string;
  price: number;
  currency: string;
  images?: string[];         // multiple photos for carousel
  imageUrl?: string;         // legacy single image fallback
  etsyUrl?: string;
  kustomizerModelId?: string;  // grid-based customizer (POKZ cases)
  kustomizer3d?: boolean;      // uses the 3D Pocket Operator Kustomizer (its look is saved there as a SKU). Studio only for now
  variationConfigId?: string;  // variations-based customizer (Stands, etc.)
  promotions?: ProductPromotion[];  // multiple badges
  promotion?: ProductPromotion;     // legacy single badge
  inStock: boolean;
  listed?: boolean;          // false = hidden from storefront (default true)
  soon?: boolean;            // true = coming soon, price hidden, notify me button
}
