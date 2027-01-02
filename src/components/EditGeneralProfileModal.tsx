import React, { useState } from 'react';
import { X, User, ShieldCheck } from 'lucide-react';
import { TradeStatus, UserProfile } from '../types';
import { useCountryPack } from '../context/CountryContext';
import { tradeStatusOptions } from '../config/countries';
import { applyTradeStatus, tradeStatusOf } from '../utils/tradeStatus';
import { storageService } from '../services/storage';
import { useTheme } from '../context/ThemeContext';

interface EditGeneralProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  onSave: (updated: UserProfile) => void;
}

export const EditGeneralProfileModal: React.FC<EditGeneralProfileModalProps> = ({
  isOpen,
  onClose,
  user,
  onSave,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const [name, setName] = useState(user.name);
  const [handle, setHandle] = useState(user.handle);
  const [bio, setBio] = useState(user.bio);
  const [phone, setPhone] = useState(user.phone);
  const [showPhone, setShowPhone] = useState(Boolean(user.contactPreferences?.showPhone));
  const [showEmail, setShowEmail] = useState(Boolean(user.contactPreferences?.showEmail));
  const [allowMessages, setAllowMessages] = useState(user.contactPreferences?.allowMessages !== false);
  const [email, setEmail] = useState(user.email);
  const [yearsExperience, setYearsExperience] = useState(user.yearsExperience);
  const [tradeStatus, setTradeStatus] = useState<TradeStatus>(tradeStatusOf(user));
  const [trainedVia, setTrainedVia] = useState(user.trainedVia || '');
  const [companyName, setCompanyName] = useState(user.companyName || ''); const [website, setWebsite] = useState(user.website || '');
  const [categories, setCategories] = useState((user.supplierCategories||[]).join(', ')); const [brands, setBrands] = useState((user.brands||[]).join(', '));
  const [hours, setHours] = useState(user.openingHours || ''); const [branches, setBranches] = useState((user.branches||[]).map(b=>[b.town,b.county].filter(Boolean).join(', ')).join('; '));

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: UserProfile = applyTradeStatus({
      ...user,
      name: name.trim(),
      handle: handle.trim(),
      bio: bio.trim(),
      phone: phone.trim(),
      email: email.trim(),
      contactPreferences: { allowMessages, showPhone, showEmail },
      yearsExperience: Math.max(0, Number(yearsExperience) || 0),
      trainedVia: trainedVia.trim() || undefined,
      companyName: companyName.trim() || undefined, website: website.trim() || undefined,
      supplierCategories: categories.split(',').map(s=>s.trim()).filter(Boolean), brands: brands.split(',').map(s=>s.trim()).filter(Boolean),
      openingHours: hours.trim() || undefined,
      branches: branches.split(';').map(s=>s.trim()).filter(Boolean).map(s=>{const [town,county]=s.split(',').map(x=>x.trim()); return {town,county};}),
    }, tradeStatus);
    storageService.updateCurrentUser(updated);
    onSave(updated);
    onClose();
    alert('Profile details updated successfully!');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className={`border rounded-3xl max-w-md w-full p-6 shadow-2xl relative ${isDark ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className="flex items-center justify-between pb-3 border-b border-slate-700/40 mb-3">
          <h3 className="text-base font-black flex items-center space-x-2">
            <User className="w-5 h-5 text-amber-500" />
            <span>Edit Profile Details</span>
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1 cursor-pointer rounded-lg">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-xs font-semibold mb-1">Full Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Handle (@)</label>
            <input
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Bio / Site Experience Summary</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className={`w-full border rounded-xl p-3 text-xs leading-relaxed focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Phone Number</label>
              <input
                type="tel"
                inputMode="tel"
                pattern="[0-9+ ]*"
                placeholder="e.g. 087 123 4567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 font-mono ${isDark ? 'bg-slate-800 border-slate-700 text-white placeholder-slate-500' : 'bg-slate-100 border-slate-300 text-slate-900 placeholder-slate-400'}`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}
              />
            </div>
          </div>

          <div className={`rounded-2xl border p-3 space-y-2 ${isDark ? 'border-slate-700 bg-slate-800/50' : 'border-slate-200 bg-slate-50'}`}>
            <p className="text-xs font-black flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-amber-500" /> Privacy — what other people can see</p>
            <p className="text-[11px] opacity-70">Your phone and email are <b>private by default</b>. They are only shown on your public profile if you switch them on here.</p>
            <label className="flex items-center justify-between gap-3 min-h-[44px] cursor-pointer">
              <span>Show my phone number publicly</span>
              <input type="checkbox" checked={showPhone} onChange={(e) => setShowPhone(e.target.checked)} className="w-5 h-5 accent-amber-500" />
            </label>
            <label className="flex items-center justify-between gap-3 min-h-[44px] cursor-pointer">
              <span>Show my email publicly</span>
              <input type="checkbox" checked={showEmail} onChange={(e) => setShowEmail(e.target.checked)} className="w-5 h-5 accent-amber-500" />
            </label>
            <label className="flex items-center justify-between gap-3 min-h-[44px] cursor-pointer">
              <span>Allow other members to message me</span>
              <input type="checkbox" checked={allowMessages} onChange={(e) => setAllowMessages(e.target.checked)} className="w-5 h-5 accent-amber-500" />
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Trade status</label>
            <select value={tradeStatus} onChange={(e) => setTradeStatus(e.target.value as TradeStatus)} className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}>
              {tradeStatusOptions(pack).map((status) => <option key={status.id} value={status.id}>{status.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Trained via (optional)</label>
            <input type="text" placeholder={pack.trainedViaPlaceholder} value={trainedVia} onChange={(e) => setTrainedVia(e.target.value)} className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`} />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Years on Site / Experience</label>
            <input
              type="number"
              value={yearsExperience}
              onChange={(e) => setYearsExperience(Number(e.target.value))}
              className={`w-full border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'}`}
            />
          </div>

          {user.supplierType && (<div className="space-y-2 rounded-xl border border-amber-500/40 p-3">
            <p className="font-black">Supplier profile ({user.supplierType})</p>
            {([['Company name',companyName,setCompanyName],['Website',website,setWebsite],['Categories supplied (comma separated)',categories,setCategories],['Brands stocked (comma separated)',brands,setBrands],['Opening hours',hours,setHours],['Branches (Town, County; Town, County)',branches,setBranches]] as const).map(([label,val,set])=>(
              <div key={label}><label className="block text-[11px] font-semibold mb-1">{label}</label>
              <input value={val} onChange={(e)=>set(e.target.value)} className={`w-full border rounded-xl px-3 py-2 text-xs ${isDark?'bg-slate-800 border-slate-700 text-white':'bg-slate-100 border-slate-300'}`} /></div>))}
            <p className="text-[11px] text-slate-400">Logo = your profile photo. Verified badge is admin-approved.</p>
          </div>)}
          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-700/40">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-5 py-2 rounded-xl text-xs transition cursor-pointer shadow-md">
              Save Profile Details
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
