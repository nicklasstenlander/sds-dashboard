import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../context/AuthContext'
import { staffAuthHeaders } from '../lib/proxyAuth'

export interface ShopifyLineItem {
  product_id: number | null
  title: string
  quantity: number
  price: string
}

export interface ShopifyOrder {
  id: number
  created_at: string
  total_price: string
  financial_status: string
  line_items: ShopifyLineItem[]
}

export interface ShopifyProduct {
  id: number
  title: string
  variants: { price: string }[]
  image?: { src: string }
}

export interface ShopifyData {
  updatedAt: string
  orders: ShopifyOrder[]
  products: ShopifyProduct[]
}

export class ShopifyCacheError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ShopifyCacheError'
    this.status = status
  }
}

function shopifyCacheUrl(): string {
  const url = (import.meta.env.VITE_SHOPIFY_CACHE_URL as string | undefined)?.trim()
  if (!url) {
    throw new ShopifyCacheError(0, 'VITE_SHOPIFY_CACHE_URL saknas')
  }
  return url.replace(/\/$/, '')
}

async function fetchShopifyData(): Promise<ShopifyData> {
  const headers = await staffAuthHeaders()
  const res = await fetch(shopifyCacheUrl(), { headers })
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string }
    throw new ShopifyCacheError(res.status, errBody.error || `HTTP ${res.status}`)
  }
  return res.json() as Promise<ShopifyData>
}

export function useShopify() {
  const { session } = useAuth()
  const accessToken = session?.access_token

  return useQuery({
    queryKey: ['shopify', accessToken],
    queryFn: fetchShopifyData,
    enabled: Boolean(accessToken),
    staleTime: 5 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    retry: false,
  })
}
