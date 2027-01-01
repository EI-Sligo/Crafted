import React, { createContext, useContext, useMemo } from 'react';
import { getCountryPack, type CountryPack } from '../config/countries';

const CountryContext = createContext<CountryPack>(getCountryPack('IE'));

/** Active country pack, driven by the signed-in profile's countryCode (IE fallback). */
export const CountryProvider: React.FC<{ countryCode?: string | null; children: React.ReactNode }> = ({ countryCode, children }) => {
  const pack = useMemo(() => getCountryPack(countryCode), [countryCode]);
  return <CountryContext.Provider value={pack}>{children}</CountryContext.Provider>;
};

export function useCountryPack(): CountryPack {
  return useContext(CountryContext);
}
