import { freshAuthHeaders, throwIfSessionExpired } from './sessionToken';

export type StripeClient = any;

// Fresh (refreshed if needed) token; throws friendly SessionExpiredError
// and routes to sign-in instead of a raw Authorization error.
const authHeaders = freshAuthHeaders;

let stripePromise: Promise<StripeClient | null> | null = null;

export const stripeService = {
  getPublishableKey(): string {
    return import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';
  },

  async getStripe(): Promise<StripeClient | null> {
    const key = this.getPublishableKey();
    if (!key) {
      console.warn('[Stripe] VITE_STRIPE_PUBLISHABLE_KEY is not defined in environment');
      return null;
    }

    if (typeof window === 'undefined') return null;

    if ((window as any).Stripe) {
      return (window as any).Stripe(key);
    }

    if (!stripePromise) {
      stripePromise = new Promise((resolve) => {
        const existingScript = document.getElementById('stripe-js-cdn');
        if (existingScript) {
          existingScript.addEventListener('load', () => {
            resolve((window as any).Stripe ? (window as any).Stripe(key) : null);
          });
          return;
        }

        const script = document.createElement('script');
        script.id = 'stripe-js-cdn';
        script.src = 'https://js.stripe.com/v3/';
        script.async = true;
        script.onload = () => {
          resolve((window as any).Stripe ? (window as any).Stripe(key) : null);
        };
        script.onerror = () => {
          console.warn('[Stripe] Failed to load Stripe.js');
          resolve(null);
        };
        document.head.appendChild(script);
      });
    }

    return stripePromise;
  },

  // The server decides price/title from its catalogue by productId and takes
  // the userId from the verified Supabase session — the client never sends
  // a price or userId.
  async createCheckoutSession(params: {
    productId: string;
    itemId?: string;
    promoCode?: string;
  }): Promise<{ sessionId?: string; url?: string; free?: boolean; offerNote?: string }> {
    const res = await fetch('/api/stripe/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({ productId: params.productId, itemId: params.itemId, promoCode: params.promoCode || undefined }),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throwIfSessionExpired(res.status, errData.error);
      throw new Error(errData.error || 'Failed to create Stripe Checkout session');
    }

    return res.json();
  },

  async redirectToCheckout(params: { productId: string; itemId?: string; promoCode?: string }): Promise<{ free?: boolean; offerNote?: string }> {
    const result = await this.createCheckoutSession(params);
    if (result.free) return result;
    if (result.url) {
      window.location.href = result.url;
      return result;
    }
    throw new Error('No checkout URL returned from Stripe');
  },

  // No customerId argument: the server looks up the Stripe customer from the
  // authenticated user's profile.
  async createPortalSession(): Promise<string> {
    const res = await fetch('/api/stripe/create-portal-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
      body: JSON.stringify({}),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throwIfSessionExpired(res.status, err.error);
      throw new Error(err.error || 'Failed to open Stripe Billing portal');
    }

    const data = await res.json();
    return data.url;
  },

  async verifySession(sessionId: string): Promise<{
    paid: boolean;
    status: string;
    productId?: string | null;
  }> {
    const res = await fetch(`/api/stripe/verify-session?sessionId=${encodeURIComponent(sessionId)}`, {
      headers: await authHeaders(),
    });
    if (!res.ok) {
      throwIfSessionExpired(res.status);
      throw new Error('Failed to verify session status');
    }
    return res.json();
  },
};
