import { GeoLocation } from '../types';

export const IRISH_LOCATIONS: GeoLocation[] = [
  // Dublin & Greater Dublin Area
  { county: 'Dublin', town: 'Dublin City', latitude: 53.3498, longitude: -6.2603 },
  { county: 'Dublin', town: 'Swords', latitude: 53.4557, longitude: -6.2197 },
  { county: 'Dublin', town: 'Tallaght', latitude: 53.2863, longitude: -6.3688 },
  { county: 'Dublin', town: 'Blanchardstown', latitude: 53.3883, longitude: -6.3756 },
  { county: 'Dublin', town: 'Dún Laoghaire', latitude: 53.2944, longitude: -6.1339 },

  // Cork & Munster Hubs
  { county: 'Cork', town: 'Cork City', latitude: 51.8985, longitude: -8.4756 },
  { county: 'Cork', town: 'Carrigaline', latitude: 51.8153, longitude: -8.3931 },
  { county: 'Cork', town: 'Midleton', latitude: 51.9161, longitude: -8.1736 },
  { county: 'Cork', town: 'Mallow', latitude: 52.1389, longitude: -8.6433 },
  { county: 'Limerick', town: 'Limerick City', latitude: 52.6638, longitude: -8.6267 },
  { county: 'Limerick', town: 'Newcastle West', latitude: 52.4497, longitude: -9.0608 },
  { county: 'Waterford', town: 'Waterford City', latitude: 52.2593, longitude: -7.1101 },
  { county: 'Waterford', town: 'Dungarvan', latitude: 52.0911, longitude: -7.6256 },
  { county: 'Kerry', town: 'Tralee', latitude: 52.2713, longitude: -9.6999 },
  { county: 'Kerry', town: 'Killarney', latitude: 52.0599, longitude: -9.5044 },
  { county: 'Clare', town: 'Ennis', latitude: 52.8436, longitude: -8.9864 },
  { county: 'Clare', town: 'Shannon', latitude: 52.7128, longitude: -8.8647 },
  { county: 'Tipperary', town: 'Clonmel', latitude: 52.3550, longitude: -7.7039 },
  { county: 'Tipperary', town: 'Thurles', latitude: 52.6806, longitude: -7.8117 },
  { county: 'Tipperary', town: 'Nenagh', latitude: 52.8619, longitude: -8.1969 },

  // Galway & Connacht Hubs
  { county: 'Galway', town: 'Galway City', latitude: 53.2707, longitude: -9.0568 },
  { county: 'Galway', town: 'Tuam', latitude: 53.5133, longitude: -8.8542 },
  { county: 'Galway', town: 'Ballinasloe', latitude: 53.3283, longitude: -8.2325 },
  { county: 'Mayo', town: 'Castlebar', latitude: 53.8569, longitude: -9.2981 },
  { county: 'Mayo', town: 'Westport', latitude: 53.8008, longitude: -9.5233 },
  { county: 'Mayo', town: 'Ballina', latitude: 54.1133, longitude: -9.1558 },
  { county: 'Sligo', town: 'Sligo Town', latitude: 54.2766, longitude: -8.4761 },
  { county: 'Roscommon', town: 'Roscommon Town', latitude: 53.6328, longitude: -8.1883 },
  { county: 'Leitrim', town: 'Carrick-on-Shannon', latitude: 53.9469, longitude: -8.0931 },

  // Leinster & Midlands Hubs
  { county: 'Kildare', town: 'Naas', latitude: 53.2158, longitude: -6.6669 },
  { county: 'Kildare', town: 'Newbridge', latitude: 53.1803, longitude: -6.7972 },
  { county: 'Kildare', town: 'Leixlip', latitude: 53.3644, longitude: -6.4950 },
  { county: 'Meath', town: 'Navan', latitude: 53.6528, longitude: -6.6814 },
  { county: 'Meath', town: 'Ashbourne', latitude: 53.5117, longitude: -6.3986 },
  { county: 'Louth', town: 'Dundalk', latitude: 54.0037, longitude: -6.4022 },
  { county: 'Louth', town: 'Drogheda', latitude: 53.7189, longitude: -6.3478 },
  { county: 'Wicklow', town: 'Bray', latitude: 53.2028, longitude: -6.1111 },
  { county: 'Wicklow', town: 'Wicklow Town', latitude: 52.9806, longitude: -6.0442 },
  { county: 'Wicklow', town: 'Arklow', latitude: 52.7936, longitude: -6.1408 },
  { county: 'Wexford', town: 'Wexford Town', latitude: 52.3369, longitude: -6.4633 },
  { county: 'Wexford', town: 'Enniscorthy', latitude: 52.5019, longitude: -6.5683 },
  { county: 'Kilkenny', town: 'Kilkenny City', latitude: 52.6541, longitude: -7.2448 },
  { county: 'Carlow', town: 'Carlow Town', latitude: 52.8365, longitude: -6.9341 },
  { county: 'Laois', town: 'Portlaoise', latitude: 53.0328, longitude: -7.2997 },
  { county: 'Offaly', town: 'Tullamore', latitude: 53.2739, longitude: -7.4933 },
  { county: 'Westmeath', town: 'Athlone', latitude: 53.4239, longitude: -7.9407 },
  { county: 'Westmeath', town: 'Mullingar', latitude: 53.5256, longitude: -7.3389 },
  { county: 'Longford', town: 'Longford Town', latitude: 53.7275, longitude: -7.7981 },

  // Ulster Hubs
  { county: 'Donegal', town: 'Letterkenny', latitude: 54.9542, longitude: -7.7344 },
  { county: 'Donegal', town: 'Donegal Town', latitude: 54.6542, longitude: -8.1106 },
  { county: 'Cavan', town: 'Cavan Town', latitude: 53.9908, longitude: -7.3606 },
  { county: 'Monaghan', town: 'Monaghan Town', latitude: 54.2489, longitude: -6.9692 },
  { county: 'Antrim', town: 'Belfast', latitude: 54.5973, longitude: -5.9301 },
  { county: 'Derry', town: 'Derry City', latitude: 54.9966, longitude: -7.3086 },
  { county: 'Down', town: 'Newry', latitude: 54.1750, longitude: -6.3400 },
  { county: 'Armagh', town: 'Armagh City', latitude: 54.3503, longitude: -6.6528 },
  { county: 'Tyrone', town: 'Omagh', latitude: 54.6000, longitude: -7.3000 },
  { county: 'Fermanagh', town: 'Enniskillen', latitude: 54.3444, longitude: -7.6389 },
];

