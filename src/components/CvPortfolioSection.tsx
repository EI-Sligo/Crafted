import React from 'react';
import {
  Award,
  Briefcase,
  CalendarClock,
  ExternalLink,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { UserProfile } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useCountryPack } from '../context/CountryContext';
import { apprenticeStageLabel, formatLocation, tradeStatusLabel } from '../config/countries';
import { tradeStatusOf } from '../utils/tradeStatus';
import {
  AVAILABILITY_LABELS,
  contactPreferencesOf,
  credentialExpiryStatus,
  credentialRecordLabel,
  cvCompleteness,
  normalizeProfileCv,
} from '../utils/cv';

interface CvPortfolioSectionProps {
  profile: UserProfile;
  /** Owner view shows completeness prompts and private contact details. */
  isOwner?: boolean;
  onEditCv?: () => void;
  onAddProject?: () => void;
}

/**
 * First-class CV / portfolio for every trade: headline, trades, availability,
 * experience, qualifications & tickets with expiry, skills, work photos and a
 * generic apprentice block. Phone/email are only shown publicly when the
 * owner opted in via contact preferences.
 */
export const CvPortfolioSection: React.FC<CvPortfolioSectionProps> = ({
  profile,
  isOwner = false,
  onEditCv,
  onAddProject,
}) => {
  const pack = useCountryPack();
  const { isDark } = useTheme();
  const p = normalizeProfileCv(profile, pack);
  const prefs = contactPreferencesOf(p);
  const completeness = cvCompleteness(p, pack);
  const tradeStatus = tradeStatusOf(p);
  const isApprentice = tradeStatus === 'apprentice';
  const card = `rounded-2xl border p-4 space-y-3 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-sm'}`;
  const heading = `text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${isDark ? 'text-slate-300' : 'text-slate-700'}`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const body = isDark ? 'text-slate-300' : 'text-slate-700';

  const showPhone = isOwner || prefs.showPhone;
  const showEmail = isOwner || prefs.showEmail;

  return (
    <div className="space-y-4">
      {/* Headline / availability / completeness */}
      <div className={card}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <h3 className={`text-sm font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {p.headline?.trim() || `${p.trade}${p.yearsExperience ? ` · ${p.yearsExperience} yrs experience` : ''}`}
            </h3>
            <div className={`flex items-center gap-2 text-xs flex-wrap ${muted}`}>
              <span className="text-amber-500 font-bold">{p.trade}</span>
              {(p.secondaryTrades ?? []).filter((t: any) => typeof t === 'string').map((t) => (
                <span key={t} className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'}`}>
                  {t}
                </span>
              ))}
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" /> {formatLocation(pack, p.location)}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                {tradeStatusLabel(pack, tradeStatus)}
              </span>
              {p.yearsExperience > 0 && <span className={`text-[11px] ${muted}`}>{p.yearsExperience} yrs experience</span>}
              {p.trainedVia && <span className={`text-[11px] ${muted}`}>Trained via {p.trainedVia}</span>}
            </div>
            {p.availability && p.availability !== 'not_specified' && (
              <span className="inline-flex items-center gap-1 bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                <Sparkles className="w-3 h-3" /> {AVAILABILITY_LABELS[p.availability]}
              </span>
            )}
          </div>
          {isOwner && onEditCv && (
            <button
              type="button"
              onClick={onEditCv}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3.5 py-1.5 rounded-xl text-xs transition cursor-pointer shadow-sm shrink-0"
            >
              Edit CV & Portfolio
            </button>
          )}
        </div>

        {isOwner && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className={muted}>CV completeness</span>
              <span className="text-amber-500">{completeness.percent}%</span>
            </div>
            <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} role="progressbar" aria-valuenow={completeness.percent} aria-valuemin={0} aria-valuemax={100} aria-label="CV completeness">
              <div className="h-full bg-amber-500 transition-all" style={{ width: `${completeness.percent}%` }} />
            </div>
            {completeness.missing.length > 0 && (
              <p className={`text-[11px] ${muted}`}>
                Next: {completeness.missing.slice(0, 3).join(' · ')}
              </p>
            )}
          </div>
        )}

        {(showPhone && p.phone) || (showEmail && p.email) || p.cvLink ? (
          <div className={`flex flex-wrap gap-x-4 gap-y-1 text-xs ${body}`}>
            {showPhone && p.phone && (
              <span className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-amber-500" />{p.phone}</span>
            )}
            {showEmail && p.email && (
              <span className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-amber-500" />{p.email}</span>
            )}
            {p.cvLink && (
              <a href={p.cvLink} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-amber-500 font-semibold hover:underline">
                <ExternalLink className="w-3.5 h-3.5" /> Full CV
              </a>
            )}
          </div>
        ) : (
          !isOwner && (
            <p className={`text-[11px] ${muted}`}>
              {prefs.allowMessages ? 'Contact via Crafted messages.' : 'Not accepting new messages.'}
            </p>
          )
        )}
      </div>

      {/* Apprentice block (generic, no curriculum) */}
      {isApprentice && (
        <div className={card}>
          <h4 className={heading}><GraduationCap className="w-4 h-4 text-sky-500" /> Apprentice</h4>
          <div className={`text-xs space-y-1 ${body}`}>
            <p>
              {p.trade}
              {p.apprenticePhase ? ` · ${apprenticeStageLabel(pack, p.apprenticePhase)}` : ''}
              {p.apprenticeEmployer ? ` · with ${p.apprenticeEmployer}` : ''}
            </p>
            {typeof p.apprenticeHours === 'number' && p.apprenticeHours > 0 && (
              <p className={muted}>{p.apprenticeHours.toLocaleString()} on-site hours logged</p>
            )}
          </div>
        </div>
      )}

      {/* Qualifications & tickets — optional; omitted publicly when none listed */}
      {((p.credentialRecords ?? []).length > 0 || isOwner) && (
      <div className={card}>
        <h4 className={heading}><ShieldCheck className="w-4 h-4 text-emerald-500" /> Qualifications & Tickets</h4>
        {(p.credentialRecords ?? []).length === 0 ? (
          <p className={`text-xs ${muted}`}>
            Optional — add any tickets or qualifications you hold, whenever it suits. Your experience, skills, photos and references carry your CV either way.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(p.credentialRecords ?? []).filter((r: any) => r && typeof r === 'object').map((rec, i) => {
              const status = credentialExpiryStatus(rec);
              return (
                <div key={`${rec.credentialId}-${i}`} className={`flex items-start gap-2.5 p-3 rounded-xl border ${isDark ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                  <Award className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                      {credentialRecordLabel(rec, pack)}
                      {rec.verified
                        ? <span className="ml-1.5 text-[9px] bg-emerald-500/20 text-emerald-500 px-1.5 py-0.5 rounded font-black">VERIFIED</span>
                        : <span className="ml-1.5 text-[9px] bg-slate-500/15 text-slate-500 px-1.5 py-0.5 rounded font-black">SELF-DECLARED</span>}
                    </div>
                    {rec.expiryDate && (
                      <div className={`text-[11px] flex items-center gap-1 ${status === 'expired' ? 'text-red-400 font-bold' : status === 'expiring_soon' ? 'text-amber-500 font-bold' : muted}`}>
                        <CalendarClock className="w-3 h-3" />
                        {status === 'expired' ? `Expired ${rec.expiryDate}` : `Expires ${rec.expiryDate}`}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* References & testimonials */}
      {((p.testimonials ?? []).length > 0 || isOwner) && (
        <div className={card}>
          <h4 className={heading}><Sparkles className="w-4 h-4 text-amber-500" /> References & Testimonials</h4>
          {(p.testimonials ?? []).length === 0 ? (
            <p className={`text-xs ${muted}`}>Optional — add a customer, employer or colleague reference from Edit CV. Testimonials are shown as self-declared.</p>
          ) : (
            <div className="space-y-3">
              {(p.testimonials ?? []).filter((t: any) => t && typeof t === 'object').map((item) => (
                <blockquote key={item.id} className={`border-l-2 border-amber-500/50 pl-3 text-xs leading-relaxed ${body}`}>
                  “{item.quote}”
                  <footer className={`mt-1 font-bold ${muted}`}>{item.name}{item.context ? ` · ${item.context}` : ''} · self-declared</footer>
                </blockquote>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Skills */}
      {((p.cvSkills ?? []).length > 0 || (p.skills ?? []).length > 0) && (
        <div className={card}>
          <h4 className={heading}><Sparkles className="w-4 h-4 text-amber-500" /> Skills</h4>
          <div className="flex flex-wrap gap-1.5">
            {(p.cvSkills ?? []).filter((x: any) => typeof x === 'string').map((s) => (
              <span key={s} className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'}`}>{s}</span>
            ))}
            {(p.skills ?? []).filter((s: any) => s && typeof s.skill === 'string').map((s) => (
              <span key={s.skill} className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${isDark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'}`}>
                {s.skill} <span className="text-amber-500 font-bold">· {(s.endorserUserIds || []).length}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Experience */}
      <div className={card}>
        <h4 className={heading}><Briefcase className="w-4 h-4 text-amber-500" /> Experience</h4>
        {(p.workHistory ?? []).length === 0 ? (
          <p className={`text-xs ${muted}`}>
            {isOwner ? 'No work history yet — add your employers, sites and roles.' : 'No work history listed yet.'}
          </p>
        ) : (
          <div className="space-y-4">
            {(p.workHistory ?? []).filter((w: any) => w && typeof w === 'object').map((item) => (
              <div key={item.id} className="relative pl-5 border-l-2 border-amber-500/40">
                <div className="absolute -left-[7px] top-0.5 w-3 h-3 rounded-full bg-amber-500" />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{item.role}</span>
                  <span className="text-[11px] text-amber-500 font-semibold">{item.period}</span>
                </div>
                <div className={`text-xs ${body}`}>{item.company}{item.location ? ` · ${item.location}` : ''}</div>
                {item.summary && <p className={`text-xs mt-1 leading-relaxed ${muted}`}>{item.summary}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Portfolio gallery */}
      <div className={card}>
        <div className="flex items-center justify-between">
          <h4 className={heading}><Award className="w-4 h-4 text-amber-500" /> Portfolio ({(p.portfolio ?? []).length})</h4>
          {isOwner && onAddProject && (
            <button type="button" onClick={onAddProject} className="text-xs font-bold text-amber-500 hover:underline cursor-pointer">
              Add project
            </button>
          )}
        </div>
        {(p.portfolio ?? []).length === 0 ? (
          <p className={`text-xs ${muted}`}>
            {isOwner ? 'No work photos yet — photos of finished jobs win work. Add your first project.' : 'No portfolio projects yet.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(p.portfolio ?? []).filter((x: any) => x && typeof x === 'object').map((proj) => (
              <div key={proj.id} className={`rounded-xl overflow-hidden border ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
                {proj.images?.[0] && (
                  <img src={proj.images[0]} alt={proj.title} className="w-full h-36 object-cover" loading="lazy" />
                )}
                <div className="p-3 space-y-1">
                  <div className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{proj.title}</div>
                  <div className={`text-[11px] ${muted}`}>{proj.trade}{proj.location ? ` · ${proj.location}` : ''}{proj.completionDate ? ` · ${proj.completionDate}` : ''}</div>
                  {proj.description && <p className={`text-xs leading-relaxed ${body}`}>{proj.description}</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
