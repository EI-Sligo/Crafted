import React from 'react';
import { Newspaper, ShoppingBag, Briefcase, BookOpen, MessageSquare, User, Search } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useCountryPack } from '../context/CountryContext';
import { credentialById, formatDistance } from '../config/countries';

export type TabType = 'feed' | 'find' | 'marketplace' | 'jobs' | 'courses' | 'messages' | 'tools' | 'profile';

interface TabBarProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  unreadCount: number;
  hasSafePass: boolean;
  isHomeowner?: boolean;
}

export const TabBar: React.FC<TabBarProps> = ({
  activeTab,
  onTabChange,
  unreadCount,
  hasSafePass,
  isHomeowner = false,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();

  const allTabs = [
    { id: 'feed' as TabType, label: 'Feed', icon: Newspaper },
    { id: 'find' as TabType, label: 'Find', icon: Search },
    { id: 'marketplace' as TabType, label: 'Classifieds', icon: ShoppingBag },
    { id: 'jobs' as TabType, label: 'Jobs', icon: Briefcase },
    { id: 'courses' as TabType, label: 'Courses', icon: BookOpen },
    { id: 'messages' as TabType, label: 'Messages', icon: MessageSquare, badge: unreadCount },
    { id: 'profile' as TabType, label: 'Profile', icon: User, dot: hasSafePass },
  ];
  // Homeowners: find tradespeople, classifieds, job enquiries, messages, profile.
  const tabs = isHomeowner
    ? allTabs.filter((t) => ['find', 'marketplace', 'jobs', 'messages', 'profile'].includes(t.id))
    : allTabs;

  return (
    <nav
      aria-label="Main"
      className="shrink-0 select-none pb-safe transition-colors border-t shadow-lg"
      style={{background:'var(--c-surface)',borderColor:'var(--c-border)'}}
    >
      <div className="max-w-xl mx-auto grid min-h-16" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-label={tab.badge ? `${tab.label}, ${tab.badge} unread` : tab.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onTabChange(tab.id)}
              className={`relative flex flex-col items-center justify-center space-y-1 transition-colors cursor-pointer min-h-[44px] py-2 px-0 min-w-0 ${
                isActive
                  ? isDark
                    ? 'text-amber-400 font-bold'
                    : 'text-amber-600 font-bold'
                  : isDark
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <div className="relative">
                <Icon aria-hidden strokeWidth={isActive?2.25:2} className={`w-5 h-5 transition-transform ${isActive ? 'scale-110' : ''}`} />
                {tab.badge && tab.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2 bg-red-600 text-white text-[11px] font-bold w-4 h-4 rounded-full flex items-center justify-center ring-2 ring-slate-900 animate-pulse">
                    {tab.badge}
                  </span>
                ) : null}
                {tab.dot ? (
                  <span
                    className={`absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ${
                      isDark ? 'ring-slate-900' : 'ring-white'
                    }`}
                    title={`${(credentialById(pack, 'site_safety')?.shortLabel ?? '')} listed`}
                  />
                ) : null}
              </div>
              <span className="text-[9px] sm:text-[11px] tracking-tighter whitespace-nowrap max-w-full">{tab.label}</span>
              {isActive && (
                <div
                  className={`absolute bottom-0 w-8 h-0.5 rounded-full ${
                    isDark ? 'bg-amber-400' : 'bg-amber-600'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