export const GLOBAL_LOCATIONS: GeoLocation[] = [
  // Ireland
  { country: 'Ireland', countryCode: 'IE', county: 'Dublin', town: 'Dublin City', latitude: 53.3498, longitude: -6.2603 },
  { country: 'Ireland', countryCode: 'IE', county: 'Cork', town: 'Cork City', latitude: 51.8985, longitude: -8.4756 },
  { country: 'Ireland', countryCode: 'IE', county: 'Galway', town: 'Galway City', latitude: 53.2707, longitude: -9.0568 },
  { country: 'Ireland', countryCode: 'IE', county: 'Limerick', town: 'Limerick City', latitude: 52.6638, longitude: -8.6267 },
  { country: 'Ireland', countryCode: 'IE', county: 'Waterford', town: 'Waterford City', latitude: 52.2593, longitude: -7.1101 },
  { country: 'Ireland', countryCode: 'IE', county: 'Kildare', town: 'Naas', latitude: 53.2158, longitude: -6.6669 },

  // Northern Ireland
  { country: 'Northern Ireland', countryCode: 'GB', county: 'Antrim', town: 'Belfast', latitude: 54.5973, longitude: -5.9301 },
  { country: 'Northern Ireland', countryCode: 'GB', county: 'Derry', town: 'Derry City', latitude: 54.9966, longitude: -7.3086 },
  { country: 'Northern Ireland', countryCode: 'GB', county: 'Down', town: 'Newry', latitude: 54.1750, longitude: -6.3400 },
  { country: 'Northern Ireland', countryCode: 'GB', county: 'Armagh', town: 'Armagh City', latitude: 54.3503, longitude: -6.6528 },

  // United Kingdom (England, Scotland, Wales)
  { country: 'United Kingdom', countryCode: 'GB', county: 'Greater London', town: 'London', latitude: 51.5074, longitude: -0.1278 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'Greater Manchester', town: 'Manchester', latitude: 53.4808, longitude: -2.2426 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'West Midlands', town: 'Birmingham', latitude: 52.4862, longitude: -1.8904 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'West Yorkshire', town: 'Leeds', latitude: 53.8008, longitude: -1.5491 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'Merseyside', town: 'Liverpool', latitude: 53.4084, longitude: -2.9916 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'Tyne and Wear', town: 'Newcastle', latitude: 54.9783, longitude: -1.6178 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'South Yorkshire', town: 'Sheffield', latitude: 53.3811, longitude: -1.4701 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'Bristol', town: 'Bristol', latitude: 51.4545, longitude: -2.5879 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'Lanarkshire', town: 'Glasgow', latitude: 55.8642, longitude: -4.2518 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'Midlothian', town: 'Edinburgh', latitude: 55.9533, longitude: -3.1883 },
  { country: 'United Kingdom', countryCode: 'GB', county: 'South Glamorgan', town: 'Cardiff', latitude: 51.4816, longitude: -3.1791 },

  // Europe
  { country: 'France', countryCode: 'FR', county: 'Île-de-France', town: 'Paris', latitude: 48.8566, longitude: 2.3522 },
  { country: 'Germany', countryCode: 'DE', county: 'Berlin', town: 'Berlin', latitude: 52.5200, longitude: 13.4050 },
  { country: 'Germany', countryCode: 'DE', county: 'Bavaria', town: 'Munich', latitude: 48.1351, longitude: 11.5820 },
  { country: 'Germany', countryCode: 'DE', county: 'Hesse', town: 'Frankfurt', latitude: 50.1109, longitude: 8.6821 },
  { country: 'Netherlands', countryCode: 'NL', county: 'North Holland', town: 'Amsterdam', latitude: 52.3676, longitude: 4.9041 },
  { country: 'Netherlands', countryCode: 'NL', county: 'South Holland', town: 'Rotterdam', latitude: 51.9244, longitude: 4.4777 },
  { country: 'Spain', countryCode: 'ES', county: 'Madrid', town: 'Madrid', latitude: 40.4168, longitude: -3.7038 },
  { country: 'Spain', countryCode: 'ES', county: 'Catalonia', town: 'Barcelona', latitude: 41.3851, longitude: 2.1734 },
  { country: 'Italy', countryCode: 'IT', county: 'Lazio', town: 'Rome', latitude: 41.9028, longitude: 12.4964 },
  { country: 'Italy', countryCode: 'IT', county: 'Lombardy', town: 'Milan', latitude: 45.4642, longitude: 9.1900 },
  { country: 'Poland', countryCode: 'PL', county: 'Masovian', town: 'Warsaw', latitude: 52.2297, longitude: 21.0122 },
  { country: 'Sweden', countryCode: 'SE', county: 'Stockholm', town: 'Stockholm', latitude: 59.3293, longitude: 18.0686 },

  // United States
  { country: 'United States', countryCode: 'US', county: 'New York', town: 'New York City', latitude: 40.7128, longitude: -74.0060 },
  { country: 'United States', countryCode: 'US', county: 'California', town: 'Los Angeles', latitude: 34.0522, longitude: -118.2437 },
  { country: 'United States', countryCode: 'US', county: 'Illinois', town: 'Chicago', latitude: 41.8781, longitude: -87.6298 },
  { country: 'United States', countryCode: 'US', county: 'Texas', town: 'Houston', latitude: 29.7604, longitude: -95.3698 },
  { country: 'United States', countryCode: 'US', county: 'Texas', town: 'Dallas', latitude: 32.7767, longitude: -96.7970 },
  { country: 'United States', countryCode: 'US', county: 'Texas', town: 'Austin', latitude: 30.2672, longitude: -97.7431 },
  { country: 'United States', countryCode: 'US', county: 'Washington', town: 'Seattle', latitude: 47.6062, longitude: -122.3321 },
  { country: 'United States', countryCode: 'US', county: 'Massachusetts', town: 'Boston', latitude: 42.3601, longitude: -71.0589 },
  { country: 'United States', countryCode: 'US', county: 'Florida', town: 'Miami', latitude: 25.7617, longitude: -80.1918 },
  { country: 'United States', countryCode: 'US', county: 'Georgia', town: 'Atlanta', latitude: 33.7490, longitude: -84.3880 },
  { country: 'United States', countryCode: 'US', county: 'Colorado', town: 'Denver', latitude: 39.7392, longitude: -104.9903 },
  { country: 'United States', countryCode: 'US', county: 'Arizona', town: 'Phoenix', latitude: 33.4484, longitude: -112.0740 },

  // Canada
  { country: 'Canada', countryCode: 'CA', county: 'Ontario', town: 'Toronto', latitude: 43.6532, longitude: -79.3832 },
  { country: 'Canada', countryCode: 'CA', county: 'British Columbia', town: 'Vancouver', latitude: 49.2827, longitude: -123.1207 },
  { country: 'Canada', countryCode: 'CA', county: 'Quebec', town: 'Montreal', latitude: 45.5017, longitude: -73.5673 },
  { country: 'Canada', countryCode: 'CA', county: 'Alberta', town: 'Calgary', latitude: 51.0447, longitude: -114.0719 },

  // Australia & New Zealand
  { country: 'Australia', countryCode: 'AU', county: 'New South Wales', town: 'Sydney', latitude: -33.8688, longitude: 151.2093 },
  { country: 'Australia', countryCode: 'AU', county: 'Victoria', town: 'Melbourne', latitude: -37.8136, longitude: 144.9631 },
  { country: 'Australia', countryCode: 'AU', county: 'Queensland', town: 'Brisbane', latitude: -27.4698, longitude: 153.0251 },
  { country: 'Australia', countryCode: 'AU', county: 'Western Australia', town: 'Perth', latitude: -31.9505, longitude: 115.8605 },
  { country: 'Australia', countryCode: 'AU', county: 'South Australia', town: 'Adelaide', latitude: -34.9285, longitude: 138.6007 },
  { country: 'Australia', countryCode: 'AU', county: 'Queensland', town: 'Gold Coast', latitude: -28.0167, longitude: 153.4000 },
  { country: 'New Zealand', countryCode: 'NZ', county: 'Auckland', town: 'Auckland', latitude: -36.8485, longitude: 174.7633 },
  { country: 'New Zealand', countryCode: 'NZ', county: 'Wellington', town: 'Wellington', latitude: -41.2865, longitude: 174.7762 },
];

