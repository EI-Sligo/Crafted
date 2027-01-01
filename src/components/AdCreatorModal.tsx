import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, Camera, ShieldCheck, CheckCircle, ExternalLink, Tag, DollarSign } from 'lucide-react';
import { UserProfile, PricingTier, AD_TIERS, TradeType } from '../types';
import { APP_CONFIG } from '../config/appConfig';
import { uploadImageFile } from '../services/mediaUpload';
import { stripeSubscriptionManager } from '../services/stripeSubscriptionManager';
import { useTheme } from '../context/ThemeContext';
import { useCountryPack } from '../context/CountryContext';
import { formatMoney, formatDistance, formatLocation } from '../config/countries';
import { PickerSheet, PickerField, tradePickerGroups } from './PickerSheet';
import { fetchOfferings, applyOfferings } from '../services/pricingService';
import { supabaseService } from '../services/supabaseService';

interface AdCreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  onTriggerStripeCheckout: (item: { title: string; priceEuros: number; type: 'boost' | 'subscription' | 'job'; productId?: string; itemId?: string }) => void;
}

export const AdCreatorModal: React.FC<AdCreatorModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onTriggerStripeCheckout,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [adTiers, setAdTiers] = useState<PricingTier[]>(AD_TIERS);
  const [selectedTier, setSelectedTier] = useState<PricingTier>(AD_TIERS[0]);
  useEffect(() => { let m = true; fetchOfferings().then((o) => { if (m) { const t = applyOfferings(AD_TIERS, o); setAdTiers(t); setSelectedTier((prev) => t.find((x) => x.id === prev.id) || t[0]); } }); return () => { m = false; }; }, []);
  const [adTitle, setAdTitle] = useState('');
  const [adContent, setAdContent] = useState('');
  const [targetTrade, setTargetTrade] = useState<TradeType>(currentUser.trade);
  const [showTradePicker, setShowTradePicker] = useState(false);
  const [ctaLabel, setCtaLabel] = useState('Shop Now / Enquire');
  const [ctaUrl, setCtaUrl] = useState('');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [isCompressing, setIsCompressing] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);

  if (!isOpen) return null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsCompressing(true);
    try {
      const uploaded = await uploadImageFile(files[0]);
      setImageUrl(uploaded.url);
    } catch (err: any) {
      console.error('Ad image upload failed', err);
      alert(err?.message || 'Photo upload failed. Please try again.');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adTitle.trim() || !adContent.trim()) return;
    if (!APP_CONFIG.IS_DEMO) {
      // Live: draft ad first; included credit or Stripe webhook activates it.
      try {
        const itemId = await supabaseService.createAdDraft({ title: adTitle.trim(), content: adContent.trim(),
          imageUrl: imageUrl || undefined, tradeTag: targetTrade, ctaLabel: ctaLabel.trim(), ctaUrl: ctaUrl.trim(), userId: currentUser.id });
        onTriggerStripeCheckout({ title: `${selectedTier.name}: ${adTitle.trim()}`, priceEuros: selectedTier.priceEuros, type: 'job', productId: selectedTier.id, itemId });
        onClose();
      } catch (err: any) { alert(err?.message || 'Could not create ad draft. Please try again.'); }
      return;
    }
    onTriggerStripeCheckout({
      title: `${selectedTier.name}: ${adTitle.trim()}`,
      priceEuros: selectedTier.priceEuros,
      type: 'job',
      productId: selectedTier.id,
    });
    // Demo only: simulate purchase and publish to feed
    stripeSubscriptionManager.purchaseAdCampaign(currentUser.id, selectedTier, {
      title: adTitle.trim(),
      content: adContent.trim(),
      imageUrl: imageUrl || undefined,
      targetTrade,
      ctaLabel: ctaLabel.trim(),
      ctaUrl: ctaUrl.trim(),
    });

    alert(`Advertisement campaign successfully purchased & published to Trade Feed! Tier: ${selectedTier.name}`);
    onClose();
  };

  // Portal to <body>: a transformed ancestor would otherwise clip the
  // fixed sheet under the app header on mobile.
  return createPortal(
    <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-stretch sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Create advertisement">
      <div
        className={`border-0 sm:border rounded-none sm:rounded-3xl max-w-2xl w-full shadow-2xl relative h-[100dvh] sm:h-auto sm:max-h-[92dvh] flex flex-col overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className={`sticky top-0 z-10 shrink-0 flex items-center justify-between gap-3 px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))] border-b border-slate-700/40 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
          <div className="flex items-center space-x-2">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black">Business Feed Ad Creator & Scheduler</h3>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Promote tools, materials, or contracting services directly to All-Ireland site crews
              </p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close ad creator" className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 px-5 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-xs">
          {/* Tier Selection */}
          <div className="space-y-2">
            <label className="block font-bold uppercase tracking-wider text-[11px] text-amber-500">
              1. Select Advertisement Campaign Package
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {adTiers.map((tier) => (
                <div
                  key={tier.id}
                  onClick={() => setSelectedTier(tier)}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                    selectedTier.id === tier.id
                      ? 'border-amber-500 bg-amber-500/10 ring-2 ring-amber-500/40'
                      : isDark
                      ? 'border-slate-800 bg-slate-800/60 hover:border-slate-700'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs">{tier.name}</span>
                      <span className="font-black text-amber-500 text-sm">{formatMoney(pack, tier.priceEuros)}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 font-semibold">{tier.durationText}</div>
                    <ul className="text-[10px] space-y-0.5 pt-1 text-slate-400">
                      {tier.features.slice(0, 2).map((f, i) => (
                        <li key={i} className="flex items-center space-x-1">
                          <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />
                          <span className="truncate">{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Ad Details */}
          <div className="space-y-3 pt-2 border-t border-slate-700/40">
            <label className="block font-bold uppercase tracking-wider text-[11px] text-amber-500">
              2. Campaign Details & Ad Copy
            </label>

            <div>
              <label className="block font-semibold mb-1">Headline / Ad Title</label>
              <input
                type="text"
                placeholder="e.g. Special Offer: Makita 18V Brushless Combi Kit {formatMoney(pack, 299)} + VAT at Chadwicks"
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                className={`w-full border rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-amber-500 ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                }`}
                required
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Ad Body Copy</label>
              <textarea
                rows={3}
                placeholder="Describe product specs, promotional pricing, branch locations, or contractor services for site crews..."
                value={adContent}
                onChange={(e) => setAdContent(e.target.value)}
                className={`w-full border rounded-xl p-3 text-xs leading-relaxed focus:outline-none focus:border-amber-500 ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                }`}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Target Trade / Discipline Tag</label>
                <PickerField
                  ariaLabel="Target trade"
                  valueLabel={targetTrade}
                  onClick={() => setShowTradePicker(true)}
                />
                <PickerSheet
                  open={showTradePicker}
                  onClose={() => setShowTradePicker(false)}
                  title="Target trade"
                  groups={tradePickerGroups()}
                  selected={[targetTrade]}
                  searchPlaceholder="Search trades…"
                  onApply={(v) => { if (v[0]) setTargetTrade(v[0] as TradeType); }}
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Call-to-Action (CTA) Button Text</label>
                <input
                  type="text"
                  placeholder="e.g. Shop Online, Call Branch, Enquire"
                  value={ctaLabel}
                  onChange={(e) => setCtaLabel(e.target.value)}
                  className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                    isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">Target URL / Link (Optional)</label>
              <input
                type="url"
                placeholder="https://www.chadwicks.ie/tools/makita"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${
                  isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            {/* Image upload */}
            <div>
              <label className="block font-semibold mb-1">Campaign Image / Banner (Auto-Compressed)</label>
              <div className="flex items-center space-x-3">
                <label
                  htmlFor="ad-image-upload"
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2 rounded-xl text-xs cursor-pointer shadow-sm transition flex items-center space-x-1.5"
                >
                  <Camera className="w-4 h-4" />
                  <span>{isCompressing ? 'Compressing...' : 'Upload Ad Image'}</span>
                </label>
                <input
                  type="file"
                  id="ad-image-upload"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="sr-only absolute w-px h-px opacity-0"
                />
                {imageUrl && <span className="text-emerald-400 font-semibold text-[11px]">✓ Image Attached</span>}
              </div>
              {imageUrl && (
                <img src={imageUrl} alt="Ad Banner Preview" className="mt-2 w-full h-32 object-cover rounded-xl border border-slate-700" />
              )}
            </div>
          </div>

          <div className="flex items-center justify-end space-x-2 pt-4 border-t border-slate-700/40">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!adTitle.trim() || !adContent.trim() || isCompressing}
              className="bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-slate-950 font-black px-6 py-2.5 rounded-xl text-xs transition cursor-pointer shadow-md flex items-center space-x-1.5"
            >
              <DollarSign className="w-4 h-4" />
              <span>Pay {formatMoney(pack, selectedTier.priceEuros)} & Publish Ad</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  , document.body);
};
